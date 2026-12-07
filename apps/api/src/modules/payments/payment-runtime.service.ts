import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  CheckoutSessionStatus,
  MemberStatus,
  OrderStatus,
  Payment,
  PaymentStatus,
  Prisma,
  StoreStatus,
} from '@prisma/client';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { OutboxService } from '../outbox/outbox.service';
import { OutboxLease, StaleOutboxLeaseError } from '../outbox/outbox.types';
import {
  amountsEqualForCurrency,
  getCurrencyExponent,
  normalizeMoneyAmount,
  tryMajorToMinorUnitsBigInt,
} from './currency-money';
import { executeGatewayWithTimeout, isRetryableGatewayError } from './gateway-execution';
import { DemoPaymentOutcome, PaymentGatewayProvider } from './payment-gateway.interface';
import { PaymentGatewayRegistry } from './payment-gateway.registry';
import { PaymentObservabilityService } from './payment-observability.service';
import { createIdempotentPaymentEventInTx } from './payment-event.helper';
import {
  assertPaymentTransitionAllowed,
  isCancellablePaymentStatus,
  isValidIsoCurrency,
  VerifiedCaptureSource,
} from './payment-state-machine';

export const PAYMENT_INITIATE_OUTBOX_EVENT = 'payment.initiate';

export interface InitiateSessionPaymentInput {
  storeId: string;
  checkoutSessionId: string;
  orderId?: string | null;
  provider: string;
  idempotencyKey: string;
  amount: number;
  currency: string;
  actorId?: string | null;
  expectedUserId?: string | null;
  expectedStoreMemberUserId?: string | null;
  demoOutcome?: DemoPaymentOutcome;
  queueOutbox?: boolean;
  timeoutMs?: number;
  now?: Date;
}

export interface MarkCaptureVerifiedInput {
  paymentId: string;
  provider: string;
  providerPaymentId?: string | null;
  verifiedAmount: number;
  verifiedCurrency: string;
  captureSource: VerifiedCaptureSource;
  capturedAt: Date;
  eventType: string;
  providerEventId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface CaptureTransitionOutcome {
  payment: Payment;
  outcome: 'captured' | 'already_captured' | 'conflict_quarantined';
  reason?: string;
}

function isUniqueError(error: unknown): boolean {
  return Boolean(
    error && typeof error === 'object' && (error as { code?: unknown }).code === 'P2002',
  );
}

function toJsonRecord(value: Prisma.JsonValue | null | undefined): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

/**
 * Orchestrates Stage 2 payment initiation, amount/currency/session invariant checks,
 * verified capture transitions, cancellation, and fenced outbox `payment.initiate` execution.
 */
@Injectable()
export class PaymentRuntimeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly outboxService: OutboxService,
    private readonly gatewayRegistry: PaymentGatewayRegistry,
    @Optional()
    private readonly observability?: PaymentObservabilityService,
  ) {}

  async initiatePayment(input: InitiateSessionPaymentInput): Promise<{
    payment: Payment;
    idempotentReplay: boolean;
    outboxEventId: string | null;
  }> {
    const provider = input.provider.trim().toLowerCase();
    const currency = input.currency.trim().toUpperCase();
    const idempotencyKey = input.idempotencyKey.trim();

    if (!idempotencyKey) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Payment idempotencyKey is required',
      });
    }
    if (!isValidIsoCurrency(currency)) {
      throw new BadRequestException({
        code: ERROR_CODES.PAYMENT_CURRENCY_MISMATCH,
        message: 'Payment currency must be a 3-letter uppercase ISO code',
      });
    }
    const minorUnits = tryMajorToMinorUnitsBigInt(input.amount, currency);
    if (minorUnits === null) {
      throw new BadRequestException({
        code: ERROR_CODES.PAYMENT_AMOUNT_MISMATCH,
        message: `Payment amount precision is invalid for ${currency} (expected up to ${getCurrencyExponent(currency)} decimal places)`,
      });
    }
    if (minorUnits <= 0n) {
      throw new BadRequestException({
        code: ERROR_CODES.PAYMENT_AMOUNT_MISMATCH,
        message: 'Payment amount must be greater than zero',
      });
    }
    const amount = normalizeMoneyAmount(input.amount, currency);

    const gateway = this.gatewayRegistry.getProvider(provider);
    const now = input.now ?? new Date();
    const requiredCustomerId =
      input.expectedUserId !== undefined
        ? input.expectedUserId
        : input.expectedStoreMemberUserId
          ? null
          : (input.actorId ?? null);

    if (input.expectedStoreMemberUserId) {
      await this.assertActiveStoreMembership(
        this.prisma,
        input.storeId,
        input.expectedStoreMemberUserId,
      );
    }

    const existing = await this.prisma.payment.findUnique({
      where: { idempotencyKey },
    });
    if (existing) {
      await this.assertExistingPaymentAccess(this.prisma, existing, {
        storeId: input.storeId,
        checkoutSessionId: input.checkoutSessionId,
        orderId: input.orderId ?? null,
        requiredCustomerId,
      });
      this.assertReplayConsistency(existing, {
        storeId: input.storeId,
        checkoutSessionId: input.checkoutSessionId,
        orderId: input.orderId ?? null,
        provider,
        amount,
        currency,
      });
      if (existing.status === PaymentStatus.unpaid && !existing.providerPaymentId) {
        return this.completeTwoPhasePaymentInitiation({
          payment: existing,
          gateway,
          input,
          amount,
          currency,
          idempotencyKey,
          isReplayRecovery: true,
        });
      }
      return { payment: existing, idempotentReplay: true, outboxEventId: null };
    }

    // Phase 1: short DB transaction — lock checkout session/order, verify ownership,
    // expiry, payable state, active-payment uniqueness, and persist durable `unpaid` intent.
    const phase1 = await this.prisma
      .$transaction(async (tx) => {
        if (input.expectedStoreMemberUserId) {
          await this.assertActiveStoreMembership(
            tx,
            input.storeId,
            input.expectedStoreMemberUserId,
          );
        }

        await this.lockCheckoutSessionRowIfSupported(tx, input.checkoutSessionId);

        const session = await tx.checkoutSession.findUnique({
          where: { id: input.checkoutSessionId },
          select: {
            id: true,
            storeId: true,
            userId: true,
            status: true,
            expiresAt: true,
            grandTotal: true,
            currency: true,
          },
        });
        if (
          !session ||
          session.storeId !== input.storeId ||
          (requiredCustomerId !== null && session.userId !== requiredCustomerId)
        ) {
          throw new NotFoundException({
            code: ERROR_CODES.NOT_FOUND,
            message: 'Checkout session not found for store',
          });
        }

        const sessionStatus = session.status;
        if (
          sessionStatus === CheckoutSessionStatus.expired ||
          (sessionStatus === CheckoutSessionStatus.open &&
            session.expiresAt &&
            session.expiresAt.getTime() <= now.getTime())
        ) {
          throw new ConflictException({
            code: ERROR_CODES.CHECKOUT_EXPIRED,
            message: 'Checkout session has expired and cannot accept payment initiation',
          });
        }
        if (sessionStatus === CheckoutSessionStatus.cancelled) {
          throw new ConflictException({
            code: ERROR_CODES.INVALID_CHECKOUT_STATE,
            message: 'Cancelled checkout session cannot accept payment initiation',
          });
        }
        if (
          sessionStatus !== CheckoutSessionStatus.open &&
          !(sessionStatus === CheckoutSessionStatus.completed && Boolean(input.orderId))
        ) {
          throw new ConflictException({
            code: ERROR_CODES.INVALID_CHECKOUT_STATE,
            message: `Checkout session in "${String(sessionStatus)}" status cannot accept payment initiation`,
          });
        }
        if (sessionStatus === CheckoutSessionStatus.open && !session.expiresAt) {
          throw new ConflictException({
            code: ERROR_CODES.INVALID_CHECKOUT_STATE,
            message: 'Checkout session is missing expiration timestamp',
          });
        }

        if (session.currency.toUpperCase() !== currency) {
          throw new BadRequestException({
            code: ERROR_CODES.PAYMENT_CURRENCY_MISMATCH,
            message: `Payment currency ${currency} does not match checkout session currency ${session.currency}`,
          });
        }
        const sessionTotal = normalizeMoneyAmount(Number(session.grandTotal), currency);
        if (!amountsEqualForCurrency(sessionTotal, amount, currency)) {
          throw new BadRequestException({
            code: ERROR_CODES.PAYMENT_AMOUNT_MISMATCH,
            message: `Payment amount ${amount} does not match checkout session total ${sessionTotal}`,
          });
        }

        if (input.orderId) {
          await this.lockOrderRowIfSupported(tx, input.orderId);
          const order = await tx.order.findUnique({
            where: { id: input.orderId },
            select: {
              id: true,
              storeId: true,
              userId: true,
              checkoutSessionId: true,
              status: true,
              paymentStatus: true,
              grandTotal: true,
              currency: true,
            },
          });
          if (
            !order ||
            order.storeId !== input.storeId ||
            (requiredCustomerId !== null && order.userId !== requiredCustomerId)
          ) {
            throw new NotFoundException({
              code: ERROR_CODES.NOT_FOUND,
              message: 'Order not found for store',
            });
          }
          if (order.status !== OrderStatus.pending) {
            throw new ConflictException({
              code: ERROR_CODES.INVALID_ORDER_TRANSITION,
              message: `Order in "${order.status}" status cannot accept payment initiation`,
            });
          }
          if (
            order.paymentStatus === PaymentStatus.paid ||
            order.paymentStatus === PaymentStatus.partially_refunded ||
            order.paymentStatus === PaymentStatus.refunded
          ) {
            throw new ConflictException({
              code: ERROR_CODES.INVALID_PAYMENT_STATE,
              message: `Order payment is already in "${order.paymentStatus}" status`,
            });
          }
          if (order.checkoutSessionId && order.checkoutSessionId !== session.id) {
            throw new ConflictException({
              code: ERROR_CODES.PAYMENT_SESSION_MISMATCH,
              message: 'Order checkout_session_id does not match payment checkout_session_id',
            });
          }
          if (order.currency.toUpperCase() !== currency) {
            throw new BadRequestException({
              code: ERROR_CODES.PAYMENT_CURRENCY_MISMATCH,
              message: `Payment currency ${currency} does not match order currency ${order.currency}`,
            });
          }
          if (!amountsEqualForCurrency(Number(order.grandTotal), amount, currency)) {
            throw new BadRequestException({
              code: ERROR_CODES.PAYMENT_AMOUNT_MISMATCH,
              message: 'Payment amount does not match authoritative order grandTotal',
            });
          }
        }

        const existingForTarget = await tx.payment.findMany({
          where: {
            OR: [
              { checkoutSessionId: session.id },
              ...(input.orderId ? [{ orderId: input.orderId }] : []),
            ],
          },
        });
        const sameKeyRow = existingForTarget.find((p) => p.idempotencyKey === idempotencyKey);
        if (sameKeyRow) {
          this.assertReplayConsistency(sameKeyRow, {
            storeId: input.storeId,
            checkoutSessionId: input.checkoutSessionId,
            orderId: input.orderId ?? null,
            provider,
            amount,
            currency,
          });
          return { payment: sameKeyRow, existingRace: true };
        }

        const capturedPayment = existingForTarget.find(
          (p) =>
            p.status === PaymentStatus.paid ||
            p.status === PaymentStatus.partially_refunded ||
            p.status === PaymentStatus.refunded,
        );
        if (capturedPayment) {
          throw new ConflictException({
            code: ERROR_CODES.INVALID_PAYMENT_STATE,
            message: 'A captured payment already exists for this checkout session or order',
          });
        }

        const inFlightPayment = existingForTarget.find(
          (p) => p.status === PaymentStatus.unpaid || p.status === PaymentStatus.pending,
        );
        if (inFlightPayment) {
          throw new ConflictException({
            code: ERROR_CODES.CONFLICT,
            message:
              'An active payment initiation is already in progress for this checkout session or order',
          });
        }

        const intent = await tx.payment.create({
          data: {
            storeId: input.storeId,
            orderId: input.orderId ?? null,
            checkoutSessionId: session.id,
            provider: gateway.providerName,
            providerPaymentId: null,
            idempotencyKey,
            amount,
            verifiedCapturedAmount: null,
            verifiedCaptureSource: null,
            verifiedCapturedAt: null,
            currency,
            status: PaymentStatus.unpaid,
            rawMetadata: {
              lifecycleState: 'initiating',
              initiationStartedAt: now.toISOString(),
              ...(gateway.isSimulatedDemo && input.demoOutcome
                ? { demoOutcome: input.demoOutcome }
                : {}),
            } as Prisma.InputJsonValue,
          },
        });

        return { payment: intent, existingRace: false };
      })
      .catch(async (error: unknown) => {
        if (isUniqueError(error)) {
          const raced = await this.prisma.payment.findUnique({ where: { idempotencyKey } });
          if (raced) {
            await this.assertExistingPaymentAccess(this.prisma, raced, {
              storeId: input.storeId,
              checkoutSessionId: input.checkoutSessionId,
              orderId: input.orderId ?? null,
              requiredCustomerId,
            });
            this.assertReplayConsistency(raced, {
              storeId: input.storeId,
              checkoutSessionId: input.checkoutSessionId,
              orderId: input.orderId ?? null,
              provider,
              amount,
              currency,
            });
            return { payment: raced, existingRace: true };
          }
          throw new ConflictException({
            code: ERROR_CODES.CONFLICT,
            message:
              'Concurrent payment initiation detected for this checkout session or order; retry cleanly',
          });
        }
        throw error;
      });

    if (
      phase1.existingRace &&
      !(phase1.payment.status === PaymentStatus.unpaid && !phase1.payment.providerPaymentId)
    ) {
      return { payment: phase1.payment, idempotentReplay: true, outboxEventId: null };
    }

    // Phase 2 & Phase 3 run completely outside any Phase 1 DB locks/transactions.
    return this.completeTwoPhasePaymentInitiation({
      payment: phase1.payment,
      gateway,
      input,
      amount,
      currency,
      idempotencyKey,
      isReplayRecovery: phase1.existingRace,
    });
  }

  private async completeTwoPhasePaymentInitiation(params: {
    payment: Payment;
    gateway: PaymentGatewayProvider;
    input: InitiateSessionPaymentInput;
    amount: number;
    currency: string;
    idempotencyKey: string;
    isReplayRecovery: boolean;
  }): Promise<{
    payment: Payment;
    idempotentReplay: boolean;
    outboxEventId: string | null;
  }> {
    const { payment, gateway, input, amount, currency, idempotencyKey } = params;

    let gatewayResult;
    try {
      gatewayResult = await executeGatewayWithTimeout(
        () =>
          gateway.initiatePayment({
            orderId: input.orderId ?? input.checkoutSessionId,
            storeId: input.storeId,
            orderNumber: input.orderId ?? input.checkoutSessionId,
            amount,
            currency,
            idempotencyKey,
            ...(gateway.isSimulatedDemo && input.demoOutcome ? { outcome: input.demoOutcome } : {}),
          }),
        {
          timeoutMs: input.timeoutMs,
          provider: gateway.providerName,
          operationName: 'initiatePayment',
        },
      );
    } catch (error: unknown) {
      const failureMessage = error instanceof Error ? error.message.slice(0, 300) : 'Gateway error';
      if (!isRetryableGatewayError(error)) {
        await this.prisma.$transaction(async (tx) => {
          const markedFailed = await this.casUpdatePaymentFromUnpaid(tx, payment.id, {
            status: PaymentStatus.failed,
            rawMetadata: {
              ...toJsonRecord(payment.rawMetadata),
              lifecycleState: 'failed',
              failureReason: failureMessage,
              failedAt: (input.now ?? new Date()).toISOString(),
            } as Prisma.InputJsonValue,
          });
          if (markedFailed) {
            await tx.paymentEvent.create({
              data: {
                storeId: payment.storeId,
                paymentId: payment.id,
                eventType: 'payment.initiation_failed',
                payload: {
                  reason: failureMessage,
                  retryable: false,
                } as Prisma.InputJsonValue,
              },
            });
            if (payment.orderId) {
              await tx.order.updateMany({
                where: {
                  id: payment.orderId,
                  paymentStatus: { in: [PaymentStatus.unpaid, PaymentStatus.pending] },
                },
                data: { paymentStatus: PaymentStatus.failed },
              });
            }
          }
        });
      }
      throw error;
    }

    // Security invariant: real non-demo gateways must never mark a payment captured on initiation.
    const effectiveStatus = gateway.isSimulatedDemo ? gatewayResult.status : PaymentStatus.pending;
    const isSimulatedCapture = gateway.isSimulatedDemo && effectiveStatus === PaymentStatus.paid;
    const now = input.now ?? new Date();

    // Phase 3: short CAS transaction persists verified gateway initiation result.
    return this.prisma.$transaction(async (tx) => {
      const updated = await this.casUpdatePaymentFromUnpaid(tx, payment.id, {
        providerPaymentId: gatewayResult.providerPaymentId,
        verifiedCapturedAmount: isSimulatedCapture ? amount : null,
        verifiedCaptureSource: isSimulatedCapture ? 'demo_simulated' : null,
        verifiedCapturedAt: isSimulatedCapture ? now : null,
        status: effectiveStatus,
        rawMetadata: {
          ...toJsonRecord(payment.rawMetadata),
          ...gatewayResult.metadata,
          lifecycleState: effectiveStatus === PaymentStatus.paid ? 'captured' : 'initiated',
        } as Prisma.InputJsonValue,
      });

      if (!updated) {
        const reloaded = await tx.payment.findUnique({ where: { id: payment.id } });
        return {
          payment: reloaded ?? payment,
          idempotentReplay: true,
          outboxEventId: null,
        };
      }

      await tx.paymentEvent.create({
        data: {
          storeId: input.storeId,
          paymentId: updated.id,
          providerEventId: gatewayResult.providerPaymentId,
          eventType: gatewayResult.eventType,
          payload: gatewayResult.metadata as Prisma.InputJsonValue,
        },
      });

      let outboxEventId: string | null = null;
      if (input.queueOutbox && effectiveStatus === PaymentStatus.pending) {
        const queued = await this.outboxService.enqueue(tx, {
          storeId: input.storeId,
          aggregateType: 'payment',
          aggregateId: updated.id,
          eventType: PAYMENT_INITIATE_OUTBOX_EVENT,
          payload: {
            paymentId: updated.id,
            storeId: input.storeId,
            checkoutSessionId: input.checkoutSessionId,
            provider: gateway.providerName,
            amount,
            currency,
            idempotencyKey,
          },
        });
        outboxEventId = queued.id;
        this.observability?.increment('outboxEnqueued');
      }

      await this.auditService.record(
        {
          storeId: input.storeId,
          actorId: input.actorId ?? null,
          action: 'payment.initiated',
          resourceType: 'payment',
          resourceId: updated.id,
          afterData: {
            provider: updated.provider,
            status: updated.status,
            amount,
            currency,
            checkoutSessionId: input.checkoutSessionId,
            orderId: updated.orderId,
          },
        },
        tx,
      );

      this.observability?.increment('paymentsInitiated');
      if (isSimulatedCapture) {
        this.observability?.increment('paymentsCaptured');
      }

      return {
        payment: updated,
        idempotentReplay: params.isReplayRecovery,
        outboxEventId,
      };
    });
  }

  private async casUpdatePaymentFromUnpaid(
    tx: Prisma.TransactionClient,
    paymentId: string,
    data: Prisma.PaymentUpdateManyMutationInput,
  ): Promise<Payment | null> {
    const paymentClient = tx.payment as unknown as {
      updateMany?: (args: {
        where: { id: string; status: PaymentStatus };
        data: Prisma.PaymentUpdateManyMutationInput;
      }) => Promise<{ count: number }>;
    };
    if (typeof paymentClient.updateMany === 'function') {
      const res = await paymentClient.updateMany({
        where: { id: paymentId, status: PaymentStatus.unpaid },
        data,
      });
      if (res.count !== 1) {
        return null;
      }
      return tx.payment.findUnique({ where: { id: paymentId } });
    }

    const cur = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!cur || cur.status !== PaymentStatus.unpaid) {
      return null;
    }
    return tx.payment.update({
      where: { id: paymentId },
      data: data as Prisma.PaymentUpdateInput,
    });
  }

  /**
   * Transitions a payment to `paid` strictly from verified capture evidence inside `tx`.
   * Rejects amount/currency/provider mismatches cleanly without mutating financial totals.
   */
  async markPaymentCapturedVerifiedInTx(
    tx: Prisma.TransactionClient,
    input: MarkCaptureVerifiedInput,
  ): Promise<CaptureTransitionOutcome> {
    await this.lockPaymentRowIfSupported(tx, input.paymentId);
    const payment = await tx.payment.findUnique({ where: { id: input.paymentId } });
    if (!payment) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Payment not found',
      });
    }

    const verifiedCurrency = input.verifiedCurrency.trim().toUpperCase();
    const expectedAmount = normalizeMoneyAmount(Number(payment.amount), payment.currency);
    const verifiedAmount = normalizeMoneyAmount(input.verifiedAmount, verifiedCurrency);

    if (payment.provider.toLowerCase() !== input.provider.trim().toLowerCase()) {
      await this.recordConflictEvent(tx, payment, 'payment.capture_provider_mismatch', {
        expectedProvider: payment.provider,
        incomingProvider: input.provider,
        providerEventId: input.providerEventId ?? null,
      });
      return { payment, outcome: 'conflict_quarantined', reason: 'provider_mismatch' };
    }

    if (payment.currency.toUpperCase() !== verifiedCurrency) {
      await this.recordConflictEvent(tx, payment, 'payment.capture_currency_mismatch', {
        expectedCurrency: payment.currency,
        verifiedCurrency,
        providerEventId: input.providerEventId ?? null,
      });
      return { payment, outcome: 'conflict_quarantined', reason: 'currency_mismatch' };
    }

    if (
      !Number.isFinite(verifiedAmount) ||
      verifiedAmount <= 0 ||
      !amountsEqualForCurrency(verifiedAmount, expectedAmount, verifiedCurrency)
    ) {
      await this.recordConflictEvent(tx, payment, 'payment.capture_amount_mismatch', {
        expectedAmount,
        verifiedAmount,
        providerEventId: input.providerEventId ?? null,
      });
      return { payment, outcome: 'conflict_quarantined', reason: 'amount_mismatch' };
    }

    if (
      payment.providerPaymentId &&
      input.providerPaymentId &&
      payment.providerPaymentId !== input.providerPaymentId
    ) {
      await this.recordConflictEvent(tx, payment, 'payment.capture_provider_id_mismatch', {
        expectedProviderPaymentId: payment.providerPaymentId,
        incomingProviderPaymentId: input.providerPaymentId,
        providerEventId: input.providerEventId ?? null,
      });
      return { payment, outcome: 'conflict_quarantined', reason: 'provider_payment_id_mismatch' };
    }

    if (
      payment.status === PaymentStatus.paid ||
      payment.status === PaymentStatus.partially_refunded ||
      payment.status === PaymentStatus.refunded
    ) {
      const existingCaptured = payment.verifiedCapturedAmount
        ? normalizeMoneyAmount(Number(payment.verifiedCapturedAmount), payment.currency)
        : null;
      if (
        existingCaptured !== null &&
        !amountsEqualForCurrency(existingCaptured, verifiedAmount, verifiedCurrency)
      ) {
        await this.recordConflictEvent(tx, payment, 'payment.duplicate_capture_amount_conflict', {
          existingCaptured,
          verifiedAmount,
          providerEventId: input.providerEventId ?? null,
        });
        return { payment, outcome: 'conflict_quarantined', reason: 'duplicate_capture_conflict' };
      }

      if (payment.verifiedCapturedAmount === null) {
        const updatedExisting = await tx.payment.update({
          where: { id: payment.id },
          data: {
            verifiedCapturedAmount: verifiedAmount,
            verifiedCaptureSource: input.captureSource,
            verifiedCapturedAt: input.capturedAt,
            ...(input.providerPaymentId && !payment.providerPaymentId
              ? { providerPaymentId: input.providerPaymentId }
              : {}),
          },
        });
        return { payment: updatedExisting, outcome: 'already_captured' };
      }

      return { payment, outcome: 'already_captured' };
    }

    if (payment.status === PaymentStatus.failed) {
      await this.recordConflictEvent(tx, payment, 'payment.capture_after_failed_conflict', {
        providerEventId: input.providerEventId ?? null,
        verifiedAmount,
      });
      return { payment, outcome: 'conflict_quarantined', reason: 'payment_already_failed' };
    }

    assertPaymentTransitionAllowed(payment.status, PaymentStatus.paid);

    const updated = await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: PaymentStatus.paid,
        verifiedCapturedAmount: verifiedAmount,
        verifiedCaptureSource: input.captureSource,
        verifiedCapturedAt: input.capturedAt,
        ...(input.providerPaymentId && !payment.providerPaymentId
          ? { providerPaymentId: input.providerPaymentId }
          : {}),
        rawMetadata: {
          ...toJsonRecord(payment.rawMetadata),
          lifecycleState: 'captured',
          ...(input.metadata ?? {}),
        } as Prisma.InputJsonValue,
      },
    });

    if (payment.orderId) {
      const order = await tx.order.findUnique({
        where: { id: payment.orderId },
        select: { id: true, status: true, paymentStatus: true },
      });
      if (
        order &&
        (order.paymentStatus === PaymentStatus.unpaid ||
          order.paymentStatus === PaymentStatus.pending)
      ) {
        await tx.order.update({
          where: { id: order.id },
          data: {
            paymentStatus: PaymentStatus.paid,
            ...(order.status === OrderStatus.pending ? { status: OrderStatus.confirmed } : {}),
          },
        });
      }
    }

    await createIdempotentPaymentEventInTx(tx, {
      storeId: payment.storeId,
      paymentId: payment.id,
      providerEventId: input.providerEventId ?? input.providerPaymentId ?? null,
      eventType: input.eventType,
      dedupeKey: input.providerEventId ?? null,
      payload: {
        verifiedAmount,
        verifiedCurrency,
        captureSource: input.captureSource,
        ...(input.metadata ?? {}),
      } as Prisma.InputJsonValue,
    });

    await this.auditService.record(
      {
        storeId: payment.storeId,
        actorId: null,
        action: 'payment.captured_verified',
        resourceType: 'payment',
        resourceId: payment.id,
        beforeData: {
          status: payment.status,
          verifiedCapturedAmount: payment.verifiedCapturedAmount,
        },
        afterData: {
          status: updated.status,
          verifiedCapturedAmount: verifiedAmount,
          verifiedCaptureSource: input.captureSource,
        },
      },
      tx,
    );

    this.observability?.increment('paymentsCaptured');
    this.observability?.logEvent('log', 'payment.captured_verified', {
      paymentId: payment.id,
      storeId: payment.storeId,
      provider: payment.provider,
      amount: verifiedAmount,
      currency: verifiedCurrency,
      source: input.captureSource,
    });

    return { payment: updated, outcome: 'captured' };
  }

  async markPaymentFailedInTx(
    tx: Prisma.TransactionClient,
    params: {
      paymentId: string;
      eventType: string;
      providerEventId?: string | null;
      reason?: string | null;
      cancelled?: boolean;
    },
  ): Promise<{ payment: Payment; transitioned: boolean }> {
    await this.lockPaymentRowIfSupported(tx, params.paymentId);
    const payment = await tx.payment.findUnique({ where: { id: params.paymentId } });
    if (!payment) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Payment not found',
      });
    }

    // Out-of-order protection: never downgrade an already paid/refunded payment.
    if (
      payment.status === PaymentStatus.paid ||
      payment.status === PaymentStatus.partially_refunded ||
      payment.status === PaymentStatus.refunded
    ) {
      await this.recordConflictEvent(tx, payment, 'payment.out_of_order_failure_ignored', {
        currentStatus: payment.status,
        incomingEvent: params.eventType,
        providerEventId: params.providerEventId ?? null,
      });
      return { payment, transitioned: false };
    }

    if (payment.status === PaymentStatus.failed) {
      return { payment, transitioned: false };
    }

    assertPaymentTransitionAllowed(payment.status, PaymentStatus.failed);
    const updated = await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: PaymentStatus.failed,
        rawMetadata: {
          ...toJsonRecord(payment.rawMetadata),
          lifecycleState: params.cancelled ? 'cancelled' : 'failed',
          failureReason: params.reason ?? null,
          ...(params.cancelled ? { cancelledAt: new Date().toISOString() } : {}),
        } as Prisma.InputJsonValue,
      },
    });

    if (payment.orderId) {
      await tx.order.updateMany({
        where: {
          id: payment.orderId,
          paymentStatus: { in: [PaymentStatus.unpaid, PaymentStatus.pending] },
        },
        data: {
          paymentStatus: PaymentStatus.failed,
        },
      });
    }

    await createIdempotentPaymentEventInTx(tx, {
      storeId: payment.storeId,
      paymentId: payment.id,
      providerEventId: params.providerEventId ?? null,
      eventType: params.eventType,
      dedupeKey: params.providerEventId ?? null,
      payload: {
        reason: params.reason ?? null,
        cancelled: Boolean(params.cancelled),
      } as Prisma.InputJsonValue,
    });

    this.observability?.increment(params.cancelled ? 'paymentsCancelled' : 'paymentsFailed');
    return { payment: updated, transitioned: true };
  }

  async cancelPayment(params: {
    paymentId: string;
    actorId: string;
    storeId?: string;
    expectedUserId?: string;
    reason?: string;
  }): Promise<Payment> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockPaymentRowIfSupported(tx, params.paymentId);
      const payment = await tx.payment.findUnique({
        where: { id: params.paymentId },
        include: {
          checkoutSession: { select: { userId: true } },
          order: { select: { userId: true } },
        },
      });

      if (!payment || (params.storeId && payment.storeId !== params.storeId)) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Payment not found',
        });
      }

      if (params.expectedUserId) {
        const ownerUserId = payment.order?.userId ?? payment.checkoutSession?.userId ?? null;
        if (ownerUserId !== params.expectedUserId) {
          throw new ForbiddenException({
            code: ERROR_CODES.FORBIDDEN,
            message: 'You do not have permission to cancel this payment',
          });
        }
      }

      if (!isCancellablePaymentStatus(payment.status)) {
        throw new ConflictException({
          code: ERROR_CODES.INVALID_PAYMENT_STATE,
          message: `Cannot cancel payment in "${payment.status}" status`,
        });
      }

      const { payment: updated } = await this.markPaymentFailedInTx(tx, {
        paymentId: payment.id,
        eventType: 'payment.cancelled',
        reason: params.reason?.trim() || 'Cancelled before capture',
        cancelled: true,
      });

      await this.auditService.record(
        {
          storeId: payment.storeId,
          actorId: params.actorId,
          action: 'payment.cancelled',
          resourceType: 'payment',
          resourceId: payment.id,
          beforeData: { status: payment.status },
          afterData: { status: updated.status, lifecycleState: 'cancelled' },
        },
        tx,
      );

      return updated;
    });
  }

  async getPaymentForActor(params: {
    paymentId: string;
    expectedUserId?: string;
    storeId?: string;
  }) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: params.paymentId },
      include: {
        events: { orderBy: { createdAt: 'desc' }, take: 20 },
        refunds: { orderBy: { createdAt: 'desc' } },
        checkoutSession: { select: { userId: true } },
        order: { select: { userId: true } },
      },
    });

    if (!payment || (params.storeId && payment.storeId !== params.storeId)) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Payment not found',
      });
    }

    if (params.expectedUserId) {
      const ownerUserId = payment.order?.userId ?? payment.checkoutSession?.userId ?? null;
      if (ownerUserId !== params.expectedUserId) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Payment not found',
        });
      }
    }

    return payment;
  }

  /**
   * Claims and processes pending `payment.initiate` outbox events with fenced lease tokens.
   */
  async processPendingPaymentInitiateOutbox(params?: {
    workerId?: string;
    limit?: number;
    now?: Date;
  }): Promise<{ claimed: number; completed: number; retried: number; deadLettered: number }> {
    const now = params?.now ?? new Date();
    const leases = await this.outboxService.claimPendingBatch({
      workerId: params?.workerId ?? `payment-worker:${process.pid}`,
      aggregateType: 'payment',
      eventType: PAYMENT_INITIATE_OUTBOX_EVENT,
      limit: params?.limit ?? 20,
      now,
    });

    let completed = 0;
    let retried = 0;
    let deadLettered = 0;

    for (const lease of leases) {
      this.observability?.increment('outboxClaimed');
      try {
        await this.executePaymentInitiateLease(lease, now);
        completed += 1;
        this.observability?.increment('outboxCompleted');
      } catch (error: unknown) {
        if (error instanceof StaleOutboxLeaseError) {
          this.observability?.increment('outboxFencingConflicts');
          continue;
        }
        const failRes = await this.outboxService.failClaimed(lease, error, { now });
        if (failRes.deadLettered) {
          deadLettered += 1;
          this.observability?.increment('outboxDeadLettered');
        } else {
          retried += 1;
          this.observability?.increment('outboxRetried');
        }
      }
    }

    return { claimed: leases.length, completed, retried, deadLettered };
  }

  private async executePaymentInitiateLease(lease: OutboxLease, now: Date): Promise<void> {
    const payment = await this.prisma.payment.findUnique({ where: { id: lease.aggregateId } });
    if (!payment) {
      await this.prisma.$transaction(async (tx) => {
        await this.outboxService.completeClaimed(tx, lease, now);
      });
      return;
    }

    if (payment.status !== PaymentStatus.pending) {
      await this.prisma.$transaction(async (tx) => {
        await this.outboxService.completeClaimed(tx, lease, now);
      });
      return;
    }

    const gateway = this.gatewayRegistry.getProvider(payment.provider);
    if (typeof gateway.fetchPaymentStatus === 'function' && payment.providerPaymentId) {
      const polled = await executeGatewayWithTimeout(
        () => gateway.fetchPaymentStatus!(payment.providerPaymentId!),
        {
          provider: gateway.providerName,
          operationName: 'fetchPaymentStatus',
        },
      );
      if (polled.state === 'captured' && polled.verifiedAmount && polled.verifiedCurrency) {
        await this.prisma.$transaction(async (tx) => {
          await this.markPaymentCapturedVerifiedInTx(tx, {
            paymentId: payment.id,
            provider: payment.provider,
            providerPaymentId: polled.providerPaymentId,
            verifiedAmount: polled.verifiedAmount!,
            verifiedCurrency: polled.verifiedCurrency!,
            captureSource: gateway.isSimulatedDemo ? 'demo_simulated' : 'reconciliation',
            capturedAt: polled.capturedAt ?? now,
            eventType: 'payment.initiate_status_synced',
          });
          await this.outboxService.completeClaimed(tx, lease, now);
        });
        return;
      }
      if (polled.state === 'failed' || polled.state === 'cancelled') {
        await this.prisma.$transaction(async (tx) => {
          await this.markPaymentFailedInTx(tx, {
            paymentId: payment.id,
            eventType: `payment.${polled.state}`,
            reason: polled.failureReason,
            cancelled: polled.state === 'cancelled',
          });
          await this.outboxService.completeClaimed(tx, lease, now);
        });
        return;
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.paymentEvent.create({
        data: {
          storeId: payment.storeId,
          paymentId: payment.id,
          providerEventId: payment.providerPaymentId,
          eventType: 'payment.initiate_dispatched',
          payload: { outboxEventId: lease.id } as Prisma.InputJsonValue,
        },
      });
      await this.outboxService.completeClaimed(tx, lease, now);
    });
  }

  private async assertActiveStoreMembership(
    db: PrismaService | Prisma.TransactionClient,
    storeId: string,
    userId: string,
  ): Promise<void> {
    const storeMemberClient = (
      db as unknown as {
        storeMember?: {
          findUnique?: (args: {
            where: { storeId_userId: { storeId: string; userId: string } };
            select: Record<string, unknown>;
          }) => Promise<{ status: MemberStatus; store: { status: StoreStatus } } | null>;
        };
      }
    ).storeMember;
    if (!storeMemberClient || typeof storeMemberClient.findUnique !== 'function') {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Store membership verification is required for this operation',
      });
    }

    const membership = await storeMemberClient.findUnique({
      where: {
        storeId_userId: { storeId, userId },
      },
      select: {
        status: true,
        store: { select: { status: true } },
      },
    });
    if (
      !membership ||
      membership.status !== MemberStatus.active ||
      membership.store.status === StoreStatus.archived ||
      membership.store.status === StoreStatus.suspended
    ) {
      throw new ForbiddenException({
        code: ERROR_CODES.FORBIDDEN,
        message: 'You do not have active store permission to perform this payment operation',
      });
    }
  }

  private async assertExistingPaymentAccess(
    db: PrismaService | Prisma.TransactionClient,
    existing: Payment,
    params: {
      storeId: string;
      checkoutSessionId: string;
      orderId: string | null;
      requiredCustomerId: string | null;
    },
  ): Promise<void> {
    if (params.requiredCustomerId === null) {
      return;
    }

    const targetSessionId = existing.checkoutSessionId ?? params.checkoutSessionId;
    const session = await db.checkoutSession.findUnique({
      where: { id: targetSessionId },
      select: { id: true, storeId: true, userId: true },
    });
    if (
      !session ||
      session.storeId !== params.storeId ||
      session.userId !== params.requiredCustomerId
    ) {
      throw new NotFoundException({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Checkout session not found for store',
      });
    }

    if (params.checkoutSessionId !== targetSessionId) {
      const requestedSession = await db.checkoutSession.findUnique({
        where: { id: params.checkoutSessionId },
        select: { id: true, storeId: true, userId: true },
      });
      if (
        !requestedSession ||
        requestedSession.storeId !== params.storeId ||
        requestedSession.userId !== params.requiredCustomerId
      ) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Checkout session not found for store',
        });
      }
    }

    const orderIdsToCheck = Array.from(
      new Set([existing.orderId, params.orderId].filter((id): id is string => Boolean(id))),
    );
    for (const orderId of orderIdsToCheck) {
      const order = await db.order.findUnique({
        where: { id: orderId },
        select: { id: true, storeId: true, userId: true },
      });
      if (
        !order ||
        order.storeId !== params.storeId ||
        order.userId !== params.requiredCustomerId
      ) {
        throw new NotFoundException({
          code: ERROR_CODES.NOT_FOUND,
          message: 'Order not found for store',
        });
      }
    }
  }

  private assertReplayConsistency(
    existing: Payment,
    incoming: {
      storeId: string;
      checkoutSessionId: string;
      orderId: string | null;
      provider: string;
      amount: number;
      currency: string;
    },
  ): void {
    const mismatch =
      existing.storeId !== incoming.storeId ||
      existing.checkoutSessionId !== incoming.checkoutSessionId ||
      (incoming.orderId !== null && existing.orderId !== incoming.orderId) ||
      existing.provider.toLowerCase() !== incoming.provider ||
      !amountsEqualForCurrency(Number(existing.amount), incoming.amount, incoming.currency) ||
      existing.currency.toUpperCase() !== incoming.currency;

    if (mismatch) {
      throw new ConflictException({
        code: ERROR_CODES.IDEMPOTENCY_CONFLICT,
        message: 'Payment idempotencyKey has already been used with different payment parameters',
      });
    }
  }

  private async lockCheckoutSessionRowIfSupported(
    tx: Prisma.TransactionClient,
    checkoutSessionId: string,
  ): Promise<void> {
    const rawClient = tx as unknown as {
      $queryRaw?: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
    };
    if (typeof rawClient.$queryRaw === 'function') {
      await rawClient.$queryRaw`SELECT id FROM public.checkout_sessions WHERE id = ${checkoutSessionId}::uuid FOR UPDATE`;
    }
  }

  private async lockOrderRowIfSupported(
    tx: Prisma.TransactionClient,
    orderId: string,
  ): Promise<void> {
    const rawClient = tx as unknown as {
      $queryRaw?: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
    };
    if (typeof rawClient.$queryRaw === 'function') {
      await rawClient.$queryRaw`SELECT id FROM public.orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    }
  }

  private async lockPaymentRowIfSupported(
    tx: Prisma.TransactionClient,
    paymentId: string,
  ): Promise<void> {
    const rawClient = tx as unknown as {
      $queryRaw?: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
    };
    if (typeof rawClient.$queryRaw === 'function') {
      await rawClient.$queryRaw`SELECT id FROM public.payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
    }
  }

  private async recordConflictEvent(
    tx: Prisma.TransactionClient,
    payment: Payment,
    eventType: string,
    details: Record<string, unknown>,
  ): Promise<void> {
    const providerEventId =
      typeof details['providerEventId'] === 'string' ? details['providerEventId'] : null;
    await createIdempotentPaymentEventInTx(tx, {
      storeId: payment.storeId,
      paymentId: payment.id,
      providerEventId,
      eventType,
      dedupeKey: providerEventId,
      payload: details as Prisma.InputJsonValue,
    });
    this.observability?.increment('webhooksRejectedConsistency');
    this.observability?.logEvent('warn', eventType, {
      paymentId: payment.id,
      storeId: payment.storeId,
      ...details,
    });
  }
}
