import { normalizeFeed } from '../../data/travelDeals.js';

export function normalizePlaceQuery(value) {
    return String(value || '').toLocaleLowerCase('ru').replace(/ё/g, 'е').trim();
}

export function filterPlaceOptions(options, query) {
    const term = normalizePlaceQuery(query);
    if (!term) return options.slice(0, 18);
    // Match the name first, then the country / airport code. A country
    // should stay selectable even when it contains more than 18 cities.
    const exact = [];
    const prefixes = [];
    const related = [];
    for (const option of options) {
        const label = normalizePlaceQuery(option.label);
        if (label === term) exact.push(option);
        else if (label.startsWith(term)) prefixes.push(option);
        else if (option.searchText.includes(term)) related.push(option);
    }
    return [...exact, ...prefixes, ...related].slice(0, 18);
}

// Only public offers can use this mirror. It stays reachable when requests
// on the site's existing connection time out, and carries no visitor data.
const publicMirror = 'https://cdn.jsdelivr.net/gh/arar228/memora-solutions@travel-data/public/hot-deals.json';

async function readOffers(endpoint, signal) {
    const response = await fetch(endpoint, {
        cache: 'no-cache', credentials: 'omit', referrerPolicy: 'no-referrer',
        headers: { Accept: 'application/json' }, signal,
    });
    if (!response.ok) throw new Error('FEED_UNAVAILABLE');
    return normalizeFeed(await response.json());
}

async function firstAvailable(endpoints, signal, timeout) {
    if (signal.aborted) throw signal.reason;
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener('abort', abort);
    const timer = setTimeout(abort, timeout);
    try {
        const requests = endpoints.map(endpoint => readOffers(endpoint, controller.signal));
        return await Promise.any(requests);
    } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        abort(); // Cancel an outstanding mirror request after the first valid result.
    }
}

export async function fetchTravelFeed(signal) {
    try {
        return await firstAvailable(['/api/travel/deals'], signal, 3000);
    } catch (error) {
        if (signal.aborted) throw signal.reason ?? error;
        return firstAvailable(['/hot-deals.json', publicMirror], signal, 4500);
    }
}
