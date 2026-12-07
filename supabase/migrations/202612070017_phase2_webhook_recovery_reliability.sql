-- Migration 0017: Phase 2 webhook recovery state machine, idempotent payment_events dedupe, and recovery outbox index

begin;

set local lock_timeout = '10s';

select pg_advisory_xact_lock(hashtext('storeside:migration:0017:webhook_recovery_reliability'));

lock table public.webhook_events in share row exclusive mode;
lock table public.payment_events in share row exclusive mode;
lock table public.outbox_events in share row exclusive mode;

-- ============================================================================
-- 1. Webhook event lifecycle state, retry/dead-letter metadata & match linkage
-- ============================================================================

alter table public.webhook_events
  add column if not exists status text not null default 'received',
  add column if not exists processing_outcome text,
  add column if not exists attempts integer not null default 0,
  add column if not exists last_error text,
  add column if not exists failure_reason text,
  add column if not exists last_attempt_at timestamptz,
  add column if not exists next_attempt_at timestamptz,
  add column if not exists rejected_at timestamptz,
  add column if not exists dead_lettered_at timestamptz,
  add column if not exists matched_payment_id uuid references public.payments (id) on delete set null,
  add column if not exists matched_refund_id uuid references public.refunds (id) on delete set null;

-- Backfill existing rows before attaching strict state/timestamp invariants
update public.webhook_events
set
  status = case
    when processed_at is not null then 'processed'
    when signature_verified = true then 'unmatched_pending'
    else 'rejected'
  end,
  rejected_at = case
    when processed_at is null and signature_verified = false and rejected_at is null then coalesce(created_at, now())
    else rejected_at
  end,
  processing_outcome = coalesce(
    processing_outcome,
    case
      when processed_at is not null then 'legacy_processed'
      when signature_verified = true then 'unmatched_entity_pending'
      else 'legacy_unverified_rejected'
    end
  );

alter table public.webhook_events
  add constraint webhook_events_status_check
    check (
      status in (
        'received',
        'processing',
        'processed',
        'unmatched_pending',
        'retry_scheduled',
        'rejected',
        'dead_lettered'
      )
    ),
  add constraint webhook_events_attempts_nonneg_check
    check (attempts >= 0),
  add constraint webhook_events_state_timestamps_check
    check (
      (status = 'processed' and processed_at is not null and rejected_at is null and dead_lettered_at is null)
      or (status = 'rejected' and processed_at is null and rejected_at is not null and dead_lettered_at is null)
      or (status = 'dead_lettered' and processed_at is null and rejected_at is null and dead_lettered_at is not null)
      or (status in ('received', 'processing', 'unmatched_pending', 'retry_scheduled') and processed_at is null and rejected_at is null and dead_lettered_at is null)
    );

create index webhook_events_recovery_queue_idx
  on public.webhook_events (next_attempt_at, created_at)
  where status in ('unmatched_pending', 'retry_scheduled');

create index webhook_events_dead_lettered_idx
  on public.webhook_events (dead_lettered_at desc)
  where status = 'dead_lettered';

create index webhook_events_rejected_idx
  on public.webhook_events (rejected_at desc)
  where status = 'rejected';

-- ============================================================================
-- 2. Idempotent payment_events dedupe key (prevents duplicate mismatch/settle rows)
-- ============================================================================

alter table public.payment_events
  add column if not exists dedupe_key text;

create unique index payment_events_dedupe_uidx
  on public.payment_events (payment_id, event_type, dedupe_key)
  where dedupe_key is not null;

-- ============================================================================
-- 3. Active webhook recovery outbox uniqueness (one active recovery job per webhook)
-- ============================================================================

create unique index outbox_events_active_webhook_recover_uidx
  on public.outbox_events (aggregate_id)
  where aggregate_type = 'webhook_event'
    and event_type = 'webhook.recover'
    and processed_at is null
    and dead_lettered_at is null;

commit;
