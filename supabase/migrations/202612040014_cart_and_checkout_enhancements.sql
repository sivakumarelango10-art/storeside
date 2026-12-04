-- Migration 0014: Cart item price snapshots, checkout address/fingerprint fields, and single open session per cart

-- ============================================================================
-- 1. Cart item price snapshot for server-side price-change detection
-- ============================================================================

alter table public.cart_items
  add column unit_price_snapshot numeric(12, 2);

alter table public.cart_items
  add constraint cart_items_unit_price_snapshot_nonneg_check
  check (unit_price_snapshot is null or unit_price_snapshot >= 0);

-- ============================================================================
-- 2. Checkout session address snapshots, email, request fingerprint, and open uniqueness
-- ============================================================================

alter table public.checkout_sessions
  add column request_fingerprint text,
  add column customer_email text,
  add column shipping_address_id uuid references public.customer_addresses (id) on delete set null,
  add column shipping_address jsonb,
  add column billing_address jsonb,
  add column notes text;

alter table public.checkout_sessions
  add constraint checkout_sessions_email_lowercase_check
  check (customer_email is null or customer_email = lower(customer_email));

alter table public.checkout_sessions
  add constraint checkout_sessions_fingerprint_nonempty_check
  check (request_fingerprint is null or length(btrim(request_fingerprint)) > 0);

create index checkout_sessions_shipping_address_id_idx
  on public.checkout_sessions (shipping_address_id);

create unique index checkout_sessions_cart_open_uidx
  on public.checkout_sessions (cart_id)
  where status = 'open';
