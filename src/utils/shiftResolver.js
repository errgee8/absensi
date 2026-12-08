/**
 * Shift Schedule Resolver & Division-Aware Shift Indicator
 * Automatically maps any attendance record to its exact shift (Shift 1, Shift 2, Shift 3, etc.)
 * based on venue, division, scheduled hours, or check-in timestamp in WITA.
 */

export const DEFAULT_SHIFT_SCHEDULES = [
  // JP Karaoke - Server & Cashier (Terpisah)
  { venue: 'JP Karaoke', division: 'Server', shift_number: 1, name: 'Shift 1', start_time: '13:30', end_time: '22:00' },
  { venue: 'JP Karaoke', division: 'Server', shift_number: 2, name: 'Shift 2', start_time: '18:30', end_time: '03:00' },
  { venue: 'JP Karaoke', division: 'Cashier', shift_number: 1, name: 'Shift 1', start_time: '13:30', end_time: '22:00' },
  { venue: 'JP Karaoke', division: 'Cashier', shift_number: 2, name: 'Shift 2', start_time: '18:30', end_time: '03:00' },

  // JP Karaoke - Cleaning Service
  { venue: 'JP Karaoke', division: 'Cleaning Service', shift_number: 1, name: 'Shift 1', start_time: '10:00', end_time: '19:00' },
  { venue: 'JP Karaoke', division: 'Cleaning Service', shift_number: 2, name: 'Shift 2', start_time: '18:30', end_time: '03:00' },

  // JP Karaoke - Storage Staff
  { venue: 'JP Karaoke', division: 'Storage Staff', shift_number: 1, name: 'Shift 1 (Pagi)', start_time: '10:00', end_time: '19:00' },
  { venue: 'JP Karaoke', division: 'Storage Staff', shift_number: 2, name: 'Shift 2 (Middle)', start_time: '13:00', end_time: '22:00' },
  { venue: 'JP Karaoke', division: 'Storage Staff', shift_number: 3, name: 'Shift 3 (Malam)', start_time: '18:30', end_time: '03:30' },

  // JP Karaoke - Management
  { venue: 'JP Karaoke', division: 'Management', shift_number: 1, name: 'Fleksibel (Management)', start_time: '00:00', end_time: '23:59' },

  // LuckyCat - Bar, Cashier, and Server (3 shifts: Shift 1, Shift 2 (Middle), Shift 3)
  { venue: 'LuckyCat', division: 'Bar, Cashier, and Server', shift_number: 1, name: 'Shift 1', start_time: '10:00', end_time: '19:00' },
  { venue: 'LuckyCat', division: 'Bar, Cashier, and Server', shift_number: 2, name: 'Shift 2 (Middle)', start_time: '14:00', end_time: '23:00' },
  { venue: 'LuckyCat', division: 'Bar, Cashier, and Server', shift_number: 3, name: 'Shift 3', start_time: '18:30', end_time: '03:30' },

  // LuckyCat - Kitchen
  { venue: 'LuckyCat', division: 'Kitchen', shift_number: 1, name: 'Shift 1', start_time: '09:00', end_time: '19:00' },
  { venue: 'LuckyCat', division: 'Kitchen', shift_number: 2, name: 'Shift 2', start_time: '18:00', end_time: '03:00' },
  { venue: 'LuckyCat', division: 'Kitchen', shift_number: 3, name: 'Middle 1', start_time: '12:00', end_time: '22:00' },
  { venue: 'LuckyCat', division: 'Kitchen', shift_number: 4, name: 'Middle 2', start_time: '14:00', end_time: '00:00' },

  // LuckyCat - Cleaning Service
  { venue: 'LuckyCat', division: 'Cleaning Service', shift_number: 1, name: 'Shift 1', start_time: '10:00', end_time: '19:00' },
  { venue: 'LuckyCat', division: 'Cleaning Service', shift_number: 2, name: 'Shift 2', start_time: '18:30', end_time: '03:00' },

  // LuckyCat - Management
  { venue: 'LuckyCat', division: 'Management', shift_number: 1, name: 'Fleksibel (Management)', start_time: '00:00', end_time: '23:59' }
];

/**
 * Resolves full shift details for a given shift log.
 * @param {Object} shift - The shift or attendance record
 * @param {Array} schedules - Optional dynamic schedules from DB
 * @returns {Object} { shiftNumber, shiftName, badgeLabel, timeRange, colorScheme, badgeClass }
 */
export function resolveShift(shift, schedules = []) {
  if (!shift) {
    return {
      shiftNumber: 1,
      shiftName: 'Shift 1',
      badgeLabel: 'Shift 1',
      timeRange: '-',
      colorScheme: 'blue',
      badgeClass: 'bg-blue-100 text-blue-900 border-blue-300'
    };
  }

  const division = (shift.staff_division || shift.division || shift.staff_role || '').trim();
  const venue = (shift.staff_venue || shift.venue || '').trim();

  // Flexible 9-Hour Shift (HOD & Eligible Staff)
  const isFlex9h = (
    (shift.shift_name && shift.shift_name.toLowerCase().includes('fleksibel 9')) ||
    shift.scheduled_start === 'FLEXIBLE' ||
    shift.shift_number === 99
  );

  if (isFlex9h) {
    const endLabel = shift.scheduled_end && shift.scheduled_end !== 'FLEXIBLE' ? `Target ${shift.scheduled_end}` : '9 Jam';
    return {
      shiftNumber: 99,
      shiftName: shift.shift_name || 'Shift Fleksibel 9 Jam (HOD)',
      badgeLabel: '⚡ Fleksibel 9 Jam',
      timeRange: `Fleksibel (${endLabel})`,
      colorScheme: 'purple',
      badgeClass: 'bg-purple-100 text-purple-950 border-purple-300'
    };
  }

  const isMgmt = division.toLowerCase().includes('manage') ||
    (shift.scheduled_start === '00:00' && shift.scheduled_end === '23:59');

  if (isMgmt) {
    return {
      shiftNumber: null,
      shiftName: 'Fleksibel (Management)',
      badgeLabel: 'Fleksibel (Mgmt)',
      timeRange: 'Fleksibel',
      colorScheme: 'purple',
      badgeClass: 'bg-purple-100 text-purple-950 border-purple-300'
    };
  }

  // 1. Explicit shift number/name if already stored
  const rawShiftNumber = shift.shift_number != null ? Number(shift.shift_number) : null;
  const rawShiftName = shift.shift_name;

  // Use dynamic schedules from DB if available, otherwise defaults
  const pool = Array.isArray(schedules) && schedules.length > 0 ? schedules : DEFAULT_SHIFT_SCHEDULES;

  const normVenue = venue.replace(/\s+/g, '').toLowerCase();
  const venuePool = pool.filter((s) => {
    const sv = (s.venue || '').replace(/\s+/g, '').toLowerCase();
    return sv === normVenue ||
      (normVenue.includes('jp') && sv.includes('jp')) ||
      (normVenue.includes('lucky') && sv.includes('lucky'));
  });

  const divisionPool = venuePool.filter((s) => {
    const sd = (s.division || '').toLowerCase();
    const d = division.toLowerCase();
    if (sd === d) return true;
    if ((d === 'server' || d === 'cashier') && sd === 'server and cashier') return true;
    if (d === 'server and cashier' && (sd === 'server' || sd === 'cashier')) return true;
    return false;
  });

  const activePool = divisionPool.length > 0 ? divisionPool : (venuePool.length > 0 ? venuePool : pool);

  let matchedSchedule = null;

  // 1. If both shift_number and scheduled_start are present, match both together first
  if (rawShiftNumber != null && !Number.isNaN(rawShiftNumber) && shift.scheduled_start && shift.scheduled_start !== '-') {
    matchedSchedule = activePool.find(
      (s) => Number(s.shift_number) === rawShiftNumber && s.start_time === shift.scheduled_start
    );
  }

  // 2. Try matching by explicit scheduled_start
  if (!matchedSchedule && shift.scheduled_start && shift.scheduled_start !== '-') {
    matchedSchedule = activePool.find((s) => s.start_time === shift.scheduled_start);
  }

  // 3. Try matching by explicit shift_number (only within divisionPool or when start_time is missing)
  if (!matchedSchedule && rawShiftNumber != null && !Number.isNaN(rawShiftNumber)) {
    matchedSchedule = activePool.find((s) => Number(s.shift_number) === rawShiftNumber);
  }

  // Fallback: match by checkin_time in WITA
  if (!matchedSchedule && shift.checkin_time) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Makassar',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).formatToParts(new Date(shift.checkin_time));
      const h = Number(parts.find((p) => p.type === 'hour')?.value || 0);
      const m = Number(parts.find((p) => p.type === 'minute')?.value || 0);
      const checkinMinutes = h * 60 + m;

      let minDiff = Infinity;
      for (const s of activePool) {
        if (!s.start_time || !s.start_time.includes(':')) continue;
        const [sh, sm] = s.start_time.split(':').map(Number);
        const schedMin = sh * 60 + sm;
        let diff = Math.abs(checkinMinutes - schedMin);
        if (diff > 720) diff = 1440 - diff;
        if (diff < minDiff) {
          minDiff = diff;
          matchedSchedule = s;
        }
      }
    } catch {}
  }

  const hasExplicitStart = Boolean(shift.scheduled_start && shift.scheduled_start !== '-');
  const hasExplicitEnd = Boolean(shift.scheduled_end && shift.scheduled_end !== '-');
  const shiftNum = rawShiftNumber || matchedSchedule?.shift_number || 1;
  const shiftName = rawShiftName || matchedSchedule?.name || `Shift ${shiftNum}`;
  const startTime = (hasExplicitStart ? shift.scheduled_start : null) || matchedSchedule?.start_time || '-';
  const endTime = (hasExplicitEnd ? shift.scheduled_end : null) || matchedSchedule?.end_time || '-';
  const timeRange = startTime !== '-' && endTime !== '-' ? `${startTime} - ${endTime}` : '-';

  // Format badge label nicely
  let badgeLabel = `Shift ${shiftNum}`;
  if (shiftName && !shiftName.toLowerCase().startsWith('shift')) {
    badgeLabel = `${shiftName} (S${shiftNum})`;
  } else if (shiftName) {
    badgeLabel = shiftName;
  }

  const colorMap = {
    1: { scheme: 'blue', badgeClass: 'bg-blue-100 text-blue-900 border-blue-300' },
    2: { scheme: 'indigo', badgeClass: 'bg-indigo-100 text-indigo-900 border-indigo-300' },
    3: { scheme: 'amber', badgeClass: 'bg-amber-100 text-amber-950 border-amber-300' },
    4: { scheme: 'teal', badgeClass: 'bg-teal-100 text-teal-950 border-teal-300' }
  };

  const selectedColor = colorMap[shiftNum] || {
    scheme: 'slate',
    badgeClass: 'bg-slate-100 text-slate-900 border-slate-300'
  };

  return {
    shiftNumber: shiftNum,
    shiftName,
    badgeLabel,
    startTime,
    endTime,
    timeRange,
    colorScheme: selectedColor.scheme,
    badgeClass: selectedColor.badgeClass
  };
}

export function computeShiftLateMinutes(shift, schedules = [], preResolvedInfo = null) {
  if (!shift) return 0;
  const info = preResolvedInfo || resolveShift(shift, schedules);
  if (
    info?.shiftNumber === 99 ||
    String(info?.shiftName || '').toLowerCase().includes('fleksibel')
  ) {
    return 0;
  }

  const scheduledStart =
    info?.startTime && info.startTime !== '-'
      ? info.startTime
      : shift.scheduled_start;
  const checkinIso = shift.checkin_time || shift.check_in_time;

  if (!scheduledStart || !String(scheduledStart).includes(':') || !checkinIso) {
    return 0;
  }

  try {
    const [schedH, schedM] = String(scheduledStart).split(':').map(Number);
    if (Number.isNaN(schedH) || Number.isNaN(schedM)) return 0;

    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Makassar',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(new Date(checkinIso));

    const curH = parseInt(parts.find((p) => p.type === 'hour')?.value || '0', 10);
    const curM = parseInt(parts.find((p) => p.type === 'minute')?.value || '0', 10);
    const curTotal = curH * 60 + curM;
    const schedTotal = schedH * 60 + schedM;

    let diff = curTotal - schedTotal;
    if (diff < -720) diff += 1440;
    if (diff > 720) diff -= 1440;
    return Math.max(0, diff);
  } catch {
    return 0;
  }
}

/**
 * Returns late minutes strictly beyond the 10-minute grace period (e.g. 14:11 vs 14:00 => 1 minute).
 * Check-ins within <= 10 minutes return 0 (not late).
 */
export function computeEffectiveLateMinutes(shift, schedules = [], preResolvedInfo = null, graceMinutes = 10) {
  const raw = computeShiftLateMinutes(shift, schedules, preResolvedInfo);
  return raw > graceMinutes ? raw - graceMinutes : 0;
}
