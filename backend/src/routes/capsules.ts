import { Hono } from 'hono';
import {
  createCapsule,
  getCapsule,
  listCapsules,
  updateCapsule,
  deleteCapsule,
} from '../services/capsule-service.js';
import { initializeTimer } from '../services/timer-service.js';
import { getAuditLog, verifyAuditChain } from '../services/audit-service.js';
import { createCapsuleSchema, updateCapsuleSchema } from '../types/schemas.js';
import { getValidatedBody } from '../middleware/validate.js';
import { AppError, ErrorCodes } from '../types/errors.js';
import { authMiddleware } from '../middleware/auth-middleware.js';
import logger from '../lib/logger.js';

const router = new Hono();

// All capsule routes require auth
router.use('*', authMiddleware);

/**
 * Task 13: POST /capsules (create)
 */
router.post('/', async (c) => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const userId = (c as any).get('userId') as string;
    const { title, encryptedContent, contentHash, interval } =
      await getValidatedBody(c, createCapsuleSchema);

    // Create capsule
    const capsule = await createCapsule(
      userId,
      title,
      encryptedContent,
      contentHash
    );

    // Initialize timer with the chosen interval (default: day)
    await initializeTimer(capsule.id, interval || 'day');

    return c.json(
      {
        success: true,
        data: capsule,
      },
      201
    );
  } catch (err) {
    if (err instanceof AppError) {
      return c.json(err.toJSON(), err.statusCode);
    }

    logger.error(err, 'Create capsule error');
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
 * Task 13: GET /capsules (list)
 */
router.get('/', async (c) => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const userId = (c as any).get('userId') as string;
    const capsules = await listCapsules(userId);

    return c.json({
      success: true,
      data: capsules,
    });
  } catch (err) {
    logger.error(err, 'List capsules error');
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
 * Task 13: GET /capsules/:id
 */
router.get('/:id', async (c) => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const userId = (c as any).get('userId') as string;
    const capsuleId = c.req.param('id');

    const capsule = await getCapsule(userId, capsuleId);

    return c.json({
      success: true,
      data: capsule,
    });
  } catch (err) {
    if (err instanceof AppError) {
      return c.json(err.toJSON(), err.statusCode);
    }

    logger.error(err, 'Get capsule error');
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
 * Task 13: PUT /capsules/:id (update)
 */
router.put('/:id', async (c) => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const userId = (c as any).get('userId') as string;
    const capsuleId = c.req.param('id');
    const updates = await getValidatedBody(c, updateCapsuleSchema);

    const capsule = await updateCapsule(userId, capsuleId, updates);

    return c.json({
      success: true,
      data: capsule,
    });
  } catch (err) {
    if (err instanceof AppError) {
      return c.json(err.toJSON(), err.statusCode);
    }

    logger.error(err, 'Update capsule error');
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
 * Task 13: DELETE /capsules/:id
 */
router.delete('/:id', async (c) => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const userId = (c as any).get('userId') as string;
    const capsuleId = c.req.param('id');

    await deleteCapsule(userId, capsuleId);

    return c.json({ success: true });
  } catch (err) {
    if (err instanceof AppError) {
      return c.json(err.toJSON(), err.statusCode);
    }

    logger.error(err, 'Delete capsule error');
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
 * Task 25: GET /capsules/:id/audit
 */
router.get('/:id/audit', async (c) => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const userId = (c as any).get('userId') as string;
    const capsuleId = c.req.param('id');

    // Verify ownership
    await getCapsule(userId, capsuleId);

    const auditLog = await getAuditLog(capsuleId);

    return c.json({
      success: true,
      data: auditLog,
    });
  } catch (err) {
    if (err instanceof AppError) {
      return c.json(err.toJSON(), err.statusCode);
    }

    logger.error(err, 'Get audit log error');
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
 * GET /capsules/:id/audit/verify
 * Recompute the global audit hash chain for this capsule's entries.
 */
router.get('/:id/audit/verify', async (c) => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const userId = (c as any).get('userId') as string;
    const capsuleId = c.req.param('id');

    await getCapsule(userId, capsuleId);
    const verification = await verifyAuditChain(capsuleId);

    return c.json({
      success: true,
      data: verification,
    });
  } catch (err) {
    if (err instanceof AppError) {
      return c.json(err.toJSON(), err.statusCode);
    }

    logger.error(err, 'Verify audit log error');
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
