-- All owner policies and privileged shop RPCs share this check.
create or replace function public.is_shop_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
 select coalesce(auth.jwt()->>'aal' = 'aal2', false)
   and exists (select 1 from public.admin_users a where a.user_id = auth.uid())
   and exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid()
               and f.status = 'verified' and f.factor_type = 'totp')
   and exists (select 1 from auth.sessions s where s.user_id = auth.uid()
               and s.id::text = auth.jwt()->>'session_id' and s.aal = 'aal2');
$$;
