import { BadRequestException, ValidationError, ValidationPipe } from '@nestjs/common';
import { ERROR_CODES } from '../constants/error-codes';
import { ErrorDetailDto } from '../dto/api-response.dto';

function flattenValidationErrors(errors: ValidationError[], parentPath = ''): ErrorDetailDto[] {
  const details: ErrorDetailDto[] = [];

  for (const error of errors) {
    const field = parentPath ? `${parentPath}.${error.property}` : error.property;

    if (error.constraints) {
      for (const message of Object.values(error.constraints)) {
        details.push({ field, issue: message });
      }
    }

    if (error.children && error.children.length > 0) {
      details.push(...flattenValidationErrors(error.children, field));
    }
  }

  return details;
}

/**
 * Creates the global NestJS ValidationPipe enforcing strict DTO whitelisting and structured field errors.
 */
export function createGlobalValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: {
      enableImplicitConversion: false,
    },
    exceptionFactory: (errors: ValidationError[]) => {
      const details = flattenValidationErrors(errors);
      return new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed',
        details,
      });
    },
  });
}
