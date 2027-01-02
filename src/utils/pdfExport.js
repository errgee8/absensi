import { resolveShift, computeShiftLateMinutes } from './shiftResolver';
import { formatWitaTimeOnly, formatDuration } from './time';
import {
  isUnpaidLeaveRequest,
  computeEffectiveWorkDays,
  computeUnpaidLeaveGap,
  computeLateDeduction,
  getShiftEffectiveLateMinutes,
  normalizePayrollConfig,
  resolveEffectiveExpectedDays,
  isExcludedTestAccount,
  resolveExportPayrollVenue
} from './payrollRules';

function pdfEscape(str) {
  return String(str ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function truncateText(str, maxChars) {
  const s = String(str ?? '-').replace(/[\r\n]+/g, ' ').trim() || '-';
  if (s.length <= maxChars) return s;
  return s.slice(0, Math.max(1, maxChars - 2)) + '..';
}

function getEffectiveShiftLate(shift, schedules) {
  const info = resolveShift(shift, schedules);
  const rawLate = computeShiftLateMinutes(shift, schedules, info);
  const beyondGrace = rawLate > 10 ? rawLate - 10 : 0;
  return getShiftEffectiveLateMinutes({
    ...shift,
    late_minutes: beyondGrace > 0 ? beyondGrace : (shift.late_minutes ?? shift.late_original_minutes ?? 0)
  });
}

function buildPdfDocument(pageStreams) {
  const pageCount = pageStreams.length;
  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObj(''); // 1
  const pagesId = addObj('');   // 2
  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'); // 3
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'); // 4

  const pageIds = [];
  for (let i = 0; i < pageCount; i++) {
    const stream = pageStreams[i];
    const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Count ${pageCount} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`;

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) {
    bytes[i] = pdf.charCodeAt(i) & 0xff;
  }
  return bytes;
}

export async function exportAttendancePdfReport({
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
  venueFilter = 'ALL',
  exportConfig = {},
  rosterAudit = null,
  payrollConfig = null,
  flexibleStaffIds = []
}) {
  const pCfg = normalizePayrollConfig(payrollConfig, String(periodStart || '').slice(0, 7));
  const flexIdSet = new Set((Array.isArray(flexibleStaffIds) ? flexibleStaffIds : []).map((id) => String(id).trim().toUpperCase()));
  const periodSpanDays = (periodStart && periodEnd)
    ? Math.max(1, Math.round((Date.parse(`${periodEnd}T00:00:00Z`) - Date.parse(`${periodStart}T00:00:00Z`)) / 86400000) + 1)
    : 30;
  const cfg = exportConfig?.include_all
    ? {
        include_deductions: true,
        include_points: true,
        include_overtime: true,
        include_leave: true
      }
    : {
        include_deductions: exportConfig?.include_deductions !== false,
        include_points: exportConfig?.include_points !== false,
        include_overtime: exportConfig?.include_overtime !== false,
        include_leave: exportConfig?.include_leave !== false
      };

  const activeStaff = (allStaff || []).filter((s) => s.is_active !== 0 && !isExcludedTestAccount(s));
  const filteredStaff = activeStaff.filter((s) => {
    if (!venueFilter || venueFilter === 'ALL') return true;
    const v = resolveExportPayrollVenue(s);
    if (venueFilter === 'JP Karaoke') return v === 'JP Karaoke';
    if (venueFilter === 'LuckyCat') return v !== 'JP Karaoke';
    return true;
  });

  const adjMap = new Map();
  (dayAdjustments || []).forEach((a) => {
    if (a?.staff_id) adjMap.set(String(a.staff_id).toUpperCase(), Number(a.adjustment_days || 0));
  });

  const ptMap = new Map();
  (staffPointTotals || []).forEach((p) => {
    if (p?.staffId) ptMap.set(String(p.staffId).toUpperCase(), Number(p.totalPoints || 0));
    if (p?.staffName) ptMap.set(String(p.staffName).trim().toLowerCase(), Number(p.totalPoints || 0));
  });

  const summaryRows = filteredStaff
    .map((st) => {
      const sid = String(st.id || '').toUpperCase();
      const suuid = String(st.uuid || '').toUpperCase();
      const sleg = String(st.legacy_code || '').toUpperCase();
      const sname = String(st.name || '').trim().toLowerCase();
      const matchRec = (r) => {
        const rid = String(r.staff_id || '').toUpperCase();
        const ruuid = String(r.staff_uuid || '').toUpperCase();
        const rname = String(r.staff_name || '').trim().toLowerCase();
        return (sid && (rid === sid || ruuid === sid)) || (suuid && (rid === suuid || ruuid === suuid)) || (sleg && rid === sleg) || (sname && rname === sname);
      };

      const stShifts = (shifts || []).filter(matchRec);
      const uniqueDates = new Set(stShifts.map((s) => s.shift_date || s.date).filter(Boolean));
      const adj = adjMap.get(sid) || adjMap.get(sleg) || 0;
      const workDays = computeEffectiveWorkDays(uniqueDates.size, adj);
      const isFlexStaff =
        String(st.division || '').toLowerCase().includes('management') ||
        [sid, suuid, sleg].filter(Boolean).some((id) => flexIdSet.has(id));
      const lateMins = isFlexStaff ? 0 : stShifts.reduce((acc, s) => acc + getEffectiveShiftLate(s, schedules), 0);

      const otMins = (overtimeLogs || [])
        .filter((o) => {
          const d = String(o.overtime_date || o.date || '').slice(0, 10);
          return matchRec(o) && (o.status === 'APPROVED' || o.status === 'PARTIAL') && (!periodStart || d >= periodStart) && (!periodEnd || d <= periodEnd);
        })
        .reduce((acc, o) => acc + Number(o.approved_minutes ?? o.duration_minutes ?? 0), 0);

      const approvedLeaveDates = new Set();
      (leaveRequests || []).forEach((lr) => {
        const lvStatus = String(lr.status || '').trim().toUpperCase();
        if (lvStatus !== 'APPROVED' && lvStatus !== 'ADJUSTED') return;
        if (!isUnpaidLeaveRequest(lr) || !matchRec(lr)) return;
        const sd = String(lr.approved_start_date || lr.start_date || '').slice(0, 10);
        const ed = String(lr.approved_end_date || lr.end_date || sd).slice(0, 10);
        if (!sd || (periodStart && ed < periodStart) || (periodEnd && sd > periodEnd)) return;
        const effStart = periodStart && sd < periodStart ? periodStart : sd;
        const effEnd = periodEnd && ed > periodEnd ? periodEnd : ed;
        const span = Math.max(1, Math.round((Date.parse(`${effEnd}T00:00:00Z`) - Date.parse(`${effStart}T00:00:00Z`)) / 86400000) + 1);
        const startMs = Date.parse(`${effStart}T00:00:00Z`);
        for (let i = 0; i < span; i++) {
          approvedLeaveDates.add(new Date(startMs + i * 86400000).toISOString().slice(0, 10));
        }
      });
      const approvedLeaveDays = approvedLeaveDates.size;

      const rosterRow = Array.isArray(rosterAudit?.rows)
        ? rosterAudit.rows.find((r) => {
            const rid = String(r.staffId || '').toUpperCase();
            const rname = String(r.name || '').trim().toLowerCase();
            return (sid && rid === sid) || (suuid && rid === suuid) || (sleg && rid === sleg) || (sname && rname === sname);
          })
        : null;
      const expectedDays = resolveEffectiveExpectedDays({
        rosterExpectedDays: rosterRow?.expectedDays ?? null,
        rosterEntryCount: rosterRow?.rosterEntryCount ?? null,
        periodDaysCount: periodSpanDays,
        defaultDays: pCfg.divisorDays
      });
      const leaveDays = computeUnpaidLeaveGap({
        expectedDays,
        actualDays: workDays,
        leaveDays: Math.max(approvedLeaveDays, Number(rosterRow?.leaveDays || 0)),
        alpaDays: Number(rosterRow?.alpaDays || 0),
        backupDays: Number(rosterRow?.backupDays || 0)
      }).unpaidDays;

      const pts = 0;
      const lateDed = computeLateDeduction(lateMins, {
        intervalMinutes: pCfg.latePenaltyIntervalMinutes,
        amountRp: pCfg.latePenaltyAmountRp
      });
      const totalDed = lateDed;

      return {
        name: st.name || '-',
        venue: resolveExportPayrollVenue(st),
        division: st.division || st.role || '-',
        workDays,
        lateMins,
        otMins,
        leaveDays,
        pts,
        totalDed
      };
    })
    .sort((a, b) => a.venue.localeCompare(b.venue) || a.division.localeCompare(b.division) || a.name.localeCompare(b.name));

  // Build dynamic summary columns
  const sumCols = [
    { label: 'No', x: 32, w: 26, align: 'left' },
    { label: 'Nama Staf', x: 58, w: 145, align: 'left' },
    { label: 'Outlet', x: 203, w: 72, align: 'left' },
    { label: 'Divisi', x: 275, w: 98, align: 'left' },
    { label: 'Hadir', x: 373, w: 46, align: 'left' },
    { label: 'Telat', x: 419, w: 58, align: 'left' }
  ];
  let nextX = 477;
  if (cfg.include_overtime) {
    sumCols.push({ key: 'ot', label: 'Lembur', x: nextX, w: 60 });
    nextX += 60;
  }
  if (cfg.include_leave) {
    sumCols.push({ key: 'leave', label: 'Unpaid', x: nextX, w: 62 });
    nextX += 62;
  }
  if (cfg.include_points) {
    sumCols.push({ key: 'pts', label: 'Poin', x: nextX, w: 45 });
    nextX += 45;
  }
  if (cfg.include_deductions) {
    sumCols.push({ key: 'ded', label: 'Total Potongan', x: nextX, w: 105 });
  }

  const pageStreams = [];
  let cmds = [];
  let y = 555;
  let pageNum = 0;

  const startPage = (sectionTitle) => {
    if (cmds.length > 0) pageStreams.push(cmds.join('\n'));
    pageNum++;
    cmds = [];
    // Dark header bar
    cmds.push('0.09 0.09 0.11 rg 28 538 786 34 re f');
    cmds.push('1 1 1 rg BT /F2 12 Tf 38 557 Td (' + pdfEscape('JP KARAOKE & LUCKYCAT - REKAP ABSENSI & PERFORMA STAF') + ') Tj ET');
    cmds.push('0.82 0.84 0.88 rg BT /F1 8 Tf 38 544 Td (' + pdfEscape(`Periode: ${periodStart} s/d ${periodEnd}  |  Outlet: ${venueFilter}  |  Unpaid Leave = max(0, Expected - Hadir)  |  Dicetak: ${exportTimestamp}`) + ') Tj ET');
    cmds.push('0.1 0.1 0.12 rg BT /F2 10 Tf 32 520 Td (' + pdfEscape(sectionTitle) + ') Tj ET');
    y = 502;
  };

  const drawTableHeader = (cols) => {
    cmds.push('0.94 0.94 0.92 rg 28 ' + (y - 5) + ' 786 18 re f');
    cmds.push('0.15 0.15 0.18 rg');
    for (const c of cols) {
      cmds.push(`BT /F2 8 Tf ${c.x} ${y} Td (${pdfEscape(c.label)}) Tj ET`);
    }
    y -= 18;
  };

  startPage(`RINGKASAN PER STAF (${summaryRows.length} Orang)`);
  drawTableHeader(sumCols);

  summaryRows.forEach((r, idx) => {
    if (y < 42) {
      cmds.push(`0.45 0.45 0.48 rg BT /F1 7.5 Tf 32 20 Td (${pdfEscape(`Halaman ${pageNum}`)}) Tj ET`);
      startPage(`RINGKASAN PER STAF (Lanjutan)`);
      drawTableHeader(sumCols);
    }
    if (idx % 2 === 1) {
      cmds.push(`0.98 0.98 0.97 rg 28 ${y - 4} 786 15 re f`);
    }
    const vals = [
      String(idx + 1),
      truncateText(r.name, 26),
      truncateText(r.venue, 12),
      truncateText(r.division, 18),
      `${r.workDays} hr`,
      `${r.lateMins} mnt`
    ];
    if (cfg.include_overtime) vals.push(`${r.otMins} mnt`);
    if (cfg.include_leave) vals.push(`${r.leaveDays} hr`);
    if (cfg.include_points) vals.push(String(r.pts));
    if (cfg.include_deductions) vals.push(`Rp ${r.totalDed.toLocaleString('id-ID')}`);

    cmds.push('0.12 0.12 0.14 rg');
    sumCols.forEach((c, ci) => {
      cmds.push(`BT /F1 8 Tf ${c.x} ${y} Td (${pdfEscape(vals[ci])}) Tj ET`);
    });
    y -= 15;
  });
  cmds.push(`0.45 0.45 0.48 rg BT /F1 7.5 Tf 32 20 Td (${pdfEscape(`Halaman ${pageNum}`)}) Tj ET`);

  // Detail Completed Shifts Page(s)
  const detailCols = [
    { label: 'Tanggal', x: 32 },
    { label: 'Nama Staf', x: 98 },
    { label: 'Outlet', x: 225 },
    { label: 'Shift', x: 295 },
    { label: 'Masuk', x: 395 },
    { label: 'Pulang', x: 452 },
    { label: 'Durasi', x: 510 },
    { label: 'Telat', x: 568 },
    { label: 'Catatan / Status', x: 620 }
  ];

  const sortedShifts = [...(shifts || [])]
    .filter((s) => !isExcludedTestAccount(s))
    .sort((a, b) =>
      String(b.shift_date || b.date || '').localeCompare(String(a.shift_date || a.date || ''))
    );

  if (sortedShifts.length > 0) {
    startPage(`RINCIAN LOG ABSENSI (${sortedShifts.length} Shift)`);
    drawTableHeader(detailCols);

    sortedShifts.forEach((s, idx) => {
      if (y < 42) {
        cmds.push(`0.45 0.45 0.48 rg BT /F1 7.5 Tf 32 20 Td (${pdfEscape(`Halaman ${pageNum}`)}) Tj ET`);
        startPage('RINCIAN LOG ABSENSI (Lanjutan)');
        drawTableHeader(detailCols);
      }
      if (idx % 2 === 1) {
        cmds.push(`0.98 0.98 0.97 rg 28 ${y - 4} 786 15 re f`);
      }
      const info = resolveShift(s, schedules);
      const effLate = getEffectiveShiftLate(s, schedules);
      const rowVals = [
        String(s.shift_date || s.date || '-').slice(0, 10),
        truncateText(s.staff_name || '-', 22),
        truncateText(String(s.staff_venue || '').toLowerCase().includes('jp') ? 'JP Karaoke' : 'LuckyCat', 11),
        truncateText(info?.shiftName || '-', 17),
        s.checkin_time ? formatWitaTimeOnly(s.checkin_time) : '-',
        s.checkout_time ? formatWitaTimeOnly(s.checkout_time) : '-',
        s.duration_minutes ? formatDuration(s.duration_minutes) : '-',
        effLate > 0 ? `+${effLate} mnt` : '0 mnt',
        truncateText(Array.isArray(s.flags) && s.flags.length > 0 ? s.flags.join(', ') : (s.late_reason || 'Normal'), 34)
      ];
      cmds.push('0.12 0.12 0.14 rg');
      detailCols.forEach((c, ci) => {
        cmds.push(`BT /F1 7.8 Tf ${c.x} ${y} Td (${pdfEscape(rowVals[ci])}) Tj ET`);
      });
      y -= 15;
    });
    cmds.push(`0.45 0.45 0.48 rg BT /F1 7.5 Tf 32 20 Td (${pdfEscape(`Halaman ${pageNum}`)}) Tj ET`);
  }

  if (cmds.length > 0) pageStreams.push(cmds.join('\n'));

  const pdfBytes = buildPdfDocument(pageStreams);
  if (typeof window !== 'undefined' && window.URL && window.document) {
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
    const periodLabel = periodStart && periodEnd ? `${periodStart}_sd_${periodEnd}` : 'Bulan_Berjalan';
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Rekap_Absensi_JPLC_${periodLabel}.pdf`;
    a.click();
    window.URL.revokeObjectURL(url);
  }
  return pdfBytes;
}
