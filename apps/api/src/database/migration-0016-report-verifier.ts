export const MIGRATION_0016_CONFLICT_SUMMARY_TAG = '[MIGRATION_0016_CAPTURE_CONFLICT_SUMMARY]';
export const MIGRATION_0016_CONFLICT_ITEM_TAG = '[MIGRATION_0016_CAPTURE_CONFLICT_ITEM]';
export const MIGRATION_0016_CONFLICT_END_TAG = '[MIGRATION_0016_CAPTURE_CONFLICT_END]';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Migration0016ConflictGroup {
  readonly idx: number;
  readonly paymentId: string;
  readonly storeId: string;
  readonly paymentStatus: string;
  readonly existingVerifiedAmount: string | null;
  readonly webhookEventIds: string[];
  readonly webhookAmounts: string[];
  readonly currencies: string[];
  readonly providerPaymentIds: string[];
}

export type Migration0016ReportVerificationResult =
  | {
      readonly reportStatus: 'NONE';
      readonly totalGroups: 0;
      readonly groups: readonly Migration0016ConflictGroup[];
      readonly errors: readonly string[];
    }
  | {
      readonly reportStatus: 'COMPLETE';
      readonly totalGroups: number;
      readonly groups: readonly Migration0016ConflictGroup[];
      readonly errors: readonly string[];
    }
  | {
      readonly reportStatus: 'INCOMPLETE_OR_TRUNCATED';
      readonly totalGroups: number | null;
      readonly groups: readonly Migration0016ConflictGroup[];
      readonly errors: readonly string[];
    };

export type Migration0016ExecutionOutcome =
  | 'CLEAN_MIGRATION_COMMITTED'
  | 'CONFLICT_REPORT_COMPLETE_MIGRATION_COMMITTED'
  | 'CONFLICT_REPORT_COMPLETE_MIGRATION_ROLLED_BACK'
  | 'MIGRATION_FAILED_ROLLED_BACK'
  | 'CONFLICT_REPORT_INCOMPLETE_OR_TRUNCATED';

export interface Migration0016RunnerResult {
  readonly outcome: Migration0016ExecutionOutcome;
  readonly psqlExitCode: number;
  readonly runnerExitCode: number;
  readonly MIGRATION_RUNNER_COMMITTED: boolean;
  readonly report: Migration0016ReportVerificationResult;
}

interface ParsedSummaryPayload {
  totalGroups: number;
}

interface ParsedItemPayload {
  idx: number;
  totalGroups: number;
  paymentId: string;
  storeId: string;
  paymentStatus: string;
  existingVerifiedAmount: string | null;
  chunk: number;
  totalChunks: number;
  webhookEventIds: string[];
  webhookAmounts: string[];
  currencies: string[];
  providerPaymentIds: string[];
}

interface ParsedEndPayload {
  emittedGroups: number;
  totalGroups: number;
  status: string;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function extractTaggedJson(line: string, tag: string): unknown {
  const index = line.indexOf(tag);
  if (index === -1) {
    return null;
  }
  const rawJson = line.slice(index + tag.length).trim();
  return JSON.parse(rawJson) as unknown;
}

function validateSummaryPayload(raw: unknown): ParsedSummaryPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  if (
    typeof record.totalGroups !== 'number' ||
    !Number.isInteger(record.totalGroups) ||
    record.totalGroups <= 0
  ) {
    return null;
  }
  return { totalGroups: record.totalGroups };
}

function validateItemPayload(raw: unknown): ParsedItemPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const r = raw as Record<string, unknown>;
  if (
    typeof r.idx !== 'number' ||
    !Number.isInteger(r.idx) ||
    r.idx <= 0 ||
    typeof r.totalGroups !== 'number' ||
    !Number.isInteger(r.totalGroups) ||
    r.totalGroups <= 0 ||
    typeof r.paymentId !== 'string' ||
    !UUID_REGEX.test(r.paymentId) ||
    typeof r.storeId !== 'string' ||
    !UUID_REGEX.test(r.storeId) ||
    typeof r.paymentStatus !== 'string' ||
    r.paymentStatus.trim().length === 0 ||
    (r.existingVerifiedAmount !== null && typeof r.existingVerifiedAmount !== 'string') ||
    typeof r.chunk !== 'number' ||
    !Number.isInteger(r.chunk) ||
    r.chunk <= 0 ||
    typeof r.totalChunks !== 'number' ||
    !Number.isInteger(r.totalChunks) ||
    r.totalChunks <= 0 ||
    r.chunk > r.totalChunks ||
    !isStringArray(r.webhookEventIds) ||
    !isStringArray(r.webhookAmounts) ||
    !isStringArray(r.currencies) ||
    !isStringArray(r.providerPaymentIds) ||
    r.webhookEventIds.length === 0 ||
    r.webhookAmounts.length !== r.webhookEventIds.length ||
    r.currencies.length !== r.webhookEventIds.length ||
    r.providerPaymentIds.length !== r.webhookEventIds.length
  ) {
    return null;
  }

  return {
    idx: r.idx,
    totalGroups: r.totalGroups,
    paymentId: r.paymentId,
    storeId: r.storeId,
    paymentStatus: r.paymentStatus,
    existingVerifiedAmount: r.existingVerifiedAmount as string | null,
    chunk: r.chunk,
    totalChunks: r.totalChunks,
    webhookEventIds: r.webhookEventIds,
    webhookAmounts: r.webhookAmounts,
    currencies: r.currencies,
    providerPaymentIds: r.providerPaymentIds,
  };
}

function validateEndPayload(raw: unknown): ParsedEndPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const r = raw as Record<string, unknown>;
  if (
    typeof r.emittedGroups !== 'number' ||
    !Number.isInteger(r.emittedGroups) ||
    r.emittedGroups < 0 ||
    typeof r.totalGroups !== 'number' ||
    !Number.isInteger(r.totalGroups) ||
    r.totalGroups <= 0 ||
    r.status !== 'REPORT_COMPLETE'
  ) {
    return null;
  }
  return {
    emittedGroups: r.emittedGroups,
    totalGroups: r.totalGroups,
    status: r.status,
  };
}

/**
 * Strictly reconstructs and verifies every `[MIGRATION_0016_CAPTURE_CONFLICT_*]` record
 * from PostgreSQL stdout/stderr logs. Rejects missing, duplicated, malformed, or out-of-order
 * groups and continuation chunks even if SUMMARY and END counts nominally match.
 */
export function verifyMigration0016ConflictLog(
  logContent: string,
): Migration0016ReportVerificationResult {
  const lines = logContent.split(/\r?\n/);
  const taggedLines = lines.filter((line) => line.includes('[MIGRATION_0016_CAPTURE_CONFLICT'));

  if (taggedLines.length === 0) {
    return {
      reportStatus: 'NONE',
      totalGroups: 0,
      groups: [],
      errors: [],
    };
  }

  const errors: string[] = [];
  let summary: ParsedSummaryPayload | null = null;
  let end: ParsedEndPayload | null = null;

  interface MutableGroupAccumulator {
    idx: number;
    paymentId: string;
    storeId: string;
    paymentStatus: string;
    existingVerifiedAmount: string | null;
    totalChunks: number;
    seenChunks: Set<number>;
    nextExpectedChunk: number;
    webhookEventIds: string[];
    webhookAmounts: string[];
    currencies: string[];
    providerPaymentIds: string[];
  }

  const groupsByIdx = new Map<number, MutableGroupAccumulator>();
  const idxByPaymentId = new Map<string, number>();
  let lastIdx = 0;

  for (let lineIdx = 0; lineIdx < taggedLines.length; lineIdx += 1) {
    const line = taggedLines[lineIdx]!;

    if (line.includes(MIGRATION_0016_CONFLICT_SUMMARY_TAG)) {
      if (summary !== null) {
        errors.push('Duplicate MIGRATION_0016_CAPTURE_CONFLICT_SUMMARY record.');
        continue;
      }
      if (groupsByIdx.size > 0 || end !== null) {
        errors.push('MIGRATION_0016_CAPTURE_CONFLICT_SUMMARY appeared out of order.');
        continue;
      }
      try {
        const parsed = validateSummaryPayload(
          extractTaggedJson(line, MIGRATION_0016_CONFLICT_SUMMARY_TAG),
        );
        if (!parsed) {
          errors.push('Malformed MIGRATION_0016_CAPTURE_CONFLICT_SUMMARY payload.');
        } else {
          summary = parsed;
        }
      } catch {
        errors.push('Invalid JSON in MIGRATION_0016_CAPTURE_CONFLICT_SUMMARY line.');
      }
      continue;
    }

    if (line.includes(MIGRATION_0016_CONFLICT_ITEM_TAG)) {
      if (summary === null) {
        errors.push('MIGRATION_0016_CAPTURE_CONFLICT_ITEM appeared before SUMMARY.');
        continue;
      }
      if (end !== null) {
        errors.push('MIGRATION_0016_CAPTURE_CONFLICT_ITEM appeared after END.');
        continue;
      }

      let item: ParsedItemPayload | null = null;
      try {
        item = validateItemPayload(extractTaggedJson(line, MIGRATION_0016_CONFLICT_ITEM_TAG));
      } catch {
        errors.push('Invalid JSON in MIGRATION_0016_CAPTURE_CONFLICT_ITEM line.');
        continue;
      }

      if (!item) {
        errors.push('Malformed MIGRATION_0016_CAPTURE_CONFLICT_ITEM payload.');
        continue;
      }

      if (item.totalGroups !== summary.totalGroups) {
        errors.push(
          `Item idx=${item.idx} totalGroups=${item.totalGroups} does not match summary totalGroups=${summary.totalGroups}.`,
        );
      }
      if (item.idx > summary.totalGroups) {
        errors.push(`Item idx=${item.idx} exceeds summary totalGroups=${summary.totalGroups}.`);
      }

      if (item.idx < lastIdx) {
        errors.push(`Out-of-order group idx=${item.idx} after idx=${lastIdx}.`);
        continue;
      }
      if (item.idx > lastIdx) {
        if (item.idx !== lastIdx + 1) {
          errors.push(`Missing conflict group(s) between idx=${lastIdx} and idx=${item.idx}.`);
        }
        const prevGroup = lastIdx > 0 ? groupsByIdx.get(lastIdx) : undefined;
        if (prevGroup && prevGroup.seenChunks.size !== prevGroup.totalChunks) {
          errors.push(
            `Incomplete chunk sequence for group idx=${lastIdx}: expected ${prevGroup.totalChunks}, got ${prevGroup.seenChunks.size}.`,
          );
        }
        lastIdx = item.idx;
      }

      const existingOwnerIdx = idxByPaymentId.get(item.paymentId);
      if (existingOwnerIdx !== undefined && existingOwnerIdx !== item.idx) {
        errors.push(
          `Duplicate paymentId=${item.paymentId} appeared under idx=${item.idx} (already seen under idx=${existingOwnerIdx}).`,
        );
        continue;
      }
      idxByPaymentId.set(item.paymentId, item.idx);

      let acc = groupsByIdx.get(item.idx);
      if (!acc) {
        acc = {
          idx: item.idx,
          paymentId: item.paymentId,
          storeId: item.storeId,
          paymentStatus: item.paymentStatus,
          existingVerifiedAmount: item.existingVerifiedAmount,
          totalChunks: item.totalChunks,
          seenChunks: new Set<number>(),
          nextExpectedChunk: 1,
          webhookEventIds: [],
          webhookAmounts: [],
          currencies: [],
          providerPaymentIds: [],
        };
        groupsByIdx.set(item.idx, acc);
      } else {
        if (
          acc.paymentId !== item.paymentId ||
          acc.storeId !== item.storeId ||
          acc.paymentStatus !== item.paymentStatus ||
          acc.totalChunks !== item.totalChunks ||
          acc.existingVerifiedAmount !== item.existingVerifiedAmount
        ) {
          errors.push(`Inconsistent metadata across chunks for idx=${item.idx}.`);
          continue;
        }
      }

      if (acc.seenChunks.has(item.chunk)) {
        errors.push(
          `Duplicate chunk=${item.chunk} for idx=${item.idx} (paymentId=${item.paymentId}).`,
        );
        continue;
      }
      if (item.chunk !== acc.nextExpectedChunk) {
        errors.push(
          `Out-of-order or missing chunk for idx=${item.idx}: expected chunk=${acc.nextExpectedChunk}, got chunk=${item.chunk}.`,
        );
        continue;
      }

      acc.seenChunks.add(item.chunk);
      acc.nextExpectedChunk += 1;
      acc.webhookEventIds.push(...item.webhookEventIds);
      acc.webhookAmounts.push(...item.webhookAmounts);
      acc.currencies.push(...item.currencies);
      acc.providerPaymentIds.push(...item.providerPaymentIds);
      continue;
    }

    if (line.includes(MIGRATION_0016_CONFLICT_END_TAG)) {
      if (summary === null) {
        errors.push('MIGRATION_0016_CAPTURE_CONFLICT_END appeared without SUMMARY.');
        continue;
      }
      if (end !== null) {
        errors.push('Duplicate MIGRATION_0016_CAPTURE_CONFLICT_END record.');
        continue;
      }
      try {
        const parsed = validateEndPayload(extractTaggedJson(line, MIGRATION_0016_CONFLICT_END_TAG));
        if (!parsed) {
          errors.push('Malformed MIGRATION_0016_CAPTURE_CONFLICT_END payload.');
        } else {
          end = parsed;
        }
      } catch {
        errors.push('Invalid JSON in MIGRATION_0016_CAPTURE_CONFLICT_END line.');
      }
      continue;
    }

    errors.push(`Unrecognized or truncated conflict report marker line: ${line.slice(0, 120)}`);
  }

  if (summary === null) {
    errors.push('Missing MIGRATION_0016_CAPTURE_CONFLICT_SUMMARY header.');
  }
  if (end === null) {
    errors.push(
      'Missing MIGRATION_0016_CAPTURE_CONFLICT_END footer (log truncated or aborted before end).',
    );
  }

  const reconstructedGroups: Migration0016ConflictGroup[] = [];
  if (summary !== null) {
    for (let idx = 1; idx <= summary.totalGroups; idx += 1) {
      const group = groupsByIdx.get(idx);
      if (!group) {
        errors.push(`Missing conflict group record idx=${idx} of ${summary.totalGroups}.`);
        continue;
      }
      if (group.seenChunks.size !== group.totalChunks) {
        errors.push(
          `Incomplete conflict group idx=${idx}: received ${group.seenChunks.size} of ${group.totalChunks} chunks.`,
        );
        continue;
      }
      reconstructedGroups.push({
        idx: group.idx,
        paymentId: group.paymentId,
        storeId: group.storeId,
        paymentStatus: group.paymentStatus,
        existingVerifiedAmount: group.existingVerifiedAmount,
        webhookEventIds: group.webhookEventIds,
        webhookAmounts: group.webhookAmounts,
        currencies: group.currencies,
        providerPaymentIds: group.providerPaymentIds,
      });
    }

    if (reconstructedGroups.length !== summary.totalGroups) {
      errors.push(
        `Reconstructed ${reconstructedGroups.length} conflict group(s), expected ${summary.totalGroups}.`,
      );
    }
    if (
      end !== null &&
      (end.totalGroups !== summary.totalGroups || end.emittedGroups !== reconstructedGroups.length)
    ) {
      errors.push(
        `END footer mismatch: summary=${summary.totalGroups}, end.totalGroups=${end.totalGroups}, end.emittedGroups=${end.emittedGroups}, reconstructed=${reconstructedGroups.length}.`,
      );
    }
  }

  if (errors.length > 0 || summary === null || end === null) {
    return {
      reportStatus: 'INCOMPLETE_OR_TRUNCATED',
      totalGroups: summary?.totalGroups ?? null,
      groups: reconstructedGroups,
      errors,
    };
  }

  return {
    reportStatus: 'COMPLETE',
    totalGroups: summary.totalGroups,
    groups: reconstructedGroups,
    errors: [],
  };
}

/**
 * Combines PostgreSQL migration process exit status with strict warning report verification.
 * `MIGRATION_RUNNER_COMMITTED` is `true` ONLY when `psql` exited `0` AND the conflict report
 * is either absent (`NONE`) or strictly `COMPLETE`.
 */
export function evaluateMigration0016Outcome(params: {
  psqlExitCode: number;
  logContent: string;
}): Migration0016RunnerResult {
  const report = verifyMigration0016ConflictLog(params.logContent);

  if (report.reportStatus === 'INCOMPLETE_OR_TRUNCATED') {
    return {
      outcome: 'CONFLICT_REPORT_INCOMPLETE_OR_TRUNCATED',
      psqlExitCode: params.psqlExitCode,
      runnerExitCode: params.psqlExitCode !== 0 ? params.psqlExitCode : 1,
      MIGRATION_RUNNER_COMMITTED: false,
      report,
    };
  }

  if (params.psqlExitCode !== 0) {
    return {
      outcome:
        report.reportStatus === 'COMPLETE'
          ? 'CONFLICT_REPORT_COMPLETE_MIGRATION_ROLLED_BACK'
          : 'MIGRATION_FAILED_ROLLED_BACK',
      psqlExitCode: params.psqlExitCode,
      runnerExitCode: params.psqlExitCode,
      MIGRATION_RUNNER_COMMITTED: false,
      report,
    };
  }

  return {
    outcome:
      report.reportStatus === 'COMPLETE'
        ? 'CONFLICT_REPORT_COMPLETE_MIGRATION_COMMITTED'
        : 'CLEAN_MIGRATION_COMMITTED',
    psqlExitCode: 0,
    runnerExitCode: 0,
    MIGRATION_RUNNER_COMMITTED: true,
    report,
  };
}
