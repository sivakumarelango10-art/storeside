import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export const STORE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;

export const RESERVED_STORE_SLUGS = new Set([
  'admin',
  'api',
  'app',
  'assets',
  'auth',
  'billing',
  'docs',
  'health',
  'root',
  'static',
  'storefront',
  'stores',
  'support',
  'system',
  'www',
]);

/**
 * Payload for creating a new seller store (`POST /api/v1/stores`).
 */
export class CreateStoreDto {
  @ApiProperty({ example: 'Urban Craft Studio', minLength: 2, maxLength: 100 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @ApiProperty({ example: 'urban-craft', minLength: 3, maxLength: 63 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(63)
  @Matches(STORE_SLUG_PATTERN, {
    message: 'slug must contain lowercase alphanumeric words separated by single hyphens',
  })
  slug!: string;

  @ApiPropertyOptional({ example: 'Handcrafted ceramics and homeware.', maxLength: 500 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({
    example: 'https://cdn.storeside.app/logos/urban-craft.png',
    maxLength: 512,
  })
  @IsOptional()
  @IsUrl({ protocols: ['https', 'http'], require_protocol: true })
  @MaxLength(512)
  logoUrl?: string;

  @ApiPropertyOptional({ example: 'INR', default: 'INR' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @Matches(CURRENCY_CODE_PATTERN, {
    message: 'defaultCurrency must be a 3-letter uppercase ISO-4217 currency code',
  })
  defaultCurrency?: string;

  @ApiPropertyOptional({ example: 'Asia/Kolkata', default: 'UTC', maxLength: 64 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(64)
  timezone?: string;

  @ApiPropertyOptional({ type: Object, example: { supportEmail: 'hello@urbancraft.in' } })
  @IsOptional()
  @IsObject()
  settings?: Record<string, unknown>;
}
