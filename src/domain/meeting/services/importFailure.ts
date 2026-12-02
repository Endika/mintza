import { AppError, type ErrorReason } from '../../../shared/errors/AppError';
import { err, type Result } from '../../../shared/result/Result';

export const importFailure = (
  reason: ErrorReason,
  message: string,
  cause?: unknown,
): Result<never, AppError> =>
  err(new AppError('CONFIG_INVALID', message, cause, undefined, reason));
