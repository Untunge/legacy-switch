import { Hono } from 'hono';
import { checkIn } from '../services/timer-service.js';
import { checkinSchema } from '../types/schemas.js';
import { getValidatedBody } from '../middleware/validate.js';
import { AppError, ErrorCodes } from '../types/errors.js';
import { authMiddleware } from '../middleware/auth-middleware.js';
import logger from '../lib/logger.js';

const router = new Hono();

// Check-in requires auth
router.use('*', authMiddleware);

/**
 * Task 14: POST /checkin
 */
router.post('/', async (c) => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const userId = (c as any).get('userId') as string;
    const { capsuleId } = await getValidatedBody(c, checkinSchema);

    const result = await checkIn(userId, capsuleId);

    return c.json({
      success: true,
      data: {
        nextReleaseAt: result.nextReleaseAt,
      },
    });
  } catch (err) {
    if (err instanceof AppError) {
      return c.json(err.toJSON(), err.statusCode);
    }

    logger.error(err, 'Check-in error');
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
