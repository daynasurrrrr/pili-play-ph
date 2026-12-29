-- Apply after 202612290001_initial.sql. Fail safely if multiple owners exist.
begin;
create unique index if not exists one_shop_owner on public.admin_users ((true));

-- Public callers can no longer bypass the verified Edge Function.
revoke execute on function public.submit_order_request(text,text,text,date,text,text,text,text,text,text,jsonb)
  from public, anon, authenticated;
grant execute on function public.submit_order_request(text,text,text,date,text,text,text,text,text,text,jsonb)
  to service_role;

create table if not exists public.verified_order_requests (
  request_id uuid primary key,
  fingerprint text not null,
  phone_digest text not null,
  order_id uuid not null references public.orders(id) on delete cascade,
  order_code text not null,
  created_at timestamptz not null default now()
);
alter table public.verified_order_requests enable row level security;
revoke all on public.verified_order_requests from public, anon, authenticated;
create index if not exists verified_requests_time on public.verified_order_requests(created_at);
create index if not exists verified_requests_phone_time on public.verified_order_requests(phone_digest, created_at);

create or replace function public.submit_verified_order(p_request_id uuid, p_payload jsonb)
returns table (order_id uuid, order_code text)
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  existing public.verified_order_requests%rowtype;
  fp text;
  phone_hash text;
  phone_normalized text;
  result_row record;
begin
  if p_request_id is null or jsonb_typeof(p_payload) is distinct from 'object' then
    raise exception 'Invalid request';
  end if;
  -- Serialize the small shop's submissions so concurrent callers cannot skip rate limits.
  perform pg_advisory_xact_lock(583124, 1);
  fp := encode(sha256(convert_to(p_payload::text, 'UTF8')), 'hex');
  select * into existing from public.verified_order_requests r where r.request_id = p_request_id;
  if found then
    if existing.fingerprint <> fp then raise exception 'Request details changed'; end if;
    return query select existing.order_id, existing.order_code;
    return;
  end if;
  phone_normalized := regexp_replace(coalesce(p_payload->>'p_phone', ''), '[^0-9]', '', 'g');
  if phone_normalized ~ '^09[0-9]{9}$' then phone_normalized := '63' || substr(phone_normalized, 2); end if;
  if length(phone_normalized) not between 7 and 15 then raise exception 'Invalid phone'; end if;
  phone_hash := encode(sha256(convert_to(phone_normalized, 'UTF8')), 'hex');
  if (select count(*) from public.verified_order_requests r where r.created_at > now() - interval '1 minute') >= 40
    or (select count(*) from public.verified_order_requests r where r.phone_digest = phone_hash and r.created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'Order rate limit reached';
  end if;
  -- Existing function validates dates, options, quantity, availability and calculates prices from DB.
  select * into strict result_row from public.submit_order_request(
    p_payload->>'p_customer_name', p_payload->>'p_phone', p_payload->>'p_fulfillment',
    (p_payload->>'p_requested_date')::date, p_payload->>'p_requested_time',
    p_payload->>'p_delivery_address', p_payload->>'p_map_link', p_payload->>'p_landmark',
    p_payload->>'p_payment_method', p_payload->>'p_note', p_payload->'p_lines'
  );
  insert into public.verified_order_requests(request_id, fingerprint, phone_digest, order_id, order_code)
    values (p_request_id, fp, phone_hash, result_row.order_id, result_row.order_code);
  return query select result_row.order_id, result_row.order_code;
end;
$$;
revoke all on function public.submit_verified_order(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.submit_verified_order(uuid,jsonb) to service_role;

-- Explicitly revoke anonymous grants (Supabase default privileges may grant them).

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
  -- Serialize seller stock transitions, including multi-order releases.
  perform pg_advisory_xact_lock(583124, 2);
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
revoke execute on function public.confirm_order(uuid,integer,integer) from public, anon;
grant execute on function public.confirm_order(uuid,integer,integer) to authenticated;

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
  -- Serialize seller stock transitions, including multi-order releases.
  perform pg_advisory_xact_lock(583124, 2);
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
    for v_line in select variant_id, sum(quantity)::integer as qty from public.order_lines where order_id = p_order_id group by variant_id order by variant_id loop
      update public.inventory set stock_on_hand = stock_on_hand - v_line.qty, reserved = reserved - v_line.qty, updated_at = now()
      where variant_id = v_line.variant_id and reserved >= v_line.qty and stock_on_hand >= v_line.qty;
      if not found then raise exception 'Inventory allocation is inconsistent; contact support'; end if;
    end loop;
    update public.orders set status = 'completed', hold_expires_at = null, updated_at = now() where id = p_order_id;
  elsif p_status = 'cancelled' then
    if v_order.status in ('completed', 'cancelled') then raise exception 'Completed or cancelled orders cannot be changed'; end if;
    if v_order.status in ('awaiting_payment', 'cash_due_at_pickup', 'paid', 'for_pickup') then
      for v_line in select variant_id, sum(quantity)::integer as qty from public.order_lines where order_id = p_order_id group by variant_id order by variant_id loop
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
revoke execute on function public.set_order_status(uuid,text) from public, anon;
grant execute on function public.set_order_status(uuid,text) to authenticated;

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
  -- Serialize seller stock transitions, including multi-order releases.
  perform pg_advisory_xact_lock(583124, 2);
  for v_order in
    select id from public.orders
    where status in ('awaiting_payment', 'cash_due_at_pickup')
      and hold_expires_at is not null and hold_expires_at <= now()
    for update
  loop
    for v_line in select variant_id, sum(quantity)::integer as qty from public.order_lines where order_id = v_order.id group by variant_id order by variant_id loop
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
revoke execute on function public.release_expired_holds() from public, anon;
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
  -- Serialize seller stock transitions, including multi-order releases.
  perform pg_advisory_xact_lock(583124, 2);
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
revoke execute on function public.extend_order_hold(uuid,integer) from public, anon;
grant execute on function public.extend_order_hold(uuid,integer) to authenticated;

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
  -- Serialize seller stock transitions, including multi-order releases.
  perform pg_advisory_xact_lock(583124, 2);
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
revoke execute on function public.adjust_inventory(uuid,integer,text) from public, anon;
grant execute on function public.adjust_inventory(uuid,integer,text) to authenticated;

commit;
