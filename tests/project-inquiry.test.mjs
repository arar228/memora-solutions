import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, webcrypto } from 'node:crypto';
import { request } from 'node:http';
import { startTestServer } from './helpers/site-server.mjs';
import { isolatedModule } from './helpers/isolated.mjs';
import * as config from '../src/data/kanbanConfig.js';
import { formatInquiry, validContact } from '../src/data/projectInquiry.js';

async function stores(env = {}) {
  const admin = await isolatedModule('server/admin-store.js', {
    pg: { default: { Pool: class { constructor() { throw new Error('Tests use memory only'); } } } },
    '../src/data/kanbanConfig.js': config,
  }, { env });
  const chat = await isolatedModule('server/kanban-store.js', {
    './admin-store.js': admin,
    '../src/data/kanbanConfig.js': config,
  });
  return { admin, chat };
}

async function fixture(t) {
  const { admin, chat } = await stores();
  const key = randomUUID();
  const { base, port } = await startTestServer(t, {
    mocks: { './server/admin-store.js': admin, './server/kanban-store.js': chat },
    env: { ADMIN_USER: 'team', ADMIN_PASSWORD: key },
  });
  const url = base + '/api/kanban/messages';
  async function send(body, headers = {}) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { status: r.status, ...await r.json() };
  }
  async function read(clientId, revision = '') {
    const r = await fetch(url + '?mode=' + (clientId ? 'personal' : 'general') + '&revision=' + revision, {
      headers: clientId ? { Authorization: 'Bearer ' + clientId } : {},
    });
    assert.equal(r.headers.get('cache-control'), 'no-store');
    return { status: r.status, ...await r.json() };
  }
  function manager(endpoint, method = 'GET', body) {
    return new Promise((resolve, reject) => {
      const req = request({
        host: '127.0.0.1', port, method, path: '/api/admin/kanban/' + endpoint,
        headers: {
          host: 'admin.localhost', authorization: 'Basic ' + Buffer.from('team:' + key).toString('base64'),
          'X-Memora-Admin': '1', 'Content-Type': 'application/json',
        },
      }, res => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { data += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, ...JSON.parse(data) }));
      });
      req.on('error', reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
  }
  return { send, read, manager };
}

const project = (overrides = {}) => ({
  clientId: randomUUID(), mode: 'personal', submissionId: randomUUID(), name: 'Тест',
  text: 'Х'.repeat(1200), inquiry: { method: 'email', contact: 'project@example.invalid' },
  startedAt: Date.now() - 5000, privacyConsent: true, website: '', ...overrides,
});

test('all contact methods reach only their own thread and manager with a full-length task', async t => {
  const { send, read, manager } = await fixture(t);
  const ids = [];
  for (const [method, contact] of [['phone', '8 (999) 000-00-00'], ['email', 'team@example.invalid'], ['telegram', '@demo_tg']]) {
    const body = project({ inquiry: { method, contact } });
    const result = await send(body);
    assert.equal(result.status, 201);
    const { message } = result;
    assert.equal(message.text, formatInquiry(body.text, body.inquiry));
    assert.ok(message.text.endsWith(contact) && message.text.startsWith(body.text));
    assert.equal(message.submissionId, body.submissionId);
    assert.ok(message.privacyConsentAt);
    ids.push(message.id);
    const mine = await read(body.clientId);
    assert.deepEqual(mine.messages, [message]);
    const repeat = await read(body.clientId, mine.revision);
    assert.equal(repeat.unchanged, true);
    assert.equal(repeat.messages, undefined);
    assert.deepEqual((await read(randomUUID())).messages, []);
    assert.deepEqual((await read()).messages, []);
    const blocked = await send(body);
    assert.equal(blocked.status, 429);
    assert.ok(blocked.retryAfterSeconds > 0);
  }
  const inbox = await manager('messages');
  assert.deepEqual(inbox.messages.map(message => message.id), ids);
  assert.equal((await manager('messages?revision=' + inbox.revision)).unchanged, true);
  const conversationId = inbox.messages[1].conversationId;
  const replyBody = { conversationId, mode: 'personal', text: 'Ответ команды', submissionId: randomUUID() };
  const reply = await manager('messages', 'POST', replyBody);
  assert.equal(reply.status, 201);
  assert.equal((await manager('messages', 'POST', replyBody)).message.id, reply.message.id);
  assert.equal((await read(conversationId)).messages.length, 2);
  assert.equal((await read(conversationId)).messages.at(-1).id, reply.message.id);
  assert.equal((await read(inbox.messages[0].conversationId)).messages.length, 1);
  assert.deepEqual((await read()).messages, []);
  const removed = await manager('messages/' + reply.message.id, 'DELETE');
  assert.deepEqual(removed, { status: 200, deleted: true });
  assert.equal((await read(conversationId)).messages.length, 1);
});

test('reject invalid submissions before storage, including projects mistakenly addressed to public chat', async t => {
  const { send, manager } = await fixture(t);
  for (const invalid of [
    { mode: 'general' }, { privacyConsent: false }, { website: 'bot' }, { startedAt: Date.now() + 30000 },
    { startedAt: Date.now() - 121 * 60_000 }, { text: 'коротко' }, { text: 'a'.repeat(1201) },
    { inquiry: { method: 'phone', contact: 'xxx' } }, { inquiry: null }, { clientId: null }, { text: {} },
  ]) assert.equal((await send(project(invalid))).status, 400, JSON.stringify(invalid).slice(0, 100));
  assert.equal((await send(null)).status, 400);
  assert.equal((await send(project(), { 'Content-Type': 'text/plain' })).status, 403);
  assert.deepEqual((await manager('messages')).messages, []);
  const legacy = project({ inquiry: undefined, text: 'x'.repeat(1200) + '\n\nПочта: team@example.invalid' });
  assert.equal((await send(legacy)).message.text, legacy.text);
});

test('retries are idempotent and public chat rollover preserves the private inbox', async () => {
  const { chat, admin } = await stores();
  const body = project({ conversationId: randomUUID() });
  const first = await chat.appendKanbanMessage(body);
  assert.equal((await chat.appendKanbanMessage(body)).id, first.id);
  await assert.rejects(chat.appendKanbanMessage({ ...body, text: 'Изменённый проект' }), /INVALID_MESSAGE/);
  assert.equal((await chat.getKanbanMessages('personal', body.conversationId)).length, 1);
  await admin.setState(chat.KANBAN_MESSAGES_KEY, [
    first, ...Array.from({ length: 500 }, (_, i) => ({ mode: 'general', id: String(i) })),
  ]);
  await chat.appendKanbanMessage({ mode: 'general', text: 'Открытый вопрос' });
  const general = await chat.getKanbanMessages('general');
  assert.equal(general.length, 500);
  assert.equal(general[0].id, '1');
  assert.equal((await chat.getKanbanMessages('personal', body.conversationId))[0].id, first.id);
  const prod = await stores({ NODE_ENV: 'production' });
  await assert.rejects(prod.chat.appendKanbanMessage(body), /STORAGE_UNAVAILABLE/);
  await assert.rejects(prod.chat.getKanbanBoard(), /STORAGE_UNAVAILABLE/);
  await assert.rejects(prod.chat.getKanbanMessages('general'), /STORAGE_UNAVAILABLE/);
});

test('parallel requests preserve distinct messages and group identical retries into one receipt', async () => {
  const { chat } = await stores();
  const conversationId = randomUUID();
  const submissions = Array.from({ length: 24 }, () => project({ conversationId }));
  const receipts = await Promise.all([...submissions, ...submissions.slice(0, 4)]
    .map(message => chat.appendKanbanMessage(message)));
  assert.equal(new Set(receipts.map(message => message.id)).size, 24);
  assert.equal((await chat.getKanbanMessages('personal', conversationId)).length, 24);
  assert.equal((await chat.getKanbanMessages('personal', randomUUID())).length, 0);
  assert.equal((await chat.getKanbanMessages('general')).length, 0);
});

test('manager board updates use optimistic concurrency and retries of the same content work', async t => {
  const { manager } = await fixture(t);
  const { board, revision } = await manager('board');
  const update = { board: { ...board, potential: [{ id: 'one', title: 'Задача' }] }, revision };
  const saved = await manager('board', 'PUT', update);
  assert.equal(saved.status, 200);
  assert.notEqual(saved.revision, revision);
  assert.equal((await manager('board', 'PUT', update)).status, 200);
  assert.equal((await manager('board', 'PUT', { board, revision })).status, 409);
  assert.equal((await manager('board')).board.potential[0].id, 'one');
});

test('strict browser settings preserve an in-memory chat ID and failed acknowledgements are actionable', async () => {
  const window = {
    get localStorage() { throw new Error('denied'); }, get sessionStorage() { throw new Error('denied'); },
  };
  const storage = await isolatedModule('src/shared/browserStorage.js', {}, { globals: { window } });
  let result = { ok: true, status: 200, json: async () => ({}) };
  const api = await isolatedModule('src/shared/contactApi.js', { './browserStorage.js': storage }, {
    globals: { crypto: webcrypto, fetch: async () => result },
  });
  const { value, area } = api.getChatSession();
  assert.ok(value.length >= 16);
  assert.equal(api.getChatSession().value, value);
  assert.equal(area, 'memory');
  assert.match(api.temporaryChatHint(area, 'ru'), /перезагрузке/);
  assert.match(api.temporaryChatHint('sessionStorage', 'en'), /close this tab/);
  assert.equal(api.temporaryChatHint('localStorage', 'ru'), '');
  await assert.rejects(api.sendContact(project()), /UNCONFIRMED/);
  result = { ok: false, status: 429, json: async () => ({ retryAfterSeconds: 30 }) };
  await assert.rejects(api.sendContact(project()), err => api.contactError(err, 'ru').includes('30'));
  assert.ok(validContact('phone', '+7 (999) 123-00-00'));
  assert.ok(!validContact('email', 'some@company..com'));
  assert.ok(!validContact('telegram', 'a'));
});
