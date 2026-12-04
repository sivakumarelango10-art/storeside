import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { CartController } from './cart.controller';
import { CartService } from './cart.service';
import { StorefrontCustomerHelper } from './storefront-customer.helper';

@Module({
  imports: [InventoryModule],
  controllers: [CartController],
  providers: [StorefrontCustomerHelper, CartService],
  exports: [StorefrontCustomerHelper, CartService],
})
export class CartModule {}
