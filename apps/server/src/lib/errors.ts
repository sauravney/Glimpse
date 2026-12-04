import type { ApiErrorBody, ErrorCode } from '@glimpse/shared';

export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: ErrorCode,
    message: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }

  toBody(): ApiErrorBody {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.retryAfterMs !== undefined && { retryAfterMs: this.retryAfterMs }),
      },
    };
  }
}
