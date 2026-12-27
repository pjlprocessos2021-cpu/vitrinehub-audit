revoke execute on function public.place_order(text, jsonb) from public, anon, authenticated;
grant execute on function public.place_order(text, jsonb) to service_role;

create or replace function public.vh_bootstrap()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare _uid uuid := auth.uid(); _email text := lower(coalesce(auth.jwt() ->> 'email', '')); _admin boolean;
begin
  if _uid is null then raise exception 'Faça login para continuar.'; end if;
  if _email <> '' then
    update public.establishment_members set user_id = _uid where user_id is null and email = _email;
  end if;
  select exists (select 1 from public.user_roles where user_id = _uid and role = 'platform_admin') into _admin;
  return jsonb_build_object('is_platform_admin', _admin, 'email', _email);
end $function$;

revoke execute on function public.vh_bootstrap() from public, anon;
grant execute on function public.vh_bootstrap() to authenticated, service_role;