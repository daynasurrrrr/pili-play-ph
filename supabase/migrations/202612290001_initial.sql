-- Pili Play PH: public catalog, private inventory and seller-managed orders.
-- Run this in a new Supabase project's SQL editor before deploying the storefront.

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function public.is_shop_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid());
$$;

revoke all on function public.is_shop_admin() from public;
grant execute on function public.is_shop_admin() to anon, authenticated;

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  category text not null default 'other',
  batch text not null default '',
  age_label text,
  min_age_months integer check (min_age_months is null or min_age_months >= 0),
  warnings text not null default '',
  status text not null default 'hidden' check (status in ('in_stock', 'coming_soon', 'hidden', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  name text not null default 'Standard',
  detail text not null default '',
  price integer not null check (price >= 0),
  photo_url text,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.product_codes (
  product_id uuid primary key references public.products(id) on delete cascade,
  code text not null unique
);

create table if not exists public.variant_codes (
  variant_id uuid primary key references public.product_variants(id) on delete cascade,
  code text not null unique
);

create table if not exists public.inventory (
  variant_id uuid primary key references public.product_variants(id) on delete cascade,
  stock_on_hand integer not null default 0 check (stock_on_hand >= 0),
  reserved integer not null default 0 check (reserved >= 0 and reserved <= stock_on_hand),
  purchase_cost_yuan numeric(12,2) not null default 0 check (purchase_cost_yuan >= 0),
  yuan_to_peso numeric(12,4) not null default 0 check (yuan_to_peso >= 0),
  purchase_cost integer not null default 0 check (purchase_cost >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_code text not null unique default ('PP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  customer_name text not null,
  phone text not null,
  fulfillment text not null check (fulfillment in ('pickup', 'delivery')),
  requested_date date not null,
  requested_time text not null default '',
  delivery_address text not null default '',
  map_link text not null default '',
  landmark text not null default '',
  payment_method text not null check (payment_method in ('cash', 'maribank', 'bank')),
  status text not null default 'request_submitted' check (status in ('request_submitted', 'awaiting_payment', 'cash_due_at_pickup', 'paid', 'for_pickup', 'completed', 'cancelled')),
  subtotal integer not null default 0 check (subtotal >= 0),
  delivery_fee integer check (delivery_fee is null or delivery_fee >= 0),
  discount integer not null default 0 check (discount >= 0),
  paid_amount integer not null default 0 check (paid_amount >= 0),
  payment_deadline timestamptz,
  hold_expires_at timestamptz,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete set null,
  product_code text not null,
  product_name text not null,
  product_batch text not null default '',
  variant_name text not null,
  quantity integer not null check (quantity > 0),
  unit_price integer not null check (unit_price >= 0),
  unit_cost integer not null default 0 check (unit_cost >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  description text not null,
  amount integer not null check (amount >= 0),
  category text not null default 'other',
  incurred_on date not null default (timezone('Asia/Manila', now())::date),
  created_at timestamptz not null default now()
);

create table if not exists public.inventory_adjustments (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  adjustment integer not null,
  reason text not null,
  adjusted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists product_variants_product_id_idx on public.product_variants(product_id);
create index if not exists orders_created_at_idx on public.orders(created_at desc);
create index if not exists orders_status_idx on public.orders(status);
create index if not exists order_lines_order_id_idx on public.order_lines(order_id);

alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.product_codes enable row level security;
alter table public.variant_codes enable row level security;
alter table public.inventory enable row level security;
alter table public.orders enable row level security;
alter table public.order_lines enable row level security;
alter table public.expenses enable row level security;
alter table public.inventory_adjustments enable row level security;
alter table public.admin_users enable row level security;

drop policy if exists "Admins read admin membership" on public.admin_users;
create policy "Admins read admin membership" on public.admin_users
  for select to authenticated using (public.is_shop_admin());
revoke all on public.admin_users from public, anon, authenticated;
grant select on public.admin_users to authenticated;

drop policy if exists "Public reads published products" on public.products;
create policy "Public reads published products" on public.products
  for select to anon, authenticated using (status in ('in_stock', 'coming_soon'));
drop policy if exists "Admins manage products" on public.products;
create policy "Admins manage products" on public.products
  for all to authenticated using (public.is_shop_admin()) with check (public.is_shop_admin());

drop policy if exists "Public reads published variants" on public.product_variants;
create policy "Public reads published variants" on public.product_variants
  for select to anon, authenticated using (
    active and exists (
      select 1 from public.products p
      where p.id = product_id and p.status in ('in_stock', 'coming_soon')
    )
  );
drop policy if exists "Admins manage variants" on public.product_variants;
create policy "Admins manage variants" on public.product_variants
  for all to authenticated using (public.is_shop_admin()) with check (public.is_shop_admin());

drop policy if exists "Admins manage product codes" on public.product_codes;
create policy "Admins manage product codes" on public.product_codes
  for all to authenticated using (public.is_shop_admin()) with check (public.is_shop_admin());
drop policy if exists "Admins manage variant codes" on public.variant_codes;
create policy "Admins manage variant codes" on public.variant_codes
  for all to authenticated using (public.is_shop_admin()) with check (public.is_shop_admin());

drop policy if exists "Admins manage inventory" on public.inventory;
create policy "Admins manage inventory" on public.inventory
  for all to authenticated using (public.is_shop_admin()) with check (public.is_shop_admin());

drop policy if exists "Admins read and manage orders" on public.orders;
create policy "Admins read and manage orders" on public.orders
  for all to authenticated using (public.is_shop_admin()) with check (public.is_shop_admin());
drop policy if exists "Admins read and manage order lines" on public.order_lines;
create policy "Admins read and manage order lines" on public.order_lines
  for all to authenticated using (public.is_shop_admin()) with check (public.is_shop_admin());
drop policy if exists "Admins manage expenses" on public.expenses;
create policy "Admins manage expenses" on public.expenses
  for all to authenticated using (public.is_shop_admin()) with check (public.is_shop_admin());
drop policy if exists "Admins read inventory adjustments" on public.inventory_adjustments;
create policy "Admins read inventory adjustments" on public.inventory_adjustments
  for select to authenticated using (public.is_shop_admin());

revoke select on public.products, public.product_variants from anon, authenticated;
grant select (id, name, description, category, age_label, min_age_months, warnings, status, created_at, updated_at)
  on public.products to anon;
grant select (id, product_id, name, detail, price, photo_url, sort_order, active, created_at)
  on public.product_variants to anon;
grant select on public.products, public.product_variants to authenticated;
grant select, insert, update, delete on public.products, public.product_variants to authenticated;
grant select, insert, update, delete on public.product_codes, public.variant_codes, public.inventory, public.orders, public.order_lines, public.expenses to authenticated;
grant select on public.inventory_adjustments to authenticated;
revoke all on public.product_codes, public.variant_codes, public.inventory, public.orders, public.order_lines, public.expenses, public.inventory_adjustments from anon;

create or replace function public.public_stock()
returns table (variant_id uuid, in_stock boolean)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select v.id, (i.stock_on_hand - i.reserved > 0)
  from public.product_variants v
  join public.products p on p.id = v.product_id
  join public.inventory i on i.variant_id = v.id
  where v.active and p.status = 'in_stock';
$$;

revoke all on function public.public_stock() from public;
grant execute on function public.public_stock() to anon, authenticated;

create or replace function public.can_request_quantity(p_variant_id uuid, p_quantity integer)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    p_quantity between 1 and 20
      and p.status = 'in_stock'
      and v.active
      and i.stock_on_hand - i.reserved >= p_quantity,
    false
  )
  from public.product_variants v
  join public.products p on p.id = v.product_id
  join public.inventory i on i.variant_id = v.id
  where v.id = p_variant_id;
$$;

revoke all on function public.can_request_quantity(uuid, integer) from public;
grant execute on function public.can_request_quantity(uuid, integer) to anon, authenticated;

create or replace function public.submit_order_request(
  p_customer_name text,
  p_phone text,
  p_fulfillment text,
  p_requested_date date,
  p_requested_time text,
  p_delivery_address text,
  p_map_link text,
  p_landmark text,
  p_payment_method text,
  p_note text,
  p_lines jsonb
)
returns table (order_id uuid, order_code text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order_id uuid;
  v_order_code text;
  v_subtotal integer;
  v_line record;
begin
  if length(trim(coalesce(p_customer_name, ''))) < 2 or length(trim(coalesce(p_phone, ''))) < 7 then
    raise exception 'Enter your name and a valid contact number';
  end if;
  if p_fulfillment not in ('pickup', 'delivery') then raise exception 'Choose pickup or delivery'; end if;
  if p_requested_date < timezone('Asia/Manila', now())::date then raise exception 'Choose today or a future date'; end if;
  if coalesce(trim(p_requested_time), '') = '' then raise exception 'Choose your preferred time'; end if;
  if p_requested_time::time > time '21:00' and p_fulfillment = 'delivery'
    and p_requested_date = timezone('Asia/Manila', now())::date then
    raise exception 'Same-day delivery requests close at 9 PM';
  end if;
  if p_payment_method not in ('cash', 'maribank', 'bank') then raise exception 'Choose a payment method'; end if;
  if p_fulfillment = 'delivery' and length(trim(coalesce(p_delivery_address, ''))) < 6 then
    raise exception 'Enter your complete delivery address';
  end if;
  if p_fulfillment = 'pickup' and p_payment_method = 'cash' and p_requested_date <> timezone('Asia/Manila', now())::date then
    raise exception 'Cash is available for same-day pickup only';
  end if;
  if p_fulfillment = 'pickup' and p_payment_method = 'cash' and p_requested_time::time > time '20:00' then
    raise exception 'Cash pickup must be completed by 8 PM';
  end if;
  if p_fulfillment = 'delivery' and p_payment_method = 'cash' then raise exception 'Cash on delivery is not available'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Your basket is empty';
  end if;
  if jsonb_array_length(p_lines) > 100 then raise exception 'Your basket has too many lines'; end if;

  if exists (
    select 1 from jsonb_to_recordset(p_lines) as x(variant_id uuid, quantity integer)
    where x.variant_id is null or x.quantity is null or x.quantity < 1 or x.quantity > 20
  ) then raise exception 'Check item quantities and try again'; end if;

  if exists (
    select 1
    from (
      select x.variant_id, sum(x.quantity)::integer as qty
      from jsonb_to_recordset(p_lines) as x(variant_id uuid, quantity integer)
      group by x.variant_id
    ) requested
    left join public.product_variants v on v.id = requested.variant_id and v.active
    left join public.products p on p.id = v.product_id and p.status = 'in_stock'
    left join public.inventory i on i.variant_id = v.id
    left join public.variant_codes vc on vc.variant_id = v.id
    left join public.product_codes pc on pc.product_id = p.id
    where requested.qty > 20 or v.id is null or p.id is null or i.variant_id is null or vc.variant_id is null or pc.product_id is null
      or i.stock_on_hand - i.reserved < requested.qty
  ) then raise exception 'An item or quantity changed. Refresh your basket and review it'; end if;

  select sum(v.price * requested.qty)::integer into v_subtotal
  from (
    select x.variant_id, sum(x.quantity)::integer as qty
    from jsonb_to_recordset(p_lines) as x(variant_id uuid, quantity integer)
    group by x.variant_id
  ) requested
  join public.product_variants v on v.id = requested.variant_id;

  insert into public.orders (
    customer_name, phone, fulfillment, requested_date, requested_time,
    delivery_address, map_link, landmark, payment_method, note, subtotal
  ) values (
    trim(p_customer_name), trim(p_phone), p_fulfillment, p_requested_date, coalesce(p_requested_time, ''),
    case when p_fulfillment = 'delivery' then trim(coalesce(p_delivery_address, '')) else '' end,
    case when p_fulfillment = 'delivery' then trim(coalesce(p_map_link, '')) else '' end,
    case when p_fulfillment = 'delivery' then trim(coalesce(p_landmark, '')) else '' end,
    p_payment_method, trim(coalesce(p_note, '')), v_subtotal
  ) returning id, orders.order_code into v_order_id, v_order_code;

  for v_line in
    select x.variant_id, sum(x.quantity)::integer as qty
    from jsonb_to_recordset(p_lines) as x(variant_id uuid, quantity integer)
    group by x.variant_id
  loop
    insert into public.order_lines (
      order_id, variant_id, product_code, product_name, product_batch, variant_name, quantity, unit_price
    )
    select v_order_id, v.id, vc.code, p.name, p.batch, v.name, v_line.qty, v.price
    from public.product_variants v
    join public.products p on p.id = v.product_id
    join public.variant_codes vc on vc.variant_id = v.id
    where v.id = v_line.variant_id;
  end loop;

  return query select v_order_id, v_order_code;
end;
$$;

revoke all on function public.submit_order_request(text, text, text, date, text, text, text, text, text, text, jsonb) from public;
grant execute on function public.submit_order_request(text, text, text, date, text, text, text, text, text, text, jsonb) to anon, authenticated;

create or replace function public.confirm_order(p_order_id uuid, p_delivery_fee integer, p_discount integer default 0)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_line record;
  v_deadline timestamptz;
begin
  if not public.is_shop_admin() then raise exception 'Not authorized'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.status <> 'request_submitted' then raise exception 'This request is no longer awaiting confirmation'; end if;
  if p_discount is null or p_discount < 0 or p_discount > v_order.subtotal then raise exception 'Check the discount amount'; end if;
  if p_delivery_fee < 0 then raise exception 'Delivery fee cannot be negative'; end if;
  if v_order.fulfillment = 'delivery' and p_delivery_fee is null then raise exception 'Enter the quoted delivery fee first'; end if;
  if v_order.fulfillment = 'pickup' and coalesce(p_delivery_fee, 0) <> 0 then raise exception 'Pickup has no delivery fee'; end if;
  if v_order.payment_method = 'cash' and (
    v_order.fulfillment <> 'pickup'
    or v_order.requested_date <> timezone('Asia/Manila', now())::date
    or timezone('Asia/Manila', now())::time >= time '20:00'
  ) then raise exception 'Cash is for same-day pickup before 8 PM only'; end if;

  for v_line in
    select variant_id, sum(quantity)::integer as qty
    from public.order_lines where order_id = p_order_id group by variant_id order by variant_id
  loop
    update public.inventory
      set reserved = reserved + v_line.qty, updated_at = now()
      where variant_id = v_line.variant_id and stock_on_hand - reserved >= v_line.qty;
    if not found then raise exception 'Stock changed; review availability before confirming'; end if;
    update public.order_lines l set unit_cost = i.purchase_cost
      from public.inventory i
      where l.order_id = p_order_id and l.variant_id = v_line.variant_id and i.variant_id = v_line.variant_id;
  end loop;

  if v_order.payment_method = 'cash' then
    v_deadline := ((timezone('Asia/Manila', now())::date + time '20:00') at time zone 'Asia/Manila');
    update public.orders set status = 'cash_due_at_pickup', delivery_fee = 0, discount = p_discount,
      hold_expires_at = v_deadline, payment_deadline = v_deadline, updated_at = now() where id = p_order_id;
  else
    v_deadline := now() + interval '30 minutes';
    update public.orders set status = 'awaiting_payment', delivery_fee = coalesce(p_delivery_fee, 0), discount = p_discount,
      hold_expires_at = v_deadline, payment_deadline = v_deadline, updated_at = now() where id = p_order_id;
  end if;
end;
$$;

revoke all on function public.confirm_order(uuid, integer, integer) from public;
grant execute on function public.confirm_order(uuid, integer, integer) to authenticated;

create or replace function public.set_order_status(p_order_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_line record;
begin
  if not public.is_shop_admin() then raise exception 'Not authorized'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;

  if p_status = 'paid' then
    if v_order.status not in ('awaiting_payment', 'cash_due_at_pickup') then raise exception 'This order cannot be marked paid'; end if;
    if v_order.payment_deadline < now() then raise exception 'Payment deadline passed; release the reservation before changing status'; end if;
    update public.orders set status = 'paid', paid_amount = subtotal - discount + coalesce(delivery_fee, 0),
      hold_expires_at = null, updated_at = now() where id = p_order_id;
  elsif p_status = 'for_pickup' then
    if v_order.status <> 'paid' then raise exception 'Verify payment before dispatch or pickup'; end if;
    update public.orders set status = 'for_pickup', updated_at = now() where id = p_order_id;
  elsif p_status = 'completed' then
    if v_order.status not in ('paid', 'for_pickup') then raise exception 'Mark payment received before completing'; end if;
    for v_line in select variant_id, sum(quantity)::integer as qty from public.order_lines where order_id = p_order_id group by variant_id loop
      update public.inventory set stock_on_hand = stock_on_hand - v_line.qty, reserved = reserved - v_line.qty, updated_at = now()
      where variant_id = v_line.variant_id and reserved >= v_line.qty and stock_on_hand >= v_line.qty;
      if not found then raise exception 'Inventory allocation is inconsistent; contact support'; end if;
    end loop;
    update public.orders set status = 'completed', hold_expires_at = null, updated_at = now() where id = p_order_id;
  elsif p_status = 'cancelled' then
    if v_order.status in ('completed', 'cancelled') then raise exception 'Completed or cancelled orders cannot be changed'; end if;
    if v_order.status in ('awaiting_payment', 'cash_due_at_pickup', 'paid', 'for_pickup') then
      for v_line in select variant_id, sum(quantity)::integer as qty from public.order_lines where order_id = p_order_id group by variant_id loop
        update public.inventory set reserved = reserved - v_line.qty, updated_at = now()
        where variant_id = v_line.variant_id and reserved >= v_line.qty;
        if not found then raise exception 'Inventory allocation is inconsistent; contact support'; end if;
      end loop;
    end if;
    update public.orders set status = 'cancelled', hold_expires_at = null, updated_at = now() where id = p_order_id;
  else
    raise exception 'Unsupported order status';
  end if;
end;
$$;

revoke all on function public.set_order_status(uuid, text) from public;
grant execute on function public.set_order_status(uuid, text) to authenticated;

create or replace function public.release_expired_holds()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order record;
  v_line record;
  v_released integer := 0;
begin
  if not public.is_shop_admin() then raise exception 'Not authorized'; end if;
  for v_order in
    select id from public.orders
    where status in ('awaiting_payment', 'cash_due_at_pickup')
      and hold_expires_at is not null and hold_expires_at <= now()
    for update
  loop
    for v_line in select variant_id, sum(quantity)::integer as qty from public.order_lines where order_id = v_order.id group by variant_id loop
      update public.inventory set reserved = reserved - v_line.qty, updated_at = now()
        where variant_id = v_line.variant_id and reserved >= v_line.qty;
      if not found then raise exception 'Inventory allocation is inconsistent; contact support'; end if;
    end loop;
    update public.orders set status = 'cancelled', hold_expires_at = null, updated_at = now() where id = v_order.id;
    v_released := v_released + 1;
  end loop;
  return v_released;
end;
$$;

revoke all on function public.release_expired_holds() from public;
grant execute on function public.release_expired_holds() to authenticated;

create or replace function public.extend_order_hold(p_order_id uuid, p_minutes integer)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_deadline timestamptz;
begin
  if not public.is_shop_admin() then raise exception 'Not authorized'; end if;
  if p_minutes < 1 or p_minutes > 1440 then raise exception 'Choose an extension from 1 minute to 24 hours'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.status not in ('awaiting_payment', 'cash_due_at_pickup') then
    raise exception 'Only an active unpaid reservation can be extended';
  end if;
  v_deadline := greatest(coalesce(v_order.hold_expires_at, now()), now()) + make_interval(mins => p_minutes);
  if v_order.payment_method = 'cash' then
    v_deadline := least(v_deadline, ((timezone('Asia/Manila', now())::date + time '20:00') at time zone 'Asia/Manila'));
  end if;
  if v_deadline <= now() then raise exception 'The same-day cash hold cannot be extended past 8 PM'; end if;
  update public.orders set hold_expires_at = v_deadline, payment_deadline = v_deadline, updated_at = now() where id = p_order_id;
  return v_deadline;
end;
$$;

revoke all on function public.extend_order_hold(uuid, integer) from public;
grant execute on function public.extend_order_hold(uuid, integer) to authenticated;

create or replace function public.adjust_inventory(p_variant_id uuid, p_stock_on_hand integer, p_reason text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_inventory public.inventory%rowtype;
begin
  if not public.is_shop_admin() then raise exception 'Not authorized'; end if;
  if p_stock_on_hand < 0 then raise exception 'Stock cannot be negative'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Enter why the stock is changing'; end if;
  select * into v_inventory from public.inventory where variant_id = p_variant_id for update;
  if not found then raise exception 'Inventory record not found'; end if;
  if p_stock_on_hand < v_inventory.reserved then raise exception 'Stock cannot be lower than the units currently reserved'; end if;
  update public.inventory set stock_on_hand = p_stock_on_hand, updated_at = now() where variant_id = p_variant_id;
  insert into public.inventory_adjustments (variant_id, adjustment, reason, adjusted_by)
    values (p_variant_id, p_stock_on_hand - v_inventory.stock_on_hand, trim(p_reason), auth.uid());
end;
$$;

revoke all on function public.adjust_inventory(uuid, integer, text) from public;
grant execute on function public.adjust_inventory(uuid, integer, text) to authenticated;

-- Owner-only photos. The bucket is public for image reads; uploads and deletes require admin auth.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-photos', 'product-photos', true, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
on conflict (id) do update set
  public = true,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public reads product photos" on storage.objects;
create policy "Public reads product photos" on storage.objects for select to anon, authenticated
  using (bucket_id = 'product-photos');
drop policy if exists "Admins upload product photos" on storage.objects;
create policy "Admins upload product photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-photos' and public.is_shop_admin());
drop policy if exists "Admins update product photos" on storage.objects;
create policy "Admins update product photos" on storage.objects for update to authenticated
  using (bucket_id = 'product-photos' and public.is_shop_admin())
  with check (bucket_id = 'product-photos' and public.is_shop_admin());
drop policy if exists "Admins delete product photos" on storage.objects;
create policy "Admins delete product photos" on storage.objects for delete to authenticated
  using (bucket_id = 'product-photos' and public.is_shop_admin());
