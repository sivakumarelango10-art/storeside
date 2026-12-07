-- Migration 0016: Phase 2 payment lifecycle, outbox fencing, webhook verification, and refund foundation

begin;

set local lock_timeout = '10s';

-- Acquire migration serialization advisory lock and canonical table locks before any preflight read
-- so payments, refunds, outbox_events, orders, checkout_sessions, and webhook_events stay consistent.
select pg_advisory_xact_lock(hashtext('storeside:migration:0016:payments_outbox_refunds'));

lock table public.checkout_sessions in share mode;
lock table public.payments in share row exclusive mode;
lock table public.orders in share mode;
lock table public.refunds in share row exclusive mode;
lock table public.outbox_events in share row exclusive mode;
lock table public.webhook_events in share mode;

-- ============================================================================
-- 1. Structural column additions (rolled back atomically if any preflight fails)
-- ============================================================================

alter table public.checkout_sessions
  add column if not exists save_shipping_address boolean not null default false,
  add column if not exists saved_user_address_id uuid;

alter table public.payments
  add column if not exists checkout_session_id uuid,
  add column if not exists verified_captured_amount numeric(12, 2),
  add column if not exists verified_capture_source text,
  add column if not exists verified_captured_at timestamptz;

alter table public.refunds
  add column if not exists checkout_session_id uuid,
  add column if not exists provider text,
  add column if not exists idempotency_key text,
  add column if not exists provider_attempt_state text;

alter table public.outbox_events
  add column if not exists claimed_by text,
  add column if not exists claim_token uuid,
  add column if not exists claim_version bigint not null default 0,
  add column if not exists claim_expires_at timestamptz,
  add column if not exists next_attempt_at timestamptz,
  add column if not exists dead_lettered_at timestamptz;

alter table public.webhook_events
  add column if not exists signature_verified boolean not null default false,
  add column if not exists verified_at timestamptz,
  add column if not exists verification_method text,
  add column if not exists raw_body_sha256 text,
  add column if not exists provider_payment_id text,
  add column if not exists provider_idempotency_key text,
  add column if not exists verified_amount numeric(12, 2),
  add column if not exists verified_currency text;

-- ============================================================================
-- 2. Strict read-only preflight validation (aborts before any data mutation)
-- ============================================================================

do $$
declare
  v_outbox_conflict_groups bigint;
  v_outbox_conflict_rows bigint;
  v_outbox_sample text;
  v_payment_issue_count bigint;
  v_payment_sample text;
  v_refund_issue_count bigint;
  v_refund_sample text;
  v_dup_refund_idem_count bigint;
  v_dup_refund_idem_sample text;
  v_dup_provider_refund_count bigint;
  v_dup_provider_refund_sample text;
  v_pending_conflict_count bigint;
  v_pending_conflict_sample text;
  v_over_refund_count bigint;
  v_over_refund_sample text;
  v_unexpected_refund_uidx_count bigint;
  v_unexpected_refund_uidx_names text;
begin
  -- A. Unbounded count of duplicate active payment.initiate outbox rows (independent of LIMIT 25 sample)
  with all_outbox_conflicts as (
    select
      aggregate_id,
      count(*)::bigint as active_rows,
      array_agg(id::text order by created_at asc, id asc) as event_ids
    from public.outbox_events
    where aggregate_type = 'payment'
      and event_type = 'payment.initiate'
      and processed_at is null
      and dead_lettered_at is null
    group by aggregate_id
    having count(*) > 1
  )
  select
    (select count(*)::bigint from all_outbox_conflicts),
    (select coalesce(sum(active_rows), 0)::bigint from all_outbox_conflicts),
    (
      select string_agg(
        format('payment_id=%s outbox_event_ids=[%s]', aggregate_id, array_to_string(event_ids, ',')),
        '; '
      )
      from (
        select aggregate_id, event_ids
        from all_outbox_conflicts
        order by aggregate_id asc
        limit 25
      ) sample
    )
  into v_outbox_conflict_groups, v_outbox_conflict_rows, v_outbox_sample;

  if v_outbox_conflict_groups > 0 then
    raise exception
      'Migration 0016 preflight aborted: % payment(s) (% active rows) have duplicate active payment.initiate outbox events. Sample (up to 25): [%]. All rows preserved untouched.',
      v_outbox_conflict_groups,
      v_outbox_conflict_rows,
      coalesce(v_outbox_sample, '')
      using errcode = '23505';
  end if;

  -- B. Validate ALL payments rows (both NULL and already-populated checkout_session_id)
  with payment_issues as (
    select
      p.id as payment_id,
      case
        when p.order_id is null and p.checkout_session_id is null then 'missing_order_and_session'
        when p.order_id is not null and o.id is null then 'missing_order_row'
        when o.id is not null and o.store_id <> p.store_id then 'payment_order_store_mismatch'
        when p.checkout_session_id is not null and cs_p.id is null then 'missing_payment_checkout_session'
        when cs_p.id is not null and cs_p.store_id <> p.store_id then 'payment_session_store_mismatch'
        when p.checkout_session_id is null and o.checkout_session_id is null then 'unmapped_order_missing_checkout_session'
        when o.checkout_session_id is not null and cs_o.id is null then 'missing_order_checkout_session'
        when cs_o.id is not null and cs_o.store_id <> p.store_id then 'order_session_store_mismatch'
        when p.checkout_session_id is not null
          and o.id is not null
          and o.checkout_session_id is distinct from p.checkout_session_id then 'payment_order_session_mismatch'
        when p.verified_captured_amount is not null and p.verified_captured_amount <= 0 then 'nonpositive_verified_captured_amount'
        else null
      end as issue
    from public.payments p
    left join public.orders o on o.id = p.order_id
    left join public.checkout_sessions cs_p on cs_p.id = p.checkout_session_id
    left join public.checkout_sessions cs_o on cs_o.id = o.checkout_session_id
  ),
  bad_payments as (
    select payment_id, issue
    from payment_issues
    where issue is not null
  )
  select
    (select count(*)::bigint from bad_payments),
    (
      select string_agg(format('payment_id=%s (%s)', payment_id, issue), '; ')
      from (
        select payment_id, issue
        from bad_payments
        order by payment_id asc
        limit 25
      ) sample
    )
  into v_payment_issue_count, v_payment_sample;

  if v_payment_issue_count > 0 then
    raise exception
      'Migration 0016 preflight aborted: % invalid or unmappable payment record(s) found. Sample (up to 25): [%]. All existing financial records preserved untouched.',
      v_payment_issue_count,
      coalesce(v_payment_sample, '')
      using errcode = '23503';
  end if;

  -- C. Validate ALL refunds rows (relationship, provider identity, NULL & non-NULL checkout_session_id)
  with refund_issues as (
    select
      r.id as refund_id,
      case
        when p.id is null then 'missing_payment_row'
        when r.provider is not null and nullif(btrim(r.provider), '') is distinct from nullif(btrim(p.provider), '') then 'refund_payment_provider_mismatch'
        when coalesce(nullif(btrim(r.provider), ''), nullif(btrim(p.provider), '')) is null then 'missing_effective_provider'
        when p.store_id <> r.store_id then 'refund_payment_store_mismatch'
        when p.currency <> r.currency then 'refund_payment_currency_mismatch'
        when r.order_id is not null and o.id is null then 'missing_order_row'
        when o.id is not null and o.store_id <> r.store_id then 'refund_order_store_mismatch'
        when r.order_id is distinct from p.order_id then 'refund_payment_order_mismatch'
        when r.checkout_session_id is not null and cs_r.id is null then 'missing_refund_checkout_session'
        when cs_r.id is not null and cs_r.store_id <> r.store_id then 'refund_session_store_mismatch'
        when r.checkout_session_id is null
          and coalesce(p.checkout_session_id, o.checkout_session_id) is null then 'unmapped_refund_missing_checkout_session'
        when r.checkout_session_id is not null
          and coalesce(p.checkout_session_id, o.checkout_session_id) is distinct from r.checkout_session_id then 'refund_payment_order_session_mismatch'
        else null
      end as issue
    from public.refunds r
    left join public.payments p on p.id = r.payment_id
    left join public.orders o on o.id = r.order_id
    left join public.checkout_sessions cs_r on cs_r.id = r.checkout_session_id
  ),
  bad_refunds as (
    select refund_id, issue
    from refund_issues
    where issue is not null
  )
  select
    (select count(*)::bigint from bad_refunds),
    (
      select string_agg(format('refund_id=%s (%s)', refund_id, issue), '; ')
      from (
        select refund_id, issue
        from bad_refunds
        order by refund_id asc
        limit 25
      ) sample
    )
  into v_refund_issue_count, v_refund_sample;

  if v_refund_issue_count > 0 then
    raise exception
      'Migration 0016 preflight aborted: % invalid or unmappable refund record(s) found. Sample (up to 25): [%]. All existing financial records preserved untouched.',
      v_refund_issue_count,
      coalesce(v_refund_sample, '')
      using errcode = '23503';
  end if;

  -- D. Duplicate effective idempotency keys across settled or keyed refunds
  with effective_keys as (
    select
      r.id as refund_id,
      case
        when r.idempotency_key is not null then r.idempotency_key
        when r.status in ('succeeded', 'failed') then 'legacy_refund:' || r.payment_id::text || ':' || r.id::text
        else null
      end as eff_key
    from public.refunds r
  ),
  dup_keys as (
    select
      eff_key,
      array_agg(refund_id::text order by refund_id asc) as refund_ids
    from effective_keys
    where eff_key is not null
    group by eff_key
    having count(*) > 1
  )
  select
    (select count(*)::bigint from dup_keys),
    (
      select string_agg(format('idempotency_key=%s refund_ids=[%s]', eff_key, array_to_string(refund_ids, ',')), '; ')
      from (
        select eff_key, refund_ids
        from dup_keys
        order by eff_key asc
        limit 25
      ) sample
    )
  into v_dup_refund_idem_count, v_dup_refund_idem_sample;

  if v_dup_refund_idem_count > 0 then
    raise exception
      'Migration 0016 preflight aborted: % duplicate refund idempotency_key group(s) found: [%].',
      v_dup_refund_idem_count,
      coalesce(v_dup_refund_idem_sample, '')
      using errcode = '23505';
  end if;

  -- E. Composite (effective_provider, provider_refund_id) uniqueness preflight
  with dup_provider_refs as (
    select
      coalesce(nullif(btrim(r.provider), ''), nullif(btrim(p.provider), '')) as eff_provider,
      r.provider_refund_id,
      array_agg(r.id::text order by r.id asc) as refund_ids
    from public.refunds r
    join public.payments p on p.id = r.payment_id
    where r.provider_refund_id is not null
    group by 1, 2
    having count(*) > 1
  )
  select
    (select count(*)::bigint from dup_provider_refs),
    (
      select string_agg(
        format('provider=%s provider_refund_id=%s refund_ids=[%s]', eff_provider, provider_refund_id, array_to_string(refund_ids, ',')),
        '; '
      )
      from (
        select eff_provider, provider_refund_id, refund_ids
        from dup_provider_refs
        order by eff_provider asc, provider_refund_id asc
        limit 25
      ) sample
    )
  into v_dup_provider_refund_count, v_dup_provider_refund_sample;

  if v_dup_provider_refund_count > 0 then
    raise exception
      'Migration 0016 preflight aborted: % duplicate (provider, provider_refund_id) group(s) found: [%].',
      v_dup_provider_refund_count,
      coalesce(v_dup_provider_refund_sample, '')
      using errcode = '23505';
  end if;

  -- F. Duplicate pending refunds per order, payment, or effective checkout session
  with pending_scopes as (
    select 'order_id' as scope_type, r.order_id::text as scope_id, array_agg(r.id::text order by r.id asc) as refund_ids
    from public.refunds r
    where r.status = 'pending' and r.order_id is not null
    group by r.order_id
    having count(*) > 1
    union all
    select 'payment_id' as scope_type, r.payment_id::text as scope_id, array_agg(r.id::text order by r.id asc) as refund_ids
    from public.refunds r
    where r.status = 'pending'
    group by r.payment_id
    having count(*) > 1
    union all
    select 'checkout_session_id' as scope_type,
      coalesce(r.checkout_session_id, p.checkout_session_id, o.checkout_session_id)::text as scope_id,
      array_agg(r.id::text order by r.id asc) as refund_ids
    from public.refunds r
    join public.payments p on p.id = r.payment_id
    left join public.orders o on o.id = r.order_id
    where r.status = 'pending'
      and coalesce(r.checkout_session_id, p.checkout_session_id, o.checkout_session_id) is not null
    group by 2
    having count(*) > 1
  )
  select
    (select count(*)::bigint from pending_scopes),
    (
      select string_agg(format('%s=%s refund_ids=[%s]', scope_type, scope_id, array_to_string(refund_ids, ',')), '; ')
      from (
        select scope_type, scope_id, refund_ids
        from pending_scopes
        order by scope_type asc, scope_id asc
        limit 25
      ) sample
    )
  into v_pending_conflict_count, v_pending_conflict_sample;

  if v_pending_conflict_count > 0 then
    raise exception
      'Migration 0016 preflight aborted: % scope(s) have multiple pending refunds: [%].',
      v_pending_conflict_count,
      coalesce(v_pending_conflict_sample, '')
      using errcode = '23505';
  end if;

  -- G. Cumulative (succeeded + pending) legacy refunds exceeding payment upper bound
  with over_refunds as (
    select
      p.id as payment_id,
      coalesce(p.verified_captured_amount, p.amount) as cap_limit,
      sum(r.amount) as refund_total
    from public.payments p
    join public.refunds r on r.payment_id = p.id
    where r.status in ('succeeded', 'pending')
    group by p.id, p.verified_captured_amount, p.amount
    having sum(r.amount) > coalesce(p.verified_captured_amount, p.amount)
  )
  select
    (select count(*)::bigint from over_refunds),
    (
      select string_agg(format('payment_id=%s refund_total=%s cap_limit=%s', payment_id, refund_total, cap_limit), '; ')
      from (
        select payment_id, refund_total, cap_limit
        from over_refunds
        order by payment_id asc
        limit 25
      ) sample
    )
  into v_over_refund_count, v_over_refund_sample;

  if v_over_refund_count > 0 then
    raise exception
      'Migration 0016 preflight aborted: % payment(s) have cumulative refunds exceeding payment amount: [%].',
      v_over_refund_count,
      coalesce(v_over_refund_sample, '')
      using errcode = '23514';
  end if;

  -- H. Check for unexpected unique indexes on public.refunds besides refunds_active_order_uidx
  select
    count(*)::bigint,
    string_agg(i.relname, ', ' order by i.relname)
  into v_unexpected_refund_uidx_count, v_unexpected_refund_uidx_names
  from pg_index ix
  join pg_class t on t.oid = ix.indrelid
  join pg_namespace n on n.oid = t.relnamespace
  join pg_class i on i.oid = ix.indexrelid
  where n.nspname = 'public'
    and t.relname = 'refunds'
    and ix.indisunique = true
    and ix.indisprimary = false
    and i.relname <> 'refunds_active_order_uidx';

  if v_unexpected_refund_uidx_count > 0 then
    raise exception
      'Migration 0016 preflight aborted: unexpected existing unique index(es) on public.refunds: [%]. Inspect before index replacement.',
      coalesce(v_unexpected_refund_uidx_names, '')
      using errcode = '42P07';
  end if;
end
$$;

-- ============================================================================
-- 3. Drop incompatible legacy refund unique index & perform deterministic backfills
-- ============================================================================

drop index if exists public.refunds_active_order_uidx;

update public.payments p
set checkout_session_id = o.checkout_session_id
from public.orders o
where p.checkout_session_id is null
  and p.order_id = o.id
  and o.checkout_session_id is not null
  and o.store_id = p.store_id;

-- Populate missing refund fields without overwriting any non-NULL provider or historical financial fields
update public.refunds r
set
  checkout_session_id = coalesce(r.checkout_session_id, p.checkout_session_id, o.checkout_session_id),
  provider = coalesce(r.provider, p.provider),
  idempotency_key = case
    when r.idempotency_key is not null then r.idempotency_key
    when r.status in ('succeeded', 'failed') then 'legacy_refund:' || r.payment_id::text || ':' || r.id::text
    else null
  end,
  provider_attempt_state = case
    when r.idempotency_key is null and r.status = 'pending' then coalesce(r.provider_attempt_state, 'legacy_pending_unverified')
    when r.status = 'succeeded' then coalesce(r.provider_attempt_state, 'succeeded')
    when r.status = 'failed' then coalesce(r.provider_attempt_state, 'failed')
    else r.provider_attempt_state
  end
from public.payments p
left join public.orders o on o.id = p.order_id
where r.payment_id = p.id
  and (
    r.checkout_session_id is null
    or r.provider is null
    or (r.idempotency_key is null and r.status in ('succeeded', 'failed'))
    or (r.idempotency_key is null and r.status = 'pending' and r.provider_attempt_state is null)
  );

-- ============================================================================
-- 4. Evidence-only historical capture backfill & structured chunked conflict report
-- ============================================================================

do $$
declare
  v_total_conflict_groups bigint := 0;
  v_emitted_groups bigint := 0;
  v_idx bigint := 0;
  v_chunk bigint;
  v_total_chunks bigint;
  v_chunk_size constant integer := 20;
  v_total_items integer;
  v_start_pos integer;
  v_end_pos integer;
  v_slice_ids text[];
  v_slice_amounts text[];
  v_slice_currencies text[];
  v_slice_provider_ids text[];
  rec record;
begin
  create temp table tmp_historical_capture_candidates on commit drop as
  select
    p.id as payment_id,
    p.store_id,
    p.status::text as payment_status,
    p.provider_payment_id as expected_provider_payment_id,
    p.verified_captured_amount as existing_verified_amount,
    w.id as webhook_event_id,
    w.verified_amount,
    w.verified_currency,
    w.provider_payment_id,
    w.verified_at
  from public.payments p
  join public.webhook_events w
    on w.provider = p.provider
   and w.verified_currency = p.currency
  where w.signature_verified = true
    and w.verified_at is not null
    and w.verification_method is not null
    and w.raw_body_sha256 is not null
    and w.event_type in ('payment.captured', 'charge.succeeded')
    and w.verified_amount is not null
    and w.verified_amount > 0
    and (
      (p.provider_payment_id is not null and w.provider_payment_id = p.provider_payment_id)
      or (w.provider_idempotency_key is not null and w.provider_idempotency_key = p.idempotency_key)
    );

  create temp table tmp_historical_capture_conflicts on commit drop as
  select
    c.payment_id,
    c.store_id,
    c.payment_status,
    c.existing_verified_amount,
    array_agg(c.webhook_event_id::text order by c.verified_at asc, c.webhook_event_id asc) as webhook_event_ids,
    array_agg(c.verified_amount::text order by c.verified_at asc, c.webhook_event_id asc) as webhook_amounts,
    array_agg(c.verified_currency order by c.verified_at asc, c.webhook_event_id asc) as currencies,
    array_agg(coalesce(c.provider_payment_id, '') order by c.verified_at asc, c.webhook_event_id asc) as provider_payment_ids
  from tmp_historical_capture_candidates c
  group by c.payment_id, c.store_id, c.payment_status, c.expected_provider_payment_id, c.existing_verified_amount
  having count(distinct (c.verified_amount, c.verified_currency, coalesce(c.provider_payment_id, ''))) > 1
     or (
       c.existing_verified_amount is not null
       and bool_or(c.verified_amount <> c.existing_verified_amount)
     )
     or (
       c.expected_provider_payment_id is not null
       and bool_or(c.provider_payment_id is distinct from c.expected_provider_payment_id)
     );

  -- Backfill ONLY payments with zero conflict, bound provider_payment_id, and NULL existing verified_captured_amount
  with unambiguous as (
    select
      c.payment_id,
      min(c.verified_amount) as captured_amount,
      min(c.verified_at) as verified_at
    from tmp_historical_capture_candidates c
    where c.existing_verified_amount is null
      and not exists (
        select 1
        from tmp_historical_capture_conflicts cf
        where cf.payment_id = c.payment_id
      )
    group by c.payment_id
    having bool_and(c.provider_payment_id is not null)
  )
  update public.payments p
  set
    verified_captured_amount = u.captured_amount,
    verified_capture_source = 'historical_webhook',
    verified_captured_at = u.verified_at
  from unambiguous u
  where p.id = u.payment_id
    and p.verified_captured_amount is null;

  select count(*)::bigint
  into v_total_conflict_groups
  from tmp_historical_capture_conflicts;

  if v_total_conflict_groups > 0 then
    raise warning '[MIGRATION_0016_CAPTURE_CONFLICT_SUMMARY] %',
      jsonb_build_object('totalGroups', v_total_conflict_groups)::text;

    for rec in
      select
        payment_id,
        store_id,
        payment_status,
        existing_verified_amount,
        webhook_event_ids,
        webhook_amounts,
        currencies,
        provider_payment_ids
      from tmp_historical_capture_conflicts
      order by payment_id asc
    loop
      v_idx := v_idx + 1;
      v_total_items := coalesce(array_length(rec.webhook_event_ids, 1), 0);
      v_total_chunks := greatest(1, ((v_total_items + v_chunk_size - 1) / v_chunk_size)::bigint);

      for v_chunk in 1..v_total_chunks loop
        v_start_pos := ((v_chunk - 1) * v_chunk_size) + 1;
        v_end_pos := least(v_total_items, v_chunk * v_chunk_size);
        v_slice_ids := rec.webhook_event_ids[v_start_pos:v_end_pos];
        v_slice_amounts := rec.webhook_amounts[v_start_pos:v_end_pos];
        v_slice_currencies := rec.currencies[v_start_pos:v_end_pos];
        v_slice_provider_ids := rec.provider_payment_ids[v_start_pos:v_end_pos];

        raise warning '[MIGRATION_0016_CAPTURE_CONFLICT_ITEM] %',
          jsonb_build_object(
            'idx', v_idx,
            'totalGroups', v_total_conflict_groups,
            'paymentId', rec.payment_id,
            'storeId', rec.store_id,
            'paymentStatus', rec.payment_status,
            'existingVerifiedAmount', case when rec.existing_verified_amount is null then null else rec.existing_verified_amount::text end,
            'chunk', v_chunk,
            'totalChunks', v_total_chunks,
            'webhookEventIds', to_jsonb(coalesce(v_slice_ids, array[]::text[])),
            'webhookAmounts', to_jsonb(coalesce(v_slice_amounts, array[]::text[])),
            'currencies', to_jsonb(coalesce(v_slice_currencies, array[]::text[])),
            'providerPaymentIds', to_jsonb(coalesce(v_slice_provider_ids, array[]::text[]))
          )::text;
      end loop;

      v_emitted_groups := v_emitted_groups + 1;
    end loop;

    if v_emitted_groups <> v_total_conflict_groups then
      raise exception
        'Migration 0016 historical capture conflict emission mismatch: emitted % of % groups.',
        v_emitted_groups,
        v_total_conflict_groups
        using errcode = 'P0001';
    end if;

    raise warning '[MIGRATION_0016_CAPTURE_CONFLICT_END] %',
      jsonb_build_object(
        'emittedGroups', v_emitted_groups,
        'totalGroups', v_total_conflict_groups,
        'status', 'REPORT_COMPLETE'
      )::text;
  end if;
end
$$;

-- ============================================================================
-- 5. Post-backfill verification before tightening constraints and indexes
-- ============================================================================

do $$
declare
  v_missing_provider_count bigint;
  v_invalid_refund_key_count bigint;
begin
  select count(*)::bigint
  into v_missing_provider_count
  from public.refunds
  where nullif(btrim(provider), '') is null;

  if v_missing_provider_count > 0 then
    raise exception
      'Migration 0016 post-backfill verification failed: % refund row(s) missing provider.',
      v_missing_provider_count
      using errcode = '23502';
  end if;

  select count(*)::bigint
  into v_invalid_refund_key_count
  from public.refunds
  where idempotency_key is null
    and not (status = 'pending' and provider_attempt_state = 'legacy_pending_unverified');

  if v_invalid_refund_key_count > 0 then
    raise exception
      'Migration 0016 post-backfill verification failed: % refund row(s) violate idempotency key invariant.',
      v_invalid_refund_key_count
      using errcode = '23514';
  end if;
end
$$;

-- ============================================================================
-- 6. Foreign keys, nullable order_id support, CHECK constraints, and indexes
-- ============================================================================

alter table public.checkout_sessions
  add constraint checkout_sessions_saved_user_address_id_fkey
    foreign key (saved_user_address_id) references public.user_addresses (id) on delete set null;

create index checkout_sessions_saved_user_address_id_idx
  on public.checkout_sessions (saved_user_address_id);

alter table public.payments
  alter column order_id drop not null,
  add constraint payments_checkout_session_id_fkey
    foreign key (checkout_session_id) references public.checkout_sessions (id) on delete restrict,
  add constraint payments_order_or_checkout_session_check
    check (order_id is not null or checkout_session_id is not null),
  add constraint payments_verified_captured_amount_positive_check
    check (verified_captured_amount is null or verified_captured_amount > 0);

create index payments_checkout_session_id_idx
  on public.payments (checkout_session_id);

alter table public.refunds
  alter column order_id drop not null,
  alter column provider set not null,
  add constraint refunds_checkout_session_id_fkey
    foreign key (checkout_session_id) references public.checkout_sessions (id) on delete restrict,
  add constraint refunds_order_or_checkout_session_check
    check (order_id is not null or checkout_session_id is not null),
  add constraint refunds_idempotency_key_required_check
    check (
      idempotency_key is not null
      or (status = 'pending' and provider_attempt_state = 'legacy_pending_unverified')
    );

create index refunds_checkout_session_id_idx
  on public.refunds (checkout_session_id);

create unique index refunds_idempotency_key_uidx
  on public.refunds (idempotency_key)
  where idempotency_key is not null;

create unique index refunds_provider_refund_uidx
  on public.refunds (provider, provider_refund_id)
  where provider_refund_id is not null;

create unique index refunds_pending_order_uidx
  on public.refunds (order_id)
  where status = 'pending' and order_id is not null;

create unique index refunds_pending_payment_uidx
  on public.refunds (payment_id)
  where status = 'pending';

create unique index refunds_pending_checkout_session_uidx
  on public.refunds (checkout_session_id)
  where status = 'pending' and checkout_session_id is not null;

alter table public.outbox_events
  add constraint outbox_events_claim_version_nonneg_check
    check (claim_version >= 0);

create unique index outbox_events_active_payment_initiate_uidx
  on public.outbox_events (aggregate_id)
  where aggregate_type = 'payment'
    and event_type = 'payment.initiate'
    and processed_at is null
    and dead_lettered_at is null;

create index outbox_events_claimable_idx
  on public.outbox_events (next_attempt_at, created_at)
  where processed_at is null and dead_lettered_at is null;

create index outbox_events_dead_lettered_idx
  on public.outbox_events (dead_lettered_at)
  where dead_lettered_at is not null and processed_at is null;

alter table public.webhook_events
  add constraint webhook_events_verification_consistency_check
    check (
      (signature_verified = false and verified_at is null and verification_method is null)
      or (
        signature_verified = true
        and verified_at is not null
        and verification_method is not null
        and raw_body_sha256 is not null
      )
    ),
  add constraint webhook_events_verified_amount_positive_check
    check (verified_amount is null or verified_amount > 0),
  add constraint webhook_events_verified_currency_check
    check (verified_currency is null or verified_currency ~ '^[A-Z]{3}$');

create index webhook_events_verified_payment_idx
  on public.webhook_events (provider, provider_payment_id)
  where signature_verified = true and provider_payment_id is not null;

-- Verify final replacement index state on public.refunds inside transaction before commit
do $$
declare
  v_legacy_exists boolean;
  v_pending_idx_count integer;
begin
  select exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and tablename = 'refunds'
      and indexname = 'refunds_active_order_uidx'
  )
  into v_legacy_exists;

  if v_legacy_exists then
    raise exception 'Migration 0016 verification failed: legacy index refunds_active_order_uidx still exists.'
      using errcode = 'P0001';
  end if;

  select count(*)
  into v_pending_idx_count
  from pg_indexes
  where schemaname = 'public'
    and tablename = 'refunds'
    and indexname in (
      'refunds_pending_order_uidx',
      'refunds_pending_payment_uidx',
      'refunds_pending_checkout_session_uidx',
      'refunds_idempotency_key_uidx',
      'refunds_provider_refund_uidx'
    );

  if v_pending_idx_count <> 5 then
    raise exception 'Migration 0016 verification failed: expected 5 replacement/unique refund indexes, found %.',
      v_pending_idx_count
      using errcode = 'P0001';
  end if;
end
$$;

-- ============================================================================
-- 7. Update payment and refund SELECT RLS policies for checkout-session linkage
--    (Preserves migration 0015 client write lockdown and least-privilege grants)
-- ============================================================================

drop policy if exists payments_select on public.payments;
create policy payments_select on public.payments
  for select to authenticated
  using (
    (
      order_id is not null
      and exists (
        select 1 from public.orders o
        where o.id = payments.order_id
          and o.store_id = payments.store_id
          and (
            o.user_id = (select auth.uid())
            or (o.customer_id is not null and (select private.is_store_customer(o.customer_id)))
            or (select private.is_store_member(o.store_id))
          )
      )
    )
    or (
      checkout_session_id is not null
      and exists (
        select 1 from public.checkout_sessions cs
        where cs.id = payments.checkout_session_id
          and cs.store_id = payments.store_id
          and (
            cs.user_id = (select auth.uid())
            or (cs.customer_id is not null and (select private.is_store_customer(cs.customer_id)))
            or (select private.is_store_member(cs.store_id))
          )
      )
    )
    or (select private.is_platform_admin())
  );

drop policy if exists refunds_select on public.refunds;
create policy refunds_select on public.refunds
  for select to authenticated
  using (
    (
      order_id is not null
      and exists (
        select 1 from public.orders o
        where o.id = refunds.order_id
          and o.store_id = refunds.store_id
          and (
            o.user_id = (select auth.uid())
            or (o.customer_id is not null and (select private.is_store_customer(o.customer_id)))
            or (select private.is_store_member(o.store_id))
          )
      )
    )
    or (
      checkout_session_id is not null
      and exists (
        select 1 from public.checkout_sessions cs
        where cs.id = refunds.checkout_session_id
          and cs.store_id = refunds.store_id
          and (
            cs.user_id = (select auth.uid())
            or (cs.customer_id is not null and (select private.is_store_customer(cs.customer_id)))
            or (select private.is_store_member(cs.store_id))
          )
      )
    )
    or (select private.is_platform_admin())
  );

commit;
