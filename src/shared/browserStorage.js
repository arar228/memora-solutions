// Web storage may throw on access as well as on writes (private tabs, quotas).
const temporary = new Map();
const readOrder = ['sessionStorage', 'localStorage'];

function readStoredEntry(key) {
    // A tab may have a newer fallback if the persistent value is read-only.
    for (const area of readOrder) {
        try {
            const value = window[area].getItem(key);
            if (value !== null) return { value, area };
        } catch { /* Storage is disabled. */ }
    }
    return null;
}

export function readBrowserEntry(key) {
    if (temporary.has(key)) return { value: temporary.get(key), area: 'memory' };
    return readStoredEntry(key);
}

export function readBrowserValue(key) {
    return readBrowserEntry(key)?.value ?? null;
}

export function saveBrowserValue(key, value) {
    for (const area of ['localStorage', 'sessionStorage']) {
        try {
            const store = window[area];
            if (store.getItem(key) !== value) store.setItem(key, value);
            if (store.getItem(key) !== value) continue;
        } catch { continue; }
        if (area === 'localStorage') {
            try { window.sessionStorage.removeItem(key); } catch { /* Verify below. */ }
        }
        // Check the actual reload path. Some browsers silently ignore writes.
        const saved = readStoredEntry(key);
        if (saved?.value !== value) continue;
        temporary.delete(key);
        return saved.area;
    }
    temporary.set(key, value);
    return 'memory';
}

export function removeBrowserValue(key, expected) {
    if (temporary.get(key) === expected) temporary.delete(key);
    for (const area of readOrder) {
        try {
            // A response for an expired subscription may arrive after a
            // different tab has already saved a new subscription.
            if (window[area].getItem(key) === expected) window[area].removeItem(key);
        } catch { /* Storage is disabled. */ }
    }
}
