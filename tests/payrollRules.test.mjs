import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLEAN_RESET_DATE,
  clampAuditDate,
  isEarlyCheckoutOrLateLeave,
  isUnpaidLeaveRequest,
  getLeaveKindLabel,
  computeEffectiveWorkDays,
  computeUnpaidLeaveGap,
  computeLateDeduction,
  computePointAdjustment,
  PAYROLL_DIVISOR_DAYS,
  FLEXIBLE_9H_MIN_MINUTES,
  resolveEffectiveExpectedDays,
  findOverlappingActiveLeave,
  normalizePayrollConfig,
  getMonthPeriodBounds,
  isLateFullyExcused,
  getShiftEffectiveLateMinutes,
  aggregatePeriodPayrollMetrics,
  computePayslipBreakdown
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

test('IZIN / SAKIT count as Unpaid Leave regardless of status; CUTI is Paid Leave', () => {
  assert.equal(isUnpaidLeaveRequest({ category: 'SAKIT', status: 'APPROVED' }), true);
  assert.equal(isUnpaidLeaveRequest({ category: 'SAKIT', status: 'PENDING' }), true);
  assert.equal(isUnpaidLeaveRequest({ category: 'SAKIT', status: 'REJECTED' }), true);
  assert.equal(isUnpaidLeaveRequest({ category: 'IZIN_BIASA', status: 'APPROVED' }), true);
  assert.equal(isUnpaidLeaveRequest({ category: 'IZIN_BIASA', status: 'PENDING' }), true);
  assert.equal(isUnpaidLeaveRequest({ category: 'IZIN_BIASA', status: 'REJECTED' }), true);
  assert.equal(isUnpaidLeaveRequest({ type: 'CUTI', status: 'APPROVED' }), false);
  assert.equal(isUnpaidLeaveRequest({ category: 'CUTI', status: 'PENDING' }), false);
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

test('computeUnpaidLeaveGap uses Expected - Actual clamped at 0 (Rojes, Dio, backup OFF, fallback)', () => {
  // Rojes: Expected 26, Actual 25 (1 Alpha) -> Unpaid 1
  const rojes = computeUnpaidLeaveGap({ expectedDays: 26, actualDays: 25, leaveDays: 0, alpaDays: 1 });
  assert.equal(rojes.unpaidDays, 1);
  assert.equal(rojes.extraOffDays, 0);
  assert.deepEqual(rojes.summaryParts, ['1 Alpha']);

  // Dio: Expected 26, Actual 25 (1 Izin/Sakit/Cuti) -> Unpaid 1
  const dio = computeUnpaidLeaveGap({ expectedDays: 26, actualDays: 25, leaveDays: 1, alpaDays: 0 });
  assert.equal(dio.unpaidDays, 1);
  assert.equal(dio.extraOffDays, 0);
  assert.deepEqual(dio.summaryParts, ['1 Izin/Sakit/Cuti']);

  // Staff working on OFF day: Expected 26, Actual 27 -> Unpaid 0 (never negative)
  const backup = computeUnpaidLeaveGap({ expectedDays: 26, actualDays: 27, backupDays: 1 });
  assert.equal(backup.unpaidDays, 0);
  assert.equal(backup.extraOffDays, 1);
  assert.ok(backup.summaryParts.some((p) => p.includes('backup/masuk hari OFF')));

  // Fallback without roster
  const noRoster = computeUnpaidLeaveGap({ expectedDays: null, actualDays: 24, leaveDays: 2 });
  assert.equal(noRoster.hasRoster, false);
  assert.equal(noRoster.unpaidDays, 2);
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

test('getMonthPeriodBounds returns 1st to last day of month', () => {
  assert.deepEqual(getMonthPeriodBounds('2026-12'), {
    periodKey: '2026-12',
    startDate: '2026-12-01',
    endDate: '2026-12-31'
  });
  assert.deepEqual(getMonthPeriodBounds('2026-02'), {
    periodKey: '2026-02',
    startDate: '2026-02-01',
    endDate: '2026-02-28'
  });
});

test('fully excused late check-in counts as 0 minutes; partial keeps remaining minutes', () => {
  assert.equal(isLateFullyExcused({ notes: JSON.stringify({ late_status: 'APPROVED' }) }), true);
  assert.equal(isLateFullyExcused({ notes: JSON.stringify({ late_status: 'CLEARED_BY_MANAGER' }) }), true);
  assert.equal(isLateFullyExcused({ flags: JSON.stringify(['FLAG_LATE_EXCUSED']) }), true);
  assert.equal(getShiftEffectiveLateMinutes({ late_minutes: 30, notes: JSON.stringify({ late_status: 'APPROVED' }) }), 0);
  assert.equal(getShiftEffectiveLateMinutes({
    late_minutes: 30,
    notes: JSON.stringify({ late_status: 'PARTIAL_APPROVED', late_original_minutes: 30, late_excused_minutes: 15, late_remaining_minutes: 15 })
  }), 15);
  assert.equal(getShiftEffectiveLateMinutes({ late_minutes: 15 }), 15);
  assert.equal(getShiftEffectiveLateMinutes({ late_status: 'REJECTED', late_remaining_minutes: 7, notes: null }), 7);
  assert.equal(getShiftEffectiveLateMinutes({ late_status: 'PARTIAL_APPROVED', late_original_minutes: 30, late_excused_minutes: 15, notes: null }), 15);
});

test('aggregatePeriodPayrollMetrics enforces SPLIT=1, early checkout=1, flex 9h>=540, and accumulates late & points', () => {
  const staff = { id: 'u1', legacy_code: 'LC-CS-01', name: 'Anang' };
  const shifts = [
    { staff_id: 'u1', shift_date: '2026-12-01', shift_label: 'SPLIT', late_minutes: 15, duration_minutes: 240 },
    { staff_id: 'u1', shift_date: '2026-12-01', shift_label: 'SPLIT', late_minutes: 0, duration_minutes: 300 },
    { staff_id: 'u1', shift_date: '2026-12-02', late_minutes: 15, notes: JSON.stringify({ early_checkout_authorized: true }), duration_minutes: 300 },
    { staff_id: 'u1', shift_date: '2026-12-03', late_minutes: 40, notes: JSON.stringify({ late_status: 'APPROVED' }), duration_minutes: 540 },
    { staff_id: 'u1', shift_date: '2026-12-04', shift_number: 99, duration_minutes: FLEXIBLE_9H_MIN_MINUTES - 10 },
    { staff_id: 'u1', shift_date: '2026-12-05', shift_number: 99, duration_minutes: 500 }
  ];
  const leaveRequests = [
    { staff_id: 'u1', category: 'SAKIT', status: 'APPROVED', start_date: '2026-12-06', end_date: '2026-12-07' },
    { staff_id: 'u1', category: 'IZIN_PULANG_AWAL', status: 'APPROVED', start_date: '2026-12-02', end_date: '2026-12-02' }
  ];
  const points = [
    { staff_id: 'u1', point_date: '2026-12-02', points: 2, point_type: 'PLUS', status: 'ACKNOWLEDGED' },
    { staff_id: 'u1', point_date: '2026-12-04', points: 1, point_type: 'PLUS', status: 'ACKNOWLEDGED' },
    { staff_id: 'u1', point_date: '2026-12-05', points: 1, point_type: 'VIOLATION', status: 'ACKNOWLEDGED' },
    { staff_id: 'u1', point_date: '2026-12-06', points: 2, point_type: 'MINUS', status: 'ACKNOWLEDGED' },
    { staff_id: 'u1', point_date: '2026-12-07', points: 5, point_type: 'VIOLATION', status: 'PENDING' }
  ];
  const metrics = aggregatePeriodPayrollMetrics({
    staff,
    shifts,
    leaveRequests,
    points,
    startDate: '2026-12-01',
    endDate: '2026-12-31'
  });

  assert.equal(metrics.effectiveWorkDays, 4);
  assert.equal(metrics.splitDays, 1);
  assert.equal(metrics.authorizedEarlyDays, 1);
  assert.equal(metrics.flexibleIncompleteDays, 1);
  assert.equal(metrics.unpaidLeaveDays, 2);
  assert.equal(metrics.accumulatedLateMinutes, 30);
  assert.equal(metrics.lateIncidentCount, 2);
  assert.equal(metrics.accumulatedPoints, 0);
  assert.equal(metrics.lateItems.length, 2);
  assert.equal(metrics.pointItems.length, 4);
  assert.equal(metrics.unpaidLeaveItems.length, 1);
  assert.equal(metrics.unpaidLeaveItems[0].kind, 'Sakit');
  assert.equal(metrics.flexibleIncompleteItems.length, 1);
  assert.equal(metrics.flexibleIncompleteItems[0].date, '2026-12-05');
  assert.equal(metrics.workDayItems.length, 4);
});

test('computePayslipBreakdown prorates only baseSalary/26, adds allowances in full, and applies points/late/kasbon', () => {
  const full = computePayslipBreakdown({
    baseSalary: 2600000,
    workDays: 26,
    totalPoints: 2,
    totalLateMinutes: 30,
    kasbon: 100000
  });
  assert.equal(full.divisorDays, PAYROLL_DIVISOR_DAYS);
  assert.equal(full.dailyRate, 100000);
  assert.equal(full.grossByWorkDays, 2600000);
  assert.equal(full.totalAllowances, 0);
  assert.equal(full.pointBonus, 20000);
  assert.equal(full.pointDeduction, 0);
  assert.equal(full.lateDeduction, -150000);
  assert.equal(full.kasbon, 100000);
  assert.equal(full.thp, 2350000);

  const partial = computePayslipBreakdown({
    baseSalary: 2600000,
    allowance: 500000,
    attendanceAllowance: 390000,
    mealAllowance: 390000,
    serviceCharge: 850000,
    workDays: 23,
    attendedDays: 20,
    paidLeaveDays: 3,
    totalPoints: 0,
    totalLateMinutes: 0,
    kasbon: 0
  });
  assert.equal(partial.grossByWorkDays, 2300000);
  assert.equal(partial.dailyAttendanceRate, 15000);
  assert.equal(partial.attendanceAllowance, 300000);
  assert.equal(partial.cutiDeduction, 0);
  assert.equal(partial.totalAllowances, 2040000);
  assert.equal(partial.thp, 4340000);

  const neg = computePayslipBreakdown({
    baseSalary: 2600000,
    workDays: 2,
    totalPoints: -3,
    totalLateMinutes: 50,
    kasbon: 50000
  });
  assert.equal(neg.pointBonus, 0);
  assert.equal(neg.pointDeduction, -15000);
  assert.equal(neg.lateDeduction, -250000);
  assert.equal(neg.thp, 0);

  // Jessica scenario: 27 attended days capped at maxPaidDays 26 -> exact Rp 2.800.000
  const jessica = computePayslipBreakdown({
    baseSalary: 1910000,
    allowance: 500000,
    attendanceAllowance: 390000,
    workDays: 27,
    attendedDays: 27,
    overtimeMinutes: 120
  });
  assert.equal(jessica.rawWorkDays, 27);
  assert.equal(jessica.workDays, 26);
  assert.equal(jessica.cappedDays, 1);
  assert.equal(jessica.grossByWorkDays, 1910000);
  assert.equal(jessica.attendanceAllowance, 390000);
  assert.equal(jessica.overtimeHours, 2);
  assert.equal(jessica.overtimePay, 30000);
  assert.equal(jessica.thp, 2830000);

  // Andre scenario: 27 attended days, 2 approved sick days -> min(26, 27) - 2 = 24 paid days
  const andre = computePayslipBreakdown({
    baseSalary: 1910000,
    allowance: 500000,
    attendanceAllowance: 390000,
    workDays: 27,
    attendedDays: 27,
    approvedUnpaidLeaveDays: 2
  });
  assert.equal(andre.workDays, 24);
  assert.equal(andre.attendedDays, 24);
  assert.equal(andre.grossByWorkDays, 1763077);
  assert.equal(andre.attendanceAllowance, 360000);
  assert.equal(andre.expectedTotalSalary, 2800000);
  assert.equal(andre.unpaidLeaveDeduction, -176923);
  assert.equal(andre.expectedTotalSalary + andre.unpaidLeaveDeduction, 2623077);
  assert.equal(andre.thp, 2623077);

  // Adis scenario: Expected 27, Hadir 23, Cuti 1, Sakit 3 -> Pokok (2.810.000/26)*23 = 2.485.769, Kehadiran (390.000/26)*23 = 345.000, Tunjangan FULL 300.000
  const adis = computePayslipBreakdown({
    baseSalary: 2810000,
    allowance: 300000,
    attendanceAllowance: 390000,
    workDays: 24,
    attendedDays: 23,
    paidLeaveDays: 1,
    approvedUnpaidLeaveDays: 3
  });
  assert.equal(adis.workDays, 23);
  assert.equal(adis.attendedDays, 23);
  assert.equal(adis.grossByWorkDays, 2485769);
  assert.equal(adis.attendanceAllowance, 345000);
  assert.equal(adis.allowance, 300000);
  assert.equal(adis.thp, 3130769);

  // Alex scenario: 24 attended + 3 approved Cuti -> Pokok capped at 26, Kehadiran = 24 * 15k = 360k
  const alex = computePayslipBreakdown({
    baseSalary: 2010000,
    allowance: 500000,
    attendanceAllowance: 390000,
    workDays: 27,
    attendedDays: 24,
    paidLeaveDays: 3
  });
  assert.equal(alex.workDays, 26);
  assert.equal(alex.attendedDays, 24);
  assert.equal(alex.grossByWorkDays, 2010000);
  assert.equal(alex.attendanceAllowance, 360000);
  assert.equal(alex.unpaidLeaveDeduction, -30000);
  assert.equal(alex.thp, 2870000);

  // Made scenario: 25 attended + 2 approved sick (31-day month) -> ZERO double-deduction! Both Pokok & Kehadiran = 24/26
  const made = computePayslipBreakdown({
    baseSalary: 1910000,
    allowance: 500000,
    attendanceAllowance: 390000,
    workDays: 25,
    attendedDays: 25,
    approvedUnpaidLeaveDays: 2
  });
  assert.equal(made.workDays, 24);
  assert.equal(made.attendedDays, 24);
  assert.equal(made.unpaidLeaveDaysGap, 2);
  assert.equal(made.unpaidLeaveDeduction, -176923);
  assert.equal(made.thp, 2623077);

  // Inactive staff prorateAllowance: Dein 15/26, Yohan 8/26, Arif 9/26
  const dein = computePayslipBreakdown({
    baseSalary: 1910000,
    allowance: 500000,
    attendanceAllowance: 390000,
    workDays: 15,
    attendedDays: 15,
    prorateAllowance: true
  });
  assert.equal(dein.allowanceBase, 500000);
  assert.equal(dein.allowance, 288462);
  assert.equal(dein.expectedTotalSalary + dein.unpaidLeaveDeduction, dein.thp);
  assert.equal(dein.thp, 1615385);

  const yohan = computePayslipBreakdown({
    baseSalary: 2865000,
    allowance: 500000,
    attendanceAllowance: 780000,
    workDays: 8,
    attendedDays: 8,
    prorateAllowance: true
  });
  assert.equal(yohan.thp, 1275384);

  const arif = computePayslipBreakdown({
    baseSalary: 1910000,
    allowance: 500000,
    attendanceAllowance: 390000,
    workDays: 9,
    attendedDays: 9,
    prorateAllowance: true
  });
  assert.equal(arif.thp, 969231);
});

test('resolveEffectiveExpectedDays defaults to 26 when roster is empty/incomplete (Gerry=1, Management=0)', () => {
  assert.equal(resolveEffectiveExpectedDays({ rosterExpectedDays: 1, rosterEntryCount: 1, periodDaysCount: 31 }), 26);
  assert.equal(resolveEffectiveExpectedDays({ rosterExpectedDays: 0, rosterEntryCount: 0, periodDaysCount: 31 }), 26);
  assert.equal(resolveEffectiveExpectedDays({ rosterExpectedDays: null, rosterEntryCount: null, periodDaysCount: 31 }), 26);
  assert.equal(resolveEffectiveExpectedDays({ rosterExpectedDays: 27, rosterEntryCount: 30, periodDaysCount: 31 }), 27);
  assert.equal(resolveEffectiveExpectedDays({ rosterExpectedDays: 15, rosterEntryCount: 18, periodDaysCount: 31 }), 15);
});

test('findOverlappingActiveLeave blocks duplicate active dates and allows resubmit after REJECTED', () => {
  const staff = { id: 'uuid-galang', legacy_code: 'JP-STO-12', name: 'Galang' };
  const existing = [
    { id: 'r1', staff_id: 'JP-STO-12', staff_name: 'Galang', start_date: '2026-12-13', end_date: '2026-12-13', category: 'SAKIT', status: 'REJECTED' },
    { id: 'r2', staff_id: 'JP-STO-12', staff_name: 'Galang', start_date: '2026-12-14', end_date: '2026-12-15', category: 'IZIN_BIASA', status: 'PENDING' },
    { id: 'r3', staff_id: 'uuid-galang', staff_name: 'Galang', start_date: '2026-12-20', end_date: '2026-12-21', approved_start_date: '2026-12-20', approved_end_date: '2026-12-22', category: 'SAKIT', status: 'ADJUSTED' },
    { id: 'r4', staff_id: 'JP-SER-01', staff_name: 'Other', start_date: '2026-12-13', end_date: '2026-12-13', category: 'SAKIT', status: 'APPROVED' }
  ];

  assert.equal(findOverlappingActiveLeave({ existingRequests: existing, staff, startDate: '2026-12-13', endDate: '2026-12-13' }), null);
  assert.equal(findOverlappingActiveLeave({ existingRequests: existing, staff, startDate: '2026-12-15', endDate: '2026-12-16' })?.id, 'r2');
  assert.equal(findOverlappingActiveLeave({ existingRequests: existing, staff, startDate: '2026-12-22', endDate: '2026-12-22' })?.id, 'r3');
  assert.equal(findOverlappingActiveLeave({ existingRequests: existing, staff, startDate: '2026-12-16', endDate: '2026-12-19' }), null);
});

test('normalizePayrollConfig applies per-month override without affecting other months', () => {
  const ms = {
    payroll_divisor_days: 26,
    payroll_max_paid_days: 26,
    payroll_overtime_rate_per_hour: 20000,
    payroll_period_overrides: {
      '2026-12': { divisorDays: 27, maxPaidDays: 27 }
    }
  };
  const dec = normalizePayrollConfig(ms, '2026-12');
  const jan = normalizePayrollConfig(ms, '2027-01');
  assert.equal(dec.divisorDays, 27);
  assert.equal(dec.maxPaidDays, 27);
  assert.equal(dec.overtimeRatePerHour, 20000);
  assert.equal(jan.divisorDays, 26);
  assert.equal(jan.maxPaidDays, 26);
});
