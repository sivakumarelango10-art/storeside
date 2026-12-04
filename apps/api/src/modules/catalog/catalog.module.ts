import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { MerchantCategoriesController } from './merchant-categories.controller';
import { StorefrontController } from './storefront.controller';

@Module({
  controllers: [StorefrontController, MerchantCategoriesController, CatalogController],
  providers: [CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
