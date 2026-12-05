import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from './api';
import { ApiError } from './errors';

describe('apiFetch retry behaviour (Task 66)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('retries an idempotent GET after a network failure', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const pending = apiFetch('/capsules');
    await vi.advanceTimersByTimeAsync(500);
    await expect(pending).resolves.toMatchObject({ status: 200 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry a POST whose response may have been lost', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('offline'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      apiFetch('/capsules', { method: 'POST', body: '{}' })
    ).rejects.toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('surfaces 4xx as ApiError with the backend code and message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            code: 'RATE_LIMIT_EXCEEDED',
            message: 'Slow down',
          }),
          { status: 429, headers: { 'content-type': 'application/json' } }
        )
      )
    );

    const err = await apiFetch('/auth/login', { method: 'POST' }).catch(
      (e) => e
    );
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(err.message).toBe('Slow down');
    expect(err.status).toBe(429);
  });
});
