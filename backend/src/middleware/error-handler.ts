import { Context } from 'hono';
import { ZodError } from 'zod';
import { AppError, ErrorCodes } from '../types/index.js';
import logger from '../lib/logger.js';

/**
 * Error handling middleware
 * Design.md: Error Handling section
 */

export async function errorHandler(err: unknown, c: Context) {
  // Defense-in-depth: any ZodError that escapes a route maps to the
  // standard validation error response, never a 500.
  if (err instanceof ZodError) {
    return c.json(
      {
        code: ErrorCodes.VALIDATION_ERROR,
        message: 'Validation failed',
        details: { fields: err.flatten().fieldErrors },
      },
      400
    );
  }

  // Log the error
  if (err instanceof AppError) {
    logger.warn(
      { code: err.code, statusCode: err.statusCode },
      `Application error: ${err.message}`
    );
    return c.json(err.toJSON(), err.statusCode);
  }

  if (err instanceof Error) {
    logger.error({ error: err.message }, 'Unhandled error');
    return c.json(
      {
        code: ErrorCodes.INTERNAL_SERVER_ERROR,
        message: 'An internal error occurred',
      },
      500
    );
  }

  logger.error('Unknown error type');
  return c.json(
    {
      code: ErrorCodes.INTERNAL_SERVER_ERROR,
      message: 'An internal error occurred',
    },
    500
  );
}

/**
 * Validation error helper
 */
export function validationError(details: Record<string, unknown>) {
  return new AppError(
    ErrorCodes.VALIDATION_ERROR,
    'Validation failed',
    400,
    details
  );
}
