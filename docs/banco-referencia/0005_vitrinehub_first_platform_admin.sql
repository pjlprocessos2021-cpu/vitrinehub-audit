-- Primeiro Administrador Geral INFORTEC. Referência: NÃO aplicado. Depende de 0000-0004 (public.user_roles).
-- Não cria tabela nem altera dados existentes; acrescenta duas funções.

-- Informa se já existe um Administrador Geral (sem revelar quem é).
create or replace function public.platform_admin_exists()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.user_roles where role = 'platform_admin')
$$;
revoke execute on function public.platform_admin_exists() from public, anon;
grant execute on function public.platform_admin_exists() to authenticated, service_role;

-- Concede o papel somente enquanto não existir nenhum Administrador Geral.
-- Só o servidor do aplicativo pode chamar, depois de conferir a sessão e o código de instalação.
create or replace function public.claim_first_platform_admin(_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if _user_id is null then return false; end if;
  -- Duas tentativas simultâneas: só a primeira passa.
  perform pg_advisory_xact_lock(hashtext('vitrinehub_first_platform_admin'));
  if exists (select 1 from public.user_roles where role = 'platform_admin') then
    return false;
  end if;
  insert into public.user_roles (user_id, role) values (_user_id, 'platform_admin');
  return true;
end $$;
revoke execute on function public.claim_first_platform_admin(uuid) from public, anon, authenticated;
grant execute on function public.claim_first_platform_admin(uuid) to service_role;
