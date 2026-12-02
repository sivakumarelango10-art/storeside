-- Migration 0001: Private schema, helper trigger functions, and domain enums
-- Source of truth for StoreSide PostgreSQL schema.

create schema if not exists private;
revoke all on schema private from public;

-- Trigger helper to maintain updated_at timestamps automatically
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Trigger helper to enforce immutability on append-only audit/ledger tables
create or replace function private.prevent_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Rows in %.% are immutable and cannot be modified or deleted', tg_table_schema, tg_table_name
    using errcode = '42501';
end;
$$;

-- Domain enums
create type public.platform_role as enum ('user', 'super_admin');
create type public.store_status as enum ('active', 'suspended', 'archived');
create type public.store_role as enum ('owner', 'manager', 'staff');
create type public.member_status as enum ('invited', 'active', 'suspended');
create type public.product_status as enum ('draft', 'active', 'archived');
create type public.inventory_movement_reason as enum (
  'initial',
  'restock',
  'adjustment',
  'reservation',
  'release',
  'sale',
  'return'
);
create type public.stock_reservation_status as enum ('active', 'confirmed', 'released', 'expired');
create type public.cart_status as enum ('active', 'converted', 'abandoned');
create type public.checkout_session_status as enum ('open', 'completed', 'expired', 'cancelled');
create type public.order_status as enum (
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
  'refunded'
);
create type public.payment_status as enum (
  'unpaid',
  'pending',
  'paid',
  'partially_refunded',
  'refunded',
  'failed'
);
create type public.order_address_type as enum ('shipping', 'billing');
create type public.refund_status as enum ('pending', 'succeeded', 'failed');
create type public.shipment_status as enum (
  'pending',
  'label_created',
  'in_transit',
  'delivered',
  'returned',
  'cancelled'
);
create type public.coupon_discount_type as enum ('percentage', 'fixed_amount');
create type public.subscription_status as enum ('pending', 'active', 'past_due', 'cancelled', 'expired');
create type public.notification_channel as enum ('email', 'whatsapp', 'in_app');
create type public.notification_status as enum ('pending', 'sent', 'failed');
