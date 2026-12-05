import { Module } from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { ReservationExpiryScheduler } from './reservation-expiry.scheduler';
import { ReservationsService } from './reservations.service';

/**
 * Controller-free inventory domain and reservation scheduler module safe for import by the
 * isolated background worker without exposing merchant HTTP inventory endpoints.
 */
@Module({
  providers: [InventoryService, ReservationsService, ReservationExpiryScheduler],
  exports: [InventoryService, ReservationsService, ReservationExpiryScheduler],
})
export class InventoryCoreModule {}
