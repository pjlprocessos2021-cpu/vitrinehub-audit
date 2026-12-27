create or replace function public.store_open_at(_hours jsonb, _at timestamptz)
 returns boolean
 language plpgsql
 stable
 set search_path to 'public'
as $function$
declare
  _keys text[] := array['sun','mon','tue','wed','thu','fri','sat'];
  _re text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
  _tz text; _local timestamp; _min int; _dow int; _k text; _d jsonb; _p jsonb; _o int; _c int;
begin
  if _hours is null or jsonb_typeof(_hours) <> 'object'
     or jsonb_typeof(_hours -> 'days') is distinct from 'object' then return false; end if;
  foreach _k in array _keys loop
    _d := _hours -> 'days' -> _k;
    if _d is null or jsonb_typeof(_d) <> 'object'
       or jsonb_typeof(_d -> 'closed') is distinct from 'boolean'
       or jsonb_typeof(_d -> 'periods') is distinct from 'array' then return false; end if;
    if (_d ->> 'closed') = 'false' and jsonb_array_length(_d -> 'periods') = 0 then return false; end if;
    for _p in select value from jsonb_array_elements(_d -> 'periods') loop
      if jsonb_typeof(_p) <> 'object' or coalesce(_p ->> 'open', '') !~ _re
         or coalesce(_p ->> 'close', '') !~ _re or (_p ->> 'open') = (_p ->> 'close') then return false; end if;
    end loop;
  end loop;
  _tz := coalesce(nullif(_hours ->> 'timezone', ''), 'America/Sao_Paulo');
  begin
    _local := _at at time zone _tz;
  exception when others then
    return false;
  end;
  _min := extract(hour from _local)::int * 60 + extract(minute from _local)::int;
  _dow := extract(dow from _local)::int;
  -- Períodos do dia atual (inclui o trecho antes da meia-noite de um período noturno).
  _d := _hours -> 'days' -> _keys[_dow + 1];
  if (_d ->> 'closed') = 'false' then
    for _p in select value from jsonb_array_elements(_d -> 'periods') loop
      _o := split_part(_p ->> 'open', ':', 1)::int * 60 + split_part(_p ->> 'open', ':', 2)::int;
      _c := split_part(_p ->> 'close', ':', 1)::int * 60 + split_part(_p ->> 'close', ':', 2)::int;
      if (_c > _o and _min >= _o and _min < _c) or (_c < _o and _min >= _o) then return true; end if;
    end loop;
  end if;
  -- Depois da meia-noite: períodos noturnos iniciados no dia anterior.
  _d := _hours -> 'days' -> _keys[((_dow + 6) % 7) + 1];
  if (_d ->> 'closed') = 'false' then
    for _p in select value from jsonb_array_elements(_d -> 'periods') loop
      _o := split_part(_p ->> 'open', ':', 1)::int * 60 + split_part(_p ->> 'open', ':', 2)::int;
      _c := split_part(_p ->> 'close', ':', 1)::int * 60 + split_part(_p ->> 'close', ':', 2)::int;
      if _c < _o and _min < _c then return true; end if;
    end loop;
  end if;
  return false;
end $function$;

revoke execute on function public.store_open_at(jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.store_open_at(jsonb, timestamptz) to service_role;

CREATE OR REPLACE FUNCTION public.place_order(_slug text, _order jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  e public.establishments; cfg jsonb; prods jsonb; it jsonb; p jsonb;
  items jsonb := '[]'::jsonb; items_total numeric := 0; qty int; fee numeric := 0;
  subtotal numeric; discount numeric := 0; total numeric; cpn jsonb; ccode text;
  cname text := trim(coalesce(_order ->> 'name', '')); cphone text := trim(coalesce(_order ->> 'phone', ''));
  otype text := coalesce(_order ->> 'type', ''); addr text := trim(coalesce(_order ->> 'address', ''));
  pay text := coalesce(_order ->> 'payment', ''); notes text := left(coalesce(_order ->> 'notes', ''), 500);
  _code text; _token text; _now timestamptz := now(); tries int := 0;
begin
  select * into e from public.establishments where slug = lower(trim(_slug));
  if not found or not public.est_active(e.id) then raise exception 'Loja indisponível no momento.'; end if;
  if public.plan_level(e.plan) < 3 then raise exception 'Esta loja recebe pedidos pelo WhatsApp.'; end if;
  select d.data into cfg from public.establishment_data d where d.establishment_id = e.id and d.collection = 'storeSettings';
  cfg := coalesce(cfg, '{}'::jsonb);
  if coalesce(cfg ->> 'accepts', 'true') = 'false' then raise exception 'A loja não está recebendo pedidos agora.'; end if;
  -- Horário de funcionamento: sem configuração, mantém o comportamento anterior.
  if cfg ? 'operatingHours' and public.store_open_at(cfg -> 'operatingHours', clock_timestamp()) is not true then
    raise exception 'No momento, estamos fora do nosso horário de funcionamento. Confira nossos horários e volte durante o período de atendimento. Agradecemos a compreensão!';
  end if;
  if length(cname) < 2 or length(cname) > 120 then raise exception 'Informe seu nome.'; end if;
  if length(regexp_replace(cphone, '\D', '', 'g')) < 8 or length(cphone) > 30 then raise exception 'Informe um telefone válido.'; end if;
  if otype = 'Entrega' then
    if coalesce(cfg ->> 'delivery', 'true') = 'false' then raise exception 'Entrega indisponível.'; end if;
    if length(addr) < 5 or length(addr) > 300 then raise exception 'Informe o endereço de entrega.'; end if;
    fee := coalesce((cfg ->> 'deliveryFee')::numeric, 0);
  elsif otype = 'Retirada' then
    if coalesce(cfg ->> 'pickup', 'true') = 'false' then raise exception 'Retirada indisponível.'; end if;
    addr := '';
  else raise exception 'Escolha entrega ou retirada.'; end if;
  if length(pay) < 1 or length(pay) > 60 then raise exception 'Escolha a forma de pagamento.'; end if;
  if jsonb_typeof(cfg -> 'payments') = 'array' and jsonb_array_length(cfg -> 'payments') > 0
     and not (cfg -> 'payments') ? pay then raise exception 'Forma de pagamento indisponível.'; end if;
  if jsonb_typeof(_order -> 'items') is distinct from 'array' or jsonb_array_length(_order -> 'items') < 1
     or jsonb_array_length(_order -> 'items') > 60 then raise exception 'Seu carrinho está vazio.'; end if;
  select d.data into prods from public.establishment_data d where d.establishment_id = e.id and d.collection = 'products';
  for it in select * from jsonb_array_elements(_order -> 'items') loop
    if coalesce(it ->> 'qty', '') !~ '^[0-9]{1,2}$' then raise exception 'Quantidade inválida.'; end if;
    qty := (it ->> 'qty')::int;
    if qty < 1 then raise exception 'Quantidade inválida.'; end if;
    p := null;
    select x into p from jsonb_array_elements(coalesce(prods, '[]'::jsonb)) x
      where x ->> 'id' = it ->> 'id' and coalesce(x ->> 'active', 'true') <> 'false' limit 1;
    if p is null then raise exception 'Um produto do carrinho não está mais disponível.'; end if;
    items := items || jsonb_build_object('name', p ->> 'name', 'qty', qty, 'price', (p ->> 'price')::numeric);
    items_total := items_total + qty * (p ->> 'price')::numeric;
  end loop;
  if items_total < coalesce((cfg ->> 'minimum')::numeric, 0) then
    raise exception 'Pedido mínimo de R$ %.', to_char(coalesce((cfg ->> 'minimum')::numeric, 0), 'FM999990D00');
  end if;
  subtotal := items_total + fee;
  ccode := upper(trim(coalesce(_order ->> 'coupon', '')));
  if ccode <> '' then
    select c into cpn from public.establishment_data d, jsonb_array_elements(d.data) c
      where d.establishment_id = e.id and d.collection = 'coupons' and jsonb_typeof(d.data) = 'array' and c ->> 'code' = ccode limit 1;
    if cpn is null or coalesce(cpn ->> 'active', 'false') <> 'true' then raise exception 'Cupom inválido ou pausado.'; end if;
    if coalesce(cpn ->> 'expires', '') <> '' and cpn ->> 'expires' < to_char(_now, 'YYYY-MM-DD') then raise exception 'Este cupom está vencido.'; end if;
    if coalesce((cpn ->> 'limit')::numeric, 0) > 0 and coalesce((cpn ->> 'used')::numeric, 0) >= (cpn ->> 'limit')::numeric then
      raise exception 'Limite de uso do cupom atingido.'; end if;
    discount := case when cpn ->> 'type' = 'percent' then subtotal * coalesce((cpn ->> 'value')::numeric, 0) / 100
      else coalesce((cpn ->> 'value')::numeric, 0) end;
    discount := round(least(subtotal, greatest(0, discount)), 2);
    update public.establishment_data d set updated_at = _now, data = (
      select jsonb_agg(case when c ->> 'code' = ccode
        then c || jsonb_build_object('used', coalesce((c ->> 'used')::numeric, 0) + 1) else c end)
      from jsonb_array_elements(d.data) c)
    where d.establishment_id = e.id and d.collection = 'coupons';
  end if;
  total := greatest(0, subtotal - discount);
  _token := replace(gen_random_uuid()::text, '-', '');
  loop
    tries := tries + 1;
    _code := 'WEB-' || lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when tries > 8 or not exists (select 1 from public.orders o where o.establishment_id = e.id and o.code = _code);
  end loop;
  insert into public.orders (establishment_id, code, tracking_token, status, data, created_at, updated_at)
  values (e.id, _code, _token, 'Novo', jsonb_build_object(
    'id', _code, 'trackingToken', _token, 'storeId', e.id, 'customer', cname, 'phone', cphone, 'type', otype,
    'address', addr, 'items', items, 'subtotal', subtotal, 'total', total, 'coupon', case when cpn is null then '' else ccode end,
    'discount', discount, 'status', 'Novo',
    'statusHistory', jsonb_build_array(jsonb_build_object('status', 'Novo',
      'at', to_char(_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'Cardápio público')),
    'payment', pay, 'time', to_char(_now at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'),
    'createdAt', to_char(_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'notes', notes), _now, _now);
  return jsonb_build_object('code', _code, 'token', _token, 'total', total, 'subtotal', subtotal, 'discount', discount);
end $function$;