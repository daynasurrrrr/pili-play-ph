alter table public.orders add column cancellation_reason text,
 add column cleanup_folder text check(cleanup_folder is null or cleanup_folder in ('Archived','Trash') and status='cancelled');
create function public.manage_order_cleanup(p_ids uuid[], p_action text, p_reason text default null)
returns void language plpgsql security definer set search_path='' as $$
declare r public.orders%rowtype; n int:=0;
begin
 if not public.is_shop_admin() then raise exception 'Not authorized'; end if;
 if coalesce(cardinality(p_ids),0) not between 1 and 100 then raise exception 'Select 1 to 100 orders'; end if;
 perform pg_advisory_xact_lock(583124,2);
 for r in select * from public.orders where id=any(p_ids) order by id for update loop
 n:=n+1;
 if p_action='Cancel' and r.status not in ('completed','cancelled') and cardinality(p_ids)=1 then
   perform public.set_order_status(r.id,'cancelled');
 elsif r.status<>'cancelled' then raise exception 'Only cancelled orders can be cleaned up';
 end if;
 if p_action in ('Cancel','Reason') and p_reason in ('Customer changed their mind','No response / Ghost buyer','Payment deadline expired','Duplicate order','Fake order','Test / Dummy order','Out of stock','Others') then
   update public.orders set cancellation_reason=p_reason where id=r.id;
 elsif p_action='Archive' and r.cleanup_folder is null then
   update public.orders set cleanup_folder='Archived' where id=r.id;
 elsif p_action='Trash' and r.cleanup_folder is distinct from 'Trash' and r.paid_amount=0 then
   update public.orders set cleanup_folder='Trash' where id=r.id;
 elsif p_action='Restore' and r.cleanup_folder is not null then
   update public.orders set cleanup_folder=null where id=r.id;
 elsif p_action='Delete' and r.cleanup_folder='Trash' and r.paid_amount=0 then
   delete from public.orders where id=r.id;
 else raise exception 'Check the reason and order status. Orders with payments cannot be trashed or deleted.';
 end if;
 end loop;
 if n<>cardinality(p_ids) then raise exception 'Order list changed. Refresh and retry.'; end if;
end $$;
revoke all on function public.manage_order_cleanup(uuid[],text,text) from public, anon;
grant execute on function public.manage_order_cleanup(uuid[],text,text) to authenticated;
notify pgrst,'reload schema';