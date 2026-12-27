alter table public.orders add column if not exists idempotency_key text;
create unique index if not exists orders_establishment_idempotency_key
  on public.orders (establishment_id, idempotency_key) where idempotency_key is not null;

create or replace function public.place_order(_slug text, _order jsonb, _idempotency_key text, _customer_id uuid, _customer_email text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  e public.establishments; cfg jsonb; prods jsonb; it jsonb; p jsonb;
  items jsonb := '[]'::jsonb; items_total numeric := 0; qty int; fee numeric := 0;
  subtotal numeric; discount numeric := 0; total numeric; cpn jsonb; ccode text; cdata jsonb;
  cname text := trim(coalesce(_order ->> 'name', '')); cphone text := trim(coalesce(_order ->> 'phone', ''));
  otype text := coalesce(_order ->> 'type', ''); addr text := trim(coalesce(_order ->> 'address', ''));
  pay text := coalesce(_order ->> 'payment', ''); notes text := left(coalesce(_order ->> 'notes', ''), 500);
  _code text; _token text; _now timestamptz := now(); tries int := 0;
  _key text := nullif(trim(coalesce(_idempotency_key, '')), '');
  _cemail text := left(lower(trim(coalesce(_customer_email, ''))), 320);
  prev public.orders;
begin
  select * into e from public.establishments where slug = lower(trim(_slug));
  if not found then raise exception 'Loja indisponível no momento.'; end if;
  -- Idempotência: a mesma chave de tentativa devolve o pedido já criado.
  if _key is not null then
    if _key !~ '^[A-Za-z0-9_-]{16,80}$' then raise exception 'Chave de tentativa inválida.'; end if;
    perform pg_advisory_xact_lock(hashtextextended(e.id::text || ':' || _key, 0));
    select * into prev from public.orders o where o.establishment_id = e.id and o.idempotency_key = _key;
    if found then
      if (prev.data ->> 'customerId') is distinct from _customer_id::text then
        raise exception 'Chave de tentativa inválida.';
      end if;
      return jsonb_build_object('code', prev.code, 'token', prev.tracking_token,
        'total', (prev.data ->> 'total')::numeric, 'subtotal', (prev.data ->> 'subtotal')::numeric,
        'discount', (prev.data ->> 'discount')::numeric, 'replayed', true);
    end if;
  end if;
  if not public.est_active(e.id) then raise exception 'Loja indisponível no momento.'; end if;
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
    -- Trava a linha dos cupons da loja até o fim da transação: leitura, validação,
    -- incremento do uso e criação do pedido ficam serializados entre compras simultâneas.
    select d.data into cdata from public.establishment_data d
      where d.establishment_id = e.id and d.collection = 'coupons' for update;
    if jsonb_typeof(cdata) = 'array' then
      select c into cpn from jsonb_array_elements(cdata) c where c ->> 'code' = ccode limit 1;
    end if;
    if cpn is null or coalesce(cpn ->> 'active', 'false') <> 'true' then raise exception 'Cupom inválido ou pausado.'; end if;
    if coalesce(cpn ->> 'expires', '') <> '' and cpn ->> 'expires' < to_char(_now, 'YYYY-MM-DD') then raise exception 'Este cupom está vencido.'; end if;
    if coalesce((cpn ->> 'limit')::numeric, 0) > 0 and coalesce((cpn ->> 'used')::numeric, 0) >= (cpn ->> 'limit')::numeric then
      raise exception 'Limite de uso do cupom atingido.'; end if;
    discount := case when cpn ->> 'type' = 'percent' then subtotal * coalesce((cpn ->> 'value')::numeric, 0) / 100
      else coalesce((cpn ->> 'value')::numeric, 0) end;
    discount := round(least(subtotal, greatest(0, discount)), 2);
    update public.establishment_data d set updated_at = clock_timestamp(), data = (
      select jsonb_agg(case when c ->> 'code' = ccode
        then c || jsonb_build_object('used', coalesce((c ->> 'used')::numeric, 0) + 1) else c end)
      from jsonb_array_elements(cdata) c)
    where d.establishment_id = e.id and d.collection = 'coupons';
  end if;
  total := greatest(0, subtotal - discount);
  _token := replace(gen_random_uuid()::text, '-', '');
  loop
    tries := tries + 1;
    _code := 'WEB-' || lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when tries > 8 or not exists (select 1 from public.orders o where o.establishment_id = e.id and o.code = _code);
  end loop;
  -- Pedido e vínculo ao cliente gravados no mesmo insert (mesma transação).
  insert into public.orders (establishment_id, code, tracking_token, status, idempotency_key, data, created_at, updated_at)
  values (e.id, _code, _token, 'Novo', _key, jsonb_build_object(
    'id', _code, 'trackingToken', _token, 'storeId', e.id, 'customer', cname, 'phone', cphone, 'type', otype,
    'address', addr, 'items', items, 'subtotal', subtotal, 'total', total, 'coupon', case when cpn is null then '' else ccode end,
    'discount', discount, 'status', 'Novo',
    'statusHistory', jsonb_build_array(jsonb_build_object('status', 'Novo',
      'at', to_char(_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'Cardápio público')),
    'payment', pay, 'time', to_char(_now at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'),
    'createdAt', to_char(_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'notes', notes)
    || case when _customer_id is null then '{}'::jsonb
       else jsonb_build_object('customerId', _customer_id::text, 'customerEmail', _cemail) end, _now, _now);
  return jsonb_build_object('code', _code, 'token', _token, 'total', total, 'subtotal', subtotal, 'discount', discount);
end $function$;

revoke execute on function public.place_order(text, jsonb, text, uuid, text) from public, anon, authenticated;
grant execute on function public.place_order(text, jsonb, text, uuid, text) to service_role;

-- A assinatura antiga continua existindo (compatibilidade) e passa a usar a mesma lógica.
create or replace function public.place_order(_slug text, _order jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  return public.place_order(_slug, _order, null::text, null::uuid, null::text);
end $function$;

-- Vínculo de equipe por e-mail somente com e-mail confirmado.
create or replace function public.vh_bootstrap()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare _uid uuid := auth.uid(); _email text := lower(coalesce(auth.jwt() ->> 'email', '')); _admin boolean; _confirmed text;
begin
  if _uid is null then raise exception 'Faça login para continuar.'; end if;
  select lower(u.email) into _confirmed from auth.users u
    where u.id = _uid and u.email_confirmed_at is not null and coalesce(u.email, '') <> '';
  if _confirmed is not null then
    update public.establishment_members set user_id = _uid where user_id is null and email = _confirmed;
  end if;
  select exists (select 1 from public.user_roles where user_id = _uid and role = 'platform_admin') into _admin;
  return jsonb_build_object('is_platform_admin', _admin, 'email', _email);
end $function$;