-- Migration 0010: Row Level Security helpers and tenant-isolated policies for all 34 public tables

-- ============================================================================
-- 1. Private schema RLS helper functions (not exposed via PostgREST Data API)
-- ============================================================================

create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from public.users u
      where u.id = (select auth.uid())
        and u.platform_role = 'super_admin'::public.platform_role
        and u.is_active = true
    );
$$;

create or replace function private.is_store_member(
  p_store_id uuid,
  p_roles public.store_role[] default array['owner', 'manager', 'staff']::public.store_role[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from public.store_members sm
      join public.stores s on s.id = sm.store_id
      where sm.store_id = p_store_id
        and sm.user_id = (select auth.uid())
        and sm.status = 'active'::public.member_status
        and sm.role = any(p_roles)
        and s.status <> 'archived'::public.store_status
    );
$$;

create or replace function private.is_store_customer(p_customer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from public.customers c
      where c.id = p_customer_id
        and c.user_id = (select auth.uid())
    );
$$;

create or replace function private.is_public_active_store(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.stores s
    where s.id = p_store_id
      and s.status = 'active'::public.store_status
  );
$$;

revoke all on function private.is_platform_admin() from public, anon;
revoke all on function private.is_store_member(uuid, public.store_role[]) from public, anon;
revoke all on function private.is_store_customer(uuid) from public, anon;
revoke all on function private.is_public_active_store(uuid) from public, anon;

grant usage on schema private to authenticated, anon;
grant execute on function private.is_platform_admin() to authenticated;
grant execute on function private.is_store_member(uuid, public.store_role[]) to authenticated;
grant execute on function private.is_store_customer(uuid) to authenticated;
grant execute on function private.is_public_active_store(uuid) to authenticated, anon;

-- ============================================================================
-- 2. Enable RLS on every table in public schema
-- ============================================================================

alter table public.users enable row level security;
alter table public.stores enable row level security;
alter table public.store_members enable row level security;
alter table public.store_domains enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.product_categories enable row level security;
alter table public.product_media enable row level security;
alter table public.inventory_items enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.customers enable row level security;
alter table public.customer_addresses enable row level security;
alter table public.carts enable row level security;
alter table public.cart_items enable row level security;
alter table public.checkout_sessions enable row level security;
alter table public.stock_reservations enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_addresses enable row level security;
alter table public.payments enable row level security;
alter table public.payment_events enable row level security;
alter table public.refunds enable row level security;
alter table public.shipments enable row level security;
alter table public.shipment_events enable row level security;
alter table public.coupons enable row level security;
alter table public.coupon_redemptions enable row level security;
alter table public.plans enable row level security;
alter table public.entitlements enable row level security;
alter table public.subscriptions enable row level security;
alter table public.audit_logs enable row level security;
alter table public.notifications enable row level security;
alter table public.webhook_events enable row level security;
alter table public.outbox_events enable row level security;

-- ============================================================================
-- 3. Identity & Tenancy Policies
-- ============================================================================

-- users: self read/profile update (privilege columns protected), admin full read/update
create policy users_select_self_or_admin on public.users
  for select to authenticated
  using ((select auth.uid()) = id or (select private.is_platform_admin()));

create policy users_insert_self on public.users
  for insert to authenticated
  with check (
    (select auth.uid()) = id
    and platform_role = 'user'::public.platform_role
    and is_active = true
  );

create policy users_update_self_profile on public.users
  for update to authenticated
  using ((select auth.uid()) = id)
  with check (
    (select auth.uid()) = id
    and platform_role = (select u.platform_role from public.users u where u.id = (select auth.uid()))
    and is_active = (select u.is_active from public.users u where u.id = (select auth.uid()))
  );

create policy users_update_admin on public.users
  for update to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

-- stores: store members & platform admins only (public storefront reads go through backend API)
create policy stores_select_member_or_admin on public.stores
  for select to authenticated
  using (
    owner_id = (select auth.uid())
    or (select private.is_store_member(id))
    or (select private.is_platform_admin())
  );

create policy stores_insert_owner on public.stores
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy stores_update_owner_or_admin on public.stores
  for update to authenticated
  using (
    (select private.is_store_member(id, array['owner', 'manager']::public.store_role[]))
    or (select private.is_platform_admin())
  )
  with check (
    (select private.is_store_member(id, array['owner', 'manager']::public.store_role[]))
    or (select private.is_platform_admin())
  );

-- store_members: visible to store members; managed only by store owners or platform admins
create policy store_members_select on public.store_members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_store_member(store_id))
    or (select private.is_platform_admin())
  );

create policy store_members_insert_owner_or_admin on public.store_members
  for insert to authenticated
  with check (
    (
      user_id = (select auth.uid())
      and role = 'owner'::public.store_role
      and exists (
        select 1 from public.stores s
        where s.id = store_members.store_id and s.owner_id = (select auth.uid())
      )
    )
    or (select private.is_store_member(store_id, array['owner']::public.store_role[]))
    or (select private.is_platform_admin())
  );

create policy store_members_update_owner_or_admin on public.store_members
  for update to authenticated
  using (
    (select private.is_store_member(store_id, array['owner']::public.store_role[]))
    or (select private.is_platform_admin())
  )
  with check (
    (select private.is_store_member(store_id, array['owner']::public.store_role[]))
    or (select private.is_platform_admin())
  );

create policy store_members_delete_owner_or_admin on public.store_members
  for delete to authenticated
  using (
    (select private.is_store_member(store_id, array['owner']::public.store_role[]))
    or (select private.is_platform_admin())
  );

-- store_domains
create policy store_domains_select on public.store_domains
  for select to authenticated
  using (
    (select private.is_store_member(store_id))
    or (select private.is_platform_admin())
  );

create policy store_domains_manage_owner on public.store_domains
  for all to authenticated
  using (
    (select private.is_store_member(store_id, array['owner']::public.store_role[]))
    or (select private.is_platform_admin())
  )
  with check (
    (select private.is_store_member(store_id, array['owner']::public.store_role[]))
    or (select private.is_platform_admin())
  );

-- ============================================================================
-- 4. Catalog & Media Policies
-- ============================================================================

-- categories: active categories in active stores readable publicly; mutations store-scoped
create policy categories_select_public on public.categories
  for select to anon, authenticated
  using (is_active = true and (select private.is_public_active_store(store_id)));

create policy categories_select_member on public.categories
  for select to authenticated
  using ((select private.is_store_member(store_id)) or (select private.is_platform_admin()));

create policy categories_write_member on public.categories
  for all to authenticated
  using (
    (select private.is_store_member(store_id, array['owner', 'manager']::public.store_role[]))
    or (select private.is_platform_admin())
  )
  with check (
    (select private.is_store_member(store_id, array['owner', 'manager']::public.store_role[]))
    or (select private.is_platform_admin())
  );

-- products: active non-deleted products in active stores readable publicly; all store rows readable by members
create policy products_select_public on public.products
  for select to anon, authenticated
  using (
    status = 'active'::public.product_status
    and deleted_at is null
    and (select private.is_public_active_store(store_id))
  );

create policy products_select_member on public.products
  for select to authenticated
  using ((select private.is_store_member(store_id)) or (select private.is_platform_admin()));

create policy products_write_member on public.products
  for all to authenticated
  using (
    (select private.is_store_member(store_id, array['owner', 'manager', 'staff']::public.store_role[]))
    or (select private.is_platform_admin())
  )
  with check (
    (select private.is_store_member(store_id, array['owner', 'manager', 'staff']::public.store_role[]))
    or (select private.is_platform_admin())
  );

-- product_variants
create policy product_variants_select_public on public.product_variants
  for select to anon, authenticated
  using (
    is_active = true
    and (select private.is_public_active_store(product_variants.store_id))
    and exists (
      select 1 from public.products p
      where p.id = product_variants.product_id
        and p.store_id = product_variants.store_id
        and p.status = 'active'::public.product_status
        and p.deleted_at is null
    )
  );

create policy product_variants_select_member on public.product_variants
  for select to authenticated
  using ((select private.is_store_member(store_id)) or (select private.is_platform_admin()));

create policy product_variants_write_member on public.product_variants
  for all to authenticated
  using (
    (select private.is_store_member(store_id, array['owner', 'manager', 'staff']::public.store_role[]))
    or (select private.is_platform_admin())
  )
  with check (
    (select private.is_store_member(store_id, array['owner', 'manager', 'staff']::public.store_role[]))
    or (select private.is_platform_admin())
  );

-- product_categories
create policy product_categories_select_public on public.product_categories
  for select to anon, authenticated
  using ((select private.is_public_active_store(store_id)));

create policy product_categories_select_member on public.product_categories
  for select to authenticated
  using ((select private.is_store_member(store_id)) or (select private.is_platform_admin()));

create policy product_categories_write_member on public.product_categories
  for all to authenticated
  using (
    (select private.is_store_member(store_id, array['owner', 'manager', 'staff']::public.store_role[]))
    or (select private.is_platform_admin())
  )
  with check (
    (select private.is_store_member(store_id, array['owner', 'manager', 'staff']::public.store_role[]))
    or (select private.is_platform_admin())
  );

-- product_media
create policy product_media_select_public on public.product_media
  for select to anon, authenticated
  using (
    (select private.is_public_active_store(product_media.store_id))
    and exists (
      select 1 from public.products p
      where p.id = product_media.product_id
        and p.store_id = product_media.store_id
        and p.status = 'active'::public.product_status
        and p.deleted_at is null
    )
  );

create policy product_media_select_member on public.product_media
  for select to authenticated
  using ((select private.is_store_member(store_id)) or (select private.is_platform_admin()));

create policy product_media_write_member on public.product_media
  for all to authenticated
  using (
    (select private.is_store_member(store_id, array['owner', 'manager', 'staff']::public.store_role[]))
    or (select private.is_platform_admin())
  )
  with check (
    (select private.is_store_member(store_id, array['owner', 'manager', 'staff']::public.store_role[]))
    or (select private.is_platform_admin())
  );

-- ============================================================================
-- 5. Inventory Policies (store-private; movements append-only)
-- ============================================================================

create policy inventory_items_select_member on public.inventory_items
  for select to authenticated
  using ((select private.is_store_member(store_id)) or (select private.is_platform_admin()));

create policy inventory_items_write_member on public.inventory_items
  for all to authenticated
  using (
    (select private.is_store_member(store_id, array['owner', 'manager', 'staff']::public.store_role[]))
    or (select private.is_platform_admin())
  )
  with check (
    (select private.is_store_member(store_id, array['owner', 'manager', 'staff']::public.store_role[]))
    or (select private.is_platform_admin())
  );

create policy inventory_movements_select_member on public.inventory_movements
  for select to authenticated
  using ((select private.is_store_member(store_id)) or (select private.is_platform_admin()));

create policy inventory_movements_insert_member on public.inventory_movements
  for insert to authenticated
  with check (
    (select private.is_store_member(store_id, array['owner', 'manager', 'staff']::public.store_role[]))
    or (select private.is_platform_admin())
  );

-- ============================================================================
-- 6. Customers, Carts & Checkout Policies
-- ============================================================================

create policy customers_select on public.customers
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_store_member(store_id))
    or (select private.is_platform_admin())
  );

create policy customers_write_member on public.customers
  for all to authenticated
  using ((select private.is_store_member(store_id)) or (select private.is_platform_admin()))
  with check ((select private.is_store_member(store_id)) or (select private.is_platform_admin()));

create policy customer_addresses_select on public.customer_addresses
  for select to authenticated
  using (
    (select private.is_store_customer(customer_id))
    or (select private.is_store_member(store_id))
    or (select private.is_platform_admin())
  );

create policy customer_addresses_write_customer_or_member on public.customer_addresses
  for all to authenticated
  using (
    (select private.is_store_customer(customer_id))
    or (select private.is_store_member(store_id))
    or (select private.is_platform_admin())
  )
  with check (
    (select private.is_store_customer(customer_id))
    or (select private.is_store_member(store_id))
    or (select private.is_platform_admin())
  );

create policy carts_select on public.carts
  for select to authenticated
  using (
    (customer_id is not null and (select private.is_store_customer(customer_id)))
    or (select private.is_store_member(store_id))
    or (select private.is_platform_admin())
  );

create policy carts_write_customer_or_member on public.carts
  for all to authenticated
  using (
    (customer_id is not null and (select private.is_store_customer(customer_id)))
    or (select private.is_store_member(store_id))
    or (select private.is_platform_admin())
  )
  with check (
    (customer_id is not null and (select private.is_store_customer(customer_id)))
    or (select private.is_store_member(store_id))
    or (select private.is_platform_admin())
  );

create policy cart_items_select on public.cart_items
  for select to authenticated
  using (
    exists (
      select 1 from public.carts c
      where c.id = cart_items.cart_id
        and c.store_id = cart_items.store_id
        and (
          (c.customer_id is not null and (select private.is_store_customer(c.customer_id)))
          or (select private.is_store_member(c.store_id))
        )
    )
    or (select private.is_platform_admin())
  );

create policy cart_items_write on public.cart_items
  for all to authenticated
  using (
    exists (
      select 1 from public.carts c
      where c.id = cart_items.cart_id
        and c.store_id = cart_items.store_id
        and (
          (c.customer_id is not null and (select private.is_store_customer(c.customer_id)))
          or (select private.is_store_member(c.store_id))
        )
    )
    or (select private.is_platform_admin())
  )
  with check (
    exists (
      select 1 from public.carts c
      where c.id = cart_items.cart_id
        and c.store_id = cart_items.store_id
        and (
          (c.customer_id is not null and (select private.is_store_customer(c.customer_id)))
          or (select private.is_store_member(c.store_id))
        )
    )
    or (select private.is_platform_admin())
  );

create policy checkout_sessions_select on public.checkout_sessions
  for select to authenticated
  using (
    (customer_id is not null and (select private.is_store_customer(customer_id)))
    or (select private.is_store_member(store_id))
    or (select private.is_platform_admin())
  );

-- stock_reservations: backend server-only (RLS enabled, no client policies)

-- ============================================================================
-- 7. Orders, Payments & Shipments Policies
-- ============================================================================

create policy orders_select on public.orders
  for select to authenticated
  using (
    (customer_id is not null and (select private.is_store_customer(customer_id)))
    or (select private.is_store_member(store_id))
    or (select private.is_platform_admin())
  );

create policy orders_update_member on public.orders
  for update to authenticated
  using ((select private.is_store_member(store_id)) or (select private.is_platform_admin()))
  with check ((select private.is_store_member(store_id)) or (select private.is_platform_admin()));

create policy order_items_select on public.order_items
  for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_items.order_id
        and o.store_id = order_items.store_id
        and (
          (o.customer_id is not null and (select private.is_store_customer(o.customer_id)))
          or (select private.is_store_member(o.store_id))
        )
    )
    or (select private.is_platform_admin())
  );

create policy order_addresses_select on public.order_addresses
  for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_addresses.order_id
        and o.store_id = order_addresses.store_id
        and (
          (o.customer_id is not null and (select private.is_store_customer(o.customer_id)))
          or (select private.is_store_member(o.store_id))
        )
    )
    or (select private.is_platform_admin())
  );

create policy payments_select on public.payments
  for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = payments.order_id
        and o.store_id = payments.store_id
        and (
          (o.customer_id is not null and (select private.is_store_customer(o.customer_id)))
          or (select private.is_store_member(o.store_id))
        )
    )
    or (select private.is_platform_admin())
  );

-- payment_events: backend server-only (RLS enabled, no client policies)

create policy refunds_select on public.refunds
  for select to authenticated
  using ((select private.is_store_member(store_id)) or (select private.is_platform_admin()));

create policy shipments_select on public.shipments
  for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = shipments.order_id
        and o.store_id = shipments.store_id
        and (
          (o.customer_id is not null and (select private.is_store_customer(o.customer_id)))
          or (select private.is_store_member(o.store_id))
        )
    )
    or (select private.is_platform_admin())
  );

create policy shipments_write_member on public.shipments
  for all to authenticated
  using ((select private.is_store_member(store_id)) or (select private.is_platform_admin()))
  with check ((select private.is_store_member(store_id)) or (select private.is_platform_admin()));

create policy shipment_events_select on public.shipment_events
  for select to authenticated
  using (
    exists (
      select 1 from public.shipments sh
      join public.orders o on o.id = sh.order_id
      where sh.id = shipment_events.shipment_id
        and sh.store_id = shipment_events.store_id
        and (
          (o.customer_id is not null and (select private.is_store_customer(o.customer_id)))
          or (select private.is_store_member(o.store_id))
        )
    )
    or (select private.is_platform_admin())
  );

-- ============================================================================
-- 8. Coupons, Plans, Subscriptions, Audit & Notifications Policies
-- ============================================================================

create policy coupons_select_member on public.coupons
  for select to authenticated
  using ((select private.is_store_member(store_id)) or (select private.is_platform_admin()));

create policy coupons_write_member on public.coupons
  for all to authenticated
  using (
    (select private.is_store_member(store_id, array['owner', 'manager']::public.store_role[]))
    or (select private.is_platform_admin())
  )
  with check (
    (select private.is_store_member(store_id, array['owner', 'manager']::public.store_role[]))
    or (select private.is_platform_admin())
  );

create policy coupon_redemptions_select_member on public.coupon_redemptions
  for select to authenticated
  using ((select private.is_store_member(store_id)) or (select private.is_platform_admin()));

-- plans & entitlements: active plans publicly readable; admin-only writes
create policy plans_select_public on public.plans
  for select to anon, authenticated
  using (is_active = true or (select private.is_platform_admin()));

create policy plans_write_admin on public.plans
  for all to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy entitlements_select_public on public.entitlements
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.plans p
      where p.id = entitlements.plan_id and (p.is_active = true or (select private.is_platform_admin()))
    )
  );

create policy entitlements_write_admin on public.entitlements
  for all to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy subscriptions_select_member on public.subscriptions
  for select to authenticated
  using ((select private.is_store_member(store_id)) or (select private.is_platform_admin()));

create policy subscriptions_write_admin on public.subscriptions
  for all to authenticated
  using ((select private.is_platform_admin()))
  with check ((select private.is_platform_admin()));

create policy audit_logs_select_owner_or_admin on public.audit_logs
  for select to authenticated
  using (
    (store_id is not null and (select private.is_store_member(store_id, array['owner', 'manager']::public.store_role[])))
    or (select private.is_platform_admin())
  );

create policy notifications_select_recipient_or_member on public.notifications
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (store_id is not null and (select private.is_store_member(store_id)))
    or (select private.is_platform_admin())
  );

-- webhook_events & outbox_events: backend server-only (RLS enabled, no client policies)
