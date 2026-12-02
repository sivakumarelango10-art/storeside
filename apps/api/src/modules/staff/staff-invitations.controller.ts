import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ApiErrorResponseDto, ok } from '../../common/dto/api-response.dto';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { extractRequestAuditMeta } from '../../common/utils/request-context';
import { PendingInvitationDto, StaffMemberDto } from './dto/staff-response.dto';
import { StaffService } from './staff.service';

@ApiTags('Auth')
@ApiBearerAuth('supabase-jwt')
@Controller('auth/invitations')
export class StaffInvitationsController {
  constructor(private readonly staffService: StaffService) {}

  @Get()
  @ApiOperation({ summary: 'List pending store staff invitations for the authenticated user' })
  @ApiOkResponse({ type: [PendingInvitationDto] })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  async listMyInvitations(@CurrentUser() user: AuthenticatedUser) {
    const invitations = await this.staffService.listMyInvitations(user.id);
    return ok(invitations);
  }

  @Post(':memberId/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Accept a pending store staff invitation' })
  @ApiOkResponse({ type: StaffMemberDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async acceptInvitation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('memberId', new ParseUUIDPipe()) memberId: string,
    @Req() req: Request,
  ) {
    const member = await this.staffService.acceptInvitation(
      user.id,
      memberId,
      extractRequestAuditMeta(req),
    );
    return ok(member);
  }

  @Post(':memberId/decline')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Decline a pending store staff invitation' })
  @ApiOkResponse({ description: 'Invitation declined' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiNotFoundResponse({ type: ApiErrorResponseDto })
  async declineInvitation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('memberId', new ParseUUIDPipe()) memberId: string,
    @Req() req: Request,
  ) {
    const result = await this.staffService.declineInvitation(
      user.id,
      memberId,
      extractRequestAuditMeta(req),
    );
    return ok(result);
  }
}
