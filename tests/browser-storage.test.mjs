import test from 'node:test';
import assert from 'node:assert/strict';
import { isolatedModule } from './helpers/isolated.mjs';

const load = window => isolatedModule('src/shared/browserStorage.js', {}, { globals: { window } });

function store(initial = {}) {
    const data = new Map(Object.entries(initial));
    return {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, value),
        removeItem: key => data.delete(key),
    };
}

test('a checkout can return to a tab with a newer value than its read-only local store', async () => {
    const window = { localStorage: store({ token: 'expired' }), sessionStorage: store() };
    const write = window.localStorage.setItem;
    window.localStorage.setItem = () => { throw new Error('quota'); };
    const before = await load(window);
    assert.equal(before.saveBrowserValue('token', 'new'), 'sessionStorage');
    const after = await load(window);
    assert.equal(after.readBrowserValue('token'), 'new');
    window.localStorage.setItem = write;
    assert.equal(after.saveBrowserValue('token', 'next'), 'localStorage');
    assert.equal(window.sessionStorage.getItem('token'), null);
    assert.equal((await load(window)).readBrowserValue('token'), 'next');
});

test('silent writes cannot pass the checkout storage check or lose an in-memory chat', async () => {
    const window = { localStorage: store(), sessionStorage: store() };
    window.sessionStorage.setItem = window.localStorage.setItem = () => {};
    const client = await load(window);
    assert.equal(client.saveBrowserValue('token', 'new'), 'memory');
    assert.equal(client.readBrowserValue('token'), 'new');
    assert.equal((await load(window)).readBrowserEntry('token'), null);
    client.removeBrowserValue('token', 'new');
    assert.equal(client.readBrowserEntry('token'), null);
});

test('an expired response in one tab preserves a new subscription in another tab', async () => {
    const window = { localStorage: store({ token: 'new' }), sessionStorage: store({ token: 'old' }) };
    const client = await load(window);
    client.removeBrowserValue('token', 'old');
    assert.equal(client.readBrowserValue('token'), 'new');
    assert.equal(window.localStorage.getItem('token'), 'new');
    assert.equal(window.sessionStorage.getItem('token'), null);
});
