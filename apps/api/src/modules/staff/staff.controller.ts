import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { STORE_PERMISSIONS } from '../../common/constants/permissions';
import { CurrentStore } from '../../common/decorators/current-store.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { ApiErrorResponseDto, ok, okPaginated } from '../../common/dto/api-response.dto';
import {
  AuthenticatedUser,
  StoreMembershipContext,
} from '../../common/interfaces/authenticated-user.interface';
import { extractRequestAuditMeta } from '../../common/utils/request-context';
import { InviteStaffDto } from './dto/invite-staff.dto';
import { ListStaffQueryDto } from './dto/list-staff-query.dto';
import { StaffMemberDto } from './dto/staff-response.dto';
import { UpdateStaffMemberDto } from './dto/update-staff-member.dto';
import { StaffService } from './staff.service';

@ApiTags('Staff')
@ApiBearerAuth('supabase-jwt')
@Controller('stores/:storeId/staff')
export class StaffController {
  constructor(private readonly staffService: StaffService) {}

  @Get()
  @RequirePermissions(STORE_PERMISSIONS.STAFF_READ)
  @ApiOperation({ summary: 'List store staff members and pending invitations' })
  @ApiOkResponse({ type: [StaffMemberDto] })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async listStaff(
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Query() query: ListStaffQueryDto,
  ) {
    const { items, meta } = await this.staffService.listStaff(storeMembership.storeId, query);
    return okPaginated(items, meta);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions(STORE_PERMISSIONS.STAFF_WRITE)
  @ApiOperation({ summary: 'Invite an existing user to join the store staff' })
  @ApiCreatedResponse({ type: StaffMemberDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async inviteStaff(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Body() dto: InviteStaffDto,
    @Req() req: Request,
  ) {
    const member = await this.staffService.inviteStaff(
      user.id,
      storeMembership,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(member);
  }

  @Patch(':memberId')
  @RequirePermissions(STORE_PERMISSIONS.STAFF_WRITE)
  @ApiOperation({ summary: 'Update a store staff member role, permissions, or status' })
  @ApiOkResponse({ type: StaffMemberDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async updateStaffMember(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('memberId', new ParseUUIDPipe()) memberId: string,
    @Body() dto: UpdateStaffMemberDto,
    @Req() req: Request,
  ) {
    const member = await this.staffService.updateStaffMember(
      user.id,
      storeMembership,
      memberId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(member);
  }

  @Delete(':memberId')
  @RequirePermissions(STORE_PERMISSIONS.STAFF_WRITE)
  @ApiOperation({ summary: 'Remove a staff member or revoke a pending invitation' })
  @ApiOkResponse({ description: 'Staff member removed or invitation revoked' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async removeStaffMember(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentStore() storeMembership: StoreMembershipContext,
    @Param('memberId', new ParseUUIDPipe()) memberId: string,
    @Req() req: Request,
  ) {
    const result = await this.staffService.removeStaffMember(
      user.id,
      storeMembership,
      memberId,
      extractRequestAuditMeta(req),
    );
    return ok(result);
  }
}
