import { afterEach, describe, expect, it, vi } from 'vitest';
import { Language } from '../../../src/domain/language/value-objects/Language';
import { Meeting, defaultMeetingTitle } from '../../../src/domain/meeting/entities/Meeting';
import { Template } from '../../../src/domain/meeting/value-objects/Template';
import { MeetingId } from '../../../src/domain/meeting/value-objects/MeetingId';
import { Money } from '../../../src/domain/tokens/value-objects/Money';
import { Summary } from '../../../src/domain/summary/entities/Summary';
import { TemperatureScore } from '../../../src/domain/temperature/value-objects/TemperatureScore';
import { TokenCount } from '../../../src/domain/tokens/value-objects/TokenCount';
import { TranscriptSegment } from '../../../src/domain/transcription/entities/TranscriptSegment';
import { TranscriptText } from '../../../src/domain/transcription/value-objects/TranscriptText';

const buildMeeting = (now = new Date('2026-05-21T10:00:00Z')): Meeting =>
  Meeting.start({ template: Template.generic(), language: Language.of('en'), now });

const buildSegment = (text: string, startMs = 0): TranscriptSegment =>
  new TranscriptSegment({
    id: `${startMs}`,
    startMs,
    endMs: startMs + 30_000,
    text: TranscriptText.of(text),
    provider: 'whisper',
  });

const at = (time: string): Date => new Date(`2026-05-21T${time}:00Z`);

const restoreWith = (extra: { endedAt?: Date; pausedAt?: Date; totalPausedMs?: number }): Meeting =>
  Meeting.restore({
    id: MeetingId.generate(),
    title: 'Restored',
    template: Template.generic(),
    language: Language.of('en'),
    startedAt: at('10:00'),
    segments: [],
    summaries: new Map(),
    cost: Money.zero(),
    starred: false,
    tags: [],
    totalPausedMs: 0,
    ...extra,
  });

describe('Meeting', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('titles an unnamed meeting with its start in UTC', () => {
    expect(defaultMeetingTitle(at('10:07'))).toBe('Meeting 2026-05-21 10:07');
    expect(buildMeeting().title).toBe('Meeting 2026-05-21 10:00');
  });

  it('renames with the trimmed title', () => {
    const meeting = buildMeeting();
    meeting.rename('  Weekly sync ');
    expect(meeting.title).toBe('Weekly sync');
  });

  it('keeps the first end when finished twice', () => {
    const meeting = buildMeeting();
    meeting.finish(at('10:30'));
    meeting.finish(at('11:00'));
    expect(meeting.endedAt).toEqual(at('10:30'));
  });

  it('excludes paused time from the duration', () => {
    const meeting = buildMeeting();
    meeting.pause(at('10:10'));
    meeting.resume(at('10:15'));
    meeting.finish(at('10:30'));
    expect(meeting.durationMs).toBe(25 * 60_000);
  });

  it('counts a pause still open at finish up to the end', () => {
    const meeting = buildMeeting();
    meeting.pause(at('10:10'));
    meeting.finish(at('10:30'));
    expect(meeting.isPaused).toBe(false);
    expect(meeting.durationMs).toBe(10 * 60_000);
    expect(meeting.pausedMs).toBe(20 * 60_000);
  });

  it('stops the clock while paused', () => {
    vi.useFakeTimers();
    vi.setSystemTime(at('10:30'));
    const meeting = buildMeeting();
    meeting.pause(at('10:10'));
    expect(meeting.isPaused).toBe(true);
    expect(meeting.durationMs).toBe(10 * 60_000);
  });

  it('is not paused before any pause', () => {
    expect(buildMeeting().isPaused).toBe(false);
  });

  it('never subtracts a negative pause', () => {
    const meeting = buildMeeting();
    meeting.pause(at('10:20'));
    meeting.resume(at('10:10'));
    meeting.finish(at('10:30'));
    expect(meeting.durationMs).toBe(30 * 60_000);
  });

  it('keeps the first pause when paused again', () => {
    const meeting = buildMeeting();
    meeting.pause(at('10:10'));
    meeting.pause(at('10:20'));
    meeting.resume(at('10:30'));
    meeting.finish(at('10:40'));
    expect(meeting.durationMs).toBe(20 * 60_000);
  });

  it('ignores a pause after the meeting finished', () => {
    const meeting = buildMeeting();
    meeting.finish(at('10:30'));
    meeting.pause(at('10:20'));
    expect(meeting.durationMs).toBe(30 * 60_000);
  });

  it('ignores a resume when not paused', () => {
    const meeting = buildMeeting();
    meeting.resume(at('10:10'));
    meeting.finish(at('10:30'));
    expect(meeting.durationMs).toBe(30 * 60_000);
  });

  it('ignores a resume once finished', () => {
    const meeting = restoreWith({ endedAt: at('10:30'), pausedAt: at('10:10') });
    meeting.resume(at('10:20'));
    expect(meeting.durationMs).toBe(10 * 60_000);
  });

  it('is not paused once finished, whatever was stored', () => {
    expect(restoreWith({ endedAt: at('10:30'), pausedAt: at('10:10') }).isPaused).toBe(false);
  });

  it('starts unfinished with a generated title', () => {
    const meeting = buildMeeting();
    expect(meeting.isFinished).toBe(false);
    expect(meeting.title.length).toBeGreaterThan(0);
    expect(meeting.segments).toHaveLength(0);
  });

  it('rejects an empty title', () => {
    const meeting = buildMeeting();
    expect(() => meeting.rename('   ')).toThrow();
  });

  it('appends segments while recording', () => {
    const meeting = buildMeeting();
    meeting.appendSegment(buildSegment('hello'));
    meeting.appendSegment(buildSegment('world', 30_000));
    expect(meeting.segments).toHaveLength(2);
    expect(meeting.fullText().value).toBe('hello world');
  });

  it('refuses to append once finished', () => {
    const meeting = buildMeeting();
    meeting.finish(new Date('2026-05-21T10:01:00Z'));
    expect(() => meeting.appendSegment(buildSegment('late'))).toThrow();
  });

  it('rejects a finish date before the start', () => {
    const meeting = buildMeeting();
    expect(() => meeting.finish(new Date('2026-05-21T09:00:00Z'))).toThrow();
  });

  it('stores summaries indexed by kind', () => {
    const meeting = buildMeeting();
    meeting.setSummary(
      new Summary({
        kind: 'one_liner',
        content: 'short',
        tokensIn: TokenCount.zero(),
        tokensOut: TokenCount.zero(),
        provider: 'openai',
        generatedAt: new Date(),
      }),
    );
    expect(meeting.summaries.get('one_liner')?.content).toBe('short');
  });

  it('stores temperature as a value object', () => {
    const meeting = buildMeeting();
    meeting.setTemperature(TemperatureScore.of(75));
    expect(meeting.temperature?.band()).toBe('positive');
  });

  it('toggles star state', () => {
    const meeting = buildMeeting();
    expect(meeting.starred).toBe(false);
    meeting.toggleStar();
    expect(meeting.starred).toBe(true);
  });

  it('deduplicates tags and lowercases them', () => {
    const meeting = buildMeeting();
    meeting.addTag('Sprint');
    meeting.addTag('SPRINT');
    meeting.addTag('  ');
    expect(meeting.tags).toEqual(['sprint']);
  });
});
