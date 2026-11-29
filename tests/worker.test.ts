import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('worker CLI', () => {
  it('prints local ingestion commands without starting a worker', () => {
    const output = execFileSync(process.execPath, ['worker/index.mjs'], { encoding: 'utf8' });
    expect(output).toContain('ingestion-seed|ingestion-tick');
  });
});
