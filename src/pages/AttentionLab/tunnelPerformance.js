export const TUNNEL_PROFILES = Object.freeze({
  high: Object.freeze({ pixelBudget: 3_000_000, maxRatio: 1.75, samples: 2, curveSegments: 48, fps: 60, post: true }),
  balanced: Object.freeze({ pixelBudget: 1_500_000, maxRatio: 1.25, samples: 0, curveSegments: 24, fps: 60, post: true }),
  low: Object.freeze({ pixelBudget: 650_000, maxRatio: 1, samples: 0, curveSegments: 12, fps: 30, post: false }),
});

export function initialTunnelTier({ width = 0, coarse = false, mobile = false, memory, cores, saveData = false } = {}) {
  if (saveData || mobile || coarse || (width > 0 && width < 820)
    || (Number.isFinite(memory) && memory <= 4) || (Number.isFinite(cores) && cores <= 4)) return 'low';
  // Missing hardware hints are common in Safari; start conservatively.
  return memory >= 8 && cores >= 12 ? 'high' : 'balanced';
}

export function prefersVectorTunnel({ reduced = false, saveData = false, webgl2 = true } = {}) {
  return reduced || saveData || !webgl2;
}

export function readTunnelTier() {
  return initialTunnelTier({ width: window.innerWidth,
    coarse: window.matchMedia?.('(pointer: coarse)').matches,
    mobile: /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent),
    memory: navigator.deviceMemory, cores: navigator.hardwareConcurrency,
    saveData: navigator.connection?.saveData });
}

export function tunnelRenderBudget(width, height, dpr, tier, maxSamples = 0) {
  const profile = TUNNEL_PROFILES[tier] || TUNNEL_PROFILES.low;
  const dimension = value => Number.isFinite(value) && value > 0 ? value : 1;
  const area = dimension(width) * dimension(height);
  return { ratio: Math.min(Number.isFinite(dpr) && dpr > 0 ? dpr : 1, profile.maxRatio, Math.sqrt(profile.pixelBudget / area)),
    samples: Math.min(profile.samples, Math.max(0, Math.floor(Number.isFinite(maxSamples) ? maxSamples : 0))) };
}

// Count only consecutive rendered interaction frames. Hidden tabs, idle time,
// capped-frame skips and the first shader compile never count as slow hardware.
export function createTunnelGovernor(initialTier) {
  let tier = initialTier, sum = 0, count = 0, slowWindows = 0;
  return {
    reset() { sum = 0; count = 0; slowWindows = 0; },
    sample(milliseconds) {
      if (!Number.isFinite(milliseconds) || milliseconds <= 0 || tier === 'fallback') return null;
      sum += Math.min(250, milliseconds); count++;
      if (count < 30) return null;
      const average = sum / count;
      sum = 0; count = 0;
      const threshold = tier === 'low' ? 55 : tier === 'balanced' ? 34 : 26;
      slowWindows = average > threshold ? slowWindows + 1 : 0;
      if (slowWindows < 2) return null;
      slowWindows = 0;
      tier = tier === 'high' ? 'balanced' : tier === 'balanced' ? 'low' : 'fallback';
      return tier;
    },
  };
}
