create table public.batch_preview(singleton boolean primary key default true check(singleton), content jsonb not null);
alter table public.batch_preview enable row level security;
create policy owner_preview on public.batch_preview for all to authenticated using(public.is_shop_admin()) with check(public.is_shop_admin());
revoke all on public.batch_preview from public,anon,authenticated;
grant select,insert,update on public.batch_preview to authenticated;
create function public.visible_preview() returns jsonb language sql stable security definer set search_path='' as $$
 select case when content->>'visible'='true' then jsonb_build_object(
 'label',content->>'label','heading',content->>'heading','intro',content->>'intro',
 'items',(select jsonb_agg(jsonb_build_object('name',v->>'name','photo',v->>'photo') order by i)
 from jsonb_array_elements(content->'items') with ordinality as e(v,i) where v->>'visible'='true'))
 else '{}'::jsonb end from public.batch_preview
$$;
grant execute on function public.visible_preview() to anon,authenticated;

create function public.save_listing(pid uuid,p jsonb,options jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare v jsonb; vid uuid; keep uuid[]:='{}'; old_count integer; target integer;
begin
 if public.is_shop_admin() is not true then raise exception 'Owner access required'; end if;
 perform pg_advisory_xact_lock(583124,2);
 if coalesce(jsonb_array_length(options),0)=0 then raise exception 'Add at least one option'; end if;
 if pid is null then
 insert into public.products(name,category,status) values(p->>'name',p->>'category','hidden') returning id into pid;
 end if;
 update public.products set name=p->>'name',category=p->>'category',batch=p->>'batch',description=p->>'description',
 contents=p->>'contents',skills=p->>'skills',materials=p->>'materials',badge=p->>'badge',gallery=p->>'gallery',demo=p->>'demo',
 min_age_months=(p->>'min_age_months')::integer,age_label=p->>'age_label',warnings=p->>'warnings',status=p->>'status',updated_at=now()
 where id=pid;
 if not found then raise exception 'Reopen this listing'; end if;
 insert into public.product_codes(product_id,code) values(pid,p->>'product_code') on conflict(product_id) do update set code=excluded.code;
 for v in select * from jsonb_array_elements(options) loop
 vid:=(v->>'id')::uuid;
 target:=(v->>'stock_on_hand')::integer;
 if vid is null then
 insert into public.product_variants(product_id,name,price) values(pid,v->>'name',(v->>'price')::integer) returning id into vid;
 insert into public.inventory(variant_id,stock_on_hand,purchase_cost) values(vid,target,(v->>'purchase_cost')::integer);
 else
 select stock_on_hand into old_count from public.inventory where variant_id=vid for update;
 if old_count is distinct from (v->>'original')::integer then raise exception 'Stock changed. Reopen this listing to see the latest count.'; end if;
 if old_count<>target then perform public.adjust_inventory(vid,target,'Product editor stock count'); end if;
 update public.inventory set purchase_cost=(v->>'purchase_cost')::integer where variant_id=vid;
 end if;
 update public.product_variants set name=v->>'name',detail=v->>'detail',price=(v->>'price')::integer,
 photo_url=nullif(v->>'photo_url',''),sort_order=(v->>'sort_order')::integer,active=true where product_id=pid and id=vid;
 if not found then raise exception 'Invalid option'; end if;
 insert into public.variant_codes(variant_id,code) values(vid,v->>'variant_code') on conflict(variant_id) do update set code=excluded.code;
 keep:=array_append(keep,vid);
 end loop;
 if exists(select from public.product_variants a join public.inventory b on a.id=b.variant_id where a.product_id=pid and a.id<>all(keep) and b.reserved>0) then raise exception 'Cannot remove reserved options'; end if;
 update public.product_variants set active=false where product_id=pid and id<>all(keep);
 return pid;
end $$;
revoke all on function public.save_listing(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.save_listing(uuid,jsonb,jsonb) to authenticated;
update storage.buckets set allowed_mime_types=allowed_mime_types||array['video/mp4','video/webm'],file_size_limit=52428800 where id='product-photos';
