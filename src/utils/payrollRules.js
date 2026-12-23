export const CLEAN_RESET_DATE = '2026-11-23';

export function clampAuditDate(dateYmd, resetDate = CLEAN_RESET_DATE) {
  if (!dateYmd) return resetDate;
  const s = String(dateYmd).slice(0, 10);
  return s < resetDate ? resetDate : s;
}

export function isEarlyCheckoutOrLateLeave(req) {
  const cat = String(req?.category || '').trim().toUpperCase();
  const typ = String(req?.type || '').trim().toUpperCase();
  return (
    cat === 'EARLY_DEPARTURE' ||
    cat === 'IZIN_PULANG_AWAL' ||
    typ === 'PULANG_AWAL' ||
    typ === 'TELAT'
  );
}

export function isUnpaidLeaveRequest(req, { includeAdjusted = false } = {}) {
  if (!req) return false;
  if (isEarlyCheckoutOrLateLeave(req)) return false;
  const st = String(req.status || '').trim().toUpperCase();
  if (st === 'APPROVED') return true;
  if (includeAdjusted && st === 'ADJUSTED') return true;
  return false;
}

export function getLeaveKindLabel(req) {
  const cat = String(req?.category || '').trim().toUpperCase();
  const typ = String(req?.type || '').trim().toUpperCase();
  if (cat === 'SAKIT') return 'Sakit';
  if (typ === 'CUTI') return 'Cuti';
  return 'Izin';
}

export function computeEffectiveWorkDays(uniqueDatesCount, manualAdjSum = 0, maxDays = null) {
  const raw = Math.max(0, Number(uniqueDatesCount || 0) + Number(manualAdjSum || 0));
  if (maxDays != null && Number.isFinite(Number(maxDays))) {
    return Math.min(Number(maxDays), raw);
  }
  return raw;
}

export function computeLateDeduction(totalLateMinutes, { negative = false } = {}) {
  const amount = Math.floor(Math.max(0, Number(totalLateMinutes || 0)) / 10) * 50000;
  return negative ? -amount : amount;
}

export function computePointAdjustment(totalPoints) {
  const pts = Number(totalPoints || 0);
  if (pts < 0) return pts * 5000;
  if (pts > 0) return pts * 10000;
  return 0;
}
