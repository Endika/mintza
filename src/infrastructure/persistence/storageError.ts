import type { AppError } from '../../shared/errors/AppError';
import { providerError } from '../providerError';

const isQuotaExceeded = (cause: unknown): boolean =>
  cause instanceof DOMException && cause.name === 'QuotaExceededError';

export const storageError = (message: string, cause: unknown): AppError =>
  providerError(
    'STORAGE_FAILED',
    isQuotaExceeded(cause) ? 'storage_full' : 'storage_unavailable',
    message,
    cause,
  );
