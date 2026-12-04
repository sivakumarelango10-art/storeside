-- Migration 0013: Phase 4 user delivery addresses, order status history, and checkout/refund integrity constraints

-- ============================================================================
-- 1. Non-destructive checkout idempotency, order ownership, & refund uniqueness
-- ============================================================================

alter table public.checkout_sessions
  add column user_id uuid references public.users (id) on delete set null,
  add column checkout_group_key text,
  add column shipping_address_snapshot jsonb not null default '{}'::jsonb;

create index checkout_sessions_user_id_idx on public.checkout_sessions (user_id);
create unique index checkout_sessions_user_group_store_uidx
  on public.checkout_sessions (user_id, checkout_group_key, store_id)
  where user_id is not null and checkout_group_key is not null;

alter table public.orders
  add column user_id uuid references public.users (id) on delete set null,
  add column checkout_group_key text,
  add column cancellation_reason text,
  add column delivered_at timestamptz,
  add column refunded_at timestamptz;

create index orders_user_id_placed_idx on public.orders (user_id, placed_at desc);
create unique index orders_checkout_session_uidx
  on public.orders (checkout_session_id)
  where checkout_session_id is not null;

alter table public.refunds
  add column completed_at timestamptz,
  add column failure_reason text;

create unique index refunds_active_order_uidx
  on public.refunds (order_id)
  where status in ('pending', 'succeeded');

-- ============================================================================
-- 2. User delivery address book (cross-store customer addresses owned by user)
-- ============================================================================

create table public.user_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  label text,
  recipient_name text not null,
  phone text,
  line1 text not null,
  line2 text,
  city text not null,
  state text not null,
  postal_code text not null,
  country_code text not null default 'IN',
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_addresses_country_check check (country_code ~ '^[A-Z]{2}$')
);

create index user_addresses_user_id_idx on public.user_addresses (user_id);
create unique index user_addresses_default_uidx on public.user_addresses (user_id)
  where is_default = true;

create trigger trg_user_addresses_updated_at
  before update on public.user_addresses
  for each row execute function private.set_updated_at();

alter table public.user_addresses enable row level security;

create policy user_addresses_select on public.user_addresses
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_platform_admin()));

create policy user_addresses_insert on public.user_addresses
  for insert to authenticated
  with check (user_id = (select auth.uid()) or (select private.is_platform_admin()));

create policy user_addresses_update on public.user_addresses
  for update to authenticated
  using (user_id = (select auth.uid()) or (select private.is_platform_admin()))
  with check (user_id = (select auth.uid()) or (select private.is_platform_admin()));

create policy user_addresses_delete on public.user_addresses
  for delete to authenticated
  using (user_id = (select auth.uid()) or (select private.is_platform_admin()));

-- ============================================================================
-- 3. Immutable order status transition history
-- ============================================================================

create table public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  from_status public.order_status,
  to_status public.order_status not null,
  actor_id uuid references public.users (id) on delete set null,
  actor_type text not null,
  reason text,
  created_at timestamptz not null default now(),
  constraint order_status_history_actor_type_check check (actor_type in ('customer', 'seller', 'admin', 'system'))
);

create index order_status_history_order_created_idx
  on public.order_status_history (order_id, created_at asc);
create index order_status_history_store_created_idx
  on public.order_status_history (store_id, created_at desc);

create trigger trg_order_status_history_immutable
  before update or delete on public.order_status_history
  for each row execute function private.prevent_mutation();

alter table public.order_status_history enable row level security;

create policy order_status_history_select on public.order_status_history
  for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_status_history.order_id
        and o.store_id = order_status_history.store_id
        and (
          o.user_id = (select auth.uid())
          or (o.customer_id is not null and (select private.is_store_customer(o.customer_id)))
          or (select private.is_store_member(o.store_id))
        )
    )
    or (select private.is_platform_admin())
  );
