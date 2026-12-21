import { useEffect, useRef, useState } from 'react';
import { scrollProgress } from './sculptureMath';
import TunnelLoader from './TunnelLoader';
import TunnelPoster from './TunnelPoster';
import { readTunnelTier, prefersVectorTunnel } from './tunnelPerformance';

// Scroll is native. Frames update graphics directly, without a React render per pixel.
export default function AttentionSculpture({ trackRef, reduced, onArrive, onUnavailable, onStatusChange, copy }) {
  const hostRef = useRef(null);
  const progressRef = useRef(0);
  const callbacks = useRef({ onArrive, onUnavailable, onStatusChange });
  const [status, setStatus] = useState('loading');
  useEffect(() => { callbacks.current = { onArrive, onUnavailable, onStatusChange }; }, [onArrive, onUnavailable, onStatusChange]);
  useEffect(() => {
    let cancelled = false;
    let scrollFrame = 0;
    let engine;
    let lastArrived = null;
    let fallback = false;
    const controller = new AbortController();
    let deadline;
    const track = trackRef.current;
    const stage = hostRef.current.parentElement.parentElement;
    const vectorOnly = prefersVectorTunnel({
      reduced, saveData: navigator.connection?.saveData,
      webgl2: typeof window.WebGL2RenderingContext === 'function',
    });
    const changeStatus = next => {
      if (cancelled) return;
      if (next !== 'loading') clearTimeout(deadline);
      setStatus(next);
      callbacks.current.onStatusChange(next);
      callbacks.current.onUnavailable(next === 'error');
    };
    const showFallback = () => {
      if (cancelled || fallback) return;
      fallback = true;
      controller.abort();
      engine?.destroy(); engine = null;
      changeStatus('fallback');
    };
    changeStatus('loading');
    // A stalled chunk or missing first frame should reveal the vector route,
    // rather than keeping the entire page behind an endless graphics curtain.
    deadline = setTimeout(showFallback, 15000);
    const update = () => {
      scrollFrame = 0;
      if (cancelled) return;
      const rect = track.getBoundingClientRect();
      const headerValue = Number.parseFloat(getComputedStyle(track).getPropertyValue('--header-height'));
      const header = Number.isFinite(headerValue) ? headerValue : 60;
      const progress = scrollProgress(rect.top, rect.height, window.innerHeight, header);
      progressRef.current = progress;
      track.style.setProperty('--intro-opacity', Math.max(0, 1 - progress / .1));
      track.style.setProperty('--travel', progress);
      engine?.setProgress(progress);
      const arrived = progress >= .94;
      if (lastArrived !== arrived) { lastArrived = arrived; callbacks.current.onArrive(arrived); }
    };
    const onScroll = () => { if (!scrollFrame) scrollFrame = requestAnimationFrame(update); };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    // Browser viewport chrome can change sticky height without a window resize.
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(onScroll) : null;
    resize?.observe(track); resize?.observe(stage);
    update();
    if (vectorOnly) showFallback();
    else import('./sculptureRenderer').then(async ({ createSculpture }) => {
      if (cancelled || fallback) return;
      const created = await createSculpture(hostRef.current, {
        reduced,
        tier: readTunnelTier(), signal: controller.signal,
        onReady: () => { if (!fallback) changeStatus('ready'); },
        onError: showFallback, onFallback: showFallback,
      });
      // Leaving the route during the separate light-table import must release
      // the completed graphics instance without updating an unmounted page.
      if (cancelled) { created.destroy(); return; }
      if (fallback) { created.destroy(); return; }
      engine = created;
      engine.setProgress(progressRef.current);
    }).catch(showFallback);
    return () => {
      cancelled = true;
      clearTimeout(deadline); controller.abort();
      cancelAnimationFrame(scrollFrame);
      window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll);
      resize?.disconnect(); engine?.destroy();
    };
  }, [reduced, trackRef]);
  return <div className="tunnel-visual" data-status={status}>
    <div className="tunnel-canvas" ref={hostRef} aria-hidden="true" />
    {status === 'fallback' && <TunnelPoster label={copy.lightweight} />}
    <p className="tunnel-description">{copy.description}</p>
    <TunnelLoader status={status === 'fallback' ? 'ready' : status} copy={copy} />
  </div>;
}
