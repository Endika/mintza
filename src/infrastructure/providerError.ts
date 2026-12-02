import { AppError, type AppErrorCode, type ErrorReason } from '../shared/errors/AppError';

/** A failure of one provider call; the attempts list is only for a chain to fill. */
export const providerError = (
  code: AppErrorCode,
  reason: ErrorReason,
  message: string,
  cause?: unknown,
): AppError => new AppError(code, message, cause, [], reason);
