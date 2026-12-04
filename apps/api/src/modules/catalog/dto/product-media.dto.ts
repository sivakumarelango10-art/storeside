import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const ALLOWED_PRODUCT_MEDIA_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export type AllowedProductMediaMimeType = (typeof ALLOWED_PRODUCT_MEDIA_MIME_TYPES)[number];

export const MAX_PRODUCT_MEDIA_SIZE_BYTES = 5 * 1024 * 1024; // 5 MiB (matches Supabase bucket)

/**
 * Payload for requesting a scoped signed upload URL for the `product-media` bucket.
 */
export class CreateMediaUploadUrlDto {
  @ApiProperty({ example: 'pour-over-set.jpg', maxLength: 180 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  fileName!: string;

  @ApiProperty({ enum: ALLOWED_PRODUCT_MEDIA_MIME_TYPES, example: 'image/jpeg' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsIn(ALLOWED_PRODUCT_MEDIA_MIME_TYPES)
  mimeType!: AllowedProductMediaMimeType;

  @ApiProperty({ example: 420500, minimum: 1, maximum: MAX_PRODUCT_MEDIA_SIZE_BYTES })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PRODUCT_MEDIA_SIZE_BYTES)
  sizeBytes!: number;
}

/**
 * Payload for attaching an uploaded media object to a product.
 */
export class RegisterProductMediaDto {
  @ApiProperty({
    example: 'stores/<storeId>/products/<productId>/asset.jpg',
    maxLength: 512,
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  storagePath!: string;

  @ApiPropertyOptional({ example: 'Speckled ceramic carafe on limestone', maxLength: 300 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(300)
  altText?: string;

  @ApiProperty({ enum: ALLOWED_PRODUCT_MEDIA_MIME_TYPES, example: 'image/jpeg' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsIn(ALLOWED_PRODUCT_MEDIA_MIME_TYPES)
  mimeType!: AllowedProductMediaMimeType;

  @ApiProperty({ example: 420500, minimum: 1, maximum: MAX_PRODUCT_MEDIA_SIZE_BYTES })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PRODUCT_MEDIA_SIZE_BYTES)
  sizeBytes!: number;

  @ApiPropertyOptional({ default: 0, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

/**
 * Payload for updating product media ordering, alt text, or primary selection.
 */
export class UpdateProductMediaDto {
  @ApiPropertyOptional({ maxLength: 300, nullable: true })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(300)
  altText?: string | null;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}
