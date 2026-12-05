import { ApiError } from './errors';

const API_URL = import.meta.env.VITE_API_URL ?? '';

/**
 * Task 66: fetch wrapper with graceful network retry.
 *
 * Only idempotent GET/HEAD requests are retried (network failure or
 * 5xx, up to 3 attempts with 500ms/1s backoff). A POST whose
 * response was lost may already have reached the server, so
 * retrying it could duplicate a capsule, contact, or account; those
 * failures surface immediately with a helpful message instead.
 *
 * 4xx responses throw ApiError carrying the backend's standard
 * { code, message } format. A final 5xx response is returned so
 * callers can apply their own fallback.
 */

const MAX_ATTEMPTS = 3;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isIdempotent(init: RequestInit): boolean {
  const method = (init.method || 'GET').toUpperCase();
  return method === 'GET' || method === 'HEAD';
}

async function apiFetchAttempt(
  path: string,
  init: RequestInit,
  attempt: number
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      credentials: 'include',
      ...init,
    });
  } catch {
    if (isIdempotent(init) && attempt < MAX_ATTEMPTS) {
      await delay(500 * 2 ** (attempt - 1));
      return apiFetchAttempt(path, init, attempt + 1);
    }
    throw new ApiError(
      'NETWORK_ERROR',
      'Could not reach the server. Check your connection and try again.',
      0
    );
  }

  if (response.status >= 500 && isIdempotent(init) && attempt < MAX_ATTEMPTS) {
    await delay(500 * attempt);
    return apiFetchAttempt(path, init, attempt + 1);
  }

  if (!response.ok && response.status < 500) {
    let code = 'REQUEST_FAILED';
    let message = `Request failed (${response.status})`;
    try {
      const body = await response.json();
      code = body.code || code;
      message = body.message || message;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(code, message, response.status);
  }

  return response;
}

export async function apiFetch(
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  return apiFetchAttempt(path, init, 1);
}

export { API_URL };
