import { describe, expect, it } from 'vitest';
import { providerError } from '../../src/infrastructure/providerError';

describe('providerError', () => {
  it('carries the code, reason, message and cause, with no attempts', () => {
    const cause = new Error('root');
    const error = providerError('NETWORK_ERROR', 'network', 'down', cause);
    expect([error.code, error.reason, error.message]).toEqual(['NETWORK_ERROR', 'network', 'down']);
    expect(error.cause).toBe(cause);
    expect(error.attempts).toEqual([]);
  });

  it('has no cause unless given one', () => {
    expect(providerError('UNKNOWN', 'unknown', 'x').cause).toBeUndefined();
  });
});
