/**
 * Time utility for WITA (Indonesia Central Time / Asia/Makassar / UTC+8)
 * Includes Anti-Tampering Server Time Synchronization
 */

let serverTimeOffsetMs = 0;
let hasSyncedServerTime = false;

/**
 * Synchronize application time with the official server timestamp.
 * Even if the employee tampers with their device/phone clock forward or backward,
 * the application continues using the exact synchronized server time.
 */
export function syncServerTime(serverIsoOrTimestamp) {
  if (!serverIsoOrTimestamp) return;
  const serverMs = typeof serverIsoOrTimestamp === 'number'
    ? serverIsoOrTimestamp
    : new Date(serverIsoOrTimestamp).getTime();
  if (!isNaN(serverMs)) {
    serverTimeOffsetMs = serverMs - Date.now();
    hasSyncedServerTime = true;
  }
}

export function getServerTimeOffsetMs() {
  return serverTimeOffsetMs;
}

export function isServerTimeSynced() {
  return hasSyncedServerTime;
}

/**
 * Returns the current application time (device time corrected by server offset).
 */
export function getAppNow() {
  return new Date(Date.now() + serverTimeOffsetMs);
}

export function formatWitaDateTime(isoString) {
  const date = isoString ? new Date(isoString) : getAppNow();
  if (isNaN(date.getTime())) return '-';
  
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(date) + ' WITA';
}

export function formatWitaTimeOnly(isoString) {
  const date = isoString ? new Date(isoString) : getAppNow();
  if (isNaN(date.getTime())) return '-';
  
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Makassar',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(date) + ' WITA';
}

export function formatWitaDateTime24(isoString, includeSeconds = false) {
  const date = isoString ? new Date(isoString) : getAppNow();
  if (isNaN(date.getTime())) return '-';

  const opts = {
    timeZone: 'Asia/Makassar',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  };
  if (includeSeconds) opts.second = '2-digit';

  return new Intl.DateTimeFormat('en-GB', opts).format(date).replace(',', '') + ' WITA';
}

export function formatWitaTime24(isoString) {
  const date = isoString ? new Date(isoString) : getAppNow();
  if (isNaN(date.getTime())) return '-';

  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Makassar',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(date) + ' WITA';
}

/**
 * Operational Business Day Cutoff Hour in WITA (06:00 AM).
 * Venue operates from 08:00 AM to 05:00 AM next morning.
 * After 06:00 AM, a brand new operational business day begins,
 * archiving yesterday's operational shifts and auto-closing open shifts as missing checkout.
 */
export const OPERATIONAL_DAY_CUTOFF_HOUR = 6;

/**
 * Returns the Operational Business Date in YYYY-MM-DD format (WITA Asia/Makassar).
 * - Shifts between 07:00 AM today and 06:59 AM tomorrow belong to today's operational day.
 * - Clock times from 00:00 to 06:59 AM WITA belong to previous calendar day's operational day.
 */
export function getOperationalDateYMD(date = getAppNow(), cutoffHour = OPERATIONAL_DAY_CUTOFF_HOUR) {
  if (!date) date = getAppNow();
  const d = typeof date === 'string' ? new Date(date) : date;
  if (isNaN(d.getTime())) return '';

  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  const parts = formatter.formatToParts(d);
  const hour = parseInt(parts.find((p) => p.type === 'hour')?.value || '0', 10);
  const day = parseInt(parts.find((p) => p.type === 'day')?.value || '1', 10);
  const month = parseInt(parts.find((p) => p.type === 'month')?.value || '1', 10);
  const year = parseInt(parts.find((p) => p.type === 'year')?.value || '2026', 10);

  const baseDate = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (hour < cutoffHour) {
    baseDate.setUTCDate(baseDate.getUTCDate() - 1);
  }

  const resY = baseDate.getUTCFullYear();
  const resM = String(baseDate.getUTCMonth() + 1).padStart(2, '0');
  const resD = String(baseDate.getUTCDate()).padStart(2, '0');
  return `${resY}-${resM}-${resD}`;
}

/**
 * Returns Yesterday's Operational Business Date in YYYY-MM-DD format.
 */
export function getOperationalYesterdayYMD(date = new Date(), cutoffHour = OPERATIONAL_DAY_CUTOFF_HOUR) {
  const currentOp = getOperationalDateYMD(date, cutoffHour);
  const [y, m, d] = currentOp.split('-').map(Number);
  const prevDate = new Date(Date.UTC(y, m - 1, d - 1, 12, 0, 0));
  const resY = prevDate.getUTCFullYear();
  const resM = String(prevDate.getUTCMonth() + 1).padStart(2, '0');
  const resD = String(prevDate.getUTCDate()).padStart(2, '0');
  return `${resY}-${resM}-${resD}`;
}

export function formatWitaDateOnly(isoString) {
  if (!isoString) return '-';
  if (typeof isoString === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(isoString)) {
    const [y, m, d] = isoString.split('-');
    return `${d}/${m}/${y}`;
  }
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return '-';
  
  // Use operational business date so overnight shifts reflect their operational cycle
  const opDate = getOperationalDateYMD(date);
  const [y, m, d] = opDate.split('-');
  return `${d}/${m}/${y}`;
}

export function getWitaDateYMD(date = new Date()) {
  return getOperationalDateYMD(date);
}

export function formatWitaDateFull(isoString) {
  if (!isoString) return '-';
  let date;
  if (typeof isoString === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(isoString)) {
    const [y, m, d] = isoString.split('-').map(Number);
    date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  } else {
    date = new Date(isoString);
  }
  if (isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar',
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  }).format(date);
}

export function formatDuration(minutes) {
  if (minutes == null || isNaN(minutes)) return '-';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} menit`;
  return `${h} jam ${m} mnt`;
}

export function formatTimerSeconds(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

const MONTH_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export function buildPointCycle(startYear, startMonth) {
  let endYear = startYear;
  let endMonth = startMonth + 1;
  if (endMonth > 12) {
    endMonth = 1;
    endYear += 1;
  }
  const startDate = `${startYear}-${String(startMonth).padStart(2, '0')}-16`;
  const cutoffDate = `${endYear}-${String(endMonth).padStart(2, '0')}-15`;
  const label = `16 ${MONTH_SHORT_ID[startMonth - 1]} ${startYear} – 15 ${MONTH_SHORT_ID[endMonth - 1]} ${endYear}`;
  return {
    cycleKey: startDate,
    startDate,
    cutoffDate,
    label
  };
}

export function getPointCycleInfo(date = getAppNow()) {
  const d = typeof date === 'string' ? new Date(date) : (date || getAppNow());
  const validDate = isNaN(d.getTime()) ? new Date() : d;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(validDate);

  const day = parseInt(parts.find((p) => p.type === 'day')?.value || '1', 10);
  const month = parseInt(parts.find((p) => p.type === 'month')?.value || '1', 10);
  const year = parseInt(parts.find((p) => p.type === 'year')?.value || '2026', 10);

  let startYear = year;
  let startMonth = month;
  if (day < 16) {
    startMonth -= 1;
    if (startMonth < 1) {
      startMonth = 12;
      startYear -= 1;
    }
  }
  return buildPointCycle(startYear, startMonth);
}

/**
 * Evaluates whether Absen Pulang (Check-Out) is locked until exact shift end (or 9 full hours for Flexible 9h).
 */
export function computeCheckoutLockState({ activeShift, staff, now = getAppNow(), isManagement = false, hasApprovedEarlyLeave = false, todayRosterEntry = null }) {
  if (!activeShift) {
    return { locked: true, unlockLabel: '🔒 Off', reason: 'Belum absen masuk.' };
  }

  let parsedNotes = {};
  if (typeof activeShift.notes === 'string' && activeShift.notes.startsWith('{')) {
    try { parsedNotes = JSON.parse(activeShift.notes); } catch {}
  } else if (typeof activeShift.notes === 'object' && activeShift.notes !== null) {
    parsedNotes = activeShift.notes;
  }

  const flags = Array.isArray(activeShift.flags)
    ? activeShift.flags
    : (typeof activeShift.flags === 'string' ? (() => { try { return JSON.parse(activeShift.flags); } catch { return []; } })() : []);

  const isEarlyAuthorized = Boolean(
    activeShift.early_checkout_authorized ||
    parsedNotes.early_checkout_authorized ||
    flags.includes('FLAG_EARLY_CHECKOUT_AUTHORIZED')
  );

  if (hasApprovedEarlyLeave || isEarlyAuthorized) {
    return { locked: false, unlockLabel: 'Foto →', reason: null, isEarlyAuthorized };
  }

  // Flexible 9-Hour Shift Lock:
  // Staff can check in anytime, but clock-out is locked until full 9 hours of work are completed.
  const isFlex9h = (
    activeShift.shift_number === 99 ||
    activeShift.scheduled_start === 'FLEXIBLE' ||
    activeShift.is_flexible_9h === true ||
    parsedNotes?.is_flexible_9h === true ||
    staff?.is_flexible_9h === true ||
    staff?.shift_start === 'FLEXIBLE' ||
    String(activeShift.name || '').toLowerCase().includes('fleksibel 9') ||
    String(activeShift.shift_name || '').toLowerCase().includes('fleksibel 9') ||
    String(activeShift.scheduled_end || '').toLowerCase().includes('9 jam')
  );

  if (isFlex9h && activeShift.checkin_time) {
    const cinMs = new Date(activeShift.checkin_time).getTime();
    if (!isNaN(cinMs)) {
      // Full 9 hours = 9 hours completed before checkout unlocks
      const unlockMs = cinMs + (9 * 60 * 60 * 1000);
      const unlockTimeStr = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Makassar',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(new Date(unlockMs));

      const appNowMs = (now instanceof Date ? now : getAppNow()).getTime();
      if (appNowMs >= unlockMs) {
        return { locked: false, unlockLabel: 'Foto →', unlockTimeStr, reason: null };
      }

      return {
        locked: true,
        unlockTimeStr,
        unlockLabel: `🔒 ${unlockTimeStr}`,
        reason: `Terkunci hingga 9 jam kerja terpenuhi (Pukul ${unlockTimeStr} WITA).`
      };
    }
  }

  if (isManagement) {
    return { locked: false, unlockLabel: 'Foto →', reason: null, isEarlyAuthorized: false };
  }

  // Prefer live todayRosterEntry (reflects immediately approved shift swaps!)
  const hasRosterTimes =
    todayRosterEntry &&
    !todayRosterEntry.isOff &&
    todayRosterEntry.startTime &&
    todayRosterEntry.endTime &&
    todayRosterEntry.startTime !== 'FLEXIBLE' &&
    todayRosterEntry.endTime !== 'FLEXIBLE';
  const shiftStartStr = hasRosterTimes
    ? todayRosterEntry.startTime
    : (activeShift.scheduled_start || staff?.shift_start || '13:00');
  const shiftEndStr = hasRosterTimes
    ? todayRosterEntry.endTime
    : (activeShift.scheduled_end || staff?.shift_end || '22:00');
  if (!shiftEndStr || shiftEndStr === 'FLEXIBLE' || (shiftStartStr === '00:00' && shiftEndStr === '23:59')) {
    return { locked: false, unlockLabel: 'Foto →', reason: null };
  }

  const [sH, sM] = shiftStartStr.split(':').map((n) => parseInt(n, 10) || 0);
  const [eH, eM] = shiftEndStr.split(':').map((n) => parseInt(n, 10) || 0);
  const startTotalM = sH * 60 + sM;
  const endTotalM = eH * 60 + eM;

  const opDateStr = activeShift.shift_date || activeShift.date || getOperationalDateYMD(activeShift.checkin_time || now);
  if (!opDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(opDateStr)) {
    return { locked: false, unlockLabel: 'Foto →', reason: null };
  }

  const [y, m, d] = opDateStr.split('-').map(Number);
  const endDateObj = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  if (endTotalM <= startTotalM) {
    endDateObj.setUTCDate(endDateObj.getUTCDate() + 1);
  }
  const endY = endDateObj.getUTCFullYear();
  const endM = String(endDateObj.getUTCMonth() + 1).padStart(2, '0');
  const endD = String(endDateObj.getUTCDate()).padStart(2, '0');
  const endIsoWita = `${endY}-${endM}-${endD}T${String(eH).padStart(2, '0')}:${String(eM).padStart(2, '0')}:00+08:00`;
  const shiftEndMs = new Date(endIsoWita).getTime();
  if (isNaN(shiftEndMs)) {
    return { locked: false, unlockLabel: 'Foto →', reason: null };
  }

  const unlockMs = shiftEndMs;
  const unlockTimeStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Makassar',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date(unlockMs));

  const appNowMs = (now instanceof Date ? now : getAppNow()).getTime();
  if (appNowMs >= unlockMs) {
    return { locked: false, unlockLabel: 'Foto →', unlockTimeStr, reason: null };
  }

  return {
    locked: true,
    unlockTimeStr,
    unlockLabel: `🔒 ${unlockTimeStr}`,
    reason: `Absen Pulang terkunci hingga ${unlockTimeStr} WITA (tepat jam pulang shift). Gunakan Pengajuan → Izin Pulang Awal jika perlu pulang lebih awal.`
  };
}
