alter table public.products add column contents text default '', add column skills text default '', add column materials text default '', add column badge text default '', add column gallery text default '', add column demo text default '';
create function public.shop_options() returns table(variant_id uuid,in_stock boolean,remaining int,held boolean,code text,option_code text)
language sql stable security definer set search_path='' as $$
select v.id,coalesce(i.stock_on_hand>i.reserved,false),
case when i.stock_on_hand-i.reserved between 1 and 2 then i.stock_on_hand-i.reserved end,
coalesce(i.stock_on_hand=i.reserved and i.reserved>0,false),c.code,k.code
from public.products p join public.product_variants v on v.product_id=p.id
left join public.inventory i on i.variant_id=v.id
left join public.product_codes c on c.product_id=p.id
left join public.variant_codes k on k.variant_id=v.id
where v.active and p.status='in_stock'
$$;
revoke all on function public.shop_options() from public;
grant execute on function public.shop_options() to anon,authenticated;
create table public.shop_counts(product_id uuid references public.products on delete cascade,event text, hits bigint not null default 1,primary key(product_id,event));
alter table public.shop_counts enable row level security;
revoke all on public.shop_counts from anon,authenticated;
grant select on public.shop_counts to authenticated;
create policy owner_counts on public.shop_counts for select to authenticated using (public.is_shop_admin());
create function public.shop_click(item uuid,action text) returns void language sql security definer set search_path='' as $$
insert into public.shop_counts(product_id,event)
select id,action from public.products where id=item and status in ('in_stock','coming_soon') and action in ('view','add','message','interest')
on conflict(product_id,event) do update set hits=public.shop_counts.hits+1
$$;
revoke all on function public.shop_click(uuid,text) from public;
grant execute on function public.shop_click(uuid,text) to anon,authenticated;
