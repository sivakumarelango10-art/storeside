import { Global, Module } from '@nestjs/common';
import { DATABASE_READINESS_CHECKER } from '../modules/health/health.service';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  providers: [
    PrismaService,
    {
      provide: DATABASE_READINESS_CHECKER,
      useExisting: PrismaService,
    },
  ],
  exports: [PrismaService, DATABASE_READINESS_CHECKER],
})
export class PrismaModule {}
