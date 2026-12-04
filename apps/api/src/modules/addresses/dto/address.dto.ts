import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateAddressDto {
  @ApiPropertyOptional({ example: 'Home', maxLength: 40 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(40)
  label?: string | null;

  @ApiProperty({ example: 'Ananya Rao', minLength: 2, maxLength: 100 })
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  recipientName!: string;

  @ApiPropertyOptional({ example: '+91 9876543210', maxLength: 24 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(24)
  phone?: string | null;

  @ApiProperty({ example: '42 Indiranagar 12th Main', minLength: 3, maxLength: 160 })
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  line1!: string;

  @ApiPropertyOptional({ example: 'Near Metro Station', maxLength: 160 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(160)
  line2?: string | null;

  @ApiProperty({ example: 'Bengaluru', minLength: 2, maxLength: 80 })
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  city!: string;

  @ApiProperty({ example: 'Karnataka', minLength: 2, maxLength: 80 })
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  state!: string;

  @ApiProperty({ example: '560038', minLength: 3, maxLength: 20 })
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(20)
  postalCode!: string;

  @ApiPropertyOptional({ example: 'IN', default: 'IN' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Length(2, 2)
  @Matches(/^[A-Z]{2}$/, { message: 'countryCode must be a 2-letter uppercase ISO country code' })
  countryCode?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class UpdateAddressDto {
  @ApiPropertyOptional({ example: 'Office', maxLength: 40 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(40)
  label?: string | null;

  @ApiPropertyOptional({ example: 'Ananya Rao', minLength: 2, maxLength: 100 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  recipientName?: string;

  @ApiPropertyOptional({ example: '+91 9876543210', maxLength: 24 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(24)
  phone?: string | null;

  @ApiPropertyOptional({ example: '42 Indiranagar 12th Main', minLength: 3, maxLength: 160 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  line1?: string;

  @ApiPropertyOptional({ example: 'Floor 3', maxLength: 160 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(160)
  line2?: string | null;

  @ApiPropertyOptional({ example: 'Bengaluru', minLength: 2, maxLength: 80 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  city?: string;

  @ApiPropertyOptional({ example: 'Karnataka', minLength: 2, maxLength: 80 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  state?: string;

  @ApiPropertyOptional({ example: '560038', minLength: 3, maxLength: 20 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MinLength(3)
  @MaxLength(20)
  postalCode?: string;

  @ApiPropertyOptional({ example: 'IN' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Length(2, 2)
  @Matches(/^[A-Z]{2}$/, { message: 'countryCode must be a 2-letter uppercase ISO country code' })
  countryCode?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class UserAddressResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  userId!: string;

  @ApiPropertyOptional({ nullable: true })
  label!: string | null;

  @ApiProperty()
  recipientName!: string;

  @ApiPropertyOptional({ nullable: true })
  phone!: string | null;

  @ApiProperty()
  line1!: string;

  @ApiPropertyOptional({ nullable: true })
  line2!: string | null;

  @ApiProperty()
  city!: string;

  @ApiProperty()
  state!: string;

  @ApiProperty()
  postalCode!: string;

  @ApiProperty()
  countryCode!: string;

  @ApiProperty()
  isDefault!: boolean;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;
}
