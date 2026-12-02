-- Migration 0003: Categories, products, product variants, category mappings, and media

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  parent_id uuid references public.categories (id) on delete set null,
  name text not null,
  slug text not null,
  description text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint categories_store_slug_unique unique (store_id, slug),
  constraint categories_slug_format_check check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  constraint categories_no_self_parent_check check (parent_id is distinct from id)
);

create index categories_store_id_idx on public.categories (store_id);
create index categories_parent_id_idx on public.categories (parent_id);
create index categories_store_active_idx on public.categories (store_id, sort_order) where is_active = true;

create trigger trg_categories_updated_at
  before update on public.categories
  for each row execute function private.set_updated_at();

create table public.products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  title text not null,
  slug text not null,
  description text,
  status public.product_status not null default 'draft',
  base_price numeric(12, 2) not null,
  compare_at_price numeric(12, 2),
  currency text not null default 'INR',
  sku_prefix text,
  metadata jsonb not null default '{}'::jsonb,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint products_store_slug_unique unique (store_id, slug),
  constraint products_slug_format_check check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  constraint products_base_price_nonneg_check check (base_price >= 0),
  constraint products_compare_price_nonneg_check check (compare_at_price is null or compare_at_price >= 0),
  constraint products_currency_format_check check (currency ~ '^[A-Z]{3}$')
);

create index products_store_id_idx on public.products (store_id);
create index products_store_active_idx on public.products (store_id, created_at desc)
  where status = 'active' and deleted_at is null;

create trigger trg_products_updated_at
  before update on public.products
  for each row execute function private.set_updated_at();

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  title text not null,
  sku text not null,
  barcode text,
  price numeric(12, 2) not null,
  compare_at_price numeric(12, 2),
  options jsonb not null default '{}'::jsonb,
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint product_variants_store_sku_unique unique (store_id, sku),
  constraint product_variants_price_nonneg_check check (price >= 0),
  constraint product_variants_compare_price_nonneg_check check (compare_at_price is null or compare_at_price >= 0)
);

create index product_variants_store_id_idx on public.product_variants (store_id);
create index product_variants_product_id_idx on public.product_variants (product_id);
create unique index product_variants_default_uidx on public.product_variants (product_id) where is_default = true;

create trigger trg_product_variants_updated_at
  before update on public.product_variants
  for each row execute function private.set_updated_at();

create table public.product_categories (
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (product_id, category_id)
);

create index product_categories_store_id_idx on public.product_categories (store_id);
create index product_categories_category_id_idx on public.product_categories (category_id);

create table public.product_media (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  storage_path text not null,
  alt_text text,
  mime_type text,
  size_bytes bigint,
  sort_order integer not null default 0,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint product_media_size_positive_check check (size_bytes is null or size_bytes > 0)
);

create index product_media_store_id_idx on public.product_media (store_id);
create index product_media_product_id_idx on public.product_media (product_id, sort_order);
create unique index product_media_primary_uidx on public.product_media (product_id) where is_primary = true;

create trigger trg_product_media_updated_at
  before update on public.product_media
  for each row execute function private.set_updated_at();
