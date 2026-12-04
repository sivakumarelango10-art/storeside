-- Migration 0009: Audit logs, notifications, webhook events, and transactional outbox

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  store_id uuid references public.stores (id) on delete set null,
  actor_id uuid references public.users (id) on delete set null,
  action text not null,
  resource_type text not null,
  resource_id uuid,
  before_data jsonb,
  after_data jsonb,
  ip_address text,
  user_agent text,
  created_at timestamptz not null default now()
);

create index audit_logs_store_id_idx on public.audit_logs (store_id, created_at desc);
create index audit_logs_actor_id_idx on public.audit_logs (actor_id, created_at desc);
create index audit_logs_resource_idx on public.audit_logs (resource_type, resource_id);
create index audit_logs_created_at_idx on public.audit_logs (created_at desc);

create trigger trg_audit_logs_immutable
  before update or delete on public.audit_logs
  for each row execute function private.prevent_mutation();

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  store_id uuid references public.stores (id) on delete cascade,
  user_id uuid references public.users (id) on delete cascade,
  channel public.notification_channel not null,
  template_key text not null,
  recipient text not null,
  payload jsonb not null default '{}'::jsonb,
  status public.notification_status not null default 'pending',
  sent_at timestamptz,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index notifications_store_id_idx on public.notifications (store_id);
create index notifications_user_id_idx on public.notifications (user_id);
create index notifications_status_created_idx on public.notifications (status, created_at)
  where status = 'pending';

create trigger trg_notifications_updated_at
  before update on public.notifications
  for each row execute function private.set_updated_at();

create table public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint webhook_events_provider_event_unique unique (provider, event_id)
);

create index webhook_events_created_at_idx on public.webhook_events (created_at desc);

create table public.outbox_events (
  id uuid primary key default gen_random_uuid(),
  store_id uuid references public.stores (id) on delete cascade,
  aggregate_type text not null,
  aggregate_id uuid not null,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  attempts integer not null default 0,
  last_error text,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint outbox_events_attempts_nonneg_check check (attempts >= 0)
);

create index outbox_events_store_id_idx on public.outbox_events (store_id);
create index outbox_events_unprocessed_idx on public.outbox_events (created_at)
  where processed_at is null;
