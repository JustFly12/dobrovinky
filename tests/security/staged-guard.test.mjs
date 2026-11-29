import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const guard = resolve('scripts/security/staged-guard.mjs');
test('guard blocks staged environment files but accepts sanitized examples and ignores unstaged private data', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dobrovinky-security-'));
  const run = (...args) => spawnSync(args[0], args.slice(1), { cwd: dir, encoding: 'utf8' });
  try {
    assert.equal(run('git', 'init', '-q').status, 0);
    writeFileSync(join(dir, '.env'), 'PRIVATE=unpublished\n');
    run('git', 'add', '-f', '.env');
    assert.notEqual(run('node', guard).status, 0);
    run('git', 'reset', '-q');
    writeFileSync(join(dir, '.env.example'), 'PUBLIC=placeholder\n');
    mkdirSync(join(dir, 'ops', 'sampling'), { recursive: true });
    writeFileSync(join(dir, 'ops', 'sampling', 'env.example'), 'PUBLIC=placeholder\n');
    run('git', 'add', '.env.example', 'ops/sampling/env.example');
    const result = run('node', guard);
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout + result.stderr, /unpublished/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('staged Gitleaks scan rejects a constructed fake token without printing it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dobrovinky-leak-'));
  const run = (...args) => spawnSync(args[0], args.slice(1), { cwd: dir, encoding: 'utf8' });
  const binary = resolve('.local/tools/gitleaks');
  const fake = ['gh', 'p_', 'aB3dE7gH9jK2mN4qR6sT8vW1xY5zC0fG2hJ'].join('');
  try {
    run('git', 'init', '-q');
    writeFileSync(join(dir, 'sample.txt'), `token=${fake}\n`);
    run('git', 'add', 'sample.txt');
    writeFileSync(join(dir, 'private-untracked.txt'), 'PRIVATE_UNSTAGED_SENTINEL\n');
    const result = run(binary, 'git', '--pre-commit', '--staged', '--redact=100', '--no-banner', dir);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout + result.stderr, new RegExp(fake));
    assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE_UNSTAGED_SENTINEL/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

 test('guard blocks unlisted environment templates and credential or dump paths', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dobrovinky-paths-'));
  const run = (...args) => spawnSync(args[0], args.slice(1), { cwd: dir, encoding: 'utf8' });
  try {
    run('git', 'init', '-q');
    for (const path of ['ops/.env.example', '.aws/config', '.ssh/config', '.azure/profile', '.config/gcloud/config', 'node.heapsnapshot', 'core.123', 'local-secrets.json']) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), 'placeholder');
      assert.equal(run('git', 'add', '-f', path).status, 0);
      assert.notEqual(run('node', guard).status, 0, path);
      run('git', 'reset', '-q');
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('tracked mode blocks a committed empty environment file after staged diff is empty', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dobrovinky-tracked-'));
  const run = (...args) => spawnSync(args[0], args.slice(1), { cwd: dir, encoding: 'utf8' });
  try {
    run('git', 'init', '-q');
    writeFileSync(join(dir, '.env'), '');
    run('git', 'add', '-f', '.env');
    assert.equal(run('git', '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture').status, 0);
    assert.equal(run('node', guard).status, 0);
    assert.notEqual(run('node', guard, '--tracked').status, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
