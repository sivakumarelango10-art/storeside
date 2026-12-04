import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { InventoryModule } from '../inventory/inventory.module';
import { SupabaseModule } from '../supabase/supabase.module';
import { CartController } from './cart.controller';
import { CartService } from './cart.service';
import { StorefrontCartController } from './storefront-cart.controller';
import { StorefrontCartService } from './storefront-cart.service';
import { StorefrontCustomerHelper } from './storefront-customer.helper';

@Module({
  imports: [PrismaModule, SupabaseModule, InventoryModule],
  controllers: [CartController, StorefrontCartController],
  providers: [CartService, StorefrontCustomerHelper, StorefrontCartService],
  exports: [CartService, StorefrontCustomerHelper, StorefrontCartService],
})
export class CartModule {}
