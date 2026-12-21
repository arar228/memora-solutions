import { useEffect, useState } from 'react';
import { contactRequest } from './contactApi';

// Keep one in-flight request per visible inbox. Changing chat, posting a new
// message or hiding the tab cancels reads that could overwrite newer state.
export default function useMessageFeed(mode, clientId, busy, enabled = true) {
    const [feed, setFeed] = useState(null);
    const [refresh, setRefresh] = useState(0);
    const scope = mode === 'personal' ? clientId : mode;
    useEffect(() => {
        if (!enabled || busy) return;
        const admin = mode === 'admin';
        const endpoint = admin ? '/api/admin/kanban/messages' : '/api/kanban/messages';
        const query = new URLSearchParams(admin ? {} : { mode });
        const headers = mode === 'personal' ? { Authorization: 'Bearer ' + clientId } : {};
        let timer;
        let controller;
        const stop = () => {
            clearTimeout(timer);
            controller?.abort();
        };
        const poll = async () => {
            stop();
            if (document.hidden) return;
            controller = new AbortController();
            const { signal } = controller;
            try {
                const data = await contactRequest(endpoint + '?' + query, { signal, headers });
                if (signal.aborted) return;
                if (!data.unchanged && !Array.isArray(data.messages)) throw new Error('INVALID_FEED');
                if (data.revision) query.set('revision', data.revision);
                setFeed(previous => {
                    if (data.unchanged) return previous?.failed ? { ...previous, failed: false } : previous;
                    return { scope, messages: data.messages, failed: false };
                });
            } catch {
                if (!signal.aborted) setFeed(previous => ({
                    scope, messages: previous?.scope === scope ? previous.messages : [], failed: true,
                }));
            } finally {
                if (!signal.aborted) timer = setTimeout(poll, 15_000);
            }
        };
        poll();
        document.addEventListener('visibilitychange', poll);
        window.addEventListener('online', poll);
        return () => {
            stop();
            document.removeEventListener('visibilitychange', poll);
            window.removeEventListener('online', poll);
        };
    }, [mode, scope, clientId, busy, enabled, refresh]);

    return {
        messages: feed?.scope === scope ? feed.messages : [],
        loading: !enabled || feed?.scope !== scope,
        failed: feed?.scope === scope && feed.failed,
        reload: () => setRefresh(previous => previous + 1),
        append: message => setFeed(previous => {
            const messages = previous?.scope === scope ? previous.messages : [];
            if (messages.some(item => item.id === message.id)) return previous;
            return { scope, messages: [...messages, message], failed: false };
        }),
        remove: id => setFeed(previous => previous && ({
            ...previous, messages: previous.messages.filter(item => item.id !== id),
        })),
    };
}
