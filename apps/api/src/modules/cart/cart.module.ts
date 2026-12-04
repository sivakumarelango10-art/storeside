import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { SupabaseModule } from '../supabase/supabase.module';
import { CartController } from './cart.controller';
import { CartService } from './cart.service';

@Module({
  imports: [PrismaModule, SupabaseModule],
  controllers: [CartController],
  providers: [CartService],
  exports: [CartService],
})
export class CartModule {}
