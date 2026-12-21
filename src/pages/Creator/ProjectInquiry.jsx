import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, AtSign, CircleCheck, Mail, Phone, Send } from 'lucide-react';
import { goalBrief, goalFromSearch } from '../AttentionLab/journey';
import { MAX_MESSAGE_LENGTH, MIN_PROJECT_LENGTH, validContact } from '../../data/projectInquiry';
import { contactError, getChatSession, newId, sendContact, temporaryChatHint } from '../../shared/contactApi';

const icons = { phone: Phone, email: Mail, telegram: AtSign };
const invalidContact = {
    ru: {
        phone: 'Введите 11 цифр, начиная с +7 или 8.',
        email: 'Укажите почту в формате name@example.ru.',
        telegram: 'Укажите ник из 5–32 латинских букв, цифр или знаков _.',
    },
    en: {
        phone: 'Enter 11 digits starting with +7 or 8.',
        email: 'Enter an email such as name@example.com.',
        telegram: 'Use 5–32 Latin letters, digits or underscores.',
    },
};

export default function ProjectInquiry({ copy, lang }) {
    const [name, setName] = useState('');
    const [request, setRequest] = useState(() => goalBrief(goalFromSearch(window.location.search)?.id, lang));
    const [method, setMethod] = useState('phone');
    const [contacts, setContacts] = useState({});
    const [privacyConsent, setPrivacyConsent] = useState(false);
    const [status, setStatus] = useState('idle');
    const [chatStorage, setChatStorage] = useState('');
    const [error, setError] = useState('');
    const startedAt = useRef(0);
    const attempt = useRef(null);
    const sending = status === 'sending';
    const contact = contacts[method] || '';
    const overLimit = request.length > MAX_MESSAGE_LENGTH;
    const requestValid = !overLimit && request.trim().length >= MIN_PROJECT_LENGTH;
    const lengthError = lang === 'ru' ? 'Сократите описание до 1200 символов.' : 'Shorten the description to 1200 characters.';
    const contactValid = validContact(method, contact);
    const placeholders = { phone: copy.phonePlaceholder, email: copy.emailPlaceholder, telegram: copy.telegramPlaceholder };
    useEffect(() => { startedAt.current = Date.now(); }, []);

    const edit = () => {
        if (status !== 'idle') setStatus('idle');
        if (error) setError('');
        if (Date.now() - startedAt.current > 90 * 60_000) startedAt.current = Date.now();
    };

    const submit = async event => {
        event.preventDefault();
        if (sending) return;
        const form = event.currentTarget;
        if (!requestValid || !contactValid || !privacyConsent) {
            setStatus('invalid');
            setError(overLimit ? lengthError : !requestValid ? copy.short : !contactValid ? invalidContact[lang][method] : copy.consentError);
            form.elements.namedItem(!requestValid ? 'task' : !contactValid ? 'contact' : 'consent')?.focus();
            return;
        }
        setStatus('sending');
        setError('');
        try {
            const session = getChatSession();
            const payload = {
                mode: 'personal', clientId: session.value, name: name.trim(), text: request.trim(),
                inquiry: { method, contact: contact.trim() }, privacyConsent,
            };
            const key = JSON.stringify(payload);
            if (attempt.current?.key !== key) attempt.current = { key, id: newId() };
            await sendContact({
                ...payload, website: form.elements.namedItem('website').value,
                startedAt: startedAt.current, submissionId: attempt.current.id,
            });
            attempt.current = null;
            setChatStorage(session.area);
            setStatus('success');
            setName('');
            setRequest('');
            setContacts({});
            setPrivacyConsent(false);
            startedAt.current = Date.now();
        } catch (err) {
            if (err.message === 'FORM_TIME') startedAt.current = Date.now();
            setStatus('idle');
            setError(contactError(err, lang));
        }
    };

    return (
        <form className="portfolio-inquiry" onSubmit={submit} onChange={edit} noValidate aria-busy={sending}>
            <label>
                <span>{copy.name}</span>
                <input name="name" autoComplete="name" value={name} disabled={sending} maxLength={40}
                    placeholder={copy.namePlaceholder} onChange={event => setName(event.target.value)} />
            </label>
            <label className="portfolio-inquiry__request">
                <span>{copy.request}</span>
                <textarea name="task" required disabled={sending} value={request}
                    aria-invalid={overLimit || (status === 'invalid' && !requestValid)} aria-describedby="inquiry-count inquiry-feedback"
                    placeholder={copy.requestPlaceholder} onChange={event => setRequest(event.target.value)} />
                <span id="inquiry-count">{overLimit ? lengthError : requestValid ? '' : copy.minimum}{' '}{request.length} / {MAX_MESSAGE_LENGTH}</span>
            </label>
            <fieldset disabled={sending}>
                <legend>{copy.method}</legend>
                <div className="portfolio-inquiry__methods">
                    {Object.keys(icons).map(item => {
                        const Icon = icons[item];
                        return <button key={item} type="button" aria-pressed={method === item}
                            className={method === item ? 'is-active' : ''} onClick={() => {
                                if (item !== method) { edit(); setMethod(item); }
                            }}><Icon size={18} /> {copy[item]}</button>;
                    })}
                </div>
            </fieldset>
            <label className="portfolio-inquiry__contact">
                <span>{copy[method]}</span>
                <input key={method} name="contact" required disabled={sending} value={contact}
                    placeholder={placeholders[method]} aria-describedby="inquiry-feedback"
                    aria-invalid={status === 'invalid' && !contactValid}
                    autoComplete={method === 'phone' ? 'tel' : method === 'email' ? 'email' : 'off'}
                    type={method === 'phone' ? 'tel' : method === 'email' ? 'email' : 'text'}
                    onChange={event => setContacts({ ...contacts, [method]: event.target.value })} />
            </label>
            <input name="website" type="text" tabIndex={-1} aria-hidden="true" hidden autoComplete="off" />
            <label className="portfolio-inquiry__consent">
                <input name="consent" type="checkbox" required disabled={sending} checked={privacyConsent}
                    onChange={event => setPrivacyConsent(event.target.checked)} />
                <span>{copy.privacy}. <a href="/privacy" target="_blank" rel="noopener noreferrer">{copy.privacyLink}</a></span>
            </label>
            <button className="portfolio-inquiry__submit" type="submit" disabled={sending || !privacyConsent}>
                <Send size={20} /> {sending ? copy.sending : copy.submit}
            </button>
            <div className="portfolio-inquiry__feedback" id="inquiry-feedback" aria-live="polite">
                {status === 'success' && <span><CircleCheck size={18} /> {copy.success} {temporaryChatHint(chatStorage, lang)}</span>}
                {error && <strong>{error}</strong>}
                <Link to="/kanban?mode=personal">{copy.questionLink} <ArrowRight size={18} /></Link>
            </div>
        </form>
    );
}
