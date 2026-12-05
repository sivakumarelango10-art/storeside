import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryCoreModule } from './inventory-core.module';
import { ReservationsController } from './reservations.controller';

@Module({
  imports: [InventoryCoreModule],
  // Register ReservationsController before InventoryController so `/inventory/reservations`
  // is matched ahead of `/inventory/:inventoryItemId`.
  controllers: [ReservationsController, InventoryController],
  exports: [InventoryCoreModule],
})
export class InventoryModule {}
