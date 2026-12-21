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

export async function fetchTravelFeed(signal) {
    for (const endpoint of ['/api/travel/deals', '/hot-deals.json']) {
        if (signal.aborted) throw signal.reason;
        const controller = new AbortController();
        const abort = () => controller.abort();
        signal.addEventListener('abort', abort);
        const timer = setTimeout(abort, 5000);
        try {
            const response = await fetch(endpoint, {
                cache: 'no-cache', headers: { Accept: 'application/json' }, signal: controller.signal,
            });
            if (!response.ok) throw new Error('FEED_UNAVAILABLE');
            return normalizeFeed(await response.json());
        } catch (error) {
            if (signal.aborted || endpoint === '/hot-deals.json') throw error;
        } finally {
            clearTimeout(timer);
            signal.removeEventListener('abort', abort);
        }
    }
}
