import ExcelJS from 'exceljs';
import { getOperationalDateYMD, formatWitaTimeOnly, formatWitaDateOnly, formatWitaDateTime, formatDuration } from './time.js';
import { resolveShift } from './shiftResolver.js';
import {
  isUnpaidLeaveRequest,
  getLeaveKindLabel,
  computeUnpaidLeaveGap,
  computeLateDeduction,
  isLateFullyExcused,
  getShiftEffectiveLateMinutes,
  computePayslipBreakdown,
  aggregatePeriodPayrollMetrics,
  normalizePayrollConfig,
  resolveEffectiveExpectedDays,
  isExcludedTestAccount,
  resolveExportPayrollVenue
} from './payrollRules.js';

const EXCEL_EDIT_PROTECT_PASSWORD =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_EXCEL_PROTECT_PASSWORD) || '080894';

export async function protectWorkbookForReadOnly(workbook) {
  if (!workbook || !Array.isArray(workbook.worksheets)) return workbook;
  const opts = {
    selectLockedCells: true,
    selectUnlockedCells: true,
    formatCells: false,
    formatColumns: false,
    formatRows: false,
    insertColumns: false,
    insertRows: false,
    insertHyperlinks: false,
    deleteColumns: false,
    deleteRows: false,
    sort: true,
    autoFilter: true,
    pivotTables: false,
    objects: false,
    scenarios: false
  };
  for (const ws of workbook.worksheets) {
    await ws.protect(EXCEL_EDIT_PROTECT_PASSWORD, opts);
  }
  return workbook;
}

/**
 * Maps standard English/ISO weekday to Indonesian abbreviation.
 */
function getIndonesianShortDay(dateObj) {
  const days = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  return days[dateObj.getDay()] || '';
}

/**
 * Extracts WITA date and time components from an ISO timestamp.
 */
function getWitaComponents(isoString) {
  if (!isoString) return null;
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return null;

  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Makassar',
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });

  const parts = formatter.formatToParts(d);
  const weekday = parts.find((p) => p.type === 'weekday')?.value || '';
  const day = parts.find((p) => p.type === 'day')?.value || '';
  const month = parts.find((p) => p.type === 'month')?.value || '';
  const year = parts.find((p) => p.type === 'year')?.value || '';
  const hour = parts.find((p) => p.type === 'hour')?.value || '00';
  const minute = parts.find((p) => p.type === 'minute')?.value || '00';

  const dayMap = {
    Mon: 'Sen',
    Tue: 'Sel',
    Wed: 'Rab',
    Thu: 'Kam',
    Fri: 'Jum',
    Sat: 'Sab',
    Sun: 'Min'
  };
  const indoDay = dayMap[weekday] || weekday;

  const curH = parseInt(hour, 10);
  const curM = parseInt(minute, 10);

  return {
    dayName: indoDay,
    dateStr: `${day}/${month}`,
    fullDateStr: `${day}/${month}/${year}`,
    ymd: `${year}-${month}-${day}`,
    timeStr: `${hour}:${minute}`,
    hour: curH,
    minute: curM,
    totalMinutes: curH * 60 + curM
  };
}

/**
 * Formats an executive KPI metric card cell.
 */
function formatKpiCard(worksheet, cellRef, label, value, bgArgb, textArgb) {
  const cell = worksheet.getCell(cellRef);
  cell.value = `${label}: ${value}`;
  cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: textArgb } };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
  cell.alignment = { horizontal: 'center', vertical: 'middle' };
  cell.border = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
  };
}

function formatMinutesShort(mins) {
  const m = Math.max(0, Math.round(Number(mins) || 0));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h > 0 && rem > 0) return `${h}j ${rem}m`;
  if (h > 0) return `${h}j`;
  return `${rem}m`;
}

/**
 * Builds a dedicated Payroll Recap sheet for a venue (JP Karaoke or LuckyCat),
 * grouped by division, displaying all staff month-to-date with late, leave, overtime (with reason), and points.
 */
function isEligibleForServiceCharge(joinDateStr, refDateYmd) {
  if (!joinDateStr) return false;
  const cleanJoin = String(joinDateStr).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanJoin)) return false;
  const [jy, jm, jd] = cleanJoin.split('-').map(Number);
  const refClean =
    refDateYmd && /^\d{4}-\d{2}-\d{2}$/.test(String(refDateYmd).slice(0, 10))
      ? String(refDateYmd).slice(0, 10)
      : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date());

  // Add exactly 3 calendar months to join date (clamped to end of month)
  const targetYear = jy + Math.floor((jm - 1 + 3) / 12);
  const targetMonth = ((jm - 1 + 3) % 12) + 1;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const threeMonthsDate = `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(Math.min(jd, maxDay)).padStart(2, '0')}`;

  // Eligible ONLY if strictly more than 3 months (refDate > joinDate + 3 months)
  return refClean > threeMonthsDate;
}

function buildVenuePayrollSheet({
  workbook,
  sheetName,
  venueTitle,
  theme,
  staffList = [],
  shifts = [],
  leaveRequests = [],
  dayAdjustments = [],
  overtimeLogs = [],
  staffPointTotals = [],
  schedules = [],
  periodStart = '',
  periodEnd = '',
  exportTimestamp = '',
  rosterAudit = null,
  biodataMap = {},
  exportConfig = {},
  payrollConfig = null,
  flexibleStaffIds = []
}) {
  const pCfg = normalizePayrollConfig(payrollConfig, String(periodStart || '').slice(0, 7));
  const flexIdSet = new Set((Array.isArray(flexibleStaffIds) ? flexibleStaffIds : []).map((id) => String(id).trim().toUpperCase()));
  const cfg = exportConfig?.include_all
    ? {
        include_deductions: true,
        include_points: true,
        include_overtime: true,
        include_leave: true,
        include_sc_eligibility: true
      }
    : {
        include_deductions: exportConfig?.include_deductions !== false,
        include_points: exportConfig?.include_points !== false,
        include_overtime: exportConfig?.include_overtime !== false,
        include_leave: exportConfig?.include_leave !== false,
        include_sc_eligibility: exportConfig?.include_sc_eligibility !== false
      };

  const allColumns = [
    { key: 'no', header: 'No.', width: 6 },
    { key: 'staff_id', header: 'ID Staff', width: 14 },
    { key: 'name', header: 'Nama Staff', width: 24 },
    { key: 'role', header: 'Jabatan / Divisi', width: 22 },
    { key: 'expected_days', header: 'Expected (Roster)', width: 17 },
    { key: 'work_days', header: 'Hari Kerja (Hadir)', width: 17 },
    { key: 'late_mins', header: 'Total Telat (Menit)', width: 17 },
    { key: 'late_detail', header: 'Detail Tanggal & Menit Telat', width: 42 },
    { key: 'izin_count', header: 'Unpaid Leave (Exp-Real)', width: 20, show: cfg.include_leave },
    { key: 'izin_detail', header: 'Detail Unpaid Leave (Izin/Sakit/Cuti/Alpha)', width: 42, show: cfg.include_leave },
    { key: 'ot_total', header: 'Total Lembur (ACC)', width: 19, show: cfg.include_overtime },
    { key: 'ot_detail', header: 'Detail Lembur & Alasan Staff', width: 48, show: cfg.include_overtime },
    { key: 'late_deduction', header: 'Potongan Telat (Rp)', width: 20, show: cfg.include_deductions },
    { key: 'status', header: 'Notes', width: 34 }
  ];
  const columns = allColumns.filter((c) => c.show !== false);
  const colLetter = (idx1) => String.fromCharCode(64 + idx1);
  const lastColLetter = colLetter(columns.length);
  const colByKey = new Map(columns.map((c, idx) => [c.key, { ...c, num: idx + 1, letter: colLetter(idx + 1) }]));
  const worksheet = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', ySplit: 6, showGridLines: true }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '6:6' },
    headerFooter: { oddFooter: 'Halaman &P dari &N  |  ' + sheetName }
  });

  const inDateRange = (ymd) => {
    if (!ymd) return false;
    const d = String(ymd).slice(0, 10);
    if (periodStart && d < periodStart) return false;
    if (periodEnd && d > periodEnd) return false;
    return true;
  };

  // Calculate staff metrics
  const staffMetrics = staffList.map((staff) => {
    const staffKeys = new Set(
      [staff.id, staff.uuid, staff.legacy_code]
        .filter(Boolean)
        .map((k) => String(k).trim().toUpperCase())
    );
    const staffNameLower = (staff.name || '').trim().toLowerCase();

    const matchesStaff = (record) => {
      const candidates = [record.staff_id, record.staffId, record.staff_uuid, record.legacy_code]
        .filter(Boolean)
        .map((k) => String(k).trim().toUpperCase());
      if (candidates.some((c) => staffKeys.has(c))) return true;
      const rName = (record.staff_name || record.name || '').trim().toLowerCase();
      return Boolean(staffNameLower && rName === staffNameLower);
    };

    // 1. Completed shifts only
    const staffShifts = shifts.filter((s) => {
      const isCompleted = s.status === 'COMPLETED' || (s.checkout_time && s.status !== 'IN_PROGRESS' && s.status !== 'ON_DUTY');
      return matchesStaff(s) && isCompleted && s.checkin_time;
    });

    const uniqueWorkDates = new Set(
      staffShifts
        .map((s) => String(s.date || getOperationalDateYMD(s.checkin_time) || '').slice(0, 10))
        .filter(Boolean)
    );
    const actualWorkDays = uniqueWorkDates.size;
    const manualAdjSum = (dayAdjustments || [])
      .filter((a) => matchesStaff(a))
      .reduce((acc, a) => acc + Number(a.adjustment_days || 0), 0);
    const totalHariKerja = Math.min(31, Math.max(0, actualWorkDays + manualAdjSum));
    const rosterRow = Array.isArray(rosterAudit?.rows)
      ? rosterAudit.rows.find((r) => matchesStaff(r))
      : null;
    const periodSpanDays = (periodStart && periodEnd)
      ? Math.max(1, Math.round((Date.parse(`${periodEnd}T00:00:00Z`) - Date.parse(`${periodStart}T00:00:00Z`)) / 86400000) + 1)
      : 30;
    const expectedDays = resolveEffectiveExpectedDays({
      rosterExpectedDays: rosterRow?.expectedDays ?? null,
      rosterEntryCount: rosterRow?.rosterEntryCount ?? null,
      periodDaysCount: periodSpanDays,
      defaultDays: pCfg.divisorDays
    });
    const isMgmt = (staff.division || '').toLowerCase().includes('management');
    const isFlexStaff = isMgmt || [staff.id, staff.uuid, staff.legacy_code].filter(Boolean).some((id) => flexIdSet.has(String(id).trim().toUpperCase()));

    // 2. Late check-in occurrences, total late minutes, and special anomaly flags
    const lateOccurrences = [];
    let totalLateMinutes = 0;
    let specialAnomalyCount = 0;

    staffShifts.forEach((s) => {
      const sFlags = Array.isArray(s.flags) ? s.flags : [];
      if (
        sFlags.includes('FLAG_MISSING_CHECKOUT') ||
        sFlags.includes('FLAG_OUTSIDE_GEOFENCE')
      ) {
        specialAnomalyCount += 1;
      }
      const inWita = getWitaComponents(s.checkin_time);
      if (!inWita) return;

      let parsedNotes = {};
      try {
        parsedNotes = typeof s.notes === 'string' ? JSON.parse(s.notes || '{}') : (s.notes || {});
      } catch {
        parsedNotes = {};
      }
      const explicitSchedStart = parsedNotes?.scheduled_start || null;

      const resolved = resolveShift(
        {
          ...s,
          scheduled_start: explicitSchedStart || undefined,
          scheduled_end: parsedNotes?.scheduled_end || undefined,
          staff_venue: s.staff_venue || staff.venue,
          staff_division: s.staff_division || staff.division,
          staff_role: s.staff_role || staff.role
        },
        schedules
      );
      const schedStart =
        explicitSchedStart ||
        (resolved?.startTime && resolved.startTime !== '-' ? resolved.startTime : null) ||
        s.scheduled_start ||
        staff.shift_start ||
        '13:00';
      let isLate = false;
      let lateMinutes = 0;

      if (!isFlexStaff && schedStart && schedStart.includes(':') && schedStart !== '00:00' && schedStart !== 'FLEXIBLE' && resolved?.shiftNumber !== 99) {
        const [sh, sm] = schedStart.split(':').map(Number);
        const schedM = sh * 60 + sm;
        let diff = inWita.totalMinutes - schedM;
        if (diff < -720) diff += 1440;
        if (diff > 720) diff -= 1440;
        if (diff > 10) {
          isLate = true;
          lateMinutes = diff - 10;
        }
      }

      let flagsArr = [];
      try {
        flagsArr = Array.isArray(s.flags) ? s.flags : JSON.parse(s.flags || '[]');
      } catch {
        flagsArr = [];
      }

      const lateStatus = s.late_status || parsedNotes?.late_status || '';
      const lateExcusedMins = Number(s.late_excused_minutes ?? parsedNotes?.late_excused_minutes ?? 0);
      const isAcc = isLateFullyExcused(s);
      const isPartial = !isAcc && (lateStatus === 'PARTIAL_APPROVED' || flagsArr.includes('FLAG_LATE_PARTIAL'));

      const effectiveLateMinutes = isFlexStaff
        ? 0
        : getShiftEffectiveLateMinutes({
            ...s,
            late_minutes: lateMinutes > 0 ? lateMinutes : (s.late_minutes ?? s.late_original_minutes ?? 0)
          });

      if (!isAcc && effectiveLateMinutes > 0) {
        totalLateMinutes += effectiveLateMinutes;
        lateOccurrences.push({
          date: inWita.dateStr,
          minutes: effectiveLateMinutes,
          text: isPartial
            ? `• ${inWita.dayName}, ${inWita.dateStr}: ${effectiveLateMinutes}m (Sisa Partial, Toleransi ${lateExcusedMins}m)`
            : `• ${inWita.dayName}, ${inWita.dateStr}: ${effectiveLateMinutes}m (Masuk ${inWita.timeStr})`
        });
      }
    });

    // 3. Leave / Sakit / Cuti / Alpha (Unpaid Leave = max(0, Expected - Actual))
    const approvedLeaveDates = new Set();
    const leaveDetails = [];

    (leaveRequests || []).forEach((req) => {
      if (!matchesStaff(req)) return;
      const lvStatus = String(req.status || '').trim().toUpperCase();
      if (lvStatus !== 'APPROVED' && lvStatus !== 'ADJUSTED') return;
      if (!isUnpaidLeaveRequest(req)) return;

      const sYmd = String(req.approved_start_date || req.start_date || '').slice(0, 10);
      const eYmd = String(req.approved_end_date || req.end_date || sYmd).slice(0, 10);
      const overlapsRange = (!periodStart || eYmd >= periodStart) && (!periodEnd || sYmd <= periodEnd);
      if (!overlapsRange) return;

      const effStart = periodStart && sYmd < periodStart ? periodStart : sYmd;
      const effEnd = periodEnd && eYmd > periodEnd ? periodEnd : eYmd;
      const spanDays = Math.max(1, Math.round((Date.parse(`${effEnd}T00:00:00Z`) - Date.parse(`${effStart}T00:00:00Z`)) / 86400000) + 1);
      const startMs = Date.parse(`${effStart}T00:00:00Z`);
      let addedDays = 0;
      for (let i = 0; i < spanDays; i++) {
        const dStr = new Date(startMs + i * 86400000).toISOString().slice(0, 10);
        if (!approvedLeaveDates.has(dStr)) {
          approvedLeaveDates.add(dStr);
          addedDays++;
        }
      }
      if (addedDays === 0) return;

      const kind = getLeaveKindLabel(req);
      const dateLabel = eYmd && eYmd !== sYmd
        ? `${formatWitaDateOnly(sYmd)}–${formatWitaDateOnly(eYmd)}`
        : formatWitaDateOnly(sYmd);
      leaveDetails.push(`• ${dateLabel}: ${kind} (${addedDays} hr - Unpaid)`);
    });
    const approvedLeaveDays = approvedLeaveDates.size;

    const unpaidGap = computeUnpaidLeaveGap({
      expectedDays,
      actualDays: totalHariKerja,
      leaveDays: Math.max(approvedLeaveDays, Number(rosterRow?.leaveDays || 0)),
      alpaDays: Number(rosterRow?.alpaDays || 0),
      backupDays: Number(rosterRow?.backupDays || 0)
    });
    const totalIzinDays = unpaidGap.unpaidDays;
    if (unpaidGap.hasRoster) {
      if (Number(rosterRow?.alpaDays || 0) > 0) {
        leaveDetails.push(`• ${Number(rosterRow.alpaDays)} hr Alpha (tidak hadir)`);
      }
      if (unpaidGap.extraOffDays > 0) {
        leaveDetails.push(`• +${unpaidGap.extraOffDays} hr backup/masuk hari OFF`);
      }
    }

    // 4. Approved / Partial Overtime Logs (including staff's written reason!)
    let totalOvertimeMinutes = 0;
    const overtimeDetails = [];

    (overtimeLogs || []).forEach((ot) => {
      if (!matchesStaff(ot)) return;
      if (ot.status !== 'APPROVED' && ot.status !== 'PARTIAL') return;
      if (!inDateRange(ot.overtime_date)) return;

      const mins = Number(ot.approved_minutes || 0);
      if (mins <= 0) return;

      totalOvertimeMinutes += mins;
      const dParts = String(ot.overtime_date || '').split('-');
      const shortDate = dParts.length === 3 ? `${dParts[2]}/${dParts[1]}` : ot.overtime_date;
      const timeRange = `${ot.start_time_hm || ''}${ot.end_time_hm ? `–${ot.end_time_hm}` : ''}`;
      const accLabel = ot.status === 'PARTIAL' ? `ACC Partial ${formatMinutesShort(mins)}` : `ACC Penuh ${formatMinutesShort(mins)}`;
      const reasonTxt = ot.reason ? ` — "${ot.reason}"` : '';
      overtimeDetails.push(`• ${shortDate} (${timeRange}) [${accLabel}]${reasonTxt}`);
    });

    // 5. Late Deduction only (poin tidak memengaruhi gaji — poin hanya untuk SC)
    const lateDeduction = computeLateDeduction(totalLateMinutes, {
      negative: true,
      intervalMinutes: pCfg.latePenaltyIntervalMinutes,
      amountRp: pCfg.latePenaltyAmountRp
    });

    let statusLabel = lateDeduction < 0 ? 'Ada Potongan Telat' : 'Normal';
    let statusBg = lateDeduction < 0 ? 'FFFEF3C7' : 'FFDCFCE7';
    let statusText = lateDeduction < 0 ? 'FF92400E' : 'FF166534';

    return {
      staff,
      staffCode: staff.legacy_code || staff.id || '-',
      division: staff.division || 'Umum',
      role: staff.role || staff.division || '-',
      actualWorkDays,
      manualAdjSum,
      expectedDays,
      totalHariKerja,
      totalLateMinutes,
      lateOccurrences,
      totalIzinDays,
      leaveDetails,
      totalOvertimeMinutes,
      overtimeDetails,
      lateDeduction,
      statusLabel,
      statusBg,
      statusText
    };
  });

  // Calculate Overall Venue Stats for KPI Cards
  const totalStaffCount = staffMetrics.length;
  const venueTotalHariKerja = staffMetrics.reduce((sum, s) => sum + s.totalHariKerja, 0);
  const venueTotalLateMinutes = staffMetrics.reduce((sum, s) => sum + s.totalLateMinutes, 0);
  const venueTotalOvertimeMinutes = staffMetrics.reduce((sum, s) => sum + s.totalOvertimeMinutes, 0);
  const venueTotalIzin = staffMetrics.reduce((sum, s) => sum + s.totalIzinDays, 0);

  // 1. BANNER TITLE ROW (Row 1)
  worksheet.mergeCells(`A1:${lastColLetter}1`);
  const titleCell = worksheet.getCell('A1');
  titleCell.value = cfg.include_deductions
    ? `${venueTitle} — REKAPITULASI ABSENSI & PERHITUNGAN GAJI`
    : `${venueTitle} — REKAPITULASI ABSENSI & PERFORMA STAF`;
  titleCell.font = { name: 'Segoe UI', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: theme.primaryArgb } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(1).height = 36;

  // 2. SUBTITLE & METADATA (Row 2)
  worksheet.mergeCells(`A2:${lastColLetter}2`);
  const subCell = worksheet.getCell('A2');
  const startFmt = periodStart ? formatWitaDateOnly(periodStart) : '-';
  const endFmt = periodEnd ? formatWitaDateOnly(periodEnd) : '-';
  const cleanExportTime = String(exportTimestamp || '').replace(/\s*WITA\s*$/i, '') + ' WITA';
  subCell.value = cfg.include_deductions
    ? `Periode: ${startFmt} s/d ${endFmt}  |  Exported: ${cleanExportTime}  |  Potongan Telat (-Rp 50.000 per kelipatan 10 mnt jika tidak ACC) • Poin hanya untuk SC (periode 14–13)`
    : `Periode: ${startFmt} s/d ${endFmt}  |  Exported: ${cleanExportTime}`;
  subCell.font = { name: 'Segoe UI', size: 10, italic: true, color: { argb: 'FFCBD5E1' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: theme.secondaryArgb } };
  subCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(2).height = 22;

  // 3. STATS SUMMARY KPI CARDS (Row 4)
  worksheet.getRow(3).height = 10;

  worksheet.mergeCells('A4:B4');
  formatKpiCard(worksheet, 'A4', 'TOTAL KARYAWAN', `${totalStaffCount} Orang`, 'FFF1F5F9', 'FF0F172A');

  worksheet.mergeCells('C4:E4');
  formatKpiCard(worksheet, 'C4', 'TOTAL HARI KERJA', `${venueTotalHariKerja} Hari`, 'FFD1FAE5', 'FF065F46');

  worksheet.mergeCells('F4:G4');
  formatKpiCard(
    worksheet,
    'F4',
    'TOTAL MENIT TELAT',
    `${venueTotalLateMinutes} mnt`,
    venueTotalLateMinutes > 0 ? 'FFFEE2E2' : 'FFDCFCE7',
    venueTotalLateMinutes > 0 ? 'FF991B1B' : 'FF166534'
  );

  if (cfg.include_leave && cfg.include_overtime && columns.length >= 10) {
    worksheet.mergeCells('H4:I4');
    formatKpiCard(worksheet, 'H4', 'UNPAID LEAVE (IZIN/SAKIT)', `${venueTotalIzin} Hari`, 'FFE0F2FE', 'FF075985');

    worksheet.mergeCells(`J4:${lastColLetter}4`);
    formatKpiCard(
      worksheet,
      'J4',
      'TOTAL LEMBUR (ACC)',
      `${formatMinutesShort(venueTotalOvertimeMinutes)} (${venueTotalOvertimeMinutes} mnt)`,
      'FFEDE9FE',
      'FF5B21B6'
    );
  } else if ((cfg.include_leave || cfg.include_overtime) && columns.length >= 8) {
    worksheet.mergeCells(`H4:${lastColLetter}4`);
    formatKpiCard(
      worksheet,
      'H4',
      cfg.include_overtime ? 'TOTAL LEMBUR (ACC)' : 'UNPAID LEAVE (IZIN/SAKIT)',
      cfg.include_overtime
        ? `${formatMinutesShort(venueTotalOvertimeMinutes)} (${venueTotalOvertimeMinutes} mnt)`
        : `${venueTotalIzin} Hari`,
      cfg.include_overtime ? 'FFEDE9FE' : 'FFE0F2FE',
      cfg.include_overtime ? 'FF5B21B6' : 'FF075985'
    );
  }
  worksheet.getRow(4).height = 26;

  worksheet.getRow(5).height = 12;

  // 4. TABLE COLUMNS HEADER (Row 6)
  const headerRow = worksheet.getRow(6);
  headerRow.height = 30;

  columns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = col.header;
    cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: theme.headerArgb } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'medium', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
    };
  });

  // Group staff metrics by Division
  const divisionMap = new Map();
  staffMetrics.forEach((item) => {
    const div = item.division || 'Lainnya';
    if (!divisionMap.has(div)) divisionMap.set(div, []);
    divisionMap.get(div).push(item);
  });

  let currentRowIdx = 7;
  let globalStaffNumber = 1;
  const divLateSubtotalRefs = [];
  const divLateDeductSubtotalRefs = [];

  for (const [divisionName, divStaffList] of divisionMap.entries()) {
    // 5. DIVISION GROUP BANNER ROW
    worksheet.mergeCells(`A${currentRowIdx}:${lastColLetter}${currentRowIdx}`);
    const divBanner = worksheet.getCell(`A${currentRowIdx}`);
    divBanner.value = `📁 DIVISI: ${divisionName.toUpperCase()} (${divStaffList.length} Karyawan)`;
    divBanner.font = { name: 'Segoe UI', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
    divBanner.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: theme.divisionBannerArgb } };
    divBanner.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    worksheet.getRow(currentRowIdx).height = 25;
    currentRowIdx++;

    let divTotalExpectedDays = 0;
    let divHasExpected = false;
    let divTotalHariKerja = 0;
    let divTotalLateMins = 0;
    let divTotalIzin = 0;
    let divTotalOvertimeMins = 0;
    let divTotalLateDeduction = 0;
    const divStartRow = currentRowIdx;

    divStaffList.forEach((metric, sIdx) => {
      const row = worksheet.getRow(currentRowIdx);
      const isEven = sIdx % 2 === 0;
      const baseBgColor = isEven ? 'FFFFFFFF' : 'FFF8FAFC';

      if (metric.expectedDays != null) {
        divTotalExpectedDays += metric.expectedDays;
        divHasExpected = true;
      }
      divTotalHariKerja += metric.totalHariKerja;
      divTotalLateMins += metric.totalLateMinutes;
      divTotalIzin += metric.totalIzinDays;
      divTotalOvertimeMins += metric.totalOvertimeMinutes;
      divTotalLateDeduction += metric.lateDeduction;

      const lateText = metric.lateOccurrences.length > 0
        ? metric.lateOccurrences.map((o) => o.text).join('\n')
        : '✓ Tepat Waktu';

      const izinText = metric.leaveDetails.length > 0
        ? metric.leaveDetails.join('\n')
        : '-';

      const otText = metric.overtimeDetails.length > 0
        ? metric.overtimeDetails.join('\n')
        : '-';

      const lineCount = Math.max(
        metric.lateOccurrences.length,
        metric.leaveDetails.length,
        metric.overtimeDetails.length,
        1
      );
      row.height = Math.max(26, lineCount * 17 + 8);

      const workDaysText = metric.manualAdjSum !== 0
        ? `${metric.totalHariKerja} Hari (${metric.actualWorkDays}${metric.manualAdjSum > 0 ? '+' : ''}${metric.manualAdjSum})`
        : `${metric.totalHariKerja} Hari`;

      const otTotalText = metric.totalOvertimeMinutes > 0
        ? `${formatMinutesShort(metric.totalOvertimeMinutes)} (${metric.totalOvertimeMinutes}m)`
        : '0';

      const statusVal = (() => {
        if (!cfg.include_sc_eligibility) return metric.statusLabel;
        const bio =
          biodataMap[String(metric.staff.id)] ||
          (metric.staff.uuid ? biodataMap[String(metric.staff.uuid)] : null) ||
          {};
        const scEligible = isEligibleForServiceCharge(bio.tanggal_bergabung, periodEnd);
        if (!scEligible) return metric.statusLabel;
        return metric.statusLabel && metric.statusLabel !== '-'
          ? `${metric.statusLabel} • Berhak SC`
          : 'Berhak SC';
      })();

      const lateColLetter = colByKey.get('late_mins')?.letter || 'F';

      const isStaffInactive = metric.staff.is_active === false || metric.staff.is_active === 0;
      const rowByKey = {
        no: globalStaffNumber++,
        staff_id: metric.staffCode,
        name: isStaffInactive ? `${metric.staff.name || '-'} (Non-Aktif)` : (metric.staff.name || '-'),
        role: metric.role,
        expected_days: metric.expectedDays != null ? `${metric.expectedDays} Hari` : '-',
        work_days: workDaysText,
        late_mins: metric.totalLateMinutes,
        late_detail: lateText,
        izin_count: metric.totalIzinDays > 0 ? `${metric.totalIzinDays} Hari` : '0',
        izin_detail: izinText,
        ot_total: otTotalText,
        ot_detail: otText,
        late_deduction: { formula: `INT(${lateColLetter}${currentRowIdx}/${pCfg.latePenaltyIntervalMinutes})*-${pCfg.latePenaltyAmountRp}`, result: metric.lateDeduction },
        status: statusVal
      };

      row.values = columns.map((col) => rowByKey[col.key]);

      columns.forEach((col, colIdx) => {
        const c = colIdx + 1;
        const cell = row.getCell(c);
        cell.font = { name: 'Segoe UI', size: 9.5, color: { argb: 'FF1E293B' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: baseBgColor } };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
        };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };

        if (col.key === 'staff_id') {
          cell.font = { name: 'Consolas', size: 9, color: { argb: 'FF475569' } };
        }
        if (col.key === 'name') {
          cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
          cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
        }
        if (col.key === 'role') {
          cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
        }
        if (col.key === 'expected_days' && metric.expectedDays != null) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0F2FE' } };
          cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF075985' } };
        }
        if (col.key === 'work_days' && metric.totalHariKerja > 0) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
          cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF166534' } };
        }
        if (col.key === 'late_mins') {
          cell.numFmt = '0" mnt"';
          if (metric.totalLateMinutes === 0) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
            cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF166534' } };
          } else if (metric.totalLateMinutes <= 30) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
            cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF92400E' } };
          } else {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
            cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF991B1B' } };
          }
        }
        if (col.key === 'late_detail') {
          cell.alignment = { vertical: 'middle', horizontal: metric.lateOccurrences.length > 0 ? 'left' : 'center', wrapText: true, indent: metric.lateOccurrences.length > 0 ? 1 : 0 };
          cell.font = { name: 'Segoe UI', size: 9, color: { argb: metric.lateOccurrences.length > 0 ? 'FF991B1B' : 'FF166534' } };
        }
        if (col.key === 'izin_count' && metric.totalIzinDays > 0) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0F2FE' } };
          cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF075985' } };
        }
        if (col.key === 'izin_detail') {
          cell.alignment = { vertical: 'middle', horizontal: metric.leaveDetails.length > 0 ? 'left' : 'center', wrapText: true, indent: metric.leaveDetails.length > 0 ? 1 : 0 };
        }
        if (col.key === 'ot_total' && metric.totalOvertimeMinutes > 0) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDE9FE' } };
          cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF5B21B6' } };
        }
        if (col.key === 'ot_detail') {
          cell.alignment = { vertical: 'middle', horizontal: metric.overtimeDetails.length > 0 ? 'left' : 'center', wrapText: true, indent: metric.overtimeDetails.length > 0 ? 1 : 0 };
          if (metric.overtimeDetails.length > 0) {
            cell.font = { name: 'Segoe UI', size: 9, color: { argb: 'FF4C1D95' } };
          }
        }
        if (col.key === 'points') {
          if (metric.totalPoints >= 0) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
            cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF166534' } };
          } else if (metric.totalPoints > -20) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEDD5' } };
            cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF9A3412' } };
          } else {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
            cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF991B1B' } };
          }
        }
        if (col.key === 'sc_deduction') {
          cell.numFmt = '"Rp "#,##0;-"Rp "#,##0;"Rp 0"';
          if (metric.serviceChargeDeduction < 0) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
            cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF991B1B' } };
          } else {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
            cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF166534' } };
          }
        }
        if (col.key === 'late_deduction') {
          cell.numFmt = '"Rp "#,##0;-"Rp "#,##0;"Rp 0"';
          if (metric.lateDeduction < 0) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
            cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF991B1B' } };
          } else {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
            cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF166534' } };
          }
        }
        if (col.key === 'total_deduction') {
          cell.numFmt = '"Rp "#,##0;-"Rp "#,##0;"Rp 0"';
          if (metric.totalDeduction < 0) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFECACA' } };
            cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF7F1D1D' } };
          } else {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
            cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF166534' } };
          }
        }
        if (col.key === 'status') {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: metric.statusBg } };
          cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: metric.statusText } };
          cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        }
      });

      currentRowIdx++;
    });

    const divEndRow = currentRowIdx - 1;
    if (colByKey.has('late_mins')) divLateSubtotalRefs.push(`${colByKey.get('late_mins').letter}${currentRowIdx}`);
    if (colByKey.has('late_deduction')) divLateDeductSubtotalRefs.push(`${colByKey.get('late_deduction').letter}${currentRowIdx}`);

    // 6. DIVISION SUBTOTAL ROW
    worksheet.mergeCells(`A${currentRowIdx}:D${currentRowIdx}`);
    const subtotalLabel = worksheet.getCell(`A${currentRowIdx}`);
    subtotalLabel.value = `SUBTOTAL ${divisionName.toUpperCase()} (${divStaffList.length} Orang)`;
    subtotalLabel.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
    subtotalLabel.alignment = { horizontal: 'right', vertical: 'middle', indent: 1 };

    const subtotalRow = worksheet.getRow(currentRowIdx);
    subtotalRow.height = 24;

    const subtotalByKey = {
      expected_days: divHasExpected ? `${divTotalExpectedDays} Hari` : '-',
      work_days: `${divTotalHariKerja} Hari`,
      late_mins: colByKey.has('late_mins') ? { formula: `SUM(${colByKey.get('late_mins').letter}${divStartRow}:${colByKey.get('late_mins').letter}${divEndRow})`, result: divTotalLateMins } : divTotalLateMins,
      late_detail: '-',
      izin_count: `${divTotalIzin} Hari`,
      izin_detail: '-',
      ot_total: divTotalOvertimeMins > 0 ? formatMinutesShort(divTotalOvertimeMins) : '0',
      ot_detail: '-',
      late_deduction: colByKey.has('late_deduction') ? { formula: `SUM(${colByKey.get('late_deduction').letter}${divStartRow}:${colByKey.get('late_deduction').letter}${divEndRow})`, result: divTotalLateDeduction } : divTotalLateDeduction,
      status: '-'
    };

    columns.forEach((col, colIdx) => {
      const c = colIdx + 1;
      const cell = subtotalRow.getCell(c);
      if (c >= 5 && subtotalByKey[col.key] !== undefined) {
        cell.value = subtotalByKey[col.key];
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
        if (col.key === 'late_mins') cell.numFmt = '0" mnt"';
        if (['sc_deduction', 'late_deduction', 'total_deduction'].includes(col.key)) cell.numFmt = '"Rp "#,##0;-"Rp "#,##0;"Rp 0"';
      }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FF94A3B8' } },
        bottom: { style: 'double', color: { argb: 'FF64748B' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
      };
    });

    currentRowIdx++;
  }

  // 7. VENUE GRAND TOTAL ROW
  worksheet.mergeCells(`A${currentRowIdx}:D${currentRowIdx}`);
  const grandLabel = worksheet.getCell(`A${currentRowIdx}`);
  grandLabel.value = `GRAND TOTAL ${venueTitle} (${totalStaffCount} Orang)`;
  grandLabel.font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
  grandLabel.alignment = { horizontal: 'right', vertical: 'middle', indent: 1 };

  const grandRow = worksheet.getRow(currentRowIdx);
  grandRow.height = 28;

  const venueHasExpected = staffMetrics.some((s) => s.expectedDays != null);
  const venueTotalExpectedDays = staffMetrics.reduce((s, m) => s + (m.expectedDays || 0), 0);
  const venueTotalLateDeduction = staffMetrics.reduce((s, m) => s + m.lateDeduction, 0);
  const grandByKey = {
    expected_days: venueHasExpected ? `${venueTotalExpectedDays} Hari` : '-',
    work_days: `${venueTotalHariKerja} Hari`,
    late_mins: divLateSubtotalRefs.length > 0 ? { formula: `SUM(${divLateSubtotalRefs.join(',')})`, result: venueTotalLateMinutes } : venueTotalLateMinutes,
    late_detail: '-',
    izin_count: `${venueTotalIzin} Hari`,
    izin_detail: '-',
    ot_total: venueTotalOvertimeMinutes > 0 ? formatMinutesShort(venueTotalOvertimeMinutes) : '0',
    ot_detail: '-',
    late_deduction: divLateDeductSubtotalRefs.length > 0 ? { formula: `SUM(${divLateDeductSubtotalRefs.join(',')})`, result: venueTotalLateDeduction } : venueTotalLateDeduction,
    status: '-'
  };

  columns.forEach((col, colIdx) => {
    const c = colIdx + 1;
    const cell = grandRow.getCell(c);
    if (c >= 5 && grandByKey[col.key] !== undefined) {
      cell.value = grandByKey[col.key];
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      if (col.key === 'late_mins') cell.numFmt = '0" mnt"';
      if (['sc_deduction', 'late_deduction', 'total_deduction'].includes(col.key)) cell.numFmt = '"Rp "#,##0;-"Rp "#,##0;"Rp 0"';
    }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: theme.primaryArgb } };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FFFFFFFF' } },
      bottom: { style: 'medium', color: { argb: 'FFFFFFFF' } },
      left: { style: 'thin', color: { argb: 'FF475569' } },
      right: { style: 'thin', color: { argb: 'FF475569' } }
    };
  });

  columns.forEach((col, idx) => {
    worksheet.getColumn(idx + 1).width = col.width;
  });
}

/**
 * Builds the Detail Completed Shifts sheet (strictly excluding on-process / uncompleted shifts).
 */
function buildCompletedShiftsDetailSheet({ workbook, shifts = [], exportTimestamp = '' }) {
  const worksheet = workbook.addWorksheet('Rincian Shift Selesai', {
    views: [{ showGridLines: true }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }
  });

  // Filter strictly completed shifts
  const completedShifts = shifts.filter(
    (s) =>
      (s.status === 'COMPLETED' || (s.checkout_time && s.status !== 'IN_PROGRESS' && s.status !== 'ON_DUTY')) &&
      s.checkin_time
  );

  // 1. BANNER TITLE ROW (Row 1)
  worksheet.mergeCells('A1:N1');
  const titleCell = worksheet.getCell('A1');
  titleCell.value = 'RINCIAN SELURUH SHIFT SELESAI (AUDIT & CROSS-CHECK GAJI)';
  titleCell.font = { name: 'Segoe UI', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(1).height = 34;

  // 2. SUBTITLE (Row 2)
  worksheet.mergeCells('A2:N2');
  const subCell = worksheet.getCell('A2');
  const cleanExportTime = String(exportTimestamp || '').replace(/\s*WITA\s*$/i, '') + ' WITA';
  subCell.value = `Exported: ${cleanExportTime}  |  Total Shift Selesai: ${completedShifts.length} Record  |  Shift Aktif/Sedang Berjalan (On-Process) Tidak Dicantumkan`;
  subCell.font = { name: 'Segoe UI', size: 9.5, italic: true, color: { argb: 'FFCBD5E1' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
  subCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(2).height = 20;

  worksheet.getRow(3).height = 10;

  // 3. TABLE HEADERS (Row 4)
  const columns = [
    { key: 'no', header: 'No.', width: 6 },
    { key: 'date', header: 'Tanggal', width: 14 },
    { key: 'venue', header: 'Outlet / Venue', width: 16 },
    { key: 'division', header: 'Divisi / Bagian', width: 20 },
    { key: 'shift', header: 'Shift & Jadwal', width: 18 },
    { key: 'staff_name', header: 'Nama Karyawan', width: 26 },
    { key: 'checkin_time', header: 'Jam Masuk', width: 15 },
    { key: 'break_start_time', header: 'Mulai Istirahat', width: 16 },
    { key: 'break_end_time', header: 'Selesai Istirahat', width: 16 },
    { key: 'break_duration', header: 'Durasi Istirahat', width: 16 },
    { key: 'checkout_time', header: 'Jam Pulang', width: 15 },
    { key: 'work_duration', header: 'Durasi Kerja', width: 15 },
    { key: 'status', header: 'Status Shift', width: 16 },
    { key: 'flags', header: 'Audit Flags & Catatan', width: 36 }
  ];

  const headerRow = worksheet.getRow(4);
  headerRow.height = 28;

  columns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = col.header;
    cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF475569' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      bottom: { style: 'medium', color: { argb: 'FF475569' } },
      right: { style: 'thin', color: { argb: 'FF334155' } }
    };
  });

  // Populate data rows (Row 5 onward)
  completedShifts.forEach((shift, index) => {
    const rowNumber = 5 + index;
    const row = worksheet.getRow(rowNumber);
    row.height = 24;

    const isEven = index % 2 === 0;
    const baseBgColor = isEven ? 'FFFFFFFF' : 'FFF8FAFC';

    const isJP = (shift.staff_venue || shift.venue || '').toLowerCase().includes('jp');
    const venueText = shift.staff_venue || shift.venue || (isJP ? 'JP Karaoke' : 'LuckyCat');

    const flagsArr = Array.isArray(shift.flags) ? shift.flags : [];
    const hasFlags = flagsArr.length > 0;
    const flagText = hasFlags ? flagsArr.join(', ') : '✓ NORMAL';

    const breakDurationText = shift.break_duration_minutes
      ? `${shift.break_duration_minutes} Menit`
      : '-';

    const effectiveWorkMinutes =
      flagsArr.includes('FLAG_MISSING_CHECKOUT') && !shift.checkout_time
        ? 540
        : shift.duration_minutes;
    const workDurationText = effectiveWorkMinutes
      ? formatDuration(effectiveWorkMinutes)
      : '-';

    const shiftInfo = resolveShift(shift);

    row.values = [
      index + 1,
      shift.date || (shift.checkin_time ? formatWitaDateOnly(shift.checkin_time) : '-'),
      venueText,
      shift.staff_division || shift.division || '-',
      `${shiftInfo.badgeLabel} (${shiftInfo.timeRange})`,
      shift.staff_name || '-',
      shift.checkin_time ? formatWitaTimeOnly(shift.checkin_time) : '-',
      shift.break_start_time ? formatWitaTimeOnly(shift.break_start_time) : '-',
      shift.break_end_time ? formatWitaTimeOnly(shift.break_end_time) : '-',
      breakDurationText,
      shift.checkout_time
        ? formatWitaTimeOnly(shift.checkout_time)
        : (flagsArr.includes('FLAG_MISSING_CHECKOUT') ? 'Lupa Checkout (Auto 06:00)' : '-'),
      workDurationText,
      'COMPLETED',
      flagText
    ];

    for (let c = 1; c <= 14; c++) {
      const cell = row.getCell(c);
      cell.font = { name: 'Segoe UI', size: 9, color: { argb: 'FF1E293B' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: baseBgColor } };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };

      if (c === 6) {
        cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
        cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: 'FF0F172A' } };
      }

      if (c === 3) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: isJP ? 'FFF3E8FF' : 'FFFEF3C7' }
        };
        cell.font = {
          name: 'Segoe UI',
          size: 9,
          bold: true,
          color: { argb: isJP ? 'FF6B21A8' : 'FF92400E' }
        };
      }

      if (c === 13) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
        cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: 'FF475569' } };
      }

      if (c === 14) {
        cell.alignment = { vertical: 'middle', horizontal: hasFlags ? 'left' : 'center', indent: hasFlags ? 1 : 0 };
        cell.font = {
          name: 'Segoe UI',
          size: 9,
          bold: hasFlags,
          color: { argb: hasFlags ? 'FF9F1239' : 'FF166534' }
        };
      }
    }
  });

  columns.forEach((col, idx) => {
    worksheet.getColumn(idx + 1).width = col.width;
  });
}

/**
 * Builds the Detail Lateness sheet with dates, times, minutes late, reason, and manager review status.
 */
function buildLatenessDetailSheet({ workbook, shifts = [], allStaff = [], exportTimestamp = '' }) {
  const worksheet = workbook.addWorksheet('Rincian Log Keterlambatan', {
    views: [{ showGridLines: true }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }
  });

  // Filter shifts that were late
  const lateShifts = [];
  shifts.forEach((s) => {
    if (!s.checkin_time) return;
    const inWita = getWitaComponents(s.checkin_time);
    if (!inWita) return;

    const matchedStaff = (allStaff || []).find(
      (st) =>
        String(st.id) === String(s.staff_id) ||
        (st.uuid && String(st.uuid) === String(s.staff_id)) ||
        (st.name || '').trim().toLowerCase() === (s.staff_name || '').trim().toLowerCase()
    );

    const isMgmt = (matchedStaff?.division || s.staff_division || s.division || '').toLowerCase().includes('management');
    const schedStart = s.scheduled_start || matchedStaff?.shift_start || '13:00';
    let isLate = false;
    let lateMinutes = 0;

    if (!isMgmt && schedStart && schedStart.includes(':') && schedStart !== '00:00' && schedStart !== 'FLEXIBLE') {
      const [sh, sm] = schedStart.split(':').map(Number);
      const schedM = sh * 60 + sm;
      let diff = inWita.totalMinutes - schedM;
      if (diff < -720) diff += 1440;
      if (diff > 720) diff -= 1440;
      if (diff > 10) {
        isLate = true;
        lateMinutes = diff - 10;
      }
    }

    let flagsArr = [];
    try {
      flagsArr = Array.isArray(s.flags) ? s.flags : JSON.parse(s.flags || '[]');
    } catch {
      flagsArr = [];
    }

    let parsedDetailNotes = {};
    try {
      parsedDetailNotes = typeof s.notes === 'string' ? JSON.parse(s.notes || '{}') : (s.notes || {});
    } catch {
      parsedDetailNotes = {};
    }

    const detailLateStatus = s.late_status || parsedDetailNotes?.late_status || '';
    const detailExcusedMins = Number(s.late_excused_minutes ?? parsedDetailNotes?.late_excused_minutes ?? 0);
    const detailRemainingMins = s.late_remaining_minutes ?? parsedDetailNotes?.late_remaining_minutes;

    const isAcc = isLateFullyExcused(s);
    const isPartial = !isAcc && (flagsArr.includes('FLAG_LATE_PARTIAL') || detailLateStatus === 'PARTIAL_APPROVED');
    const isRejected = flagsArr.some((f) => String(f).includes('LATE_REJECTED')) || detailLateStatus === 'REJECTED';

    const effectiveLateMinutes = isMgmt
      ? 0
      : getShiftEffectiveLateMinutes({
          ...s,
          late_minutes: lateMinutes > 0 ? lateMinutes : (s.late_minutes ?? s.late_original_minutes ?? 0)
        });

    if (effectiveLateMinutes > 0 || isAcc || isRejected) {
      const origMinutes = s.late_original_minutes ?? parsedDetailNotes?.late_original_minutes ?? effectiveLateMinutes;
      const shouldShow = effectiveLateMinutes > 0 || isAcc;
      if (!shouldShow) return;
      const statusText = isAcc
        ? 'Di-ACC Manajer'
        : isPartial
        ? `ACC Sebagian (Toleransi ${detailExcusedMins}m)`
        : isRejected
        ? 'Ditolak'
        : 'Menunggu Review';

      lateShifts.push({
        shift: s,
        inWita,
        schedStart,
        lateMinutes: effectiveLateMinutes,
        originalLateMinutes: origMinutes,
        statusText,
        isAcc,
        isPartial,
        isRejected,
        staffName: s.staff_name || matchedStaff?.name || '-',
        venue: s.staff_venue || s.venue || matchedStaff?.venue || '-',
        division: s.staff_division || s.division || matchedStaff?.division || '-',
        reason: s.late_reason || s.notes || 'Tidak ada alasan tertulis',
        reviewer: s.late_reviewed_by || s.reviewed_by || '-'
      });
    }
  });

  // Sort by checkin time descending
  lateShifts.sort((a, b) => new Date(b.shift.checkin_time).getTime() - new Date(a.shift.checkin_time).getTime());

  // 1. Title Banner
  worksheet.mergeCells('A1:L1');
  const titleCell = worksheet.getCell('A1');
  titleCell.value = 'RINCIAN LOG KETERLAMBATAN STAFF (DETAIL TANGGAL, JAM & ALASAN)';
  titleCell.font = { name: 'Segoe UI', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF991B1B' } }; // Red 800
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(1).height = 34;

  // 2. Subtitle
  worksheet.mergeCells('A2:L2');
  const subCell = worksheet.getCell('A2');
  const cleanExportTime = String(exportTimestamp || '').replace(/\s*WITA\s*$/i, '') + ' WITA';
  subCell.value = `Exported: ${cleanExportTime}  |  Total Kejadian Telat (>10 Menit Grace Period): ${lateShifts.length} Kejadian  |  Acuan Evaluasi Gaji & Disiplin`;
  subCell.font = { name: 'Segoe UI', size: 9.5, italic: true, color: { argb: 'FFFEE2E2' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7F1D1D' } };
  subCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(2).height = 20;

  worksheet.getRow(3).height = 10;

  // 3. Headers
  const columns = [
    { key: 'no', header: 'No.', width: 6 },
    { key: 'date', header: 'Hari & Tanggal', width: 20 },
    { key: 'staff_name', header: 'Nama Karyawan', width: 26 },
    { key: 'venue', header: 'Outlet / Venue', width: 16 },
    { key: 'division', header: 'Divisi / Bagian', width: 22 },
    { key: 'sched_start', header: 'Jadwal Masuk', width: 15 },
    { key: 'actual_in', header: 'Jam Masuk', width: 17 },
    { key: 'late_minutes', header: 'Keterlambatan', width: 16 },
    { key: 'reason', header: 'Alasan Tertulis Karyawan', width: 42 },
    { key: 'status', header: 'Status Review', width: 18 },
    { key: 'reviewer', header: 'Reviewer / Manajer', width: 20 },
    { key: 'late_deduction', header: 'Potongan Telat (Rp)', width: 20 }
  ];

  const headerRow = worksheet.getRow(4);
  headerRow.height = 28;
  columns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = col.header;
    cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7F1D1D' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'medium', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
    };
  });

  // 4. Data Rows
  lateShifts.forEach((item, index) => {
    const rowIdx = index + 5;
    const row = worksheet.getRow(rowIdx);
    row.height = 24;

    const isEven = index % 2 === 0;
    const baseBg = isEven ? 'FFFFFFFF' : 'FFFDF2F2';

    const lateDedResult = item.isAcc ? 0 : Math.floor(item.lateMinutes / 10) * -50000;
    row.values = [
      index + 1,
      `${item.inWita.dayName}, ${item.inWita.fullDateStr}`,
      item.staffName,
      item.venue,
      item.division,
      item.schedStart ? `${item.schedStart} WITA` : '-',
      item.shift.checkin_time ? `${item.inWita.timeStr} WITA` : '-',
      item.isPartial
        ? `+${item.lateMinutes}m (dari ${item.originalLateMinutes}m, ACC ${item.shift?.late_excused_minutes || 0}m)`
        : `+${item.lateMinutes} Menit`,
      `"${item.reason}"`,
      item.statusText,
      item.reviewer,
      { formula: `IF(J${rowIdx}="Di-ACC Manajer",0,${Math.floor(item.lateMinutes / 10)}*-50000)`, result: lateDedResult }
    ];

    for (let c = 1; c <= 12; c++) {
      const cell = row.getCell(c);
      cell.font = { name: 'Segoe UI', size: 9, color: { argb: 'FF1E293B' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: baseBg } };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };

      if (c === 3) {
        cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
        cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: 'FF0F172A' } };
      }
      if (c === 8) {
        cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: 'FF991B1B' } };
      }
      if (c === 9) {
        cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
        cell.font = { name: 'Segoe UI', size: 8.5, italic: true, color: { argb: 'FF334155' } };
      }
      if (c === 10) {
        cell.font = {
          name: 'Segoe UI',
          size: 9,
          bold: true,
          color: { argb: item.isAcc ? 'FF166534' : item.isRejected ? 'FF991B1B' : 'FFB45309' }
        };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: item.isAcc ? 'FFDCFCE7' : item.isRejected ? 'FFFEE2E2' : 'FFFEF3C7' }
        };
      }
      if (c === 12) {
        cell.numFmt = '"Rp "#,##0;-"Rp "#,##0;"Rp 0"';
        cell.font = {
          name: 'Segoe UI',
          size: 9,
          bold: true,
          color: { argb: lateDedResult < 0 ? 'FF991B1B' : 'FF166534' }
        };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: lateDedResult < 0 ? 'FFFEE2E2' : 'FFDCFCE7' }
        };
      }
    }
  });

  columns.forEach((col, idx) => {
    worksheet.getColumn(idx + 1).width = col.width;
  });
}

/**
 * Builds the Detail Leave & Cuti Requests sheet with category, date range, requested days, reason, and manager approval notes.
 */
function buildLeaveRequestsDetailSheet({ workbook, leaveRequests = [], exportTimestamp = '' }) {
  const worksheet = workbook.addWorksheet('Rincian Izin & Cuti', {
    views: [{ showGridLines: true }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }
  });

  const list = [...(leaveRequests || [])].sort(
    (a, b) => new Date(b.created_at || b.start_date || 0).getTime() - new Date(a.created_at || a.start_date || 0).getTime()
  );

  // 1. Title Banner
  worksheet.mergeCells('A1:L1');
  const titleCell = worksheet.getCell('A1');
  titleCell.value = 'RINCIAN SELURUH PENGAJUAN IZIN & CUTI KARYAWAN (AUDIT HRD & GAJI)';
  titleCell.font = { name: 'Segoe UI', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF581C87' } }; // Purple 900
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(1).height = 34;

  // 2. Subtitle
  worksheet.mergeCells('A2:L2');
  const subCell = worksheet.getCell('A2');
  const cleanExportTime = String(exportTimestamp || '').replace(/\s*WITA\s*$/i, '') + ' WITA';
  subCell.value = `Exported: ${cleanExportTime}  |  Total Pengajuan: ${list.length} Data  |  Kebijakan Payroll: Semua Izin/Sakit/Cuti (ACC maupun tidak) = UNPAID LEAVE (tidak dihitung Hari Kerja)`;
  subCell.font = { name: 'Segoe UI', size: 9.5, italic: true, color: { argb: 'FFF3E8FF' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF6B21A8' } };
  subCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(2).height = 20;

  worksheet.getRow(3).height = 10;

  // 3. Headers
  const columns = [
    { key: 'no', header: 'No.', width: 6 },
    { key: 'staff_name', header: 'Nama Karyawan', width: 26 },
    { key: 'venue', header: 'Outlet / Venue', width: 16 },
    { key: 'division', header: 'Divisi / Bagian', width: 22 },
    { key: 'category', header: 'Jenis / Kategori', width: 20 },
    { key: 'period', header: 'Periode Tanggal', width: 28 },
    { key: 'days', header: 'Jumlah Hari', width: 14 },
    { key: 'reason', header: 'Alasan Pengajuan', width: 40 },
    { key: 'status', header: 'Status Review', width: 18 },
    { key: 'approved_days', header: 'Hari Di-ACC', width: 14 },
    { key: 'reviewer', header: 'Di-Review Oleh', width: 20 },
    { key: 'notes', header: 'Catatan Manajer', width: 34 }
  ];

  const headerRow = worksheet.getRow(4);
  headerRow.height = 28;
  columns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = col.header;
    cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF6B21A8' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'medium', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
    };
  });

  list.forEach((req, index) => {
    const rowIdx = index + 5;
    const row = worksheet.getRow(rowIdx);
    row.height = 24;

    const isEven = index % 2 === 0;
    const baseBg = isEven ? 'FFFFFFFF' : 'FFFAF5FF';

    const isApproved = req.status === 'APPROVED';
    const isAdjusted = req.status === 'ADJUSTED';
    const isRejected = req.status === 'REJECTED';

    const statusLabel = isApproved
      ? 'Disetujui Penuh'
      : isAdjusted
      ? 'ACC Parsial'
      : isRejected
      ? 'Ditolak'
      : 'Menunggu Review';

    const categoryLabel =
      req.category === 'SAKIT'
        ? 'Sakit (Surat Dokter)'
        : req.type === 'CUTI'
        ? 'Cuti Tahunan'
        : req.category === 'IZIN_PULANG_AWAL'
        ? `Izin Pulang Awal (${req.departure_time || '-'})`
        : 'Izin Tidak Masuk';

    const periodStr =
      req.category === 'IZIN_PULANG_AWAL'
        ? formatWitaDateOnly(req.start_date)
        : `${formatWitaDateOnly(req.start_date)} s/d ${formatWitaDateOnly(req.end_date)}`;

    row.values = [
      index + 1,
      req.staff_name || '-',
      req.staff_venue || '-',
      req.staff_division || '-',
      categoryLabel,
      periodStr,
      `${req.requested_days || 1} Hari`,
      `"${req.reason || '-'}"`,
      statusLabel,
      isApproved ? `${req.requested_days || 1} Hari` : isAdjusted ? `${req.approved_days || 1} Hari` : '0 Hari',
      req.reviewed_by || '-',
      req.manager_notes || '-'
    ];

    for (let c = 1; c <= 12; c++) {
      const cell = row.getCell(c);
      cell.font = { name: 'Segoe UI', size: 9, color: { argb: 'FF1E293B' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: baseBg } };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };

      if (c === 2) {
        cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
        cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: 'FF0F172A' } };
      }
      if (c === 8) {
        cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
        cell.font = { name: 'Segoe UI', size: 8.5, italic: true, color: { argb: 'FF334155' } };
      }
      if (c === 9) {
        cell.font = {
          name: 'Segoe UI',
          size: 9,
          bold: true,
          color: {
            argb: isApproved ? 'FF166534' : isAdjusted ? 'FF1E40AF' : isRejected ? 'FF991B1B' : 'FFB45309'
          }
        };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: {
            argb: isApproved ? 'FFDCFCE7' : isAdjusted ? 'FFDBEAFE' : isRejected ? 'FFFEE2E2' : 'FFFEF3C7'
          }
        };
      }
    }
  });

  columns.forEach((col, idx) => {
    worksheet.getColumn(idx + 1).width = col.width;
  });
}

function buildVisualRosterSheet({
  workbook,
  sheetName,
  venueTitle,
  rosterRows = [],
  dates = [],
  periodStart = '',
  periodEnd = '',
  logoId = null,
  includeExpectedReal = true
}) {
  const ws = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 5 }]
  });

  const dayNames = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const totalCols = Math.max(11, 2 + dates.length);

  // Embed Staff Portal Logo if available
  if (logoId !== null && logoId !== undefined) {
    try {
      ws.addImage(logoId, {
        tl: { col: Math.max(2, totalCols - 1.5), row: 0 },
        ext: { width: 54, height: 54 }
      });
    } catch {}
  }

  // Title
  ws.mergeCells(1, 1, 1, totalCols);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = `${venueTitle} — SCHEDULE MATRIX & EXPECTED vs REAL`;
  titleCell.font = { name: 'Calibri', size: 15, bold: true, underline: true, color: { argb: 'FF0F172A' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 28;

  ws.mergeCells(2, 1, 2, totalCols);
  const subCell = ws.getCell(2, 1);
  subCell.value = `PERIODE: ${periodStart || '-'} s/d ${periodEnd || '-'}`;
  subCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF334155' } };
  subCell.alignment = { horizontal: 'left', vertical: 'middle' };
  ws.getRow(2).height = 20;

  // Two-row header (Row 4 = Day Number, Row 5 = Day Name, matching schedule template)
  const rDayNum = ws.getRow(4);
  const rDayName = ws.getRow(5);
  rDayNum.height = 20;
  rDayName.height = 20;

  ws.mergeCells(4, 1, 5, 1);
  ws.mergeCells(4, 2, 5, 2);
  const stafHdr = ws.getCell(4, 1);
  stafHdr.value = 'Staf';
  const divHdr = ws.getCell(4, 2);
  divHdr.value = 'Divisi';

  [stafHdr, divHdr].forEach((c) => {
    c.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.border = { top: { style: 'medium' }, left: { style: 'thin' }, bottom: { style: 'double' }, right: { style: 'thin' } };
  });

  ws.getColumn(1).width = 20;
  ws.getColumn(2).width = 18;

  dates.forEach((d, idx) => {
    const col = 3 + idx;
    const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
    const cNum = rDayNum.getCell(col);
    const cName = rDayName.getCell(col);
    cNum.value = parseInt(d.slice(8, 10), 10);
    cName.value = dayNames[dow];
    [cNum, cName].forEach((c) => {
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      c.alignment = { horizontal: 'center', vertical: 'middle' };
    });
    cNum.border = { top: { style: 'medium' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    cName.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'double' }, right: { style: 'thin' } };
    ws.getColumn(col).width = 16;
  });

  // Helper to classify cell color matching user's template
  const resolveCellStyle = (cell) => {
    if (!cell || cell.status === 'NONE') {
      return { text: '-', bg: 'FFFFFFFF', fg: 'FF94A3B8', bold: false };
    }
    if (cell.status === 'OFF') {
      return { text: 'Off', bg: 'FF90EE90', fg: 'FF064E3B', bold: true }; // Hijau
    }
    if (cell.status === 'ALPA') {
      return { text: `ALPA (${cell.label || ''})`, bg: 'FFFCA5A5', fg: 'FF7F1D1D', bold: true }; // Merah
    }
    if (cell.status === 'IZIN') {
      return { text: `Izin (${cell.label || ''})`, bg: 'FFBAE6FD', fg: 'FF0C4A6E', bold: true }; // Biru Pucat
    }
    if (cell.status === 'BACKUP_OFF') {
      return { text: 'Backup (Off)', bg: 'FFFDBA74', fg: 'FF7C2D12', bold: true }; // Oranye
    }
    if (cell.status === 'BEDA_SHIFT') {
      return { text: `Beda (${cell.actualStart || ''})`, bg: 'FFFDBA74', fg: 'FF7C2D12', bold: true };
    }

    const noteLower = String(cell.note || '').toLowerCase();
    const labelLower = String(cell.label || '').toLowerCase();
    const isSplitCell = Boolean(cell.isSplit || labelLower.startsWith('split'));
    if (isSplitCell) {
      const s1s = cell.splitSessions?.[0]?.start || '10:00';
      const s1e = cell.splitSessions?.[0]?.end || '15:00';
      const s2s = cell.splitSessions?.[1]?.start || '22:00';
      const s2e = cell.splitSessions?.[1]?.end || '03:00';
      const txt = labelLower.includes('(') ? cell.label : `SPLIT (${s1s}-${s1e} & ${s2s}-${s2e})`;
      return { text: txt, bg: 'FF99F6E4', fg: 'FF115E59', bold: true, borderColor: 'FF0F766E' };
    }
    const startH = cell.startTime ? parseInt(cell.startTime.slice(0, 2), 10) : NaN;
    const isMiddle = labelLower.includes('mid') || (!Number.isNaN(startH) && startH >= 12 && startH < 17);
    const isMorning = !isMiddle && (cell.startTime ? startH < 12 : labelLower.includes('1') || labelLower.includes('morning'));
    const floorPrefix = cell.floor ? `${cell.floor} ` : '';
    const baseText = `${floorPrefix}${isMiddle ? 'Middle' : isMorning ? 'Morning' : 'Night'}`;

    if (noteLower.includes('lt 1') || noteLower.includes('lantai 1') || noteLower.includes('runner')) {
      return { text: `${baseText} (Piket Lt1)`, bg: 'FFE8A2D6', fg: 'FF4A044E', bold: true }; // Pink/Ungu
    }
    if (noteLower.includes('lt 3') || noteLower.includes('lantai 3') || noteLower.includes('toilet') || noteLower.includes('bar') || cell.note) {
      return { text: `${baseText} (${cell.note})`, bg: 'FFFACC15', fg: 'FF422006', bold: true }; // Kuning Emas
    }
    if (isMiddle) {
      return { text: baseText, bg: 'FFE0E7FF', fg: 'FF1E3A8A', bold: true }; // Indigo Muda (Middle)
    }
    if (isMorning) {
      return { text: baseText, bg: 'FF87CEEB', fg: 'FF0F172A', bold: false }; // Biru Langit
    }
    return { text: baseText, bg: 'FFFCD5B4', fg: 'FF0F172A', bold: false }; // Peach / Salmon
  };

  let curRow = 6;
  rosterRows.forEach((r) => {
    const row = ws.getRow(curRow);
    let maxLines = 1;
    const cName = row.getCell(1);
    const cDiv = row.getCell(2);
    cName.value = r.name;
    cDiv.value = r.division;
    [cName, cDiv].forEach((c) => {
      c.font = { name: 'Calibri', size: 10, bold: c === cName, color: { argb: 'FF0F172A' } };
      c.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      c.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    });

    dates.forEach((d, idx) => {
      const cell = r.dailyMatrix?.[d];
      const st = resolveCellStyle(cell);
      const estLines = Math.ceil(String(st.text || '').length / 13);
      if (estLines > maxLines) maxLines = estLines;
      const xlCell = row.getCell(3 + idx);
      xlCell.value = st.text;
      xlCell.font = { name: 'Calibri', size: 9.5, bold: st.bold, color: { argb: st.fg } };
      xlCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.bg } };
      xlCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      xlCell.border = st.borderColor
        ? {
            top: { style: 'medium', color: { argb: st.borderColor } },
            left: { style: 'medium', color: { argb: st.borderColor } },
            bottom: { style: 'medium', color: { argb: st.borderColor } },
            right: { style: 'medium', color: { argb: st.borderColor } }
          }
        : { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    });
    row.height = Math.max(32, maxLines * 14 + 10);
    curRow++;
  });

  // Legend Box right below Matrix
  curRow += 1;
  const legends = [
    { label: 'Morning (Shift 1)', desc: '10:00 - 19:00', bg: 'FF87CEEB', fg: 'FF0F172A' },
    { label: 'Night (Shift 2 / 3)', desc: '18:30 - 03:30', bg: 'FFFCD5B4', fg: 'FF0F172A' },
    { label: 'SPLIT (CS 2x Masuk)', desc: 'Masuk 2 sesi dalam 1 hari (contoh 10:00-15:00 & 22:00-03:00)', bg: 'FF99F6E4', fg: 'FF115E59' },
    { label: 'Off', desc: 'Hari Libur Sesuai Roster', bg: 'FF90EE90', fg: 'FF064E3B' },
    { label: 'Piket Toilet Lt 1', desc: 'Catatan Piket Lantai 1 / Runner', bg: 'FFE8A2D6', fg: 'FF4A044E' },
    { label: 'Piket Toilet Lt 3 / Bar', desc: 'Catatan Piket Lantai 3 / Piket Bar JP', bg: 'FFFACC15', fg: 'FF422006' },
    { label: 'ALPA', desc: 'Terjadwal masuk, tidak absen & tanpa izin ACC', bg: 'FFFCA5A5', fg: 'FF7F1D1D' },
    { label: 'Backup / Beda Shift', desc: 'Masuk di hari Off atau berbeda jam shift', bg: 'FFFDBA74', fg: 'FF7C2D12' }
  ];

  legends.forEach((lg) => {
    const lr = ws.getRow(curRow);
    lr.height = 18;
    const lc1 = lr.getCell(1);
    const lc2 = lr.getCell(2);
    ws.mergeCells(curRow, 2, curRow, 4);
    lc1.value = lg.label;
    lc1.font = { name: 'Calibri', size: 10, bold: true, color: { argb: lg.fg } };
    lc1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: lg.bg } };
    lc1.alignment = { horizontal: 'center', vertical: 'middle' };
    lc1.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };

    lc2.value = lg.desc;
    lc2.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
    lc2.alignment = { horizontal: 'left', vertical: 'middle' };
    lc2.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    curRow++;
  });

  // Detailed List Per Staff (Expected vs Real) below Legend
  if (!includeExpectedReal) return;
  curRow += 2;
  ws.mergeCells(curRow, 1, curRow, 11);
  const detTitle = ws.getCell(curRow, 1);
  detTitle.value = `RINCIAN EXPECTED vs REAL PER NAMA STAFF (${venueTitle})`;
  detTitle.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF0F172A' } };
  ws.getRow(curRow).height = 22;
  curRow++;

  const detHeaders = ['No', 'Nama Staff', 'Divisi', 'Expected (Roster)', 'Real (Hadir)', 'Selisih', 'Unpaid (Izin/Sakit)', 'Alpa', 'Backup (OFF)', 'Beda Shift', 'Keterangan / Rincian Temuan'];
  const hdrRow = ws.getRow(curRow);
  hdrRow.height = 22;
  detHeaders.forEach((h, i) => {
    const c = hdrRow.getCell(1 + i);
    c.value = h;
    c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    c.alignment = { horizontal: i >= 3 && i <= 9 ? 'center' : 'left', vertical: 'middle' };
    c.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
  });
  curRow++;

  rosterRows.forEach((r, idx) => {
    const row = ws.getRow(curRow);
    row.height = 20;
    const findingsText = (r.findings || []).length === 0
      ? (r.expectedDays > 0 ? 'CLEAR (100% Sesuai Roster)' : 'Belum ada jadwal roster')
      : r.findings.map((f) => `${f.date.slice(5)}: ${f.type} (${f.rosterLabel} -> ${f.actualLabel})`).join(' | ');

    const unpaidGapRow = computeUnpaidLeaveGap({
      expectedDays: r.expectedDays,
      actualDays: r.realDays,
      leaveDays: r.leaveDays,
      alpaDays: r.alpaDays,
      backupDays: r.backupDays
    });
    const vals = [
      idx + 1,
      r.name,
      r.division,
      r.expectedDays,
      r.realDays,
      r.diffDays > 0 ? `+${r.diffDays}` : r.diffDays,
      unpaidGapRow.unpaidDays,
      r.alpaDays,
      r.backupDays,
      r.diffShiftDays,
      findingsText
    ];
    vals.forEach((v, i) => {
      const c = row.getCell(1 + i);
      c.value = v;
      c.font = {
        name: 'Calibri',
        size: 10,
        bold: i === 1 || (i === 7 && r.alpaDays > 0),
        color: { argb: i === 7 && r.alpaDays > 0 ? 'FFB91C1C' : 'FF0F172A' }
      };
      c.alignment = { horizontal: i === 0 || (i >= 3 && i <= 9) ? 'center' : 'left', vertical: 'middle' };
      c.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    });
    curRow++;
  });
}

/**
 * Main export function: Generates the Executive Month-to-Date Payroll & Attendance Report
 * - Sheet 1: Rekap Gaji JP Karaoke (All JP Staff grouped by Division, month-to-date)
 * - Sheet 2: Rekap Gaji LuckyCat (All LuckyCat Staff grouped by Division, month-to-date)
 * - Sheet 3: Rincian Log Keterlambatan (Detailed dates, times, minutes late, reason, manager review status)
 * - Sheet 4: Rincian Izin & Cuti (Detailed leave requests, category, dates, days, written reason, review status)
 * - Sheet 5: Rincian Shift Selesai (Completed shifts log month-to-date, strictly no in-progress)
 */
function buildManagerSalaryReviewSheet({
  workbook,
  staffList = [],
  shifts = [],
  leaveRequests = [],
  dayAdjustments = [],
  pointsList = [],
  overtimeLogs = [],
  flexibleStaffIds = [],
  payrollProfiles = null,
  payslips = [],
  rosterAudit = null,
  periodStart = '',
  periodEnd = '',
  payrollConfig = null
}) {
  if (!payrollProfiles || typeof payrollProfiles !== 'object') return;
  const ws = workbook.addWorksheet('Review Gaji & THP', {
    views: [{ state: 'frozen', ySplit: 4, xSplit: 3 }]
  });

  const periodLabel = periodStart && periodEnd ? `${periodStart} s/d ${periodEnd}` : 'Periode Berjalan';
  ws.mergeCells('A1:T1');
  const titleCell = ws.getCell('A1');
  titleCell.value = `REVIEW GAJI & TAKE HOME PAY (THP) — ${periodLabel}`;
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(1).height = 28;

  ws.mergeCells('A2:T2');
  const subCell = ws.getCell('A2');
  subCell.value = 'Rumus: Gaji Pokok + Tunjangan + Kehadiran (Full) + Uang Makan + Pot. Unpaid Leave (Pokok+Hadir; Non-Aktif ikut Tunj.) + Upah Lembur + Pot. Telat - Kasbon = THP | Poin & SC di luar THP';
  subCell.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FFCBD5E1' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(2).height = 18;

  ws.getRow(3).height = 8;

  const headers = [
    'No.',
    'ID Staff',
    'Nama Staff',
    'Outlet',
    'Divisi',
    'Expected (Roster)',
    'Hadir',
    'Unpaid Leave (Hari)',
    'Gaji Pokok',
    'Prorata Pokok',
    'Tunjangan',
    'Kehadiran (Full)',
    'Uang Makan',
    'Pot. Unpaid Leave',
    'Jam Lembur',
    'Upah Lembur',
    'Telat (Mnt)',
    'Pot. Telat',
    'Kasbon',
    'Take Home Pay (THP)'
  ];

  const headerRow = ws.getRow(4);
  headerRow.values = headers;
  headerRow.height = 30;
  headerRow.eachCell((cell, colNumber) => {
    cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colNumber === 20 ? 'FF1D4ED8' : 'FF1E3A8A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF94A3B8' } },
      bottom: { style: 'thin', color: { argb: 'FF94A3B8' } },
      left: { style: 'thin', color: { argb: 'FF94A3B8' } },
      right: { style: 'thin', color: { argb: 'FF94A3B8' } }
    };
  });

  const rosterByStaffKey = new Map();
  const auditRows = Array.isArray(rosterAudit?.staffSummary) ? rosterAudit.staffSummary : (Array.isArray(rosterAudit?.rows) ? rosterAudit.rows : []);
  for (const r of auditRows) {
    for (const k of [r?.staff_id, r?.staffId, r?.legacy_code, r?.id, r?.uuid, r?.staff_name, r?.name]) {
      if (k) rosterByStaffKey.set(String(k).trim().toLowerCase(), r);
    }
  }

  const slipByStaffKey = new Map();
  for (const ps of Array.isArray(payslips) ? payslips : []) {
    if (ps?.staffId) slipByStaffKey.set(String(ps.staffId).trim().toUpperCase(), ps);
    if (ps?.staffUuid) slipByStaffKey.set(String(ps.staffUuid).trim().toUpperCase(), ps);
  }

  const getProfile = (s) => {
    for (const k of [s?.legacy_code, s?.id, s?.uuid, s?.code]) {
      if (k && payrollProfiles[String(k)]) return payrollProfiles[String(k)];
    }
    return null;
  };

  const shiftStaffKeySet = new Set();
  for (const sh of Array.isArray(shifts) ? shifts : []) {
    const d = String(sh?.date || sh?.shift_date || sh?.checkin_time || sh?.check_in_time || '').slice(0, 10);
    if (!d || (periodStart && d < periodStart) || (periodEnd && d > periodEnd)) continue;
    for (const k of [sh?.staff_id, sh?.staff_uuid, sh?.staff_legacy_code]) {
      if (k) shiftStaffKeySet.add(String(k).trim().toUpperCase());
    }
  }

  const activeList = (staffList || []).filter((s) => {
    if (!s || String(s.division || '').toLowerCase().includes('view only')) return false;
    const isActive = s.is_active !== false && s.is_active !== 0;
    if (isActive) return true;
    return [s.legacy_code, s.id, s.uuid, s.code].filter(Boolean).some((k) => shiftStaffKeySet.has(String(k).trim().toUpperCase()));
  });
  activeList.sort((a, b) => {
    const aAct = a.is_active !== false && a.is_active !== 0 ? 0 : 1;
    const bAct = b.is_active !== false && b.is_active !== 0 ? 0 : 1;
    return (
      aAct - bAct ||
      resolveExportPayrollVenue(a).localeCompare(resolveExportPayrollVenue(b)) ||
      String(a.division || '').localeCompare(String(b.division || '')) ||
      String(a.name || '').localeCompare(String(b.name || ''))
    );
  });

  const rpFmt = '#,##0;(#,##0);"-"';
  let totals = {
    base: 0, prorata: 0, unpaidDed: 0, allowance: 0, attendBase: 0, meal: 0, otHrs: 0, otPay: 0, lateMin: 0, lateDed: 0, kasbon: 0, thp: 0
  };

  activeList.forEach((s, idx) => {
    const isInactive = s.is_active === false || s.is_active === 0;
    const prof = getProfile(s) || {};
    const slip = slipByStaffKey.get(String(s.legacy_code || '').toUpperCase()) || slipByStaffKey.get(String(s.id || '').toUpperCase()) || null;
    const metrics = aggregatePeriodPayrollMetrics({
      staff: s,
      shifts,
      leaveRequests,
      points: pointsList,
      overtimeLogs,
      dayAdjustments,
      flexibleStaffIds,
      startDate: periodStart,
      endDate: periodEnd
    });

    const rosterRow =
      rosterByStaffKey.get(String(s.legacy_code || '').trim().toLowerCase()) ||
      rosterByStaffKey.get(String(s.id || '').trim().toLowerCase()) ||
      rosterByStaffKey.get(String(s.name || '').trim().toLowerCase()) ||
      null;
    const pCfg = normalizePayrollConfig(payrollConfig, String(periodStart || '').slice(0, 7));
    const periodSpanDays = (periodStart && periodEnd)
      ? Math.max(1, Math.round((Date.parse(`${periodEnd}T00:00:00Z`) - Date.parse(`${periodStart}T00:00:00Z`)) / 86400000) + 1)
      : 30;
    const expectedDays = resolveEffectiveExpectedDays({
      rosterExpectedDays: rosterRow?.expectedDays ?? rosterRow?.expected_days ?? null,
      rosterEntryCount: rosterRow?.rosterEntryCount ?? null,
      periodDaysCount: periodSpanDays,
      defaultDays: pCfg.divisorDays
    });
    const gap = computeUnpaidLeaveGap({
      expectedDays,
      actualDays: metrics.effectiveWorkDays,
      leaveDays: metrics.unpaidLeaveDays,
      alpaDays: rosterRow?.alpaDays ?? 0,
      backupDays: rosterRow?.backupDays ?? 0
    });

    const kasbonVal = Math.max(0, Math.round(Number(slip?.breakdown?.kasbon || 0)));
    const b = computePayslipBreakdown({
      baseSalary: prof.baseSalary || 0,
      allowance: prof.allowance || 0,
      attendanceAllowance: prof.attendanceAllowance || 0,
      mealAllowance: prof.mealAllowance || 0,
      serviceCharge: 0,
      workDays: metrics.paidWorkDays ?? metrics.effectiveWorkDays,
      attendedDays: metrics.effectiveWorkDays,
      paidLeaveDays: metrics.paidLeaveDays || 0,
      approvedUnpaidLeaveDays: metrics.approvedUnpaidLeaveDays || 0,
      overtimeMinutes: metrics.overtimeMinutes || 0,
      totalPoints: metrics.accumulatedPoints,
      totalLateMinutes: metrics.accumulatedLateMinutes,
      kasbon: kasbonVal,
      payrollConfig: pCfg,
      prorateAllowance: isInactive
    });

    const unpaidDed = b.unpaidLeaveDeduction;
    const allowanceFull = b.allowanceBase ?? b.allowance;

    totals.base += b.baseSalary;
    totals.prorata += b.grossByWorkDays;
    totals.unpaidDed += unpaidDed;
    totals.allowance += allowanceFull;
    totals.attendBase += b.attendanceAllowanceBase;
    totals.meal += b.mealAllowance;
    totals.otHrs += b.overtimeHours;
    totals.otPay += b.overtimePay;
    totals.lateMin += b.totalLateMinutes;
    totals.lateDed += b.lateDeduction;
    totals.kasbon += b.kasbon;
    totals.thp += b.thp;

    const displayName = isInactive ? `${s.name || '-'} (Non-Aktif)` : (s.name || '-');
    const row = ws.addRow([
      idx + 1,
      s.legacy_code || s.id || '-',
      displayName,
      resolveExportPayrollVenue(s),
      s.division || s.role || '-',
      gap.hasRoster ? gap.expectedDays : '-',
      metrics.effectiveWorkDays,
      gap.unpaidDays,
      b.baseSalary,
      b.grossByWorkDays,
      allowanceFull,
      b.attendanceAllowanceBase,
      b.mealAllowance,
      unpaidDed,
      b.overtimeHours,
      b.overtimePay,
      b.totalLateMinutes,
      b.lateDeduction,
      b.kasbon > 0 ? -b.kasbon : 0,
      b.thp
    ]);
    row.height = 20;
    const isAlt = idx % 2 === 1;
    row.eachCell((cell, colNumber) => {
      cell.font = { name: 'Calibri', size: 9.5, bold: colNumber === 3 || colNumber === 20, italic: isInactive && colNumber === 3 };
      if (isInactive) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF9C3' } };
      } else if (isAlt) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
      if (colNumber === 20) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: isInactive ? 'FFFDE68A' : 'FFDBEAFE' } };
      }
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
      };
      if ([1, 6, 7, 8, 15, 17].includes(colNumber)) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if ([9, 10, 11, 12, 13, 14, 16, 18, 19, 20].includes(colNumber)) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = rpFmt;
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }
    });
  });

  const inactiveCount = activeList.filter((s) => s.is_active === false || s.is_active === 0).length;
  const totalLabel = inactiveCount > 0
    ? `TOTAL (${activeList.length - inactiveCount} Aktif + ${inactiveCount} Non-Aktif)`
    : `TOTAL (${activeList.length} Staf Aktif)`;
  const totalRow = ws.addRow([
    '',
    '',
    totalLabel,
    '',
    '',
    '',
    '',
    '',
    totals.base,
    totals.prorata,
    totals.allowance,
    totals.attendBase,
    totals.meal,
    totals.unpaidDed,
    Number((totals.otHrs || 0).toFixed(2)),
    totals.otPay || 0,
    totals.lateMin,
    totals.lateDed,
    totals.kasbon > 0 ? -totals.kasbon : 0,
    totals.thp
  ]);
  totalRow.height = 24;
  totalRow.eachCell((cell, colNumber) => {
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colNumber === 20 ? 'FFBFDBFE' : 'FFE2E8F0' } };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF0F172A' } },
      bottom: { style: 'double', color: { argb: 'FF0F172A' } },
      left: { style: 'thin', color: { argb: 'FF94A3B8' } },
      right: { style: 'thin', color: { argb: 'FF94A3B8' } }
    };
    if ([9, 10, 11, 12, 13, 14, 16, 18, 19, 20].includes(colNumber)) {
      cell.alignment = { vertical: 'middle', horizontal: 'right' };
      cell.numFmt = rpFmt;
    } else if ([15, 17].includes(colNumber)) {
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    } else {
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
    }
  });

  const widths = [5, 16, 26, 14, 17, 12, 9, 12, 14, 15, 13, 15, 13, 16, 11, 13, 10, 13, 13, 18];
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
}

function buildSeparatePointsSheet({ workbook, staffList = [], pointsList = [], periodStart = '', periodEnd = '' }) {
  const ws = workbook.addWorksheet('Rekap Poin', {
    views: [{ state: 'frozen', ySplit: 4 }]
  });
  const periodLabel = periodStart && periodEnd ? `${periodStart} s/d ${periodEnd}` : 'Periode Berjalan';
  ws.mergeCells('A1:H1');
  const t = ws.getCell('A1');
  t.value = `REKAP POIN STAF (TERPISAH DARI THP / GAJI) — ${periodLabel}`;
  t.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  t.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(1).height = 26;

  ws.mergeCells('A2:H2');
  const s = ws.getCell('A2');
  s.value = 'Catatan: Poin tidak memotong/menambah Gaji Pokok maupun THP. Disajikan terpisah untuk evaluasi performa & reward/sanksi.';
  s.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FFCBD5E1' } };
  s.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  s.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(2).height = 18;
  ws.getRow(3).height = 8;

  const hr = ws.getRow(4);
  hr.values = ['No.', 'Tanggal', 'ID Staff', 'Nama Staff', 'Outlet', 'Divisi', 'Poin (+/-)', 'Alasan / Keterangan'];
  hr.height = 24;
  hr.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  const rows = [];
  for (const st of staffList) {
    if (!st || String(st.division || '').toLowerCase().includes('view only')) continue;
    const isInactive = st.is_active === false || st.is_active === 0;
    const m = aggregatePeriodPayrollMetrics({
      staff: st,
      shifts: [],
      leaveRequests: [],
      points: pointsList,
      dayAdjustments: [],
      startDate: periodStart,
      endDate: periodEnd
    });
    for (const it of m.pointItems || []) {
      rows.push({
        date: it.date,
        id: st.legacy_code || st.id || '-',
        name: isInactive ? `${st.name || '-'} (Non-Aktif)` : (st.name || '-'),
        venue: resolveExportPayrollVenue(st),
        division: st.division || st.role || '-',
        points: it.points,
        reason: it.reason || '-'
      });
    }
  }
  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.name).localeCompare(String(b.name)));

  let totalPts = 0;
  rows.forEach((r, idx) => {
    totalPts += Number(r.points || 0);
    const row = ws.addRow([idx + 1, r.date, r.id, r.name, r.venue, r.division, r.points, r.reason]);
    row.height = 19;
    row.eachCell((cell, colNumber) => {
      cell.font = { name: 'Calibri', size: 9.5, color: colNumber === 7 && r.points < 0 ? { argb: 'FFB91C1C' } : { argb: 'FF0F172A' }, bold: colNumber === 7 };
      cell.alignment = { vertical: 'middle', horizontal: [1, 2, 7].includes(colNumber) ? 'center' : 'left' };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
      };
    });
  });

  const tot = ws.addRow(['', '', '', `TOTAL (${rows.length} Entri Poin)`, '', '', totalPts, '']);
  tot.height = 22;
  tot.eachCell((cell, colNumber) => {
    cell.font = { name: 'Calibri', size: 10, bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    cell.alignment = { vertical: 'middle', horizontal: colNumber === 7 ? 'center' : 'left' };
  });

  [5, 13, 16, 20, 14, 17, 12, 48].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
}

export async function exportMonthlyPayrollReport({
  shifts = [],
  allStaff = [],
  leaveRequests = [],
  dayAdjustments = [],
  overtimeLogs = [],
  staffPointTotals = [],
  schedules = [],
  periodStart = '',
  periodEnd = '',
  exportTimestamp = '',
  rosterAudit = null,
  biodataMap = {},
  exportConfig = null,
  payrollProfiles = null,
  payslips = [],
  pointsList = [],
  payrollConfig = null,
  flexibleStaffIds = []
}) {
  const cfg = !exportConfig || exportConfig.include_all
    ? {
        include_all: true,
        sheet_jp_karaoke: true,
        sheet_luckycat: true,
        sheet_roster_jp: true,
        sheet_roster_lc: true,
        sheet_biodata: true,
        include_deductions: true,
        include_points: true,
        include_overtime: true,
        include_leave: true,
        include_sc_eligibility: true,
        include_roster_expected_real: true,
        include_bio_ktp: true,
        include_bio_contact: true,
        include_bio_bank: true
      }
    : exportConfig;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Staff Portal by RyanGerrit';
  workbook.lastModifiedBy = 'Payroll & Operational Manager Audit';
  workbook.created = new Date();
  workbook.modified = new Date();

  let logoId = null;
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    try {
      const logoRes = await fetch('/staff-portal-logo.png');
      if (logoRes.ok) {
        const buf = await logoRes.arrayBuffer();
        logoId = workbook.addImage({ buffer: buf, extension: 'png' });
      }
    } catch {}
  }

  // Filter completed shifts strictly & exclude test accounts
  const completedShifts = (shifts || []).filter(
    (s) =>
      !isExcludedTestAccount(s) &&
      (s.status === 'COMPLETED' || (s.checkout_time && s.status !== 'IN_PROGRESS' && s.status !== 'ON_DUTY')) &&
      s.checkin_time
  );

  const visibleStaff = (allStaff || []).filter((s) => !isExcludedTestAccount(s));

  const shiftStaffKeySet = new Set();
  for (const sh of completedShifts) {
    for (const k of [sh?.staff_id, sh?.staff_uuid, sh?.staff_legacy_code]) {
      if (k) shiftStaffKeySet.add(String(k).trim().toUpperCase());
    }
  }
  const payrollVisibleStaff = visibleStaff.filter((s) => {
    const isActive = s.is_active !== false && s.is_active !== 0;
    if (isActive) return true;
    return [s.legacy_code, s.id, s.uuid, s.code]
      .filter(Boolean)
      .some((k) => shiftStaffKeySet.has(String(k).trim().toUpperCase()));
  });

  const jpStaff = payrollVisibleStaff.filter((s) => resolveExportPayrollVenue(s) === 'JP Karaoke');
  const lcStaff = payrollVisibleStaff.filter((s) => resolveExportPayrollVenue(s) !== 'JP Karaoke');

  // Sort staff within division
  const divisionOrderJP = ['Server', 'Cashier', 'Cleaning Service', 'Storage Staff', 'Management'];
  const divisionOrderLC = ['Bar', 'Server', 'Cashier', 'Bar, Cashier, and Server', 'Kitchen', 'Cleaning Service', 'Management'];

  const sortStaffByDivision = (staffList, orderList) => {
    return [...staffList].sort((a, b) => {
      const idxA = orderList.findIndex((d) => (a.division || '').toLowerCase().includes(d.toLowerCase()));
      const idxB = orderList.findIndex((d) => (b.division || '').toLowerCase().includes(d.toLowerCase()));
      const sortA = idxA === -1 ? 99 : idxA;
      const sortB = idxB === -1 ? 99 : idxB;
      if (sortA !== sortB) return sortA - sortB;
      return (a.name || '').localeCompare(b.name || '');
    });
  };

  const sortedJpStaff = sortStaffByDivision(jpStaff, divisionOrderJP);
  const sortedLcStaff = sortStaffByDivision(lcStaff, divisionOrderLC);

  // Sheet 1: Rekap Gaji JP Karaoke
  if (cfg.sheet_jp_karaoke !== false) {
    buildVenuePayrollSheet({
      workbook,
      sheetName: cfg.include_deductions !== false ? 'Rekap Gaji JP Karaoke' : 'Rekap Performa JP Karaoke',
      venueTitle: 'JP KARAOKE',
      theme: {
        primaryArgb: 'FF0F172A', // Slate 900
        secondaryArgb: 'FF1E293B', // Slate 800
        headerArgb: 'FF1E3A8A', // Deep Blue
        divisionBannerArgb: 'FF2563EB' // Royal Blue
      },
      staffList: sortedJpStaff,
      shifts: completedShifts,
      leaveRequests,
      dayAdjustments,
      overtimeLogs,
      staffPointTotals,
      schedules,
      periodStart,
      periodEnd,
      exportTimestamp,
      rosterAudit,
      biodataMap,
      exportConfig: cfg,
      payrollConfig,
      flexibleStaffIds
    });
  }

  // Sheet 2: Rekap Gaji LuckyCat
  if (cfg.sheet_luckycat !== false) {
    buildVenuePayrollSheet({
      workbook,
      sheetName: cfg.include_deductions !== false ? 'Rekap Gaji LuckyCat' : 'Rekap Performa LuckyCat',
      venueTitle: 'LUCKYCAT',
      theme: {
        primaryArgb: 'FF78350F', // Warm Amber 900
        secondaryArgb: 'FF451A03', // Dark Amber 950
        headerArgb: 'FFB45309', // Amber 700
        divisionBannerArgb: 'FF1E293B' // Slate 800
      },
      staffList: sortedLcStaff,
      shifts: completedShifts,
      leaveRequests,
      dayAdjustments,
      overtimeLogs,
      staffPointTotals,
      schedules,
      periodStart,
      periodEnd,
      exportTimestamp,
      rosterAudit,
      biodataMap,
      exportConfig: cfg,
      payrollConfig,
      flexibleStaffIds
    });
  }

  // Sheet 3 & 4: Visual Color-Coded Roster Matrix + Expected vs Real Detail List
  if (logoId !== null && logoId !== undefined) {
    try {
      workbook.worksheets.forEach((ws) => {
        ws.addImage(logoId, { tl: { col: 11, row: 0 }, ext: { width: 52, height: 52 } });
      });
    } catch {}
  }
  if (rosterAudit && Array.isArray(rosterAudit.rows) && Array.isArray(rosterAudit.dates) && rosterAudit.dates.length > 0) {
    const visibleRosterRows = rosterAudit.rows.filter((r) => !isExcludedTestAccount(r));
    const jpRosterRows = sortStaffByDivision(
      visibleRosterRows.filter((r) => resolveExportPayrollVenue(r) === 'JP Karaoke'),
      divisionOrderJP
    );
    const lcRosterRows = sortStaffByDivision(
      visibleRosterRows.filter((r) => resolveExportPayrollVenue(r) !== 'JP Karaoke'),
      divisionOrderLC
    );

    if (cfg.sheet_roster_jp !== false && jpRosterRows.length > 0) {
      buildVisualRosterSheet({
        workbook,
        sheetName: 'Roster Matrix JP Karaoke',
        venueTitle: 'JP KARAOKE',
        rosterRows: jpRosterRows,
        dates: rosterAudit.dates,
        periodStart,
        periodEnd,
        logoId,
        includeExpectedReal: cfg.include_roster_expected_real !== false
      });
    }

    if (cfg.sheet_roster_lc !== false && lcRosterRows.length > 0) {
      buildVisualRosterSheet({
        workbook,
        sheetName: 'Roster Matrix LuckyCat',
        venueTitle: 'LUCKYCAT',
        rosterRows: lcRosterRows,
        dates: rosterAudit.dates,
        periodStart,
        periodEnd,
        logoId,
        includeExpectedReal: cfg.include_roster_expected_real !== false
      });
    }
  }

  // Sheet 7: Data Detail Karyawan (Biodata, Status Aktif/Non-Aktif, & Berhak SC)
  if (cfg.sheet_biodata !== false) {
    addBiodataSheetToWorkbook(workbook, {
      staffList: visibleStaff,
      biodataMap: biodataMap || {},
      venueFilter: 'ALL',
      refDateYmd: periodEnd,
      exportConfig: cfg
    });
  }

  // Sheet 8 (Full Manager / Owner Only): Review Gaji & Take Home Pay (THP)
  if (payrollProfiles && typeof payrollProfiles === 'object') {
    buildManagerSalaryReviewSheet({
      workbook,
      staffList: visibleStaff,
      shifts: completedShifts,
      leaveRequests,
      dayAdjustments,
      pointsList: Array.isArray(pointsList) ? pointsList : [],
      overtimeLogs: Array.isArray(overtimeLogs) ? overtimeLogs : [],
      flexibleStaffIds: Array.isArray(flexibleStaffIds) ? flexibleStaffIds : [],
      payrollProfiles,
      payslips: Array.isArray(payslips) ? payslips : [],
      rosterAudit,
      periodStart,
      periodEnd,
      payrollConfig
    });
    buildSeparatePointsSheet({
      workbook,
      staffList: visibleStaff,
      pointsList: Array.isArray(pointsList) ? pointsList : [],
      periodStart,
      periodEnd
    });
  }

  if (workbook.worksheets.length === 0) {
    buildVenuePayrollSheet({
      workbook,
      sheetName: 'Rekap Performa Staf',
      venueTitle: 'JP KARAOKE & LUCKYCAT',
      theme: {
        primaryArgb: 'FF0F172A',
        secondaryArgb: 'FF1E293B',
        headerArgb: 'FF1E3A8A',
        divisionBannerArgb: 'FF2563EB'
      },
      staffList: [...sortedJpStaff, ...sortedLcStaff],
      shifts: completedShifts,
      leaveRequests,
      dayAdjustments,
      overtimeLogs,
      staffPointTotals,
      schedules,
      periodStart,
      periodEnd,
      exportTimestamp,
      biodataMap,
      exportConfig: cfg,
      payrollConfig,
      flexibleStaffIds
    });
  }

  await protectWorkbookForReadOnly(workbook);

  // Generate buffer and trigger browser download
  const buffer = await workbook.xlsx.writeBuffer();
  if (typeof window !== 'undefined' && window.URL && window.document) {
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });

    const periodLabel = periodStart && periodEnd ? `${periodStart}_sd_${periodEnd}` : 'Bulan_Berjalan';
    const filename = `Rekap_Gaji_Absensi_JPLC_${periodLabel}.xlsx`;

    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    window.URL.revokeObjectURL(url);
  }

  return buffer;
}

/**
 * Backward compatibility alias for single-view timesheet export
 */
export async function exportTimesheetToExcel({ shifts = [], venueName = 'JP Karaoke & Lucky Cat Outlets' }) {
  // If shifts were passed, we delegate to exportMonthlyPayrollReport or default export
  const opToday = getOperationalDateYMD();
  return exportMonthlyPayrollReport({
    shifts,
    allStaff: [],
    leaveRequests: [],
    periodStart: opToday,
    periodEnd: opToday,
    exportTimestamp: formatWitaDateTime(new Date().toISOString())
  });
}

function addBiodataSheetToWorkbook(workbook, { staffList = [], biodataMap = {}, venueFilter = 'ALL', refDateYmd = '', exportConfig = null }) {
  const bioCfg = !exportConfig || exportConfig.include_all
    ? { include_sc_eligibility: true, include_bio_ktp: true, include_bio_contact: true, include_bio_bank: true }
    : {
        include_sc_eligibility: exportConfig.include_sc_eligibility !== false,
        include_bio_ktp: exportConfig.include_bio_ktp !== false,
        include_bio_contact: exportConfig.include_bio_contact !== false,
        include_bio_bank: exportConfig.include_bio_bank !== false
      };

  const sheet = workbook.addWorksheet('Data Detail Karyawan', {
    views: [{ state: 'frozen', xSplit: 3, ySplit: 4, showGridLines: true }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }
  });

  const isStaffInactive = (s) =>
    s?.is_active === 0 || s?.is_active === false || String(s?.status || '').toUpperCase() === 'INACTIVE';

  const filtered = (staffList || [])
    .filter((s) => !isExcludedTestAccount(s))
    .filter((s) => venueFilter === 'ALL' || resolveExportPayrollVenue(s) === venueFilter)
    .sort((a, b) => {
      const ia = isStaffInactive(a) ? 1 : 0;
      const ib = isStaffInactive(b) ? 1 : 0;
      if (ia !== ib) return ia - ib;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });

  const dateTag =
    refDateYmd && /^\d{4}-\d{2}-\d{2}$/.test(String(refDateYmd).slice(0, 10))
      ? String(refDateYmd).slice(0, 10)
      : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date());

  const allCols = [
    { key: 'no', header: 'No.', width: 6 },
    { key: 'staffId', header: 'ID Karyawan', width: 18 },
    { key: 'staffName', header: 'Nama Panggilan', width: 22 },
    { key: 'empStatus', header: 'Status Aktif', width: 15 },
    { key: 'outlet', header: 'Outlet', width: 16 },
    { key: 'division', header: 'Divisi / Jabatan', width: 24 },
    { key: 'joinDate', header: 'Tgl Bergabung', width: 17 },
    { key: 'scEligible', header: 'Kelayakan SC', width: 16, show: bioCfg.include_sc_eligibility },
    { key: 'noKtp', header: 'NIK (No. KTP)', width: 22, show: bioCfg.include_bio_ktp },
    { key: 'fullName', header: 'Nama Sesuai KTP', width: 28, show: bioCfg.include_bio_ktp },
    { key: 'alamat', header: 'Alamat Domisili', width: 44, show: bioCfg.include_bio_contact },
    { key: 'noWhatsapp', header: 'No. WhatsApp Pribadi', width: 20, show: bioCfg.include_bio_contact },
    { key: 'telpDarurat', header: 'No Wa Darurat', width: 22, show: bioCfg.include_bio_contact },
    { key: 'hubunganDarurat', header: 'Hubungan dengan Kontak Darurat', width: 28, show: bioCfg.include_bio_contact },
    { key: 'namaBank', header: 'Nama Bank', width: 18, show: bioCfg.include_bio_bank },
    { key: 'namaRek', header: 'Pemilik Rekening', width: 26, show: bioCfg.include_bio_bank },
    { key: 'noRek', header: 'Nomor Rekening', width: 24, show: bioCfg.include_bio_bank },
    { key: 'fotoKtp', header: 'Foto KTP', width: 18, show: bioCfg.include_bio_ktp },
    { key: 'status', header: 'Kelengkapan Data', width: 18 }
  ];
  const cols = allCols.filter((c) => c.show !== false);
  const lastBioCol = String.fromCharCode(64 + cols.length);

  // Banner Row 1
  sheet.mergeCells(`A1:${lastBioCol}1`);
  const titleCell = sheet.getCell('A1');
  titleCell.value = 'DATA DETAIL KARYAWAN & REKENING PAYROLL (JP KARAOKE & LUCKYCAT)';
  titleCell.font = { name: 'Segoe UI', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 32;

  // Subtitle Row 2
  sheet.mergeCells(`A2:${lastBioCol}2`);
  const subCell = sheet.getCell('A2');
  subCell.value = `Referensi Tanggal: ${dateTag}  |  Total Karyawan: ${filtered.length} Orang`;
  subCell.font = { name: 'Segoe UI', size: 9.5, italic: true, color: { argb: 'FFCBD5E1' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  subCell.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(2).height = 20;

  sheet.getRow(3).height = 8;

  // Header Row 4
  const headerRow = sheet.getRow(4);
  headerRow.height = 28;
  cols.forEach((col, i) => {
    sheet.getColumn(i + 1).width = col.width;
    const cell = headerRow.getCell(i + 1);
    cell.value = col.header;
    cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'medium', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
    };
  });
  sheet.autoFilter = `A4:${lastBioCol}4`;

  filtered.forEach((st, idx) => {
    const bio = biodataMap[String(st.id)] || (st.uuid ? biodataMap[String(st.uuid)] : null) || {};
    const isComplete = Boolean(bio.no_ktp && bio.nama_lengkap && bio.nomor_rekening && bio.foto_ktp_url);
    const inactive = isStaffInactive(st);
    const scEligible = isEligibleForServiceCharge(bio.tanggal_bergabung, dateTag);
    const rowIdx = 5 + idx;
    const row = sheet.getRow(rowIdx);
    const alamatText = bio.alamat_sekarang || '-';

    const valByKey = {
      no: idx + 1,
      staffId: String(st.legacy_code || st.id || ''),
      staffName: st.name || '-',
      empStatus: inactive ? 'NON-AKTIF' : 'Aktif',
      outlet: bio.outlet || st.venue || '-',
      division: `${st.division || '-'}${st.role && st.role !== st.division ? ` (${st.role})` : ''}`,
      joinDate: bio.tanggal_bergabung || '-',
      scEligible: scEligible ? 'Berhak SC' : 'Belum Berhak',
      noKtp: bio.no_ktp ? String(bio.no_ktp) : '-',
      fullName: bio.nama_lengkap || '-',
      alamat: alamatText,
      noWhatsapp: bio.no_whatsapp ? String(bio.no_whatsapp) : '-',
      telpDarurat: bio.telp_darurat ? String(bio.telp_darurat) : '-',
      hubunganDarurat: bio.hubungan_darurat ? String(bio.hubungan_darurat) : '-',
      namaBank: bio.nama_bank || '-',
      namaRek: bio.nama_rekening || '-',
      noRek: bio.nomor_rekening ? String(bio.nomor_rekening) : '-',
      fotoKtp: bio.foto_ktp_url || '-',
      status: isComplete ? 'Lengkap' : 'Belum Lengkap'
    };
    row.values = cols.map((col) => valByKey[col.key]);

    const baseBg = inactive ? 'FFFFF1F2' : (idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC');
    cols.forEach((col, i) => {
      const cell = row.getCell(i + 1);
      cell.font = { name: 'Segoe UI', size: 9.5, color: { argb: 'FF1E293B' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: baseBg } };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
      };
      const leftCols = ['staffName', 'division', 'fullName', 'alamat', 'namaRek'];
      cell.alignment = {
        vertical: 'middle',
        horizontal: leftCols.includes(col.key) ? 'left' : 'center',
        wrapText: true,
        indent: leftCols.includes(col.key) ? 1 : 0
      };

      if (col.key === 'staffId') cell.font = { name: 'Consolas', size: 9, color: { argb: 'FF475569' } };
      if (col.key === 'staffName') cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
      if (['noKtp', 'telpDarurat', 'noRek'].includes(col.key)) {
        cell.numFmt = '@';
        cell.font = { name: 'Consolas', size: 9.5, color: { argb: 'FF0F172A' } };
      }
      if (col.key === 'empStatus') {
        cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: inactive ? 'FFBE123C' : 'FF047857' } };
      }
      if (col.key === 'scEligible') {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: scEligible && !inactive ? 'FFDCFCE7' : 'FFF1F5F9' } };
        cell.font = { name: 'Segoe UI', size: 9, bold: scEligible && !inactive, color: { argb: scEligible && !inactive ? 'FF166534' : 'FF64748B' } };
      }
      if (col.key === 'fotoKtp' && bio.foto_ktp_url && String(bio.foto_ktp_url).startsWith('http')) {
        cell.value = { text: 'Lihat Foto KTP', hyperlink: bio.foto_ktp_url };
        cell.font = { name: 'Segoe UI', size: 9.5, color: { argb: 'FF2563EB' }, underline: true };
      }
      if (col.key === 'status') {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: isComplete ? 'FFDCFCE7' : 'FFFEF3C7' } };
        cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: isComplete ? 'FF166534' : 'FF92400E' } };
      }
    });

    const estAlamatLines = bioCfg.include_bio_contact ? Math.ceil(String(alamatText).length / 36) : 1;
    row.height = Math.max(26, estAlamatLines * 14 + 10);
  });
}

export async function exportStaffBiodataExcel({ staffList = [], biodataMap = {}, venueFilter = 'ALL' }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Staff Portal - HR Management';
  const dateTag = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date());
  addBiodataSheetToWorkbook(workbook, { staffList, biodataMap, venueFilter, refDateYmd: dateTag });

  await protectWorkbookForReadOnly(workbook);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `Data_Detail_Karyawan_${venueFilter === 'ALL' ? 'Semua_Outlet' : venueFilter.replace(/\s+/g, '_')}_${dateTag}.xlsx`;
  anchor.click();
  window.URL.revokeObjectURL(url);
  return buffer;
}
