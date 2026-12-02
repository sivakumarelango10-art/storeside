import { Controller, Get, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ERROR_CODES } from '../../common/constants/error-codes';
import { Public } from '../../common/decorators/public.decorator';
import { ApiErrorResponseDto, ok } from '../../common/dto/api-response.dto';
import { HealthService, LivenessReport, ReadinessReport } from './health.service';

@ApiTags('Health')
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({ summary: 'Liveness check' })
  @ApiOkResponse({ description: 'Service is running' })
  getLiveness(): { data: LivenessReport } {
    return ok(this.healthService.getLiveness());
  }

  @Get('ready')
  @ApiOperation({ summary: 'Readiness check including database status' })
  @ApiOkResponse({ description: 'Service is ready to accept traffic' })
  @ApiServiceUnavailableResponse({
    description: 'Service dependency is unavailable',
    type: ApiErrorResponseDto,
  })
  async getReadiness(): Promise<{ data: ReadinessReport }> {
    const report = await this.healthService.getReadiness();
    if (report.status === 'degraded') {
      throw new ServiceUnavailableException({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message: 'Database readiness check failed',
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
      });
    }

    return ok(report);
  }
}
