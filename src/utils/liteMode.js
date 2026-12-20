const LITE_MODE_KEY = 'jplc_lite_mode_v1';

export function isLiteModeEnabled() {
  try {
    return localStorage.getItem(LITE_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function applyLiteModeClass(enabled) {
  if (typeof document === 'undefined') return;
  if (enabled) {
    document.body.classList.add('jplc-lite-mode');
  } else {
    document.body.classList.remove('jplc-lite-mode');
  }
}

export function setLiteModeEnabled(enabled) {
  try {
    localStorage.setItem(LITE_MODE_KEY, enabled ? '1' : '0');
  } catch {}
  applyLiteModeClass(Boolean(enabled));
}
