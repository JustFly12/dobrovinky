import { execFileSync } from 'node:child_process';

const mode = process.argv.slice(2);
if (mode.length && (mode.length !== 1 || mode[0] !== '--tracked')) throw new Error('Use --tracked or no arguments');
const args = mode.length ? ['ls-files', '-z'] : ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'];
const paths = execFileSync('git', args, { encoding: 'utf8' }).split('\0').filter(Boolean);
const permitted = new Set(['.env.example', 'ops/sampling/env.example']);
const forbidden = paths.filter((path) => {
  if (permitted.has(path)) return false;
  const segments = path.toLowerCase().split('/');
  const name = segments.at(-1);
  return segments.some((part, i) => part === '.config' && segments[i + 1] === 'gcloud') || segments.some((part) => ['.aws', '.ssh', '.azure', '.local', 'reference-captures', 'node_modules', '.next', 'out', 'build', 'dist', 'coverage', 'playwright-report', 'test-results'].includes(part)) ||
    /^\.env(?:\.|$)/.test(name) || /(?:^|\.)env(?:\.|$)/.test(name) ||
    /\.(?:pem|key|p12|pfx|p8|keystore|jks|sqlite|sqlite3|db)(?:[-.].*)?$/.test(name) ||
    /\.(?:log)(?:\..*)?$/.test(name) || /\.(?:bak|backup|old|orig|swp|zip|tar|gz|tgz|bz2|xz|7z|rar)$/.test(name) ||
    /^(?:core(?:\.\d+)?|.*\.(?:heapsnapshot|heapdump|dmp|mdmp|crash))$/.test(name) || /^(?:local[-_.]?secrets?|secrets?[-_.]?local)(?:\..*)?$/.test(name) || /\.local\.(?:json|ya?ml)$/.test(name) || /^(?:credentials|secrets)\.(?:json|ya?ml)$/.test(name) ||
    /^(?:id_rsa|id_dsa|id_ecdsa|id_ed25519)(?:\.pub)?$/.test(name);
});
if (forbidden.length) {
  console.error('Blocked sensitive or generated paths:\n' + forbidden.map((p) => `  ${JSON.stringify(p)}`).join('\n'));
  process.exitCode = 1;
}
