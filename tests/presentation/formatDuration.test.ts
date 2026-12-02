import { describe, expect, it } from 'vitest';
import { formatDuration } from '../../src/presentation/util/formatDuration';

describe('formatDuration', () => {
  it('pads seconds under a minute count', () =>
    expect(formatDuration(65, 'en')).toBe('1 min 05 s'));
  it('drops the seconds on a whole minute', () =>
    expect(formatDuration(2520, 'en')).toBe('42 min'));
  it('never shows a negative or fractional duration', () => {
    expect(formatDuration(-3, 'en')).toBe('0 s');
    expect(formatDuration(59.9, 'en')).toBe('59 s');
  });
  it('does not group the thousands of a very long recording', () => {
    expect(formatDuration(1000 * 3600, 'en')).toBe('1000 h 00 min');
  });
});
