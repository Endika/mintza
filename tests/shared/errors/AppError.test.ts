import { describe, expect, it } from 'vitest';
import { AppError } from '../../../src/shared/errors/AppError';

describe('AppError', () => {
  it('is an Error named after itself that carries no attempts by default', () => {
    const error = new AppError('UNKNOWN', 'boom');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('AppError');
    expect(error.attempts).toEqual([]);
  });
});
