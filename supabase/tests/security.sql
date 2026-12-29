-- Run in a disposable Supabase project AFTER both migrations. No persistent changes.
begin;
do $$
begin
  if has_function_privilege('anon', 'public.submit_order_request(text,text,text,date,text,text,text,text,text,text,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.submit_order_request(text,text,text,date,text,text,text,text,text,text,jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.submit_verified_order(uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.submit_verified_order(uuid,jsonb)', 'EXECUTE') then
    raise exception 'Order verification bypass exists';
  end if;
  if not has_function_privilege('service_role', 'public.submit_verified_order(uuid,jsonb)', 'EXECUTE') then raise exception 'Edge service cannot submit'; end if;
  if has_table_privilege('anon', 'public.inventory', 'SELECT') or has_table_privilege('anon', 'public.orders', 'SELECT')
    or has_table_privilege('anon', 'public.expenses', 'SELECT') then raise exception 'Private data readable by guest'; end if;
  if has_table_privilege('authenticated', 'public.admin_users', 'INSERT') then raise exception 'Self-promotion possible'; end if;
  if has_function_privilege('anon', 'public.confirm_order(uuid,integer,integer)', 'EXECUTE') then raise exception 'Guest can execute confirmation'; end if;
end;
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
do $$
begin
  if public.is_shop_admin() then raise exception 'Unlisted identity granted owner role'; end if;
  if exists(select 1 from public.inventory) or exists(select 1 from public.orders) or exists(select 1 from public.expenses) then
    raise exception 'Unlisted identity sees private records';
  end if;
  begin
    perform public.confirm_order('11111111-1111-4111-8111-111111111111',0,0);
    raise exception 'Unexpected confirmation success';
  exception when raise_exception then
    if SQLERRM <> 'Not authorized' then raise; end if;
  end;
end;
$$;
rollback;
