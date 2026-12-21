export default function LoadingFallback() {
    return (
        <div role="status" aria-label={document.documentElement.lang === 'en' ? 'Loading page' : 'Загрузка страницы'} style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '60vh',
            gap: '1.5rem',
        }}>
            <div className="route-spinner" style={{
                width: '48px',
                height: '48px',
                border: '3px solid rgba(200, 155, 109, 0.2)',
                borderTop: '3px solid var(--color-gold, #C89B6D)',
                borderRadius: '50%',
            }} />
        </div>
    );
}
