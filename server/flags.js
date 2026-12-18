import { isWithinGeofence } from './geofence.js';
import { validateClientNetwork } from './network.js';
import { getSetting, db } from './db.js';
import { getOperationalDateYMD } from './shifts.js';
import { isSupabaseConfigured, cloudDb, autoPurgeOldAttendancePhotos } from './supabase.js';

export const FLAG_TYPES = {
  MISSING_CHECKOUT: 'FLAG_MISSING_CHECKOUT',
  MISSING_CHECKIN: 'FLAG_MISSING_CHECKIN',
  EARLY_CHECKOUT: 'FLAG_EARLY_CHECKOUT',
  LATE_CHECKIN: 'FLAG: Late Check-In (>10m Grace)',
  NETWORK_MISMATCH: 'FLAG_NETWORK_MISMATCH',
  UNVERIFIED_NETWORK: 'FLAG: Unverified Network',
  OFF_NETWORK: 'FLAG_OFF_NETWORK',
  OUTSIDE_GEOFENCE: 'FLAG_OUTSIDE_GEOFENCE',
  BREAK_EXCEEDED: 'FLAG: Break Exceeded 1 Hour',
  LATE_BREAK: 'FLAG: Break Past Allowed Window',
  FACE_MISMATCH: 'FLAG_FACE_MISMATCH'
};

const GRACE_PERIOD_MINUTES = 10;

/**
 * Evaluates flags for a check-in event including 10-minute grace period
 */
export function evaluateCheckinFlags({ clientIp, lat, lng, distance, accuracy, wifiPass, geofenceRadius, scheduledStart, checkinTime, division }) {
  const flags = [];

  // Geofence check (Wi-Fi lock has been removed)
  if (distance !== null && geofenceRadius && distance > geofenceRadius) {
    if (accuracy && accuracy >= 500) {
      flags.push('FLAG_GPS_IMPRECISE (Perkiraan BTS)');
    } else {
      flags.push(FLAG_TYPES.OUTSIDE_GEOFENCE);
    }
  }

  // Full Flexible shifts (Management or 00:00 start): No late flag evaluated
  const isManagement = division === 'Management' || scheduledStart === '00:00' || scheduledStart === 'FLEXIBLE';
  if (isManagement) {
    return Array.from(new Set(flags));
  }

  // 10-Minute Grace Period check for shift check-in (WITA timezone UTC+8)
  if (scheduledStart && checkinTime && scheduledStart.includes(':')) {
    try {
      const d = new Date(checkinTime);
      const formatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Makassar',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      });
      const parts = formatter.formatToParts(d);
      const curH = parseInt(parts.find((p) => p.type === 'hour')?.value || '0', 10);
      const curM = parseInt(parts.find((p) => p.type === 'minute')?.value || '0', 10);
      const curTotalM = curH * 60 + curM;

      const [schedH, schedM] = scheduledStart.split(':').map(Number);
      const schedTotalM = schedH * 60 + schedM;

      let diffMinutes = curTotalM - schedTotalM;
      if (diffMinutes < -720) diffMinutes += 1440;
      if (diffMinutes > 720) diffMinutes -= 1440;

      // If check-in is later than scheduled start + 10 minutes grace period
      if (diffMinutes > GRACE_PERIOD_MINUTES) {
        flags.push(FLAG_TYPES.LATE_CHECKIN);
      }
    } catch (err) {
      console.warn('Late checkin calculation error:', err);
    }
  }

  return Array.from(new Set(flags));
}

/**
 * Evaluates flags for an end break event
 */
export function evaluateBreakFlags({ durationMinutes, maxBreakEnd, breakEndTime, existingFlags = [], maxBreakDurationMinutes = 60 }) {
  const flags = new Set(existingFlags);

  // Break allowed max 60 minutes (or master setting)
  const maxLimit = Number(maxBreakDurationMinutes) > 0 ? Number(maxBreakDurationMinutes) : 60;
  if (durationMinutes > maxLimit) {
    flags.add(FLAG_TYPES.BREAK_EXCEEDED);
  }

  // Check if break finished past the allowed max end time
  if (maxBreakEnd && breakEndTime) {
    const breakDate = new Date(breakEndTime);
    const [maxH, maxM] = maxBreakEnd.split(':').map(Number);
    const witaParts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Makassar',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(breakDate);
    const breakH = parseInt(witaParts.find((p) => p.type === 'hour')?.value || '0', 10);
    const breakM = parseInt(witaParts.find((p) => p.type === 'minute')?.value || '0', 10);

    if (maxH === 1 && maxM === 0) {
      // 01:00 max break end for shift 2: if between 01:11 and 12:00 (with 10 min grace)
      if (breakH > 1 && breakH < 12) {
        flags.add(FLAG_TYPES.LATE_BREAK);
      } else if (breakH === 1 && breakM > GRACE_PERIOD_MINUTES) {
        flags.add(FLAG_TYPES.LATE_BREAK);
      }
    } else if (maxH === 16 && maxM === 0) {
      // 16:00 max break end for shift 1: if after 16:10 (with 10 min grace)
      if (breakH > 16 || (breakH === 16 && breakM > GRACE_PERIOD_MINUTES)) {
        flags.add(FLAG_TYPES.LATE_BREAK);
      }
    }
  }

  return Array.from(flags);
}

/**
 * Evaluates flags for a checkout event
 */
export function evaluateCheckoutFlags({
  checkinTime,
  checkoutTime,
  scheduledStart,
  scheduledEnd,
  scheduledHours,
  isFlexibleCheckout = 0,
  clientIp,
  lat,
  lng,
  distance,
  accuracy,
  wifiPass,
  geofenceRadius,
  existingFlags = [],
  division
}) {
  const flags = new Set(existingFlags);

  // Geofence check (Wi-Fi lock removed)
  if (distance !== null && geofenceRadius && distance > geofenceRadius) {
    if (accuracy && accuracy >= 500) {
      flags.add('FLAG_GPS_IMPRECISE (Perkiraan BTS)');
    } else {
      flags.add(FLAG_TYPES.OUTSIDE_GEOFENCE);
    }
  }

  // Early Check-Out:
  // Only evaluate if shift is NOT flexible checkout, division is NOT Management, and not a Flexible shift
  if (!isFlexibleCheckout && division !== 'Management' && scheduledStart !== 'FLEXIBLE') {
    if (scheduledEnd && scheduledEnd.includes(':')) {
      try {
        // 1. Get checkout clock time in WITA
        const d = new Date(checkoutTime);
        const formatter = new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Makassar',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false
        });
        const parts = formatter.formatToParts(d);
        const outH = parseInt(parts.find((p) => p.type === 'hour')?.value || '0', 10);
        const outM = parseInt(parts.find((p) => p.type === 'minute')?.value || '0', 10);
        const outTotalM = outH * 60 + outM;

        // 2. Parse scheduledEnd into minutes
        const [endH, endM] = scheduledEnd.split(':').map(Number);
        const schedEndTotalM = endH * 60 + endM;

        // 3. Detect overnight shifts (e.g. 18:30 - 03:00)
        let isOvernight = false;
        let schedStartTotalM = null;
        if (scheduledStart && scheduledStart.includes(':')) {
          const [startH, startM] = scheduledStart.split(':').map(Number);
          schedStartTotalM = startH * 60 + startM;
          if (schedEndTotalM < schedStartTotalM) {
            isOvernight = true;
          }
        }

        let diffMinutes = 0;
        if (!isOvernight) {
          // Daytime shift (e.g. 13:00 - 22:00 = 780m - 1320m)
          // If staff stayed past midnight (e.g. clocked out at 01:30 AM < schedStartTotalM):
          // they worked overtime past midnight, so adjust by +1440m
          const effectiveOutM = (schedStartTotalM !== null && outTotalM < schedStartTotalM) ? outTotalM + 1440 : outTotalM;
          diffMinutes = effectiveOutM - schedEndTotalM;
        } else {
          // Overnight shift (e.g. 18:30 - 03:00 = 1110m - 180m)
          // PM hours before midnight (e.g. 23:00 = 1380m) are adjusted to negative (-60m)
          const adjustedOutM = outTotalM >= 720 ? outTotalM - 1440 : outTotalM;
          diffMinutes = adjustedOutM - schedEndTotalM;
        }

        // If clock out is MORE THAN 10 minutes BEFORE scheduledEnd:
        if (diffMinutes < -GRACE_PERIOD_MINUTES) {
          flags.add(FLAG_TYPES.EARLY_CHECKOUT);
        }
      } catch (err) {
        console.warn('Early checkout calculation error:', err);
      }
    } else {
      // Fallback if scheduledEnd is missing: check duration against scheduledHours
      const start = new Date(checkinTime).getTime();
      const end = new Date(checkoutTime).getTime();
      const diffHours = (end - start) / (1000 * 60 * 60);
      const targetHours = scheduledHours || 8.0;
      const graceHours = GRACE_PERIOD_MINUTES / 60;
      if (diffHours < (targetHours - graceHours)) {
        flags.add(FLAG_TYPES.EARLY_CHECKOUT);
      }
    }
  }

  return Array.from(flags);
}

/**
 * Routine audit to detect open shifts exceeding cutoff (07:00 WITA) or >12 hours without checkout.
 * Auto-terminates forgotten sessions so staff can check in cleanly the next day without button conflict.
 */
export async function auditOpenShifts() {
  const now = new Date();
  const currentOpDate = getOperationalDateYMD(now);
  const nowIso = now.toISOString();

  // 1. Supabase Cloud audit and auto-close
  if (isSupabaseConfigured) {
    try {
      await cloudDb.autoCloseCutoffShifts();
    } catch (e) {
      console.warn('Supabase autoCloseCutoffShifts error:', e.message);
    }
    // Background auto-purge photos older than 60 days (throttled to once daily)
    autoPurgeOldAttendancePhotos(60).catch(err => {
      console.warn('Auto purge trigger note:', err.message);
    });
  }

  // 2. SQLite local audit and auto-close
  try {
    const openShifts = db.prepare(`SELECT * FROM shifts WHERE status != 'COMPLETED'`).all();

    for (const shift of openShifts) {
      const checkinDate = new Date(shift.checkin_time || shift.created_at);
      const elapsedHours = (now.getTime() - checkinDate.getTime()) / (1000 * 60 * 60);
      const isPastCutoff = (shift.date && shift.date < currentOpDate && elapsedHours >= 2) || (elapsedHours >= 18);

      let flags = [];
      try {
        flags = JSON.parse(shift.flags || '[]');
      } catch {
        flags = [];
      }

      if (isPastCutoff) {
        if (!flags.includes(FLAG_TYPES.MISSING_CHECKOUT)) {
          flags.push(FLAG_TYPES.MISSING_CHECKOUT);
        }
        let parsedNotes = {};
        try { parsedNotes = JSON.parse(shift.notes || '{}'); } catch {}
        parsedNotes.auto_closed_reason = 'CUTOFF_06_MISSED_CHECKOUT';
        parsedNotes.auto_closed_note = 'Lupa Check-Out Pulang (Sesi otomatis diakhiri pada cut off 06:00 WITA)';
        parsedNotes.auto_closed_at = nowIso;

        db.prepare(`
          UPDATE shifts 
          SET status = 'COMPLETED', duration_minutes = 540, flags = ?, notes = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(JSON.stringify(flags), JSON.stringify(parsedNotes), shift.id);
      } else if (elapsedHours > 12 && !flags.includes(FLAG_TYPES.MISSING_CHECKOUT)) {
        flags.push(FLAG_TYPES.MISSING_CHECKOUT);
        db.prepare(`UPDATE shifts SET flags = ?, updated_at = datetime('now') WHERE id = ?`).run(JSON.stringify(flags), shift.id);
      }
    }
  } catch (err) {
    console.warn('SQLite auditOpenShifts error:', err.message);
  }
}
