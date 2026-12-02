import { Module } from '@nestjs/common';
import { StaffInvitationsController } from './staff-invitations.controller';
import { StaffController } from './staff.controller';
import { StaffService } from './staff.service';

@Module({
  controllers: [StaffController, StaffInvitationsController],
  providers: [StaffService],
  exports: [StaffService],
})
export class StaffModule {}
