import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { CURRENCY_CODE_PATTERN } from './create-store.dto';

/**
 * Payload for updating store metadata (`PATCH /api/v1/stores/:storeId`).
 * Ownership, status, and slug cannot be mutated through this endpoint.
 */
export class UpdateStoreDto {
  @ApiPropertyOptional({ example: 'Urban Craft Studio', minLength: 2, maxLength: 100 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ example: 'Updated store description.', maxLength: 500, nullable: true })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional({
    example: 'https://cdn.storeside.app/logos/urban-craft.png',
    maxLength: 512,
    nullable: true,
  })
  @IsOptional()
  @IsUrl({ protocols: ['https', 'http'], require_protocol: true })
  @MaxLength(512)
  logoUrl?: string | null;

  @ApiPropertyOptional({ example: 'INR' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @Matches(CURRENCY_CODE_PATTERN, {
    message: 'defaultCurrency must be a 3-letter uppercase ISO-4217 currency code',
  })
  defaultCurrency?: string;

  @ApiPropertyOptional({ example: 'Asia/Kolkata', maxLength: 64 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(64)
  timezone?: string;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  settings?: Record<string, unknown>;
}
