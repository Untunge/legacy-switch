/**
 * Frontend error definitions (standard error format mirror).
 * The backend returns { code, message, details? } - ApiError keeps
 * the code so the UI can distinguish auth, validation, rate-limit
 * and network failures.
 */
export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number = 0
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
