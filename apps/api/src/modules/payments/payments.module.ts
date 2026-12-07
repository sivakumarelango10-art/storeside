import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { OutboxModule } from '../outbox/outbox.module';
import { DemoPaymentGatewayService } from './demo-payment-gateway.service';
import { PAYMENT_GATEWAY_TOKEN } from './payment-gateway.interface';
import { PaymentGatewayRegistry } from './payment-gateway.registry';
import { PaymentObservabilityService } from './payment-observability.service';
import { PaymentReconciliationService } from './payment-reconciliation.service';
import { PaymentRuntimeService } from './payment-runtime.service';
import { RefundLifecycleService } from './refund-lifecycle.service';
import { RefundProcessorService } from './refund-processor.service';
import { WebhookIngestionService } from './webhook-ingestion.service';
import { WebhookSignatureVerifierService } from './webhook-signature.verifier';

@Module({
  imports: [PrismaModule, AuditModule, OutboxModule],
  providers: [
    PaymentObservabilityService,
    DemoPaymentGatewayService,
    {
      provide: PAYMENT_GATEWAY_TOKEN,
      useExisting: DemoPaymentGatewayService,
    },
    PaymentGatewayRegistry,
    WebhookSignatureVerifierService,
    PaymentRuntimeService,
    RefundLifecycleService,
    WebhookIngestionService,
    PaymentReconciliationService,
    RefundProcessorService,
  ],
  exports: [
    OutboxModule,
    PaymentObservabilityService,
    PAYMENT_GATEWAY_TOKEN,
    DemoPaymentGatewayService,
    PaymentGatewayRegistry,
    WebhookSignatureVerifierService,
    PaymentRuntimeService,
    RefundLifecycleService,
    WebhookIngestionService,
    PaymentReconciliationService,
    RefundProcessorService,
  ],
})
export class PaymentsModule {}
