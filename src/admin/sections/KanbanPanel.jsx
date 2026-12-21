import { useEffect, useMemo, useRef, useState } from 'react';
import {
    Check, CheckCircle2, PencilLine, Plus, RefreshCw, Send, Trash2,
} from 'lucide-react';
import {
    Badge, Button, Input, Label,
} from '../../ui';
import { KANBAN_LIMITS } from '../../data/kanbanConfig';
import { MAX_MESSAGE_LENGTH } from '../../data/projectInquiry';
import useMessageFeed from '../../shared/useMessageFeed';
import { newId } from '../../shared/contactApi';
import { closeKanbanTask, moveKanbanTask } from '../../data/kanbanBoard';
import KanbanBoard from '../../shared/KanbanBoard';
import KanbanChat from '../../shared/KanbanChat';
import { adminApi } from '../api';

const COLUMNS = [
    { id: 'potential', label: 'Потенциальные задачи', limit: KANBAN_LIMITS.potential },
    { id: 'inProgress', label: 'В работе', limit: KANBAN_LIMITS.inProgress },
    { id: 'closed', label: 'Закрытые задачи', limit: null },
];

const emptyDraft = {
    title: '', dueDate: '', description: '', column: 'potential',
};

const BOARD_LABELS = {
    label: 'Рабочее пространство',
    title: 'Что будет дальше',
    description: 'Менеджер размещает до семи потенциальных и до трёх активных задач одновременно.',
    potential: 'Потенциальные задачи',
    potentialDescription: '',
    inProgress: 'В работе',
    inProgressDescription: '',
    closed: 'Закрытые задачи',
    closedDescription: '',
    empty: 'Следующая задача появится здесь.',
    task: 'Задача',
};

const CHAT_LABELS = {
    title: 'Разговор с командой',
    general: 'Общий',
    personal: 'Личный',
    loading: 'Загружаем диалог…',
    empty: 'Первое сообщение появится здесь.',
    manager: 'Команда Memora',
    visitor: 'Посетитель',
};

export default function KanbanPanel({ onPendingChange }) {
    const [board, setBoard] = useState(null);
    const [draft, setDraft] = useState(emptyDraft);
    const [syncState, setSyncState] = useState('loading');
    const [error, setError] = useState('');
    const [messageError, setMessageError] = useState('');
    const [chatMode, setChatMode] = useState('personal');
    const [selectedConversation, setSelectedConversation] = useState('');
    const [replies, setReplies] = useState({});
    const [replying, setReplying] = useState(false);
    const [editingTask, setEditingTask] = useState('');
    const [completionDraft, setCompletionDraft] = useState(null);
    const [createColumn, setCreateColumn] = useState('');

    const [refresh, setRefresh] = useState(0);
    const saved = useRef(null);
    const writes = useRef(Promise.resolve());
    const replyAttempt = useRef(new Map());
    const feed = useMessageFeed('admin', '', replying);
    const messages = feed.messages;
    const pendingWork = replying || syncState === 'saving' || (syncState === 'error' && !!board)
        || !!draft.title.trim() || Boolean(completionDraft?.description?.trim())
        || Object.values(replies).some(value => value.trim());

    useEffect(() => {
        onPendingChange?.(pendingWork);
        if (!pendingWork) return;
        const warn = event => {
            event.preventDefault();
            event.returnValue = true;
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [onPendingChange, pendingWork]);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        setSyncState('loading');
        adminApi.getKanbanBoard(signal)
            .then(payload => {
                if (signal.aborted) return;
                if (!payload?.board || !payload.revision) throw new Error('Проверьте доступ к доске.');
                saved.current = payload;
                setBoard(payload.board);
                setSyncState('saved');
                setError('');
            })
            .catch(err => {
                if (signal.aborted) return;
                setError(err.message);
                setSyncState('error');
            });
        return () => controller.abort();
    }, [refresh]);

    useEffect(() => {
        if (!board || saved.current?.board === board) return;
        setSyncState('saving');
        let current = true;
        const timer = setTimeout(() => {
            writes.current = writes.current.then(async () => {
                try {
                    const result = await adminApi.saveKanbanBoard(board, saved.current.revision);
                    if (!result?.revision) throw new Error('Сервер не подтвердил сохранение доски.');
                    saved.current = { board, revision: result.revision };
                    if (current) {
                        setSyncState('saved');
                        setError('');
                    }
                } catch (err) {
                    if (current) {
                        setError(err.message);
                        setSyncState('error');
                    }
                }
            });
        }, 450);
        return () => { current = false; clearTimeout(timer); };
    }, [board]);

    const load = () => {
        if ((board && board !== saved.current?.board || completionDraft?.description?.trim())
            && !window.confirm('Обновить доску и сбросить несохранённые изменения?')) return;
        setEditingTask('');
        setCompletionDraft(null);
        setRefresh(n => n + 1);
        feed.reload();
    };

    const conversations = useMemo(() => {
        const grouped = new Map();
        for (const message of messages) {
            if (message.mode !== 'personal') continue;
            const id = message.conversationId;
            const group = grouped.get(id) || { id, list: [], name: 'Диалог' };
            group.list.push(message);
            if (message.author === 'visitor' && message.name) group.name = message.name;
            grouped.set(id, group);
        }
        return [...grouped.values()]
            .map(({ id, list, name }) => ({
                id, list, last: list.at(-1),
                label: name + ' · ' + list[0].id.slice(0, 5),
            }))
            .sort((a, b) => new Date(b.last.createdAt) - new Date(a.last.createdAt));
    }, [messages]);

    useEffect(() => {
        if (chatMode === 'personal' && conversations.length
            && !conversations.some(item => item.id === selectedConversation)) {
            setSelectedConversation(conversations[0].id);
        }
    }, [chatMode, conversations, selectedConversation]);

    const selected = conversations.find(conversation => conversation.id === selectedConversation);
    const visibleMessages = chatMode === 'general' ? messages.filter(message => message.mode === 'general') : selected?.list || [];
    const recipient = chatMode === 'general' ? 'general' : selected?.id;
    const reply = recipient ? replies[recipient] || '' : '';
    const setReply = value => setReplies(current => ({ ...current, [recipient]: value }));

    const add = () => {
        const title = draft.title.trim();
        if (!title) return;
        const column = COLUMNS.find(item => item.id === draft.column);
        if (column?.limit && board[column.id].length >= column.limit) {
            setError(`Колонка «${column.label}» заполнена: ${column.limit}/${column.limit}.`);
            return;
        }
        const task = {
            id: newId(),
            title,
            dueDate: draft.dueDate,
            ...(draft.column === 'closed' && draft.description.trim()
                ? { description: draft.description.trim() }
                : {}),
        };
        setBoard(current => ({ ...current, [draft.column]: [...current[draft.column], task] }));
        setDraft(emptyDraft);
        setCreateColumn('');
        setError('');
    };

    const beginCreate = (columnId) => {
        setDraft({ ...emptyDraft, column: columnId });
        setCreateColumn(current => (current === columnId ? '' : columnId));
        setCompletionDraft(null);
        setEditingTask('');
        setError('');
    };

    const updateTask = (column, id, patch) => setBoard(current => ({
        ...current,
        [column]: current[column].map(task => (task.id === id ? { ...task, ...patch } : task)),
    }));

    const removeTask = (column, id) => {
        if (!window.confirm('Удалить задачу с доски? Восстановить её будет нельзя.')) return;
        setBoard(current => ({
            ...current,
            [column]: current[column].filter(task => task.id !== id),
        }));
    };

    const beginCompletion = (columnId, task) => {
        const key = `${columnId}:${task.id}`;
        setEditingTask('');
        setCompletionDraft(current => current?.key === key
            ? null
            : {
                key,
                columnId,
                taskId: task.id,
                description: '',
            });
    };

    const finishTask = () => {
        if (!completionDraft) return;
        const result = closeKanbanTask(board, {
            fromColumn: completionDraft.columnId,
            taskId: completionDraft.taskId,
            description: completionDraft.description,
        });
        if (!result.moved) {
            setError('Задача обновилась. Нажмите «Обновить» и повторите действие.');
            return;
        }
        setBoard(result.board);
        setCompletionDraft(null);
        setError('');
    };

    const moveTask = ({ fromColumn, taskId, toColumn, toIndex }) => {
        if (toColumn === 'closed' && fromColumn !== 'closed') {
            const task = board[fromColumn]?.find(item => item.id === taskId);
            if (task) beginCompletion(fromColumn, task);
            return;
        }
        const destination = COLUMNS.find(column => column.id === toColumn);
        const result = moveKanbanTask(board, { fromColumn, taskId, toColumn, toIndex });
        if (result.reason === 'limit') {
            setError(`Перенос станет доступен после освобождения места в колонке «${destination.label}» (${destination.limit}/${destination.limit}).`);
            return;
        }
        if (result.moved) {
            setBoard(result.board);
            setCompletionDraft(null);
            setEditingTask('');
        }
        setError('');
    };

    const sendReply = async () => {
        if (replying || !recipient || reply.trim().length < 2) return;
        setReplying(true);
        setMessageError('');
        try {
            const previous = replyAttempt.current.get(recipient);
            const submissionId = previous?.text === reply ? previous.id : newId();
            replyAttempt.current.set(recipient, { text: reply, id: submissionId });
            const { message } = await adminApi.replyKanban({
                mode: chatMode,
                conversationId: chatMode === 'personal' ? selectedConversation : '',
                text: reply, submissionId,
            });
            if (!message?.id || message.mode !== chatMode || (chatMode === 'personal'
                && (message.conversationId !== selectedConversation || message.submissionId !== submissionId))) {
                throw new Error('Сервер не подтвердил отправку.');
            }
            replyAttempt.current.delete(recipient);
            feed.append(message);
            setReply('');
        } catch (err) {
            setMessageError(err.message);
        } finally {
            setReplying(false);
        }
    };

    const removeMessage = async (id) => {
        const last = chatMode === 'personal' && selected?.list.length === 1;
        const warning = last && reply.trim()
            ? 'Удалить последний текст диалога вместе с черновиком ответа? Восстановить их будет нельзя.'
            : 'Удалить сообщение из диалога? Восстановить его будет нельзя.';
        if (replying || !window.confirm(warning)) return;
        setReplying(true);
        try {
            await adminApi.deleteKanbanMessage(id);
            feed.remove(id);
            if (last) {
                replyAttempt.current.delete(recipient);
                setReply('');
            }
            setMessageError('');
        } catch (err) {
            setMessageError(err.message);
        } finally {
            setReplying(false);
        }
    };

    const renderTaskControls = ({ task, columnId }) => (
        <div className="memora-board__actions">
            {columnId !== 'closed' && (
                <button className="memora-board__action is-complete" type="button"
                    aria-expanded={completionDraft?.key === `${columnId}:${task.id}`}
                    onClick={() => beginCompletion(columnId, task)}>
                    <CheckCircle2 size={12} /> Закрыть
                </button>
            )}
            <button className="memora-board__action" type="button"
                onClick={() => {
                    setCompletionDraft(null);
                    setEditingTask(current => current === `${columnId}:${task.id}` ? '' : `${columnId}:${task.id}`);
                }}>
                <PencilLine size={12} /> Изменить
            </button>
            <button className="memora-board__action is-danger" type="button"
                onClick={() => removeTask(columnId, task.id)}>
                <Trash2 size={12} /> Удалить
            </button>
        </div>
    );

    const renderTaskEditor = ({ task, columnId }) => {
        const key = `${columnId}:${task.id}`;
        return (
            <>
                {editingTask === key && (
                    <div className="memora-board__editor">
                        <textarea value={task.title} aria-label="Название задачи" maxLength={2000}
                            onChange={event => updateTask(columnId, task.id, { title: event.target.value })} />
                        <input type="date" value={task.dueDate || ''} aria-label="Срок задачи"
                            onInput={event => updateTask(columnId, task.id, { dueDate: event.currentTarget.value })} />
                        {columnId === 'closed' && (
                            <textarea value={task.description || ''} aria-label="Описание закрытой задачи"
                                maxLength={4000} placeholder="Опишите результат"
                                onChange={event => updateTask(columnId, task.id, { description: event.target.value })} />
                        )}
                        <button className="memora-board__action" type="button" onClick={() => setEditingTask('')}>
                            <Check size={12} /> Готово
                        </button>
                    </div>
                )}
                {completionDraft?.key === key && (
                    <div className="memora-board__completion" aria-label="Закрытие задачи">
                        <label htmlFor={`completion-${task.id}`}>
                            Описание результата <span>по желанию</span>
                        </label>
                        <textarea id={`completion-${task.id}`} value={completionDraft.description}
                            maxLength={4000} autoFocus
                            placeholder="Кратко зафиксируйте выполненную работу"
                            onChange={event => setCompletionDraft(current => ({
                                ...current,
                                description: event.target.value,
                            }))} />
                        <div className="memora-board__completion-actions">
                            <button className="memora-board__action" type="button"
                                onClick={() => setCompletionDraft(null)}>
                                Вернуться
                            </button>
                            <button className="memora-board__action is-complete" type="button"
                                onClick={finishTask}>
                                <CheckCircle2 size={12} /> Закрыть задачу
                            </button>
                        </div>
                    </div>
                )}
            </>
        );
    };

    const renderColumnFooter = ({ columnId, full }) => {
        if (!['potential', 'inProgress'].includes(columnId)) return null;
        const isOpen = createColumn === columnId;
        return (
            <div className="memora-board__column-footer kanban-admin__column-create">
                {!isOpen ? (
                    <button className="kanban-admin__column-add" type="button" disabled={full}
                        title={full ? 'Колонка заполнена. Перенесите или закройте задачу, чтобы освободить место.' : ''}
                        onClick={() => beginCreate(columnId)}>
                        <Plus size={16} /> Добавить задачу
                    </button>
                ) : (
                    <div className="kanban-admin__inline-create" aria-label={`Новая задача: ${BOARD_LABELS[columnId]}`}>
                        <Label htmlFor={`new-task-title-${columnId}`}>Название</Label>
                        <textarea id={`new-task-title-${columnId}`} className="kanban-admin__title-input"
                            value={draft.title} maxLength={2000} autoFocus
                            placeholder="Сформулируйте задачу"
                            onChange={event => setDraft(current => ({ ...current, title: event.target.value }))}
                            onKeyDown={event => {
                                if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') add();
                            }} />
                        <Label htmlFor={`new-task-date-${columnId}`}>Срок</Label>
                        <Input id={`new-task-date-${columnId}`} type="date" value={draft.dueDate}
                            onInput={event => {
                                const dueDate = event.currentTarget.value;
                                setDraft(current => ({ ...current, dueDate }));
                            }} />
                        <div className="kanban-admin__inline-create-actions">
                            <Button variant="ghost" size="sm" onClick={() => {
                                setCreateColumn('');
                                setDraft(emptyDraft);
                            }}>Отмена</Button>
                            <Button size="sm" onClick={add} disabled={!draft.title.trim()}>
                                <Plus size={15} /> Добавить
                            </Button>
                        </div>
                    </div>
                )}
            </div>
        );
    };

    return (
        <div className="kanban-admin">
            <header className="kanban-admin__toolbar">
                <div>
                    <strong>Задать вопрос</strong>
                    <span>Чат и задачи · верхняя карточка приоритетнее</span>
                </div>
                <div className="kanban-admin__toolbar-actions">
                    <Badge variant={syncState === 'error' ? 'warn' : syncState === 'saved' ? 'ok' : 'muted'}>
                        {syncState === 'loading' ? 'загрузка…' : syncState === 'saving' ? 'сохранение…' : syncState === 'error' ? 'ошибка' : 'сохранено'}
                    </Badge>
                    <Button variant="ghost" size="sm" disabled={['loading', 'saving'].includes(syncState) || replying} onClick={load}><RefreshCw size={14} /> Обновить</Button>
                </div>
            </header>

            {error && <div className="rounded-control border border-danger/40 bg-danger/10 px-4 py-3 text-ui-sm text-danger">{error}</div>}
            {messageError && <p role="alert">{messageError}</p>}
            {feed.failed && <p role="alert">Чат временно недоступен. Повторяем загрузку.</p>}

            <div className="memora-workspace kanban-admin__workspace">
                <KanbanChat
                    labels={CHAT_LABELS}
                    mode={chatMode}
                    onModeChange={setChatMode}
                    messages={visibleMessages}
                    conversationId={selected?.id}
                    loading={feed.loading}
                    disabled={replying}
                    personalCount={conversations.length}
                    modeExtra={chatMode === 'personal' ? (
                        <div className="memora-chat__mode-extra">
                            {conversations.length === 0 && <span className="memora-chat__empty">Первый диалог появится здесь.</span>}
                            {conversations.map(conversation => (
                                <button key={conversation.id} type="button"
                                    disabled={replying}
                                    aria-pressed={selectedConversation === conversation.id}
                                    className={`memora-board__action ${selectedConversation === conversation.id ? 'is-active' : ''}`}
                                    onClick={() => setSelectedConversation(conversation.id)}>
                                    {conversation.label} · {conversation.list.length}
                                </button>
                            ))}
                        </div>
                    ) : null}
                    renderMessageControls={message => (
                        <button type="button" onClick={() => removeMessage(message.id)} aria-label="Удалить сообщение">
                            <Trash2 size={11} />
                        </button>
                    )}
                    composer={(
                        <>
                            <strong>{chatMode === 'general' ? 'Ответ увидят все посетители' : selected?.label || 'Выберите диалог'}</strong>
                            <textarea value={reply} placeholder="Ответить от имени команды…" maxLength={MAX_MESSAGE_LENGTH}
                                disabled={replying || !recipient} aria-label="Ответ команды"
                                onChange={event => setReply(event.target.value)}
                                onKeyDown={event => {
                                    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                                        event.preventDefault();
                                        sendReply();
                                    }
                                }} />
                            <button type="button" onClick={sendReply}
                                disabled={replying || reply.trim().length < 2 || !recipient}>
                                <Send size={14} /> {replying ? 'Отправка…' : 'Ответить'}
                            </button>
                        </>
                    )}
                />
                {board && syncState !== 'loading' && <KanbanBoard
                    board={board}
                    labels={BOARD_LABELS}
                    visibleColumns={['potential', 'inProgress']}
                    showIntro={false}
                    variant="workspace"
                    onTaskDrop={moveTask}
                    renderTaskControls={renderTaskControls}
                    renderTaskEditor={renderTaskEditor}
                    renderColumnFooter={renderColumnFooter}
                />}
            </div>

            {board && syncState !== 'loading' && <section className="kanban-admin__archive">
                <header>
                    <h2>Закрытые задачи</h2>
                </header>
                <KanbanBoard
                    board={board}
                    labels={BOARD_LABELS}
                    visibleColumns={['closed']}
                    showIntro={false}
                    variant="archive"
                    onTaskDrop={moveTask}
                    renderTaskControls={renderTaskControls}
                    renderTaskEditor={renderTaskEditor}
                />
            </section>}
        </div>
    );
}
