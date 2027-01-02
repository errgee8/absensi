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

export async function getRosterWeekApprovals() {
  const data = await readAppSetting('roster_week_approvals', {});
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
}

export async function saveRosterWeekApprovals(map) {
  await writeAppSetting('roster_week_approvals', map, 'Weekly roster approval status per division');
  return map;
}

export function getRosterApprovalKey(venue, division) {
  const div = String(division || '').trim();
  if (div.toLowerCase().includes('cleaning')) return 'ALL::Cleaning Service';
  const v = String(venue || '').replace(/\s+/g, '').toLowerCase() === 'luckycat' ? 'LuckyCat' : String(venue || '').trim();
  return `${v}::${div}`;
}

export function getEffectiveWeekDivisionApproval(approvalsMap = {}, weekStart, venue, division) {
  const divKey = getRosterApprovalKey(venue, division);
  const fullKey = `${weekStart}::${divKey}`;
  if (approvalsMap[fullKey]) return approvalsMap[fullKey];
  return { status: 'DRAFT' };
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

export function overlayApprovedLeavesOnRosterWeek(weekData, leaves = [], staffList = [], flexibleStaffIds = []) {
  if (!weekData || !Array.isArray(weekData.dates)) {
    return weekData;
  }
  const hasLeaves = Array.isArray(leaves) && leaves.length > 0;
  const hasFlex = Array.isArray(flexibleStaffIds) && flexibleStaffIds.length > 0;
  if (!hasLeaves && !hasFlex) {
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

  for (const lv of leaves || []) {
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

  // Overlay Flexible 9-Hour Staff (locked across all non-leave days in the week)
  if (hasFlex) {
    const flexIdSet = new Set();
    for (const fid of flexibleStaffIds) {
      const ids = aliasMap.get(String(fid)) || [String(fid)];
      ids.forEach((id) => flexIdSet.add(id));
    }
    for (const sid of flexIdSet) {
      if (!entriesByStaff[sid] || typeof entriesByStaff[sid] !== 'object') {
        entriesByStaff[sid] = {};
      }
      for (const d of weekData.dates) {
        const curCell = entriesByStaff[sid][d.date];
        if (curCell?.lockedByLeave) continue; // Approved Leave takes precedence visually
        entriesByStaff[sid] = {
          ...entriesByStaff[sid],
          [d.date]: {
            staffId: sid,
            date: d.date,
            scheduleId: 'sched_flex_9h',
            shiftNumber: 99,
            label: 'Fleksibel 9 Jam',
            floor: '',
            startTime: 'FLEXIBLE',
            endTime: 'FLEXIBLE (9 Jam)',
            isOff: false,
            lockedByFlexible: true,
            note: 'Jadwal Fleksibel 9 Jam'
          }
        };
      }
    }
  }

  return {
    ...weekData,
    entriesByStaff
  };
}

export function isSplitRosterEntry(entry) {
  if (!entry || entry.isOff) return false;
  return Boolean(
    entry.isSplit ||
    entry.scheduleId === 'cs_split' ||
    String(entry.label || '').toUpperCase().startsWith('SPLIT')
  );
}

export function resolveSplitSessionForTime(entry, splitCfg = {}, isoTime = new Date()) {
  const s1Start = entry?.splitSessions?.[0]?.start || splitCfg?.cs_split_session1_start || splitCfg?.s1Start || '10:00';
  const s1End = entry?.splitSessions?.[0]?.end || splitCfg?.cs_split_session1_end || splitCfg?.s1End || '15:00';
  const s2Start = entry?.splitSessions?.[1]?.start || splitCfg?.cs_split_session2_start || splitCfg?.s2Start || '22:00';
  const s2End = entry?.splitSessions?.[1]?.end || splitCfg?.cs_split_session2_end || splitCfg?.s2End || '03:00';

  let hour = 10;
  try {
    const dt = new Date(isoTime || Date.now());
    const hStr = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Makassar',
      hour: '2-digit',
      hour12: false
    }).format(dt);
    const parsed = parseInt(hStr, 10);
    if (!Number.isNaN(parsed)) hour = parsed === 24 ? 0 : parsed;
  } catch {}

  if (hour >= 17 || hour < 7) {
    return { sessionNumber: 2, startTime: s2Start, endTime: s2End, name: 'SPLIT Sesi 2' };
  }
  return { sessionNumber: 1, startTime: s1Start, endTime: s1End, name: 'SPLIT Sesi 1' };
}

export async function saveRosterEntriesBulk({ weekStart, entries = [], updatedBy = 'Captain', approvedLeaves = [], staffList = [], flexibleStaffIds = [] }) {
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

  const lockedFlexIds = new Set();
  if (Array.isArray(flexibleStaffIds) && flexibleStaffIds.length > 0) {
    for (const st of staffList || []) {
      const keys = [st.id, st.uuid, st.legacy_code].filter(Boolean).map(String);
      if (keys.some((k) => flexibleStaffIds.includes(k))) {
        keys.forEach((k) => lockedFlexIds.add(k));
      }
    }
    flexibleStaffIds.forEach((id) => lockedFlexIds.add(String(id)));
  }

  for (const item of entries) {
    if (!item?.staffId || !item?.date) continue;
    const sid = String(item.staffId);
    const dStr = String(item.date);
    if (lockedLeaveKeys.has(`${sid}:${dStr}`)) continue; // Locked by Manager-approved Cuti/Izin/Sakit
    if (lockedFlexIds.has(sid)) continue; // Locked by Flexible 9-Hour schedule
    const mon = getMondayOfWeekYMD(dStr);
    if (!all[mon] || typeof all[mon] !== 'object') all[mon] = {};
    if (!all[mon][sid] || typeof all[mon][sid] !== 'object') all[mon][sid] = {};
    if (item.isEmpty) {
      delete all[mon][sid][dStr];
      continue;
    }
    const isSplitEntry = !item.isOff && Boolean(item.isSplit || item.scheduleId === 'cs_split' || String(item.label || '').toUpperCase().startsWith('SPLIT'));
    all[mon][sid][dStr] = {
      scheduleId: item.isOff ? null : (item.scheduleId != null ? String(item.scheduleId) : null),
      shiftNumber: item.isOff ? null : (item.shiftNumber != null ? Number(item.shiftNumber) : null),
      label: item.isOff ? 'OFF' : (isSplitEntry ? 'SPLIT' : String(item.label || 'Shift')),
      floor: item.isOff ? '' : String(item.floor || ''),
      startTime: item.isOff ? null : (item.startTime || null),
      endTime: item.isOff ? null : (item.endTime || null),
      isOff: Boolean(item.isOff),
      ...(isSplitEntry ? { isSplit: true, splitSessions: Array.isArray(item.splitSessions) ? item.splitSessions : null } : {}),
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

export async function removeLeaveFromRoster(leaveRecord) {
  if (!leaveRecord || !leaveRecord.staff_id) return;
  const sDate = String(leaveRecord.approved_start_date || leaveRecord.start_date || leaveRecord.date || '').slice(0, 10);
  const eDate = String(leaveRecord.approved_end_date || leaveRecord.end_date || sDate).slice(0, 10);
  if (!sDate) return;

  let targetIds = [String(leaveRecord.staff_id)];
  try {
    const row = db.prepare('SELECT id, uuid FROM staff WHERE id = ? OR uuid = ? LIMIT 1').get(leaveRecord.staff_id, leaveRecord.staff_id);
    if (row) targetIds = Array.from(new Set([String(leaveRecord.staff_id), String(row.id), row.uuid ? String(row.uuid) : null].filter(Boolean)));
    else if (isSupabaseConfigured) {
      const { data: sRow } = await supabase.from('staff').select('id, legacy_code').or(`id.eq.${leaveRecord.staff_id},legacy_code.eq.${leaveRecord.staff_id}`).limit(1).maybeSingle();
      if (sRow) targetIds = Array.from(new Set([String(leaveRecord.staff_id), String(sRow.id), sRow.legacy_code ? String(sRow.legacy_code) : null].filter(Boolean)));
    }
  } catch {}

  const all = await getAllRosterWeeks();
  let changed = false;
  let cur = sDate;
  for (let i = 0; i < 60 && cur <= eDate; i++) {
    const mon = getMondayOfWeekYMD(cur);
    if (all[mon]) {
      for (const sid of targetIds) {
        const cell = all[mon][sid]?.[cur];
        if (cell && (cell.leaveType || cell.lockedByLeave || ['CUTI', 'IZIN', 'SAKIT'].includes(String(cell.label || '').toUpperCase()))) {
          delete all[mon][sid][cur];
          changed = true;
        }
      }
    }
    cur = addDaysYMD(cur, 1);
  }
  if (changed) {
    await writeAppSetting(APP_SETTINGS_KEYS.ROSTER_WEEKLY_DATA, all, 'Weekly staff roster schedules');
  }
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

async function applyApprovedSwapToRoster(reqItem, actorLabel) {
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
    updatedBy: actorLabel,
    entries: bulkEntries
  });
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
  const nowIso = new Date().toISOString();
  const nextStatus = approved ? 'APPROVED' : 'REJECTED_PEER';
  list[idx] = {
    ...reqItem,
    status: nextStatus,
    peerDecision: approved ? 'APPROVED' : 'REJECTED',
    peerRespondedAt: nowIso,
    peerNote: String(note || '').trim() || null,
    ...(approved
      ? {
          reviewedBy: 'ACC Kedua Pihak',
          reviewedAt: nowIso,
          reviewNote: 'Otomatis disetujui setelah kedua pihak sepakat'
        }
      : {})
  };
  await writeAppSetting(APP_SETTINGS_KEYS.SHIFT_SWAP_REQUESTS, list, 'Sudden shift swap requests');
  if (approved) {
    await applyApprovedSwapToRoster(list[idx], `Tukar Shift (${reqItem.requesterName} ⇄ ${reqItem.targetStaffName || 'Rekan'})`);
  }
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

  // If approved, immediately swap BOTH staff's roster entries for that date
  if (nextStatus === 'APPROVED') {
    await applyApprovedSwapToRoster(reqItem, `Tukar Shift ACC ${reviewedBy}`);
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
  schedules = [],
  defaultExpectedDays = 26
}) {
  const eligibleStaff = (staffList || []).filter((st) => !isRosterExcludedStaff(st));
  const schedById = new Map((schedules || []).map((s) => [String(s.id), s]));
  const approvedLeavesByStaffDate = new Map();
  const approvedLeavesByNameDate = new Map();
  for (const lv of leaves || []) {
    const stUpper = String(lv.status || '').toUpperCase();
    if (stUpper !== 'APPROVED' && stUpper !== 'ADJUSTED') continue;
    const typeUpper = String(lv.type || lv.category || 'IZIN').toUpperCase();
    if (typeUpper === 'PULANG_AWAL' || typeUpper === 'TELAT') continue;
    const sDate = String(lv.approved_start_date || lv.start_date || lv.date || '').slice(0, 10);
    const eDate = String(lv.approved_end_date || lv.end_date || sDate).slice(0, 10);
    if (!sDate) continue;
    const leaveMeta = {
      type: lv.type || 'IZIN',
      reviewedBy: lv.reviewed_by || 'Operational Manager',
      reviewedAt: lv.reviewed_at || lv.updated_at || lv.created_at || ''
    };
    const lvKeys = [lv.staff_id, lv.staff_uuid, lv.staff_legacy_code].filter(Boolean).map(String);
    const lvNameKey = String(lv.staff_name || '').trim().toLowerCase();
    let cur = sDate;
    for (let guard = 0; guard < 45 && cur <= eDate; guard++) {
      for (const k of lvKeys) {
        approvedLeavesByStaffDate.set(`${k}:${cur}`, leaveMeta);
      }
      if (lvNameKey) {
        approvedLeavesByNameDate.set(`${lvNameKey}:${cur}`, leaveMeta);
      }
      cur = addDaysYMD(cur, 1);
    }
  }

  const shiftsByStaffDate = new Map();
  const shiftIdsByStaffDate = new Map();
  for (const sh of shifts || []) {
    const d = String(sh.date || '').slice(0, 10);
    if (!d || d < startDate || d > endDate) continue;
    const keys = [sh.staff_id, sh.legacy_code].filter(Boolean).map(String);
    const uniqId = String(sh.id || sh.checkin_time || Math.random());
    for (const k of keys) {
      shiftsByStaffDate.set(`${k}:${d}`, sh);
      if (!shiftIdsByStaffDate.has(`${k}:${d}`)) shiftIdsByStaffDate.set(`${k}:${d}`, new Set());
      shiftIdsByStaffDate.get(`${k}:${d}`).add(uniqId);
    }
  }

  // Enumerate dates in range
  const dates = [];
  let cur = startDate;
  for (let i = 0; i < 45 && cur <= endDate; i++) {
    dates.push(cur);
    cur = addDaysYMD(cur, 1);
  }

  const nowWita = getWitaNowParts();
  const toMins = (hhmm) => {
    const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})/);
    return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null;
  };

  let totalMatched = 0;
  let totalAlpa = 0;
  let totalAnomalies = 0;

  const rows = eligibleStaff.map((st) => {
    const ids = [st.id, st.uuid, st.legacy_code].filter(Boolean).map(String);
    let expectedDays = 0;
    let rosterEntryCount = 0;
    let realDays = 0;
    let offDays = 0;
    let alpaDays = 0;
    let leaveDays = 0;
    let backupDays = 0;
    let diffShiftDays = 0;
    const findings = [];
    const dailyMatrix = {};

    let stCreatedYmd = '';
    if (st.created_at) {
      try {
        const cDt = new Date(st.created_at);
        if (!Number.isNaN(cDt.getTime())) {
          stCreatedYmd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(cDt);
        }
      } catch {}
    }

    for (const d of dates) {
      if (stCreatedYmd && d < stCreatedYmd) {
        dailyMatrix[d] = { status: 'NONE', label: 'Belum Terdaftar', floor: '', startTime: '', note: '' };
        continue;
      }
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

      let leaveMeta = null;
      for (const id of ids) {
        if (approvedLeavesByStaffDate.has(`${id}:${d}`)) {
          leaveMeta = approvedLeavesByStaffDate.get(`${id}:${d}`);
          break;
        }
      }
      if (!leaveMeta && st.name) {
        const nameKey = `${String(st.name).trim().toLowerCase()}:${d}`;
        if (approvedLeavesByNameDate.has(nameKey)) {
          leaveMeta = approvedLeavesByNameDate.get(nameKey);
        }
      }
      const leaveType = leaveMeta?.type || null;

      if (actualShift) realDays++;

      if (!entry) {
        if (leaveType) {
          expectedDays++;
          leaveDays++;
          dailyMatrix[d] = { status: 'IZIN', label: leaveType, floor: '', startTime: '', note: '' };
        } else if (actualShift) {
          dailyMatrix[d] = { status: 'MATCH', label: actualShift.scheduled_start || 'Hadir', floor: '', startTime: actualShift.scheduled_start || '', note: '' };
        } else {
          dailyMatrix[d] = { status: 'NONE', label: '-', floor: '', startTime: '', note: '' };
        }
        continue;
      }

      rosterEntryCount++;

      if (entry.isOff) {
        const isLeaveRoster = Boolean(entry.leaveType) || ['CUTI', 'IZIN', 'SAKIT'].includes(String(entry.label || '').toUpperCase());
        if (isLeaveRoster || leaveType) {
          expectedDays++;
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
        const expFloor = entry.floor || liveSched?.floor || '';
        const expName = liveSched?.name || entry.label || 'Shift';
        const expLabel = `${expFloor ? expFloor + ' • ' : ''}${expName}`;

        if (leaveType) {
          expectedDays++;
          leaveDays++;
          findings.push({
            date: d,
            type: 'IZIN',
            rosterLabel: expLabel,
            actualLabel: leaveType,
            reviewedBy: leaveMeta?.reviewedBy || 'Operational Manager',
            reviewedAt: leaveMeta?.reviewedAt || ''
          });
          dailyMatrix[d] = {
            status: 'IZIN',
            label: leaveType,
            floor: expFloor,
            startTime: expStart,
            endTime: expEnd,
            note: entry.note || '',
            reviewedBy: leaveMeta?.reviewedBy || 'Operational Manager',
            reviewedAt: leaveMeta?.reviewedAt || ''
          };
        } else {
          const expStartMins = toMins(expStart);
          const isFutureOrNotStarted =
            d > nowWita.ymd ||
            (d === nowWita.ymd && expStartMins !== null && nowWita.totalMinutes < expStartMins);

          if (!actualShift && isFutureOrNotStarted) {
            dailyMatrix[d] = {
              status: 'NONE',
              label: `${expName}${expStart ? ` (${expStart})` : ''}`,
              floor: expFloor,
              startTime: expStart,
              endTime: expEnd,
              note: entry.note || ''
            };
            continue;
          }

          expectedDays++;
          if (isSplitRosterEntry(entry)) {
            let dayShiftCount = 0;
            for (const ak of ids) {
              const set = shiftIdsByStaffDate.get(`${ak}:${d}`);
              if (set && set.size > dayShiftCount) dayShiftCount = set.size;
            }
            if (dayShiftCount === 0) {
              alpaDays++;
              totalAlpa++;
              findings.push({
                date: d,
                type: 'ALPA',
                rosterLabel: 'SPLIT (2x Masuk)',
                actualLabel: 'Tidak Hadir'
              });
              dailyMatrix[d] = { status: 'ALPA', label: 'SPLIT', isSplit: true, splitSessions: entry.splitSessions || null, floor: expFloor, startTime: expStart, endTime: expEnd, note: entry.note || '' };
            } else if (dayShiftCount === 1) {
              diffShiftDays++;
              totalAnomalies++;
              findings.push({
                date: d,
                type: 'BEDA_SHIFT',
                rosterLabel: 'SPLIT (2 Sesi)',
                actualLabel: 'Baru 1/2 Sesi'
              });
              dailyMatrix[d] = { status: 'BEDA_SHIFT', label: 'SPLIT (1/2)', isSplit: true, splitSessions: entry.splitSessions || null, actualStart: '1/2 Sesi', floor: expFloor, startTime: expStart, endTime: expEnd, note: entry.note || '' };
            } else {
              dailyMatrix[d] = { status: 'MATCH', label: 'SPLIT (2/2)', isSplit: true, splitSessions: entry.splitSessions || null, floor: expFloor, startTime: expStart, endTime: expEnd, note: entry.note || '' };
            }
          } else if (!actualShift) {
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

    const fallbackExpected = Math.max(1, Math.round(Number(defaultExpectedDays) || 26));
    const effectiveExpectedDays =
      dates.length >= 25 && (rosterEntryCount <= 5 || expectedDays === 0)
        ? fallbackExpected
        : expectedDays;

    if (effectiveExpectedDays > 0 && alpaDays === 0 && backupDays === 0 && diffShiftDays === 0) {
      totalMatched++;
    }

    return {
      staffId: st.id,
      name: st.name,
      venue: st.venue,
      division: st.division,
      role: st.role,
      expectedDays: effectiveExpectedDays,
      rosterEntryCount,
      realDays,
      offDays,
      alpaDays,
      leaveDays,
      unpaidLeaveDays: Math.max(0, effectiveExpectedDays - realDays),
      extraOffDays: Math.max(0, realDays - effectiveExpectedDays),
      backupDays,
      diffShiftDays,
      diffDays: realDays - effectiveExpectedDays,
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

  // 4. Roster Reminders per Captain (This Week Missing Roster + Thu-Sun Next Week Reminder)
  if (nowParts.hour >= 10 && nowParts.hour <= 21 && captains.length > 0) {
    const nextMon = addDaysYMD(mon, 7);
    const nextWeekMap = allWeeks[nextMon] || {};
    const divisionsMap = await getRosterDivisionsMap().catch(() => ({}));
    const captainSet = new Set(captains.map(String));
    const isNextWeekWindow = ['Thu', 'Fri', 'Sat', 'Sun'].includes(nowParts.weekday);

    for (const cap of allStaff || []) {
      if (!cap.is_active) continue;
      const capIds = [cap.id, cap.uuid, cap.legacy_code].filter(Boolean).map(String);
      if (!capIds.some((id) => captainSet.has(id))) continue;

      const capDiv = resolveEffectiveRosterDivision(cap, divisionsMap);
      const isCS = String(capDiv || '').toLowerCase().includes('cleaning');
      const isLCServerCap = String(cap.venue || '').replace(/\s+/g, '').toLowerCase() === 'luckycat' && String(capDiv || '').trim().toLowerCase() === 'server';
      const scopeStaff = (allStaff || []).filter((s) => {
        if (!s.is_active) return false;
        const sDiv = resolveEffectiveRosterDivision(s, divisionsMap);
        if (isCS) return String(sDiv || '').toLowerCase().includes('cleaning');
        if (isLCServerCap) return s.venue === cap.venue && (sDiv === 'Server' || sDiv === 'Cashier');
        return s.venue === cap.venue && sDiv === capDiv;
      });

      // 4a. Current-week missing roster alert (every day 10:00-21:00 WITA until created)
      const thisWeekKey = `${todayYMD}:CAPTAIN_THIS_WEEK:${cap.id}`;
      if (!logs[thisWeekKey]) {
        const hasCreatedThisWeek = scopeStaff.some((s) => {
          const sIds = [s.id, s.uuid, s.legacy_code].filter(Boolean).map(String);
          return sIds.some((id) => weekMap[id] && Object.keys(weekMap[id]).length > 0);
        });
        if (!hasCreatedThisWeek && scopeStaff.length > 0) {
          await sendPushNotification({
            staffIds: capIds,
            title: `🚨 Roster Minggu Ini Belum Dibuat!`,
            body: `Halo ${cap.name}, divisi ${capDiv} (${cap.venue}) belum memiliki jadwal roster untuk minggu ini (${mon}). Segera isi sekarang!`,
            url: '/',
            tag: `captain-this-week-${mon}-${cap.id}`
          }).catch(() => {});
          logs[thisWeekKey] = new Date().toISOString();
          sentCount++;
        }
      }

      // 4b. Thu - Sun Next-Week Roster Reminder
      const capKey = `${todayYMD}:CAPTAIN_NEXT_WEEK:${cap.id}`;
      if (isNextWeekWindow && !logs[capKey]) {
        const hasCreatedNextWeek = scopeStaff.some((s) => {
          const sIds = [s.id, s.uuid, s.legacy_code].filter(Boolean).map(String);
          return sIds.some((id) => nextWeekMap[id] && Object.keys(nextWeekMap[id]).length > 0);
        });

        if (!hasCreatedNextWeek && scopeStaff.length > 0) {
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
  }

  await writeAppSetting(APP_SETTINGS_KEYS.ROSTER_REMINDER_LOGS, logs, 'Deduplicated roster push reminder logs');
  return { ok: true, todayYMD, nowWita: `${String(nowParts.hour).padStart(2, '0')}:${String(nowParts.minute).padStart(2, '0')}`, sentCount };
}

function getMonthDateBounds(monthKey) {
  const [y, m] = String(monthKey || '2026-12').split('-').map((n) => parseInt(n, 10));
  const start = `${y}-${String(m).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  const prevD = new Date(Date.UTC(y, m - 2, 1));
  const prevKey = `${prevD.getUTCFullYear()}-${String(prevD.getUTCMonth() + 1).padStart(2, '0')}`;
  const prevLastDay = new Date(Date.UTC(prevD.getUTCFullYear(), prevD.getUTCMonth() + 1, 0)).getUTCDate();
  return {
    curStart: start,
    curEnd: end,
    prevKey,
    prevStart: `${prevKey}-01`,
    prevEnd: `${prevKey}-${String(prevLastDay).padStart(2, '0')}`
  };
}

function classifyReasonCategory(text) {
  const t = String(text || '').toLowerCase();
  if (!t.trim()) return 'Lainnya / Tanpa Keterangan';
  if (t.includes('sakit') || t.includes('demam') || t.includes('dokter') || t.includes('obat') || t.includes('klinik') || t.includes('sehat')) return 'Sakit / Kesehatan';
  if (t.includes('keluarga') || t.includes('acara') || t.includes('ortu') || t.includes('anak') || t.includes('upacara') || t.includes('nikah') || t.includes('duka')) return 'Urusan Keluarga / Adat';
  if (t.includes('hujan') || t.includes('macet') || t.includes('banjir') || t.includes('jalan') || t.includes('traff')) return 'Cuaca / Macet';
  if (t.includes('ban') || t.includes('motor') || t.includes('mobil') || t.includes('bensin') || t.includes('bengkel') || t.includes('mogok')) return 'Kendaraan Bermasalah';
  return 'Keperluan Pribadi Lainnya';
}

function parseShiftFlags(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try { const p = JSON.parse(raw); return Array.isArray(p) ? p : []; } catch { return []; }
  }
  return [];
}

function parseShiftNotesObj(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try { const p = JSON.parse(raw); return p && typeof p === 'object' ? p : {}; } catch { return {}; }
  }
  return {};
}

export function computeExecutiveAnalytics({
  monthKey,
  venueFilter = 'ALL',
  staffList = [],
  shiftsAll = [],
  breakLogs = [],
  leaves = [],
  pointsList = [],
  overtimeLogs = [],
  allWeeks = {},
  schedules = [],
  swaps = [],
  toiletInspections = []
}) {
  const { curStart, curEnd, prevKey, prevStart, prevEnd } = getMonthDateBounds(monthKey);
  const todayYMD = getWitaNowParts().ymd;
  const yesterdayYMD = addDaysYMD(todayYMD, -1);
  const auditEnd = curEnd < yesterdayYMD ? curEnd : yesterdayYMD;

  const isMockName = (nm) => {
    const low = String(nm || '').trim().toLowerCase();
    return low === 'testt' || low.startsWith('test ') || low === 'test';
  };

  const formatWitaHM = (iso) => {
    if (!iso) return '-';
    try {
      return new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Makassar',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(new Date(iso));
    } catch {
      return '-';
    }
  };

  const round1 = (v) => Math.round((Number(v) || 0) * 10) / 10;

  const filteredStaff = (staffList || []).filter((s) => {
    if (!s.is_active) return false;
    if (isMockName(s.name)) return false;
    if (venueFilter !== 'ALL' && s.venue !== venueFilter) return false;
    return true;
  });

  const staffById = new Map();
  for (const s of filteredStaff) {
    [s.id, s.uuid, s.legacy_code].filter(Boolean).forEach((k) => staffById.set(String(k), s));
  }

  const inVenueShifts = (shiftsAll || []).filter((sh) => staffById.has(String(sh.staff_id)));
  const curShifts = inVenueShifts.filter((sh) => {
    const d = String(sh.date || sh.shift_date || '').slice(0, 10);
    return d >= curStart && d <= curEnd;
  });
  const prevShifts = inVenueShifts.filter((sh) => {
    const d = String(sh.date || sh.shift_date || '').slice(0, 10);
    return d >= prevStart && d <= prevEnd;
  });

  // Deduplicate & index real break_logs by attendance_id
  const breaksByAttendance = new Map();
  const seenBreakIds = new Set();
  for (const bl of breakLogs || []) {
    if (!bl || !bl.attendance_id) continue;
    const bid = String(bl.id || `${bl.attendance_id}:${bl.break_start || bl.break_start_time}`);
    if (seenBreakIds.has(bid)) continue;
    seenBreakIds.add(bid);
    const aid = String(bl.attendance_id);
    if (!breaksByAttendance.has(aid)) breaksByAttendance.set(aid, []);
    breaksByAttendance.get(aid).push(bl);
  }

  const resolveBreakStatsForShifts = (list) => {
    let totalLogs = 0;
    let completed = 0;
    let open = 0;
    let overCount = 0;
    let totalExcessMins = 0;
    let totalDurMins = 0;
    let jpPolicyViolations = 0;
    const violatorsMap = new Map();
    const samples = [];

    for (const sh of list) {
      const st = staffById.get(String(sh.staff_id));
      const isJpVenue = String(st?.venue || '').toLowerCase().includes('jp');
      const linked = breaksByAttendance.get(String(sh.id)) || [];
      const notes = parseShiftNotesObj(sh.notes);
      const flags = parseShiftFlags(sh.flags);
      const shiftDate = String(sh.date || sh.shift_date || '').slice(0, 10);

      if (linked.length > 0) {
        for (const bl of linked) {
          totalLogs++;
          if (isJpVenue) jpPolicyViolations++;
          const bStart = bl.break_start || bl.break_start_time || null;
          const bEnd = bl.break_end || bl.break_end_time || null;
          const allowed = Number(bl.allowed_minutes) > 0 ? Number(bl.allowed_minutes) : 60;
          if (!bEnd) {
            open++;
            continue;
          }
          let dur = Number(bl.duration_minutes || 0);
          if (dur <= 0 && bStart && bEnd) {
            const bs = Date.parse(bStart);
            const be = Date.parse(bEnd);
            if (Number.isFinite(bs) && Number.isFinite(be) && be > bs) {
              dur = Math.round((be - bs) / 60000);
            }
          }
          if (dur < 0) dur = 0;
          completed++;
          totalDurMins += dur;

          const excess = Number(bl.excess_minutes) > 0
            ? Number(bl.excess_minutes)
            : Math.max(0, dur - allowed);
          const isOver = dur > allowed || excess > 0;

          const vKey = String(st?.id || sh.staff_id);
          if (!violatorsMap.has(vKey)) {
            violatorsMap.set(vKey, {
              staffId: st?.id || sh.staff_id,
              name: st?.name || String(sh.staff_id),
              venue: st?.venue || '-',
              division: st?.roster_division || st?.division || '-',
              totalBreaks: 0,
              overCount: 0,
              totalExcessMins: 0,
              totalDurMins: 0,
              maxDurMins: 0,
              dates: []
            });
          }
          const agg = violatorsMap.get(vKey);
          agg.totalBreaks++;
          agg.totalDurMins += dur;
          if (dur > agg.maxDurMins) agg.maxDurMins = dur;

          if (isOver) {
            overCount++;
            totalExcessMins += excess;
            agg.overCount++;
            agg.totalExcessMins += excess;
            if (agg.dates.length < 5) agg.dates.push(shiftDate);
            samples.push({
              date: shiftDate,
              staffId: st?.id || sh.staff_id,
              name: st?.name || String(sh.staff_id),
              venue: st?.venue || '-',
              division: st?.roster_division || st?.division || '-',
              startWita: formatWitaHM(bStart),
              endWita: formatWitaHM(bEnd),
              durMins: dur,
              allowedMins: allowed,
              excessMins: excess
            });
          }
        }
      } else {
        // Fallback if legacy break info sits in notes/flags only
        let dur = Number(notes.break_duration_minutes ?? sh.break_duration_minutes ?? 0);
        const bStart = notes.break_start_time || sh.break_start_time || null;
        const bEnd = notes.break_end_time || sh.break_end_time || null;
        if (dur <= 0 && bStart && bEnd) {
          const bs = Date.parse(bStart);
          const be = Date.parse(bEnd);
          if (Number.isFinite(bs) && Number.isFinite(be) && be > bs) {
            dur = Math.round((be - bs) / 60000);
          }
        }
        const hasBreakFlag = flags.some((f) => {
          const fl = String(f).toLowerCase();
          return fl.includes('break exceeded') || fl.includes('break past allowed') || fl.includes('break_over') || fl.includes('overbreak') || fl.includes('late_break') || fl.includes('over break');
        });
        if (dur > 0 || hasBreakFlag) {
          totalLogs++;
          completed++;
          if (isJpVenue) jpPolicyViolations++;
          totalDurMins += dur;
          if (dur > 60 || hasBreakFlag) {
            overCount++;
            totalExcessMins += Math.max(0, dur - 60);
          }
        }
      }
    }

    const compliancePct = completed > 0
      ? round1(((completed - overCount) / completed) * 100)
      : null;
    const avgDurMins = completed > 0 ? round1(totalDurMins / completed) : null;

    const topBreakViolators = Array.from(violatorsMap.values())
      .filter((v) => v.overCount > 0)
      .map((v) => ({
        ...v,
        avgDurMins: v.totalBreaks > 0 ? round1(v.totalDurMins / v.totalBreaks) : 0
      }))
      .sort((a, b) => b.totalExcessMins - a.totalExcessMins || b.overCount - a.overCount)
      .slice(0, 10);

    const breakLogSamples = samples
      .sort((a, b) => b.excessMins - a.excessMins || b.date.localeCompare(a.date))
      .slice(0, 12);

    return {
      totalLogs,
      completed,
      open,
      overCount,
      totalExcessMins,
      avgDurMins,
      compliancePct,
      jpPolicyViolations,
      topBreakViolators,
      breakLogSamples
    };
  };

  const computeShiftMetrics = (list) => {
    let total = 0;
    let onTime = 0;
    let excusedLateCount = 0;
    let partialLateCount = 0;
    let unexcusedLateCount = 0;
    let lateMins = 0;
    let borderlineLate = 0;
    let earlyCheckoutUnapproved = 0;
    let missingCheckoutCount = 0;
    let outsideGeofenceCount = 0;
    let gpsImpreciseCount = 0;
    let inOutOk = 0;
    const uniqueDates = new Set();

    for (const sh of list) {
      total++;
      const d = String(sh.date || sh.shift_date || '').slice(0, 10);
      if (d) uniqueDates.add(d);
      const flags = parseShiftFlags(sh.flags);
      const notes = parseShiftNotesObj(sh.notes);
      const lateStatusUpper = String(notes.late_status || notes.late_review_status || sh.late_status || '').toUpperCase();

      const hasLateFlag = flags.some((f) => {
        const fl = String(f).toLowerCase();
        return fl.includes('flag_late_checkin') || fl.includes('late check-in') || fl.includes('flag_late_partial');
      });
      const isFullyExcused =
        flags.includes('FLAG_LATE_EXCUSED') ||
        ['APPROVED', 'CLEARED_BY_MANAGER', 'WAIVED', 'EXCUSED'].includes(lateStatusUpper) ||
        Boolean(notes.late_waived);
      const isPartial =
        !isFullyExcused &&
        (lateStatusUpper === 'PARTIAL_APPROVED' || flags.includes('FLAG_LATE_PARTIAL'));

      const lm = Number(
        notes.late_remaining_minutes ??
        (isFullyExcused ? 0 : (notes.late_minutes ?? notes.late_original_minutes ?? sh.late_minutes ?? 0))
      );

      let isCountedLate = false;
      if (isFullyExcused) {
        excusedLateCount++;
        onTime++;
      } else if (isPartial) {
        partialLateCount++;
        if (lm > 0) {
          isCountedLate = true;
          unexcusedLateCount++;
          lateMins += lm;
          if (lm <= 15) borderlineLate++;
        } else {
          onTime++;
        }
      } else if (hasLateFlag || lm > 0) {
        isCountedLate = true;
        unexcusedLateCount++;
        lateMins += Math.max(0, lm);
        if (lm > 0 && lm <= 15) borderlineLate++;
      } else {
        onTime++;
      }

      const earlyOut =
        flags.includes('FLAG_EARLY_CHECKOUT') &&
        !flags.includes('FLAG_EARLY_CHECKOUT_APPROVED') &&
        !flags.includes('FLAG_EARLY_CHECKOUT_AUTHORIZED');
      const missingOut = flags.includes('FLAG_MISSING_CHECKOUT');
      if (earlyOut) earlyCheckoutUnapproved++;
      if (missingOut) missingCheckoutCount++;
      if (flags.includes('FLAG_OUTSIDE_GEOFENCE')) outsideGeofenceCount++;
      if (flags.some((f) => String(f).includes('FLAG_GPS_IMPRECISE'))) gpsImpreciseCount++;

      if (!isCountedLate && !earlyOut && !missingOut) inOutOk++;
    }

    const breakAudit = resolveBreakStatsForShifts(list);

    return {
      total,
      activeDays: uniqueDates.size,
      onTime,
      excusedLateCount,
      partialLateCount,
      lateCount: unexcusedLateCount,
      lateMins,
      borderlineLate,
      earlyCheckoutUnapproved,
      missingCheckoutCount,
      outsideGeofenceCount,
      gpsImpreciseCount,
      onTimePct: total > 0 ? round1((onTime / total) * 100) : 0,
      inOutPct: total > 0 ? round1((inOutOk / total) * 100) : 0,
      missingOutPct: total > 0 ? round1((missingCheckoutCount / total) * 100) : 0,
      outsideGeoPct: total > 0 ? round1((outsideGeofenceCount / total) * 100) : 0,
      breakPct: breakAudit.compliancePct,
      breakAudit
    };
  };

  const curM = computeShiftMetrics(curShifts);
  const prevM = computeShiftMetrics(prevShifts);

  // Roster Auto-Audit for completed days in current month (exclude today so unstarted shifts are never marked ALPA)
  const rosterAudit = auditEnd >= curStart
    ? computeRosterAudit({
        startDate: curStart,
        endDate: auditEnd,
        staffList: filteredStaff,
        shifts: curShifts.map((s) => ({ ...s, date: s.date || s.shift_date })),
        leaves,
        allWeeks,
        schedules
      })
    : { rows: [] };
  const totalExpected = rosterAudit.rows.reduce((acc, r) => acc + r.expectedDays, 0);
  const totalReal = rosterAudit.rows.reduce((acc, r) => acc + r.realDays, 0);
  const totalAlpa = rosterAudit.rows.reduce((acc, r) => acc + r.alpaDays, 0);
  const attendancePct = totalExpected > 0 ? Math.min(100, round1((totalReal / totalExpected) * 100)) : curM.onTimePct;

  // Week-over-Week 4-week lateness trend
  const weeklyLate = [];
  for (let w = 3; w >= 0; w--) {
    const wEnd = addDaysYMD(todayYMD, -w * 7);
    const wStart = addDaysYMD(wEnd, -6);
    const wShifts = inVenueShifts.filter((sh) => {
      const d = String(sh.date || sh.shift_date || '').slice(0, 10);
      return d >= wStart && d <= wEnd;
    });
    const wm = computeShiftMetrics(wShifts);
    weeklyLate.push({
      label: w === 0 ? 'Minggu Ini' : w === 1 ? 'Minggu Lalu' : `${w} Mgg Lalu`,
      range: `${wStart.slice(5)}..${wEnd.slice(5)}`,
      cnt: wm.lateCount,
      mins: wm.lateMins,
      breakOver: wm.breakAudit.overCount,
      best: false
    });
  }
  const curWk = weeklyLate[3]?.cnt ?? 0;
  const prevWk = weeklyLate[2]?.cnt ?? 0;
  const wowPct = prevWk > 0 ? Math.round(((curWk - prevWk) / prevWk) * 100) : (curWk === 0 ? 0 : 100);
  if (weeklyLate[3]) weeklyLate[3].best = curWk <= prevWk;

  // Points Month-over-Month
  let curPosPts = 0, curNegPts = 0, prevPosPts = 0, prevNegPts = 0;
  const staffPointsAgg = new Map();
  for (const pt of pointsList || []) {
    const ptStatus = String(pt.status || '').toUpperCase();
    if (ptStatus === 'REJECTED' || ptStatus === 'DELETED' || ptStatus === 'CANCELLED') continue;
    const ptStaffKey = String(pt.staff_id || pt.staff_uuid || '');
    if (!staffById.has(ptStaffKey)) continue;
    const d = String(pt.point_date || pt.date || pt.created_at || '').slice(0, 10);
    const rawVal = Number(pt.points ?? pt.amount ?? 0);
    const ptType = String(pt.point_type || pt.type || '').toUpperCase();
    const isMinusType = ptType.includes('MINUS') || ptType.includes('DEDUCT') || ptType.includes('PENALT') || ptType.includes('NEG') || ptType.includes('VIOLAT');
    const val = rawVal > 0 && isMinusType ? -rawVal : rawVal;
    if (d >= curStart && d <= curEnd) {
      if (val >= 0) curPosPts += val;
      else curNegPts += val;
      const cur = staffPointsAgg.get(ptStaffKey) || { pos: 0, neg: 0 };
      if (val >= 0) cur.pos += val;
      else cur.neg += val;
      staffPointsAgg.set(ptStaffKey, cur);
    } else if (d >= prevStart && d <= prevEnd) {
      if (val >= 0) prevPosPts += val;
      else prevNegPts += val;
    }
  }

  // Overtime Month-over-Month (only APPROVED / PARTIAL)
  let curOtMins = 0, prevOtMins = 0;
  const otByDiv = new Map();
  for (const ot of overtimeLogs || []) {
    const st = staffById.get(String(ot.staff_id));
    if (!st) continue;
    const stOt = String(ot.status || '').toUpperCase();
    if (stOt !== 'APPROVED' && stOt !== 'PARTIAL') continue;
    const d = String(ot.overtime_date || ot.date || '').slice(0, 10);
    const mins = Number(ot.approved_minutes ?? ot.duration_minutes ?? 0);
    if (d >= curStart && d <= curEnd) {
      curOtMins += mins;
      const div = st.division || 'Lainnya';
      otByDiv.set(div, (otByDiv.get(div) || 0) + mins);
    } else if (d >= prevStart && d <= prevEnd) {
      prevOtMins += mins;
    }
  }

  // Day-of-Week Leave & Alpa + Top Reasons
  const dowLabels = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const dowCounts = [0, 0, 0, 0, 0, 0, 0];
  const reasonCounts = new Map();
  const weekendLeaveByStaff = new Map();
  let curLeaveDays = 0;

  const leaveCutoff = curEnd < todayYMD ? curEnd : todayYMD;
  let scheduledFutureLeaveDays = 0;

  for (const lv of leaves || []) {
    const st = staffById.get(String(lv.staff_id));
    if (!st) continue;
    const lvStatus = String(lv.status || '').toUpperCase();
    if (lvStatus !== 'APPROVED' && lvStatus !== 'ADJUSTED') continue;
    const lvCat = String(lv.category || lv.type || '').toUpperCase();
    if (lvCat === 'IZIN_PULANG_AWAL' || lvCat === 'EARLY_DEPARTURE') continue;
    const sDate = String(lv.approved_start_date || lv.start_date || lv.date || '').slice(0, 10);
    const eDate = String(lv.approved_end_date || lv.end_date || sDate).slice(0, 10);
    if (!sDate || sDate > curEnd || eDate < curStart) continue;

    let c = sDate < curStart ? curStart : sDate;
    const endLoop = eDate > curEnd ? curEnd : eDate;
    let countedInElapsed = false;
    for (let i = 0; i < 31 && c <= endLoop; i++) {
      if (c <= leaveCutoff) {
        curLeaveDays++;
        countedInElapsed = true;
        const dow = new Date(`${c}T12:00:00Z`).getUTCDay();
        dowCounts[dow]++;
        if (dow === 5 || dow === 6 || dow === 0) {
          weekendLeaveByStaff.set(st.name, (weekendLeaveByStaff.get(st.name) || 0) + 1);
        }
      } else {
        scheduledFutureLeaveDays++;
      }
      c = addDaysYMD(c, 1);
    }
    if (countedInElapsed) {
      const cat = classifyReasonCategory(lv.reason || lv.category);
      reasonCounts.set(cat, (reasonCounts.get(cat) || 0) + 1);
    }
  }

  for (const r of rosterAudit.rows) {
    for (const f of r.findings || []) {
      if (f.type === 'ALPA') {
        const dow = new Date(`${f.date}T12:00:00Z`).getUTCDay();
        dowCounts[dow]++;
      }
    }
  }
  for (const sh of curShifts) {
    const notes = parseShiftNotesObj(sh.notes);
    if (notes.late_reason) {
      const cat = classifyReasonCategory(notes.late_reason);
      reasonCounts.set(cat, (reasonCounts.get(cat) || 0) + 1);
    }
  }

  const dayOrder = [1, 2, 3, 4, 5, 6, 0];
  const maxDow = Math.max(...dowCounts, 1);
  const daysDistribution = dayOrder.map((idx) => ({
    d: dowLabels[idx],
    n: dowCounts[idx],
    peak: dowCounts[idx] > 0 && dowCounts[idx] === maxDow
  }));
  const peakDayObj = daysDistribution.reduce((a, b) => (b.n > a.n ? b : a), { d: '-', n: 0 });

  const totalReasons = Array.from(reasonCounts.values()).reduce((a, b) => a + b, 0) || 1;
  const topReasons = Array.from(reasonCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([label, cnt]) => ({
      label,
      cnt,
      pct: Math.round((cnt / totalReasons) * 100)
    }));

  // Per-staff risk score, bonus score, divisions & red flags (NOW includes break violations & missing checkouts!)
  const breakByStaffId = new Map();
  for (const v of curM.breakAudit.topBreakViolators) {
    breakByStaffId.set(String(v.staffId), v);
  }
  // Full map across all breaks, not just top 10
  const allBreakByStaff = new Map();
  for (const sh of curShifts) {
    const st = staffById.get(String(sh.staff_id));
    if (!st) continue;
    const key = String(st.id);
    const linked = breaksByAttendance.get(String(sh.id)) || [];
    for (const bl of linked) {
      const bEnd = bl.break_end || bl.break_end_time;
      if (!bEnd) continue;
      const bStart = bl.break_start || bl.break_start_time;
      const allowed = Number(bl.allowed_minutes) > 0 ? Number(bl.allowed_minutes) : 60;
      let dur = Number(bl.duration_minutes || 0);
      if (dur <= 0 && bStart && bEnd) dur = Math.round((Date.parse(bEnd) - Date.parse(bStart)) / 60000);
      const excess = Number(bl.excess_minutes) > 0 ? Number(bl.excess_minutes) : Math.max(0, dur - allowed);
      if (dur > allowed || excess > 0) {
        const cur = allBreakByStaff.get(key) || { overCount: 0, excessMins: 0 };
        cur.overCount++;
        cur.excessMins += excess;
        allBreakByStaff.set(key, cur);
      }
    }
  }

  const staffScores = filteredStaff
    .filter((s) => !isRosterExcludedStaff(s))
    .map((st) => {
      const ids = [st.id, st.uuid, st.legacy_code].filter(Boolean).map(String);
      const myShifts = curShifts.filter((sh) => ids.includes(String(sh.staff_id)));
      const sm = computeShiftMetrics(myShifts);
      const auditRow = rosterAudit.rows.find((r) => ids.includes(String(r.staffId)));
      const alpa = auditRow?.alpaDays || 0;
      const backup = auditRow?.backupDays || 0;
      const brk = allBreakByStaff.get(String(st.id)) || { overCount: 0, excessMins: 0 };
      const pts = ids.reduce((acc, id) => {
        const p = staffPointsAgg.get(id);
        return p ? { pos: acc.pos + p.pos, neg: acc.neg + p.neg } : acc;
      }, { pos: 0, neg: 0 });
      const mySwaps = (swaps || []).filter(
        (sw) => ids.includes(String(sw.requesterId)) && String(sw.date || '').slice(0, 7) === monthKey
      ).length;

      const riskScore =
        sm.lateCount * 12 +
        Math.round(sm.lateMins / 5) +
        alpa * 25 +
        brk.overCount * 8 +
        Math.round(brk.excessMins / 10) +
        sm.missingCheckoutCount * 5 +
        Math.abs(pts.neg) * 2 +
        mySwaps * 4;
      const bonusScore =
        sm.onTime * 4 +
        backup * 15 +
        pts.pos * 2 -
        sm.lateCount * 10 -
        alpa * 20 -
        brk.overCount * 6 -
        sm.missingCheckoutCount * 3;

      return {
        staffId: st.id,
        name: st.name,
        venue: st.venue,
        division: st.roster_division || st.division,
        lateCount: sm.lateCount,
        lateMins: sm.lateMins,
        excusedLateCount: sm.excusedLateCount,
        borderlineLate: sm.borderlineLate,
        onTime: sm.onTime,
        totalShifts: sm.total,
        breakOverCount: brk.overCount,
        breakExcessMins: brk.excessMins,
        missingCheckoutCount: sm.missingCheckoutCount,
        outsideGeofenceCount: sm.outsideGeofenceCount,
        alpa,
        backup,
        posPts: pts.pos,
        negPts: pts.neg,
        swapsCount: mySwaps,
        riskScore,
        bonusScore
      };
    });

  const topRisks = [...staffScores]
    .filter((s) => s.riskScore > 0)
    .sort((a, b) => b.riskScore - a.riskScore)
    .slice(0, 8);

  const topBonusCandidates = [...staffScores]
    .filter((s) => s.totalShifts > 0)
    .sort((a, b) => b.bonusScore - a.bonusScore)
    .slice(0, 5);

  const topEvalCandidates = [...staffScores]
    .filter((s) => s.riskScore > 0)
    .sort((a, b) => b.riskScore - a.riskScore)
    .slice(0, 5);

  // Division compliance (with break compliance & missing checkout!)
  const divMap = new Map();
  for (const s of staffScores) {
    if (isMockName(s.name)) continue;
    const key = `${s.division} (${(s.venue || '').toLowerCase().includes('jp') ? 'JP' : 'LC'})`;
    const cur = divMap.get(key) || {
      div: key,
      total: 0,
      onTime: 0,
      lateCount: 0,
      breakOverCount: 0,
      breakExcessMins: 0,
      missingCheckoutCount: 0,
      staffCount: 0,
      lateStaffCount: 0,
      bestHero: null
    };
    cur.staffCount += 1;
    if (s.lateCount > 0) cur.lateStaffCount += 1;
    cur.total += s.totalShifts;
    cur.onTime += s.onTime;
    cur.lateCount += s.lateCount;
    cur.breakOverCount += s.breakOverCount;
    cur.breakExcessMins += s.breakExcessMins;
    cur.missingCheckoutCount += s.missingCheckoutCount;
    if (s.totalShifts > 0 && (!cur.bestHero || s.bonusScore > cur.bestHero.bonusScore)) {
      cur.bestHero = s;
    }
    divMap.set(key, cur);
  }
  const divisions = Array.from(divMap.values())
    .map((dv) => ({
      div: dv.div,
      staffCount: dv.staffCount,
      lateStaffCount: dv.lateStaffCount,
      totalShifts: dv.total,
      lateCount: dv.lateCount,
      breakOverCount: dv.breakOverCount,
      breakExcessMins: dv.breakExcessMins,
      missingCheckoutCount: dv.missingCheckoutCount,
      pct: dv.total > 0 ? round1((dv.onTime / dv.total) * 100) : 100,
      hero: dv.bestHero
        ? `${dv.bestHero.name} (${dv.bestHero.backup > 0 ? `${dv.bestHero.backup}x Backup` : `${dv.bestHero.lateCount}x Telat`})`
        : '-'
    }))
    .sort((a, b) => b.pct - a.pct);

  // Floor Stability (Lt 1 vs Lt 3 LuckyCat)
  const floorStats = { lt1Sched: 0, lt1Swap: 0, lt3Sched: 0, lt3Swap: 0 };
  for (const r of rosterAudit.rows) {
    for (const cell of Object.values(r.dailyMatrix || {})) {
      const fl = String(cell?.floor || '');
      if (fl.includes('1')) floorStats.lt1Sched++;
      else if (fl.includes('3')) floorStats.lt3Sched++;
    }
  }
  for (const sw of swaps || []) {
    if (String(sw.date || '').slice(0, 7) !== monthKey) continue;
    if (String(sw.fromFloor || '').includes('1')) floorStats.lt1Swap++;
    else if (String(sw.fromFloor || '').includes('3')) floorStats.lt3Swap++;
  }

  // Smart Red Flags
  const redFlags = [];
  for (const v of curM.breakAudit.topBreakViolators) {
    if (v.overCount >= 3 || v.totalExcessMins >= 60) {
      redFlags.push({
        type: 'BREAK_REPEAT',
        severity: v.totalExcessMins >= 90 ? 'HIGH' : 'MEDIUM',
        title: `${v.name}: ${v.overCount}x break melebihi batas (+${v.totalExcessMins} mnt total, max ${v.maxDurMins}m)`
      });
    }
  }
  for (const [name, cnt] of weekendLeaveByStaff.entries()) {
    if (cnt >= 2) redFlags.push({ type: 'WEEKEND_LEAVE', severity: 'MEDIUM', title: `${name}: ${cnt} hari izin/cuti di akhir pekan (Jum–Min)` });
  }
  for (const s of staffScores) {
    if (s.missingCheckoutCount >= 3) redFlags.push({ type: 'MISSING_CHECKOUT', severity: 'HIGH', title: `${s.name}: ${s.missingCheckoutCount}x lupa check-out bulan ini` });
    if (s.swapsCount >= 2) redFlags.push({ type: 'FREQUENT_SWAP', severity: 'MEDIUM', title: `${s.name}: ${s.swapsCount}x mengajukan tukar shift bulan ini` });
    if (s.borderlineLate >= 2) redFlags.push({ type: 'BORDERLINE_LATE', severity: 'LOW', title: `${s.name}: ${s.borderlineLate}x telat tipis (1–15 mnt setelah grace period)` });
  }

  // Toilet QR v2 summary (from app_settings.toilet_inspections_v2)
  const curToilets = (toiletInspections || []).filter((t) => {
    const d = String(t.created_at || t.inspected_at || '').slice(0, 10);
    return d >= curStart && d <= curEnd;
  });
  const prevToilets = (toiletInspections || []).filter((t) => {
    const d = String(t.created_at || t.inspected_at || '').slice(0, 10);
    return d >= prevStart && d <= prevEnd;
  });
  const curToiletPass = curToilets.filter((t) => String(t.overall_status || '').toLowerCase() === 'pass').length;
  const curToiletPassPct = curToilets.length > 0 ? round1((curToiletPass / curToilets.length) * 100) : null;

  // Fair MoM Comparison (rate-normalized + volume context)
  const curNegRate = curM.total > 0 ? round1((Math.abs(curNegPts) / curM.total) * 100) : 0;
  const prevNegRate = prevM.total > 0 ? round1((Math.abs(prevNegPts) / prevM.total) * 100) : 0;
  const curOtHours = round1(curOtMins / 60);
  const prevOtHours = round1(prevOtMins / 60);
  const curOtRate = curM.total > 0 ? round1((curOtHours / curM.total) * 100) : 0;
  const prevOtRate = prevM.total > 0 ? round1((prevOtHours / prevM.total) * 100) : 0;

  const breakDiff = curM.breakPct != null && prevM.breakPct != null ? round1(curM.breakPct - prevM.breakPct) : null;
  const onTimeDiff = round1(curM.onTimePct - prevM.onTimePct);
  const inOutDiff = round1(curM.inOutPct - prevM.inOutPct);
  const missDiff = round1(curM.missingOutPct - prevM.missingOutPct);
  const geoDiff = round1(curM.outsideGeoPct - prevM.outsideGeoPct);
  const avgBreakDiff = curM.breakAudit.avgDurMins != null && prevM.breakAudit.avgDurMins != null
    ? round1(curM.breakAudit.avgDurMins - prevM.breakAudit.avgDurMins)
    : null;

  const prevMonthDays = new Date(Date.UTC(Number(prevKey.slice(0, 4)), Number(prevKey.slice(5, 7)), 0)).getUTCDate();
  const isPartialPrevMonth = prevM.activeDays > 0 && prevM.activeDays < prevMonthDays - 3;

  const momComparison = [
    {
      title: 'Kepatuhan Istirahat (Break ≤ Batas)',
      prev: prevM.breakPct != null ? `${prevM.breakPct}% (${prevM.breakAudit.completed - prevM.breakAudit.overCount}/${prevM.breakAudit.completed})` : 'N/A',
      cur: curM.breakPct != null ? `${curM.breakPct}% (${curM.breakAudit.completed - curM.breakAudit.overCount}/${curM.breakAudit.completed})` : 'N/A',
      deltaLabel: breakDiff != null ? `${breakDiff >= 0 ? '+' : ''}${breakDiff}%` : '-',
      improved: breakDiff == null ? true : breakDiff >= 0,
      basis: `Sumber: tabel break_logs (hanya shift yang break). Kelebihan: +${curM.breakAudit.totalExcessMins} mnt vs +${prevM.breakAudit.totalExcessMins} mnt`
    },
    {
      title: 'Rata-rata Durasi Break',
      prev: prevM.breakAudit.avgDurMins != null ? `${prevM.breakAudit.avgDurMins} mnt` : 'N/A',
      cur: curM.breakAudit.avgDurMins != null ? `${curM.breakAudit.avgDurMins} mnt` : 'N/A',
      deltaLabel: avgBreakDiff != null ? `${avgBreakDiff >= 0 ? '+' : ''}${avgBreakDiff} mnt` : '-',
      improved: avgBreakDiff == null ? true : avgBreakDiff <= 0,
      basis: 'Semakin rendah & stabil semakin baik (batas standar 60 mnt)'
    },
    {
      title: 'Ketepatan Waktu Masuk (On-Time)',
      prev: `${prevM.onTimePct}% (${prevM.onTime}/${prevM.total})`,
      cur: `${curM.onTimePct}% (${curM.onTime}/${curM.total})`,
      deltaLabel: `${onTimeDiff >= 0 ? '+' : ''}${onTimeDiff}%`,
      improved: onTimeDiff >= 0,
      basis: `Telat Di-ACC Manager (${curM.excusedLateCount}x) dihitung tepat waktu; unexcused/partial: ${curM.lateCount}x`
    },
    {
      title: 'Integritas Check-In & Check-Out',
      prev: `${prevM.inOutPct}%`,
      cur: `${curM.inOutPct}%`,
      deltaLabel: `${inOutDiff >= 0 ? '+' : ''}${inOutDiff}%`,
      improved: inOutDiff >= 0,
      basis: 'Shift tanpa telat unexcused, pulang awal tanpa izin, atau missing checkout'
    },
    {
      title: 'Rasio Missing Checkout',
      prev: `${prevM.missingOutPct}% (${prevM.missingCheckoutCount}x)`,
      cur: `${curM.missingOutPct}% (${curM.missingCheckoutCount}x)`,
      deltaLabel: `${missDiff >= 0 ? '+' : ''}${missDiff}%`,
      improved: missDiff <= 0,
      basis: 'Persentase shift dengan FLAG_MISSING_CHECKOUT'
    },
    {
      title: 'Rasio Check-In Luar Geofence',
      prev: `${prevM.outsideGeoPct}% (${prevM.outsideGeofenceCount}x)`,
      cur: `${curM.outsideGeoPct}% (${curM.outsideGeofenceCount}x)`,
      deltaLabel: `${geoDiff >= 0 ? '+' : ''}${geoDiff}%`,
      improved: geoDiff <= 0,
      basis: 'Persentase shift dengan FLAG_OUTSIDE_GEOFENCE'
    },
    {
      title: 'Poin Minus (Normalisasi / 100 Shift)',
      prev: `${prevNegRate} (${prevNegPts} pt)`,
      cur: `${curNegRate} (${curNegPts} pt)`,
      deltaLabel: `${curNegRate - prevNegRate >= 0 ? '+' : ''}${round1(curNegRate - prevNegRate)}`,
      improved: curNegRate <= prevNegRate,
      basis: 'Dinormalisasi per 100 shift agar adil dibanding bulan parsial'
    },
    {
      title: 'Lembur ACC (Jam / 100 Shift)',
      prev: `${prevOtRate} j (${prevOtHours} j)`,
      cur: `${curOtRate} j (${curOtHours} j)`,
      deltaLabel: `${curOtRate - prevOtRate >= 0 ? '+' : ''}${round1(curOtRate - prevOtRate)} j`,
      improved: curOtRate <= prevOtRate,
      basis: 'Hanya status APPROVED / PARTIAL'
    },
    {
      title: 'Inspeksi QR Toilet',
      prev: `${prevToilets.length}x`,
      cur: `${curToilets.length}x${curToiletPassPct != null ? ` (${curToiletPassPct}% pass)` : ''}`,
      deltaLabel: `${curToilets.length - prevToilets.length >= 0 ? '+' : ''}${curToilets.length - prevToilets.length}x`,
      improved: curToilets.length >= prevToilets.length,
      basis: 'Sumber: app_settings.toilet_inspections_v2'
    }
  ];

  // Auditor-grade prioritized findings
  const auditFindings = [];
  if (curM.breakAudit.overCount > 0) {
    auditFindings.push({
      severity: (curM.breakPct ?? 100) < 80 ? 'CRITICAL' : 'HIGH',
      category: 'BREAK',
      title: `Kepatuhan Break hanya ${curM.breakPct}% (${curM.breakAudit.overCount} dari ${curM.breakAudit.completed} break melebihi batas)`,
      detail: `Total kelebihan +${curM.breakAudit.totalExcessMins} menit (rata-rata durasi ${curM.breakAudit.avgDurMins} mnt). Pelanggar terbesar: ${curM.breakAudit.topBreakViolators.slice(0, 3).map((v) => `${v.name} (${v.overCount}x/+${v.totalExcessMins}m)`).join(', ')}.`,
      targetTab: 'AUDIT'
    });
  }
  if (curM.breakAudit.jpPolicyViolations > 0) {
    auditFindings.push({
      severity: 'HIGH',
      category: 'POLICY',
      title: `Ditemukan ${curM.breakAudit.jpPolicyViolations} log break di JP Karaoke`,
      detail: 'Kebijakan JP Karaoke melarang istirahat tercatat; perlu verifikasi apakah salah klik atau pelanggaran SOP.',
      targetTab: 'AUDIT'
    });
  }
  if (curM.missingCheckoutCount > 0) {
    auditFindings.push({
      severity: curM.missingOutPct >= 5 ? 'HIGH' : 'MEDIUM',
      category: 'CHECKOUT',
      title: `${curM.missingCheckoutCount} shift tanpa check-out (${curM.missingOutPct}% dari ${curM.total} shift)`,
      detail: 'Berisiko menyulitkan verifikasi jam kerja & lembur. Perlu disiplin check-out atau konfirmasi supervisor.',
      targetTab: 'AUDIT'
    });
  }
  if (curM.outsideGeofenceCount > 0 || curM.gpsImpreciseCount > 0) {
    auditFindings.push({
      severity: curM.outsideGeofenceCount >= 20 ? 'HIGH' : 'MEDIUM',
      category: 'INTEGRITY',
      title: `${curM.outsideGeofenceCount} Luar Geofence · ${curM.gpsImpreciseCount} GPS Perkiraan`,
      detail: 'Verifikasi akurasi lokasi GPS perangkat untuk mencegah anomali presensi.',
      targetTab: 'LIVE_MAP'
    });
  }
  if (totalAlpa > 0) {
    auditFindings.push({
      severity: 'HIGH',
      category: 'ATTENDANCE',
      title: `${totalAlpa} hari Alpha tercatat pada periode audit (${curStart} s/d ${auditEnd})`,
      detail: `Tingkat kehadiran vs roster: ${attendancePct}% (${totalReal}/${totalExpected} hari terjadwal).`,
      targetTab: 'ROSTER'
    });
  }
  if (isPartialPrevMonth) {
    auditFindings.push({
      severity: 'INFO',
      category: 'SCOPE',
      title: `Basis pembanding ${prevKey} bersifat parsial (${prevM.activeDays} hari aktif, ${prevM.total} shift)`,
      detail: `Perbandingan MoM memakai persentase & rasio per 100 shift agar tidak bias terhadap perbedaan jumlah hari.`,
      targetTab: 'REPORTS'
    });
  }

  const bestDiv = divisions[0];
  const executiveSummary = [
    curM.breakPct != null
      ? `Kepatuhan Break REAL (break_logs): ${curM.breakPct}% (${curM.breakAudit.overCount}/${curM.breakAudit.completed} > batas, +${curM.breakAudit.totalExcessMins} mnt excess; bulan lalu ${prevM.breakPct ?? 'N/A'}%).`
      : 'Belum ada data break_logs tercatat pada periode ini.',
    `Ketepatan waktu masuk: ${curM.onTimePct}% (${onTimeDiff >= 0 ? '+' : ''}${onTimeDiff}% vs ${prevKey}; ${curM.excusedLateCount}x telat di-ACC Manager).`,
    `Integritas presensi: ${curM.missingCheckoutCount} missing checkout (${curM.missingOutPct}%), ${curM.outsideGeofenceCount} luar geofence, ${curM.gpsImpreciseCount} GPS perkiraan.`,
    bestDiv ? `Divisi paling disiplin On-Time: ${bestDiv.div} (${bestDiv.pct}%).` : 'Data divisi sedang dikumpulkan.'
  ];

  return {
    monthKey,
    prevKey,
    dataScope: {
      curStart,
      curEnd,
      auditEnd,
      curShiftCount: curM.total,
      curActiveDays: curM.activeDays,
      prevStart,
      prevEnd,
      prevShiftCount: prevM.total,
      prevActiveDays: prevM.activeDays,
      prevMonthDays,
      isPartialPrevMonth
    },
    executiveSummary,
    auditFindings,
    kpis: {
      attendancePct,
      totalExpected,
      totalReal,
      onTimePct: curM.onTimePct,
      onTimeDiff,
      excusedLateCount: curM.excusedLateCount,
      unexcusedLateCount: curM.lateCount,
      lateMins: curM.lateMins,
      breakPct: curM.breakPct,
      breakDiff,
      breakOverCount: curM.breakAudit.overCount,
      breakCompleted: curM.breakAudit.completed,
      breakOpen: curM.breakAudit.open,
      breakExcessMins: curM.breakAudit.totalExcessMins,
      breakAvgMins: curM.breakAudit.avgDurMins,
      missingCheckoutCount: curM.missingCheckoutCount,
      missingOutPct: curM.missingOutPct,
      totalLeaveDays: curLeaveDays,
      scheduledFutureLeaveDays,
      totalAlpa,
      toiletCount: curToilets.length,
      toiletPassPct: curToiletPassPct
    },
    breakAudit: curM.breakAudit,
    prevBreakAudit: {
      totalLogs: prevM.breakAudit.totalLogs,
      completed: prevM.breakAudit.completed,
      overCount: prevM.breakAudit.overCount,
      totalExcessMins: prevM.breakAudit.totalExcessMins,
      avgDurMins: prevM.breakAudit.avgDurMins,
      compliancePct: prevM.breakAudit.compliancePct
    },
    integrityExceptions: {
      missingCheckoutCount: curM.missingCheckoutCount,
      breakOverCount: curM.breakAudit.overCount,
      gpsImpreciseCount: curM.gpsImpreciseCount,
      outsideGeofenceCount: curM.outsideGeofenceCount,
      earlyCheckoutUnapproved: curM.earlyCheckoutUnapproved,
      excusedLateCount: curM.excusedLateCount,
      partialLateCount: curM.partialLateCount,
      unexcusedLateCount: curM.lateCount,
      totalShifts: curM.total
    },
    wowBadge: wowPct <= 0
      ? `Telat Minggu Ini ${wowPct}% vs Minggu Lalu`
      : `Telat Minggu Ini +${wowPct}% vs Minggu Lalu`,
    weeklyLate,
    momComparison,
    topRisks,
    daysDistribution,
    topReasons,
    divisions,
    overtimeByDivision: Array.from(otByDiv.entries()).map(([div, mins]) => ({ div, hours: round1(mins / 60) })),
    floorStats,
    redFlags: redFlags.slice(0, 12),
    topBonusCandidates,
    topEvalCandidates
  };
}

export function computeDailyShiftBriefing({
  dateYMD,
  venueFilter = 'ALL',
  staffList = [],
  entriesByStaff = {},
  shiftsOnDate = [],
  schedules = []
}) {
  const schedById = new Map((schedules || []).map((s) => [String(s.id), s]));
  const shiftByStaff = new Map();
  for (const sh of shiftsOnDate || []) {
    shiftByStaff.set(String(sh.staff_id), sh);
  }

  const fmtTime = (iso) => {
    if (!iso) return '';
    try {
      return new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Makassar',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(new Date(iso));
    } catch {
      return '';
    }
  };

  const groupsMap = new Map(); // venue -> floor -> shiftGroupKey -> { division, shiftName, startTime, floor, staff: [] }
  const pikets = []; // { venue, floor, label, staffName, status, checkInTime }
  const leavesList = []; // { venue, division, staffName, leaveType }
  const backupList = []; // { venue, division, staffName, checkInTime, scheduledStart }
  const flexList = []; // { venue, division, staffName, status, checkInTime }

  for (const st of staffList || []) {
    if (!st.is_active || isRosterExcludedStaff(st)) continue;
    if (venueFilter !== 'ALL' && st.venue !== venueFilter) continue;
    if (String(st.name || '').toLowerCase().startsWith('test')) continue;

    const ids = [st.id, st.uuid, st.legacy_code].filter(Boolean).map(String);
    let cell = null;
    for (const id of ids) {
      if (entriesByStaff[id]?.[dateYMD]) {
        cell = entriesByStaff[id][dateYMD];
        break;
      }
    }
    let actual = null;
    for (const id of ids) {
      if (shiftByStaff.has(id)) {
        actual = shiftByStaff.get(id);
        break;
      }
    }

    const flags = actual ? parseShiftFlags(actual.flags) : [];
    const notes = actual ? parseShiftNotesObj(actual.notes) : {};
    const isLate = Boolean(
      actual &&
      flags.some((f) => {
        const fl = String(f).toLowerCase();
        return fl.includes('flag_late_checkin') || fl.includes('late check-in') || fl.includes('flag_late_partial');
      }) &&
      !flags.includes('FLAG_LATE_EXCUSED') &&
      notes.late_status !== 'WAIVED' &&
      notes.late_status !== 'EXCUSED'
    );
    const checkInTime = actual ? fmtTime(actual.check_in_time || actual.checkin_time) : '';

    const leaveLbl = cell?.leaveType || (['CUTI', 'IZIN', 'SAKIT'].includes(String(cell?.label || '').toUpperCase()) ? String(cell.label).toUpperCase() : '');
    if (leaveLbl) {
      leavesList.push({
        venue: st.venue,
        division: st.roster_division || st.division,
        staffName: st.name,
        leaveType: leaveLbl,
        checkedIn: Boolean(actual),
        checkInTime
      });
      continue;
    }

    if (cell?.lockedByFlexible || cell?.startTime === 'FLEXIBLE') {
      flexList.push({
        venue: st.venue,
        division: st.roster_division || st.division,
        staffName: st.name,
        status: actual ? 'MATCH' : 'ABSENT',
        checkInTime
      });
      continue;
    }

    if (!cell || cell.isOff) {
      if (actual) {
        backupList.push({
          venue: st.venue,
          division: st.roster_division || st.division,
          staffName: st.name,
          checkInTime,
          scheduledStart: actual.scheduled_start || notes.scheduled_start || '',
          rosterStatus: !cell ? 'Belum Ada Roster' : 'OFF'
        });
      }
      continue;
    }

    // Scheduled to work
    const liveSched = cell.scheduleId ? schedById.get(String(cell.scheduleId)) : null;
    const startTime = liveSched?.start_time || cell.startTime || '';
    const shiftName = liveSched?.name || cell.label || 'Shift';
    const isLC = String(st.venue || '').replace(/\s+/g, '').toLowerCase() === 'luckycat';
    const startH = startTime ? parseInt(String(startTime).slice(0, 2), 10) : 10;
    const isNight = !Number.isNaN(startH) && startH >= 18;
    const effFloor = cell.floor || (isLC && !isNight && ['server', 'bar', 'cashier'].includes(String(st.division || '').toLowerCase()) ? 'Lt. 3' : '');
    const floorGroup = isLC
      ? (String(effFloor).toLowerCase().includes('1') ? 'Lantai 1' : String(effFloor).toLowerCase().includes('3') ? 'Lantai 3' : 'Area Umum / Belum Pilih Lantai')
      : 'Area Utama (JP Karaoke)';

    let status = 'ABSENT';
    if (actual) {
      const actStart = actual.scheduled_start || notes.scheduled_start || '';
      const actM = hhmmToMinutes(actStart);
      const expM = hhmmToMinutes(startTime);
      const matches = actM === null || expM === null || Math.abs(actM - expM) <= 90;
      status = matches ? 'MATCH' : 'MISMATCH';
    }

    const divName = st.roster_division || st.division || 'Staff';
    const gKey = `${st.venue}|||${floorGroup}|||${divName}|||${shiftName}|||${startTime}`;
    if (!groupsMap.has(gKey)) {
      groupsMap.set(gKey, {
        venue: st.venue,
        floor: floorGroup,
        division: divName,
        shiftName,
        startTime,
        staff: []
      });
    }
    groupsMap.get(gKey).staff.push({
      name: st.name,
      status, // 'MATCH' | 'MISMATCH' | 'ABSENT'
      checkInTime,
      isLate,
      note: cell.note || ''
    });

    // Piket tracking
    if (cell.note && (cell.note.toLowerCase().includes('piket') || cell.note.toLowerCase().includes('toilet'))) {
      pikets.push({
        venue: st.venue,
        floor: floorGroup,
        label: cell.note,
        staffName: st.name,
        status,
        checkInTime
      });
    }
  }

  const groups = Array.from(groupsMap.values()).sort((a, b) => {
    if (a.venue !== b.venue) return a.venue.localeCompare(b.venue);
    if (a.floor !== b.floor) return a.floor.localeCompare(b.floor);
    if (a.startTime !== b.startTime) return a.startTime.localeCompare(b.startTime);
    return a.division.localeCompare(b.division);
  });

  const totalScheduled = groups.reduce((acc, g) => acc + g.staff.length, 0);
  const totalPresent = groups.reduce((acc, g) => acc + g.staff.filter((s) => s.status !== 'ABSENT').length, 0);

  return {
    date: dateYMD,
    summary: {
      totalScheduled,
      totalPresent,
      totalAbsent: totalScheduled - totalPresent,
      totalLeaves: leavesList.length,
      totalBackup: backupList.length,
      totalFlex: flexList.length
    },
    groups,
    pikets,
    leaves: leavesList,
    backups: backupList,
    flexStaff: flexList
  };
}
