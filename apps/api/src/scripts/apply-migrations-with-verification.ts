import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import {
  evaluateMigration0016Outcome,
  Migration0016RunnerResult,
} from '../database/migration-0016-report-verifier';

export interface MigrationManifest {
  readonly migrationFile: string;
  readonly outcome: Migration0016RunnerResult['outcome'];
  readonly psqlExitCode: number;
  readonly runnerExitCode: number;
  readonly MIGRATION_RUNNER_COMMITTED: boolean;
  readonly reportStatus: Migration0016RunnerResult['report']['reportStatus'];
  readonly totalConflictGroups: number | null;
  readonly reconstructedGroupsCount: number;
  readonly conflictPaymentIds: readonly string[];
  readonly errors: readonly string[];
  readonly logFile: string;
}

export function assertLocalOrCiPostgresUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase();
  if (
    host.includes('supabase.co') ||
    host.includes('supabase.com') ||
    host.includes('rappwdbklagqnnadytav') ||
    (host !== '127.0.0.1' &&
      host !== 'localhost' &&
      host !== 'postgres' &&
      host !== 'host.docker.internal')
  ) {
    throw new Error(
      `Refusing to run local migration verification runner against non-local host "${parsed.hostname}".`,
    );
  }
  return rawUrl;
}

export function buildManifestFromOutcome(params: {
  migrationFile: string;
  logFile: string;
  psqlExitCode: number;
  logContent: string;
}): { evaluation: Migration0016RunnerResult; manifest: MigrationManifest } {
  const evaluation = evaluateMigration0016Outcome({
    psqlExitCode: params.psqlExitCode,
    logContent: params.logContent,
  });

  const manifest: MigrationManifest = {
    migrationFile: params.migrationFile,
    outcome: evaluation.outcome,
    psqlExitCode: evaluation.psqlExitCode,
    runnerExitCode: evaluation.runnerExitCode,
    MIGRATION_RUNNER_COMMITTED: evaluation.MIGRATION_RUNNER_COMMITTED,
    reportStatus: evaluation.report.reportStatus,
    totalConflictGroups: evaluation.report.totalGroups,
    reconstructedGroupsCount: evaluation.report.groups.length,
    conflictPaymentIds: evaluation.report.groups.map((g) => g.paymentId),
    errors: evaluation.report.errors,
    logFile: params.logFile,
  };

  return { evaluation, manifest };
}

function writeArchivedArtifacts(params: {
  artifactDir: string;
  migrationFile: string;
  logContent: string;
  psqlExitCode: number;
}): Migration0016RunnerResult {
  mkdirSync(params.artifactDir, { recursive: true });
  const baseName = basename(params.migrationFile, '.sql');
  const logFile = join(params.artifactDir, `${baseName}-output.log`);
  const resultFile = join(params.artifactDir, `${baseName}-result.json`);

  writeFileSync(logFile, params.logContent, 'utf8');

  const { evaluation, manifest } = buildManifestFromOutcome({
    migrationFile: params.migrationFile,
    logFile,
    psqlExitCode: params.psqlExitCode,
    logContent: params.logContent,
  });

  writeFileSync(resultFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  if (params.migrationFile.includes('202612060016')) {
    writeFileSync(join(params.artifactDir, 'migration-0016-output.log'), params.logContent, 'utf8');
    writeFileSync(
      join(params.artifactDir, 'migration-0016-result.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
      'utf8',
    );
  }

  return evaluation;
}

function executePsqlFile(
  databaseUrl: string,
  sqlFilePath: string,
): {
  exitCode: number;
  combinedLog: string;
} {
  const existingPgOptions = process.env['PGOPTIONS'] ?? '';
  const combinedPgOptions = `${existingPgOptions} -c client_min_messages=warning`.trim();

  const child = spawnSync('psql', ['-v', 'ON_ERROR_STOP=1', '-d', databaseUrl, '-f', sqlFilePath], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PGOPTIONS: combinedPgOptions,
    },
    maxBuffer: 64 * 1024 * 1024,
  });

  const stdoutText = typeof child.stdout === 'string' ? child.stdout : '';
  const stderrText = typeof child.stderr === 'string' ? child.stderr : '';
  const spawnErrText = child.error ? `\n[runner-spawn-error] ${child.error.message}\n` : '';
  const exitCode = child.error ? 1 : (child.status ?? 1);

  return {
    exitCode,
    combinedLog: `${stdoutText}${stderrText}${spawnErrText}`,
  };
}

function parseCliArgs(argv: readonly string[]): Record<string, string> {
  const parsed: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token && token.startsWith('--')) {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        parsed[token.slice(2)] = next;
        i += 1;
      } else {
        parsed[token.slice(2)] = 'true';
      }
    }
  }
  return parsed;
}

function main(): void {
  const args = parseCliArgs(process.argv.slice(2));
  const repoRoot = resolve(__dirname, '../../../..');
  const artifactDir = resolve(
    args['artifact-dir'] ?? join(repoRoot, 'apps', 'api', '.artifacts', 'migrations'),
  );

  // Offline/test verification mode: validates a captured log + exit code directly
  if (args['verify-only-log']) {
    const logPath = resolve(args['verify-only-log']);
    const migrationFile =
      args['migration-name'] ?? '202612060016_phase2_payment_lifecycle_foundation.sql';
    const rawExit = Number.parseInt(args['psql-exit-code'] ?? '0', 10);
    const psqlExitCode = Number.isNaN(rawExit) || rawExit < 0 ? 1 : rawExit;
    const logContent = readFileSync(logPath, 'utf8');
    const result = writeArchivedArtifacts({
      artifactDir,
      migrationFile,
      logContent,
      psqlExitCode,
    });
    process.stdout.write(
      `MIGRATION_RUNNER_OUTCOME=${result.outcome}\nMIGRATION_RUNNER_COMMITTED=${String(result.MIGRATION_RUNNER_COMMITTED)}\n`,
    );
    process.exit(result.runnerExitCode);
  }

  const rawDbUrl =
    args['database-url'] ?? process.env['INTEGRATION_DATABASE_URL'] ?? process.env['DATABASE_URL'];
  if (!rawDbUrl) {
    process.stderr.write(
      'Missing database URL (--database-url, INTEGRATION_DATABASE_URL, or DATABASE_URL).\n',
    );
    process.exit(2);
  }

  const databaseUrl = assertLocalOrCiPostgresUrl(rawDbUrl);

  if (args['bootstrap']) {
    const bootstrapPath = resolve(args['bootstrap']);
    const boot = executePsqlFile(databaseUrl, bootstrapPath);
    mkdirSync(artifactDir, { recursive: true });
    writeFileSync(join(artifactDir, 'bootstrap-output.log'), boot.combinedLog, 'utf8');
    if (boot.exitCode !== 0) {
      process.stderr.write(boot.combinedLog);
      process.exit(boot.exitCode);
    }
  }

  const targetPath = resolve(args['target'] ?? join(repoRoot, 'supabase', 'migrations'));
  if (!existsSync(targetPath)) {
    process.stderr.write(`Migration target path does not exist: ${targetPath}\n`);
    process.exit(2);
  }
  const migrationFiles = targetPath.endsWith('.sql')
    ? [targetPath]
    : readdirSync(targetPath)
        .filter((f) => f.endsWith('.sql'))
        .sort()
        .map((f) => join(targetPath, f));

  for (const sqlPath of migrationFiles) {
    const migrationFile = basename(sqlPath);
    const exec = executePsqlFile(databaseUrl, sqlPath);
    const evaluation = writeArchivedArtifacts({
      artifactDir,
      migrationFile,
      logContent: exec.combinedLog,
      psqlExitCode: exec.exitCode,
    });

    process.stdout.write(
      `[${migrationFile}] outcome=${evaluation.outcome} MIGRATION_RUNNER_COMMITTED=${String(evaluation.MIGRATION_RUNNER_COMMITTED)}\n`,
    );

    if (evaluation.runnerExitCode !== 0) {
      process.stderr.write(exec.combinedLog);
      if (evaluation.report.errors.length > 0) {
        process.stderr.write(`Verification errors:\n${evaluation.report.errors.join('\n')}\n`);
      }
      process.exit(evaluation.runnerExitCode);
    }
  }
}

if (require.main === module) {
  main();
}
