import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, StoreStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../../database/prisma.service';
import { isUniqueViolation, normalizeSlug } from '../catalog/catalog.utils';

export type PrismaClientOrTx = PrismaService | Prisma.TransactionClient;

export const CART_SESSION_HEADER = 'x-cart-session';
export const GUEST_SESSION_TOKEN_PATTERN = /^[a-f0-9]{64}$/;
export const DEFAULT_CART_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface ActiveStoreRecord {
  id: string;
  slug: string;
  name: string;
  defaultCurrency: string;
  settings: Prisma.JsonValue;
}

export interface CustomerRecord {
  id: string;
  storeId: string;
  userId: string | null;
  email: string;
  fullName: string | null;
}

export interface CartActorContext {
  userId: string | null;
  customerId: string | null;
  customerEmail: string | null;
  sessionToken: string | undefined;
}

/**
 * Shared tenant, customer, and guest-session resolution utilities for Storefront Cart and Checkout modules.
 */
@Injectable()
export class StorefrontCustomerHelper {
  constructor(private readonly prisma: PrismaService) {}

  async resolveActiveStoreBySlug(
    storeSlug: string,
    db: PrismaClientOrTx = this.prisma,
  ): Promise<ActiveStoreRecord> {
    const normalized = String(normalizeSlug(storeSlug) ?? '');
    if (!normalized) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Store not found',
      });
    }

    const store = await db.store.findFirst({
      where: {
        slug: normalized,
        status: StoreStatus.active,
      },
      select: {
        id: true,
        slug: true,
        name: true,
        defaultCurrency: true,
        settings: true,
      },
    });

    if (!store) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Store not found',
      });
    }

    return store;
  }

  generateGuestSessionToken(): string {
    return randomBytes(32).toString('hex');
  }

  extractGuestSessionToken(rawHeader: string | undefined): string | undefined {
    if (rawHeader === undefined) {
      return undefined;
    }

    const normalized = rawHeader.trim().toLowerCase();
    if (normalized.length === 0) {
      return undefined;
    }

    if (!GUEST_SESSION_TOKEN_PATTERN.test(normalized)) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: [
          {
            field: CART_SESSION_HEADER,
            issue: 'X-Cart-Session must be a valid 64-character hex token issued by the server',
          },
        ],
      });
    }

    return normalized;
  }

  async ensureAuthenticatedCustomer(
    storeId: string,
    user: AuthenticatedUser,
    db: PrismaClientOrTx = this.prisma,
  ): Promise<CustomerRecord> {
    const normalizedEmail = user.email.trim().toLowerCase();
    const isTx = db !== this.prisma;

    if (isTx && typeof (db as { $executeRaw?: unknown }).$executeRaw === 'function') {
      await (db as Prisma.TransactionClient).$executeRaw`
        SELECT pg_advisory_xact_lock(
          hashtext(${`customer:${storeId}`}),
          hashtext(${user.id})
        )
      `;
      await (db as Prisma.TransactionClient).$executeRaw`
        SELECT pg_advisory_xact_lock(
          hashtext(${`customer_email:${storeId}`}),
          hashtext(${normalizedEmail})
        )
      `;
    }

    const byUserId = await db.customer.findFirst({
      where: {
        storeId,
        userId: user.id,
      },
      select: {
        id: true,
        storeId: true,
        userId: true,
        email: true,
        fullName: true,
      },
    });
    if (byUserId) {
      return byUserId;
    }

    const byEmail = await db.customer.findUnique({
      where: {
        storeId_email: {
          storeId,
          email: normalizedEmail,
        },
      },
      select: {
        id: true,
        storeId: true,
        userId: true,
        email: true,
        fullName: true,
      },
    });

    if (byEmail) {
      if (byEmail.userId && byEmail.userId !== user.id) {
        throw new ConflictException({
          code: ERROR_CODES.CONFLICT,
          message: 'Customer email is already linked to another user account',
        });
      }

      return db.customer.update({
        where: { id: byEmail.id },
        data: {
          userId: user.id,
          fullName: byEmail.fullName ?? user.fullName ?? null,
        },
        select: {
          id: true,
          storeId: true,
          userId: true,
          email: true,
          fullName: true,
        },
      });
    }

    try {
      return await db.customer.create({
        data: {
          storeId,
          userId: user.id,
          email: normalizedEmail,
          fullName: user.fullName ?? null,
        },
        select: {
          id: true,
          storeId: true,
          userId: true,
          email: true,
          fullName: true,
        },
      });
    } catch (err) {
      if (isTx || !isUniqueViolation(err)) {
        throw err;
      }

      const retried = await db.customer.findFirst({
        where: {
          storeId,
          OR: [{ userId: user.id }, { email: normalizedEmail }],
        },
        select: {
          id: true,
          storeId: true,
          userId: true,
          email: true,
          fullName: true,
        },
      });
      if (retried && (!retried.userId || retried.userId === user.id)) {
        return retried;
      }
      throw new ConflictException({
        code: ERROR_CODES.CONFLICT,
        message: 'Failed to provision customer record due to concurrent write',
      });
    }
  }

  async resolveActorContext(
    storeId: string,
    user: AuthenticatedUser | undefined,
    rawSessionHeader: string | undefined,
    db: PrismaClientOrTx = this.prisma,
  ): Promise<CartActorContext> {
    if (user) {
      const customer = await this.ensureAuthenticatedCustomer(storeId, user, db);
      return {
        userId: user.id,
        customerId: customer.id,
        customerEmail: customer.email,
        sessionToken: undefined,
      };
    }

    const sessionToken = this.extractGuestSessionToken(rawSessionHeader);
    if (!sessionToken) {
      throw new BadRequestException({
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Authentication or a valid X-Cart-Session header is required',
      });
    }

    return {
      userId: null,
      customerId: null,
      customerEmail: null,
      sessionToken,
    };
  }

  /**
   * Serializes active-cart lookup/creation per `(storeId, customerId)` inside a transaction.
   */
  async lockCustomerCartScope(
    tx: Prisma.TransactionClient,
    storeId: string,
    customerId: string,
  ): Promise<void> {
    if (typeof (tx as { $executeRaw?: unknown }).$executeRaw === 'function') {
      await tx.$executeRaw`
        SELECT pg_advisory_xact_lock(
          hashtext(${`customer_cart:${storeId}`}),
          hashtext(${customerId})
        )
      `;
    }
  }

  /**
   * Acquires deterministic `FOR UPDATE` row locks on one or more store carts in ascending UUID order.
   */
  async lockCartsForUpdate(
    tx: Prisma.TransactionClient,
    storeId: string,
    cartIds: string[],
  ): Promise<void> {
    const uniqueSortedIds = Array.from(new Set(cartIds)).sort();
    if (
      uniqueSortedIds.length === 0 ||
      typeof (tx as { $queryRaw?: unknown }).$queryRaw !== 'function'
    ) {
      return;
    }

    for (const id of uniqueSortedIds) {
      await tx.$queryRaw`
        SELECT id
        FROM public.carts
        WHERE id = ${id}::uuid
          AND store_id = ${storeId}::uuid
        FOR UPDATE
      `;
    }
  }
}
