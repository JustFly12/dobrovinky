import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const binary = join(root, '.local/tools/gitleaks');
const mode = process.argv[2];
let temp;
try {
  let args;
  if (mode === 'history') args = ['git', '--redact=100', '--no-banner', root];
  else if (mode === 'staged') args = ['git', '--pre-commit', '--staged', '--redact=100', '--no-banner', root];
  else if (mode === 'snapshot') {
    temp = mkdtempSync(join(tmpdir(), 'dobrovinky-scan-'));
    const paths = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
    for (const path of paths) {
      const dest = join(temp, path);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, execFileSync('git', ['show', `:${path}`], { cwd: root, maxBuffer: 100 * 1024 * 1024 }));
    }
    args = ['dir', '--redact=100', '--no-banner', temp];
  } else throw new Error('Use history, staged or snapshot');
  const result = spawnSync(binary, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally { if (temp) rmSync(temp, { recursive: true, force: true }); }
