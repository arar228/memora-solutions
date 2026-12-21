import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { transform } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const read = file => readFileSync(new URL(`../src/pages/AttentionLab/${file}`, import.meta.url), 'utf8');
const require = createRequire(import.meta.url);
const transformed = await transform(read('TunnelLoader.jsx'), { loader: 'jsx', jsx: 'automatic', format: 'esm' });
const code = transformed.code.replace(/from "(react(?:\/jsx-runtime)?)"/g, (_, module) => `from "${pathToFileURL(require.resolve(module)).href}"`);
const { default: TunnelLoader } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const copy = { loading: 'Открываем пространство', fallback: '3D-сцена недоступна в этом браузере.' };

test('loading entrance renders vector geometry and one honest accessible status', () => {
  const markup = renderToStaticMarkup(createElement(TunnelLoader, { status: 'loading', copy }));
  assert.match(markup, /data-state="loading"/);
  assert.match(markup, /<svg/);
  assert.equal((markup.match(/role="status"/g) || []).length, 1);
  assert.match(markup, /Открываем пространство/);
  assert.doesNotMatch(markup, /canvas|button|progressbar|[0-9]+%/);
});

test('ready curtain leaves the accessibility tree and error names the failed scene', () => {
  const ready = renderToStaticMarkup(createElement(TunnelLoader, { status: 'ready', copy }));
  assert.match(ready, /aria-hidden="true"/);
  assert.doesNotMatch(ready, /role="status"/);
  const error = renderToStaticMarkup(createElement(TunnelLoader, { status: 'error', copy }));
  assert.match(error, /data-state="error"/);
  assert.match(error, /3D-сцена недоступна/);
  assert.doesNotMatch(error, /Открываем пространство/);
});

test('entrance opens once after successful postprocessing, with cancellation protection', () => {
  const renderer = read('sculptureRenderer.js'), component = read('AttentionSculpture.jsx');
  assert.match(renderer, /try \{ if \(composer\) composer.render\(dt\); else renderer.render\(scene, camera\); \}\s*catch \{ alive = false; onError\(\); return; \}\s*\/\/[^\n]+\s*if \(firstFrame\) \{ firstFrame = false; onReady\?\.\(\); \}/);
  assert.match(component, /onReady: \(\) => \{ if \(!fallback\) changeStatus\('ready'\)/);
  assert.match(component, /const changeStatus = next => \{\s*if \(cancelled\) return;/);
  assert.doesNotMatch(component, /setStatus\('ready'\)/);
  assert.match(component, /clearTimeout\(deadline\)/);
  assert.match(component, /if \(cancelled\) \{ created.destroy\(\); return; \}/);
});

test('entrance preserves typography, native input, motion preferences and error exit', () => {
  const css = read('AttentionJourney.css'), page = read('AttentionLabPage.jsx');
  assert.doesNotMatch(css, /font-size\s*:/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /animation: none !important; transition: none !important/);
  assert.match(css, /data-state="ready"[^\n]+visibility: hidden/);
  assert.match(css, /data-state="ready"[^\n]+animation-play-state: paused/);
  assert.match(css, /data-state="error"[^\n]+display: none/);
  assert.match(css, /data-scene="loading"[^\n]+visibility: hidden/);
  assert.match(css, /pointer-events: none/);
  assert.match(page, /data-scene=\{sceneStatus\}/);
  assert.match(page, /onStatusChange=\{setSceneStatus\}/);
});

test('immersive route hides scrollbar chrome without locking native scrolling', () => {
  const css = read('AttentionJourney.css'), page = read('AttentionLabPage.jsx');
  assert.match(css, /html\.attention-scroll-hidden \{ scrollbar-width: none; scrollbar-gutter: auto; \}/);
  assert.match(css, /html\.attention-scroll-hidden::-webkit-scrollbar \{ display: none; width: 0; height: 0; \}/);
  assert.match(page, /useLayoutEffect\(\(\) => \{[\s\S]*root\.classList\.add\('attention-scroll-hidden'\);\s*return \(\) => root\.classList\.remove\('attention-scroll-hidden'\);/);
  assert.doesNotMatch(page, /preventDefault|overflow\s*=|addEventListener\(['"](?:wheel|touchmove)/);
});
