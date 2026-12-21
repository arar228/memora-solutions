import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { get } from 'node:http';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestServer } from './helpers/site-server.mjs';

async function fixture(t) {
  const errors = [];
  let mode = 'normal';
  const html = Buffer.from('<!doctype html><title>test</title><script>\r\nstart()\r</script><script type="module">\nrun()\n</script>');
  const stubs = {
    './server/admin-store.js': { DEFAULT_POMODORO_TOKENS: {}, getState: async (_key, fallback) => fallback },
    './server/kanban-store.js': { KANBAN_MESSAGE_MODES: new Set(['general', 'personal']), KANBAN_BOARD_KEY: 'board' },
    './server/travel-radar-service.js': {
      getTravelFeed: async () => mode === 'no-feed' ? null : { updatedAt: new Date().toISOString(), deals: [] },
      handleYookassaWebhook: async () => ({ accepted: mode !== 'early-webhook' }),
    },
  };
  stubs['node:fs'] = {
    readFileSync: () => html.toString(),
    createReadStream: () => Readable.from((async function* () {
      for (let i = 0; i < 5000; i++) {
        yield Buffer.alloc(1024);
        await delay(1);
        if (mode === 'stream-error') throw new Error('simulated disk error');
      }
    })()),
  };
  stubs['node:fs/promises'] = {
    stat: async file => {
      if (file.endsWith('missing.js') || file.endsWith('privacy') || file.endsWith('travel-radar-v2')) {
        throw Object.assign(new Error('missing'), { code: 'ENOENT' });
      }
      return { size: file.endsWith('large.bin') ? 5000 * 1024 : html.length, mtimeMs: 1000, mtime: new Date(1000), isDirectory: () => false };
    },
    readFile: async () => {
      if (mode === 'read-error') throw Object.assign(new Error('read failed'), { code: 'EIO' });
      return html;
    },
  };
  const { base } = await startTestServer(t, { mocks: stubs, onError: (...args) => errors.push(args) });
  return { base, errors, setMode(value) { mode = value; } };
}

test('only public travel deals use Brotli in the API, and expired rows leave the cached result', async t => {
  const updatedAt = new Date().toISOString();
  const deals = [{ price: 600, text: 'Тур '.repeat(400) }, { price: 3200 }];
  const { base } = await startTestServer(t, { mocks: {
    './server/travel-radar-service.js': {
      getTravelFeed: async () => ({ updatedAt, deals }),
      travelCapabilities: () => ({ subscriptionsAvailable: true }),
    },
  } });
  const read = async (encodings, expected, path = 'deals') => {
    const res = await fetch(base + '/api/travel/' + path, { headers: { 'Accept-Encoding': encodings } });
    assert.equal(res.headers.get('content-encoding'), expected);
    if (path === 'deals') assert.equal(res.headers.get('vary'), 'Accept-Encoding');
    return res.json();
  };
  const [a, b] = await Promise.all([read('gzip, br, zstd', 'br'), read('br', 'br')]);
  assert.deepEqual(a, { updatedAt, deals });
  assert.deepEqual(a, b);
  assert.deepEqual(await read('gzip, br;q=0', null), a);
  assert.deepEqual(await read('identity', null), a);
  assert.deepEqual(await read('br', null, 'capabilities'), { subscriptionsAvailable: true });
  deals.pop();
  assert.deepEqual(await read('br', 'br'), { updatedAt, deals });
});

test('travel API distinguishes a fresh empty feed from an unavailable feed', async t => {
  const { base, setMode } = await fixture(t);
  const url = base + '/api/travel/deals';
  const response = await fetch(url);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).deals, []);
  setMode('no-feed');
  const failed = await fetch(url);
  assert.equal(failed.status, 503);
  assert.equal(failed.headers.get('retry-after'), '60');
  assert.equal(failed.headers.get('cache-control'), 'no-store');
  assert.equal((await failed.json()).code, 'FEED_UNAVAILABLE');
});

test('diagnostic logs accept legacy reports without saving raw errors, query strings or fragments', async t => {
  const { base, errors } = await fixture(t);
  const report = async body => {
    const r = await fetch(base + '/api/client-boot', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
    });
    assert.equal(r.status, 204);
  };
  const address = 'https://example.test/kanban?contact=private-field#private-anchor';
  await report(JSON.stringify({
    type: 'error', href: address, source: address, detail: 'Load failed ' + address, userAgent: 'private-value',
  }));
  await report(JSON.stringify({ type: 'asset_source_failed', source: 'github', detail: 'stylesheet' }));
  await report('private-content');
  const logs = errors.filter(entry => entry[0].startsWith('[client-boot]'));
  assert.equal(logs.length, 3);
  assert.doesNotMatch(JSON.stringify(logs), /private-/);
  assert.equal(JSON.parse(logs[0][1]).href, 'https://example.test/kanban');
  assert.equal(JSON.parse(logs[0][1]).detail, 'unknown');
  assert.equal(JSON.parse(logs[1][1]).source, 'github');
  assert.equal(JSON.parse(logs[1][1]).detail, 'stylesheet');
});

test('boot script CSP matches the HTML parser on CRLF, CR and LF checkouts', async t => {
  const { base } = await fixture(t);
  const response = await fetch(base + '/index.html');
  const policy = response.headers.get('content-security-policy');
  const scripts = policy.split(';').find(directive => directive.trim().startsWith('script-src '));
  for (const body of ['\nstart()\n', '\nrun()\n']) {
    const hash = createHash('sha256').update(body).digest('base64');
    assert.ok(scripts.includes(`'sha256-${hash}'`));
  }
  assert.ok(!scripts.includes("'unsafe-inline'"));
  await response.text();
});

test('aborting repeated large downloads leaves the same HTTP server healthy', async t => {
  const { base } = await fixture(t);
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve, reject) => {
      const req = get(`${base}/large.bin`, res => {
        res.once('data', () => { res.destroy(); req.destroy(); resolve(); });
      });
      req.on('error', reject);
    });
    await delay(20);
    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
  }
});

test('stream and file-read errors never start a second response', async t => {
  const fixtureServer = await fixture(t);
  fixtureServer.setMode('stream-error');
  const response = await fetch(`${fixtureServer.base}/large.bin`);
  await assert.rejects(response.arrayBuffer());
  await delay(20);
  assert.equal((await fetch(`${fixtureServer.base}/health`)).status, 200);
  fixtureServer.setMode('read-error');
  const failedRead = await fetch(`${fixtureServer.base}/index.html`);
  assert.equal(failedRead.status, 500);
  assert.equal(await failedRead.text(), 'Server error');
});

test('missing assets keep their 404 and HEAD returns no body', async t => {
  const { base } = await fixture(t);
  const missing = await fetch(base + '/missing.js');
  assert.equal(missing.status, 404);
  assert.match(missing.headers.get('content-type'), /text\/plain/);
  assert.equal((await fetch(base + '/%')).status, 400);
  assert.equal((await fetch(base + '/travel-radar-v2')).status, 200);
  assert.equal((await fetch(base + '/privacy', { method: 'POST' })).status, 405);
  const explicit = await fetch(base + '/kanban/index.html?mode=personal', { redirect: 'manual' });
  assert.equal(explicit.status, 308);
  assert.equal(explicit.headers.get('location'), '/kanban?mode=personal');
  assert.equal((await fetch(base + '/app/pomodoro/index.html', { redirect: 'manual' })).status, 200);
  const head = await fetch(`${base}/index.html`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('Brotli documents share one read, support HEAD, revalidation, byte ranges and changed files', async t => {
  let html = Buffer.from('<title>Радар</title>'.repeat(220));
  let reads = 0;
  const { base } = await startTestServer(t, { mocks: {
    'node:fs/promises': {
      stat: async () => ({ size: html.length, mtimeMs: 1000, mtime: new Date(1000), isDirectory: () => false }),
      readFile: async () => { reads++; return html; },
    },
  } });
  const read = (suffix = '', headers = {}, method = 'GET') => fetch(base + '/travel-radar/index-demo.html' + suffix, {
    headers: { 'Accept-Encoding': 'gzip, br, zstd', ...headers }, method,
  });
  const [first, second] = await Promise.all([read(), read('?query=one')]);
  assert.equal(first.headers.get('content-encoding'), 'br');
  assert.equal(first.headers.get('vary'), 'Accept-Encoding');
  assert.ok(Number(first.headers.get('content-length')) < html.length);
  assert.equal(first.headers.get('accept-ranges'), null);
  assert.equal(await first.text(), html.toString());
  assert.equal(await second.text(), html.toString());
  const head = await read('', {}, 'HEAD');
  assert.equal(head.headers.get('content-length'), first.headers.get('content-length'));
  assert.equal(head.headers.get('content-encoding'), 'br');
  assert.equal(await head.text(), '');
  const tag = first.headers.get('etag');
  const cached = await read('', { 'If-None-Match': tag });
  assert.equal(cached.status, 304);
  assert.equal(cached.headers.get('vary'), 'Accept-Encoding');
  assert.equal(reads, 1);
  const raw = await read('', { 'Accept-Encoding': 'br;q=0, identity' });
  assert.equal(raw.headers.get('content-encoding'), null);
  assert.equal(raw.headers.get('vary'), 'Accept-Encoding');
  assert.equal(await raw.text(), html.toString());
  const part = await read('', { Range: 'bytes=0-6' });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-encoding'), null);
  assert.equal(await part.text(), '<title>');
  html = Buffer.concat([html, Buffer.from('new release')]);
  const updated = await read('', { 'If-None-Match': tag });
  assert.equal(updated.status, 200);
  assert.notEqual(updated.headers.get('etag'), tag);
  assert.equal(await updated.text(), html.toString());
});

test('cached assets skip disk reads, range requests return precise partial contents', async t => {
  const { base, setMode } = await fixture(t);
  const path = base + '/static/demo.js';
  const response = await fetch(path);
  const tag = response.headers.get('etag');
  const source = await response.text();
  const part = await fetch(path, { headers: { Range: 'bytes=1-7' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 1-7/' + source.length);
  assert.equal(await part.text(), source.slice(1, 8));
  const tail = await fetch(path, { headers: { Range: 'bytes=-5' } });
  assert.equal(await tail.text(), source.slice(-5));
  assert.equal((await fetch(path, { headers: { Range: 'bytes=9999-' } })).status, 416);
  setMode('read-error');
  assert.equal((await fetch(path, { headers: { 'If-None-Match': tag } })).status, 304);
  assert.equal((await fetch(path, { headers: { 'If-Modified-Since': response.headers.get('last-modified') } })).status, 304);
});

test('payment webhook HTTP status requests redelivery until durable processing succeeds', async t => {
  const f = await fixture(t);
  f.setMode('early-webhook');
  const request = () => fetch(`${f.base}/api/travel/payments/yookassa`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
  });
  const early = await request();
  assert.equal(early.status, 503);
  assert.equal(early.headers.get('retry-after'), '30');
  assert.equal((await early.json()).accepted, false);
  f.setMode('normal');
  const processed = await request();
  assert.equal(processed.status, 200);
  assert.equal((await processed.json()).accepted, true);
});
