import { useLayoutEffect, useRef } from 'react';
import { LockKeyhole, MessageCircle } from 'lucide-react';
import './KanbanWorkspace.css';

const timeOptions = { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' };
const time = { ru: new Intl.DateTimeFormat('ru-RU', timeOptions), en: new Intl.DateTimeFormat('en-US', timeOptions) };

export default function KanbanChat({
    labels,
    lang = 'ru',
    mode,
    onModeChange,
    messages = [],
    loading = false,
    personalCount,
    modeExtra,
    composer,
    renderMessageControls,
    disabled = false,
    conversationId,
}) {
    const log = useRef(null);
    const following = useRef(true);
    const lastId = messages.at(-1)?.id;
    useLayoutEffect(() => {
        following.current = true;
    }, [mode, conversationId]);
    useLayoutEffect(() => {
        const el = log.current;
        if (el && following.current) el.scrollTop = el.scrollHeight;
    }, [lastId, mode, conversationId]);

    return (
        <section className="memora-chat" aria-labelledby="memora-chat-title">
            <header className="memora-chat__header">
                <span className="memora-chat__icon"><MessageCircle size={17} /></span>
                <div className="memora-chat__heading">
                    <h2 id="memora-chat-title">{labels.title}</h2>
                </div>
            </header>

            <div className="memora-chat__tabs" role="group" aria-label={labels.title}>
                <button
                    className={mode === 'general' ? 'is-active' : ''}
                    type="button"
                    disabled={disabled}
                    aria-pressed={mode === 'general'}
                    onClick={() => onModeChange('general')}
                >
                    <MessageCircle size={13} /> {labels.general}
                </button>
                <button
                    className={`memora-chat__personal-tab ${mode === 'personal' ? 'is-active' : ''}`}
                    type="button"
                    disabled={disabled}
                    aria-pressed={mode === 'personal'}
                    onClick={() => onModeChange('personal')}
                >
                    <LockKeyhole size={13} />
                    {labels.personal}
                    {Number.isFinite(personalCount) ? ` · ${personalCount}` : ''}
                </button>
            </div>

            {labels.generalHelp && <p className="memora-chat__hint">{mode === 'general' ? labels.generalHelp : labels.personalHelp}</p>}
            {modeExtra}

            <div className="memora-chat__messages" role="log" ref={log} onScroll={event => {
                const el = event.currentTarget;
                following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
            }}>
                {loading && <p className="memora-chat__empty">{labels.loading}</p>}
                {!loading && messages.length === 0 && (
                    <p className="memora-chat__empty">{labels.empty}</p>
                )}
                {messages.map(message => {
                    const manager = message.author === 'manager';
                    const timestamp = Date.parse(message.createdAt);
                    return (
                        <article
                            key={message.id}
                            className={`memora-chat__message ${manager ? 'is-manager' : ''}`}
                        >
                            <div className="memora-chat__message-meta">
                                <span>
                                    {manager ? labels.manager : message.name || labels.visitor}
                                    {Number.isFinite(timestamp) && ' · ' + time[lang].format(timestamp)}
                                </span>
                                {renderMessageControls?.(message)}
                            </div>
                            <p>{message.text}</p>
                        </article>
                    );
                })}
            </div>

            <div className="memora-chat__composer">{composer}</div>
        </section>
    );
}
