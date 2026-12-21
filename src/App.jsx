import { Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { pageMetadata } from './data/routeMetadata';
import { AnimatePresence, motion } from 'framer-motion';
import Header from './shared/Header';
import GoldParticles from './shared/GoldParticles';
import ErrorBoundary from './shared/ErrorBoundary';
import LoadingFallback from './shared/LoadingFallback';
import NotFound from './shared/NotFound';
import lazyWithRetry from './shared/lazyWithRetry';
import { routeAnchor, scrollToRouteAnchor } from './shared/anchor';

// Lazy-loaded pages — wrapped to recover from stale-chunk errors after deploys.
const HomePage = lazyWithRetry(() => import('./pages/Home'));
// One focused Travel Radar: a shared feed of Telegram flight and tour deals.
// Historical versioned URLs redirect to the canonical /travel-radar route.
const TravelRadar3Page = lazyWithRetry(() => import('./pages/TravelRadar3'));
const WalletPage = lazyWithRetry(() => import('./pages/Wallet'));
const BdayBotPage = lazyWithRetry(() => import('./pages/BdayBot'));
const KanbanPage = lazyWithRetry(() => import('./pages/Kanban'));
const CreatorPage = lazyWithRetry(() => import('./pages/Creator'));
const PomodoroPage = lazyWithRetry(() => import('./pages/Pomodoro'));
const AttentionLabPage = lazyWithRetry(() => import('./pages/AttentionLab'));
const PrivacyPage = lazyWithRetry(() => import('./pages/Privacy'));

// Admin is dev-only — import.meta.env.DEV is statically replaced at build time,
// so the import and chunk are tree-shaken out of production bundles.
const AdminPage = import.meta.env.DEV ? lazyWithRetry(() => import('./pages/Admin')) : null;

// Панель управления продуктами живёт на отдельном поддомене
// (admin.memorasolutions.ru) и защищена паролем на сервере — см. server.js.
// Здесь только выбор, что рендерить: сайт или админку.
const AdminApp = lazyWithRetry(() => import('./admin/AdminApp'));
const IS_ADMIN_HOST = typeof window !== 'undefined'
  && (window.location.hostname.startsWith('admin.')
    // локальная проверка без поддомена: ?admin=1
    || (['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
        && new URLSearchParams(window.location.search).has('admin')));

function setMeta(selector, attributes, content) {
  let element = document.head.querySelector(selector);
  if (!element) {
    element = document.createElement('meta');
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    document.head.appendChild(element);
  }
  element.setAttribute('content', content);
}

function RouteMetadata() {
  const { pathname } = useLocation();
  const { i18n } = useTranslation();
  const language = i18n.language;
  useEffect(() => {
    const { title, description, canonicalUrl, indexed } = pageMetadata(pathname, language);
    document.title = title;
    setMeta('meta[name="description"]', { name: 'description' }, description);
    setMeta('meta[name="robots"]', { name: 'robots' }, indexed ? 'index,follow' : 'noindex,follow');
    setMeta('meta[property="og:locale"]', { property: 'og:locale' }, language === 'en' ? 'en_US' : 'ru_RU');
    setMeta('meta[property="og:locale:alternate"]', { property: 'og:locale:alternate' }, language === 'en' ? 'ru_RU' : 'en_US');
    setMeta('meta[property="og:title"]', { property: 'og:title' }, title);
    setMeta('meta[property="og:description"]', { property: 'og:description' }, description);
    setMeta('meta[property="og:url"]', { property: 'og:url' }, canonicalUrl);
    setMeta('meta[name="twitter:title"]', { name: 'twitter:title' }, title);
    setMeta('meta[name="twitter:description"]', { name: 'twitter:description' }, description);
    const canonical = document.head.querySelector('link[rel="canonical"]');
    if (canonical) canonical.setAttribute('href', canonicalUrl);
  }, [pathname, language]);
  return null;
}

function PageTransition({ children, immediate = false }) {
  return (
    <motion.div
      initial={immediate ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

function AnimatedRoutes() {
  const location = useLocation();
  const radar = { pathname: '/travel-radar', search: location.search, hash: location.hash };

  return (
    <AnimatePresence mode="wait">
      <Routes location={location} key={location.pathname}>
        <Route path="/" element={<PageTransition immediate><CreatorPage /></PageTransition>} />
        <Route path="/products" element={<PageTransition><HomePage /></PageTransition>} />
        <Route path="/travel-radar" element={<PageTransition><TravelRadar3Page /></PageTransition>} />
        {/* Preserve old bookmarks without exposing multiple competing versions. */}
        <Route path="/travel-radar-3" element={<Navigate to={radar} replace />} />
        <Route path="/travel-radar-4" element={<Navigate to={radar} replace />} />
        <Route path="/travel-radar-v2/*" element={<Navigate to={radar} replace />} />
        <Route path="/wallet" element={<PageTransition><WalletPage /></PageTransition>} />
        <Route path="/bday-bot" element={<PageTransition><BdayBotPage /></PageTransition>} />
        <Route path="/kanban" element={<PageTransition><KanbanPage /></PageTransition>} />
        <Route path="/creator" element={<Navigate to={{ pathname: '/', search: location.search, hash: location.hash }} replace />} />
        <Route path="/pomodoro" element={<PageTransition><PomodoroPage /></PageTransition>} />
        <Route path="/attention-lab" element={<PageTransition><AttentionLabPage /></PageTransition>} />
        <Route path="/privacy" element={<PageTransition><PrivacyPage /></PageTransition>} />
        <Route path="/internal" element={<Navigate to="/" replace />} />
        {AdminPage && (
          <Route path="/admin" element={<PageTransition><AdminPage /></PageTransition>} />
        )}
        <Route path="*" element={<PageTransition><NotFound /></PageTransition>} />
      </Routes>
    </AnimatePresence>
  );
}

function ScrollToTop() {
  const location = useLocation();
  const anchor = routeAnchor(location);
  useEffect(() => scrollToRouteAnchor(anchor), [location.pathname, anchor]);
  return null;
}

function PageBoundary({ children }) {
  const { pathname } = useLocation();
  return <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>;
}

function SiteAmbience() {
  const { pathname } = useLocation();
  // Keep the data studies visually quiet and stop decorative background work.
  return pathname.replace(/\/+$/, '') === '/attention-lab' ? null : <GoldParticles />;
}

function GlobalLoaderHider() {
  // Runs once after the React tree is mounted. The HTML splash loader in
  // index.html is no longer needed — Suspense's LoadingFallback covers
  // any further lazy-chunk waits.
  useEffect(() => {
    window.__memoraBootDone?.();
    const loader = document.getElementById('global-loader');
    if (!loader) return;
    loader.classList.add('hide');
    const remove = () => loader.remove();
    loader.addEventListener('transitionend', remove, { once: true });
    // Fallback in case the transition never fires.
    const t = setTimeout(remove, 1000);
    return () => clearTimeout(t);
  }, []);
  return null;
}

export default function App() {
  // На поддомене админки сайт не рендерится вообще: ни шапки, ни частиц,
  // ни маршрутов — только панель управления.
  if (IS_ADMIN_HOST) {
    return (
      <>
        <GlobalLoaderHider />
        <ErrorBoundary>
          <Suspense fallback={<LoadingFallback />}>
            <AdminApp />
          </Suspense>
        </ErrorBoundary>
      </>
    );
  }

  return (
    <BrowserRouter>
      <div className="app">
        <GlobalLoaderHider />
        <ScrollToTop />
        <RouteMetadata />
        <SiteAmbience />
        <Header />
        <PageBoundary>
          <Suspense fallback={<LoadingFallback />}>
            <main className="app__main">
              <AnimatedRoutes />
            </main>
          </Suspense>
        </PageBoundary>
      </div>
    </BrowserRouter>
  );
}
