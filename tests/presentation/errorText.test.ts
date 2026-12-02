import { describe, expect, it } from 'vitest';
import { errorLines, errorText, reasonText } from '../../src/presentation/i18n/errorText';
import { Translator } from '../../src/presentation/i18n/Translator';
import type { ErrorReason } from '../../src/shared/errors/AppError';

const REASONS: Record<ErrorReason, true> = {
  missing_key: true,
  missing_region: true,
  invalid_key: true,
  api_blocked: true,
  api_disabled: true,
  key_restricted: true,
  billing_disabled: true,
  network: true,
  no_speech: true,
  bad_response: true,
  refused: true,
  truncated: true,
  storage_full: true,
  storage_unavailable: true,
  builtin_readonly: true,
  id_collision: true,
  import_not_json: true,
  import_wrong_format: true,
  import_not_meeting: true,
  import_unsupported_version: true,
  import_empty: true,
  unknown: true,
};

const key = (k: string): string => k;

describe('reasonText', () => {
  it.each(Object.keys(REASONS))('asks for the text of %s', (reason) => {
    expect(reasonText(reason as ErrorReason, key)).toBe(`error.${reason}`);
  });

  it('asks for the unknown text when there is no reason', () => {
    expect(reasonText(undefined, key)).toBe('error.unknown');
  });
});

describe('errorLines', () => {
  it('gives one line per provider that was tried', () => {
    const lines = errorLines(
      {
        attempts: [
          { provider: 'Gemini', code: 'API_KEY_INVALID', message: 'x', reason: 'missing_key' },
          { provider: 'Claude', code: 'NETWORK_ERROR', message: 'y' },
        ],
      },
      key,
    );
    expect(lines).toEqual(['Gemini: error.missing_key', 'Claude: error.unknown']);
  });

  it('gives a single line for the error itself when nothing was tried', () => {
    expect(errorLines({ attempts: [], reason: 'network' }, key)).toEqual(['error.network']);
    expect(errorLines({ attempts: [] }, key)).toEqual(['error.unknown']);
  });
});

describe('errorText', () => {
  it('translates the reason with the translator it is given', () => {
    const translator = new Translator('es');
    expect(errorText({ reason: 'network' }, translator)).toBe(translator.t('error.network'));
  });
});
