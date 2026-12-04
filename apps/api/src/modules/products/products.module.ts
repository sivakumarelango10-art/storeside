import { Module } from '@nestjs/common';
import { MediaController } from './media.controller';
import { MediaService } from './media.service';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { VariantsController } from './variants.controller';
import { VariantsService } from './variants.service';

@Module({
  controllers: [ProductsController, VariantsController, MediaController],
  providers: [ProductsService, VariantsService, MediaService],
  exports: [ProductsService, VariantsService, MediaService],
})
export class ProductsModule {}
