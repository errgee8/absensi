export { isPointPlus, getSignedPointValue, sumSignedPoints } from './pointsHelper';

export function isLeaveApproved(lr) {
  return String(lr?.status || '').trim().toUpperCase() === 'APPROVED';
}

export function isLeaveRejected(lr) {
  return String(lr?.status || '').trim().toUpperCase() === 'REJECTED';
}

export function isLeavePending(lr) {
  const s = String(lr?.status || '').trim().toUpperCase();
  return !s || s === 'PENDING';
}

export function isOvertimeApproved(ot) {
  return String(ot?.status || '').trim().toUpperCase() === 'APPROVED';
}

export function isLateStatusApproved(status) {
  const s = String(status || '').trim().toUpperCase();
  return s === 'APPROVED' || s === 'CLEARED_BY_MANAGER' || s === 'EXCUSED';
}

export function isShiftUnexcusedLate(shift) {
  if (!shift) return false;
  const rawLate = Number(shift.late_minutes ?? shift.lateMinutes ?? 0);
  const flaggedLate = Boolean(shift.is_late || shift.isLate || rawLate > 0);
  if (!flaggedLate) return false;
  const reviewStatus = shift.late_review_status || shift.lateReviewStatus || '';
  if (isLateStatusApproved(reviewStatus)) return false;
  return true;
}

export function isAlphaEntry(entry) {
  if (!entry) return false;
  const label = String(entry.shift_label || entry.shiftLabel || entry.label || '').toLowerCase();
  const note = String(entry.notes || entry.note || '').toLowerCase();
  const status = String(entry.status || '').toUpperCase();
  return status === 'ALPHA' || label.includes('alpha') || label.includes('alpa') || note.includes('alpha');
}
