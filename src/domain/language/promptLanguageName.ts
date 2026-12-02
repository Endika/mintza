import type { Language, LanguageCode } from './value-objects/Language';

const PROMPT_NAMES: Record<LanguageCode, string> = {
  es: 'Spanish',
  en: 'English',
  eu: 'Basque (Euskara)',
};

/** How a prompt names the language the model must write in. */
export function promptLanguageName(language: Language): string {
  return PROMPT_NAMES[language.code];
}
