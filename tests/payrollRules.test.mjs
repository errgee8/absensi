import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLEAN_RESET_DATE,
  clampAuditDate,
  isEarlyCheckoutOrLateLeave,
  isUnpaidLeaveRequest,
  getLeaveKindLabel,
  computeEffectiveWorkDays,
  computeLateDeduction,
  computePointAdjustment
} from '../src/utils/payrollRules.js';

test('clampAuditDate enforces CLEAN_RESET_DATE floor', () => {
  assert.equal(clampAuditDate('2026-10-01'), CLEAN_RESET_DATE);
  assert.equal(clampAuditDate('2026-11-22'), CLEAN_RESET_DATE);
  assert.equal(clampAuditDate('2026-11-23'), '2026-11-23');
  assert.equal(clampAuditDate('2026-12-24'), '2026-12-24');
  assert.equal(clampAuditDate(''), CLEAN_RESET_DATE);
});

test('IZIN_PULANG_AWAL / EARLY_DEPARTURE / PULANG_AWAL / TELAT are excluded from Unpaid Leave', () => {
  assert.equal(isEarlyCheckoutOrLateLeave({ category: 'IZIN_PULANG_AWAL', status: 'APPROVED' }), true);
  assert.equal(isEarlyCheckoutOrLateLeave({ category: 'EARLY_DEPARTURE', status: 'APPROVED' }), true);
  assert.equal(isEarlyCheckoutOrLateLeave({ type: 'PULANG_AWAL', status: 'APPROVED' }), true);
  assert.equal(isEarlyCheckoutOrLateLeave({ type: 'TELAT', status: 'APPROVED' }), true);

  assert.equal(isUnpaidLeaveRequest({ category: 'IZIN_PULANG_AWAL', status: 'APPROVED' }), false);
  assert.equal(isUnpaidLeaveRequest({ category: 'EARLY_DEPARTURE', status: 'APPROVED' }), false);
  assert.equal(isUnpaidLeaveRequest({ type: 'PULANG_AWAL', status: 'APPROVED' }), false);
  assert.equal(isUnpaidLeaveRequest({ type: 'TELAT', status: 'APPROVED' }), false);
});

test('IZIN / SAKIT / CUTI count as Unpaid Leave when approved (or adjusted when enabled)', () => {
  assert.equal(isUnpaidLeaveRequest({ category: 'SAKIT', status: 'APPROVED' }), true);
  assert.equal(isUnpaidLeaveRequest({ type: 'CUTI', status: 'APPROVED' }), true);
  assert.equal(isUnpaidLeaveRequest({ category: 'IZIN_BIASA', status: 'APPROVED' }), true);
  assert.equal(isUnpaidLeaveRequest({ category: 'SAKIT', status: 'PENDING' }), false);
  assert.equal(isUnpaidLeaveRequest({ category: 'SAKIT', status: 'ADJUSTED' }), false);
  assert.equal(isUnpaidLeaveRequest({ category: 'SAKIT', status: 'ADJUSTED' }, { includeAdjusted: true }), true);
});

test('getLeaveKindLabel returns expected Indonesian labels', () => {
  assert.equal(getLeaveKindLabel({ category: 'SAKIT' }), 'Sakit');
  assert.equal(getLeaveKindLabel({ type: 'CUTI' }), 'Cuti');
  assert.equal(getLeaveKindLabel({ category: 'IZIN_BIASA' }), 'Izin');
});

test('computeEffectiveWorkDays never goes negative and respects maxDays cap', () => {
  assert.equal(computeEffectiveWorkDays(20, 2), 22);
  assert.equal(computeEffectiveWorkDays(2, -5), 0);
  assert.equal(computeEffectiveWorkDays(30, 5, 31), 31);
});

test('computeLateDeduction charges Rp 50.000 per full 10 late minutes', () => {
  assert.equal(computeLateDeduction(0), 0);
  assert.equal(computeLateDeduction(9), 0);
  assert.equal(computeLateDeduction(10), 50000);
  assert.equal(computeLateDeduction(29), 100000);
  assert.equal(computeLateDeduction(25, { negative: true }), -100000);
});

test('computePointAdjustment applies +10k bonus and -5k deduction per point', () => {
  assert.equal(computePointAdjustment(0), 0);
  assert.equal(computePointAdjustment(3), 30000);
  assert.equal(computePointAdjustment(-4), -20000);
});
