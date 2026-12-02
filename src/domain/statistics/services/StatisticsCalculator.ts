import type { Meeting } from '../../meeting/entities/Meeting';
import type { TranscriptionProviderName } from '../../transcription/value-objects/TranscriptionProvider';
import type { KeywordFrequency, Statistics } from '../value-objects/Statistics';

/** Only words the token filter lets through (4+ letters) can be stopwords. */
export const STOPWORDS: ReadonlySet<string> = new Set([
  'with',
  'were',
  'been',
  'being',
  'they',
  'this',
  'that',
  'these',
  'those',
  'from',
  'have',
  'does',
  'will',
  'would',
  'should',
  'could',
  'might',
  'must',
  'then',
  'than',
  'into',
  'unos',
  'unas',
  'pero',
  'para',
  'fueron',
  'sido',
  'haber',
  'eres',
  'somos',
  'sois',
  'esto',
  'esta',
  'este',
  'estos',
  'estas',
  'aqui',
  'alli',
]);

export class StatisticsCalculator {
  calculate(meeting: Meeting): Statistics {
    const text = meeting.fullText().value;
    const durationMs = meeting.durationMs;
    const wordCount = meeting.fullText().wordCount();
    const wordsPerMinute = durationMs > 0 ? (wordCount * 60_000) / durationMs : 0;
    return {
      durationMs,
      wordCount,
      wordsPerMinute: Math.round(wordsPerMinute * 10) / 10,
      topKeywords: this.topKeywords(text, 5),
      providersUsed: this.providersUsed(meeting),
    };
  }

  private topKeywords(text: string, limit: number): readonly KeywordFrequency[] {
    const counts = new Map<string, number>();
    const tokens = text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .match(/[a-z0-9]{4,}/g);
    for (const token of tokens ?? []) {
      if (STOPWORDS.has(token)) continue;
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([term, count]) => ({ term, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);
  }

  private providersUsed(meeting: Meeting): readonly TranscriptionProviderName[] {
    const set = new Set<TranscriptionProviderName>();
    for (const segment of meeting.segments) set.add(segment.provider);
    return [...set];
  }
}
