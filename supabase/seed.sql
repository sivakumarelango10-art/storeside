-- StoreSide idempotent development seed data
-- Safe to run locally via `supabase db reset`; contains NO real credentials or secrets.

-- ============================================================================
-- 1. SaaS Plans & Entitlements (safe reference catalog)
-- ============================================================================

insert into public.plans (id, code, name, description, price_monthly, price_yearly, currency, is_active)
values
  (
    '10000000-0000-4000-8000-000000000001',
    'starter',
    'Starter',
    'Essential storefront, catalog, and order management for new sellers.',
    0.00,
    0.00,
    'INR',
    true
  ),
  (
    '10000000-0000-4000-8000-000000000002',
    'growth',
    'Growth',
    'Expanded catalog limits, staff accounts, and sales analytics.',
    999.00,
    9990.00,
    'INR',
    true
  ),
  (
    '10000000-0000-4000-8000-000000000003',
    'scale',
    'Scale',
    'High-volume store limits, custom domains, and full reporting exports.',
    2999.00,
    29990.00,
    'INR',
    true
  )
on conflict (code) do nothing;

insert into public.entitlements (id, plan_id, key, limit_value, feature_enabled)
values
  -- Starter
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'max_products', 25, true),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'max_staff', 2, true),
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'custom_domain', null, false),
  ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', 'analytics_export', null, false),
  -- Growth
  ('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000002', 'max_products', 500, true),
  ('20000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000002', 'max_staff', 10, true),
  ('20000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000002', 'custom_domain', null, true),
  ('20000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000002', 'analytics_export', null, true),
  -- Scale
  ('20000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-000000000003', 'max_products', 10000, true),
  ('20000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000003', 'max_staff', 50, true),
  ('20000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000003', 'custom_domain', null, true),
  ('20000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-000000000003', 'analytics_export', null, true)
on conflict (plan_id, key) do nothing;

-- ============================================================================
-- 2. Optional local dev sample store & catalog (auth.users guarded, no passwords)
-- ============================================================================

do $$
declare
  v_owner_id uuid := '30000000-0000-4000-8000-000000000001';
  v_store_id uuid := '40000000-0000-4000-8000-000000000001';
  v_cat_id uuid := '50000000-0000-4000-8000-000000000001';
  v_prod_id uuid := '60000000-0000-4000-8000-000000000001';
  v_var_id uuid := '70000000-0000-4000-8000-000000000001';
  v_inv_id uuid := '80000000-0000-4000-8000-000000000001';
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'auth' and table_name = 'users'
  ) then
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (
      v_owner_id,
      '00000000-0000-0000-0000-000000000000',
      'authenticated',
      'authenticated',
      'demo-seller@storeside.local',
      '',
      now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Demo Seller"}'::jsonb,
      now(),
      now()
    )
    on conflict (id) do nothing;

    insert into public.users (id, email, full_name, platform_role, is_active)
    values (v_owner_id, 'demo-seller@storeside.local', 'Demo Seller', 'user', true)
    on conflict (id) do nothing;

    insert into public.stores (id, owner_id, name, slug, description, status, default_currency, timezone)
    values (
      v_store_id,
      v_owner_id,
      'Demo Craft Store',
      'demo-craft',
      'Local development sample storefront.',
      'active',
      'INR',
      'Asia/Kolkata'
    )
    on conflict (slug) do nothing;

    insert into public.store_members (store_id, user_id, role, permissions, status, joined_at)
    values (v_store_id, v_owner_id, 'owner', '["*"]'::jsonb, 'active', now())
    on conflict (store_id, user_id) do nothing;

    insert into public.subscriptions (store_id, plan_id, status, current_period_start, current_period_end)
    values (
      v_store_id,
      '10000000-0000-4000-8000-000000000002',
      'active',
      now(),
      now() + interval '30 days'
    )
    on conflict do nothing;

    insert into public.categories (id, store_id, name, slug, sort_order, is_active)
    values (v_cat_id, v_store_id, 'Apparel', 'apparel', 1, true)
    on conflict (store_id, slug) do nothing;

    insert into public.products (id, store_id, title, slug, description, status, base_price, currency)
    values (
      v_prod_id,
      v_store_id,
      'Classic Cotton Tee',
      'classic-cotton-tee',
      '100% combed cotton everyday t-shirt.',
      'active',
      799.00,
      'INR'
    )
    on conflict (store_id, slug) do nothing;

    insert into public.product_categories (store_id, product_id, category_id)
    values (v_store_id, v_prod_id, v_cat_id)
    on conflict (product_id, category_id) do nothing;

    insert into public.product_variants (id, store_id, product_id, title, sku, price, options, is_default, is_active)
    values (
      v_var_id,
      v_store_id,
      v_prod_id,
      'M / Charcoal',
      'DEMO-TEE-M-CHR',
      799.00,
      '{"size":"M","color":"Charcoal"}'::jsonb,
      true,
      true
    )
    on conflict (store_id, sku) do nothing;

    insert into public.inventory_items (id, store_id, variant_id, on_hand, reserved, low_stock_threshold, track_inventory)
    values (v_inv_id, v_store_id, v_var_id, 25, 0, 5, true)
    on conflict (variant_id) do nothing;

    insert into public.inventory_movements (store_id, inventory_item_id, delta, reason, note, actor_id)
    select v_store_id, v_inv_id, 25, 'initial', 'Initial local dev seed stock', v_owner_id
    where not exists (
      select 1 from public.inventory_movements where inventory_item_id = v_inv_id
    );
  end if;
end $$;
