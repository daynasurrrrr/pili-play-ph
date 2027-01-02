alter table public.product_variants add column gallery text, add column demo text;
grant select (gallery,demo) on public.product_variants to anon,authenticated;
CREATE OR REPLACE FUNCTION public.save_listing(pid uuid, p jsonb, options jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb; vid uuid; keep uuid[]:='{}'; old_count integer; target integer;
begin
 if public.is_shop_admin() is not true then raise exception 'Owner access required'; end if;
 perform pg_advisory_xact_lock(583124,2);
 if coalesce(jsonb_array_length(options),0)=0 then raise exception 'Add at least one option'; end if;
 if pid is null then
 insert into public.products(name,category,status) values(p->>'name',p->>'category','hidden') returning id into pid;
 end if;
 update public.products set featured=coalesce((p->>'featured')::boolean,featured),name=p->>'name',category=p->>'category',batch=p->>'batch',description=p->>'description',
 contents=p->>'contents',skills=p->>'skills',materials=p->>'materials',badge=p->>'badge',gallery=p->>'gallery',demo=p->>'demo',
 min_age_months=(p->>'min_age_months')::integer,age_label=p->>'age_label',warnings=p->>'warnings',status=p->>'status',updated_at=now()
 where id=pid;
 if not found then raise exception 'Reopen this listing'; end if;
 if nullif(trim(p->>'product_code'),'') is null then
   delete from public.product_codes where product_id=pid;
 else
 insert into public.product_codes(product_id,code) values(pid,p->>'product_code') on conflict(product_id) do update set code=excluded.code;
 end if;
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
 gallery=case when v ? 'gallery' then nullif(v->>'gallery','') else gallery end,
 demo=case when v ? 'demo' then nullif(v->>'demo','') else demo end,
 photo_url=nullif(v->>'photo_url',''),sort_order=(v->>'sort_order')::integer,active=true where product_id=pid and id=vid;
 if not found then raise exception 'Invalid option'; end if;
 insert into public.variant_codes(variant_id,code) values(vid,v->>'variant_code') on conflict(variant_id) do update set code=excluded.code;
 keep:=array_append(keep,vid);
 end loop;
 if exists(select from public.product_variants a join public.inventory b on a.id=b.variant_id where a.product_id=pid and a.id<>all(keep) and b.reserved>0) then raise exception 'Cannot remove reserved options'; end if;
 update public.product_variants set active=false where product_id=pid and id<>all(keep);
 return pid;
end $function$
;
notify pgrst, 'reload schema';
