import type { Language, LanguageCode } from '../../domain/language/value-objects/Language';

const SPEECH_TAG: Record<LanguageCode, string> = {
  es: 'es-ES',
  en: 'en-US',
  eu: 'eu-ES',
};

export const speechLanguageTag = (language: Language): string => SPEECH_TAG[language.code];
