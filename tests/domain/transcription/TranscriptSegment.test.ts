import { describe, expect, it } from 'vitest';
import { TranscriptSegment } from '../../../src/domain/transcription/entities/TranscriptSegment';
import { TranscriptText } from '../../../src/domain/transcription/value-objects/TranscriptText';

const segment = (patch: {
  startMs?: number;
  endMs?: number;
  confidence?: number;
}): TranscriptSegment =>
  new TranscriptSegment({
    id: 's1',
    startMs: 1000,
    endMs: 2000,
    text: TranscriptText.of('hello'),
    provider: 'whisper',
    ...patch,
  });

describe('TranscriptSegment', () => {
  it('accepts an empty span but not one that ends before it starts', () => {
    expect(segment({ endMs: 1000 }).durationMs).toBe(0);
    expect(() => segment({ endMs: 999 })).toThrow('endMs must be >= startMs');
  });

  it.each([0, 0.5, 1])('keeps a confidence of %d', (confidence) => {
    expect(segment({ confidence }).confidence).toBe(confidence);
  });

  it.each([-0.01, 1.01])('rejects a confidence of %d', (confidence) => {
    expect(() => segment({ confidence })).toThrow('confidence must be in [0,1]');
  });

  it('has no confidence unless given one', () => {
    expect(segment({}).confidence).toBeUndefined();
  });
});
