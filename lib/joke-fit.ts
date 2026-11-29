import rules from './joke-fit-rules.json';

export type JokeFitResult =
  | { fits: true; reason: 'fits'; lines: number }
  | { fits: false; reason: 'invalid-input' | 'too-many-characters' | 'malformed-whitespace' | 'unsupported-glyph' | 'word-too-long' | 'word-too-wide' | 'too-many-lines' };

/** Validate the original text against the calibrated minimum-width card. */
export function validateJokeFit(value: unknown): JokeFitResult {
  if (typeof value !== 'string' || value.length === 0) return { fits: false, reason: 'invalid-input' };
  const characters = Array.from(value);
  if (characters.length > rules.max_characters) return { fits: false, reason: 'too-many-characters' };
  if (/\s/u.test(value.replaceAll(' ', '')) || value.startsWith(' ') || value.endsWith(' ') || value.includes('  ')) {
    return { fits: false, reason: 'malformed-whitespace' };
  }
  const widths: Record<string, number> = rules.advance_width_px;
  if (characters.some(character => !Object.hasOwn(widths, character))) return { fits: false, reason: 'unsupported-glyph' };

  let lines = 1;
  let lineWidth = 0;
  for (const word of value.split(' ')) {
    const letters = Array.from(word);
    if (letters.length > rules.max_word_characters) return { fits: false, reason: 'word-too-long' };
    const wordWidth = letters.reduce((sum, character) => sum + widths[character], 0);
    if (wordWidth > rules.text_width_px) return { fits: false, reason: 'word-too-wide' };
    if (lineWidth && lineWidth + widths[' '] + wordWidth > rules.text_width_px) {
      lines++;
      lineWidth = wordWidth;
    } else {
      lineWidth += (lineWidth ? widths[' '] : 0) + wordWidth;
    }
  }
  if (lines > rules.max_lines) return { fits: false, reason: 'too-many-lines' };
  return { fits: true, reason: 'fits', lines };
}
