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

export function isPaidLeaveRequest(req) {
  if (!req) return false;
  const cat = String(req?.category || '').trim().toUpperCase();
  const typ = String(req?.type || '').trim().toUpperCase();
  return cat === 'CUTI' || typ === 'CUTI';
}

export function isUnpaidLeaveRequest(req) {
  if (!req) return false;
  if (isEarlyCheckoutOrLateLeave(req)) return false;
  if (isPaidLeaveRequest(req)) return false;
  return true;
}

export function findOverlappingActiveLeave({
  existingRequests = [],
  staff = null,
  startDate = '',
  endDate = ''
} = {}) {
  const reqStart = String(startDate || '').slice(0, 10);
  const reqEnd = String(endDate || reqStart).slice(0, 10);
  if (!reqStart || !reqEnd) return null;

  const idSet = new Set(
    [staff?.id, staff?.uuid, staff?.legacy_code, staff?.code].filter(Boolean).map((v) => String(v).trim().toUpperCase())
  );
  const staffNameLower = String(staff?.name || '').trim().toLowerCase();

  for (const lr of Array.isArray(existingRequests) ? existingRequests : []) {
    if (!lr) continue;
    const status = String(lr.status || 'PENDING').trim().toUpperCase();
    if (status === 'REJECTED' || status === 'CANCELLED' || status === 'CANCELLED_SILENT') continue;

    const lrIds = [lr.staff_id, lr.staffId, lr.staff_uuid, lr.legacy_code]
      .filter(Boolean)
      .map((v) => String(v).trim().toUpperCase());
    const lrNameLower = String(lr.staff_name || lr.name || '').trim().toLowerCase();
    const isSameStaff =
      (idSet.size > 0 && lrIds.some((id) => idSet.has(id))) ||
      (staffNameLower && lrNameLower && lrNameLower === staffNameLower);
    if (!isSameStaff) continue;

    const lrStart = String(lr.approved_start_date || lr.start_date || lr.date || '').slice(0, 10);
    const lrEnd = String(lr.approved_end_date || lr.end_date || lrStart).slice(0, 10);
    if (!lrStart || !lrEnd) continue;

    if (reqStart <= lrEnd && reqEnd >= lrStart) {
      return lr;
    }
  }
  return null;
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

export function computeUnpaidLeaveGap({
  expectedDays = null,
  actualDays = 0,
  leaveDays = 0,
  alpaDays = 0,
  backupDays = 0
} = {}) {
  const actual = Math.max(0, Number(actualDays || 0));
  const leave = Math.max(0, Number(leaveDays || 0));
  const alpa = Math.max(0, Number(alpaDays || 0));
  const backup = Math.max(0, Number(backupDays || 0));

  if (expectedDays != null && Number.isFinite(Number(expectedDays))) {
    const expected = Math.max(0, Number(expectedDays));
    const unpaidDays = Math.max(0, expected - actual);
    const extraOffDays = Math.max(0, actual - expected);
    const summaryParts = [];
    if (leave > 0) summaryParts.push(`${leave} Izin/Sakit/Cuti`);
    if (alpa > 0) summaryParts.push(`${alpa} Alpha`);
    if (extraOffDays > 0) summaryParts.push(`+${extraOffDays} backup/masuk hari OFF`);
    else if (backup > 0 && unpaidDays === 0) summaryParts.push(`+${backup} backup/masuk hari OFF`);
    return {
      hasRoster: true,
      expectedDays: expected,
      actualDays: actual,
      unpaidDays,
      extraOffDays,
      summaryParts
    };
  }

  return {
    hasRoster: false,
    expectedDays: null,
    actualDays: actual,
    unpaidDays: leave,
    extraOffDays: 0,
    summaryParts: leave > 0 ? [`${leave} Izin/Sakit/Cuti`] : []
  };
}

export function computeLateDeduction(totalLateMinutes, { negative = false, intervalMinutes = 10, amountRp = 50000 } = {}) {
  const interval = Math.max(1, Number(intervalMinutes) || 10);
  const rate = Math.max(0, Number(amountRp) || 0);
  const amount = Math.floor(Math.max(0, Number(totalLateMinutes || 0)) / interval) * rate;
  return negative ? -amount : amount;
}

export function computePointAdjustment(totalPoints) {
  const pts = Number(totalPoints || 0);
  if (pts < 0) return pts * 5000;
  if (pts > 0) return pts * 10000;
  return 0;
}

export const PAYROLL_DIVISOR_DAYS = 26;
export const FLEXIBLE_9H_MIN_MINUTES = 540;
export const FLEXIBLE_9H_GRACE_MINUTES = 10;
export const CUTI_DEDUCTION_PER_DAY = 15000;
export const DEFAULT_OVERTIME_RATE_PER_HOUR = 15000;

export function resolveEffectiveExpectedDays({
  rosterExpectedDays = null,
  rosterEntryCount = null,
  periodDaysCount = 30,
  defaultDays = PAYROLL_DIVISOR_DAYS
} = {}) {
  const fallback = Math.max(1, Math.round(Number(defaultDays) || PAYROLL_DIVISOR_DAYS));
  const isFullMonthRange = Number(periodDaysCount || 30) >= 25;
  if (isFullMonthRange && rosterEntryCount != null && Number(rosterEntryCount) <= 5) {
    return fallback;
  }
  const num = Number(rosterExpectedDays);
  if (rosterExpectedDays == null || !Number.isFinite(num) || num <= 0) {
    return isFullMonthRange ? fallback : null;
  }
  return Math.round(num);
}

export const DEFAULT_PAYROLL_CONFIG = {
  divisorDays: 26,
  capPaidDaysEnabled: true,
  maxPaidDays: 26,
  includeOvertime: true,
  overtimeRatePerHour: 15000,
  latePenaltyIntervalMinutes: 10,
  latePenaltyAmountRp: 50000,
  includePointsInThp: false
};

export function normalizePayrollConfig(masterSettings = null, periodKey = '') {
  const s = masterSettings && typeof masterSettings === 'object' ? masterSettings : {};
  const toNum = (v, fb, min = 0) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= min ? n : fb;
  };
  const rawOverrides = s.payroll_period_overrides && typeof s.payroll_period_overrides === 'object'
    ? s.payroll_period_overrides
    : (s.periodOverrides && typeof s.periodOverrides === 'object' ? s.periodOverrides : {});
  const periodOverrides = {};
  for (const [k, v] of Object.entries(rawOverrides)) {
    const pk = String(k || '').trim().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(pk) || !v || typeof v !== 'object') continue;
    const divVal = v.divisorDays ?? v.divisor_days ?? v.workingDays;
    const maxVal = v.maxPaidDays ?? v.max_paid_days ?? v.workingDays ?? divVal;
    const dNum = Number(divVal);
    const mNum = Number(maxVal);
    if ((Number.isFinite(dNum) && dNum >= 1) || (Number.isFinite(mNum) && mNum >= 1)) {
      periodOverrides[pk] = {
        divisorDays: Number.isFinite(dNum) && dNum >= 1 ? Math.min(31, Math.round(dNum)) : undefined,
        maxPaidDays: Number.isFinite(mNum) && mNum >= 1 ? Math.min(31, Math.round(mNum)) : undefined
      };
    }
  }
  const cleanPeriod = String(periodKey || s.periodKey || '').trim().slice(0, 7);
  const ov = /^\d{4}-\d{2}$/.test(cleanPeriod) ? periodOverrides[cleanPeriod] : null;
  const baseDivisor = Math.max(1, Math.round(toNum(s.payroll_divisor_days ?? s.divisorDays, DEFAULT_PAYROLL_CONFIG.divisorDays, 1)));
  const baseMaxPaid = Math.max(1, Math.round(toNum(s.payroll_max_paid_days ?? s.maxPaidDays, DEFAULT_PAYROLL_CONFIG.maxPaidDays, 1)));

  return {
    divisorDays: ov?.divisorDays ?? baseDivisor,
    capPaidDaysEnabled: s.payroll_cap_paid_days_enabled !== undefined
      ? Boolean(s.payroll_cap_paid_days_enabled)
      : (s.capPaidDaysEnabled !== undefined ? Boolean(s.capPaidDaysEnabled) : DEFAULT_PAYROLL_CONFIG.capPaidDaysEnabled),
    maxPaidDays: ov?.maxPaidDays ?? baseMaxPaid,
    includeOvertime: s.payroll_include_overtime !== undefined
      ? Boolean(s.payroll_include_overtime)
      : (s.includeOvertime !== undefined ? Boolean(s.includeOvertime) : DEFAULT_PAYROLL_CONFIG.includeOvertime),
    overtimeRatePerHour: Math.round(toNum(s.payroll_overtime_rate_per_hour ?? s.overtimeRatePerHour, DEFAULT_PAYROLL_CONFIG.overtimeRatePerHour, 0)),
    latePenaltyIntervalMinutes: Math.max(1, Math.round(toNum(s.late_penalty_interval_minutes ?? s.latePenaltyIntervalMinutes, DEFAULT_PAYROLL_CONFIG.latePenaltyIntervalMinutes, 1))),
    latePenaltyAmountRp: Math.round(toNum(s.late_penalty_amount_rp ?? s.latePenaltyAmountRp, DEFAULT_PAYROLL_CONFIG.latePenaltyAmountRp, 0)),
    includePointsInThp: s.payroll_include_points_in_thp !== undefined
      ? Boolean(s.payroll_include_points_in_thp)
      : Boolean(s.includePointsInThp),
    periodKey: /^\d{4}-\d{2}$/.test(cleanPeriod) ? cleanPeriod : null,
    periodOverrides
  };
}

const EXCLUDED_TEST_STAFF_IDS = new Set([
  '0F5CFF9C-1950-48E2-A9DB-3E8B7F3D6D43',
  'LC-SER-2831235'
]);
const EXCLUDED_TEST_STAFF_NAMES = new Set(['testt']);

const EXPORT_JP_PAYROLL_OVERRIDE_IDS = new Set([
  '122FAC66-5289-4535-8F44-1CCEE649BC1C',
  'JP-CLE-10',
  'FCC7E451-A681-4027-89B5-E7C28EA32325',
  'JP-CLE-09'
]);
const EXPORT_JP_PAYROLL_OVERRIDE_NAMES = new Set(['anang', 'emil']);

export function isExcludedTestAccount(record) {
  if (!record) return false;
  const ids = [record.id, record.uuid, record.staff_id, record.staff_uuid, record.legacy_code]
    .filter(Boolean)
    .map((v) => String(v).trim().toUpperCase());
  if (ids.some((id) => EXCLUDED_TEST_STAFF_IDS.has(id))) return true;
  const names = [record.name, record.staff_name]
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());
  return names.some((n) => EXCLUDED_TEST_STAFF_NAMES.has(n));
}

export function resolveExportPayrollVenue(record) {
  if (!record) return 'LuckyCat';
  const ids = [record.id, record.uuid, record.staff_id, record.staff_uuid, record.legacy_code]
    .filter(Boolean)
    .map((v) => String(v).trim().toUpperCase());
  if (ids.some((id) => EXPORT_JP_PAYROLL_OVERRIDE_IDS.has(id))) return 'JP Karaoke';
  const names = [record.name, record.staff_name]
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());
  if (names.some((n) => EXPORT_JP_PAYROLL_OVERRIDE_NAMES.has(n))) return 'JP Karaoke';
  const rawVenue = String(record.venue || record.staff_venue || '').toLowerCase();
  return rawVenue.includes('jp') ? 'JP Karaoke' : 'LuckyCat';
}

export function getMonthPeriodBounds(periodKey) {
  const clean = String(periodKey || '').trim();
  const match = clean.match(/^(\d{4})-(\d{2})$/);
  let year;
  let month;
  if (match) {
    year = Number(match[1]);
    month = Number(match[2]);
  } else {
    const wita = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Makassar',
      year: 'numeric',
      month: '2-digit'
    }).format(new Date());
    const [y, m] = wita.split('-').map(Number);
    year = y;
    month = m;
  }
  const mm = String(month).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    periodKey: `${year}-${mm}`,
    startDate: `${year}-${mm}-01`,
    endDate: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`
  };
}

function parseNotesObject(notes) {
  if (!notes) return {};
  if (typeof notes === 'object') return notes;
  try {
    const parsed = JSON.parse(String(notes));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function parseFlagsArray(flags) {
  if (!flags) return [];
  if (Array.isArray(flags)) return flags.map((f) => String(f || ''));
  try {
    const parsed = JSON.parse(String(flags));
    return Array.isArray(parsed) ? parsed.map((f) => String(f || '')) : [];
  } catch {
    return [];
  }
}

export function isLateFullyExcused(shift) {
  if (!shift) return false;
  const notes = parseNotesObject(shift.notes);
  const flags = parseFlagsArray(shift.flags);
  const lateStatus = String(shift.late_status || notes.late_status || '').trim().toUpperCase();
  if (lateStatus === 'APPROVED' || lateStatus === 'CLEARED_BY_MANAGER' || lateStatus === 'EXCUSED') {
    return true;
  }
  return flags.some((f) => {
    const up = f.toUpperCase();
    return up.includes('FLAG_LATE_EXCUSED') || up.includes('LATE_APPROVED') || up.includes('LATE_CLEARED');
  });
}

export function getShiftEffectiveLateMinutes(shift) {
  if (!shift) return 0;
  if (isLateFullyExcused(shift)) return 0;

  const notes = parseNotesObject(shift.notes);
  const flags = parseFlagsArray(shift.flags);
  const lateStatus = String(shift.late_status || notes.late_status || '').trim().toUpperCase();
  const isPartial = lateStatus === 'PARTIAL_APPROVED' || flags.some((f) => f.toUpperCase() === 'FLAG_LATE_PARTIAL');

  if (isPartial) {
    const remRaw = shift.late_remaining_minutes ?? notes.late_remaining_minutes;
    if (remRaw != null && remRaw !== '') {
      const rem = Number(remRaw);
      if (Number.isFinite(rem) && rem >= 0) return Math.round(rem);
    }
    const orig = Number(shift.late_original_minutes ?? notes.late_original_minutes ?? shift.late_minutes ?? shift.effective_late_minutes ?? 0);
    const excused = Number(shift.late_excused_minutes ?? notes.late_excused_minutes ?? 0);
    return Math.max(0, Math.round(orig - excused));
  }

  const raw = Number(
    shift.effective_late_minutes ??
    shift.late_remaining_minutes ??
    notes.late_remaining_minutes ??
    shift.late_minutes ??
    shift.late_original_minutes ??
    notes.late_original_minutes ??
    0
  );
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
}

export function isAuthorizedEarlyCheckout(shift) {
  if (!shift) return false;
  const notes = parseNotesObject(shift.notes);
  const flags = parseFlagsArray(shift.flags);
  if (notes.early_checkout_authorized || notes.early_departure_approved) return true;
  const leaveCat = String(notes.leave_category || shift.leave_category || '').toUpperCase();
  if (leaveCat === 'IZIN_PULANG_AWAL' || leaveCat === 'EARLY_DEPARTURE') return true;
  return flags.some((f) => {
    const up = f.toUpperCase();
    return up.includes('EARLY_CHECKOUT_AUTHORIZED') || up.includes('EARLY_DEPARTURE_APPROVED');
  });
}

export function isFlexible9hShift(shift, flexibleStaffIds = []) {
  if (!shift) return false;
  const num = Number(shift.shift_number ?? shift.shiftNumber ?? 0);
  const sched = String(shift.scheduled_start || shift.shift_label || '').toUpperCase();
  if (num === 99 || sched === 'FLEXIBLE' || sched.includes('FLEX')) return true;
  if (Array.isArray(flexibleStaffIds) && flexibleStaffIds.length > 0) {
    const idSet = new Set(flexibleStaffIds.map(String));
    const candidates = [shift.staff_id, shift.staff_uuid, shift.staff_legacy_code].filter(Boolean).map(String);
    if (candidates.some((id) => idSet.has(id))) return true;
  }
  return false;
}

export function computeShiftDurationMinutes(shift) {
  if (!shift) return 0;
  const explicit = Number(shift.duration_minutes ?? shift.work_minutes);
  if (Number.isFinite(explicit) && explicit > 0) return Math.round(explicit);
  const inIso = shift.check_in_time || shift.checkin_time || shift.clock_in;
  const outIso = shift.check_out_time || shift.checkout_time || shift.clock_out;
  if (!inIso || !outIso) return 0;
  const startMs = Date.parse(inIso);
  const endMs = Date.parse(outIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
  return Math.round((endMs - startMs) / 60000);
}

function getShiftOperationalDate(shift) {
  const raw = shift?.shift_date || shift?.date || shift?.check_in_time || shift?.checkin_time || '';
  return String(raw).slice(0, 10);
}

function buildStaffIdSet(staff) {
  return new Set(
    [staff?.id, staff?.uuid, staff?.legacy_code, staff?.code].filter(Boolean).map(String)
  );
}

function matchesStaff(record, idSet, staffNameLower) {
  const ids = [
    record?.staff_id,
    record?.staff_uuid,
    record?.staff_legacy_code,
    record?.staffId
  ].filter(Boolean).map(String);
  if (ids.some((id) => idSet.has(id))) return true;
  const rName = String(record?.staff_name || '').trim().toLowerCase();
  return Boolean(staffNameLower && rName && rName === staffNameLower);
}

export function aggregatePeriodPayrollMetrics({
  staff,
  shifts = [],
  leaveRequests = [],
  points = [],
  overtimeLogs = [],
  dayAdjustments = [],
  flexibleStaffIds = [],
  startDate,
  endDate
}) {
  const idSet = buildStaffIdSet(staff);
  const staffNameLower = String(staff?.name || '').trim().toLowerCase();
  const sDate = String(startDate || '').slice(0, 10);
  const eDate = String(endDate || '').slice(0, 10);

  const shiftsByDate = new Map();
  let accumulatedLateMinutes = 0;
  let lateIncidentCount = 0;
  let flexibleIncompleteDays = 0;
  const lateItems = [];
  const flexibleIncompleteItems = [];
  const workDayItems = [];

  for (const sh of Array.isArray(shifts) ? shifts : []) {
    if (!matchesStaff(sh, idSet, staffNameLower)) continue;
    const d = getShiftOperationalDate(sh);
    if (!d || (sDate && d < sDate) || (eDate && d > eDate)) continue;
    if (!shiftsByDate.has(d)) shiftsByDate.set(d, []);
    shiftsByDate.get(d).push(sh);

    const lateMins = getShiftEffectiveLateMinutes(sh);
    if (lateMins > 0) {
      const notes = parseNotesObject(sh.notes);
      const lateStatus = String(sh.late_status || notes.late_status || '').trim().toUpperCase();
      accumulatedLateMinutes += lateMins;
      lateIncidentCount += 1;
      lateItems.push({
        date: d,
        minutes: lateMins,
        status: lateStatus === 'PARTIAL_APPROVED' ? 'PARTIAL_APPROVED' : (lateStatus || 'LATE'),
        reason: String(notes.late_manager_note || notes.late_reason || sh.late_reason || '').trim(),
        shiftLabel: String(sh.shift_label || sh.scheduled_start || '').trim()
      });
    }
  }

  let qualifiedWorkDays = 0;
  let splitDays = 0;
  let authorizedEarlyDays = 0;

  for (const [d, dayShifts] of shiftsByDate.entries()) {
    const isSplitDay = dayShifts.length > 1 || dayShifts.some((sh) => String(sh.shift_label || sh.shift_type || '').toUpperCase().includes('SPLIT'));
    const hasAuthorizedEarly = dayShifts.some((sh) => isAuthorizedEarlyCheckout(sh));
    const isFlexDay = dayShifts.some((sh) => isFlexible9hShift(sh, flexibleStaffIds));
    const totalDayDurationMins = dayShifts.reduce((sum, sh) => sum + computeShiftDurationMinutes(sh), 0);

    if (isFlexDay && !hasAuthorizedEarly && totalDayDurationMins < (FLEXIBLE_9H_MIN_MINUTES - FLEXIBLE_9H_GRACE_MINUTES)) {
      flexibleIncompleteDays += 1;
      flexibleIncompleteItems.push({
        date: d,
        durationMinutes: totalDayDurationMins,
        requiredMinutes: FLEXIBLE_9H_MIN_MINUTES
      });
      continue;
    }

    qualifiedWorkDays += 1;
    if (isSplitDay) splitDays += 1;
    if (hasAuthorizedEarly) authorizedEarlyDays += 1;
    workDayItems.push({
      date: d,
      isSplit: isSplitDay,
      isAuthorizedEarly: hasAuthorizedEarly,
      isFlexible: isFlexDay,
      durationMinutes: totalDayDurationMins
    });
  }

  let unpaidLeaveDays = 0;
  let paidLeaveDays = 0;
  const approvedUnpaidLeaveDates = new Set();
  const rejectedAlphaDates = new Set();
  const rejectedWorkedDates = new Set();
  const unpaidLeaveItems = [];
  const paidLeaveItems = [];
  for (const lv of Array.isArray(leaveRequests) ? leaveRequests : []) {
    if (!matchesStaff(lv, idSet, staffNameLower)) continue;
    if (isEarlyCheckoutOrLateLeave(lv)) continue;
    const lvStart = String(lv.approved_start_date || lv.start_date || lv.date || '').slice(0, 10);
    const lvEnd = String(lv.approved_end_date || lv.end_date || lvStart).slice(0, 10);
    if (!lvStart) continue;
    const effStart = sDate && lvStart < sDate ? sDate : lvStart;
    const effEnd = eDate && lvEnd > eDate ? eDate : lvEnd;
    if (effEnd < effStart) continue;
    const diffMs = Date.parse(`${effEnd}T00:00:00Z`) - Date.parse(`${effStart}T00:00:00Z`);
    const days = Math.max(1, Math.round(diffMs / 86400000) + 1);
    const lvStatus = String(lv.status || 'PENDING').toUpperCase();
    const isPaid = isPaidLeaveRequest(lv);
    const item = {
      startDate: effStart,
      endDate: effEnd,
      days,
      kind: getLeaveKindLabel(lv),
      status: lvStatus,
      reason: String(lv.reason || lv.manager_notes || '').trim(),
      alphaDates: [],
      workedDates: []
    };
    if (isPaid) {
      if (lvStatus === 'APPROVED' || lvStatus === 'ADJUSTED') {
        paidLeaveDays += days;
        paidLeaveItems.push(item);
      }
      continue;
    }

    const startMs = Date.parse(`${effStart}T00:00:00Z`);
    for (let i = 0; i < days; i++) {
      const dStr = new Date(startMs + i * 86400000).toISOString().slice(0, 10);
      if (lvStatus === 'APPROVED' || lvStatus === 'ADJUSTED') {
        approvedUnpaidLeaveDates.add(dStr);
      } else if (lvStatus === 'REJECTED') {
        const dayRows = shiftsByDate.get(dStr) || [];
        const dayDur = dayRows.reduce((sum, sh) => sum + computeShiftDurationMinutes(sh), 0);
        const workedFull = dayRows.length > 0 && (dayDur >= FLEXIBLE_9H_MIN_MINUTES || dayRows.some((sh) => isAuthorizedEarlyCheckout(sh)));
        if (workedFull) {
          rejectedWorkedDates.add(dStr);
          item.workedDates.push(dStr);
        } else {
          rejectedAlphaDates.add(dStr);
          item.alphaDates.push(dStr);
        }
      }
    }

    unpaidLeaveDays += days;
    unpaidLeaveItems.push(item);
  }
  const approvedUnpaidLeaveDays = approvedUnpaidLeaveDates.size;
  const rejectedAlphaDays = rejectedAlphaDates.size;

  let accumulatedPoints = 0;
  const pointItems = [];
  for (const pt of Array.isArray(points) ? points : []) {
    if (!matchesStaff(pt, idSet, staffNameLower)) continue;
    const ptStatus = String(pt.status || '').trim().toUpperCase();
    if (ptStatus !== 'ACKNOWLEDGED') continue;
    const pDate = String(pt.wita_date || pt.point_date || pt.date || pt.created_at || '').slice(0, 10);
    if (pDate && ((sDate && pDate < sDate) || (eDate && pDate > eDate))) continue;
    const rawVal = Number(pt.points ?? pt.value ?? pt.amount ?? 0);
    if (!Number.isFinite(rawVal) || rawVal === 0) continue;
    const pType = String(pt.point_type || pt.type || '').trim().toUpperCase();
    const isPlus = pType === 'PLUS' || (pType === '' && rawVal > 0 && !String(pt.reason || '').toLowerCase().includes('tidak'));
    const signedVal = pType
      ? (pType === 'PLUS' ? Math.abs(rawVal) : -Math.abs(rawVal))
      : (rawVal < 0 ? rawVal : (isPlus ? Math.abs(rawVal) : -Math.abs(rawVal)));
    accumulatedPoints += signedVal;
    pointItems.push({
      date: pDate,
      points: signedVal,
      type: signedVal >= 0 ? 'PLUS' : 'MINUS',
      reason: String(pt.reason || pt.description || pt.category || pt.note || '').trim()
    });
  }

  const targetMonth = sDate.slice(0, 7);
  let manualAdjSum = 0;
  for (const adj of Array.isArray(dayAdjustments) ? dayAdjustments : []) {
    if (!matchesStaff(adj, idSet, staffNameLower)) continue;
    const adjMonth = String(adj.target_month || adj.month || adj.created_at || '').slice(0, 7);
    if (targetMonth && adjMonth && adjMonth !== targetMonth) continue;
    const delta = Number(adj.adjustment_days ?? adj.adjustmentDays ?? 0);
    if (Number.isFinite(delta)) manualAdjSum += delta;
  }

  const effectiveWorkDays = computeEffectiveWorkDays(qualifiedWorkDays, manualAdjSum);

  lateItems.sort((a, b) => a.date.localeCompare(b.date));
  pointItems.sort((a, b) => a.date.localeCompare(b.date));
  unpaidLeaveItems.sort((a, b) => a.startDate.localeCompare(b.startDate));
  paidLeaveItems.sort((a, b) => a.startDate.localeCompare(b.startDate));
  flexibleIncompleteItems.sort((a, b) => a.date.localeCompare(b.date));
  workDayItems.sort((a, b) => a.date.localeCompare(b.date));

  let overtimeMinutes = 0;
  const overtimeItems = [];
  for (const ot of Array.isArray(overtimeLogs) ? overtimeLogs : []) {
    if (!matchesStaff(ot, idSet, staffNameLower)) continue;
    const otStatus = String(ot.status || '').trim().toUpperCase();
    if (otStatus !== 'APPROVED' && otStatus !== 'PARTIAL') continue;
    const otDate = String(ot.overtime_date || ot.date || ot.start_time || ot.created_at || '').slice(0, 10);
    if (!otDate || (sDate && otDate < sDate) || (eDate && otDate > eDate)) continue;
    const mins = Math.max(0, Math.round(Number(ot.approved_minutes ?? ot.requested_minutes ?? 0) || 0));
    if (mins <= 0) continue;
    overtimeMinutes += mins;
    overtimeItems.push({
      date: otDate,
      minutes: mins,
      hours: Number((mins / 60).toFixed(2)),
      status: otStatus,
      reason: String(ot.reason || '').trim()
    });
  }
  overtimeItems.sort((a, b) => a.date.localeCompare(b.date));
  const overtimeHours = Number((overtimeMinutes / 60).toFixed(2));

  const paidWorkDays = effectiveWorkDays + paidLeaveDays;

  return {
    qualifiedWorkDays,
    manualAdjSum,
    effectiveWorkDays,
    paidLeaveDays,
    paidWorkDays,
    approvedUnpaidLeaveDays,
    rejectedAlphaDays,
    overtimeMinutes,
    overtimeHours,
    splitDays,
    authorizedEarlyDays,
    flexibleIncompleteDays,
    unpaidLeaveDays,
    accumulatedLateMinutes,
    lateIncidentCount,
    accumulatedPoints,
    lateItems,
    pointItems,
    overtimeItems,
    unpaidLeaveItems,
    paidLeaveItems,
    flexibleIncompleteItems,
    workDayItems
  };
}

export function computePayslipBreakdown({
  baseSalary = 0,
  allowance = 0,
  attendanceAllowance = 0,
  mealAllowance = 0,
  serviceCharge = 0,
  workDays = 0,
  attendedDays = null,
  paidLeaveDays = 0,
  approvedUnpaidLeaveDays = 0,
  overtimeMinutes = 0,
  totalPoints = 0,
  totalLateMinutes = 0,
  kasbon = 0,
  divisorDays = null,
  payrollConfig = null,
  prorateAllowance = false
} = {}) {
  const cfg = normalizePayrollConfig({
    ...(payrollConfig || {}),
    ...(divisorDays != null ? { payroll_divisor_days: divisorDays } : {})
  });
  const safeBase = Math.max(0, Math.round(Number(baseSalary) || 0));
  const safeAllowanceBase = Math.max(0, Math.round(Number(allowance) || 0));
  const safeAttendanceAllowanceBase = Math.max(0, Math.round(Number(attendanceAllowance) || 0));
  const safeMealAllowance = Math.max(0, Math.round(Number(mealAllowance) || 0));
  const safeServiceCharge = Math.max(0, Math.round(Number(serviceCharge) || 0));
  const safeDivisor = cfg.divisorDays;
  const rawWorkDays = Math.max(0, Number(workDays) || 0);
  const safePaidLeaveDays = Math.max(0, Number(paidLeaveDays) || 0);
  const safeApprovedUl = Math.max(0, Number(approvedUnpaidLeaveDays) || 0);
  const rawAttendedDays = attendedDays != null && Number.isFinite(Number(attendedDays))
    ? Math.max(0, Number(attendedDays))
    : Math.max(0, rawWorkDays - safePaidLeaveDays);
  const totalCoveredDays = rawWorkDays + safeApprovedUl;
  const cappedWorkDays = cfg.capPaidDaysEnabled ? Math.min(cfg.maxPaidDays, totalCoveredDays) : totalCoveredDays;
  const safeWorkDays = Math.max(0, cappedWorkDays - safeApprovedUl);
  const totalAttendanceCovered = rawAttendedDays + safeApprovedUl;
  const cappedAttendanceDays = cfg.capPaidDaysEnabled ? Math.min(cfg.maxPaidDays, totalAttendanceCovered) : totalAttendanceCovered;
  const safeAttendedDays = Math.max(0, cappedAttendanceDays - safeApprovedUl);
  const cappedDays = Math.max(0, rawWorkDays - safeWorkDays);
  const safeOvertimeMinutes = Math.max(0, Math.round(Number(overtimeMinutes) || 0));
  const overtimeHours = Number((safeOvertimeMinutes / 60).toFixed(2));
  const overtimePay = cfg.includeOvertime
    ? Math.round((safeOvertimeMinutes / 60) * cfg.overtimeRatePerHour)
    : 0;
  const safePoints = Number(totalPoints) || 0;
  const safeLateMins = Math.max(0, Math.round(Number(totalLateMinutes) || 0));
  const safeKasbon = Math.max(0, Math.round(Number(kasbon) || 0));

  const dailyRateExact = safeBase / safeDivisor;
  const grossByWorkDays = Math.round(dailyRateExact * safeWorkDays);
  const safeProrateAllowance = Boolean(prorateAllowance);
  const allowanceEarned = safeProrateAllowance
    ? Math.round((safeAllowanceBase / safeDivisor) * safeWorkDays)
    : safeAllowanceBase;
  const allowanceUnpaidDeduction = safeProrateAllowance
    ? Math.min(0, allowanceEarned - safeAllowanceBase)
    : 0;
  const dailyAttendanceRateExact = safeAttendanceAllowanceBase / safeDivisor;
  const attendanceAllowanceEarned = Math.round(dailyAttendanceRateExact * safeAttendedDays);
  const totalAllowances = allowanceEarned + attendanceAllowanceEarned + safeMealAllowance + safeServiceCharge;
  const pointAdjustment = computePointAdjustment(safePoints);
  const pointBonus = pointAdjustment > 0 ? pointAdjustment : 0;
  const pointDeduction = pointAdjustment < 0 ? pointAdjustment : 0;
  const lateDeduction = -(Math.floor(safeLateMins / cfg.latePenaltyIntervalMinutes) * cfg.latePenaltyAmountRp);
  const cutiDeduction = 0;
  const pointInThp = cfg.includePointsInThp ? pointAdjustment : 0;

  const expectedTotalSalary = safeBase + safeAllowanceBase + safeAttendanceAllowanceBase + safeMealAllowance + safeServiceCharge;
  const baseUnpaidDeduction = Math.min(0, grossByWorkDays - safeBase);
  const attendanceUnpaidDeduction = Math.min(0, attendanceAllowanceEarned - safeAttendanceAllowanceBase);
  const unpaidLeaveDeduction = baseUnpaidDeduction + allowanceUnpaidDeduction + attendanceUnpaidDeduction;
  const unpaidLeaveDaysGap = Math.max(0, safeDivisor - safeWorkDays);
  const attendanceLeaveDaysGap = Math.max(0, safeDivisor - safeAttendedDays);

  const thp = Math.max(0, grossByWorkDays + totalAllowances + overtimePay + pointInThp + lateDeduction - safeKasbon);

  return {
    baseSalary: safeBase,
    allowanceBase: safeAllowanceBase,
    allowance: allowanceEarned,
    allowanceUnpaidDeduction,
    prorateAllowance: safeProrateAllowance,
    attendanceAllowanceBase: safeAttendanceAllowanceBase,
    dailyAttendanceRate: Math.round(dailyAttendanceRateExact),
    rawAttendedDays,
    attendedDays: safeAttendedDays,
    attendanceAllowance: attendanceAllowanceEarned,
    mealAllowance: safeMealAllowance,
    serviceCharge: safeServiceCharge,
    expectedTotalSalary,
    baseUnpaidDeduction,
    attendanceUnpaidDeduction,
    unpaidLeaveDeduction,
    unpaidLeaveDaysGap,
    attendanceLeaveDaysGap,
    totalAllowances,
    overtimeMinutes: safeOvertimeMinutes,
    overtimeHours,
    overtimeRatePerHour: cfg.overtimeRatePerHour,
    includeOvertime: cfg.includeOvertime,
    overtimePay,
    divisorDays: safeDivisor,
    capPaidDaysEnabled: cfg.capPaidDaysEnabled,
    maxPaidDays: cfg.maxPaidDays,
    rawWorkDays,
    cappedDays,
    dailyRate: Math.round(dailyRateExact),
    workDays: safeWorkDays,
    paidLeaveDays: safePaidLeaveDays,
    approvedUnpaidLeaveDays: safeApprovedUl,
    cutiDeduction,
    grossByWorkDays,
    totalPoints: safePoints,
    pointAdjustment,
    pointBonus,
    pointDeduction,
    includePointsInThp: cfg.includePointsInThp,
    totalLateMinutes: safeLateMins,
    latePenaltyIntervalMinutes: cfg.latePenaltyIntervalMinutes,
    latePenaltyAmountRp: cfg.latePenaltyAmountRp,
    lateDeduction,
    kasbon: safeKasbon,
    thp
  };
}
