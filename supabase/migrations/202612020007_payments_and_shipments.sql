-- Migration 0007: Payments, payment events, refunds, shipments, and shipment events

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete restrict,
  provider text not null,
  provider_payment_id text,
  idempotency_key text not null,
  amount numeric(12, 2) not null,
  currency text not null default 'INR',
  status public.payment_status not null default 'pending',
  raw_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payments_idempotency_unique unique (idempotency_key),
  constraint payments_amount_nonneg_check check (amount >= 0),
  constraint payments_currency_format_check check (currency ~ '^[A-Z]{3}$')
);

create index payments_store_id_idx on public.payments (store_id);
create index payments_order_id_idx on public.payments (order_id);
create unique index payments_provider_payment_uidx on public.payments (provider, provider_payment_id)
  where provider_payment_id is not null;

create trigger trg_payments_updated_at
  before update on public.payments
  for each row execute function private.set_updated_at();

create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  payment_id uuid not null references public.payments (id) on delete cascade,
  provider_event_id text,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index payment_events_store_id_idx on public.payment_events (store_id);
create index payment_events_payment_id_idx on public.payment_events (payment_id, created_at);

create trigger trg_payment_events_immutable
  before update or delete on public.payment_events
  for each row execute function private.prevent_mutation();

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete restrict,
  payment_id uuid not null references public.payments (id) on delete restrict,
  provider_refund_id text,
  amount numeric(12, 2) not null,
  currency text not null default 'INR',
  reason text,
  status public.refund_status not null default 'pending',
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint refunds_amount_positive_check check (amount > 0),
  constraint refunds_currency_format_check check (currency ~ '^[A-Z]{3}$')
);

create index refunds_store_id_idx on public.refunds (store_id);
create index refunds_order_id_idx on public.refunds (order_id);
create index refunds_payment_id_idx on public.refunds (payment_id);
create index refunds_created_by_idx on public.refunds (created_by);

create trigger trg_refunds_updated_at
  before update on public.refunds
  for each row execute function private.set_updated_at();

create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  carrier text,
  tracking_number text,
  tracking_url text,
  status public.shipment_status not null default 'pending',
  shipped_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index shipments_store_id_idx on public.shipments (store_id);
create index shipments_order_id_idx on public.shipments (order_id);

create trigger trg_shipments_updated_at
  before update on public.shipments
  for each row execute function private.set_updated_at();

create table public.shipment_events (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  shipment_id uuid not null references public.shipments (id) on delete cascade,
  status public.shipment_status not null,
  description text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index shipment_events_store_id_idx on public.shipment_events (store_id);
create index shipment_events_shipment_id_idx on public.shipment_events (shipment_id, occurred_at);

create trigger trg_shipment_events_immutable
  before update or delete on public.shipment_events
  for each row execute function private.prevent_mutation();
