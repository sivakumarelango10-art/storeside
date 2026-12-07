import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  evaluateMigration0016Outcome,
  MIGRATION_0016_CONFLICT_END_TAG,
  MIGRATION_0016_CONFLICT_ITEM_TAG,
  MIGRATION_0016_CONFLICT_SUMMARY_TAG,
  verifyMigration0016ConflictLog,
} from '../src/database/migration-0016-report-verifier';
import { assertLocalOrCiPostgresUrl } from '../src/scripts/apply-migrations-with-verification';

const STORE_ID = '11111111-1111-4111-8111-111111111111';
const PAY_1 = '22222222-2222-4222-8222-222222222201';
const PAY_2 = '22222222-2222-4222-8222-222222222202';
const PAY_3 = '22222222-2222-4222-8222-222222222203';

function summaryLine(totalGroups: number): string {
  return `psql:202612060016.sql:350: WARNING:  ${MIGRATION_0016_CONFLICT_SUMMARY_TAG} ${JSON.stringify({ totalGroups })}`;
}

function itemLine(params: {
  idx: number;
  totalGroups: number;
  paymentId: string;
  chunk?: number;
  totalChunks?: number;
  webhookEventIds?: string[];
  webhookAmounts?: string[];
  currencies?: string[];
  providerPaymentIds?: string[];
}): string {
  const ids = params.webhookEventIds ?? [`wh_${params.idx}_a`, `wh_${params.idx}_b`];
  const amounts = params.webhookAmounts ?? ['100.00', '95.00'];
  const currencies = params.currencies ?? ['INR', 'INR'];
  const providerIds = params.providerPaymentIds ?? ['pay_ext_1', 'pay_ext_2'];
  return `psql:202612060016.sql:390: WARNING:  ${MIGRATION_0016_CONFLICT_ITEM_TAG} ${JSON.stringify(
    {
      idx: params.idx,
      totalGroups: params.totalGroups,
      paymentId: params.paymentId,
      storeId: STORE_ID,
      paymentStatus: 'paid',
      existingVerifiedAmount: null,
      chunk: params.chunk ?? 1,
      totalChunks: params.totalChunks ?? 1,
      webhookEventIds: ids,
      webhookAmounts: amounts,
      currencies,
      providerPaymentIds: providerIds,
    },
  )}`;
}

function endLine(emittedGroups: number, totalGroups: number): string {
  return `psql:202612060016.sql:405: WARNING:  ${MIGRATION_0016_CONFLICT_END_TAG} ${JSON.stringify({
    emittedGroups,
    totalGroups,
    status: 'REPORT_COMPLETE',
  })}`;
}

describe('Migration 0016 Conflict Report Verifier & Runner', () => {
  it('reconstructs multi-group, multi-chunk conflict reports accurately and commits when psql exits 0', () => {
    const log = [
      'BEGIN',
      summaryLine(2),
      itemLine({
        idx: 1,
        totalGroups: 2,
        paymentId: PAY_1,
        chunk: 1,
        totalChunks: 2,
        webhookEventIds: ['wh_1_a'],
        webhookAmounts: ['100.00'],
        currencies: ['INR'],
        providerPaymentIds: ['pp_1a'],
      }),
      itemLine({
        idx: 1,
        totalGroups: 2,
        paymentId: PAY_1,
        chunk: 2,
        totalChunks: 2,
        webhookEventIds: ['wh_1_b'],
        webhookAmounts: ['90.00'],
        currencies: ['INR'],
        providerPaymentIds: ['pp_1b'],
      }),
      itemLine({ idx: 2, totalGroups: 2, paymentId: PAY_2 }),
      endLine(2, 2),
      'COMMIT',
    ].join('\n');

    const result = evaluateMigration0016Outcome({ psqlExitCode: 0, logContent: log });

    expect(result.outcome).toBe('CONFLICT_REPORT_COMPLETE_MIGRATION_COMMITTED');
    expect(result.MIGRATION_RUNNER_COMMITTED).toBe(true);
    expect(result.runnerExitCode).toBe(0);
    expect(result.report.reportStatus).toBe('COMPLETE');
    expect(result.report.groups).toHaveLength(2);
    expect(result.report.groups[0]?.webhookEventIds).toEqual(['wh_1_a', 'wh_1_b']);
    expect(result.report.groups[1]?.paymentId).toBe(PAY_2);
  });

  it('rejects missing conflict records even when SUMMARY and END counts match', () => {
    const log = [
      summaryLine(3),
      itemLine({ idx: 1, totalGroups: 3, paymentId: PAY_1 }),
      // idx: 2 is missing (dropped/truncated in middle)
      itemLine({ idx: 3, totalGroups: 3, paymentId: PAY_3 }),
      endLine(3, 3),
    ].join('\n');

    const result = evaluateMigration0016Outcome({ psqlExitCode: 0, logContent: log });

    expect(result.outcome).toBe('CONFLICT_REPORT_INCOMPLETE_OR_TRUNCATED');
    expect(result.MIGRATION_RUNNER_COMMITTED).toBe(false);
    expect(result.runnerExitCode).toBe(1);
    expect(result.report.reportStatus).toBe('INCOMPLETE_OR_TRUNCATED');
    expect(result.report.errors.some((e) => e.includes('idx=2'))).toBe(true);
  });

  it('rejects missing continuation chunks within a single conflict group', () => {
    const log = [
      summaryLine(1),
      itemLine({
        idx: 1,
        totalGroups: 1,
        paymentId: PAY_1,
        chunk: 1,
        totalChunks: 2,
        webhookEventIds: ['wh_1'],
        webhookAmounts: ['10.00'],
        currencies: ['INR'],
        providerPaymentIds: ['pp_1'],
      }),
      endLine(1, 1),
    ].join('\n');

    const verified = verifyMigration0016ConflictLog(log);
    expect(verified.reportStatus).toBe('INCOMPLETE_OR_TRUNCATED');
    expect(verified.errors.some((e) => e.includes('chunk'))).toBe(true);
  });

  it('rejects duplicated conflict records and duplicate paymentIds across indices', () => {
    const dupChunkLog = [
      summaryLine(2),
      itemLine({ idx: 1, totalGroups: 2, paymentId: PAY_1 }),
      itemLine({ idx: 1, totalGroups: 2, paymentId: PAY_1 }),
      itemLine({ idx: 2, totalGroups: 2, paymentId: PAY_2 }),
      endLine(2, 2),
    ].join('\n');

    const dupChunkOutcome = evaluateMigration0016Outcome({
      psqlExitCode: 0,
      logContent: dupChunkLog,
    });
    expect(dupChunkOutcome.outcome).toBe('CONFLICT_REPORT_INCOMPLETE_OR_TRUNCATED');
    expect(dupChunkOutcome.MIGRATION_RUNNER_COMMITTED).toBe(false);
    expect(dupChunkOutcome.runnerExitCode).toBe(1);

    const dupPaymentIdLog = [
      summaryLine(2),
      itemLine({ idx: 1, totalGroups: 2, paymentId: PAY_1 }),
      itemLine({ idx: 2, totalGroups: 2, paymentId: PAY_1 }),
      endLine(2, 2),
    ].join('\n');

    const dupPaymentOutcome = verifyMigration0016ConflictLog(dupPaymentIdLog);
    expect(dupPaymentOutcome.reportStatus).toBe('INCOMPLETE_OR_TRUNCATED');
    expect(dupPaymentOutcome.errors.some((e) => e.includes('Duplicate paymentId'))).toBe(true);
  });

  it('rejects truncated logs (missing END footer), malformed JSON, out-of-order groups, and inconsistent chunk status', () => {
    const truncated = [summaryLine(1), itemLine({ idx: 1, totalGroups: 1, paymentId: PAY_1 })].join(
      '\n',
    );
    const truncatedOutcome = evaluateMigration0016Outcome({
      psqlExitCode: 0,
      logContent: truncated,
    });
    expect(truncatedOutcome.outcome).toBe('CONFLICT_REPORT_INCOMPLETE_OR_TRUNCATED');
    expect(truncatedOutcome.MIGRATION_RUNNER_COMMITTED).toBe(false);
    expect(truncatedOutcome.runnerExitCode).toBe(1);

    const malformed = [
      summaryLine(1),
      `WARNING:  ${MIGRATION_0016_CONFLICT_ITEM_TAG} {not-valid-json`,
      endLine(1, 1),
    ].join('\n');
    const malformedOutcome = verifyMigration0016ConflictLog(malformed);
    expect(malformedOutcome.reportStatus).toBe('INCOMPLETE_OR_TRUNCATED');

    const outOfOrder = [
      summaryLine(2),
      itemLine({ idx: 2, totalGroups: 2, paymentId: PAY_2 }),
      itemLine({ idx: 1, totalGroups: 2, paymentId: PAY_1 }),
      endLine(2, 2),
    ].join('\n');
    expect(verifyMigration0016ConflictLog(outOfOrder).reportStatus).toBe('INCOMPLETE_OR_TRUNCATED');

    const statusMismatchChunkLog = [
      summaryLine(1),
      itemLine({ idx: 1, totalGroups: 1, paymentId: PAY_1, chunk: 1, totalChunks: 2 }),
      itemLine({ idx: 1, totalGroups: 1, paymentId: PAY_1, chunk: 2, totalChunks: 2 }).replace(
        '"paymentStatus":"paid"',
        '"paymentStatus":"pending"',
      ),
      endLine(1, 1),
    ].join('\n');
    expect(verifyMigration0016ConflictLog(statusMismatchChunkLog).reportStatus).toBe(
      'INCOMPLETE_OR_TRUNCATED',
    );
  });

  it('distinguishes complete conflict report followed by rolled-back transaction (never marks committed)', () => {
    const log = [
      'BEGIN',
      summaryLine(1),
      itemLine({ idx: 1, totalGroups: 1, paymentId: PAY_1 }),
      endLine(1, 1),
      'psql:202612060016.sql:460: ERROR:  new row violates check constraint',
    ].join('\n');

    const result = evaluateMigration0016Outcome({ psqlExitCode: 3, logContent: log });

    expect(result.report.reportStatus).toBe('COMPLETE');
    expect(result.outcome).toBe('CONFLICT_REPORT_COMPLETE_MIGRATION_ROLLED_BACK');
    expect(result.MIGRATION_RUNNER_COMMITTED).toBe(false);
    expect(result.runnerExitCode).toBe(3);
  });

  it('executes runner CLI verification mode end-to-end and archives logs + manifest JSON', () => {
    const workDir = mkdtempSync(join(tmpdir(), 'storeside-mig16-'));
    try {
      const apiDir = resolve(__dirname, '..');
      const runnerScript = join(apiDir, 'src', 'scripts', 'apply-migrations-with-verification.ts');
      const tsxCli = join(apiDir, 'node_modules', 'tsx', 'dist', 'cli.mjs');

      const logPath = join(workDir, 'captured.log');
      const truncatedLogPath = join(workDir, 'truncated.log');
      const artifactDir = join(workDir, 'artifacts');
      writeFileSync(
        logPath,
        [
          summaryLine(1),
          itemLine({ idx: 1, totalGroups: 1, paymentId: PAY_1 }),
          endLine(1, 1),
        ].join('\n'),
        'utf8',
      );
      writeFileSync(
        truncatedLogPath,
        [summaryLine(1), itemLine({ idx: 1, totalGroups: 1, paymentId: PAY_1 })].join('\n'),
        'utf8',
      );

      // Case 1: complete report + psql failed (exit 3) -> runner MUST exit non-zero & committed=false
      const failedRun = spawnSync(
        process.execPath,
        [
          tsxCli,
          runnerScript,
          '--verify-only-log',
          logPath,
          '--psql-exit-code',
          '3',
          '--artifact-dir',
          artifactDir,
        ],
        { encoding: 'utf8' },
      );
      expect(failedRun.status).toBe(3);
      expect(failedRun.stdout).toContain('MIGRATION_RUNNER_COMMITTED=false');
      const failedManifest = JSON.parse(
        readFileSync(join(artifactDir, 'migration-0016-result.json'), 'utf8'),
      ) as Record<string, unknown>;
      expect(failedManifest['outcome']).toBe('CONFLICT_REPORT_COMPLETE_MIGRATION_ROLLED_BACK');
      expect(failedManifest['MIGRATION_RUNNER_COMMITTED']).toBe(false);

      // Case 2: truncated report even with psql exit 0 -> runner exits 1 & committed=false
      const truncatedRun = spawnSync(
        process.execPath,
        [
          tsxCli,
          runnerScript,
          '--verify-only-log',
          truncatedLogPath,
          '--psql-exit-code',
          '0',
          '--artifact-dir',
          artifactDir,
        ],
        { encoding: 'utf8' },
      );
      expect(truncatedRun.status).toBe(1);
      expect(truncatedRun.stdout).toContain('MIGRATION_RUNNER_COMMITTED=false');
      const truncatedManifest = JSON.parse(
        readFileSync(join(artifactDir, 'migration-0016-result.json'), 'utf8'),
      ) as Record<string, unknown>;
      expect(truncatedManifest['outcome']).toBe('CONFLICT_REPORT_INCOMPLETE_OR_TRUNCATED');
      expect(truncatedManifest['MIGRATION_RUNNER_COMMITTED']).toBe(false);

      // Case 3: complete report + psql succeeded (exit 0) -> runner exits 0 & committed=true
      const okRun = spawnSync(
        process.execPath,
        [
          tsxCli,
          runnerScript,
          '--verify-only-log',
          logPath,
          '--psql-exit-code',
          '0',
          '--artifact-dir',
          artifactDir,
        ],
        { encoding: 'utf8' },
      );
      expect(okRun.status).toBe(0);
      expect(okRun.stdout).toContain('MIGRATION_RUNNER_COMMITTED=true');
      const okManifest = JSON.parse(
        readFileSync(join(artifactDir, 'migration-0016-result.json'), 'utf8'),
      ) as Record<string, unknown>;
      expect(okManifest['outcome']).toBe('CONFLICT_REPORT_COMPLETE_MIGRATION_COMMITTED');
      expect(okManifest['MIGRATION_RUNNER_COMMITTED']).toBe(true);
      expect(okManifest['conflictPaymentIds']).toEqual([PAY_1]);
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });

  it('refuses non-local / hosted Supabase URLs in migration verification runner', () => {
    expect(() =>
      assertLocalOrCiPostgresUrl('postgresql://db.example.supabase.co:5432/postgres'),
    ).toThrow(/Refusing to run local migration verification runner/);

    expect(() =>
      assertLocalOrCiPostgresUrl('postgresql://127.0.0.1:5432/storeside_test'),
    ).not.toThrow();
  });
});
