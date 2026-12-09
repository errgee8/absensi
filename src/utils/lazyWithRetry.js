import { lazy } from 'react';

const RETRY_KEY = 'sp_chunk_reload_at';

/**
 * Wraps React.lazy() so that if a new Vercel deployment invalidates old hashed
 * chunk URLs while a tab is still open, the app automatically reloads once to
 * fetch the latest bundle instead of showing an ErrorBoundary screen.
 */
export function lazyWithRetry(importer) {
  return lazy(async () => {
    try {
      return await importer();
    } catch (err) {
      const msg = String(err?.message || err || '');
      const isChunkError =
        msg.includes('Failed to fetch dynamically imported module') ||
        msg.includes('Importing a module script failed') ||
        msg.includes('Loading chunk') ||
        msg.includes('error loading dynamically imported module');

      if (isChunkError && typeof window !== 'undefined') {
        try {
          const lastReload = Number(sessionStorage.getItem(RETRY_KEY) || 0);
          if (!lastReload || Date.now() - lastReload > 15000) {
            sessionStorage.setItem(RETRY_KEY, String(Date.now()));
            window.location.reload();
            return new Promise(() => {});
          }
        } catch {
          window.location.reload();
          return new Promise(() => {});
        }
      }
      throw err;
    }
  });
}
