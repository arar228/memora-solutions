import { lazy } from 'react';
import { loadWithDeadline } from './loadWithDeadline';

// A rejected chunk can be retried once. A stalled import is still running,
// so switch documents directly rather than running a second copy of the app.

const isChunkLoadError = (err) => {
    if (!err) return false;
    const msg = err.message || '';
    return (
        err.name === 'ChunkLoadError' ||
        /Loading chunk \d+ failed/.test(msg) ||
        /Unable to preload CSS/.test(msg) ||
        /Failed to fetch dynamically imported module/.test(msg) ||
        /Importing a module script failed/.test(msg)
    );
};

const RELOAD_FLAG = 'memora-chunk-reload';

const storage = {
    get() {
        try { return sessionStorage.getItem(RELOAD_FLAG); } catch { return null; }
    },
    set() {
        try {
            sessionStorage.setItem(RELOAD_FLAG, '1');
            return sessionStorage.getItem(RELOAD_FLAG) === '1';
        } catch { return false; }
    },
    clear() {
        try { sessionStorage.removeItem(RELOAD_FLAG); } catch { /* storage unavailable */ }
    },
};

export default function lazyWithRetry(importFn) {
    return lazy(async () => {
        const path = window.location.pathname;
        const recover = error => {
            if (window.location.pathname !== path || storage.get() || !storage.set()) throw error;
            if (!window.__memoraRetryRoute?.()) window.location.reload();
            return new Promise(() => {});
        };
        try {
            const mod = await loadWithDeadline(importFn);
            // Successful load — clear any sticky flag from a previous reload.
            storage.clear();
            return mod;
        } catch (err) {
            if (err?.name === 'RouteLoadTimeout') return recover(err);
            if (!isChunkLoadError(err)) throw err;

            // First retry after a short delay (often resolves transient network blips).
            try {
                await new Promise((r) => setTimeout(r, 1200));
                const mod = await loadWithDeadline(importFn);
                storage.clear();
                return mod;
            } catch (retryErr) {
                if (!isChunkLoadError(retryErr) && retryErr?.name !== 'RouteLoadTimeout') throw retryErr;
                return recover(retryErr);
            }
        }
    });
}
