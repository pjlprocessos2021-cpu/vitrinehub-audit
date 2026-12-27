-- Roles ---------------------------------------------------------------
create type public.app_role as enum ('platform_admin');

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;
create policy "Users read own roles" on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;

create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'platform_admin')
$$;
revoke execute on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated, service_role;

-- Plans (approved commercial plans) -----------------------------------
create or replace function public.plan_level(_plan text)
returns int language sql immutable set search_path = public as $$
  select case _plan when 'Simples' then 1 when 'WhatsApp' then 2 when 'Administrativo' then 3 else 0 end
$$;
create or replace function public.plan_user_limit(_plan text)
returns int language sql immutable set search_path = public as $$
  select case _plan when 'Administrativo' then 3 else 1 end
$$;
create or replace function public.plan_price(_plan text)
returns numeric language sql immutable set search_path = public as $$
  select case _plan when 'Simples' then 49.90 when 'WhatsApp' then 79.90 else 129.90 end
$$;

-- Establishments -------------------------------------------------------
create table public.establishments (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  profile jsonb not null default '{}'::jsonb,
  plan text not null default 'Administrativo' check (plan in ('Simples','WhatsApp','Administrativo')),
  status text not null default 'Ativa',
  sub_status text not null default 'Demonstração',
  trial_end timestamptz not null default (now() + interval '14 days'),
  next_due date,
  subscription jsonb not null default '{}'::jsonb,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, update on public.establishments to authenticated;
grant all on public.establishments to service_role;
alter table public.establishments enable row level security;

create table public.establishment_members (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  user_id uuid,
  email text not null,
  name text not null default '',
  phone text not null default '',
  role text not null default 'Atendente' check (role in ('Administrador da loja','Gerente','Atendente','Visualizador')),
  status text not null default 'Ativo' check (status in ('Ativo','Suspenso')),
  created_at timestamptz not null default now(),
  unique (establishment_id, email)
);
create index establishment_members_user_idx on public.establishment_members (user_id, establishment_id);
create index establishment_members_email_idx on public.establishment_members (email);
grant select, insert, update, delete on public.establishment_members to authenticated;
grant all on public.establishment_members to service_role;
alter table public.establishment_members enable row level security;

create table public.establishment_data (
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  collection text not null,
  data jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (establishment_id, collection)
);
grant select, insert, update on public.establishment_data to authenticated;
grant all on public.establishment_data to service_role;
alter table public.establishment_data enable row level security;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  code text not null,
  tracking_token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  status text not null default 'Novo',
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (establishment_id, code)
);
create index orders_establishment_created_idx on public.orders (establishment_id, created_at desc);
grant select, insert, update on public.orders to authenticated;
grant all on public.orders to service_role;
alter table public.orders enable row level security;

create table public.platform_data (
  key text primary key,
  data jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
grant select, insert, update on public.platform_data to authenticated;
grant all on public.platform_data to service_role;
alter table public.platform_data enable row level security;

-- Access helpers -------------------------------------------------------
create or replace function public.user_est_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select establishment_id from public.establishment_members
  where user_id = auth.uid() and status = 'Ativo'
$$;
revoke execute on function public.user_est_ids() from public, anon;
grant execute on function public.user_est_ids() to authenticated, service_role;

create or replace function public.member_role(_est uuid)
returns text language sql stable security definer set search_path = public as $$
  select role from public.establishment_members
  where establishment_id = _est and user_id = auth.uid() and status = 'Ativo' limit 1
$$;
revoke execute on function public.member_role(uuid) from public, anon;
grant execute on function public.member_role(uuid) to authenticated, service_role;

-- Access is on during the 14-day trial and, once paying, until 7 days after the due date.
create or replace function public.est_active(_est uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select e.status <> 'Suspensa' and case
      when e.sub_status = 'Demonstração' then e.trial_end > now()
      when e.sub_status in ('Ativa','Atrasada','Pendente') then e.next_due is null or current_date <= e.next_due + 7
      else false end
    from public.establishments e where e.id = _est), false)
$$;
revoke execute on function public.est_active(uuid) from public, anon;
grant execute on function public.est_active(uuid) to authenticated, service_role;

create or replace function public.can_write(_est uuid, _collection text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_platform_admin() or coalesce((
    select public.est_active(_est) and case
      when _collection in ('payments','trialEvents','auditEvents','signupRequests') then false
      when m.role = 'Visualizador' then false
      when _collection in ('products','storeSettings') then m.role in ('Administrador da loja','Gerente')
      when public.plan_level(e.plan) < 3 then false
      when _collection in ('coupons','crmCampaigns','suppliers','recipes','purchaseOrders','supplierPriceHistory','loyaltySettings')
        then m.role in ('Administrador da loja','Gerente')
      else true end
    from public.establishment_members m
    join public.establishments e on e.id = m.establishment_id
    where m.establishment_id = _est and m.user_id = auth.uid() and m.status = 'Ativo'
    limit 1), false)
$$;
revoke execute on function public.can_write(uuid, text) from public, anon;
grant execute on function public.can_write(uuid, text) to authenticated, service_role;

-- Policies -------------------------------------------------------------
create policy "Members read their establishments" on public.establishments for select to authenticated
  using (id in (select public.user_est_ids()) or (select public.is_platform_admin()));
create policy "Store admins update their establishment" on public.establishments for update to authenticated
  using ((select public.is_platform_admin()) or (id in (select public.user_est_ids()) and public.member_role(id) = 'Administrador da loja'))
  with check ((select public.is_platform_admin()) or (id in (select public.user_est_ids()) and public.member_role(id) = 'Administrador da loja'));

create policy "Members read their team" on public.establishment_members for select to authenticated
  using (establishment_id in (select public.user_est_ids()) or user_id = (select auth.uid()) or (select public.is_platform_admin()));
create policy "Store admins add team" on public.establishment_members for insert to authenticated
  with check ((select public.is_platform_admin()) or (public.member_role(establishment_id) = 'Administrador da loja' and public.est_active(establishment_id)));
create policy "Store admins edit team" on public.establishment_members for update to authenticated
  using ((select public.is_platform_admin()) or (public.member_role(establishment_id) = 'Administrador da loja' and public.est_active(establishment_id)))
  with check ((select public.is_platform_admin()) or (public.member_role(establishment_id) = 'Administrador da loja' and public.est_active(establishment_id)));
create policy "Store admins remove team" on public.establishment_members for delete to authenticated
  using ((select public.is_platform_admin()) or (public.member_role(establishment_id) = 'Administrador da loja' and public.est_active(establishment_id)));

create policy "Members read store data" on public.establishment_data for select to authenticated
  using (establishment_id in (select public.user_est_ids()) or (select public.is_platform_admin()));
create policy "Members add store data" on public.establishment_data for insert to authenticated
  with check (public.can_write(establishment_id, collection));
create policy "Members edit store data" on public.establishment_data for update to authenticated
  using (public.can_write(establishment_id, collection))
  with check (public.can_write(establishment_id, collection));

create policy "Members read orders" on public.orders for select to authenticated
  using (establishment_id in (select public.user_est_ids()) or (select public.is_platform_admin()));
create policy "Members add orders" on public.orders for insert to authenticated
  with check (public.can_write(establishment_id, 'orders'));
create policy "Members edit orders" on public.orders for update to authenticated
  using (public.can_write(establishment_id, 'orders'))
  with check (public.can_write(establishment_id, 'orders'));

create policy "Platform admins read platform data" on public.platform_data for select to authenticated
  using ((select public.is_platform_admin()));
create policy "Platform admins add platform data" on public.platform_data for insert to authenticated
  with check ((select public.is_platform_admin()));
create policy "Platform admins edit platform data" on public.platform_data for update to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));

-- Triggers -------------------------------------------------------------
-- Plan, status and billing fields change only through the platform admin.
create or replace function public.establishments_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_platform_admin() then
    new.plan := old.plan; new.status := old.status; new.sub_status := old.sub_status;
    new.trial_end := old.trial_end; new.next_due := old.next_due;
    new.subscription := old.subscription; new.created_by := old.created_by;
  end if;
  new.slug := lower(new.slug);
  if new.slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(new.slug) > 60 then
    raise exception 'Identificador da loja inválido.';
  end if;
  if length(new.name) < 1 or length(new.name) > 120 then
    raise exception 'Nome do estabelecimento inválido.';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger establishments_guard before update on public.establishments
  for each row execute function public.establishments_guard();

create or replace function public.establishment_members_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare _plan text; _active int;
begin
  new.email := lower(trim(new.email));
  if new.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(new.email) > 200 then
    raise exception 'E-mail inválido.';
  end if;
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      if new.user_id is distinct from auth.uid() then new.user_id := null; end if;
    else
      if new.establishment_id <> old.establishment_id then
        raise exception 'Não é possível mover um usuário para outra loja.';
      end if;
      if new.email <> old.email and old.user_id is distinct from auth.uid() then
        new.user_id := null;
      elsif new.user_id is distinct from old.user_id and new.user_id is distinct from auth.uid() then
        new.user_id := old.user_id;
      end if;
    end if;
  end if;
  if new.status = 'Ativo' then
    select plan into _plan from public.establishments where id = new.establishment_id;
    select count(*) into _active from public.establishment_members
      where establishment_id = new.establishment_id and status = 'Ativo' and id <> new.id;
    if _active + 1 > public.plan_user_limit(_plan) then
      raise exception 'Limite do plano %: % usuário(s).', _plan, public.plan_user_limit(_plan);
    end if;
  end if;
  return new;
end $$;
create trigger establishment_members_guard before insert or update on public.establishment_members
  for each row execute function public.establishment_members_guard();
revoke execute on function public.establishment_members_guard() from public, anon, authenticated;

-- Session bootstrap ------------------------------------------------------
-- Links invitations by e-mail to the signed-in user; the first user ever becomes platform admin.
create or replace function public.vh_bootstrap()
returns jsonb language plpgsql security definer set search_path = public as $$
declare _uid uuid := auth.uid(); _email text := lower(coalesce(auth.jwt() ->> 'email', '')); _admin boolean;
begin
  if _uid is null then raise exception 'Faça login para continuar.'; end if;
  if _email <> '' then
    update public.establishment_members set user_id = _uid where user_id is null and email = _email;
  end if;
  perform pg_advisory_xact_lock(7412001);
  if not exists (select 1 from public.user_roles where role = 'platform_admin') then
    insert into public.user_roles (user_id, role) values (_uid, 'platform_admin') on conflict do nothing;
  end if;
  select exists (select 1 from public.user_roles where user_id = _uid and role = 'platform_admin') into _admin;
  return jsonb_build_object('is_platform_admin', _admin, 'email', _email);
end $$;
revoke execute on function public.vh_bootstrap() from public, anon;
grant execute on function public.vh_bootstrap() to authenticated, service_role;

create or replace function public.create_establishment(_id uuid, _name text, _slug text, _profile jsonb, _plan text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  _uid uuid := auth.uid(); _email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  _admin boolean; _p text; _s text := lower(trim(coalesce(_slug, ''))); _n text := trim(coalesce(_name, ''));
  _owner text; _now timestamptz := now(); _prof jsonb := coalesce(_profile, '{}'::jsonb);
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
  if not _admin and exists (select 1 from public.establishment_members
      where user_id = _uid and role = 'Administrador da loja') then
    raise exception 'Sua conta já possui um estabelecimento. Fale com o VitrineHub para cadastrar outro.';
  end if;
  insert into public.establishments (id, slug, name, profile, plan, status, sub_status, trial_end, subscription, created_by)
  values (coalesce(_id, gen_random_uuid()), _s, _n, _prof, _p, 'Ativa', 'Demonstração', _now + interval '14 days', '{}'::jsonb, _uid)
  returning id into _id;
  update public.establishments set subscription = jsonb_build_object(
    'id', 'sub_' || _id, 'storeId', _id, 'plan', _p, 'amount', public.plan_price(_p), 'status', 'Demonstração',
    'trialStartAt', to_char(_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'trialEndAt', to_char((_now + interval '14 days') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'billingDay', 15, 'nextDue', '', 'method', 'Pix', 'lastPaid', '', 'notes', 'Demonstração gratuita de 14 dias')
  where id = _id;
  _owner := lower(trim(coalesce(_prof ->> 'ownerEmail', '')));
  if not _admin and _email <> '' then
    insert into public.establishment_members (establishment_id, user_id, email, name, role, status)
    values (_id, _uid, _email, coalesce(nullif(_prof ->> 'responsible', ''), _email), 'Administrador da loja', 'Ativo');
  elsif _admin and _owner <> '' then
    insert into public.establishment_members (establishment_id, email, name, role, status)
    values (_id, _owner, coalesce(nullif(_prof ->> 'responsible', ''), _owner), 'Administrador da loja', 'Ativo');
  end if;
  insert into public.establishment_data (establishment_id, collection, data) values
    (_id, 'storeSettings', '{"minimum":20,"deliveryFee":5,"prep":40,"accepts":true,"delivery":true,"pickup":true,"payments":["PIX","Dinheiro","Cartão na entrega"]}'::jsonb),
    (_id, 'products', '[]'::jsonb);
  return _id;
end $$;
revoke execute on function public.create_establishment(uuid, text, text, jsonb, text) from public, anon;
grant execute on function public.create_establishment(uuid, text, text, jsonb, text) to authenticated, service_role;

-- Public menu, orders and tracking (no sign-in) ----------------------------
create or replace function public.public_menu(_slug text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'store', jsonb_build_object('name', e.name, 'slug', e.slug, 'category', e.profile ->> 'category',
      'city', e.profile ->> 'city', 'address', e.profile ->> 'address', 'whatsapp', e.profile ->> 'whatsapp',
      'logo', e.profile ->> 'logo', 'logoUrl', e.profile ->> 'logoUrl', 'color', e.profile ->> 'color'),
    'available', public.est_active(e.id),
    'cart', public.est_active(e.id) and public.plan_level(e.plan) >= 2,
    'onlineOrders', public.est_active(e.id) and public.plan_level(e.plan) >= 3,
    'settings', coalesce((select d.data from public.establishment_data d
      where d.establishment_id = e.id and d.collection = 'storeSettings'), '{}'::jsonb),
    'products', case when public.est_active(e.id) then coalesce((
      select jsonb_agg(jsonb_build_object('id', p ->> 'id', 'name', p ->> 'name', 'category', p ->> 'category',
        'description', p ->> 'description', 'price', p -> 'price', 'image', p ->> 'image'))
      from public.establishment_data d, jsonb_array_elements(d.data) p
      where d.establishment_id = e.id and d.collection = 'products' and jsonb_typeof(d.data) = 'array'
        and coalesce(p ->> 'active', 'true') <> 'false'), '[]'::jsonb) else '[]'::jsonb end)
  from public.establishments e where e.slug = lower(trim(_slug))
$$;
revoke execute on function public.public_menu(text) from public;
grant execute on function public.public_menu(text) to anon, authenticated, service_role;

create or replace function public.place_order(_slug text, _order jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e public.establishments; cfg jsonb; prods jsonb; it jsonb; p jsonb;
  items jsonb := '[]'::jsonb; items_total numeric := 0; qty int; fee numeric := 0;
  subtotal numeric; discount numeric := 0; total numeric; cpn jsonb; ccode text;
  cname text := trim(coalesce(_order ->> 'name', '')); cphone text := trim(coalesce(_order ->> 'phone', ''));
  otype text := coalesce(_order ->> 'type', ''); addr text := trim(coalesce(_order ->> 'address', ''));
  pay text := coalesce(_order ->> 'payment', ''); notes text := left(coalesce(_order ->> 'notes', ''), 500);
  code text; token text; _now timestamptz := now(); tries int := 0;
begin
  select * into e from public.establishments where slug = lower(trim(_slug));
  if not found or not public.est_active(e.id) then raise exception 'Loja indisponível no momento.'; end if;
  if public.plan_level(e.plan) < 3 then raise exception 'Esta loja recebe pedidos pelo WhatsApp.'; end if;
  select data into cfg from public.establishment_data where establishment_id = e.id and collection = 'storeSettings';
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
  if jsonb_typeof(cfg -> 'payments') = 'array' and jsonb_array_length(cfg -> 'payments') > 0
     and not (cfg -> 'payments') ? pay then raise exception 'Forma de pagamento indisponível.'; end if;
  if length(pay) < 1 or length(pay) > 60 then raise exception 'Escolha a forma de pagamento.'; end if;
  if jsonb_typeof(_order -> 'items') <> 'array' or jsonb_array_length(_order -> 'items') < 1
     or jsonb_array_length(_order -> 'items') > 60 then raise exception 'Seu carrinho está vazio.'; end if;
  select data into prods from public.establishment_data where establishment_id = e.id and collection = 'products';
  for it in select * from jsonb_array_elements(_order -> 'items') loop
    qty := coalesce((it ->> 'qty')::int, 0);
    if qty < 1 or qty > 99 then raise exception 'Quantidade inválida.'; end if;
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
  token := replace(gen_random_uuid()::text, '-', '');
  loop
    tries := tries + 1;
    code := 'WEB-' || lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from public.orders where establishment_id = e.id and orders.code = code) or tries > 8;
  end loop;
  insert into public.orders (establishment_id, code, tracking_token, status, data, created_at, updated_at)
  values (e.id, code, token, 'Novo', jsonb_build_object(
    'id', code, 'trackingToken', token, 'storeId', e.id, 'customer', cname, 'phone', cphone, 'type', otype,
    'address', addr, 'items', items, 'subtotal', subtotal, 'total', total, 'coupon', case when cpn is null then '' else ccode end,
    'discount', discount, 'status', 'Novo',
    'statusHistory', jsonb_build_array(jsonb_build_object('status', 'Novo',
      'at', to_char(_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'source', 'Cardápio público')),
    'payment', pay, 'time', to_char(_now at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'),
    'createdAt', to_char(_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'notes', notes), _now, _now);
  return jsonb_build_object('code', code, 'token', token, 'total', total, 'subtotal', subtotal, 'discount', discount);
end $$;
revoke execute on function public.place_order(text, jsonb) from public;
grant execute on function public.place_order(text, jsonb) to anon, authenticated, service_role;

create or replace function public.track_order(_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'code', o.code, 'status', coalesce(o.data ->> 'status', o.status), 'type', o.data ->> 'type',
    'customer', split_part(coalesce(o.data ->> 'customer', ''), ' ', 1), 'items', coalesce(o.data -> 'items', '[]'::jsonb),
    'total', o.data -> 'total', 'payment', o.data ->> 'payment', 'driverName', o.data ->> 'driverName',
    'store', jsonb_build_object('name', e.name, 'slug', e.slug, 'logo', e.profile ->> 'logo',
      'logoUrl', e.profile ->> 'logoUrl', 'color', e.profile ->> 'color', 'whatsapp', e.profile ->> 'whatsapp'))
  from public.orders o join public.establishments e on e.id = o.establishment_id
  where length(_token) >= 16 and o.tracking_token = _token
$$;
revoke execute on function public.track_order(text) from public;
grant execute on function public.track_order(text) to anon, authenticated, service_role;

-- Storage: each store's team manages files under its own folder -----------------
create policy "Store team reads store media" on storage.objects for select to authenticated
  using (bucket_id = 'store-media' and ((select public.is_platform_admin())
    or (storage.foldername(name))[1] in (select public.user_est_ids()::text)));
create policy "Store team uploads store media" on storage.objects for insert to authenticated
  with check (bucket_id = 'store-media' and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
    and public.can_write(((storage.foldername(name))[1])::uuid, 'products'));
create policy "Store team replaces store media" on storage.objects for update to authenticated
  using (bucket_id = 'store-media' and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
    and public.can_write(((storage.foldername(name))[1])::uuid, 'products'))
  with check (bucket_id = 'store-media' and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
    and public.can_write(((storage.foldername(name))[1])::uuid, 'products'));
create policy "Store team removes store media" on storage.objects for delete to authenticated
  using (bucket_id = 'store-media' and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
    and public.can_write(((storage.foldername(name))[1])::uuid, 'products'));
