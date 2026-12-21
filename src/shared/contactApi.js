import { readBrowserEntry, saveBrowserValue } from './browserStorage.js';

const CLIENT_KEY = 'memora-question-client';

export function newId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function getChatSession() {
    const stored = readBrowserEntry(CLIENT_KEY);
    if (stored && /^[a-zA-Z0-9_-]{16,80}$/.test(stored.value)) return stored;
    const value = newId();
    return { value, area: saveBrowserValue(CLIENT_KEY, value) };
}

export function temporaryChatHint(area, lang) {
    if (area === 'sessionStorage') return lang === 'ru'
        ? 'Личный чат доступен до закрытия этой вкладки.'
        : 'Private chat is available until you close this tab.';
    if (area === 'memory') return lang === 'ru'
        ? 'Браузер блокирует сохранение данных. Доступ к чату пропадёт при перезагрузке или закрытии страницы.'
        : 'Browser storage is blocked. Reloading or closing this page will end access to this chat.';
    return '';
}

export async function contactRequest(path, { signal, ...options } = {}) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timeout = setTimeout(abort, 15000);
    if (signal?.aborted) abort();
    signal?.addEventListener('abort', abort);
    try {
        const response = await fetch(path, {
            cache: 'no-store', ...options, signal: controller.signal,
            headers: { 'Content-Type': 'application/json', ...options.headers },
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data) {
            const error = new Error(data?.code || 'REQUEST_FAILED');
            error.retryAfterSeconds = Number(data?.retryAfterSeconds);
            error.status = response.status;
            throw error;
        }
        return data;
    } finally {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', abort);
    }
}

export async function sendContact(payload) {
    const result = await contactRequest('/api/kanban/messages', {
        method: 'POST', body: JSON.stringify(payload),
    });
    const { message } = result;
    if (!message?.id || message.mode !== payload.mode
        || (payload.mode === 'personal' && message.conversationId !== payload.clientId)
        || (payload.inquiry && (message.kind !== 'project' || message.submissionId !== payload.submissionId))) {
        throw new Error('UNCONFIRMED');
    }
    return result;
}

export function contactError(error, lang) {
    const ru = lang === 'ru';
    const wait = error.retryAfterSeconds;
    if (wait > 0) return ru ? 'Повторите отправку через ' + wait + ' сек.' : 'Try again in ' + wait + 's.';
    if (error.message === 'FORM_TIME') return ru
        ? 'Проверьте время на устройстве и повторите отправку через пару секунд.'
        : 'Check your device clock and try again in a few seconds.';
    if (error.status === 400) return ru ? 'Проверьте текст и контакт.' : 'Check the message and contact details.';
    return ru ? 'Сервер не подтвердил отправку. Текст сохранён в форме. Повторите попытку.'
        : 'Delivery was not confirmed. Your draft is still here. Please try again.';
}
