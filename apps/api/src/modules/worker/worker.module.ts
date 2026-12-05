import { Module } from '@nestjs/common';
import { BackgroundQueueModule } from '../background-queue/background-queue.module';
import { InventoryCoreModule } from '../inventory/inventory-core.module';
import { PaymentsModule } from '../payments/payments.module';
import { GoogleOidcVerifierService } from './google-oidc-verifier.service';
import { WorkerOidcGuard } from './worker-oidc.guard';
import { WorkerController } from './worker.controller';

@Module({
  imports: [PaymentsModule, InventoryCoreModule, BackgroundQueueModule],
  controllers: [WorkerController],
  providers: [GoogleOidcVerifierService, WorkerOidcGuard],
  exports: [GoogleOidcVerifierService, WorkerOidcGuard],
})
export class WorkerModule {}
