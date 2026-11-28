import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('worker CLI', () => {
  it('exits successfully and identifies itself as a placeholder', () => {
    const output = execFileSync(process.execPath, ['worker/index.mjs'], { encoding: 'utf8' });
    expect(output).toContain('Worker zatím není implementován');
  });
});
