import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MessageCircle, Send } from 'lucide-react';
import AnimatedSection from '../../shared/AnimatedSection';
import KanbanBoard from '../../shared/KanbanBoard';
import KanbanChat from '../../shared/KanbanChat';
import { contactError, contactRequest, getChatSession, newId, sendContact, temporaryChatHint } from '../../shared/contactApi';
import { readBrowserValue, saveBrowserValue } from '../../shared/browserStorage';
import useMessageFeed from '../../shared/useMessageFeed';
import { MAX_MESSAGE_LENGTH } from '../../data/projectInquiry';
import './KanbanPage.css';

const NAME_KEY = 'memora-question-name';

export default function KanbanPage() {
    const { t, i18n } = useTranslation();
    const lang = i18n.language === 'en' ? 'en' : 'ru';
    const [{ value: visitorId, area: chatStorage }] = useState(getChatSession);
    const [params, setParams] = useSearchParams();
    const chatMode = params.get('mode') === 'personal' ? 'personal' : 'general';
    const [board, setBoard] = useState(null);
    const [boardFailed, setBoardFailed] = useState(false);
    const [boardAttempt, setBoardAttempt] = useState(0);
    // Older versions remembered one name for both audiences. Only reuse it
    // privately. A public display name must have been chosen in public chat.
    const [names, setNames] = useState(() => ({
        personal: readBrowserValue(NAME_KEY) || '',
        general: readBrowserValue(NAME_KEY + '-public') || '',
    }));
    const name = names[chatMode];
    const [drafts, setDrafts] = useState({});
    const [website, setWebsite] = useState('');
    const [privacyConsent, setPrivacyConsent] = useState(false);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const formStartedAt = useRef(0);
    const attempt = useRef(null);
    const text = drafts[chatMode] || '';
    const feed = useMessageFeed(chatMode, visitorId, sending);
    useEffect(() => { formStartedAt.current = Date.now(); }, []);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        setBoardFailed(false);
        contactRequest('/api/kanban/board', { signal })
            .then(({ board: next }) => {
                if (!['potential', 'inProgress', 'closed'].every(key => Array.isArray(next?.[key]))) {
                    throw new Error('INVALID_BOARD');
                }
                if (!signal.aborted) setBoard(next);
            })
            .catch(() => { if (!signal.aborted) setBoardFailed(true); });
        return () => controller.abort();
    }, [boardAttempt]);

    const selectMode = mode => {
        if (sending || mode === chatMode) return;
        const next = new URLSearchParams(params);
        next.set('mode', mode);
        setParams(next, { replace: true });
        setPrivacyConsent(false);
        setError('');
        setNotice('');
    };

    const sendMessage = async () => {
        if (sending || text.trim().length < 2 || !privacyConsent) return;
        setSending(true);
        setError('');
        setNotice('');
        try {
            const payload = { mode: chatMode, clientId: visitorId, text, name, website, privacyConsent };
            const key = JSON.stringify(payload);
            if (attempt.current?.key !== key) attempt.current = { key, id: newId() };
            const { message } = await sendContact({
                ...payload, startedAt: formStartedAt.current, submissionId: attempt.current.id,
            });
            attempt.current = null;
            feed.append(message);
            setDrafts(current => ({ ...current, [chatMode]: '' }));
            saveBrowserValue(chatMode === 'general' ? NAME_KEY + '-public' : NAME_KEY, name.trim().slice(0, 40));
            formStartedAt.current = Date.now();
            setNotice(lang === 'ru' ? 'Сообщение отправлено' : 'Message sent');
        } catch (err) {
            if (err.message === 'FORM_TIME') formStartedAt.current = Date.now();
            setError(contactError(err, lang));
        } finally {
            setSending(false);
        }
    };

    const boardLabels = {
        label: t('kanban.boardLabel'),
        title: t('kanban.boardTitle'),
        description: t('kanban.boardDesc'),
        potential: t('kanban.potential'),
        potentialDescription: '',
        inProgress: t('kanban.inProgress'),
        inProgressDescription: '',
        closed: t('kanban.closedTitle'),
        closedDescription: '',
        empty: t('kanban.emptyColumn'),
        task: lang === 'ru' ? 'Задача' : 'Task',
    };
    const chatLabels = {
        title: t('kanban.chatTitle'),
        general: t('kanban.generalChat'),
        personal: t('kanban.personalChat'),
        personalHelp: temporaryChatHint(chatStorage, lang) || t('kanban.personalHelp'),
        generalHelp: t('kanban.generalHelp'),
        loading: t('kanban.loading'),
        empty: t('kanban.emptyChat'),
        manager: lang === 'ru' ? 'Команда Memora' : 'Memora team',
        visitor: lang === 'ru' ? 'Посетитель' : 'Visitor',
    };

    return (
        <div className="kanban-page question-page">
            <div className="container question-page__container">
                <AnimatedSection>
                    <header className="question-hero">
                        <span className="question-hero__eyebrow"><MessageCircle size={15} /> Memora Solutions</span>
                        <h1>{t('kanban.pageTitle')}</h1>
                        <p>{t('kanban.pageSubtitle')}</p>
                    </header>
                </AnimatedSection>

                <AnimatedSection delay={0.05}>
                    <div className="memora-workspace question-workspace">
                        <KanbanChat
                            labels={chatLabels}
                            lang={lang}
                            mode={chatMode}
                            onModeChange={selectMode}
                            messages={feed.messages}
                            loading={feed.loading}
                            disabled={sending}
                            composer={(
                                <>
                                    <input
                                        key={chatMode}
                                        value={name}
                                        autoComplete="off"
                                        disabled={sending}
                                        maxLength={40}
                                        aria-label={t('kanban.nameLabel')}
                                        placeholder={t('kanban.namePlaceholder')}
                                        onChange={event => setNames({ ...names, [chatMode]: event.target.value })}
                                    />
                                    <textarea
                                        value={text}
                                        disabled={sending}
                                        maxLength={MAX_MESSAGE_LENGTH}
                                        aria-label={t('kanban.messageLabel')}
                                        placeholder={t('kanban.messagePlaceholder')}
                                        onChange={event => {
                                            const value = event.target.value;
                                            setDrafts(current => ({ ...current, [chatMode]: value }));
                                            setNotice('');
                                            setError('');
                                            if (Date.now() - formStartedAt.current > 90 * 60_000) formStartedAt.current = Date.now();
                                        }}
                                        onKeyDown={event => {
                                            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                                                event.preventDefault();
                                                sendMessage();
                                            }
                                        }}
                                    />
                                    <label className="memora-chat__honeypot" aria-hidden="true">
                                        Website<input tabIndex={-1} autoComplete="off" value={website}
                                            onChange={event => setWebsite(event.target.value)} />
                                    </label>
                                    <label className="memora-chat__consent">
                                        <input type="checkbox" disabled={sending} checked={privacyConsent} onChange={event => setPrivacyConsent(event.target.checked)} />
                                        <span>{lang === 'ru' ? 'Согласен на обработку данных' : 'I agree to data processing'} · <a href="/privacy" target="_blank" rel="noopener noreferrer">{lang === 'ru' ? 'политика' : 'policy'}</a></span>
                                    </label>
                                    <button type="button" onClick={sendMessage}
                                        disabled={sending || text.trim().length < 2 || !privacyConsent}>
                                        <Send size={14} /> {sending ? t('kanban.sending') : t('kanban.send')}
                                    </button>
                                    <div className="memora-chat__status" role="status">
                                        <span>{text.length}/{MAX_MESSAGE_LENGTH}</span>
                                        {error && <strong className="is-error">{error}</strong>}
                                        {!error && feed.failed && <strong className="is-error">{t('kanban.chatFailed')}</strong>}
                                        {!error && !feed.failed && notice && <strong>{notice}</strong>}
                                    </div>
                                </>
                            )}
                        />
                        {boardFailed && <p role="alert">{t('kanban.boardFailed')}{' '}
                            <button type="button" onClick={() => setBoardAttempt(n => n + 1)}>{t('kanban.retry')}</button></p>}
                        {board && <KanbanBoard
                            board={board}
                            labels={boardLabels}
                            lang={lang}
                            visibleColumns={['potential', 'inProgress']}
                            showIntro={false}
                            variant="workspace"
                        />}
                    </div>
                </AnimatedSection>

                {board && <AnimatedSection delay={0.1}>
                    <section className="question-archive" aria-labelledby="question-archive-title">
                        <div className="question-archive__header">
                            <h2 id="question-archive-title">{t('kanban.closedTitle')}</h2>
                        </div>
                        <KanbanBoard
                            board={board}
                            labels={boardLabels}
                            lang={lang}
                            visibleColumns={['closed']}
                            showIntro={false}
                            variant="archive"
                        />
                    </section>
                </AnimatedSection>}
            </div>
        </div>
    );
}
