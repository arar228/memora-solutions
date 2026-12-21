// Small pure formatting helpers for Travel Radar 3.0.

// Share the formatters across rows. Calendar dates without a time belong
// to the departure city and must keep their day in every browser time zone.
const formats = new Map();
function formatters(lang) {
    const locale = lang === 'ru' ? 'ru-RU' : 'en-US';
    if (!formats.has(locale)) {
        const day = { day: 'numeric', month: 'short' };
        const clock = { hour: '2-digit', minute: '2-digit' };
        const date = options => new Intl.DateTimeFormat(locale, options);
        formats.set(locale, {
            price: new Intl.NumberFormat(locale),
            month: date({ month: 'short', year: 'numeric', timeZone: 'UTC' }),
            calendar: date({ ...day, timeZone: 'UTC' }),
            published: date(day),
            timestamp: date({ ...day, ...clock }),
            full: date({ day: 'numeric', month: 'numeric', year: 'numeric', ...clock, second: '2-digit' }),
        });
    }
    return formats.get(locale);
}

export const fmtPrice = (n, lang) =>
    formatters(lang).price.format(Math.round(Number(n) || 0)) + ' ₽';

export function formatDealDate(value, lang, { withTime = false, full = false } = {}) {
    if (!value) return '';
    const timestamp = Date.parse(value);
    if (!Number.isFinite(timestamp)) return '';
    const format = formatters(lang);
    if (/^\d{4}-\d{2}$/.test(value)) return format.month.format(timestamp);
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return format.calendar.format(timestamp);
    return (full ? format.full : withTime ? format.timestamp : format.published).format(timestamp);
}

// 'YYYY-MM-DD' (or ISO) → 'DD.MM'
export const fmtDay = (s) => {
    const d = String(s || '').slice(0, 10);
    return d.length >= 10 ? `${d.slice(8, 10)}.${d.slice(5, 7)}` : (s || '');
};

// dates range label: '17.07 → 24.08' or just '17.07'
export const fmtDates = (dep, ret) => (ret ? `${fmtDay(dep)} → ${fmtDay(ret)}` : fmtDay(dep));

export const pct = (d) => Math.round((Number(d) || 0) * 100);
