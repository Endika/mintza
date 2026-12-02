import { describe, expect, it } from 'vitest';
import { SentimentScoreParser } from '../../../src/domain/temperature/services/SentimentScoreParser';

describe('SentimentScoreParser', () => {
  const parser = new SentimentScoreParser();

  it('returns null when the score is missing', () => {
    expect(parser.parse('Just a description without a score.')).toBeNull();
  });

  it('accepts decimal scores', () => {
    expect(parser.parse('Score: 42.5')?.value).toBe(42.5);
  });

  it('accepts a score written without a space', () => {
    expect(parser.parse('score:78')?.value).toBe(78);
  });
});
