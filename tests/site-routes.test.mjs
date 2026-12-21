import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isolatedModule } from './helpers/isolated.mjs';
import { installer, installerUrl, releaseUrl } from '../src/data/pomodoroInstaller.js';
import { routeAnchor } from '../src/shared/anchor.js';
import { filterPlaceOptions } from '../src/pages/TravelRadar3/travelFeed.js';
import { normalizeFeed } from '../src/data/travelDeals.js';
import { activeAccess, statusDelay, telegramPairingUrl } from '../src/pages/TravelRadar3/travelApi.js';
import { fmtPrice, formatDealDate } from '../src/pages/TravelRadar3/helpers.js';

test('travel formatters preserve calendar days, months and local publication times in both languages', () => {
  for (const [language, locale] of [['ru', 'ru-RU'], ['en', 'en-US']]) {
    assert.equal(fmtPrice(2590.90, language), (2591).toLocaleString(locale) + ' ₽');
    const day = '2026-03-01';
    const time = day + 'T02:25:00Z';
    assert.equal(formatDealDate(day, language), new Date(day).toLocaleDateString(locale, {
      day: 'numeric', month: 'short', timeZone: 'UTC',
    }));
    assert.equal(formatDealDate('2026-03', language), new Date(day).toLocaleDateString(locale, {
      month: 'short', year: 'numeric', timeZone: 'UTC',
    }));
    assert.equal(formatDealDate(time, language, { withTime: true }), new Date(time).toLocaleDateString(locale, {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    }));
    assert.equal(formatDealDate('invalid', language), '');
  }
});

test('installer checksum and Windows download refer to the same pinned release', async () => {
  const manifest = await readFile(new URL('../public/Memora-Pomodoro-Setup.sha256', import.meta.url), 'utf8');
  assert.match(installer.sha256, /^[0-9a-f]{64}$/);
  assert.equal(manifest.trim(), installer.sha256 + '  ' + installer.file);
  assert.ok(releaseUrl.endsWith('/tag/' + installer.tag));
  assert.ok(installerUrl.endsWith('/download/' + installer.tag + '/' + installer.file));
});

test('a malformed fragment stays local, and payment returns resolve to the subscription block', () => {
  assert.equal(routeAnchor({ hash: '#%' }), '');
  assert.equal(routeAnchor({ hash: '#%63ontact' }), 'contact');
  assert.equal(routeAnchor({ pathname: '/travel-radar', search: '?subscription=payment-return' }), 'personal-radar');
  assert.equal(routeAnchor({ pathname: '/', search: '?subscription=payment-return' }), '');
});

test('anchor tracking waits for async content and gives up when the visitor starts scrolling', async () => {
  const listeners = new Map();
  let observed;
  let scrolls = 0;
  const target = { dataset: { anchorPending: 'true' }, scrollIntoView: () => { scrolls++; } };
  class Observer {
    constructor(callback) { observed = callback; }
    observe() {}
    disconnect() { observed = null; }
  }
  const { scrollToRouteAnchor } = await isolatedModule('src/shared/anchor.js', {}, {
    globals: {
      document: { getElementById: () => target }, MutationObserver: Observer,
      window: { addEventListener: (key, fn) => listeners.set(key, fn), removeEventListener: key => listeners.delete(key) },
    },
  });
  scrollToRouteAnchor('personal-radar');
  assert.equal(scrolls, 0);
  target.dataset.anchorPending = 'false';
  observed();
  assert.equal(scrolls, 1);
  assert.equal(observed, null);
  assert.equal(listeners.size, 0);
  target.dataset.anchorPending = 'true';
  scrollToRouteAnchor('personal-radar');
  listeners.get('wheel')();
  assert.equal(observed, null);
  assert.equal(listeners.size, 0);
});

test('city suggestions keep an exact country visible ahead of its cities', () => {
  const country = { label: 'Россия', searchText: 'россия' };
  const cities = Array.from({ length: 28 }, (_, i) => ({ label: 'Город ' + i, searchText: 'город ' + i + ' россия' }));
  const options = [...cities, country, { label: 'Орёл', searchText: 'орел oel' }];
  assert.equal(filterPlaceOptions(options, '').length, 18);
  assert.equal(filterPlaceOptions(options, ' Россия ')[0], country);
  assert.equal(filterPlaceOptions(options, 'росс')[0], country);
  assert.equal(filterPlaceOptions(options, 'орел')[0].label, 'Орёл');
  assert.equal(filterPlaceOptions(options, 'OEL')[0].label, 'Орёл');
});

test('travel dates distinguish a full day, a whole month and a missing departure', () => {
  const now = Date.parse('2026-12-20T12:00:00Z');
  const input = {
    updatedAt: new Date(now).toISOString(),
    deals: ['2026-11', '2026-12', '2026-12-19', '2026-12-20', '2027-01-02', null].map(departDate => ({
      departDate, price: 2500, type: 'flight', link: 'https://example.invalid/',
    })),
  };
  assert.deepEqual(normalizeFeed(input, now).deals.map(item => item.departDate), ['2026-12', '2026-12-20', '2027-01-02', null]);
  assert.throws(() => normalizeFeed(input, now + 86_401_000), /STALE/);
  assert.throws(() => normalizeFeed({ ...input, deals: [null, {}, { ...input.deals[1], connections: 'bad' }] }, now), /NO_CURRENT/);
  const good = input.deals[3];
  const malformed = [{ connections: false }, { connections: [{ name: {} }] }, { from: { name: 7 } },
    { to: { name: 'Город', country: { ru: {} } } }, { source: {} }, { nights: {} },
    { departDate: '2027-02-29' }, { departDate: '2027-13' }];
  const mixed = { ...input, deals: [good, ...malformed.map(data => ({ ...good, ...data }))] };
  assert.deepEqual(normalizeFeed(mixed, now).deals, [good]);
});

const mirroredFeed = 'https://cdn.jsdelivr.net/gh/arar228/memora-solutions@travel-data/public/hot-deals.json';

async function loadTravelFeed(globals) {
  const { fetchTravelFeed } = await isolatedModule('src/pages/TravelRadar3/travelFeed.js', {
    '../../data/travelDeals.js': { normalizeFeed },
  }, { globals });
  return fetchTravelFeed;
}

test('live travel offers win without starting any backup requests', async () => {
  const input = { updatedAt: new Date().toISOString(), deals: [] };
  const urls = [];
  const fetchTravelFeed = await loadTravelFeed({ fetch: async url => {
    urls.push(url);
    return { ok: true, json: async () => input };
  } });
  assert.equal((await fetchTravelFeed(new AbortController().signal)).updatedAt, input.updatedAt);
  assert.deepEqual(urls, ['/api/travel/deals']);
});

test('a stale mirror cannot replace the valid local snapshot after an invalid API response', async () => {
  const urls = [];
  const input = { updatedAt: new Date().toISOString(), deals: [] };
  const fetchTravelFeed = await loadTravelFeed({ fetch: async url => {
    urls.push(url);
    if (url.startsWith('/api/')) return { ok: true, json: async () => ({ deals: null }) };
    if (url === mirroredFeed) return { ok: true, json: async () => ({ ...input, updatedAt: '2020-01-01' }) };
    await new Promise(resolve => setImmediate(resolve));
    return { ok: true, json: async () => input };
  } });
  assert.equal((await fetchTravelFeed(new AbortController().signal)).updatedAt, input.updatedAt);
  assert.deepEqual(urls, ['/api/travel/deals', '/hot-deals.json', mirroredFeed]);
});

test('a stalled origin recovers from the public mirror and releases the other requests', async () => {
  const urls = [];
  const aborted = [];
  const timers = [];
  const input = { updatedAt: new Date().toISOString(), deals: [] };
  const fetchTravelFeed = await loadTravelFeed({
    setTimeout: (callback, ms) => { timers.push({ callback, ms }); return timers.length; },
    clearTimeout: id => { timers[id - 1].cleared = true; },
    fetch: async (url, options) => {
      urls.push(url);
      if (url === mirroredFeed) {
        assert.equal(options.credentials, 'omit');
        assert.equal(options.referrerPolicy, 'no-referrer');
        return { ok: true, json: async () => input };
      }
      return new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => { aborted.push(url); reject(options.signal.reason); });
      });
    },
  });
  const result = fetchTravelFeed(new AbortController().signal);
  assert.deepEqual(urls, ['/api/travel/deals']);
  timers[0].callback();
  assert.equal((await result).updatedAt, input.updatedAt);
  assert.deepEqual(urls, ['/api/travel/deals', '/hot-deals.json', mirroredFeed]);
  assert.deepEqual(aborted, ['/api/travel/deals', '/hot-deals.json']);
  assert.ok(timers.every(timer => timer.cleared));
  assert.ok(timers.reduce((sum, timer) => sum + timer.ms, 0) < 10_000);
});

test('canceling an in-flight offer request stops before fallback', async () => {
  const urls = [];
  const fetchTravelFeed = await loadTravelFeed({ fetch: (url, { signal }) => {
    urls.push(url);
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  } });
  const controller = new AbortController();
  const result = fetchTravelFeed(controller.signal);
  controller.abort();
  await assert.rejects(result, { name: 'AbortError' });
  await assert.rejects(fetchTravelFeed(controller.signal), { name: 'AbortError' });
  assert.deepEqual(urls, ['/api/travel/deals']);
});

test('the Telegram button only opens a scoped link for the configured bot', () => {
  const user = 'example_test_bot';
  const telegramUrl = 'https://t.me/' + user + '?start=connect_' + 't'.repeat(32);
  const pending = { telegramUrl, telegramBotUsername: user };
  assert.equal(telegramPairingUrl(pending), telegramUrl);
  assert.equal(telegramPairingUrl({ telegramUrl }), '');
  assert.equal(telegramPairingUrl({ ...pending, telegramBotUsername: 'other_bot' }), '');
  assert.equal(telegramPairingUrl({ ...pending, telegramUrl: telegramUrl.replace('connect_', 'radar_') }), '');
  assert.equal(telegramPairingUrl({ ...pending, telegramConnected: true }), '');
  assert.equal(telegramPairingUrl({ telegramBotUsername: 'bad/path', telegramUrl: telegramUrl.replace(user, 'bad/path') }), '');
});

test('status polling backs off after failures, respects paid access, and checkout is never replayed on timeout', async () => {
  const paid = { status: 'canceling', currentPeriodEnd: new Date(Date.now() + 60_000).toISOString() };
  assert.ok(activeAccess(paid));
  assert.equal(activeAccess(paid, Date.now() + 61_000), false);
  assert.equal(statusDelay(paid), null);
  assert.equal(statusDelay({ status: 'canceling', currentPeriodEnd: '2000-01-01' }), null);
  assert.equal(statusDelay(null, 5), 60000);
  assert.equal(statusDelay({ status: 'awaiting_telegram' }), 5000);
  const choosing = { status: 'awaiting_payment' };
  assert.equal(statusDelay(choosing), 15000);
  assert.equal(statusDelay(choosing, 0, 0, true), 5000);
  assert.equal(statusDelay({ ...choosing, paymentPending: true }), 5000);
  assert.equal(statusDelay({ status: 'awaiting_telegram' }, 0, 24), 60000);
  assert.equal(statusDelay({ ...choosing, paymentReviewRequired: true }), null);
  let calls = 0;
  const { subscriptionRequest } = await isolatedModule('src/pages/TravelRadar3/travelApi.js', {}, {
    globals: { fetch: async (_url, { signal }) => {
      calls++;
      return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    } },
  });
  await assert.rejects(subscriptionRequest('/checkout', {}, { timeoutMs: 10 }), { name: 'AbortError' });
  assert.equal(calls, 1);
});
