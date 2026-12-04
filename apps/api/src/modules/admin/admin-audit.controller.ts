import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { PlatformAdmin } from '../../common/decorators/platform-admin.decorator';
import { ApiErrorResponseDto, okPaginated } from '../../common/dto/api-response.dto';
import { AdminAuditService } from './admin-audit.service';
import { AdminAuditLogsQueryDto } from './dto/admin.dto';

@ApiTags('Platform Admin — Audit Logs')
@ApiBearerAuth('supabase-jwt')
@PlatformAdmin()
@Controller('admin/audit-logs')
export class AdminAuditController {
  constructor(private readonly adminAuditService: AdminAuditService) {}

  @Get()
  @ApiOperation({
    summary: 'Read-only explorer for immutable platform and store audit logs with filters',
  })
  @ApiOkResponse({ description: 'Paginated redacted audit log records' })
  @ApiUnauthorizedResponse({ type: ApiErrorResponseDto })
  @ApiForbiddenResponse({ type: ApiErrorResponseDto })
  async listAuditLogs(@Query() query: AdminAuditLogsQueryDto) {
    const { items, meta } = await this.adminAuditService.listAuditLogs(query);
    return okPaginated(items, meta);
  }
}
