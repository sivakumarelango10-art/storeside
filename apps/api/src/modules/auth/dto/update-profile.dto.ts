import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUrl, MaxLength } from 'class-validator';

/**
 * Allowed self-service profile fields on `PATCH /api/v1/auth/me`.
 */
export class UpdateProfileDto {
  @ApiPropertyOptional({ example: 'Gopi Krishnan', maxLength: 120, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  fullName?: string | null;

  @ApiPropertyOptional({
    example: 'https://cdn.storeside.app/avatars/gopi.png',
    maxLength: 512,
    nullable: true,
  })
  @IsOptional()
  @IsUrl({ protocols: ['https', 'http'], require_protocol: true })
  @MaxLength(512)
  avatarUrl?: string | null;
}
