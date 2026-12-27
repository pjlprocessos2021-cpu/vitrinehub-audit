create or replace function public.est_active(_est uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select e.status <> 'Suspensa' and case
      when e.sub_status = 'Demonstração' then e.trial_end > now()
      when e.sub_status in ('Ativa','Atrasada','Pendente','Pago') then e.next_due is null or current_date <= e.next_due + 7
      else false end
    from public.establishments e where e.id = _est), false)
$$;

create or replace function public.create_establishment(_id uuid, _name text, _slug text, _profile jsonb, _plan text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  _uid uuid := auth.uid(); _email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  _admin boolean; _p text; _s text := lower(trim(coalesce(_slug, ''))); _n text := trim(coalesce(_name, ''));
  _owner text; _now timestamptz := now(); _prof jsonb := coalesce(_profile, '{}'::jsonb);
  _new uuid := coalesce(_id, gen_random_uuid());
begin
  if _uid is null then raise exception 'Faça login para continuar.'; end if;
  _admin := public.is_platform_admin();
  _p := case when _plan in ('Simples','WhatsApp','Administrativo') then _plan else 'Administrativo' end;
  if length(_n) < 1 or length(_n) > 120 then raise exception 'Informe o nome do estabelecimento.'; end if;
  if _s !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(_s) > 60 then raise exception 'Identificador da loja inválido.'; end if;
  if jsonb_typeof(_prof) <> 'object' or pg_column_size(_prof) > 20000 then raise exception 'Dados da loja inválidos.'; end if;
  if exists (select 1 from public.establishments where slug = _s) then
    raise exception 'Este identificador já está em uso por outra loja.';
  end if;
  if exists (select 1 from public.establishments where id = _new) then
    raise exception 'Este estabelecimento já existe.';
  end if;
  if not _admin and exists (select 1 from public.establishment_members
      where user_id = _uid and role = 'Administrador da loja') then
    raise exception 'Sua conta já possui um estabelecimento. Fale com o VitrineHub para cadastrar outro.';
  end if;
  insert into public.establishments (id, slug, name, profile, plan, status, sub_status, trial_end, subscription, created_by)
  values (_new, _s, _n, _prof, _p, 'Ativa', 'Demonstração', _now + interval '14 days', jsonb_build_object(
    'id', 'sub_' || _new, 'storeId', _new, 'plan', _p, 'amount', public.plan_price(_p), 'status', 'Demonstração',
    'trialStartAt', to_char(_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'trialEndAt', to_char((_now + interval '14 days') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'billingDay', 15, 'nextDue', '', 'method', 'Pix', 'lastPaid', '', 'notes', 'Demonstração gratuita de 14 dias'), _uid);
  _owner := lower(trim(coalesce(_prof ->> 'ownerEmail', '')));
  if not _admin and _email <> '' then
    insert into public.establishment_members (establishment_id, user_id, email, name, role, status)
    values (_new, _uid, _email, coalesce(nullif(_prof ->> 'responsible', ''), _email), 'Administrador da loja', 'Ativo');
  elsif _admin and _owner <> '' then
    insert into public.establishment_members (establishment_id, email, name, role, status)
    values (_new, _owner, coalesce(nullif(_prof ->> 'responsible', ''), _owner), 'Administrador da loja', 'Ativo');
  end if;
  insert into public.establishment_data (establishment_id, collection, data) values
    (_new, 'storeSettings', '{"minimum":20,"deliveryFee":5,"prep":40,"accepts":true,"delivery":true,"pickup":true,"payments":["PIX","Dinheiro","Cartão na entrega"]}'::jsonb),
    (_new, 'products', '[]'::jsonb);
  return _new;
end $$;

create or replace function public.place_order(_slug text, _order jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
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
end $$;
