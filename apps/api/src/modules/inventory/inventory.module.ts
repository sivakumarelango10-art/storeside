import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { ReservationExpiryScheduler } from './reservation-expiry.scheduler';
import { ReservationsController } from './reservations.controller';
import { ReservationsService } from './reservations.service';

@Module({
  // Register ReservationsController before InventoryController so `/inventory/reservations`
  // is matched ahead of `/inventory/:inventoryItemId`.
  controllers: [ReservationsController, InventoryController],
  providers: [InventoryService, ReservationsService, ReservationExpiryScheduler],
  exports: [InventoryService, ReservationsService, ReservationExpiryScheduler],
})
export class InventoryModule {}
