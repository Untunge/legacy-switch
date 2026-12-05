import { Hono } from 'hono';
import { setCookie, deleteCookie } from 'hono/cookie';
import { signup, login } from '../services/auth-service.js';
import { signupSchema, loginSchema } from '../types/schemas.js';
import { getValidatedBody } from '../middleware/validate.js';
import { AppError, ErrorCodes } from '../types/errors.js';
import { rateLimitLogin, rateLimitSignup } from '../middleware/rate-limiter.js';
import { authMiddleware } from '../middleware/auth-middleware.js';
import { hashIP } from '../lib/crypto-utils.js';
import logger from '../lib/logger.js';

const router = new Hono();

/**
 * Task 9: POST /auth/signup
 */
router.post('/signup', rateLimitSignup(), async (c) => {
  try {
    const { email, password } = await getValidatedBody(c, signupSchema);

    const ip = c.req.header('x-forwarded-for') || '127.0.0.1';
    const ipHash = hashIP(ip);

    const result = await signup(email, password, ipHash);

    // Set httpOnly cookie
    setCookie(c, 'session', result.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'Strict',
      maxAge: 24 * 60 * 60, // 24 hours
    });

    return c.json({
      success: true,
      data: {
        userId: result.userId,
        email: result.email,
      },
    });
  } catch (err) {
    if (err instanceof AppError) {
      return c.json(err.toJSON(), err.statusCode);
    }

    logger.error(err, 'Signup error');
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
 * Task 10: POST /auth/login
 */
router.post('/login', rateLimitLogin(), async (c) => {
  try {
    const { email, password } = await getValidatedBody(c, loginSchema);

    const ip = c.req.header('x-forwarded-for') || '127.0.0.1';
    const ipHash = hashIP(ip);

    const result = await login(email, password, ipHash);

    // Set httpOnly cookie
    setCookie(c, 'session', result.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'Strict',
      maxAge: 24 * 60 * 60, // 24 hours
    });

    return c.json({
      success: true,
      data: {
        userId: result.userId,
        email: result.email,
      },
    });
  } catch (err) {
    if (err instanceof AppError) {
      return c.json(err.toJSON(), err.statusCode);
    }

    logger.error(err, 'Login error');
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
 * Task 11: GET /auth/session
 * Validate current session
 */
router.get('/session', authMiddleware, async (c) => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const userId = (c as any).get('userId') as string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const email = (c as any).get('email') as string;

    return c.json({
      success: true,
      data: {
        userId,
        email,
      },
    });
  } catch (err) {
    if (err instanceof AppError) {
      return c.json(err.toJSON(), err.statusCode);
    }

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
 * POST /auth/logout
 */
router.post('/logout', async (c) => {
  deleteCookie(c, 'session');
  return c.json({ success: true });
});

export default router;
