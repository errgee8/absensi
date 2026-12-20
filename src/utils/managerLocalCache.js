const CACHE_PREFIX = 'jplc_mgr_cache_v1_';

export function readManagerCache(key, maxAgeMs = 24 * 60 * 60 * 1000) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (maxAgeMs && parsed.savedAt && Date.now() - parsed.savedAt > maxAgeMs) {
      return null;
    }
    return parsed.data ?? null;
  } catch {
    return null;
  }
}

export function writeManagerCache(key, data) {
  try {
    localStorage.setItem(
      CACHE_PREFIX + key,
      JSON.stringify({ savedAt: Date.now(), data })
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function clearManagerCacheByPrefixes(prefixes = []) {
  try {
    if (!Array.isArray(prefixes) || prefixes.length === 0) return;
    const toRemove = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(CACHE_PREFIX)) continue;
      const shortKey = k.slice(CACHE_PREFIX.length);
      if (prefixes.includes('*') || prefixes.some((pf) => shortKey.startsWith(pf))) {
        toRemove.push(k);
      }
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch {}
}

export function getManagerCacheStats() {
  try {
    let bytes = 0;
    let count = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CACHE_PREFIX)) {
        const val = localStorage.getItem(k) || '';
        bytes += (k.length + val.length) * 2; // UTF-16 char size
        count += 1;
      }
    }
    const label =
      bytes >= 1024 * 1024
        ? `${(bytes / (1024 * 1024)).toFixed(2)} MB`
        : `${Math.round(bytes / 1024)} KB`;
    return { bytes, count, label };
  } catch {
    return { bytes: 0, count: 0, label: '0 KB' };
  }
}
