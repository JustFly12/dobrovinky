import { describe, expect, it } from 'vitest';
import { validateJokeFit } from '../lib/joke-fit';
import boundaries from '../fixtures/joke-calibration/typography.json';
import sourceFixtures from '../docs/research/joke-fixtures.json';

describe('validateJokeFit', () => {
  it.each(boundaries)('enforces calibration fixture: $label', ({ text, accept }) => {
    expect(validateJokeFit(text).fits).toBe(accept);
  });

  it.each(sourceFixtures.fixtures.map((fixture, index) => [index + 1, fixture.text] as const))('accepts unmodified source fixture %i', (_index, text) => {
    expect(validateJokeFit(text).fits).toBe(true);
  });

  it.each([undefined, null, 0, {}, [], ''])('rejects non-string or empty input %s', value => {
    expect(validateJokeFit(value).fits).toBe(false);
  });

  it.each([' a', 'a ', 'a  b', ' ', 'a\tb', 'a\rb', 'a\nb', 'a\u00a0b', 'e\u0301'])('rejects malformed whitespace or unsupported glyphs in %j', text => {
    expect(validateJokeFit(text).fits).toBe(false);
  });

  it('returns the line count for the accepted five-line boundary', () => {
    expect(validateJokeFit(boundaries[1].text)).toEqual({ fits: true, reason: 'fits', lines: 5 });
  });
});
