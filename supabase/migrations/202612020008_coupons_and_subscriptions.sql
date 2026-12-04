-- Migration 0008: Coupons, coupon redemptions, plans, entitlements, and subscriptions

create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  code text not null,
  discount_type public.coupon_discount_type not null,
  discount_value numeric(12, 2) not null,
  min_order_amount numeric(12, 2),
  max_discount_amount numeric(12, 2),
  usage_limit integer,
  usage_count integer not null default 0,
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint coupons_store_code_unique unique (store_id, code),
  constraint coupons_code_uppercase_check check (code = upper(code)),
  constraint coupons_discount_value_positive_check check (discount_value > 0),
  constraint coupons_percentage_cap_check check (
    discount_type <> 'percentage' or discount_value <= 100
  ),
  constraint coupons_min_order_nonneg_check check (min_order_amount is null or min_order_amount >= 0),
  constraint coupons_max_discount_nonneg_check check (
    max_discount_amount is null or max_discount_amount >= 0
  ),
  constraint coupons_usage_limit_positive_check check (usage_limit is null or usage_limit > 0),
  constraint coupons_usage_count_nonneg_check check (usage_count >= 0),
  constraint coupons_window_check check (ends_at is null or starts_at is null or ends_at >= starts_at)
);

create index coupons_store_id_idx on public.coupons (store_id);

create trigger trg_coupons_updated_at
  before update on public.coupons
  for each row execute function private.set_updated_at();

-- Wire checkout_sessions.coupon_id FK now that coupons exists
alter table public.checkout_sessions
  add constraint checkout_sessions_coupon_id_fkey
  foreign key (coupon_id) references public.coupons (id) on delete set null;

create index checkout_sessions_coupon_id_idx on public.checkout_sessions (coupon_id);

create table public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  coupon_id uuid not null references public.coupons (id) on delete restrict,
  order_id uuid not null references public.orders (id) on delete cascade,
  customer_id uuid references public.customers (id) on delete set null,
  discount_applied numeric(12, 2) not null,
  created_at timestamptz not null default now(),
  constraint coupon_redemptions_coupon_order_unique unique (coupon_id, order_id),
  constraint coupon_redemptions_discount_nonneg_check check (discount_applied >= 0)
);

create index coupon_redemptions_store_id_idx on public.coupon_redemptions (store_id);
create index coupon_redemptions_coupon_id_idx on public.coupon_redemptions (coupon_id);
create index coupon_redemptions_order_id_idx on public.coupon_redemptions (order_id);
create index coupon_redemptions_customer_id_idx on public.coupon_redemptions (customer_id);

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null,
  description text,
  price_monthly numeric(12, 2) not null,
  price_yearly numeric(12, 2),
  currency text not null default 'INR',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint plans_code_unique unique (code),
  constraint plans_code_format_check check (code ~ '^[a-z0-9]+(?:_[a-z0-9]+)*$'),
  constraint plans_price_monthly_nonneg_check check (price_monthly >= 0),
  constraint plans_price_yearly_nonneg_check check (price_yearly is null or price_yearly >= 0),
  constraint plans_currency_format_check check (currency ~ '^[A-Z]{3}$')
);

create trigger trg_plans_updated_at
  before update on public.plans
  for each row execute function private.set_updated_at();

create table public.entitlements (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.plans (id) on delete cascade,
  key text not null,
  limit_value integer,
  feature_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint entitlements_plan_key_unique unique (plan_id, key),
  constraint entitlements_limit_nonneg_check check (limit_value is null or limit_value >= 0)
);

create index entitlements_plan_id_idx on public.entitlements (plan_id);

create trigger trg_entitlements_updated_at
  before update on public.entitlements
  for each row execute function private.set_updated_at();

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  plan_id uuid not null references public.plans (id) on delete restrict,
  status public.subscription_status not null default 'pending',
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index subscriptions_store_id_idx on public.subscriptions (store_id);
create index subscriptions_plan_id_idx on public.subscriptions (plan_id);
create unique index subscriptions_one_live_per_store_uidx on public.subscriptions (store_id)
  where status in ('pending', 'active', 'past_due');

create trigger trg_subscriptions_updated_at
  before update on public.subscriptions
  for each row execute function private.set_updated_at();
