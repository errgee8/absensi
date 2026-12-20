export function isPointPlus(p) {
  if (!p) return false;
  const ptType = String(p.point_type || '').trim().toUpperCase();
  if (ptType === 'PLUS' || ptType === 'REWARD' || ptType === 'BONUS' || ptType === 'MERIT') return true;
  if (ptType === 'MINUS' || ptType === 'VIOLATION' || ptType === 'DEMERIT' || ptType === 'PENALTY' || ptType === 'SANCTION') return false;
  const legacyType = String(p.type || '').trim().toUpperCase();
  if (legacyType === 'PLUS' || legacyType === 'REWARD' || legacyType === 'BONUS' || legacyType === 'MERIT') return true;
  if (legacyType === 'MINUS' || legacyType === 'VIOLATION' || legacyType === 'DEMERIT' || legacyType === 'PENALTY' || legacyType === 'SANCTION') return false;
  const reason = String(p.reason || '');
  const cycleLabel = String(p.cycle_label || '');
  if (reason.includes('[Apresiasi Whistleblower]') || cycleLabel.includes('Apresiasi')) return true;
  return Number(p.points || 0) > 0;
}

export function getSignedPointValue(p) {
  const absVal = Math.abs(Number(p?.points || 0));
  if (!Number.isFinite(absVal)) return 0;
  return isPointPlus(p) ? absVal : -absVal;
}

export function sumSignedPoints(list) {
  const total = (Array.isArray(list) ? list : []).reduce((acc, p) => acc + getSignedPointValue(p), 0);
  return Math.round(total * 100) / 100;
}

export function emitDataMutated(scope = 'ALL') {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('app-data-mutated', { detail: { scope, at: Date.now() } }));
  } catch {}
}
