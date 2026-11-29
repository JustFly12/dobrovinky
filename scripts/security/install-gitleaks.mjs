import { createHash } from 'node:crypto';
import { createWriteStream, mkdtempSync, mkdirSync, readFileSync, rmSync, chmodSync, renameSync } from 'node:fs';
import { get } from 'node:https';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const version = '8.30.1';
const checksums = { 'darwin_arm64': 'b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5', 'linux_x64': '551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb' };
const platform = `${process.platform}_${process.arch}`;
if (!checksums[platform]) throw new Error(`Unsupported platform: ${platform}`);
const tools = join(root, '.local/tools');
mkdirSync(tools, { recursive: true });
const temp = mkdtempSync(join(tools, '.install-'));
const archive = join(temp, 'release.tar.gz');
const asset = `gitleaks_${version}_${platform}.tar.gz`;
function download(url, redirects = 0) {
  if (redirects > 5) throw new Error('Too many redirects');
  return new Promise((resolvePromise, reject) => get(url, { signal: AbortSignal.timeout(30_000) }, (response) => {
    if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
      response.resume();
      const next = new URL(response.headers.location, url);
      if (next.protocol !== 'https:') return reject(new Error('HTTPS required'));
      return resolvePromise(download(next, redirects + 1));
    }
    if (response.statusCode !== 200) { response.resume(); return reject(new Error(`Download failed: ${response.statusCode}`)); }
    let bytes = 0;
    const limit = new Transform({ transform(chunk, encoding, callback) {
      bytes += chunk.length;
      callback(bytes > 32 * 1024 * 1024 ? new Error('Release archive exceeds 32 MiB') : null, chunk);
    } });
    resolvePromise(pipeline(response, limit, createWriteStream(archive)));
  }).on('error', reject));
}
try {
  await download(`https://github.com/gitleaks/gitleaks/releases/download/v${version}/${asset}`);
  const digest = createHash('sha256').update(readFileSync(archive)).digest('hex');
  if (digest !== checksums[platform]) throw new Error('Release archive SHA-256 mismatch');
  execFileSync('tar', ['-xzf', archive, '-C', temp, 'gitleaks']);
  chmodSync(join(temp, 'gitleaks'), 0o755);
  renameSync(join(temp, 'gitleaks'), join(tools, 'gitleaks'));
  console.log(`Installed verified Gitleaks ${version} locally.`);
} finally { rmSync(temp, { recursive: true, force: true }); }
