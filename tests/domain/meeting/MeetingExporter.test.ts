import { describe, expect, it } from 'vitest';
import { Language } from '../../../src/domain/language/value-objects/Language';
import { Meeting } from '../../../src/domain/meeting/entities/Meeting';
import { MeetingExporter } from '../../../src/domain/meeting/services/MeetingExporter';
import { Template } from '../../../src/domain/meeting/value-objects/Template';
import { Summary } from '../../../src/domain/summary/entities/Summary';
import type { SummaryKind } from '../../../src/domain/summary/value-objects/SummaryKind';
import { TemperatureScore } from '../../../src/domain/temperature/value-objects/TemperatureScore';
import { TokenCount } from '../../../src/domain/tokens/value-objects/TokenCount';
import { TranscriptSegment } from '../../../src/domain/transcription/entities/TranscriptSegment';
import { TranscriptText } from '../../../src/domain/transcription/value-objects/TranscriptText';

const segment = (id: string, startMs: number, text: string): TranscriptSegment =>
  new TranscriptSegment({
    id,
    startMs,
    endMs: startMs + 1000,
    text: TranscriptText.of(text),
    provider: 'whisper',
  });

const summary = (kind: SummaryKind, content: string): Summary =>
  new Summary({
    kind,
    content,
    tokensIn: TokenCount.of(20),
    tokensOut: TokenCount.of(5),
    provider: 'openai',
    generatedAt: new Date('2026-05-21T10:00:10Z'),
  });

const buildMeeting = (extra: readonly TranscriptSegment[] = []): Meeting => {
  const meeting = Meeting.start({
    template: Template.generic(),
    language: Language.of('en'),
    title: 'Q1 review',
    now: new Date('2026-05-21T10:00:00Z'),
  });
  meeting.appendSegment(segment('s1', 0, 'Hello world.'));
  meeting.appendSegment(segment('s2', 3_725_000, 'hello, "world"'));
  extra.forEach((s) => meeting.appendSegment(s));
  meeting.setSummary(summary('one_liner', 'A short meeting.'));
  meeting.setSummary(summary('bullet_points', '- first'));
  meeting.finish(new Date('2026-05-21T11:01:05Z'));
  return meeting;
};

describe('MeetingExporter', () => {
  const exporter = new MeetingExporter();

  it('writes markdown with metadata, featured summaries in order and a timestamped transcript', () => {
    const meeting = buildMeeting();
    meeting.setTemperature(TemperatureScore.of(75));
    const file = exporter.export(meeting, 'markdown');
    expect(file.filename).toBe('q1-review.md');
    expect(file.mimeType).toBe('text/markdown;charset=utf-8');
    expect(file.content).toBe(
      [
        '# Q1 review',
        '',
        '- Date: 2026-05-21T10:00:00.000Z',
        '- Duration: 01:01:05',
        '- Template: generic',
        '- Language: en',
        '- Sentiment score: 75',
        '',
        '## Summaries',
        '',
        '### Bullet Points',
        '',
        '- first',
        '',
        '### One Liner',
        '',
        'A short meeting.',
        '',
        '## Transcript',
        '',
        '- _[00:00:00]_ Hello world.',
        '- _[01:02:05]_ hello, "world"',
      ].join('\n'),
    );
  });

  it('leaves the sentiment line out of the markdown without a score', () => {
    expect(exporter.export(buildMeeting(), 'markdown').content).not.toContain('Sentiment');
  });

  it('writes plain text with a header and timestamped lines', () => {
    const file = exporter.export(buildMeeting(), 'txt');
    expect(file.mimeType).toBe('text/plain;charset=utf-8');
    expect(file.content).toBe(
      [
        'Q1 review',
        '2026-05-21T10:00:00.000Z',
        '01:01:05',
        '',
        '[00:00:00] Hello world.',
        '[01:02:05] hello, "world"',
      ].join('\n'),
    );
  });

  it('writes CSV with a header and escapes cells with commas, quotes or newlines', () => {
    const meeting = buildMeeting([
      segment('s3', 4_000_000, 'plain'),
      segment('s4', 5_000_000, 'two\nlines'),
    ]);
    const file = exporter.export(meeting, 'csv');
    expect(file.mimeType).toBe('text/csv;charset=utf-8');
    expect(file.content).toBe(
      [
        'startMs,endMs,provider,text',
        '0,1000,whisper,Hello world.',
        '3725000,3726000,whisper,"hello, ""world"""',
        '4000000,4001000,whisper,plain',
        '5000000,5001000,whisper,"two',
        'lines"',
      ].join('\n'),
    );
  });

  it('produces the lossless meeting transfer document as JSON', () => {
    const file = exporter.export(buildMeeting(), 'json');
    const parsed = JSON.parse(file.content) as {
      format: string;
      summaries: Record<string, { content: string }>;
    };
    expect(file.mimeType).toBe('application/json;charset=utf-8');
    expect(parsed.format).toBe('mintza-meeting');
    expect(parsed.summaries['one_liner']?.content).toBe('A short meeting.');
  });

  it('writes the title it is given into the Markdown and TXT contents and every file name', () => {
    const meeting = buildMeeting();
    const title = 'Reunión · 21 may, 12:00';
    const markdown = exporter.export(meeting, 'markdown', title);
    const txt = exporter.export(meeting, 'txt', title);
    expect(markdown.content.split('\n')[0]).toBe(`# ${title}`);
    expect(txt.content.split('\n')[0]).toBe(title);
    expect(markdown.content).not.toContain('Q1 review');
    expect(markdown.filename).toBe('reunion-21-may-12-00.md');
    expect(exporter.export(meeting, 'json', title).filename).toBe('reunion-21-may-12-00.json');
    expect(exporter.export(meeting, 'csv', title).filename).toBe('reunion-21-may-12-00.csv');
  });

  it('keeps file names free of characters file systems reject', () => {
    const file = exporter.export(buildMeeting(), 'txt', 'a/b\\c: "d" <e>|f?*');
    expect(file.filename).not.toMatch(/[\\/:*?"<>|]/);
    expect(file.filename).toBe('a-b-c-d-e-f.txt');
    expect(exporter.export(buildMeeting(), 'txt', '///').filename).toBe('meeting.txt');
  });
});
