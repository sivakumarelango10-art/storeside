import { Controller, Get } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { PlatformAdmin } from '../../common/decorators/platform-admin.decorator';
import { ApiErrorResponseDto, ok } from '../../common/dto/api-response.dto';
import { AdminDashboardService } from './admin-dashboard.service';

@ApiTags('Platform Admin — Dashboard')
@ApiBearerAuth('supabase-jwt')
@PlatformAdmin()
@Controller('admin/dashboard')
export class AdminDashboardController {
  constructor(private readonly dashboardService: AdminDashboardService) {}

  @Get()
  @ApiOperation({
    summary: 'Get platform-wide operational overview, counts, and recent audit activity',
  })
  @ApiOkResponse({ description: 'Platform overview metrics and activity' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async getDashboard() {
    const data = await this.dashboardService.getDashboard();
    return ok(data);
  }
}
