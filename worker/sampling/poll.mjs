import { robotsPolicy, parseFeed } from './core.mjs';
const AGENT = 'DobrovinkySampler';
const delays = new Map();
const last = new Map();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function valid(raw) {
  const u = new URL(raw);
  if (!['http:','https:'].includes(u.protocol) || u.username || u.password || /^(localhost|.*\.localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[|172\.(1[6-9]|2\d|3[01])\.)/i.test(u.hostname)) throw new Error('unsafe URL');
  return u;
}
async function request(url, headers, limit, fetcher, sleep) {
  const u = valid(url); const delay = delays.get(u.origin) || 0;
  await sleep(Math.max(0, (last.get(u.origin) || 0) + delay * 1000 - Date.now()));
  last.set(u.origin, Date.now());
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetcher(url,{headers:{'User-Agent':AGENT,...headers},redirect:'manual',signal:controller.signal});
    const parts = []; let size = 0;
    if (response.body) for await (const chunk of response.body) { size += chunk.length; if (size > limit) { controller.abort(); throw new Error('response too large'); } parts.push(chunk); }
    return {status:response.status,headers:response.headers,body:Buffer.concat(parts).toString('utf8')};
  } finally { clearTimeout(timer); }
}
export async function pollSource(source, state = {}, options = {}) {
  const fetcher = options.fetcher || fetch; const sleep = options.sleep || wait;
  const result = {source:source.id,language:source.language,status:'error',items:[]};
  try {
    let url = valid(source.feed_url);
    for (let redirects = 0; redirects <= 5; redirects++) {
      const robots = await request(new URL('/robots.txt',url).href, {}, 512000, fetcher, sleep);
      if (robots.status !== 200 || !/^\s*user-agent\s*:/im.test(robots.body)) { result.status = 'robots-unknown'; result.robotsHttp = robots.status; return result; }
      const policy = robotsPolicy(robots.body, AGENT, url.pathname + url.search); delays.set(url.origin, policy.delay);
      if (!policy.allowed) { result.status = 'robots-disallow'; return result; }
      const headers = {}; if (state.etag && state.url === url.href) headers['If-None-Match'] = state.etag; if (state.modified && state.url === url.href) headers['If-Modified-Since'] = state.modified;
      const response = await request(url.href, headers, 4_000_000, fetcher, sleep);
      result.http = response.status; result.url = url.href;
      if ([301,302,303,307,308].includes(response.status)) {
        const location = response.headers.get('location'); if (!location || redirects === 5) throw new Error('invalid or excessive redirect');
        const next = valid(new URL(location,url).href); if (url.protocol === 'https:' && next.protocol !== 'https:') throw new Error('HTTPS downgrade redirect'); url = next; continue;
      }
      if (response.status === 304) { result.status = 'not-modified'; return result; }
      if (response.status !== 200) { result.status = `http-${response.status}`; return result; }
      result.items = parseFeed(response.body,source.id); result.status = 'ok'; result.etag = response.headers.get('etag'); result.modified = response.headers.get('last-modified'); return result;
    }
  } catch (error) { result.status = 'error'; result.error = String(error.message || error); }
  return result;
}
