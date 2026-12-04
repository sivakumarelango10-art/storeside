import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';

/**
 * Request body for updating non-physical inventory item settings (tracking & low-stock threshold).
 */
export class UpdateInventorySettingsDto {
  @ApiPropertyOptional({ type: Boolean, example: true })
  @IsOptional()
  @IsBoolean()
  trackInventory?: boolean;

  @ApiPropertyOptional({ type: Number, minimum: 0, example: 10 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000000)
  lowStockThreshold?: number;
}
