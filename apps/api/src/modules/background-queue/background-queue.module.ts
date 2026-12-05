import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ValidatedEnv } from '../../config/env.validation';
import { PrismaModule } from '../../database/prisma.module';
import { PaymentsModule } from '../payments/payments.module';
import { BackgroundQueueService } from './background-queue.service';
import { BACKGROUND_QUEUE_PROVIDER_TOKEN } from './background-queue.types';
import { GcpCloudTasksProvider } from './gcp-cloud-tasks.provider';
import { LocalQueueProvider } from './local-queue.provider';
import { OutboxReconciliationService } from './outbox-reconciliation.service';

@Module({
  imports: [PrismaModule, PaymentsModule],
  providers: [
    GcpCloudTasksProvider,
    LocalQueueProvider,
    {
      provide: BACKGROUND_QUEUE_PROVIDER_TOKEN,
      inject: [ConfigService, GcpCloudTasksProvider, LocalQueueProvider],
      useFactory: (
        configService: ConfigService<ValidatedEnv, true>,
        gcpCloudTasksProvider: GcpCloudTasksProvider,
        localQueueProvider: LocalQueueProvider,
      ) => {
        const nodeEnv = configService.get('NODE_ENV', { infer: true });
        const mode = configService.get('BACKGROUND_QUEUE_PROVIDER', { infer: true });
        if (mode === 'gcp_cloud_tasks') {
          return gcpCloudTasksProvider;
        }
        if (nodeEnv === 'production') {
          throw new Error(
            'Refusing to initialize LocalQueueProvider in production; BACKGROUND_QUEUE_PROVIDER=gcp_cloud_tasks is required.',
          );
        }
        return localQueueProvider;
      },
    },
    BackgroundQueueService,
    OutboxReconciliationService,
  ],
  exports: [
    BACKGROUND_QUEUE_PROVIDER_TOKEN,
    GcpCloudTasksProvider,
    LocalQueueProvider,
    BackgroundQueueService,
    OutboxReconciliationService,
  ],
})
export class BackgroundQueueModule {}
