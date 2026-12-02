import { describe, expect, it } from 'vitest';
import { Translator } from '../../src/presentation/i18n/Translator';

describe('Translator', () => {
  it('fills named placeholders', () => {
    const t = new Translator('en');
    expect(t.t('home.summaries_result', { ok: 7, failed: 1 })).toBe('7 ready · 1 failed');
  });
  it('speaks Euskara for the same key', () => {
    const t = new Translator('eu');
    expect(t.t('home.summaries_result', { ok: 7, failed: 1 })).toBe('7 prest · 1 hutsegite');
  });
  it('names the transcription model OpenAI runs now in every language', () => {
    for (const language of ['en', 'es', 'eu'] as const) {
      const helper = new Translator(language).t('settings.use_openai');
      expect(helper).toContain('GPT Transcribe');
      expect(helper).not.toContain('Whisper');
    }
  });
  it('speaks English until told otherwise', () => {
    const t = new Translator();
    expect(t.language).toBe('en');
    t.setLanguage('es');
    expect(t.language).toBe('es');
    expect(t.t('home.summaries_result', { ok: 1, failed: 0 })).toBe('1 listos · 0 fallidos');
  });
  it('leaves placeholders alone without values, and unknown ones in place', () => {
    const t = new Translator('en');
    expect(t.t('home.summaries_result')).toBe('{ok} ready · {failed} failed');
    expect(t.t('home.summaries_result', { ok: 7 })).toBe('7 ready · {failed} failed');
    expect(t.t('home.summaries_result', { ok: 7, failed: 1, constructor: 'x' })).toBe(
      '7 ready · 1 failed',
    );
  });
});
