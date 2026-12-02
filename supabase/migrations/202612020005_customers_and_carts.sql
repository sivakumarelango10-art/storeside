-- Migration 0005: Customers, customer addresses, carts, and cart items

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  user_id uuid references public.users (id) on delete set null,
  email text not null,
  phone text,
  full_name text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customers_store_email_unique unique (store_id, email),
  constraint customers_email_lowercase_check check (email = lower(email))
);

create index customers_store_id_idx on public.customers (store_id);
create index customers_user_id_idx on public.customers (user_id);
create unique index customers_store_user_uidx on public.customers (store_id, user_id)
  where user_id is not null;

create trigger trg_customers_updated_at
  before update on public.customers
  for each row execute function private.set_updated_at();

create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  label text,
  recipient_name text not null,
  phone text,
  line1 text not null,
  line2 text,
  city text not null,
  state text not null,
  postal_code text not null,
  country_code text not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customer_addresses_country_check check (country_code ~ '^[A-Z]{2}$')
);

create index customer_addresses_store_id_idx on public.customer_addresses (store_id);
create index customer_addresses_customer_id_idx on public.customer_addresses (customer_id);
create unique index customer_addresses_default_uidx on public.customer_addresses (customer_id)
  where is_default = true;

create trigger trg_customer_addresses_updated_at
  before update on public.customer_addresses
  for each row execute function private.set_updated_at();

create table public.carts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  customer_id uuid references public.customers (id) on delete set null,
  session_token text,
  currency text not null default 'INR',
  status public.cart_status not null default 'active',
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint carts_currency_format_check check (currency ~ '^[A-Z]{3}$')
);

create index carts_store_id_idx on public.carts (store_id);
create index carts_customer_id_idx on public.carts (customer_id);
create unique index carts_active_session_uidx on public.carts (store_id, session_token)
  where session_token is not null and status = 'active';

create trigger trg_carts_updated_at
  before update on public.carts
  for each row execute function private.set_updated_at();

create table public.cart_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  cart_id uuid not null references public.carts (id) on delete cascade,
  variant_id uuid not null references public.product_variants (id) on delete cascade,
  quantity integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cart_items_cart_variant_unique unique (cart_id, variant_id),
  constraint cart_items_quantity_positive_check check (quantity > 0)
);

create index cart_items_store_id_idx on public.cart_items (store_id);
create index cart_items_cart_id_idx on public.cart_items (cart_id);
create index cart_items_variant_id_idx on public.cart_items (variant_id);

create trigger trg_cart_items_updated_at
  before update on public.cart_items
  for each row execute function private.set_updated_at();
