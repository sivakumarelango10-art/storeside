-- Migration 0006: Checkout sessions, stock reservations, orders, order items, and order addresses

create table public.checkout_sessions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  cart_id uuid not null references public.carts (id) on delete restrict,
  customer_id uuid references public.customers (id) on delete set null,
  coupon_id uuid,
  subtotal numeric(12, 2) not null default 0,
  discount_total numeric(12, 2) not null default 0,
  tax_total numeric(12, 2) not null default 0,
  shipping_total numeric(12, 2) not null default 0,
  grand_total numeric(12, 2) not null default 0,
  currency text not null default 'INR',
  status public.checkout_session_status not null default 'open',
  idempotency_key text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint checkout_sessions_subtotal_nonneg_check check (subtotal >= 0),
  constraint checkout_sessions_discount_nonneg_check check (discount_total >= 0),
  constraint checkout_sessions_tax_nonneg_check check (tax_total >= 0),
  constraint checkout_sessions_shipping_nonneg_check check (shipping_total >= 0),
  constraint checkout_sessions_grand_total_nonneg_check check (grand_total >= 0),
  constraint checkout_sessions_currency_format_check check (currency ~ '^[A-Z]{3}$')
);

create index checkout_sessions_store_id_idx on public.checkout_sessions (store_id);
create index checkout_sessions_cart_id_idx on public.checkout_sessions (cart_id);
create index checkout_sessions_customer_id_idx on public.checkout_sessions (customer_id);
create index checkout_sessions_expires_at_idx on public.checkout_sessions (expires_at) where status = 'open';
create unique index checkout_sessions_idempotency_uidx on public.checkout_sessions (store_id, idempotency_key)
  where idempotency_key is not null;

create trigger trg_checkout_sessions_updated_at
  before update on public.checkout_sessions
  for each row execute function private.set_updated_at();

create table public.stock_reservations (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  inventory_item_id uuid not null references public.inventory_items (id) on delete restrict,
  checkout_session_id uuid not null references public.checkout_sessions (id) on delete cascade,
  quantity integer not null,
  status public.stock_reservation_status not null default 'active',
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint stock_reservations_quantity_positive_check check (quantity > 0)
);

create index stock_reservations_store_id_idx on public.stock_reservations (store_id);
create index stock_reservations_inventory_item_id_idx on public.stock_reservations (inventory_item_id);
create index stock_reservations_checkout_session_id_idx on public.stock_reservations (checkout_session_id);
create index stock_reservations_active_expiry_idx on public.stock_reservations (expires_at)
  where status = 'active';

create trigger trg_stock_reservations_updated_at
  before update on public.stock_reservations
  for each row execute function private.set_updated_at();

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  order_number text not null,
  customer_id uuid references public.customers (id) on delete set null,
  checkout_session_id uuid references public.checkout_sessions (id) on delete set null,
  status public.order_status not null default 'pending',
  payment_status public.payment_status not null default 'unpaid',
  subtotal numeric(12, 2) not null,
  discount_total numeric(12, 2) not null default 0,
  tax_total numeric(12, 2) not null default 0,
  shipping_total numeric(12, 2) not null default 0,
  grand_total numeric(12, 2) not null,
  currency text not null default 'INR',
  notes text,
  placed_at timestamptz not null default now(),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint orders_store_order_number_unique unique (store_id, order_number),
  constraint orders_subtotal_nonneg_check check (subtotal >= 0),
  constraint orders_discount_nonneg_check check (discount_total >= 0),
  constraint orders_tax_nonneg_check check (tax_total >= 0),
  constraint orders_shipping_nonneg_check check (shipping_total >= 0),
  constraint orders_grand_total_nonneg_check check (grand_total >= 0),
  constraint orders_currency_format_check check (currency ~ '^[A-Z]{3}$')
);

create index orders_store_id_idx on public.orders (store_id);
create index orders_customer_id_idx on public.orders (customer_id);
create index orders_checkout_session_id_idx on public.orders (checkout_session_id);
create index orders_store_status_placed_idx on public.orders (store_id, status, placed_at desc);
create index orders_store_payment_placed_idx on public.orders (store_id, payment_status, placed_at desc);

create trigger trg_orders_updated_at
  before update on public.orders
  for each row execute function private.set_updated_at();

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  product_id uuid references public.products (id) on delete set null,
  variant_id uuid references public.product_variants (id) on delete set null,
  product_title_snapshot text not null,
  variant_title_snapshot text not null,
  sku_snapshot text not null,
  unit_price numeric(12, 2) not null,
  quantity integer not null,
  line_total numeric(12, 2) not null,
  created_at timestamptz not null default now(),
  constraint order_items_unit_price_nonneg_check check (unit_price >= 0),
  constraint order_items_quantity_positive_check check (quantity > 0),
  constraint order_items_line_total_nonneg_check check (line_total >= 0)
);

create index order_items_store_id_idx on public.order_items (store_id);
create index order_items_order_id_idx on public.order_items (order_id);
create index order_items_product_id_idx on public.order_items (product_id);
create index order_items_variant_id_idx on public.order_items (variant_id);

create table public.order_addresses (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  type public.order_address_type not null,
  recipient_name text not null,
  phone text,
  line1 text not null,
  line2 text,
  city text not null,
  state text not null,
  postal_code text not null,
  country_code text not null,
  created_at timestamptz not null default now(),
  constraint order_addresses_order_type_unique unique (order_id, type),
  constraint order_addresses_country_check check (country_code ~ '^[A-Z]{2}$')
);

create index order_addresses_store_id_idx on public.order_addresses (store_id);
create index order_addresses_order_id_idx on public.order_addresses (order_id);
