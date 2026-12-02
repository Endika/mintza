import { describe, expect, it } from 'vitest';
import { TemperatureScore } from '../../../src/domain/temperature/value-objects/TemperatureScore';

describe('TemperatureScore', () => {
  it('rejects NaN', () => {
    expect(() => TemperatureScore.of(Number.NaN)).toThrow();
  });

  it.each([
    [19.9, 'very_negative'],
    [20, 'negative'],
    [40, 'neutral'],
    [60, 'positive'],
    [80, 'very_positive'],
  ])('value %d maps to band %s', (value, band) => {
    expect(TemperatureScore.of(value).band()).toBe(band);
  });
});
