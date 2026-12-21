import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { browserBoot } from '../build/browserBoot.js';
import { resilientBootPlugin, withPageMetadata } from '../build/resilientBootPlugin.js';
import { pageMetadata, ROUTE_META } from '../src/data/routeMetadata.js';
import { entryModules, landingAssets } from '../build/entryModules.js';
import { documentScripts } from './helpers/document-scripts.mjs';

test('script inventory follows HTML parsing, including comments and normalized line endings', () => {
  const html = '<!-- <script>ignored</script> --><script data-label="a>b">a\r\nb\rc</ScRiPt >';
  assert.deepEqual(documentScripts(html), [{ attributes: { 'data-label': 'a>b' }, source: 'a\nb\nc' }]);
});

async function documentAttempt({ href = 'https://example.test/pomodoro?keep=1#timer', mode = 'stall', styles = [], subdirectory = '', script, userAgent = '' } = {}) {
  const timers = new Map();
  const navigation = [];
  const imports = [];
  const links = [];
  const failures = [];
  const durations = [];
  const history = { state: { preserved: true }, replaceState(_state, _title, url) { this.url = url; } };
  const window = { addEventListener() {}, __memoraBootFailed: message => failures.push(message) };
  const context = vm.createContext({
    URL, window, history, navigator: { userAgent },
    location: { href, replace: url => navigation.push(url) },
    setTimeout: (callback, delay) => { const id = {}; timers.set(id, callback); durations.push(delay); return id; },
    clearTimeout: id => timers.delete(id),
    document: {
      documentElement: { dataset: {} },
      createElement: () => ({ remove() { this.removed = true; } }),
      head: { appendChild(link) {
        links.push(link);
        if (link.rel === 'stylesheet') {
          queueMicrotask(() => mode === 'style-error' ? link.onerror() : link.onload());
        }
      } },
    },
  });
  const source = script || `(${browserBoot.toString()})(${JSON.stringify({ entry: 'static/entry.js', styles, subdirectory })});`;
  const module = new vm.SourceTextModule(source, {
    context,
    importModuleDynamically: async url => {
      imports.push(url);
      if (mode === 'stall') return new Promise(() => {});
      if (mode === 'import-error') throw new Error('module failed');
      const result = new vm.SyntheticModule([], function () {}, { context });
      await result.link(() => {});
      await result.evaluate();
      return result;
    },
  });
  await module.link(() => {});
  await module.evaluate();
  const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
  await flush();
  return { navigation, imports, links, failures, timers, durations, history, window, location: context.location,
    async expire() { for (const callback of [...timers.values()]) callback(); await flush(); },
  };
}

test('local production previews use local bundles on the first attempt', async () => {
  for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
    const href = 'http://' + host + ':5174/';
    const attempt = await documentAttempt({ href, mode: 'success' });
    assert.equal(attempt.imports[0], href + 'static/entry.js');
    assert.equal(attempt.navigation.length, 0);
  }
});

test('a later route failure can switch asset sources without returning to the landing page', async () => {
  const first = await documentAttempt({ href: 'https://example.test/', mode: 'success' });
  first.location.href = 'https://example.test/travel-radar?subscription=payment-return#personal-radar';
  assert.equal(first.window.__memoraRetryRoute(), true);
  const second = await documentAttempt({ href: first.navigation[0], mode: 'success' });
  assert.equal(second.window.__memoraAssetSource, 'jsdelivr');
  assert.equal(second.history.url, first.location.href);
  assert.equal(second.window.__memoraRetryRoute(), true);
  const last = await documentAttempt({ href: second.navigation[0], mode: 'success' });
  assert.equal(last.window.__memoraAssetSource, 'origin');
  assert.equal(last.window.__memoraRetryRoute(), false);
  assert.equal(last.navigation.length, 0);
});

test('a stalled import moves to another document without a second import', async () => {
  const first = await documentAttempt();
  assert.equal(first.imports.length, 1);
  await first.expire();
  assert.equal(first.navigation.length, 1);
  assert.equal(first.imports.length, 1);
  const url = new URL(first.navigation[0]);
  assert.equal(url.searchParams.get('keep'), '1');
  assert.equal(url.hash, '#timer');
  const second = await documentAttempt({ href: url.href });
  assert.match(second.imports[0], /^https:\/\/cdn\.jsdelivr\.net\//);
  await second.expire();
  const third = await documentAttempt({ href: second.navigation[0] });
  assert.match(third.imports[0], /^https:\/\/example.test\//);
  await third.expire();
  assert.equal(third.navigation.length, 0, 'no infinite reload loop');
  assert.equal(third.failures.length, 1);
});

test('successful recovery clears only its marker and cancels the deadline', async () => {
  const first = await documentAttempt();
  await first.expire();
  const recovered = await documentAttempt({ href: first.navigation[0], mode: 'success', styles: ['static/site.css'] });
  assert.equal(recovered.imports.length, 1);
  assert.equal(recovered.history.url, 'https://example.test/pomodoro?keep=1#timer');
  assert.equal(recovered.timers.size, 0);
  assert.equal(recovered.links[0].removed, undefined);
});

test('stylesheet failure cleans links and reloads before importing application code', async () => {
  const attempt = await documentAttempt({ mode: 'style-error', styles: ['static/site.css', 'static/extra.css'] });
  assert.equal(attempt.imports.length, 0);
  assert.equal(attempt.navigation.length, 1);
  assert.ok(attempt.links.every(link => link.removed));
});

test('Pomodoro uses the inherited source and exports it for scene downloads', async () => {
  const attempt = await documentAttempt({ mode: 'success', href: 'https://example.test/app/pomodoro/?assetSource=jsdelivr', subdirectory: 'app/pomodoro/' });
  assert.equal(attempt.window.__memoraAssetSource, 'jsdelivr');
  assert.match(attempt.window.__memoraAssetSources[0].base, /@cdn\/app\/pomodoro\/$/);
});

test('the actual HTML plugin emits standalone executable boot code', async () => {
  const html = await resilientBootPlugin().transformIndexHtml.handler(
    '<script type="module" src="/static/entry.js"></script><link rel="stylesheet" href="/static/site.css">',
    { bundle: {} },
  );
  const script = html.match(/<script type="module" data-memora-resilient-boot>([\s\S]*?)<\/script>/)[1];
  const attempt = await documentAttempt({ mode: 'success', script });
  assert.equal(attempt.imports.length, 1);
  assert.equal(attempt.timers.size, 0);
});

test('entry graph includes static dependencies once and leaves lazy pages unloaded', () => {
  const bundle = {
    'entry.js': { type: 'chunk', imports: ['react.js', 'ui.js'], dynamicImports: ['lazy.js'] },
    'react.js': { type: 'chunk', imports: ['ui.js'] },
    'ui.js': { type: 'chunk', imports: ['react.js'] },
    'lazy.js': { type: 'chunk', imports: [] },
  };
  assert.deepEqual(entryModules(bundle, 'entry.js'), ['entry.js', 'react.js', 'ui.js']);
});

test('module hints use the active source before CSS and do not execute on CSS failure', async () => {
  const script = `(${browserBoot.toString()})(${JSON.stringify({
    entry: 'static/entry.js', modules: ['static/entry.js', 'static/react.js'], styles: ['static/site.css'],
  })});`;
  const attempt = await documentAttempt({ mode: 'style-error', script });
  assert.deepEqual(attempt.links.map(link => link.rel), ['modulepreload', 'modulepreload', 'stylesheet']);
  assert.equal(attempt.links[1].href, 'https://arar228.github.io/memora-solutions/static/react.js');
  assert.ok(attempt.links.every(link => link.crossOrigin === 'anonymous' && link.removed));
  assert.equal(attempt.imports.length, 0);
  assert.equal(attempt.navigation.length, 1);
});

test('landing graph gathers static CSS and JS while preserving lazy sections', () => {
  const bundle = {
    'creator.js': { type: 'chunk', fileName: 'creator.js', facadeModuleId: 'C:\\repo\\src\\pages\\Creator\\index.jsx', imports: ['shared.js'], dynamicImports: ['gallery.js'], viteMetadata: { importedCss: new Set(['creator.css']) } },
    'shared.js': { type: 'chunk', imports: [], viteMetadata: { importedCss: new Set(['shared.css', 'creator.css']) } },
    'gallery.js': { type: 'chunk', imports: [] },
  };
  assert.deepEqual(landingAssets(bundle), { modules: ['creator.js', 'shared.js'], styles: ['creator.css', 'shared.css'] });
  assert.deepEqual(landingAssets({}), { modules: [], styles: [] });
});

const landingBoot = `(${browserBoot.toString()})(${JSON.stringify({
  entry: 'static/entry.js', modules: ['static/entry.js', 'static/react.js'], styles: ['static/site.css'],
  landing: { modules: ['static/creator.js', 'static/react.js'], styles: ['static/creator.css', 'static/site.css'] },
})});`;

test('landing preloads its CSS and JS once using the selected recovery source', async () => {
  const first = await documentAttempt({ href: 'https://example.test/?keep=1#contact', script: landingBoot });
  assert.deepEqual(first.links.map(link => new URL(link.href).pathname.split('/').pop()), ['entry.js', 'react.js', 'creator.js', 'site.css', 'creator.css']);
  await first.expire();
  assert.ok(first.links.every(link => link.removed));
  const recovered = await documentAttempt({ href: first.navigation[0], mode: 'success', script: landingBoot });
  assert.ok(recovered.links.every(link => link.href.startsWith('https://cdn.jsdelivr.net/')));
  assert.equal(recovered.history.url, 'https://example.test/?keep=1#contact');
});

test('other routes and admin entrypoints retain their original preload graph', async () => {
  for (const href of ['https://example.test/pomodoro', 'https://example.test/products', 'https://admin.example.test/', 'https://example.test/?admin=1']) {
    const attempt = await documentAttempt({ href, mode: 'success', script: landingBoot });
    assert.equal(attempt.links.length, 3, href);
    assert.ok(attempt.links.every(link => !link.href.includes('creator')));
  }
});

test('landing CSS failure triggers normal source recovery before execution', async () => {
  const attempt = await documentAttempt({ href: 'https://example.test/', mode: 'style-error', script: landingBoot });
  assert.equal(attempt.imports.length, 0);
  assert.equal(attempt.navigation.length, 1);
  assert.ok(attempt.links.every(link => link.removed));
});

test('mobile cold starts get a bounded 18 second source deadline', async () => {
  const mobile = await documentAttempt({ userAgent: 'iPhone Mobile Safari' });
  assert.deepEqual(mobile.durations,[18000]);
  await mobile.expire();
  assert.equal(mobile.navigation.length,1);
  const desktop = await documentAttempt();
  assert.deepEqual(desktop.durations,[8000]);
});

test('client diagnostics send only a category and a URL without parameters even when the error has a stack', async () => {
  const reports = [];
  const handlers = {};
  const href = 'https://example.test/travel-radar?from=private-city#private-return';
  const window = { addEventListener(name, fn) { handlers[name] = fn; } };
  vm.runInNewContext(await readFile(new URL('../public/boot.js', import.meta.url), 'utf8'), {
    window, location: { href }, navigator: { onLine: true }, URL, setTimeout() {},
    async fetch(_url, options) { reports.push(options); },
  });
  handlers.error({ filename: './entry.js?key=private-data', message: 'Network error ' + href });
  handlers.unhandledrejection({ reason: new Error('module import failed ' + href) });
  window.__memoraReportBoot('asset_source_failed', 'Stylesheet transfer failed', 'github');
  assert.equal(reports.length, 3);
  assert.doesNotMatch(JSON.stringify(reports), /private-|[?#]/);
  assert.ok(reports.every(item => item.referrerPolicy === 'no-referrer'));
  assert.equal(JSON.parse(reports[0].body).source, 'https://example.test/entry.js');
  assert.equal(JSON.parse(reports[1].body).detail, 'module');
  assert.equal(JSON.parse(reports[2].body).source, 'github');
});

test('HTML embeds its guard so a stalled origin script cannot block CDN recovery', async () => {
  const html = await resilientBootPlugin().transformIndexHtml.handler('<script src="/boot.js"></script><script type="module" src="/static/entry.js"></script>', { bundle: {} });
  assert.doesNotMatch(html,/<script src="\/boot.js"/);
  assert.match(html,/<script data-memora-boot-guard>/);
  const guard = html.match(/<script data-memora-boot-guard>([\s\S]*?)<\/script>/)[1];
  const window = { addEventListener() {} };
  vm.runInNewContext(guard, { window, setTimeout() {} });
  assert.equal(typeof window.__memoraBootFailed, 'function');
  assert.match(html,/data-memora-resilient-boot/);
});

test('relative production base embeds the watchdog and nested routes load icons from the site root', async () => {
  const template = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const built = template.replaceAll('"/logo-loader.webp', '"./logo-loader.webp')
    .replace('"/boot.js"', '"./boot.js"').replace('/src/main.jsx', './static/entry.js');
  const root = await resilientBootPlugin().transformIndexHtml.handler(built, { bundle: {} });
  const scripts = documentScripts(root);
  assert.ok(scripts.every(({ attributes }) => !Object.hasOwn(attributes, 'src')));
  assert.equal((root.match(/data-memora-boot-guard/g) || []).length, 1);
  const logo = 'https://arar228.github.io/memora-solutions/logo-loader.webp?v=2';
  assert.ok(root.includes('href="' + logo + '"') && root.includes('src="' + logo + '"'));
  assert.equal(scripts.length, 2);
  const sitemap = await readFile(new URL('../public/sitemap.xml', import.meta.url), 'utf8');
  const listed = Array.from(sitemap.matchAll(/<loc>(.*?)<\/loc>/g), m => new URL(m[1]).pathname);
  assert.deepEqual(listed.sort(), Object.keys(ROUTE_META).sort());
  for (const path of listed) {
    const output = withPageMetadata(root, path);
    const { title, description, canonicalUrl } = pageMetadata(path);
    assert.ok(output.includes('<title>' + title + '</title>'));
    assert.ok(output.includes('rel="canonical" href="' + canonicalUrl + '"'));
    assert.ok(output.includes('property="og:url" content="' + canonicalUrl + '"'));
    assert.equal(output.split('content="' + description + '"').length, 4);
    assert.deepEqual(documentScripts(output), scripts, 'CSP must cover all routes');
    assert.equal(pageMetadata(path + '/', 'en').canonicalUrl, canonicalUrl);
    assert.doesNotMatch(pageMetadata(path, 'en').description, /[а-яё]/i);
  }
  assert.equal(pageMetadata('/travel-radar-v2/list').canonicalUrl, pageMetadata('/travel-radar').canonicalUrl);
  assert.equal(pageMetadata('/missing').indexed, false);
});
