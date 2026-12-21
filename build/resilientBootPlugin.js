import { mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { transformWithEsbuild } from 'vite';
import { entryModules, landingAssets } from './entryModules.js';
import { pageMetadata, ROUTE_META } from '../src/data/routeMetadata.js';

// Serialize source, not the bundled function: Vite may inject build-only helpers.
const browserBootSource = readFileSync(new URL('./browserBoot.js', import.meta.url), 'utf8')
  .replace('export async function browserBoot', 'async function browserBoot');
const bootGuardSource = readFileSync(new URL('../public/boot.js', import.meta.url), 'utf8')
  .replace(/<\/script/gi, '<\\/script');

const escapeInlineJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

async function inlineScript(code, filename, target) {
  const result = await transformWithEsbuild(code, filename, {
    loader: 'js', minify: true, charset: 'utf8', sourcemap: false, target,
  });
  return result.code.trim().replace(/<\/script/gi, '<\\/script');
}

const RESILIENT_BOOT_RE = /<script\b(?=[^>]*\btype="module")(?=[^>]*\bsrc="([^"]+)")[^>]*><\/script>/i;
const STYLESHEET_RE = /<link\b(?=[^>]*\brel="stylesheet")(?=[^>]*\bhref="([^"]+)")[^>]*>/gi;
const MODULE_PRELOAD_RE = /\s*<link\b[^>]*\brel="modulepreload"[^>]*>/gi;
const BOOT_GUARD_RE = /<script\b[^>]*\bsrc=["'](?:\.\/|\/)?boot\.js["'][^>]*>\s*<\/script>/i;

const cleanAssetPath = (value) => value.replace(/^(?:\.\/|\/)+/, '');

const escapeHtml = text => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  .replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// Link-preview readers receive the correct title and URL before running JS.
// Keep inline scripts byte-identical across routes for the server's CSP.
export function withPageMetadata(html, path) {
  const { title, description, canonicalUrl } = pageMetadata(path);
  const values = {
    description, 'og:title': title, 'og:description': description, 'og:url': canonicalUrl,
    'twitter:title': title, 'twitter:description': description,
  };
  return html.replace(/<title>[^<]*<\/title>/, () => '<title>' + escapeHtml(title) + '</title>')
    .replace(/<link rel="canonical" href="[^"]*"/, () => '<link rel="canonical" href="' + escapeHtml(canonicalUrl) + '"')
    .replace(/(<meta (?:name|property)="([^"]+)"\s+content=")[^"]*/g,
      (original, prefix, key) => Object.hasOwn(values, key) ? prefix + escapeHtml(values[key]) : original);
}

export function resilientBootPlugin() {
  let outputDirectory = '';

  return {
    name: 'memora-resilient-boot',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      outputDirectory = resolve(config.root, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type !== 'asset' || !item.fileName.endsWith('.css')) continue;
        const css = Buffer.isBuffer(item.source) ? item.source.toString('utf8') : String(item.source);
        item.source = css.replaceAll('url(/fonts/', 'url(../fonts/');
      }
    },
    async writeBundle(_options, bundle) {
      const root = bundle['index.html'];
      if (!root || root.type !== 'asset') return;
      const template = Buffer.from(root.source).toString('utf8');
      if (!template.includes('data-memora-boot-guard') || BOOT_GUARD_RE.test(template)) {
        throw new Error('Production HTML requires the inline recovery guard');
      }
      await Promise.all(Object.keys(ROUTE_META).filter(path => path !== '/').map(async path => {
        const directory = resolve(outputDirectory, path.slice(1));
        await mkdir(directory, { recursive: true });
        await writeFile(resolve(directory, 'index.html'), withPageMetadata(template, path));
      }));
    },
    async closeBundle() {
      if (!outputDirectory) return;
      const generatedOnlyAssets = [
        ['fonts', 'ia-fonts'],
        ['travel-logo.png'],
        ['wallet-logo.png'],
        ['bdaybot-logo.png'],
        ['pomodoro-logo.png'],
        ['sergey.jpg'],
        ['portfolio', 'armk-b2b.png'],
        ['portfolio', 'domatrix-landing.png'],
        ['portfolio', 'domatrix-app.png'],
        ['portfolio', 'poker-club.png'],
        ['portfolio', 'poker-control.png'],
        ['portfolio', 'armk-site.png'],
      ];
      await Promise.all(generatedOnlyAssets.map((segments) => rm(
        resolve(outputDirectory, ...segments),
        { recursive: true, force: true },
      )));
    },
    transformIndexHtml: {
      order: 'post',
      async handler(html, context) {
        if (!context.bundle) return html;

        const entryMatch = html.match(RESILIENT_BOOT_RE);
        if (!entryMatch) throw new Error('Production entry module was not found');

        const entry = cleanAssetPath(entryMatch[1]);
        const modules = entryModules(context.bundle, entry);
        const landing = landingAssets(context.bundle);
        const stylesheetTags = [...html.matchAll(STYLESHEET_RE)];
        const styles = stylesheetTags.map((match) => cleanAssetPath(match[1]));

        const options = escapeInlineJson({ entry, styles, modules, landing });
        const [guard, boot] = await Promise.all([
          inlineScript(bootGuardSource, 'boot.js', 'es2017'),
          inlineScript('(' + browserBootSource + ')(' + options + ');', 'browserBoot.js', 'es2020'),
        ]);
        const loader = `
<meta name="memora-entry" content="${entry}">
<script type="module" data-memora-resilient-boot>
${boot}
</script>`;

        let transformed = html.replace(RESILIENT_BOOT_RE, () => loader);
        // The recovery guard must arrive with the HTML. A synchronous /boot.js
        // request to a stalled origin would block parsing before CDN recovery.
        transformed = transformed.replace(BOOT_GUARD_RE, () => `<script data-memora-boot-guard>${guard}</script>`);
        transformed = transformed.replace(MODULE_PRELOAD_RE, '');
        for (const match of stylesheetTags) transformed = transformed.replace(match[0], '');
        // Keep the first same-origin connection free for API requests. The
        // favicon and the loader use the same public asset as the CDN build.
        transformed = transformed.replace(/((?:href|src)=["'])(?:\.\/|\/)logo-loader\.webp/g,
          '$1https://arar228.github.io/memora-solutions/logo-loader.webp');
        transformed = transformed.replace(/(["'])\.\/logo\.png/g, '$1/logo.png');
        return withPageMetadata(transformed, '/');
      },
    },
  };
}
