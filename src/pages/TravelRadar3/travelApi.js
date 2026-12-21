// Never replay a mutation on timeout. A returned checkout URL and a paid
// subscription are separate states, both determined by the server.
export async function subscriptionRequest(action, payload, { signal, timeoutMs = 20000 } = {}) {
    const timerController = new AbortController();
    const abort = () => timerController.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener('abort', abort);
    const timer = setTimeout(abort, timeoutMs);
    try {
        const response = await fetch('/api/travel/subscriptions' + action, {
            method: 'POST', cache: 'no-store', signal: timerController.signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data) {
            const error = new Error(data?.error || 'REQUEST_FAILED');
            error.code = data?.code;
            error.status = response.status;
            throw error;
        }
        if (action === '/checkout') {
            if (data.confirmationUrl !== null && !/^https:\/\//.test(data.confirmationUrl)) throw new Error('REQUEST_FAILED');
        } else if (!data.subscription?.status || (!action && !data.token)) {
            throw new Error('REQUEST_FAILED');
        }
        return data;
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
    }
}

// Only use a server-issued, narrowly scoped link for this bot. Never rebuild a
// link from the browser's subscription key, including after a page reload.
export function telegramPairingUrl(subscription) {
    const username = subscription?.telegramBotUsername;
    if (!username || !/^[a-zA-Z0-9_]{5,32}$/.test(username)
        || subscription.telegramConnected || !subscription.telegramUrl) return '';
    const prefix = 'https://t.me/' + username + '?start=connect_';
    const url = subscription.telegramUrl;
    return typeof url === 'string' && url.startsWith(prefix) && /^[A-Za-z0-9_-]{32}$/.test(url.slice(prefix.length))
        ? url : '';
}

export function activeAccess(subscription, now = Date.now()) {
    return ['active', 'canceling'].includes(subscription?.status)
        && Date.parse(subscription.currentPeriodEnd) > now;
}

export function statusDelay(subscription, failures = 0, checks = 0, returning = false) {
    if (!subscription) return Math.min(60_000, 5000 * (2 ** failures));
    if (activeAccess(subscription) || ['canceled', 'canceling', 'past_due'].includes(subscription.status)
        || subscription.paymentReviewRequired) return null;
    // Choosing a payment method alone does not start a transaction. Prioritize
    // short waits for Telegram and the return from a submitted payment.
    if (checks >= 24) return 60_000;
    if (checks >= 12) return 15_000;
    if (subscription.status === 'awaiting_payment' && !returning && !subscription.paymentPending) return 15_000;
    return 5000;
}
