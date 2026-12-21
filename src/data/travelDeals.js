// Feed timestamps and departure dates must agree in the browser, API and bot.
function validPlace(place) {
    return place === null || place === undefined || (typeof place === 'object'
        && !Array.isArray(place) && typeof place.name === 'string'
        && (place.code == null || typeof place.code === 'string')
        && (place.country?.ru == null || typeof place.country.ru === 'string')
        && (place.country?.en == null || typeof place.country.en === 'string'));
}

function validDeparture(value, today) {
    if (!value) return true;
    if (typeof value !== 'string') return false;
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return value >= today.slice(0, 7);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < today) return false;
    const date = new Date(value + 'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// Same freshness window as scripts/validate-feeds.js. An old build must not
// present expired offers as current even when the network is unavailable.
export function normalizeFeed(input, now = Date.now()) {
    const updated = Date.parse(input?.updatedAt);
    if (!Array.isArray(input?.deals) || !Number.isFinite(updated)
        || updated < now - 86_400_000 || updated > now + 5 * 60_000) {
        throw new Error('STALE_OR_INVALID_FEED');
    }
    const today = new Date(now).toISOString().slice(0, 10);
    const deals = input.deals.filter(deal => {
        if (!deal || !['flight', 'tour'].includes(deal.type)
            || typeof deal.link !== 'string' || !/^https?:\/\//i.test(deal.link)
            || !Number.isFinite(deal.price) || deal.price <= 0) return false;
        if (!validPlace(deal.from) || !validPlace(deal.to)) return false;
        if (deal.connections != null && (!Array.isArray(deal.connections)
            || deal.connections.some(item => !item || !validPlace(item)))) return false;
        if (['date', 'arrivalDate', 'returnDate', 'affiliateBrand', 'source', 'text']
            .some(key => deal[key] != null && typeof deal[key] !== 'string')) return false;
        if (['nights', 'savings', 'discount'].some(key => deal[key] != null && !Number.isFinite(deal[key]))) return false;
        return validDeparture(deal.departDate, today);
    });
    if (input.deals.length && !deals.length) throw new Error('NO_CURRENT_OFFERS');
    return { deals, updatedAt: input.updatedAt };
}
