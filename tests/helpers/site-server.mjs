import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { isolatedModule } from './isolated.mjs';

// Use the real HTTP handler, including its response headers and routing. A
// fixture opts into specific local stores. Other services and timers stay off.
export async function startTestServer(t, { mocks = {}, env = {}, onError = console.error } = {}) {
  const code = await readFile(new URL('../../server.js', import.meta.url), 'utf8');
  const stubs = { ...mocks };
  for (const [, names, path] of code.matchAll(/import\s*\{([^}]+)\}\s*from\s*'([^']+)'/g)) {
    if (!path.startsWith('./server/')) continue;
    const defaults = Object.fromEntries(names.split(',').map(s => s.trim()).filter(Boolean)
      .map(name => [name, async () => null]));
    stubs[path] = { ...defaults, ...mocks[path] };
  }
  let server;
  stubs['node:http'] = { createServer(handler) { server = createServer(handler); return server; } };
  await isolatedModule('server.js', stubs, {
    env: { ...env, HOST: '127.0.0.1', PORT: '0' },
    globals: { console: { log() {}, error: onError } },
  });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });
  if (!server.listening) await once(server, 'listening');
  const port = server.address().port;
  return { port, base: 'http://127.0.0.1:' + port };
}
