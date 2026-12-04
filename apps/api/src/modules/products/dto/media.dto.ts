import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { MAX_MEDIA_FILE_SIZE_BYTES, trimString } from '../../catalog/catalog.utils';

const ALLOWED_MIME_LIST = ['image/jpeg', 'image/png', 'image/webp'] as const;

/**
 * Payload for requesting a tenant-scoped Supabase signed upload URL.
 */
export class CreateMediaUploadUrlDto {
  @ApiProperty({ example: 'mug-front.webp', maxLength: 160 })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  fileName!: string;

  @ApiProperty({ enum: ALLOWED_MIME_LIST, example: 'image/webp' })
  @IsString()
  @IsIn(ALLOWED_MIME_LIST)
  mimeType!: (typeof ALLOWED_MIME_LIST)[number];

  @ApiProperty({ minimum: 1, maximum: MAX_MEDIA_FILE_SIZE_BYTES, example: 245760 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_MEDIA_FILE_SIZE_BYTES)
  sizeBytes!: number;
}

export class MediaUploadUrlResponseDto {
  @ApiProperty({ type: String })
  bucket!: string;

  @ApiProperty({ type: String })
  storagePath!: string;

  @ApiProperty({ type: String })
  uploadUrl!: string;

  @ApiProperty({ type: String })
  token!: string;

  @ApiProperty({ type: String })
  publicUrl!: string;
}

/**
 * Payload for registering an uploaded media asset on a product.
 */
export class RegisterMediaDto {
  @ApiProperty({
    example:
      'stores/40000000-0000-4000-8000-000000000001/products/60000000-0000-4000-8000-000000000001/img.webp',
    maxLength: 512,
  })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  storagePath!: string;

  @ApiPropertyOptional({ example: 'Front view of ceramic mug', maxLength: 255 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(255)
  altText?: string;

  @ApiProperty({ enum: ALLOWED_MIME_LIST, example: 'image/webp' })
  @IsString()
  @IsIn(ALLOWED_MIME_LIST)
  mimeType!: (typeof ALLOWED_MIME_LIST)[number];

  @ApiProperty({ minimum: 1, maximum: MAX_MEDIA_FILE_SIZE_BYTES, example: 245760 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_MEDIA_FILE_SIZE_BYTES)
  sizeBytes!: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 10000, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000)
  sortOrder?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

/**
 * Payload for updating product media metadata or primary flag.
 */
export class UpdateMediaDto {
  @ApiPropertyOptional({ nullable: true, maxLength: 255 })
  @IsOptional()
  @ValidateIf((_, val) => val !== null)
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(255)
  altText?: string | null;

  @ApiPropertyOptional({ minimum: 0, maximum: 10000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000)
  sortOrder?: number;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

/**
 * Payload for atomically reordering a product's media items.
 */
export class ReorderMediaDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  mediaIds!: string[];
}
