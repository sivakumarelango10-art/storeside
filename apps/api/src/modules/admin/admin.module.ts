import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { AdminAuditController } from './admin-audit.controller';
import { AdminAuditService } from './admin-audit.service';
import { AdminBillingService } from './admin-billing.service';
import { AdminDashboardController } from './admin-dashboard.controller';
import { AdminDashboardService } from './admin-dashboard.service';
import { AdminPaymentsController } from './admin-payments.controller';
import { AdminPlansController } from './admin-plans.controller';
import { AdminStoresController } from './admin-stores.controller';
import { AdminStoresService } from './admin-stores.service';
import { AdminSubscriptionsController } from './admin-subscriptions.controller';
import { AdminUsersController } from './admin-users.controller';
import { AdminUsersService } from './admin-users.service';

@Module({
  imports: [PaymentsModule],
  controllers: [
    AdminDashboardController,
    AdminPaymentsController,
    AdminStoresController,
    AdminUsersController,
    AdminPlansController,
    AdminSubscriptionsController,
    AdminAuditController,
  ],
  providers: [
    AdminDashboardService,
    AdminStoresService,
    AdminUsersService,
    AdminBillingService,
    AdminAuditService,
  ],
})
export class AdminModule {}
