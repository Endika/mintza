import { describe, expect, it } from 'vitest';
import { storageError } from '../../../src/infrastructure/persistence/storageError';

describe('storageError', () => {
  it('says the storage is full when the quota is exceeded', () => {
    const cause = new DOMException('full', 'QuotaExceededError');
    const error = storageError('Failed to save', cause);
    expect([error.code, error.reason, error.message]).toEqual([
      'STORAGE_FAILED',
      'storage_full',
      'Failed to save',
    ]);
    expect(error.cause).toBe(cause);
    expect(error.attempts).toEqual([]);
  });

  it.each([
    ['another DOMException', new DOMException('x', 'SecurityError')],
    ['a plain error', new Error('x')],
    [
      'an error merely named QuotaExceededError',
      Object.assign(new Error('x'), { name: 'QuotaExceededError' }),
    ],
    ['something that is not an error', 'x'],
  ])('says the storage is unavailable for %s', (_label, cause) => {
    expect(storageError('Failed to save', cause).reason).toBe('storage_unavailable');
  });
});
