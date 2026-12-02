import { describe, expect, it } from 'vitest';
import { HallucinationFilter } from '../../../src/domain/transcription/services/HallucinationFilter';

describe('HallucinationFilter', () => {
  const filter = new HallucinationFilter();

  it.each([
    'Subtítulos realizados por la comunidad de Amara.org',
    'Subtitles by the Amara.org community',
    '¡Gracias por ver el vídeo!',
    'Thanks   for   watching, everyone',
    'THANKS FOR WATCHING',
    'Música',
    '[Music]',
    'Aplausos',
    '(Applause)',
  ])('removes the hallucination %j', (line) => {
    expect(filter.clean(line)).toBe('');
  });

  it('keeps the line breaks of real speech and drops blank lines', () => {
    expect(filter.clean('  one  \n\n two\nMusic\n')).toBe('one  \n two');
  });

  it('keeps real speech that merely mentions a blocklisted common word', () => {
    expect(filter.clean('The background music was too loud.')).toBe(
      'The background music was too loud.',
    );
  });
});
