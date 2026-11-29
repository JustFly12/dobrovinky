import { test, expect } from 'vitest';
import { robotsPolicy, parseFeed, summarize } from '../../worker/sampling/core.mjs';

test('robots uses the most specific matching agent and path, with allow on a tie', () => {
  const rules = 'User-agent: *\nDisallow: /\nCrawl-delay: 10\n\nUser-agent: DobrovinkySampler\nDisallow: /private\nAllow: /private/public\nDisallow: /*.json$\nCrawl-delay: 3';
  expect(robotsPolicy(rules, 'DobrovinkySampler', '/private/public/a')).toEqual({ allowed: true, delay: 3 });
  expect(robotsPolicy(rules, 'DobrovinkySampler', '/private/a').allowed).toBe(false);
  expect(robotsPolicy(rules, 'DobrovinkySampler', '/x.json').allowed).toBe(false);
});

test('RSS and Atom metadata normalize fields and stable identifiers', () => {
  const rss = '<rss><channel><item><guid>abc</guid><title>Hello</title><link>https://example.org/a</link><pubDate>Sat, 28 Nov 2026 10:00:00 GMT</pubDate><description><![CDATA[Summary]]></description><category>Science</category><enclosure url="https://example.org/a.jpg" type="image/jpeg"/></item></channel></rss>';
  const atom = '<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>xyz</id><title>World</title><link href="https://example.org/b"/><updated>2026-11-28T11:00:00Z</updated><summary>Short</summary><category term="News"/></entry></feed>';
  const a = parseFeed(rss, 'source');
  expect(a[0]).toMatchObject({title:'Hello',link:'https://example.org/a',date:'2026-11-28T10:00:00.000Z',description:'Summary',image:'https://example.org/a.jpg',category:['Science']});
  expect(a[0].id).toBe(parseFeed(rss, 'source')[0].id);
  expect(parseFeed(atom, 'source')[0]).toMatchObject({title:'World',link:'https://example.org/b',description:'Short',category:['News']});
});

test('report counts unique items and reports actual elapsed coverage', () => {
  const runs = [{startedAt:'2026-11-28T00:00:00Z',results:[{source:'a',language:'en',items:[{id:'1',title:'One',link:'https://example.org/a',date:'2026-11-28T00:00:00Z',image:'x'}]}]}, {startedAt:'2026-11-28T01:00:00Z',results:[{source:'a',language:'en',items:[{id:'1',title:'One',link:'https://example.org/a',date:'2026-11-28T00:00:00Z',image:'x'}]}, {source:'b',language:'cs',items:[{id:'2',title:'Two',link:'https://example.org/a',date:'2026-11-28T00:00:00Z',image:null}]}]}];
  expect(summarize(runs)).toMatchObject({elapsedHours:1,uniqueItems:2,withImage:1,duplicateLinksAcrossSources:1,languages:{en:1,cs:1},daily:{'2026-11-28':{a:1,b:1}}});
});

test('poller checks redirect target robots and retains conditional headers', async () => {
  const { pollSource } = await import('../../worker/sampling/poll.mjs');
  const calls: string[] = [];
  const fetcher = async (url: string) => {
    calls.push(url);
    if (url === 'https://a.example/robots.txt') return new Response('User-agent: *\nAllow: /');
    if (url === 'https://a.example/feed') return new Response(null,{status:302,headers:{location:'https://b.example/feed'}});
    if (url === 'https://b.example/robots.txt') return new Response('User-agent: *\nDisallow: /feed');
    throw new Error('disallowed target fetched');
  };
  const result = await pollSource({id:'a',feed_url:'https://a.example/feed',language:'en'}, {}, {fetcher, sleep:async()=>{}});
  expect(result.status).toBe('robots-disallow');
  expect(calls).toEqual(['https://a.example/robots.txt','https://a.example/feed','https://b.example/robots.txt']);
});

test('unknown robots fails closed and 404 remains a failure', async () => {
  const { pollSource } = await import('../../worker/sampling/poll.mjs');
  const src = {id:'x',feed_url:'https://x.example/feed',language:'en'};
  const unknown = await pollSource(src, {}, {fetcher:async()=>new Response('',{status:503}),sleep:async()=>{}});
  expect(unknown.status).toBe('robots-unknown');
  const missing = await pollSource(src, {}, {fetcher:async(url: string)=>url.endsWith('/robots.txt') ? new Response('User-agent: *\nAllow: /') : new Response('missing',{status:404}),sleep:async()=>{}});
  expect(missing.status).toBe('http-404');
});

test('conditional requests retain validators and accept 304', async () => {
  const { pollSource } = await import('../../worker/sampling/poll.mjs');
  let conditional = '';
  const result = await pollSource({id:'x',feed_url:'https://c.example/feed',language:'en'}, {url:'https://c.example/feed',etag:'"abc"'}, {fetcher:async(url: string, options: {headers: Record<string,string>})=> {
    if (url.endsWith('/robots.txt')) return new Response('User-agent: *\nAllow: /');
    conditional = options.headers['If-None-Match']; return new Response(null,{status:304});
  },sleep:async()=>{}});
  expect(conditional).toBe('"abc"'); expect(result.status).toBe('not-modified');
});

test('HTML robots response is unknown rather than permission', async () => {
  const { pollSource } = await import('../../worker/sampling/poll.mjs');
  const result = await pollSource({id:'x',feed_url:'https://d.example/feed',language:'en'}, {}, {fetcher:async()=>new Response('<html>error</html>'),sleep:async()=>{}});
  expect(result.status).toBe('robots-unknown');
});

test('report includes source failures and image percentage', () => {
  const result = summarize([{startedAt:'2026-11-28T00:00:00Z',results:[{source:'a',language:'en',status:'http-404',items:[]},{source:'b',language:'cs',status:'ok',items:[{id:'1',title:'One',link:'https://e.test/a',date:null,image:null}]}]}]);
  expect(result.sourceStatuses).toEqual({a:{'http-404':1},b:{ok:1}});
  expect(result.imagePercent).toBe(0);
});

test('publication day uses Prague time and empty entries do not count', () => {
  const result = summarize([{startedAt:'2026-11-28T00:00:00Z',results:[{source:'a',language:'cs',status:'ok',items:[{id:'1',title:'Late',link:'https://e.test/a',date:'2026-11-27T23:30:00Z',image:null},{id:'2',title:'',link:'',date:null,image:null}]}]}]);
  expect(result.uniqueItems).toBe(1);
  expect(result.daily).toEqual({'2026-11-28':{a:1}});
});

test('benchmark observations stay separate from candidate metrics and legacy results remain candidates', () => {
  const candidate = {id:'a',title:'Candidate',link:'https://example.org/shared',date:'2026-11-28T00:00:00Z',image:null};
  const benchmark = {id:'b',title:'Benchmark',link:'https://example.org/shared',date:'2026-11-28T00:00:00Z',image:'https://example.org/b.jpg'};
  const report = summarize([{startedAt:'2026-11-28T00:00:00Z',results:[{source:'legacy',language:'en',status:'ok',items:[candidate]},{source:'novinky',role:'benchmark',language:'cs',status:'ok',items:[benchmark]}]}]);
  expect(report).toMatchObject({uniqueItems:1,withImage:0,duplicateLinksAcrossSources:0,languages:{en:1},daily:{'2026-11-28':{legacy:1}},sourceStatuses:{legacy:{ok:1}},benchmark:{uniqueItems:1,daily:{'2026-11-28':{novinky:1}},sourceStatuses:{novinky:{ok:1}}}});
});
