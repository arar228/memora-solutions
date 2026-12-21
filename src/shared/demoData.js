// The web demos use the visitor's calendar and keep their own data locally.
export function localDate(daysAhead = 0, birthYear, now = new Date()) {
    const value = new Date(now);
    value.setDate(value.getDate() + daysAhead);
    if (birthYear) value.setFullYear(birthYear);
    const day = String(value.getDate()).padStart(2, '0');
    const month = String(value.getMonth() + 1).padStart(2, '0');
    return [value.getFullYear(), month, day].join('-');
}

export function isCalendarDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
    const date = new Date(value + 'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseDemoAmount(input) {
    const text = String(input).trim();
    if (!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d{1,2})?$/.test(text)) return null;
    const value = Number(text.replace(/\s/g, '').replace(',', '.'));
    return value > 0 && Number.isSafeInteger(Math.round(value * 100)) ? value : null;
}

export function monthlyTotals(expenses, month) {
    const categories = new Map();
    let total = 0;
    for (const item of expenses) {
        if (item.date.slice(0, 7) !== month) continue;
        const cents = Math.round(item.amount * 100);
        total += cents;
        categories.set(item.category, (categories.get(item.category) || 0) + cents);
    }
    return {
        total: total / 100,
        grouped: Array.from(categories, ([key, amount]) => ({ key, value: amount / 100 }))
            .sort((a, b) => b.value - a.value),
    };
}

const isRecord = entry => typeof entry?.id === 'string' && entry.id.length > 0;

export function validDemoWallet(data, categories) {
    return ['₽', '$', '€'].includes(data?.currency) && Number.isFinite(data.budget) && data.budget > 0
        && Array.isArray(data.expenses) && data.expenses.every(item => isRecord(item)
            && Number.isFinite(item.amount) && item.amount > 0 && isCalendarDate(item.date)
            && typeof item.category === 'string' && Object.hasOwn(categories, item.category));
}

export function validDemoDates(data) {
    return typeof data?.sameDay === 'boolean' && typeof data.advance === 'boolean'
        && Array.isArray(data.contacts) && data.contacts.every(item => isRecord(item)
            && typeof item.name === 'string' && typeof item.relation === 'string' && isCalendarDate(item.birthday));
}
