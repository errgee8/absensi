import { db, getSetting, setSetting } from './db.js';
import { cloudDb, isSupabaseConfigured, supabase } from './supabase.js';
import { APP_SETTINGS_KEYS } from './settingsKeys.js';
import { sendPushNotification } from './push.js';

export async function readAppSetting(key, fallback = null) {
  if (isSupabaseConfigured) {
    try {
      const val = await cloudDb.getSetting(key);
      if (val !== null && val !== undefined) return val;
    } catch (e) {
      console.warn(`readAppSetting(${key}) cloud fallback:`, e.message);
    }
  }
  const localVal = getSetting(key);
  return localVal !== null && localVal !== undefined ? localVal : fallback;
}

export async function writeAppSetting(key, value, description = '') {
  setSetting(key, value);
  if (isSupabaseConfigured) {
    await cloudDb.saveSetting(key, value, description);
  }
}

export function getWitaNowParts(now = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  const parts = fmt.formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = parseInt(get('hour'), 10) || 0;
  const minute = parseInt(get('minute'), 10) || 0;
  const weekday = get('weekday'); // Mon, Tue, ..., Sun
  return {
    ymd: `${year}-${month}-${day}`,
    hour,
    minute,
    totalMinutes: hour * 60 + minute,
    weekday
  };
}

export function getMondayOfWeekYMD(dateYMD) {
  const base = dateYMD ? new Date(`${dateYMD}T12:00:00Z`) : new Date(`${getWitaNowParts().ymd}T12:00:00Z`);
  if (isNaN(base.getTime())) return getWitaNowParts().ymd;
  const dow = base.getUTCDay(); // 0=Sun, 1=Mon, ...
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  base.setUTCDate(base.getUTCDate() + diffToMon);
  return base.toISOString().slice(0, 10);
}

export function addDaysYMD(ymd, days) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function getDefaultRosterStartYMD(todayYMD) {
  const t = todayYMD || getWitaNowParts().ymd;
  if (t >= '2026-12-01' && t <= '2026-12-07') return '2026-12-01';
  if (t >= '2026-12-08' && t <= '2026-12-14') return '2026-12-08';
  return getMondayOfWeekYMD(t);
}

export function getWeekDates(weekStartYMD) {
  const start = weekStartYMD || getDefaultRosterStartYMD();
  const dayNames = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const shortNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDaysYMD(start, i);
    const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
    return {
      date,
      dayNum: date.slice(8, 10),
      dayName: dayNames[dow],
      shortName: shortNames[dow]
    };
  });
}

export async function getScheduleFloorsMap() {
  const map = await readAppSetting(APP_SETTINGS_KEYS.SHIFT_SCHEDULE_FLOORS, {});
  return map && typeof map === 'object' ? map : {};
}

export async function setScheduleFloor(scheduleId, floor) {
  if (!scheduleId) return;
  const map = await getScheduleFloorsMap();
  const cleanFloor = String(floor || '').trim();
  if (cleanFloor) {
    map[String(scheduleId)] = cleanFloor;
  } else {
    delete map[String(scheduleId)];
  }
  await writeAppSetting(APP_SETTINGS_KEYS.SHIFT_SCHEDULE_FLOORS, map, 'Floor/Area metadata per shift schedule');
  return map;
}

export async function getRosterCaptains() {
  const list = await readAppSetting(APP_SETTINGS_KEYS.ROSTER_CAPTAINS, []);
  return Array.isArray(list) ? list.map(String) : [];
}

export async function setRosterCaptains(staffIds) {
  const clean = Array.from(new Set((Array.isArray(staffIds) ? staffIds : []).map(String).filter(Boolean)));
  await writeAppSetting(APP_SETTINGS_KEYS.ROSTER_CAPTAINS, clean, 'Staff IDs granted Captain Roster permission');
  return clean;
}

export async function getRosterDivisionsMap() {
  const map = await readAppSetting(APP_SETTINGS_KEYS.ROSTER_DIVISIONS_MAP, {});
  return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
}

export async function setStaffRosterDivision(staffId, rosterDivision) {
  if (!staffId) return {};
  const map = await getRosterDivisionsMap();
  const cleanDiv = String(rosterDivision || '').trim();
  if (cleanDiv) {
    map[String(staffId)] = cleanDiv;
  } else {
    delete map[String(staffId)];
  }
  await writeAppSetting(APP_SETTINGS_KEYS.ROSTER_DIVISIONS_MAP, map, 'Custom Roster Division assignment per staff');
  return map;
}

export function resolveEffectiveRosterDivision(staff, divisionsMap = {}) {
  if (!staff) return '';
  const custom =
    divisionsMap[String(staff.id)] ||
    (staff.uuid ? divisionsMap[String(staff.uuid)] : null) ||
    (staff.legacy_code ? divisionsMap[String(staff.legacy_code)] : null);
  if (custom) return custom;

  const divLower = String(staff.division || '').toLowerCase();
  const roleLower = String(staff.role || '').toLowerCase();
  // Smart split for combined divisions like "Server and Cashier" or "Bar, Cashier, and Server"
  if (divLower.includes('cashier') || divLower.includes('server') || divLower.includes('bar')) {
    if (roleLower.includes('cashier')) return 'Cashier';
    if (roleLower.includes('bar')) return 'Bar';
    if (roleLower.includes('server')) return 'Server';
  }
  return staff.division || '';
}

export async function getAllRosterWeeks() {
  const data = await readAppSetting(APP_SETTINGS_KEYS.ROSTER_WEEKLY_DATA, {});
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
}

export async function getRosterWeek(weekStartYMD) {
  const start = weekStartYMD || getDefaultRosterStartYMD();
  const dates = getWeekDates(start);
  const all = await getAllRosterWeeks();
  const entriesByStaff = {};
  const weekBuckets = Array.from(new Set(dates.map((d) => getMondayOfWeekYMD(d.date))));
  const dateSet = new Set(dates.map((d) => d.date));

  for (const bKey of weekBuckets) {
    const bucket = all[bKey];
    if (!bucket || typeof bucket !== 'object') continue;
    for (const [sid, daysMap] of Object.entries(bucket)) {
      if (!daysMap || typeof daysMap !== 'object') continue;
      for (const [dKey, val] of Object.entries(daysMap)) {
        if (dateSet.has(dKey)) {
          if (!entriesByStaff[sid]) entriesByStaff[sid] = {};
          entriesByStaff[sid][dKey] = val;
        }
      }
    }
  }

  return {
    weekStart: start,
    dates,
    entriesByStaff
  };
}

export function overlayApprovedLeavesOnRosterWeek(weekData, leaves = [], staffList = []) {
  if (!weekData || !Array.isArray(weekData.dates) || !Array.isArray(leaves) || leaves.length === 0) {
    return weekData;
  }
  const dateSet = new Set(weekData.dates.map((d) => d.date));
  const entriesByStaff = { ...(weekData.entriesByStaff || {}) };

  // Build lookup from any staff identifier (id, uuid, legacy_code) to all known IDs for that staff
  const aliasMap = new Map();
  for (const st of staffList || []) {
    const keys = [st.id, st.uuid, st.legacy_code].filter(Boolean).map(String);
    for (const k of keys) {
      aliasMap.set(k, keys);
    }
  }

  for (const lv of leaves) {
    const stStatus = String(lv?.status || '').toUpperCase();
    if (stStatus !== 'APPROVED' && stStatus !== 'ADJUSTED') continue;
    const cat = String(lv?.category || lv?.type || '').toUpperCase();
    if (cat === 'IZIN_PULANG_AWAL') continue;

    const leaveLabel = cat.includes('CUTI') ? 'CUTI' : cat.includes('SAKIT') ? 'SAKIT' : 'IZIN';
    const sDate = String(lv.approved_start_date || lv.start_date || lv.date || '').slice(0, 10);
    const eDate = String(lv.approved_end_date || lv.end_date || sDate).slice(0, 10);
    if (!sDate) continue;

    const targetIds = aliasMap.get(String(lv.staff_id)) || [String(lv.staff_id)];
    let cur = sDate;
    for (let i = 0; i < 60 && cur <= eDate; i++) {
      if (dateSet.has(cur)) {
        for (const sid of targetIds) {
          if (!entriesByStaff[sid] || typeof entriesByStaff[sid] !== 'object') {
            entriesByStaff[sid] = {};
          }
          entriesByStaff[sid] = {
            ...entriesByStaff[sid],
            [cur]: {
              ...(entriesByStaff[sid][cur] || {}),
              scheduleId: null,
              shiftNumber: null,
              label: leaveLabel,
              leaveType: leaveLabel,
              floor: '',
              startTime: null,
              endTime: null,
              isOff: true,
              lockedByLeave: true,
              note: `${leaveLabel} ACC Manager`
            }
          };
        }
      }
      cur = addDaysYMD(cur, 1);
    }
  }

  return {
    ...weekData,
    entriesByStaff
  };
}

export async function saveRosterEntriesBulk({ weekStart, entries = [], updatedBy = 'Captain', approvedLeaves = [], staffList = [] }) {
  const all = await getAllRosterWeeks();
  const nowIso = new Date().toISOString();

  // Build set of locked (staffId:date) from approved Cuti/Izin/Sakit
  const lockedLeaveKeys = new Set();
  if (Array.isArray(approvedLeaves) && approvedLeaves.length > 0) {
    const aliasMap = new Map();
    for (const st of staffList || []) {
      const keys = [st.id, st.uuid, st.legacy_code].filter(Boolean).map(String);
      for (const k of keys) aliasMap.set(k, keys);
    }
    for (const lv of approvedLeaves) {
      const stStatus = String(lv?.status || '').toUpperCase();
      if (stStatus !== 'APPROVED' && stStatus !== 'ADJUSTED') continue;
      if (String(lv?.category || lv?.type || '').toUpperCase() === 'IZIN_PULANG_AWAL') continue;
      const sDate = String(lv.approved_start_date || lv.start_date || lv.date || '').slice(0, 10);
      const eDate = String(lv.approved_end_date || lv.end_date || sDate).slice(0, 10);
      if (!sDate) continue;
      const ids = aliasMap.get(String(lv.staff_id)) || [String(lv.staff_id)];
      let cur = sDate;
      for (let i = 0; i < 60 && cur <= eDate; i++) {
        for (const id of ids) lockedLeaveKeys.add(`${id}:${cur}`);
        cur = addDaysYMD(cur, 1);
      }
    }
  }

  for (const item of entries) {
    if (!item?.staffId || !item?.date) continue;
    const sid = String(item.staffId);
    const dStr = String(item.date);
    if (lockedLeaveKeys.has(`${sid}:${dStr}`)) continue; // Locked by Manager-approved Cuti/Izin/Sakit
    const mon = getMondayOfWeekYMD(dStr);
    if (!all[mon] || typeof all[mon] !== 'object') all[mon] = {};
    if (!all[mon][sid] || typeof all[mon][sid] !== 'object') all[mon][sid] = {};
    all[mon][sid][dStr] = {
      scheduleId: item.isOff ? null : (item.scheduleId != null ? String(item.scheduleId) : null),
      shiftNumber: item.isOff ? null : (item.shiftNumber != null ? Number(item.shiftNumber) : null),
      label: item.isOff ? 'OFF' : String(item.label || 'Shift'),
      floor: item.isOff ? '' : String(item.floor || ''),
      startTime: item.isOff ? null : (item.startTime || null),
      endTime: item.isOff ? null : (item.endTime || null),
      isOff: Boolean(item.isOff),
      note: String(item.note || '').trim(),
      updatedBy,
      updatedAt: nowIso
    };
  }

  await writeAppSetting(APP_SETTINGS_KEYS.ROSTER_WEEKLY_DATA, all, 'Weekly staff roster schedules');
  return getRosterWeek(weekStart);
}

export async function applyApprovedLeaveToRoster(leaveRecord, reviewerName = 'Manager') {
  if (!leaveRecord || !leaveRecord.staff_id) return null;
  const cat = String(leaveRecord.category || leaveRecord.type || '').toUpperCase();
  if (cat === 'IZIN_PULANG_AWAL') return null;

  const leaveLabel = cat.includes('CUTI') ? 'CUTI' : cat.includes('SAKIT') ? 'SAKIT' : 'IZIN';
  const sDate = String(leaveRecord.approved_start_date || leaveRecord.start_date || leaveRecord.date || '').slice(0, 10);
  const eDate = String(leaveRecord.approved_end_date || leaveRecord.end_date || sDate).slice(0, 10);
  if (!sDate) return null;

  // Resolve canonical legacy_code/id if staff_id is UUID in SQLite or Supabase
  let targetIds = [String(leaveRecord.staff_id)];
  try {
    const row = db.prepare('SELECT id, uuid FROM staff WHERE id = ? OR uuid = ? LIMIT 1').get(leaveRecord.staff_id, leaveRecord.staff_id);
    if (row?.id) targetIds = [String(row.id)];
    else if (isSupabaseConfigured) {
      const { data: sRow } = await supabase.from('staff').select('id, legacy_code').or(`id.eq.${leaveRecord.staff_id},legacy_code.eq.${leaveRecord.staff_id}`).maybeSingle();
      if (sRow) targetIds = [String(sRow.legacy_code || sRow.id)];
    }
  } catch {}

  const all = await getAllRosterWeeks();
  const nowIso = new Date().toISOString();
  let cur = sDate;
  for (let i = 0; i < 45 && cur <= eDate; i++) {
    const mon = getMondayOfWeekYMD(cur);
    if (!all[mon] || typeof all[mon] !== 'object') all[mon] = {};
    for (const sid of targetIds) {
      if (!all[mon][sid] || typeof all[mon][sid] !== 'object') all[mon][sid] = {};
      all[mon][sid][cur] = {
        scheduleId: null,
        shiftNumber: null,
        label: leaveLabel,
        leaveType: leaveLabel,
        floor: '',
        startTime: null,
        endTime: null,
        isOff: true,
        note: leaveLabel,
        updatedBy: `ACC ${reviewerName}`,
        updatedAt: nowIso
      };
    }
    cur = addDaysYMD(cur, 1);
  }

  await writeAppSetting(APP_SETTINGS_KEYS.ROSTER_WEEKLY_DATA, all, 'Weekly staff roster schedules');
  return { leaveLabel, sDate, eDate, targetIds };
}

export async function copyPreviousWeekRoster({ weekStart, staffIds = [], updatedBy = 'Captain' }) {
  const start = weekStart || getDefaultRosterStartYMD();
  const dates = getWeekDates(start);
  const all = await getAllRosterWeeks();
  const nowIso = new Date().toISOString();
  let copiedCount = 0;

  const targetStaffIds = staffIds.length > 0
    ? staffIds.map(String)
    : Array.from(new Set(dates.flatMap((d) => Object.keys(all[getMondayOfWeekYMD(addDaysYMD(d.date, -7))] || {}))));

  for (const sid of targetStaffIds) {
    for (const d of dates) {
      const prevDate = addDaysYMD(d.date, -7);
      const prevBucket = all[getMondayOfWeekYMD(prevDate)] || {};
      const prevEntry = prevBucket[sid]?.[prevDate];
      if (prevEntry) {
        const nextBucketKey = getMondayOfWeekYMD(d.date);
        if (!all[nextBucketKey] || typeof all[nextBucketKey] !== 'object') all[nextBucketKey] = {};
        if (!all[nextBucketKey][sid] || typeof all[nextBucketKey][sid] !== 'object') all[nextBucketKey][sid] = {};
        all[nextBucketKey][sid][d.date] = {
          ...prevEntry,
          copiedFrom: prevDate,
          updatedBy,
          updatedAt: nowIso
        };
        copiedCount++;
      }
    }
  }

  await writeAppSetting(APP_SETTINGS_KEYS.ROSTER_WEEKLY_DATA, all, 'Weekly staff roster schedules');
  const refreshed = await getRosterWeek(start);
  return { ...refreshed, copiedCount };
}

export async function getSwapRequests() {
  const list = await readAppSetting(APP_SETTINGS_KEYS.SHIFT_SWAP_REQUESTS, []);
  return Array.isArray(list) ? list : [];
}

export async function createSwapRequest(payload) {
  const list = await getSwapRequests();
  const hasPeer = Boolean(payload.targetStaffId);
  const item = {
    id: `swap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    requesterId: String(payload.requesterId),
    requesterName: String(payload.requesterName || ''),
    targetStaffId: payload.targetStaffId ? String(payload.targetStaffId) : null,
    targetStaffName: payload.targetStaffName ? String(payload.targetStaffName) : null,
    venue: String(payload.venue || ''),
    division: String(payload.division || ''),
    date: String(payload.date),
    fromScheduleId: payload.fromScheduleId ? String(payload.fromScheduleId) : null,
    fromLabel: String(payload.fromLabel || 'OFF'),
    fromStartTime: payload.fromStartTime || null,
    fromEndTime: payload.fromEndTime || null,
    fromFloor: payload.fromFloor || '',
    fromShiftNumber: payload.fromShiftNumber || null,
    fromIsOff: Boolean(payload.fromIsOff),
    toScheduleId: payload.toScheduleId ? String(payload.toScheduleId) : null,
    toLabel: String(payload.toLabel || 'OFF'),
    toStartTime: payload.toStartTime || null,
    toEndTime: payload.toEndTime || null,
    toFloor: payload.toFloor || '',
    toShiftNumber: payload.toShiftNumber || null,
    toIsOff: Boolean(payload.toIsOff),
    reason: String(payload.reason || '').trim(),
    status: hasPeer ? 'PENDING_PEER' : 'PENDING_MANAGER',
    peerDecision: null,
    peerRespondedAt: null,
    peerNote: null,
    createdBy: String(payload.createdBy || payload.requesterName || 'Staff'),
    createdAt: new Date().toISOString(),
    reviewedBy: null,
    reviewedAt: null,
    reviewNote: null
  };
  list.unshift(item);
  await writeAppSetting(APP_SETTINGS_KEYS.SHIFT_SWAP_REQUESTS, list.slice(0, 300), 'Sudden shift swap requests');
  return item;
}

export async function respondPeerSwapRequest({ id, decision, note = '' }) {
  const list = await getSwapRequests();
  const idx = list.findIndex((r) => r.id === id);
  if (idx === -1) throw new Error('Pengajuan tukar shift tidak ditemukan.');
  const reqItem = list[idx];
  if (reqItem.status !== 'PENDING_PEER') {
    throw new Error('Permintaan tukar shift ini sudah diproses.');
  }
  const approved = decision === 'APPROVED';
  list[idx] = {
    ...reqItem,
    status: approved ? 'PENDING_MANAGER' : 'REJECTED_PEER',
    peerDecision: approved ? 'APPROVED' : 'REJECTED',
    peerRespondedAt: new Date().toISOString(),
    peerNote: String(note || '').trim() || null
  };
  await writeAppSetting(APP_SETTINGS_KEYS.SHIFT_SWAP_REQUESTS, list, 'Sudden shift swap requests');
  return list[idx];
}

export async function reviewSwapRequest({ id, decision, reviewedBy = 'Manager', reviewNote = '' }) {
  const list = await getSwapRequests();
  const idx = list.findIndex((r) => r.id === id);
  if (idx === -1) throw new Error('Pengajuan tukar shift tidak ditemukan.');
  const reqItem = list[idx];
  const nextStatus = decision === 'APPROVED' ? 'APPROVED' : 'REJECTED';

  list[idx] = {
    ...reqItem,
    status: nextStatus,
    reviewedBy,
    reviewedAt: new Date().toISOString(),
    reviewNote: String(reviewNote || '').trim() || null
  };
  await writeAppSetting(APP_SETTINGS_KEYS.SHIFT_SWAP_REQUESTS, list, 'Sudden shift swap requests');

  // If approved by Management, immediately swap BOTH staff's roster entries for that date
  if (nextStatus === 'APPROVED') {
    const mon = getMondayOfWeekYMD(reqItem.date);
    const bulkEntries = [
      {
        staffId: reqItem.requesterId,
        date: reqItem.date,
        scheduleId: reqItem.toScheduleId,
        shiftNumber: reqItem.toShiftNumber,
        label: reqItem.toLabel,
        floor: reqItem.toFloor,
        startTime: reqItem.toStartTime,
        endTime: reqItem.toEndTime,
        isOff: reqItem.toIsOff
      }
    ];
    if (reqItem.targetStaffId) {
      bulkEntries.push({
        staffId: reqItem.targetStaffId,
        date: reqItem.date,
        scheduleId: reqItem.fromScheduleId,
        shiftNumber: reqItem.fromShiftNumber,
        label: reqItem.fromLabel,
        floor: reqItem.fromFloor,
        startTime: reqItem.fromStartTime,
        endTime: reqItem.fromEndTime,
        isOff: reqItem.fromIsOff
      });
    }
    await saveRosterEntriesBulk({
      weekStart: mon,
      updatedBy: `Tukar Shift ACC ${reviewedBy}`,
      entries: bulkEntries
    });
  }

  return list[idx];
}

export async function resolveRosterEntryForStaffDate(staff, dateYMD, liveSchedules = []) {
  if (!staff || !dateYMD) return null;
  const mon = getMondayOfWeekYMD(dateYMD);
  const all = await getAllRosterWeeks();
  const weekMap = all[mon] || {};
  const candidates = [String(staff.id), staff.uuid ? String(staff.uuid) : null, staff.legacy_code ? String(staff.legacy_code) : null].filter(Boolean);

  let entry = null;
  for (const cid of candidates) {
    if (weekMap[cid]?.[dateYMD]) {
      entry = weekMap[cid][dateYMD];
      break;
    }
  }
  if (!entry || entry.isOff) return entry;

  // Connect live schedule timing so Manager edits to shift_schedules propagate automatically
  if (entry.scheduleId && Array.isArray(liveSchedules) && liveSchedules.length > 0) {
    const matched = liveSchedules.find((s) => String(s.id) === String(entry.scheduleId));
    if (matched) {
      return {
        ...entry,
        startTime: matched.start_time,
        endTime: matched.end_time,
        shiftNumber: matched.shift_number,
        label: matched.name || entry.label,
        floor: matched.floor !== undefined ? matched.floor : entry.floor
      };
    }
  }
  return entry;
}

export function isRosterExcludedStaff(st) {
  const div = String(st?.roster_division || st?.division || '').toLowerCase();
  const role = String(st?.role || '').toLowerCase();
  return (
    div.includes('management') ||
    div.includes('view only') ||
    role.includes('view only') ||
    role.includes('operational manager') ||
    role.includes('assistant manager')
  );
}

export function computeRosterAudit({
  startDate,
  endDate,
  staffList = [],
  shifts = [],
  leaves = [],
  allWeeks = {},
  schedules = []
}) {
  const eligibleStaff = (staffList || []).filter((st) => !isRosterExcludedStaff(st));
  const schedById = new Map((schedules || []).map((s) => [String(s.id), s]));
  const approvedLeavesByStaffDate = new Map();
  for (const lv of leaves || []) {
    if (String(lv.status || '').toUpperCase() !== 'APPROVED') continue;
    const sDate = String(lv.start_date || lv.date || '').slice(0, 10);
    const eDate = String(lv.end_date || sDate).slice(0, 10);
    if (!sDate) continue;
    let cur = sDate;
    for (let guard = 0; guard < 45 && cur <= eDate; guard++) {
      approvedLeavesByStaffDate.set(`${lv.staff_id}:${cur}`, lv.type || 'IZIN');
      cur = addDaysYMD(cur, 1);
    }
  }

  const shiftsByStaffDate = new Map();
  for (const sh of shifts || []) {
    const d = String(sh.date || '').slice(0, 10);
    if (!d || d < startDate || d > endDate) continue;
    const keys = [sh.staff_id, sh.legacy_code].filter(Boolean).map(String);
    for (const k of keys) {
      shiftsByStaffDate.set(`${k}:${d}`, sh);
    }
  }

  // Enumerate dates in range
  const dates = [];
  let cur = startDate;
  for (let i = 0; i < 45 && cur <= endDate; i++) {
    dates.push(cur);
    cur = addDaysYMD(cur, 1);
  }

  let totalMatched = 0;
  let totalAlpa = 0;
  let totalAnomalies = 0;

  const rows = eligibleStaff.map((st) => {
    const ids = [st.id, st.uuid, st.legacy_code].filter(Boolean).map(String);
    let expectedDays = 0;
    let realDays = 0;
    let offDays = 0;
    let alpaDays = 0;
    let leaveDays = 0;
    let backupDays = 0;
    let diffShiftDays = 0;
    const findings = [];
    const dailyMatrix = {};

    for (const d of dates) {
      const mon = getMondayOfWeekYMD(d);
      const weekMap = allWeeks[mon] || {};
      let entry = null;
      for (const id of ids) {
        if (weekMap[id]?.[d]) {
          entry = weekMap[id][d];
          break;
        }
      }

      let actualShift = null;
      for (const id of ids) {
        if (shiftsByStaffDate.has(`${id}:${d}`)) {
          actualShift = shiftsByStaffDate.get(`${id}:${d}`);
          break;
        }
      }

      let leaveType = null;
      for (const id of ids) {
        if (approvedLeavesByStaffDate.has(`${id}:${d}`)) {
          leaveType = approvedLeavesByStaffDate.get(`${id}:${d}`);
          break;
        }
      }

      if (actualShift) realDays++;

      if (!entry) {
        if (leaveType) {
          dailyMatrix[d] = { status: 'IZIN', label: leaveType, floor: '', startTime: '', note: '' };
        } else if (actualShift) {
          dailyMatrix[d] = { status: 'MATCH', label: actualShift.scheduled_start || 'Hadir', floor: '', startTime: actualShift.scheduled_start || '', note: '' };
        } else {
          dailyMatrix[d] = { status: 'NONE', label: '-', floor: '', startTime: '', note: '' };
        }
        continue;
      }

      if (entry.isOff) {
        const isLeaveRoster = Boolean(entry.leaveType) || ['CUTI', 'IZIN', 'SAKIT'].includes(String(entry.label || '').toUpperCase());
        if (isLeaveRoster || leaveType) {
          leaveDays++;
          const lbl = leaveType || entry.leaveType || entry.label || 'IZIN';
          dailyMatrix[d] = { status: 'IZIN', label: lbl, floor: '', startTime: '', note: entry.note || '' };
          continue;
        }
        offDays++;
        if (actualShift) {
          backupDays++;
          totalAnomalies++;
          findings.push({
            date: d,
            type: 'BACKUP_OFF',
            rosterLabel: 'OFF',
            actualLabel: actualShift.scheduled_start || 'Hadir'
          });
          dailyMatrix[d] = { status: 'BACKUP_OFF', label: 'Backup', floor: '', startTime: actualShift.scheduled_start || '', note: entry.note || '' };
        } else {
          dailyMatrix[d] = { status: 'OFF', label: 'Off', floor: '', startTime: '', note: entry.note || '' };
        }
      } else {
        const liveSched = entry.scheduleId ? schedById.get(String(entry.scheduleId)) : null;
        const expStart = liveSched?.start_time || entry.startTime || '';
        const expEnd = liveSched?.end_time || entry.endTime || '';
        const expFloor = liveSched?.floor ?? entry.floor ?? '';
        const expName = liveSched?.name || entry.label || 'Shift';
        const expLabel = `${expFloor ? expFloor + ' • ' : ''}${expName}`;

        if (leaveType) {
          leaveDays++;
          findings.push({
            date: d,
            type: 'IZIN',
            rosterLabel: expLabel,
            actualLabel: leaveType
          });
          dailyMatrix[d] = { status: 'IZIN', label: leaveType, floor: expFloor, startTime: expStart, endTime: expEnd, note: entry.note || '' };
        } else {
          expectedDays++;
          if (!actualShift) {
            alpaDays++;
            totalAlpa++;
            findings.push({
              date: d,
              type: 'ALPA',
              rosterLabel: expLabel,
              actualLabel: 'Tidak Hadir'
            });
            dailyMatrix[d] = { status: 'ALPA', label: expName, floor: expFloor, startTime: expStart, endTime: expEnd, note: entry.note || '' };
          } else if (expStart && actualShift.scheduled_start && expStart !== actualShift.scheduled_start) {
            diffShiftDays++;
            totalAnomalies++;
            findings.push({
              date: d,
              type: 'BEDA_SHIFT',
              rosterLabel: `${expLabel} (${expStart})`,
              actualLabel: actualShift.scheduled_start
            });
            dailyMatrix[d] = { status: 'BEDA_SHIFT', label: expName, floor: expFloor, startTime: expStart, actualStart: actualShift.scheduled_start, note: entry.note || '' };
          } else {
            dailyMatrix[d] = { status: 'MATCH', label: expName, floor: expFloor, startTime: expStart, endTime: expEnd, note: entry.note || '' };
          }
        }
      }
    }

    if (expectedDays > 0 && alpaDays === 0 && backupDays === 0 && diffShiftDays === 0) {
      totalMatched++;
    }

    return {
      staffId: st.id,
      name: st.name,
      venue: st.venue,
      division: st.division,
      role: st.role,
      expectedDays,
      realDays,
      offDays,
      alpaDays,
      leaveDays,
      backupDays,
      diffShiftDays,
      diffDays: realDays - expectedDays,
      findings,
      dailyMatrix
    };
  });

  return {
    startDate,
    endDate,
    dates,
    summary: {
      totalStaff: rows.length,
      matched: totalMatched,
      alpa: totalAlpa,
      anomalies: totalAnomalies
    },
    rows
  };
}

function hhmmToMinutes(hhmm) {
  if (!hhmm || typeof hhmm !== 'string' || !hhmm.includes(':')) return null;
  const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10));
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

export async function getToiletPicketAlerts({ allStaff = [], schedules = [], shiftsToday = [], leaves = [] } = {}) {
  const nowParts = getWitaNowParts();
  const todayYMD = nowParts.ymd;
  const nowMin = nowParts.totalMinutes;
  const mon = getMondayOfWeekYMD(todayYMD);
  const allWeeks = await getAllRosterWeeks();
  const weekMap = allWeeks[mon] || {};
  const schedById = new Map((schedules || []).map((s) => [String(s.id), s]));

  const checkedInIds = new Set(
    (shiftsToday || []).flatMap((s) => [String(s.staff_id || ''), String(s.legacy_code || '')]).filter(Boolean)
  );
  const onLeaveIds = new Set(
    (leaves || [])
      .filter((l) => String(l.status || '').toUpperCase() === 'APPROVED' && String(l.start_date) <= todayYMD && String(l.end_date || l.start_date) >= todayYMD)
      .map((l) => String(l.staff_id))
  );

  const alerts = [];
  for (const st of allStaff || []) {
    if (!st.is_active) continue;
    const ids = [st.id, st.uuid, st.legacy_code].filter(Boolean).map(String);
    let entry = null;
    for (const id of ids) {
      if (weekMap[id]?.[todayYMD]) { entry = weekMap[id][todayYMD]; break; }
    }
    if (!entry || entry.isOff) continue;
    const noteLower = String(entry.note || '').toLowerCase();
    if (!noteLower.includes('toilet')) continue;

    const liveSched = entry.scheduleId ? schedById.get(String(entry.scheduleId)) : null;
    const startTime = liveSched?.start_time || entry.startTime;
    const startMin = hhmmToMinutes(startTime);
    const hasCheckedIn = ids.some((id) => checkedInIds.has(id));
    const isOnLeave = ids.some((id) => onLeaveIds.has(id));
    const isLateNoShow = startMin !== null && (nowMin - startMin) >= 15 && !hasCheckedIn;

    if (isOnLeave || isLateNoShow) {
      alerts.push({
        staffId: st.id,
        staffName: st.name,
        venue: st.venue,
        division: st.division,
        note: entry.note,
        startTime,
        reason: isOnLeave ? 'Izin/Cuti ACC' : 'Belum Check-In'
      });
    }
  }
  return { todayYMD, alerts };
}

export async function runShiftRemindersCycle({ allStaff = [], schedules = [], shiftsToday = [], leaves = [] } = {}) {
  const nowParts = getWitaNowParts();
  const todayYMD = nowParts.ymd;
  const nowMin = nowParts.totalMinutes;
  const mon = getMondayOfWeekYMD(todayYMD);
  const allWeeks = await getAllRosterWeeks();
  const weekMap = allWeeks[mon] || {};
  const captains = await getRosterCaptains();
  const schedById = new Map((schedules || []).map((s) => [String(s.id), s]));

  // Deduplication logs (prune entries older than 7 days)
  const rawLogs = await readAppSetting(APP_SETTINGS_KEYS.ROSTER_REMINDER_LOGS, {});
  const cutoffYMD = addDaysYMD(todayYMD, -7);
  const logs = {};
  for (const [k, v] of Object.entries(rawLogs || {})) {
    const datePrefix = k.slice(0, 10);
    if (datePrefix >= cutoffYMD) logs[k] = v;
  }

  const checkedInStaffIds = new Set(
    (shiftsToday || []).flatMap((s) => [String(s.staff_id || ''), String(s.legacy_code || '')]).filter(Boolean)
  );
  const activeShiftStaffIds = new Set(
    (shiftsToday || [])
      .filter((s) => s.status !== 'COMPLETED')
      .flatMap((s) => [String(s.staff_id || ''), String(s.legacy_code || '')])
      .filter(Boolean)
  );
  const onLeaveTodayIds = new Set(
    (leaves || [])
      .filter((l) => String(l.status || '').toUpperCase() === 'APPROVED' && String(l.start_date) <= todayYMD && String(l.end_date || l.start_date) >= todayYMD)
      .map((l) => String(l.staff_id))
  );

  let sentCount = 0;

  for (const st of allStaff || []) {
    if (!st.is_active) continue;
    const ids = [st.id, st.uuid, st.legacy_code].filter(Boolean).map(String);
    let entry = null;
    for (const id of ids) {
      if (weekMap[id]?.[todayYMD]) {
        entry = weekMap[id][todayYMD];
        break;
      }
    }
    if (!entry || entry.isOff) continue;
    const noteLower = String(entry.note || '').toLowerCase();
    const isToiletPicket = noteLower.includes('toilet');
    const isOnLeaveToday = ids.some((id) => onLeaveTodayIds.has(id));

    const liveSched = entry.scheduleId ? schedById.get(String(entry.scheduleId)) : null;
    const startTime = liveSched?.start_time || entry.startTime;
    const endTime = liveSched?.end_time || entry.endTime;
    const floor = liveSched?.floor ?? entry.floor ?? '';
    const shiftLabel = `${floor ? floor + ' • ' : ''}${liveSched?.name || entry.label || 'Shift'}`;
    const startMin = hhmmToMinutes(startTime);
    const endMin = hhmmToMinutes(endTime);
    const hasCheckedIn = ids.some((id) => checkedInStaffIds.has(id));
    const isStillActive = ids.some((id) => activeShiftStaffIds.has(id));

    // 0. Toilet Picket Replacement Alert to Captains if assigned staff is on leave or hasn't checked in >= 15m
    if (isToiletPicket && (isOnLeaveToday || (startMin !== null && (nowMin - startMin) >= 15 && !hasCheckedIn))) {
      const replaceKey = `${todayYMD}:TOILET_REPLACE:${st.id}`;
      if (!logs[replaceKey] && captains.length > 0) {
        await sendPushNotification({
          staffIds: captains,
          title: `🚨 Tunjuk Pengganti Piket Toilet!`,
          body: `${st.name} (${entry.note}) ${isOnLeaveToday ? 'sedang izin/cuti' : 'belum check-in'} hari ini. Captain wajib tentukan pengganti piket toilet di Roster!`,
          url: '/',
          tag: `toilet-replace-${todayYMD}-${st.id}`
        }).catch(() => {});
        logs[replaceKey] = new Date().toISOString();
        sentCount++;
      }
    }

    if (isOnLeaveToday) continue;

    // 0b. 2-Hour Recurring Toilet Inspection Reminder during shift for Piket Toilet staff
    if (isToiletPicket && hasCheckedIn && startMin !== null) {
      const adjustedEnd = endMin !== null && endMin < startMin ? endMin + 1440 : (startMin + 540);
      const adjustedNow = nowMin < startMin ? nowMin + 1440 : nowMin;
      if (adjustedNow >= startMin && adjustedNow <= adjustedEnd) {
        const slotIdx = Math.floor((adjustedNow - startMin) / 120);
        const toiletSlotKey = `${todayYMD}:TOILET_2H:${st.id}:S${slotIdx}`;
        if (!logs[toiletSlotKey]) {
          await sendPushNotification({
            staffIds: ids,
            title: `🚽 Waktunya Inspeksi Toilet (${entry.note})`,
            body: `Pengingat rutin 2 jam sekali: silakan cek & scan QR kebersihan toilet sekarang.`,
            url: '/',
            tag: `toilet-2h-${todayYMD}-${slotIdx}`
          }).catch(() => {});
          logs[toiletSlotKey] = new Date().toISOString();
          sentCount++;
        }
      }
    }

    // 1. T-30 min pre-shift reminder (20..40 mins before start)
    if (startMin !== null && !hasCheckedIn) {
      const minsUntilStart = startMin - nowMin;
      const preKey = `${todayYMD}:PRE30:${st.id}`;
      if (minsUntilStart >= 15 && minsUntilStart <= 45 && !logs[preKey]) {
        await sendPushNotification({
          staffIds: ids,
          title: `⏰ Pengingat Shift (${startTime})`,
          body: `Sebentar lagi masuk ${shiftLabel} jam ${startTime} WITA. Jangan lupa absen tepat waktu!`,
          url: '/',
          tag: `pre-shift-${todayYMD}`
        }).catch(() => {});
        logs[preKey] = new Date().toISOString();
        sentCount++;
      }

      // 2. T+15 min Anti-Alpa Alert (10..35 mins after start without check-in)
      const minsLate = nowMin - startMin;
      const alpaKey = `${todayYMD}:LATE15:${st.id}`;
      if (minsLate >= 12 && minsLate <= 40 && !logs[alpaKey]) {
        await sendPushNotification({
          staffIds: ids,
          title: `🚨 Belum Check-In (${shiftLabel})`,
          body: `Jadwal masuk kamu jam ${startTime} WITA dan belum ada absen masuk. Segera check-in atau hubungi Captain/Manager!`,
          url: '/',
          tag: `anti-alpa-${todayYMD}`
        }).catch(() => {});
        if (captains.length > 0) {
          await sendPushNotification({
            staffIds: captains,
            title: `⚠️ Alert Captain: ${st.name} Belum Absen`,
            body: `${st.name} terjadwal ${shiftLabel} (${startTime}) namun belum check-in.`,
            url: '/',
            tag: `captain-alpa-${todayYMD}-${st.id}`
          }).catch(() => {});
        }
        logs[alpaKey] = new Date().toISOString();
        sentCount++;
      }
    }

    // 3. Checkout reminder (20..50 mins past end_time while still IN_PROGRESS)
    if (endMin !== null && isStillActive) {
      const adjustedEnd = startMin !== null && endMin < startMin ? endMin + 1440 : endMin;
      const adjustedNow = startMin !== null && nowMin < startMin ? nowMin + 1440 : nowMin;
      const minsPastEnd = adjustedNow - adjustedEnd;
      const coKey = `${todayYMD}:CHECKOUT:${st.id}`;
      if (minsPastEnd >= 20 && minsPastEnd <= 55 && !logs[coKey]) {
        await sendPushNotification({
          staffIds: ids,
          title: `🏁 Waktunya Check-Out (${endTime})`,
          body: `Shift ${shiftLabel} sudah selesai jam ${endTime}. Jangan lupa Check-Out sebelum pulang!`,
          url: '/',
          tag: `checkout-${todayYMD}`
        }).catch(() => {});
        logs[coKey] = new Date().toISOString();
        sentCount++;
      }
    }
  }

  // 4. Thu - Sun Next-Week Roster Reminder per Captain (until their division's next-week roster is created)
  if (['Thu', 'Fri', 'Sat', 'Sun'].includes(nowParts.weekday) && nowParts.hour >= 10 && nowParts.hour <= 21 && captains.length > 0) {
    const nextMon = addDaysYMD(mon, 7);
    const nextWeekMap = allWeeks[nextMon] || {};
    const divisionsMap = await getRosterDivisionsMap().catch(() => ({}));
    const captainSet = new Set(captains.map(String));

    for (const cap of allStaff || []) {
      if (!cap.is_active) continue;
      const capIds = [cap.id, cap.uuid, cap.legacy_code].filter(Boolean).map(String);
      if (!capIds.some((id) => captainSet.has(id))) continue;

      const capKey = `${todayYMD}:CAPTAIN_NEXT_WEEK:${cap.id}`;
      if (logs[capKey]) continue;

      const capDiv = resolveEffectiveRosterDivision(cap, divisionsMap);
      const isCS = String(capDiv || '').toLowerCase().includes('cleaning');
      const scopeStaff = (allStaff || []).filter((s) => {
        if (!s.is_active) return false;
        const sDiv = resolveEffectiveRosterDivision(s, divisionsMap);
        return isCS
          ? String(sDiv || '').toLowerCase().includes('cleaning')
          : (s.venue === cap.venue && sDiv === capDiv);
      });

      const hasCreatedNextWeek = scopeStaff.some((s) => {
        const sIds = [s.id, s.uuid, s.legacy_code].filter(Boolean).map(String);
        return sIds.some((id) => nextWeekMap[id] && Object.keys(nextWeekMap[id]).length > 0);
      });

      if (!hasCreatedNextWeek) {
        await sendPushNotification({
          staffIds: capIds,
          title: `📅 Jangan Lupa Buat Roster Minggu Depan`,
          body: `Halo ${cap.name}, jangan lupa buat roster untuk minggu depan (${nextMon}) divisi ${capDiv}!`,
          url: '/',
          tag: `captain-next-week-${nextMon}-${cap.id}`
        }).catch(() => {});
        logs[capKey] = new Date().toISOString();
        sentCount++;
      }
    }
  }

  await writeAppSetting(APP_SETTINGS_KEYS.ROSTER_REMINDER_LOGS, logs, 'Deduplicated roster push reminder logs');
  return { ok: true, todayYMD, nowWita: `${String(nowParts.hour).padStart(2, '0')}:${String(nowParts.minute).padStart(2, '0')}`, sentCount };
}
