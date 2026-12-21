// Shared by the form and the server. The contact is outside the task's budget.
export const MAX_MESSAGE_LENGTH = 1200;
export const MIN_PROJECT_LENGTH = 10;
export const CONTACT_LIMITS = Object.freeze({ phone: 30, email: 254, telegram: 33 });

export function validContact(method, contact) {
    if (typeof contact !== 'string' || /[\r\n]/.test(contact)) return false;
    const value = contact.trim();
    if (value.length > CONTACT_LIMITS[method]) return false;
    if (method === 'phone') {
        return /^(?:\+?7|8)[\d ()-]+$/.test(value) && value.replace(/\D/g, '').length === 11;
    }
    if (method === 'email') {
        const [local, domain, extra] = value.split('@');
        return Boolean(local && local.length <= 64 && domain?.includes('.') && extra === undefined
            && !/[\s<>]/.test(value) && !local.startsWith('.') && !local.endsWith('.') && !value.includes('..')
            && domain.split('.').every(part => /^[\p{L}\d-]{1,63}$/u.test(part) && !part.startsWith('-') && !part.endsWith('-')));
    }
    return method === 'telegram' && /^@?[a-zA-Z0-9_]{5,32}$/.test(value);
}

export function formatInquiry(text, { method, contact }) {
    if (!validContact(method, contact) || typeof text !== 'string') return null;
    const task = text.trim();
    if (task.length < MIN_PROJECT_LENGTH || task.length > MAX_MESSAGE_LENGTH) return null;
    const label = { phone: 'Телефон', email: 'Почта', telegram: 'Telegram' }[method];
    return task + '\n\n' + label + ': ' + contact.trim();
}
