import {
  Body,
  Controller,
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
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PlatformAdmin } from '../../common/decorators/platform-admin.decorator';
import { ApiErrorResponseDto, ok, okPaginated } from '../../common/dto/api-response.dto';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { extractRequestAuditMeta } from '../../common/utils/request-context';
import { AdminUsersService } from './admin-users.service';
import {
  AdminModerationReasonDto,
  AdminUpdateUserRoleDto,
  AdminUsersQueryDto,
} from './dto/admin.dto';

@ApiTags('Platform Admin — Users')
@ApiBearerAuth('supabase-jwt')
@PlatformAdmin()
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly adminUsersService: AdminUsersService) {}

  @Get()
  @ApiOperation({ summary: 'List platform user accounts with role and active status filters' })
  @ApiOkResponse({ description: 'Paginated platform users list' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async listUsers(@Query() query: AdminUsersQueryDto) {
    const { items, meta } = await this.adminUsersService.listUsers(query);
    return okPaginated(items, meta);
  }

  @Get(':userId')
  @ApiOperation({
    summary: 'Get user account profile, store memberships, and recent audit activity',
  })
  @ApiOkResponse({ description: 'Safe user detail without credentials or tokens' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async getUserDetail(@Param('userId', ParseUUIDPipe) userId: string) {
    const data = await this.adminUsersService.getUserDetail(userId);
    return ok(data);
  }

  @Post(':userId/suspend')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Suspend a user account (enforced against self-suspension and last super_admin)',
  })
  @ApiOkResponse({ description: 'Updated user detail' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async suspendUser(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: AdminModerationReasonDto,
    @Req() req: Request,
  ) {
    const data = await this.adminUsersService.suspendUser(
      actor.id,
      userId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(data);
  }

  @Post(':userId/reactivate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reactivate a suspended user account with mandatory audit entry' })
  @ApiOkResponse({ description: 'Updated user detail' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async reactivateUser(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: AdminModerationReasonDto,
    @Req() req: Request,
  ) {
    const data = await this.adminUsersService.reactivateUser(
      actor.id,
      userId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(data);
  }

  @Patch(':userId/role')
  @ApiOperation({
    summary: 'Update user platform role (enforces self-demotion and last super_admin safeguards)',
  })
  @ApiOkResponse({ description: 'Updated user detail' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  @ApiConflictResponse({ type: ApiErrorResponseDto })
  async updateUserRole(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: AdminUpdateUserRoleDto,
    @Req() req: Request,
  ) {
    const data = await this.adminUsersService.updateUserRole(
      actor.id,
      userId,
      dto,
      extractRequestAuditMeta(req),
    );
    return ok(data);
  }
}
