import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ValidatedEnv } from '../../config/env.validation';
import { RefundProcessorService } from '../payments/refund-processor.service';
import {
  BackgroundQueueProvider,
  buildDeterministicRefundTaskId,
  EnqueueDemoRefundTaskInput,
  EnqueueDemoRefundTaskResult,
} from './background-queue.types';

export interface LocalScheduledTaskRecord {
  taskName: string;
  outboxEventId: string;
  scheduleTime: string;
  enqueuedAt: string;
  executed: boolean;
}

/**
 * Deterministic local/in-memory queue provider for development and automated tests without
 * Google Cloud credentials. Forbidden in production by startup config validation and guardrails.
 */
@Injectable()
export class LocalQueueProvider implements BackgroundQueueProvider, OnModuleInit, OnModuleDestroy {
  readonly mode = 'local' as const;
  private readonly logger = new Logger(LocalQueueProvider.name);
  private readonly tasks = new Map<string, LocalScheduledTaskRecord>();
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly configService: ConfigService<ValidatedEnv, true>,
    private readonly refundProcessor: RefundProcessorService,
  ) {}

  onModuleInit(): void {
    const nodeEnv = this.configService.get('NODE_ENV', { infer: true });
    const configuredProvider = this.configService.get('BACKGROUND_QUEUE_PROVIDER', {
      infer: true,
    });
    if (nodeEnv === 'production' && configuredProvider === 'local') {
      throw new Error('LocalQueueProvider must never run when NODE_ENV=production');
    }
  }

  onModuleDestroy(): void {
    this.clearAllTimers();
  }

  async enqueueDemoRefundTask(
    input: EnqueueDemoRefundTaskInput,
  ): Promise<EnqueueDemoRefundTaskResult> {
    if (this.configService.get('NODE_ENV', { infer: true }) === 'production') {
      throw new Error('LocalQueueProvider cannot dispatch tasks in NODE_ENV=production');
    }

    const taskName = buildDeterministicRefundTaskId(input.outboxEventId);
    const parsedScheduleMs = Date.parse(input.processAfter);
    const scheduleTime = Number.isFinite(parsedScheduleMs)
      ? new Date(parsedScheduleMs).toISOString()
      : new Date().toISOString();

    const existing = this.tasks.get(taskName);
    if (existing) {
      return {
        taskName,
        provider: this.mode,
        scheduleTime: existing.scheduleTime,
        deduplicated: true,
      };
    }

    const record: LocalScheduledTaskRecord = {
      taskName,
      outboxEventId: input.outboxEventId,
      scheduleTime,
      enqueuedAt: new Date().toISOString(),
      executed: false,
    };
    this.tasks.set(taskName, record);

    const autoRun = this.configService.get('LOCAL_QUEUE_AUTO_RUN', { infer: true });
    if (autoRun) {
      const delayMs = Number.isFinite(parsedScheduleMs)
        ? Math.max(0, parsedScheduleMs - Date.now())
        : 0;
      const timer = setTimeout(() => {
        this.timers.delete(taskName);
        void this.executeLocalTask(taskName, input.outboxEventId);
      }, delayMs);
      timer.unref();
      this.timers.set(taskName, timer);
    }

    return {
      taskName,
      provider: this.mode,
      scheduleTime,
      deduplicated: false,
    };
  }

  getScheduledTasks(): LocalScheduledTaskRecord[] {
    return Array.from(this.tasks.values()).map((t) => ({ ...t }));
  }

  getTaskByOutboxEventId(outboxEventId: string): LocalScheduledTaskRecord | undefined {
    const taskName = buildDeterministicRefundTaskId(outboxEventId);
    const found = this.tasks.get(taskName);
    return found ? { ...found } : undefined;
  }

  /**
   * Executes any due locally queued tasks synchronously under a supplied clock override (for tests).
   */
  async flushDueTasks(nowOverride?: Date): Promise<number> {
    const nowMs = (nowOverride ?? new Date()).getTime();
    let executedCount = 0;

    for (const record of this.tasks.values()) {
      if (record.executed) {
        continue;
      }
      const dueMs = Date.parse(record.scheduleTime);
      if (Number.isFinite(dueMs) && dueMs > nowMs) {
        continue;
      }
      const result = await this.refundProcessor.processOutboxEventById(
        record.outboxEventId,
        nowOverride,
      );
      if (result.outcome === 'completed' || result.outcome === 'already_processed') {
        record.executed = true;
        executedCount += 1;
      }
    }

    return executedCount;
  }

  clear(): void {
    this.clearAllTimers();
    this.tasks.clear();
  }

  private clearAllTimers(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  private async executeLocalTask(taskName: string, outboxEventId: string): Promise<void> {
    try {
      const result = await this.refundProcessor.processOutboxEventById(outboxEventId);
      const record = this.tasks.get(taskName);
      if (record && (result.outcome === 'completed' || result.outcome === 'already_processed')) {
        record.executed = true;
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Local delayed refund task ${taskName} failed: ${message}`);
    }
  }
}
