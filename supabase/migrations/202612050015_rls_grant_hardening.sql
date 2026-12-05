-- Migration 0015: Enforce backend-only write posture, least-privilege client grants,
--                 table/sequence/function default-privilege lockdown, and SELECT isolation.
-- Precondition: Migrations 0001..0014 already applied.

-- ============================================================================
-- 1. Drop all 29 direct client write policies across 22 public tables
--    (All mutations must flow through NestJS services operating as postgres/service_role.)
-- ============================================================================

drop policy if exists users_insert_self on public.users;
drop policy if exists users_update_self_profile on public.users;
drop policy if exists users_update_admin on public.users;

drop policy if exists stores_insert_owner on public.stores;
drop policy if exists stores_update_owner_or_admin on public.stores;

drop policy if exists store_members_insert_owner_or_admin on public.store_members;
drop policy if exists store_members_update_owner_or_admin on public.store_members;
drop policy if exists store_members_delete_owner_or_admin on public.store_members;

drop policy if exists store_domains_manage_owner on public.store_domains;

drop policy if exists categories_write_member on public.categories;
drop policy if exists products_write_member on public.products;
drop policy if exists product_variants_write_member on public.product_variants;
drop policy if exists product_categories_write_member on public.product_categories;
drop policy if exists product_media_write_member on public.product_media;

drop policy if exists inventory_items_write_member on public.inventory_items;
drop policy if exists inventory_movements_insert_member on public.inventory_movements;

drop policy if exists customers_write_member on public.customers;
drop policy if exists customer_addresses_write_customer_or_member on public.customer_addresses;
drop policy if exists user_addresses_insert on public.user_addresses;
drop policy if exists user_addresses_update on public.user_addresses;
drop policy if exists user_addresses_delete on public.user_addresses;

drop policy if exists carts_write_customer_or_member on public.carts;
drop policy if exists cart_items_write on public.cart_items;

drop policy if exists orders_update_member on public.orders;
drop policy if exists shipments_write_member on public.shipments;

drop policy if exists coupons_write_member on public.coupons;
drop policy if exists plans_write_admin on public.plans;
drop policy if exists entitlements_write_admin on public.entitlements;
drop policy if exists subscriptions_write_admin on public.subscriptions;

-- ============================================================================
-- 2. Refine SELECT policies across 11 tables (39 SELECT-only public policies)
--    (a) Block draft/deleted product-category links from public storefront reads
--    (b) Align customer user_id ownership across checkout/order/payment/refund/shipment tables
--    (c) Separate anon public plan queries from private.is_platform_admin() calls
-- ============================================================================

drop policy if exists product_categories_select_public on public.product_categories;
create policy product_categories_select_public on public.product_categories
  for select to anon, authenticated
  using (
    (select private.is_public_active_store(product_categories.store_id))
    and exists (
      select 1 from public.products p
      where p.id = product_categories.product_id
        and p.store_id = product_categories.store_id
        and p.status = 'active'::public.product_status
        and p.deleted_at is null
    )
    and exists (
      select 1 from public.categories c
      where c.id = product_categories.category_id
        and c.store_id = product_categories.store_id
        and c.is_active = true
    )
  );

drop policy if exists checkout_sessions_select on public.checkout_sessions;
create policy checkout_sessions_select on public.checkout_sessions
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (customer_id is not null and (select private.is_store_customer(customer_id)))
    or (select private.is_store_member(store_id))
    or (select private.is_platform_admin())
  );

drop policy if exists orders_select on public.orders;
create policy orders_select on public.orders
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (customer_id is not null and (select private.is_store_customer(customer_id)))
    or (select private.is_store_member(store_id))
    or (select private.is_platform_admin())
  );

drop policy if exists order_items_select on public.order_items;
create policy order_items_select on public.order_items
  for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_items.order_id
        and o.store_id = order_items.store_id
        and (
          o.user_id = (select auth.uid())
          or (o.customer_id is not null and (select private.is_store_customer(o.customer_id)))
          or (select private.is_store_member(o.store_id))
        )
    )
    or (select private.is_platform_admin())
  );

drop policy if exists order_addresses_select on public.order_addresses;
create policy order_addresses_select on public.order_addresses
  for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_addresses.order_id
        and o.store_id = order_addresses.store_id
        and (
          o.user_id = (select auth.uid())
          or (o.customer_id is not null and (select private.is_store_customer(o.customer_id)))
          or (select private.is_store_member(o.store_id))
        )
    )
    or (select private.is_platform_admin())
  );

drop policy if exists payments_select on public.payments;
create policy payments_select on public.payments
  for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = payments.order_id
        and o.store_id = payments.store_id
        and (
          o.user_id = (select auth.uid())
          or (o.customer_id is not null and (select private.is_store_customer(o.customer_id)))
          or (select private.is_store_member(o.store_id))
        )
    )
    or (select private.is_platform_admin())
  );

drop policy if exists refunds_select on public.refunds;
create policy refunds_select on public.refunds
  for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = refunds.order_id
        and o.store_id = refunds.store_id
        and (
          o.user_id = (select auth.uid())
          or (o.customer_id is not null and (select private.is_store_customer(o.customer_id)))
          or (select private.is_store_member(o.store_id))
        )
    )
    or (select private.is_platform_admin())
  );

drop policy if exists shipments_select on public.shipments;
create policy shipments_select on public.shipments
  for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = shipments.order_id
        and o.store_id = shipments.store_id
        and (
          o.user_id = (select auth.uid())
          or (o.customer_id is not null and (select private.is_store_customer(o.customer_id)))
          or (select private.is_store_member(o.store_id))
        )
    )
    or (select private.is_platform_admin())
  );

drop policy if exists shipment_events_select on public.shipment_events;
create policy shipment_events_select on public.shipment_events
  for select to authenticated
  using (
    exists (
      select 1 from public.shipments sh
      join public.orders o
        on o.id = sh.order_id
       and o.store_id = sh.store_id
      where sh.id = shipment_events.shipment_id
        and sh.store_id = shipment_events.store_id
        and (
          o.user_id = (select auth.uid())
          or (o.customer_id is not null and (select private.is_store_customer(o.customer_id)))
          or (select private.is_store_member(o.store_id))
        )
    )
    or (select private.is_platform_admin())
  );

drop policy if exists plans_select_public on public.plans;
create policy plans_select_public on public.plans
  for select to anon, authenticated
  using (is_active = true);

drop policy if exists plans_select_admin on public.plans;
create policy plans_select_admin on public.plans
  for select to authenticated
  using ((select private.is_platform_admin()));

drop policy if exists entitlements_select_public on public.entitlements;
create policy entitlements_select_public on public.entitlements
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.plans p
      where p.id = entitlements.plan_id
        and p.is_active = true
    )
  );

drop policy if exists entitlements_select_admin on public.entitlements;
create policy entitlements_select_admin on public.entitlements
  for select to authenticated
  using ((select private.is_platform_admin()));

-- ============================================================================
-- 3. Enforce PostgreSQL least-privilege table & sequence grants and lock future
--    table, sequence, and function defaults in `public` without breaking `service_role`
-- ============================================================================

-- Preserve schema USAGE required for RLS evaluation and PostgREST type resolution
grant usage on schema public to anon, authenticated, service_role;

-- Strip all direct privileges (SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER)
-- Note: Existing `public.rls_auto_enable()` is NOT modified (required by `ensure_rls`).
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;

-- Explicitly preserve backend service_role privileges on existing tables & sequences
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- Lock down future tables, sequences, and functions created by `postgres` in `public`
-- Revoking from `public` is mandatory for functions so built-in `PUBLIC=X` does not
-- leak EXECUTE to `anon`/`authenticated` in stock PostgreSQL 17 / CI.
alter default privileges for role postgres in schema public
  revoke all on tables from public, anon, authenticated;
alter default privileges for role postgres in schema public
  grant all on tables to service_role;

alter default privileges for role postgres in schema public
  revoke all on sequences from public, anon, authenticated;
alter default privileges for role postgres in schema public
  grant all on sequences to service_role;

-- PostgreSQL grants EXECUTE on newly created functions to PUBLIC by default at the
-- global level. A schema-scoped REVOKE cannot cancel that global default grant.
-- Revoke it globally for functions created by postgres, then grant backend access
-- only through the schema-scoped service_role default below.
alter default privileges for role postgres
  revoke execute on functions from public, anon, authenticated;

alter default privileges for role postgres in schema public
  revoke all on functions from public, anon, authenticated;
alter default privileges for role postgres in schema public
  grant execute on functions to service_role;

-- Guarded hardening for `supabase_admin` when executed in a superuser/member context;
-- cleanly skipped when run as non-superuser `postgres` (Supabase) or in CI without `supabase_admin`.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_admin')
     and pg_has_role(current_user, 'supabase_admin', 'MEMBER') then
    execute 'alter default privileges for role supabase_admin in schema public revoke all on tables from public, anon, authenticated';
    execute 'alter default privileges for role supabase_admin in schema public grant all on tables to service_role';
    execute 'alter default privileges for role supabase_admin in schema public revoke all on sequences from public, anon, authenticated';
    execute 'alter default privileges for role supabase_admin in schema public grant all on sequences to service_role';
    execute 'alter default privileges for role supabase_admin in schema public revoke all on functions from public, anon, authenticated';
    execute 'alter default privileges for role supabase_admin in schema public grant execute on functions to service_role';
  end if;
end
$$;

-- Least-privilege read-only SELECT allowlist for `anon` (7 public catalog/plan tables only)
grant select on table
  public.categories,
  public.products,
  public.product_variants,
  public.product_categories,
  public.product_media,
  public.plans,
  public.entitlements
to anon;

-- Least-privilege read-only SELECT allowlist for `authenticated` (32 client-readable tables;
-- intentionally omitting the 5 server-only tables: stock_reservation_groups, stock_reservations,
-- payment_events, webhook_events, and outbox_events)
grant select on table
  public.users,
  public.stores,
  public.store_members,
  public.store_domains,
  public.categories,
  public.products,
  public.product_variants,
  public.product_categories,
  public.product_media,
  public.inventory_items,
  public.inventory_movements,
  public.customers,
  public.customer_addresses,
  public.user_addresses,
  public.carts,
  public.cart_items,
  public.checkout_sessions,
  public.orders,
  public.order_items,
  public.order_addresses,
  public.order_status_history,
  public.payments,
  public.refunds,
  public.shipments,
  public.shipment_events,
  public.coupons,
  public.coupon_redemptions,
  public.plans,
  public.entitlements,
  public.subscriptions,
  public.audit_logs,
  public.notifications
to authenticated;
