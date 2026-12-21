export function routeAnchor({ pathname, hash, search }) {
    if (hash?.length > 1) {
        try { return decodeURIComponent(hash.slice(1)); } catch { return ''; }
    }
    return pathname?.replace(/\/+$/, '') === '/travel-radar' && new URLSearchParams(search).get('subscription') === 'payment-return'
        ? 'personal-radar' : '';
}

export function scrollToRouteAnchor(id) {
    if (!id) {
        window.scrollTo({ top: 0, behavior: 'instant' });
        return;
    }
    let timer;
    let observer;
    const cleanup = () => {
        clearTimeout(timer);
        observer?.disconnect();
        window.removeEventListener('wheel', cleanup);
        window.removeEventListener('touchstart', cleanup);
        window.removeEventListener('keydown', cleanup);
    };
    const scroll = () => {
        const target = document.getElementById(id);
        if (!target || target.dataset.anchorPending === 'true') return false;
        cleanup();
        target.scrollIntoView({ block: 'start', behavior: 'instant' });
        return true;
    };
    if (scroll()) return;
    // Lazy imports and the list above the payment section can arrive separately.
    // Respect manual navigation while either is still loading.
    observer = new MutationObserver(scroll);
    observer.observe(document.getElementById('root'), {
        childList: true, subtree: true, attributes: true, attributeFilter: ['data-anchor-pending'],
    });
    timer = setTimeout(cleanup, 35000);
    window.addEventListener('wheel', cleanup, { passive: true });
    window.addEventListener('touchstart', cleanup, { passive: true });
    window.addEventListener('keydown', cleanup);
    return cleanup;
}
