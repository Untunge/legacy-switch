import { Hono } from 'hono';
import {
  validateReleaseLink,
  confirmReleaseAccess,
} from '../services/release-service.js';
import {
  releasePreviewSchema,
  releaseConfirmSchema,
} from '../types/schemas.js';
import { getValidatedBody } from '../middleware/validate.js';
import { rateLimitRelease } from '../middleware/rate-limiter.js';
import { AppError, ErrorCodes } from '../types/errors.js';
import logger from '../lib/logger.js';

const router = new Hono();

/**
 * Task 17: POST /releases/:capsuleId/preview
 * Get capsule preview with passphrase verification
 */
router.post('/:capsuleId/preview', rateLimitRelease(), async (c) => {
  try {
    const capsuleId = c.req.param('capsuleId');
    const { token, passphrase } = await getValidatedBody(
      c,
      releasePreviewSchema
    );

    const capsule = await validateReleaseLink(capsuleId, token, passphrase);

    return c.json({
      success: true,
      data: capsule,
    });
  } catch (err) {
    if (err instanceof AppError) {
      return c.json(err.toJSON(), err.statusCode);
    }

    logger.error(err, 'Release preview error');
    return c.json(
      {
        code: ErrorCodes.INTERNAL_SERVER_ERROR,
        message: 'Internal server error',
      },
      500
    );
  }
});

/**
 * Task 18: POST /releases/:capsuleId/confirm
 * Mark release link as used (one-time use)
 */
router.post('/:capsuleId/confirm', rateLimitRelease(), async (c) => {
  try {
    const capsuleId = c.req.param('capsuleId');
    const { token } = await getValidatedBody(c, releaseConfirmSchema);

    await confirmReleaseAccess(capsuleId, token);

    return c.json({ success: true });
  } catch (err) {
    if (err instanceof AppError) {
      return c.json(err.toJSON(), err.statusCode);
    }

    logger.error(err, 'Release confirm error');
    return c.json(
      {
        code: ErrorCodes.INTERNAL_SERVER_ERROR,
        message: 'Internal server error',
      },
      500
    );
  }
});

export default router;
