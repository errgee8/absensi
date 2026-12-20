import { clearManagerCacheByPrefixes } from './managerLocalCache';

const CACHE_PREFIXES_BY_SCOPE = {
  ALL: ['*'],
  POINTS: ['points_', 'staff_audit_', 'dir_'],
  SHIFTS: ['shifts_', 'staff_audit_', 'dir_', 'overview_', 'roster_audit_'],
  LEAVES: ['leave_', 'leaves_', 'roster_', 'staff_audit_', 'overview_'],
  OVERTIME: ['overtime_', 'staff_audit_', 'overview_'],
  ROSTER: ['roster_', 'staff_audit_', 'floor_plan_', 'overview_'],
  FLOOR_PLAN: ['floor_plan_', 'roster_'],
  STAFF: ['staff_', 'dir_', 'roster_', 'floor_plan_', 'points_', 'overview_'],
  SETTINGS: ['settings_', 'master_settings_', 'schedules_'],
  REPORTS: ['reports_', 'overview_']
};

export function invalidateAndBroadcast(scope = 'ALL', detail = {}) {
  const scopes = Array.isArray(scope) ? scope : [scope];
  const prefixes = new Set();
  scopes.forEach((sc) => {
    const key = String(sc || 'ALL').toUpperCase();
    const mapped = CACHE_PREFIXES_BY_SCOPE[key] || ['*'];
    mapped.forEach((p) => prefixes.add(p));
  });
  clearManagerCacheByPrefixes(Array.from(prefixes));

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('app-data-mutated', {
          detail: { scopes, ...detail, at: Date.now() }
        })
      );
    } catch {}
  }
}

export function subscribeDataMutated(targetScopes, callback) {
  if (typeof window === 'undefined' || typeof callback !== 'function') return () => {};
  const allowed = Array.isArray(targetScopes)
    ? new Set(targetScopes.map((s) => String(s).toUpperCase()))
    : new Set([String(targetScopes || 'ALL').toUpperCase()]);

  const handler = (evt) => {
    const incoming = Array.isArray(evt?.detail?.scopes) ? evt.detail.scopes : ['ALL'];
    if (
      allowed.has('ALL') ||
      incoming.includes('ALL') ||
      incoming.some((s) => allowed.has(String(s).toUpperCase()))
    ) {
      callback(evt.detail || {});
    }
  };
  window.addEventListener('app-data-mutated', handler);
  return () => window.removeEventListener('app-data-mutated', handler);
}
