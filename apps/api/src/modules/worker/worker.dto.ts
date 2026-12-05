import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID } from 'class-validator';

export class ProcessRefundTaskDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Outbox event UUID created at order cancellation commit time',
  })
  @IsUUID()
  outboxEventId!: string;

  @ApiPropertyOptional({
    example: 'demo.refund.complete',
    description: 'Expected outbox event type',
  })
  @IsOptional()
  @IsString()
  eventType?: string;
}
