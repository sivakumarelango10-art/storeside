import { Module } from '@nestjs/common';
import { MerchantRefundsController } from './merchant-refunds.controller';
import { PaymentsController } from './payments.controller';
import { PaymentsModule } from './payments.module';
import { WebhooksController } from './webhooks.controller';

/**
 * HTTP controllers for public webhooks, customer payments, and merchant refunds.
 * Kept separate from `PaymentsModule` so `WorkerAppModule` exposes only `/internal/worker/*`.
 */
@Module({
  imports: [PaymentsModule],
  controllers: [WebhooksController, PaymentsController, MerchantRefundsController],
})
export class PaymentsHttpModule {}
