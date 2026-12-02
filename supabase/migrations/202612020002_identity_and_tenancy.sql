-- Migration 0002: Identity, stores, store memberships, and custom domains

create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  avatar_url text,
  platform_role public.platform_role not null default 'user',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint users_email_lowercase_check check (email = lower(email))
);

create unique index users_email_uidx on public.users (email);
create index users_platform_role_idx on public.users (platform_role) where platform_role = 'super_admin';

create trigger trg_users_updated_at
  before update on public.users
  for each row execute function private.set_updated_at();

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.users (id) on delete restrict,
  name text not null,
  slug text not null,
  description text,
  logo_url text,
  status public.store_status not null default 'active',
  default_currency text not null default 'INR',
  timezone text not null default 'UTC',
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint stores_slug_unique unique (slug),
  constraint stores_slug_format_check check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  constraint stores_currency_format_check check (default_currency ~ '^[A-Z]{3}$')
);

create index stores_owner_id_idx on public.stores (owner_id);
create index stores_status_idx on public.stores (status);

create trigger trg_stores_updated_at
  before update on public.stores
  for each row execute function private.set_updated_at();

create table public.store_members (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  role public.store_role not null,
  permissions jsonb not null default '[]'::jsonb,
  status public.member_status not null default 'active',
  invited_by uuid references public.users (id) on delete set null,
  invited_at timestamptz,
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint store_members_store_user_unique unique (store_id, user_id),
  constraint store_members_permissions_array_check check (jsonb_typeof(permissions) = 'array')
);

create index store_members_store_id_idx on public.store_members (store_id);
create index store_members_user_id_idx on public.store_members (user_id);
create index store_members_invited_by_idx on public.store_members (invited_by);
create index store_members_user_active_idx on public.store_members (user_id, store_id) where status = 'active';

create trigger trg_store_members_updated_at
  before update on public.store_members
  for each row execute function private.set_updated_at();

create table public.store_domains (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  domain text not null,
  is_primary boolean not null default false,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint store_domains_domain_unique unique (domain),
  constraint store_domains_lowercase_check check (domain = lower(domain))
);

create index store_domains_store_id_idx on public.store_domains (store_id);
create unique index store_domains_primary_uidx on public.store_domains (store_id) where is_primary = true;

create trigger trg_store_domains_updated_at
  before update on public.store_domains
  for each row execute function private.set_updated_at();
