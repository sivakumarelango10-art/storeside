import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { DemoPaymentGatewayService } from './demo-payment-gateway.service';
import { PAYMENT_GATEWAY_TOKEN } from './payment-gateway.interface';
import { RefundProcessorService } from './refund-processor.service';

@Module({
  imports: [PrismaModule, AuditModule],
  providers: [
    DemoPaymentGatewayService,
    {
      provide: PAYMENT_GATEWAY_TOKEN,
      useExisting: DemoPaymentGatewayService,
    },
    RefundProcessorService,
  ],
  exports: [PAYMENT_GATEWAY_TOKEN, DemoPaymentGatewayService, RefundProcessorService],
})
export class PaymentsModule {}
