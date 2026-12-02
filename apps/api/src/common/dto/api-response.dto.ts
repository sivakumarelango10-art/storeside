import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationMeta } from './pagination-query.dto';

export interface ApiResponse<T> {
  data: T;
}

export interface PaginatedApiResponse<T> {
  data: T[];
  meta: PaginationMeta;
}

export class ErrorDetailDto {
  @ApiProperty({ type: String, example: 'email' })
  field!: string;

  @ApiProperty({ type: String, example: 'email must be an email' })
  issue!: string;
}

export class ApiErrorBodyDto {
  @ApiProperty({ type: String, example: 'VALIDATION_ERROR' })
  code!: string;

  @ApiProperty({ type: String, example: 'Validation failed' })
  message!: string;

  @ApiPropertyOptional({ type: () => [ErrorDetailDto] })
  details?: ErrorDetailDto[];

  @ApiProperty({ type: String, example: 'req_01J...' })
  requestId!: string;
}

export class ApiErrorResponseDto {
  @ApiProperty({ type: () => ApiErrorBodyDto })
  error!: ApiErrorBodyDto;
}

/**
 * Wraps a single resource payload in the standard `{ data }` envelope.
 */
export function ok<T>(data: T): ApiResponse<T> {
  return { data };
}

/**
 * Wraps a list payload and pagination metadata in the standard `{ data, meta }` envelope.
 */
export function okPaginated<T>(data: T[], meta: PaginationMeta): PaginatedApiResponse<T> {
  return { data, meta };
}
