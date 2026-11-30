import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** The body of every error response (`ApiExceptionFilter`); controllers use it as the Swagger `type` of their error statuses. */
export class ApiErrorResponse {
  @ApiProperty({ example: 404 })
  statusCode!: number;

  @ApiProperty({ example: 'NotFoundException' })
  error!: string;

  @ApiProperty({ type: [String], example: ['TASK_NOT_FOUND'] })
  message!: string[];

  @ApiPropertyOptional({ type: 'array', items: {} })
  details?: unknown[];

  @ApiPropertyOptional({ example: '/tasks/550e8400-e29b-41d4-a716-446655440000' })
  path?: string;

  @ApiProperty({ example: '2026-01-01T00:00:00.000Z' })
  timestamp!: string;
}
