import type { Context } from 'hono';
import type { ZodTypeAny, z } from 'zod';
import { AppError, ErrorCodes } from '../types/errors.js';

/**
 * Input validation and sanitization (Task 51)
 * Design.md: Input validation — every request body is parsed as JSON and
 * validated against the Zod schemas in types/schemas.ts before any
 * business logic runs. Malformed JSON and schema violations both fail
 * with the standard error response format (HTTP 400).
 */

export async function getValidatedBody<T extends ZodTypeAny>(
  c: Context,
  schema: T
): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      'Request body must be valid JSON',
      400,
      { body: 'invalid JSON' }
    );
  }

  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Validation failed', 400, {
      fields: result.error.flatten().fieldErrors,
    });
  }

  return result.data;
}
