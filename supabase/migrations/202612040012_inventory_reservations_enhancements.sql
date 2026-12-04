-- Migration 0012: Multi-item reservation groups, idempotency, and trigger-maintained inventory availability

-- ============================================================================
-- 1. Parent reservation groups for atomic multi-item idempotent stock holds
-- ============================================================================

create table public.stock_reservation_groups (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  checkout_session_id uuid references public.checkout_sessions (id) on delete cascade,
  idempotency_key text not null,
  request_fingerprint text not null,
  reference_type text,
  reference_id uuid,
  status public.stock_reservation_status not null default 'active',
  expires_at timestamptz not null,
  confirmed_at timestamptz,
  released_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint stock_reservation_groups_store_idem_unique unique (store_id, idempotency_key),
  constraint stock_reservation_groups_idem_nonempty_check check (length(btrim(idempotency_key)) > 0),
  constraint stock_reservation_groups_fingerprint_nonempty_check check (length(btrim(request_fingerprint)) > 0)
);

create index stock_reservation_groups_store_id_idx
  on public.stock_reservation_groups (store_id);
create index stock_reservation_groups_checkout_session_id_idx
  on public.stock_reservation_groups (checkout_session_id);
create index stock_reservation_groups_active_expiry_idx
  on public.stock_reservation_groups (expires_at)
  where status = 'active';
create index stock_reservation_groups_ref_idx
  on public.stock_reservation_groups (store_id, reference_type, reference_id)
  where reference_id is not null;
create unique index stock_reservation_groups_checkout_active_uidx
  on public.stock_reservation_groups (checkout_session_id)
  where checkout_session_id is not null and status = 'active';

create trigger trg_stock_reservation_groups_updated_at
  before update on public.stock_reservation_groups
  for each row execute function private.set_updated_at();

-- Server-only access via NestJS / Prisma (matches stock_reservations policy posture in 0010)
alter table public.stock_reservation_groups enable row level security;

-- ============================================================================
-- 2. Link stock_reservations items to reservation groups & allow standalone holds
-- ============================================================================

alter table public.stock_reservations
  alter column checkout_session_id drop not null;

alter table public.stock_reservations
  add column group_id uuid not null references public.stock_reservation_groups (id) on delete cascade,
  add column confirmed_at timestamptz,
  add column released_at timestamptz;

alter table public.stock_reservations
  add constraint stock_reservations_group_item_unique unique (group_id, inventory_item_id);

create index stock_reservations_group_id_idx
  on public.stock_reservations (group_id);

-- ============================================================================
-- 3. Trigger-maintained `available` stock column on inventory_items
-- ============================================================================

alter table public.inventory_items
  add column available integer not null default 0;

-- Backfill existing inventory rows safely before enforcing CHECK constraints
update public.inventory_items
  set available = on_hand - reserved;

alter table public.inventory_items
  add constraint inventory_items_available_nonneg_check check (available >= 0);

alter table public.inventory_items
  add constraint inventory_items_available_sync_check check (available = on_hand - reserved);

create index inventory_items_store_available_idx
  on public.inventory_items (store_id, available)
  where track_inventory = true;

create or replace function private.sync_inventory_available()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.available := new.on_hand - new.reserved;
  return new;
end;
$$;

create trigger trg_inventory_items_sync_available
  before insert or update on public.inventory_items
  for each row execute function private.sync_inventory_available();
