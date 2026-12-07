import { Prisma } from '@prisma/client';

export interface CreateIdempotentPaymentEventInput {
  storeId: string;
  paymentId: string;
  providerEventId?: string | null;
  eventType: string;
  dedupeKey?: string | null;
  payload: Prisma.InputJsonValue;
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(
    error && typeof error === 'object' && (error as { code?: unknown }).code === 'P2002',
  );
}

/**
 * Persists a `PaymentEvent` row idempotently inside an active transaction.
 * When `dedupeKey` is supplied on PostgreSQL, uses `INSERT ... ON CONFLICT DO NOTHING`
 * against `payment_events_dedupe_uidx` so duplicate webhook retries or concurrent workers
 * never create duplicate event records and never abort the enclosing transaction (25P02).
 */
export async function createIdempotentPaymentEventInTx(
  tx: Prisma.TransactionClient,
  input: CreateIdempotentPaymentEventInput,
): Promise<{ created: boolean }> {
  const dedupeKey = input.dedupeKey?.trim() || null;

  if (!dedupeKey) {
    await tx.paymentEvent.create({
      data: {
        storeId: input.storeId,
        paymentId: input.paymentId,
        providerEventId: input.providerEventId ?? null,
        eventType: input.eventType,
        dedupeKey: null,
        payload: input.payload,
      },
    });
    return { created: true };
  }

  const rawClient = tx as unknown as {
    $executeRaw?: (query: TemplateStringsArray, ...values: unknown[]) => Promise<number>;
  };

  if (typeof rawClient.$executeRaw === 'function') {
    const inserted = await rawClient.$executeRaw`
      INSERT INTO public.payment_events (
        store_id,
        payment_id,
        provider_event_id,
        event_type,
        dedupe_key,
        payload
      )
      VALUES (
        ${input.storeId}::uuid,
        ${input.paymentId}::uuid,
        ${input.providerEventId ?? null},
        ${input.eventType},
        ${dedupeKey},
        ${JSON.stringify(input.payload)}::jsonb
      )
      ON CONFLICT (payment_id, event_type, dedupe_key)
      WHERE dedupe_key IS NOT NULL
      DO NOTHING
    `;
    return { created: Number(inserted) > 0 };
  }

  const paymentEventClient = tx.paymentEvent as unknown as {
    findFirst?: (args: {
      where: Record<string, unknown>;
      select?: Record<string, boolean>;
    }) => Promise<unknown>;
    create: (args: { data: Record<string, unknown> }) => Promise<unknown>;
  };

  if (typeof paymentEventClient.findFirst === 'function') {
    const existing = await paymentEventClient.findFirst({
      where: {
        paymentId: input.paymentId,
        eventType: input.eventType,
        dedupeKey,
      },
      select: { id: true },
    });
    if (existing) {
      return { created: false };
    }
  }

  try {
    await paymentEventClient.create({
      data: {
        storeId: input.storeId,
        paymentId: input.paymentId,
        providerEventId: input.providerEventId ?? null,
        eventType: input.eventType,
        dedupeKey,
        payload: input.payload,
      },
    });
    return { created: true };
  } catch (error: unknown) {
    if (isUniqueViolation(error)) {
      return { created: false };
    }
    throw error;
  }
}
