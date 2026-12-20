export const POINT_MINUS_DEDUCTION_RP = 5000;
export const POINT_PLUS_BONUS_RP = 10000;
export const DEFAULT_LATE_GRACE_MINUTES = 10;
export const DEFAULT_LATE_PENALTY_INTERVAL_MINUTES = 10;
export const DEFAULT_LATE_PENALTY_AMOUNT_RP = 50000;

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

export function computePointMoneyDelta(totalPoints, minusRate = POINT_MINUS_DEDUCTION_RP, plusRate = POINT_PLUS_BONUS_RP) {
  const pts = Number(totalPoints || 0);
  if (!Number.isFinite(pts) || pts === 0) return 0;
  return pts < 0 ? pts * minusRate : pts * plusRate;
}

export function isLateExcused(parsedNotes = {}, flagsArr = [], rawStatus = '') {
  const arr = Array.isArray(flagsArr) ? flagsArr : [];
  if (arr.includes('FLAG_LATE_EXCUSED')) return true;
  const statusUpper = String(parsedNotes?.late_status || rawStatus || '').trim().toUpperCase();
  return statusUpper === 'APPROVED' || statusUpper === 'CLEARED_BY_MANAGER' || statusUpper === 'EXCUSED';
}

export function getEffectiveLateMinutes(log = {}, parsedNotes = {}, flagsArr = [], fallbackSchedStart = null) {
  if (isLateExcused(parsedNotes, flagsArr, log?.late_review_status)) return 0;
  const arr = Array.isArray(flagsArr) ? flagsArr : [];
  const statusUpper = String(parsedNotes?.late_status || log?.late_review_status || '').trim().toUpperCase();
  const isPartial = arr.includes('FLAG_LATE_PARTIAL') || statusUpper === 'PARTIAL_APPROVED';
  if (isPartial && parsedNotes?.late_remaining_minutes != null) {
    return Math.max(0, Number(parsedNotes.late_remaining_minutes) || 0);
  }
  if (parsedNotes?.late_minutes != null || log?.late_minutes != null) {
    return Math.max(0, Number(parsedNotes?.late_minutes ?? log?.late_minutes ?? 0));
  }
  const schedStart = parsedNotes?.scheduled_start || fallbackSchedStart || null;
  if (!schedStart || String(schedStart).toUpperCase() === 'FLEXIBLE' || !String(schedStart).includes(':') || !log?.check_in_time) {
    return 0;
  }
  const d = new Date(log.check_in_time);
  const witaTimeStr = d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Makassar', hour12: false });
  const [wH, wM, wS] = witaTimeStr.split(':').map(Number);
  const checkInSecs = (wH * 3600) + (wM * 60) + (wS || 0);
  const [sH, sM] = String(schedStart).split(':').map(Number);
  const schedSecs = (sH * 3600) + (sM * 60);
  let diffSecs = checkInSecs - schedSecs;
  if (diffSecs < -12 * 3600) diffSecs += 24 * 3600;
  if (diffSecs > 12 * 3600) diffSecs -= 24 * 3600;
  if (diffSecs <= 600 || diffSecs >= 6 * 3600) return 0;
  return Math.floor((diffSecs - 600) / 60);
}
