import { describe, expect, it } from 'vitest';
import { defaultInstructionFor } from '../../../src/domain/summary/services/SummaryDefaults';
import { SUMMARY_KINDS } from '../../../src/domain/summary/value-objects/SummaryKind';

describe('defaultInstructionFor', () => {
  it('gives every summary kind its own non-empty instruction', () => {
    const instructions = SUMMARY_KINDS.map(defaultInstructionFor);
    expect(instructions.every((text) => text.trim().length > 0)).toBe(true);
    expect(new Set(instructions).size).toBe(SUMMARY_KINDS.length);
  });
});
