import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWithDeadline } from '../src/shared/loadWithDeadline.js';
import { isolatedModule } from './helpers/isolated.mjs';

test('route deadline returns loaded modules and preserves import errors', async () => {
  const value={default:'page'};
  assert.equal(await loadWithDeadline(()=>Promise.resolve(value),100),value);
  const error=new Error('Chunk fetch failed');
  await assert.rejects(loadWithDeadline(()=>{throw error;},100),candidate=>candidate===error);
});

test('a stalled route rejects within its deadline and a late result stays ignored', async () => {
  let resolve;
  const pending=new Promise(done=>{resolve=done;});
  await assert.rejects(loadWithDeadline(()=>pending,10),{name:'RouteLoadTimeout'});
  resolve({default:'late page'});
  await Promise.resolve();
});

test('one stalled lazy import can change source only once, without reloading an unrelated page', async () => {
  const flag = new Map();
  let recoveries = 0;
  const window = {
    location: { pathname: '/travel-radar', reload: () => assert.fail('same source') },
    __memoraRetryRoute: () => { recoveries++; return true; },
  };
  const sessionStorage = {
    getItem: key => flag.get(key), setItem: (key, value) => flag.set(key, value), removeItem: key => flag.delete(key),
  };
  const { default: lazy } = await isolatedModule('src/shared/lazyWithRetry.js', {
    react: { lazy: fn => fn },
    './loadWithDeadline': { loadWithDeadline },
  }, { globals: { window, sessionStorage } });
  const timeout = Object.assign(new Error('timeout'), { name: 'RouteLoadTimeout' });
  const fallback = lazy(() => { throw timeout; });
  void fallback();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(recoveries, 1);
  await assert.rejects(fallback(), { name: 'RouteLoadTimeout' });
  assert.equal(recoveries, 1);
  await lazy(() => ({ default: 'page' }))();
  assert.equal(flag.size, 0);
  await assert.rejects(lazy(() => { window.location.pathname = '/'; throw timeout; })(), { name: 'RouteLoadTimeout' });
  sessionStorage.setItem = () => { throw new Error('private browsing'); };
  await assert.rejects(fallback(), { name: 'RouteLoadTimeout' });
  assert.equal(recoveries, 1);
});
