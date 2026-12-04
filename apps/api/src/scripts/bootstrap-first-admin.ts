import { PlatformRole, Prisma, PrismaClient } from '@prisma/client';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';

export interface BootstrapAdminResult {
  status: 'dry_run_ready' | 'bootstrapped';
  userId: string;
  email: string;
  previousRole: PlatformRole;
  platformRole: PlatformRole;
  auditRecorded: boolean;
}

export interface BootstrapCliArgs {
  email: string;
  confirm: boolean;
}

export function loadEnvFileIfUnset(envPath: string): void {
  if (!existsSync(envPath)) {
    return;
  }
  const contents = readFileSync(envPath, 'utf8');
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const separatorIndex = line.indexOf('=');
    if (separatorIndex <= 0) {
      continue;
    }
    const key = line.slice(0, separatorIndex).trim();
    if (!key || process.env[key] !== undefined) {
      continue;
    }
    let val = line.slice(separatorIndex + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }
}

export function parseBootstrapArgs(argv: readonly string[]): BootstrapCliArgs {
  let email = '';
  let confirm = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--confirm') {
      confirm = true;
    } else if (arg === '--email') {
      email = (argv[i + 1] ?? '').trim();
      i += 1;
    } else if (arg?.startsWith('--email=')) {
      email = arg.slice('--email='.length).trim();
    }
  }

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(
      'Usage: pnpm --filter @storeside/api run admin:bootstrap -- --email <user@example.com> [--confirm]',
    );
  }

  return {
    email: email.toLowerCase(),
    confirm,
  };
}

/**
 * Safely bootstraps the very first `super_admin` account ONLY when zero `super_admin`
 * accounts exist in `public.users`. Never runs automatically on server startup.
 */
export async function bootstrapFirstAdmin(
  prisma: PrismaClient,
  email: string,
  confirm: boolean,
): Promise<BootstrapAdminResult> {
  const normalizedEmail = email.trim().toLowerCase();

  return prisma.$transaction<BootstrapAdminResult>(async (tx: Prisma.TransactionClient) => {
    const existingSuperAdmins = await tx.user.count({
      where: { platformRole: PlatformRole.super_admin },
    });

    if (existingSuperAdmins > 0) {
      throw new Error(
        `Bootstrap denied: ${existingSuperAdmins} super_admin account(s) already exist. Additional platform administrators must be granted via /admin/users by an existing super_admin.`,
      );
    }

    const target = await tx.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        email: true,
        platformRole: true,
        isActive: true,
      },
    });

    if (!target) {
      throw new Error(
        `Target user "${normalizedEmail}" was not found in public.users. The user must register and complete authentication sync before being bootstrapped.`,
      );
    }

    if (!target.isActive) {
      throw new Error(
        `Target user "${normalizedEmail}" is inactive and cannot be promoted to initial super_admin.`,
      );
    }

    if (!confirm) {
      return {
        status: 'dry_run_ready',
        userId: target.id,
        email: target.email,
        previousRole: target.platformRole,
        platformRole: target.platformRole,
        auditRecorded: false,
      };
    }

    const updated = await tx.user.update({
      where: { id: target.id },
      data: { platformRole: PlatformRole.super_admin },
      select: {
        id: true,
        email: true,
        platformRole: true,
      },
    });

    await tx.auditLog.create({
      data: {
        storeId: null,
        actorId: updated.id,
        action: 'platform.admin.bootstrapped',
        resourceType: 'user',
        resourceId: updated.id,
        beforeData: {
          platformRole: target.platformRole,
        },
        afterData: {
          platformRole: updated.platformRole,
          bootstrapSource: 'cli_one_time_bootstrap',
        },
      },
    });

    return {
      status: 'bootstrapped',
      userId: updated.id,
      email: updated.email,
      previousRole: target.platformRole,
      platformRole: updated.platformRole,
      auditRecorded: true,
    };
  });
}

async function main(): Promise<void> {
  loadEnvFileIfUnset(resolve(__dirname, '../../.env'));
  const args = parseBootstrapArgs(process.argv.slice(2));
  const prisma = new PrismaClient();
  try {
    const result = await bootstrapFirstAdmin(prisma, args.email, args.confirm);
    if (result.status === 'dry_run_ready') {
      process.stdout.write(
        `[DRY RUN] User ${result.email} (${result.userId}) is eligible to be promoted as the first super_admin. Re-run with --confirm to execute.\n`,
      );
    } else {
      process.stdout.write(
        `[OK] Promoted ${result.email} (${result.userId}) to super_admin and recorded immutable audit log entry.\n`,
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`[ERROR] ${message}\n`);
    process.exitCode = 1;
  });
}
