import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { db } from '../db/index.js';
import { users } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import { env } from '../lib/env.js';
import { AppError, ErrorCodes } from '../types/errors.js';
import { generateId } from '../lib/crypto-utils.js';
import { logEvent } from './audit-service.js';
import logger from '../lib/logger.js';

/**
 * Authentication service
 * Design.md: User authentication, JWT, sessions
 */

export interface JWTPayload {
  userId: string;
  email: string;
  iat?: number;
  exp?: number;
}

/**
 * Task 9: User signup
 */
export async function signup(
  email: string,
  password: string,
  _ipHash: string
): Promise<{ userId: string; email: string; token: string }> {
  // Check if user exists
  const existing = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (existing.length > 0) {
    throw new AppError(
      ErrorCodes.AUTH_USER_EXISTS,
      'User with this email already exists',
      409
    );
  }

  // Hash password with bcrypt (12+ rounds)
  const passwordHash = await bcrypt.hash(password, 12);

  // Create user
  const userId = generateId();
  const createdAt = new Date();

  await db.insert(users).values({
    id: userId,
    email,
    passwordHash,
    createdAt,
  });

  // Log signup in audit log
  await logEvent({
    userId,
    action: 'login',
    resourceType: 'user',
    resourceId: userId,
    details: { type: 'signup' },
  });

  // Generate JWT token
  const token = generateJWT(userId, email);

  logger.info({ userId, email }, 'User signed up');

  return { userId, email, token };
}

/**
 * Task 10: User login
 */
export async function login(
  email: string,
  password: string,
  _ipHash: string
): Promise<{ userId: string; email: string; token: string }> {
  // Find user by email
  const userRow = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (userRow.length === 0) {
    // Generic error message to prevent email enumeration
    throw new AppError(
      ErrorCodes.AUTH_INVALID_CREDENTIALS,
      'Invalid email or password',
      401
    );
  }

  const user = userRow[0];

  // Verify password with constant-time comparison
  const passwordMatch = await bcrypt.compare(password, user.passwordHash);

  if (!passwordMatch) {
    throw new AppError(
      ErrorCodes.AUTH_INVALID_CREDENTIALS,
      'Invalid email or password',
      401
    );
  }

  // Log login in audit log
  await logEvent({
    userId: user.id,
    action: 'login',
    resourceType: 'user',
    resourceId: user.id,
  });

  // Generate JWT token
  const token = generateJWT(user.id, user.email);

  logger.info({ userId: user.id, email: user.email }, 'User logged in');

  return { userId: user.id, email: user.email, token };
}

/**
 * Task 11: JWT token generation and validation
 */
export function generateJWT(userId: string, email: string): string {
  const expiryHours = parseInt(env.JWT_EXPIRY.replace('h', ''), 10) || 24;
  const expirySeconds = expiryHours * 3600;

  return jwt.sign({ userId, email } as JWTPayload, env.JWT_SECRET, {
    expiresIn: expirySeconds,
  });
}

export function verifyJWT(token: string): JWTPayload {
  try {
    return jwt.verify(token, env.JWT_SECRET) as JWTPayload;
  } catch (err) {
    if (err instanceof Error && err.message === 'jwt expired') {
      throw new AppError(
        ErrorCodes.AUTH_TOKEN_EXPIRED,
        'Token has expired',
        401
      );
    }
    throw new AppError(ErrorCodes.AUTH_TOKEN_INVALID, 'Invalid token', 401);
  }
}

/**
 * Validate session and return user data
 */
export async function validateSession(
  token: string
): Promise<{ userId: string; email: string }> {
  const payload = verifyJWT(token);

  // Verify user still exists
  const userRow = await db
    .select()
    .from(users)
    .where(eq(users.id, payload.userId))
    .limit(1);

  if (userRow.length === 0) {
    throw new AppError(ErrorCodes.AUTH_USER_NOT_FOUND, 'User not found', 404);
  }

  return {
    userId: payload.userId,
    email: payload.email,
  };
}
