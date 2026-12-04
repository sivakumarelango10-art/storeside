import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AllowUnprovisionedUser } from '../../common/decorators/allow-unprovisioned.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ApiErrorResponseDto, ok } from '../../common/dto/api-response.dto';
import {
  AuthenticatedRequest,
  AuthenticatedUser,
} from '../../common/interfaces/authenticated-user.interface';
import { AuthService } from './auth.service';
import { AuthProfileDto } from './dto/auth-response.dto';
import { SyncUserDto } from './dto/sync-user.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';

@ApiTags('Auth')
@ApiBearerAuth('supabase-jwt')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('sync')
  @AllowUnprovisionedUser()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Provision or refresh current user profile from verified Supabase JWT' })
  @ApiOkResponse({ type: AuthProfileDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async syncUser(
    @Req() req: AuthenticatedRequest,
    @Body() dto: SyncUserDto,
  ): Promise<{ data: AuthProfileDto }> {
    const profile = await this.authService.syncUser(req.verifiedClaims!, dto);
    return ok(profile);
  }

  @Get('me')
  @ApiOperation({ summary: 'Get authenticated user profile and active store memberships' })
  @ApiOkResponse({ type: AuthProfileDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async getMe(@CurrentUser() user: AuthenticatedUser): Promise<{ data: AuthProfileDto }> {
    const profile = await this.authService.getProfileWithMemberships(user.id);
    return ok(profile);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update own profile display name or avatar URL' })
  @ApiOkResponse({ type: AuthProfileDto })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async updateMe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ): Promise<{ data: AuthProfileDto }> {
    const profile = await this.authService.updateProfile(user.id, dto);
    return ok(profile);
  }
}
