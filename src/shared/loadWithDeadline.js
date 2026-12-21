// Imports cannot be cancelled, so late results are ignored; this boundary
// allows Suspense/ErrorBoundary to finish even when a CDN transfer stalls.
export function loadWithDeadline(importFn, timeoutMs = 20000) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error('Page transfer deadline exceeded');
      error.name = 'RouteLoadTimeout';
      reject(error);
    }, timeoutMs);
  });
  return Promise.race([Promise.resolve().then(importFn), timeout]).finally(() => clearTimeout(timer));
}
