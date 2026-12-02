import { describe, expect, it } from 'vitest';
import { definedProp } from '../../src/shared/definedProp';

describe('definedProp', () => {
  it.each([0, '', false, null, 'x', 7])('keeps %j under its key', (value) => {
    expect(definedProp('field', value)).toStrictEqual({ field: value });
  });

  it('leaves no key at all for undefined', () => {
    expect(definedProp('field', undefined)).toStrictEqual({});
    expect(Object.hasOwn({ ...definedProp('field', undefined) }, 'field')).toBe(false);
  });
});
