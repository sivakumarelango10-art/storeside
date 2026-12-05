import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { BackgroundQueueModule } from '../background-queue/background-queue.module';
import { PaymentsModule } from '../payments/payments.module';
import { SupabaseModule } from '../supabase/supabase.module';
import { CheckoutController } from './checkout.controller';
import { CustomerOrdersController } from './customer-orders.controller';
import { OrdersService } from './orders.service';
import { SellerOrdersController } from './seller-orders.controller';

@Module({
  imports: [PrismaModule, AuditModule, PaymentsModule, BackgroundQueueModule, SupabaseModule],
  controllers: [CheckoutController, CustomerOrdersController, SellerOrdersController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
