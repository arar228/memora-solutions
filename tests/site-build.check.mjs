// Run after Vite writes dist, separately from the source-only reliability suite.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pageMetadata, ROUTE_META } from '../src/data/routeMetadata.js';
import { documentScripts } from './helpers/document-scripts.mjs';
import { startTestServer } from './helpers/site-server.mjs';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));

async function checkPage(base, route, embedded = false) {
  const res = await fetch(base + route, {
    redirect: 'error', signal: AbortSignal.timeout(6000), headers: { 'Accept-Encoding': 'br, gzip' },
  });
  assert.equal(res.status, 200, route);
  assert.match(res.headers.get('content-type'), /text\/html/);
  const html = await res.text();
  assert.equal(res.headers.get('content-encoding'), 'br', route);
  assert.ok(Number(res.headers.get('content-length')) < Buffer.byteLength(html), route);
  const policy = res.headers.get('content-security-policy').split(';')
    .find(rule => rule.trim().startsWith('script-src '));
  const scripts = documentScripts(html);
  assert.ok(scripts.length > 0, route);
  for (const { attributes, source } of scripts) {
    assert.equal(Object.hasOwn(attributes, 'src'), false, route + ' has an unexpected external script');
    const digest = createHash('sha256').update(source).digest('base64');
    assert.ok(policy.includes("'sha256-" + digest + "'"), route + ' has a script blocked by CSP');
  }
  if (embedded) return;
  assert.match(html, /<script data-memora-boot-guard>/);
  assert.match(html, /<script type="module" data-memora-resilient-boot>/);
  const [, entry] = html.match(/<meta name="memora-entry" content="(static\/[\w-]+\.js)"/) || [];
  assert.ok(entry && scripts.some(({ source }) => source.includes(entry)), route + ' entry missing');
  if (Object.hasOwn(ROUTE_META, route)) {
    const { title, canonicalUrl } = pageMetadata(route);
    assert.ok(html.includes('<title>' + title + '</title>'), route);
    assert.ok(html.includes('rel="canonical" href="' + canonicalUrl + '"'), route);
  }
  return entry;
}

test('public routes and the Pomodoro frame boot under the production CSP', async t => {
  const { base } = await startTestServer(t);
  const routes = [...Object.keys(ROUTE_META), '/creator', '/travel-radar-3', '/travel-radar-4',
    '/travel-radar-v2', '/travel-radar-v2/hotels', '/wallet/', '/kanban?mode=personal',
    '/travel-radar/?subscription=payment-return', '/internal'];
  const entries = new Set();
  for (const route of routes) entries.add(await checkPage(base, route));
  assert.equal(entries.size, 1, 'pages must share the same application build');
  const [entry] = entries;
  const js = await fetch(base + '/' + entry, { signal: AbortSignal.timeout(6000) });
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
  assert.ok((await js.text()).length > 0);
  await checkPage(base, '/app/pomodoro/index.html', true);
  t.diagnostic(routes.length + ' routes and the timer');
});

test('built files reach the client byte for byte and support conditional GET', async t => {
  const { base } = await startTestServer(t);
  const files = await readdir(dist, { recursive: true, withFileTypes: true });
  let count = 0;
  for (const file of files) {
    if (!file.isFile()) continue;
    const path = join(file.parentPath, file.name);
    const route = path.slice(dist.length).split(sep).map(encodeURIComponent).join('/');
    const res = await fetch(base + '/' + route, { signal: AbortSignal.timeout(6000) });
    assert.equal(res.status, 200, route);
    const data = Buffer.from(await res.arrayBuffer());
    assert.ok(data.equals(await readFile(path)), 'Incomplete transfer of ' + route);
    const etag = res.headers.get('etag');
    assert.ok(etag, route + ' has no ETag');
    const cached = await fetch(res.url, { headers: { 'If-None-Match': etag }, signal: AbortSignal.timeout(6000) });
    assert.equal(cached.status, 304, route);
    count++;
  }
  assert.ok(count > 0);
  t.diagnostic(count + ' files');
});
