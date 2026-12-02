import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUrl, MaxLength } from 'class-validator';

/**
 * Optional profile fields accepted when syncing a verified Supabase Auth user.
 * User ID, email, and roles are never accepted from request bodies.
 */
export class SyncUserDto {
  @ApiPropertyOptional({ example: 'Gopi Krishnan', maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  fullName?: string;

  @ApiPropertyOptional({ example: 'https://cdn.storeside.app/avatars/gopi.png', maxLength: 512 })
  @IsOptional()
  @IsUrl({ protocols: ['https', 'http'], require_protocol: true })
  @MaxLength(512)
  avatarUrl?: string;
}
