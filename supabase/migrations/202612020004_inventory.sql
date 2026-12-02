-- Migration 0004: Inventory items and immutable stock movement ledger

create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  variant_id uuid not null references public.product_variants (id) on delete cascade,
  on_hand integer not null default 0,
  reserved integer not null default 0,
  low_stock_threshold integer not null default 5,
  track_inventory boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inventory_items_variant_unique unique (variant_id),
  constraint inventory_items_on_hand_nonneg_check check (on_hand >= 0),
  constraint inventory_items_reserved_nonneg_check check (reserved >= 0),
  constraint inventory_items_reserved_lte_on_hand_check check (reserved <= on_hand),
  constraint inventory_items_low_stock_nonneg_check check (low_stock_threshold >= 0)
);

create index inventory_items_store_id_idx on public.inventory_items (store_id);
create index inventory_items_low_stock_idx on public.inventory_items (store_id)
  where track_inventory = true and (on_hand - reserved) <= low_stock_threshold;

create trigger trg_inventory_items_updated_at
  before update on public.inventory_items
  for each row execute function private.set_updated_at();

create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  inventory_item_id uuid not null references public.inventory_items (id) on delete restrict,
  delta integer not null,
  reason public.inventory_movement_reason not null,
  reference_type text,
  reference_id uuid,
  note text,
  actor_id uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint inventory_movements_delta_nonzero_check check (delta <> 0)
);

create index inventory_movements_store_id_idx on public.inventory_movements (store_id);
create index inventory_movements_item_created_idx on public.inventory_movements (inventory_item_id, created_at desc);
create index inventory_movements_actor_id_idx on public.inventory_movements (actor_id);

create trigger trg_inventory_movements_immutable
  before update or delete on public.inventory_movements
  for each row execute function private.prevent_mutation();
