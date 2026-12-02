const normalize = (s: string): string => {
  // Stryker disable next-line MethodExpression: upper-casing folds the line and the blocklist alike
  const folded = s.toLowerCase();
  return folded
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

// Phrases Whisper emits on silence/non-speech (subtitle credits, sign-offs, music tags).
// Multi-word entries match anywhere in a line, so longer variants of one are redundant.
const BLOCKLIST = [
  'amara org',
  'gracias por ver',
  'thanks for watching',
  'musica',
  'music',
  'aplausos',
  'applause',
].map(normalize);

const matchesHallucination = (normalizedLine: string): boolean =>
  BLOCKLIST.some((b) => (b.includes(' ') ? normalizedLine.includes(b) : normalizedLine === b));

export class HallucinationFilter {
  clean(text: string): string {
    return text
      .split('\n')
      .filter((line) => {
        const n = normalize(line);
        if (n.length === 0) return false;
        return !matchesHallucination(n);
      })
      .join('\n')
      .trim();
  }
}
