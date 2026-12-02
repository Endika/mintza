import { TemperatureScore } from '../value-objects/TemperatureScore';

const SCORE_PATTERN = /Score:\s*(-?\d+(?:\.\d+)?)/i;

export class SentimentScoreParser {
  parse(content: string): TemperatureScore | null {
    const raw = Number(SCORE_PATTERN.exec(content)?.[1]);
    return Number.isFinite(raw) ? TemperatureScore.of(raw) : null;
  }
}
