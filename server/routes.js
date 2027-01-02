import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { db, getSetting, setSetting, uploadsDir } from './db.js';
import { APP_SETTINGS_KEYS } from './settingsKeys.js';
import { calculateDistanceMeters, isWithinGeofence } from './geofence.js';
import { getClientIp, validateClientNetwork } from './network.js';
import { evaluateCheckinFlags, evaluateCheckoutFlags, evaluateBreakFlags, auditOpenShifts, FLAG_TYPES } from './flags.js';
import { isSupabaseConfigured, uploadPhotoToSupabase, resolveAttendancePhotoUrls, cloudDb, supabase, findStaffInSupabase, autoPurgeOldAttendancePhotos, getCloudEgressHealth, fetchAllSupabasePages } from './supabase.js';
import { detectShiftSchedule, getBreakCutoff, isBreakAllowedNow, getWitaTimeString, getWitaDateYMD, getOperationalDateYMD, getOperationalYesterdayYMD, getPointCycleInfo, getPointCycleFromKey, getRecentPointCycles } from './shifts.js';
import { computeLeaderboard } from './leaderboard.js';
import { readAuditLogs, recordAuditLog } from './auditLog.js';
import {
  getMonthPeriodBounds,
  aggregatePeriodPayrollMetrics,
  computePayslipBreakdown,
  normalizePayrollConfig,
  findOverlappingActiveLeave
} from '../src/utils/payrollRules.js';
import { isPointPlus } from './metricsHelper.js';
import { getVapidPublicKey, savePushSubscription, sendPushNotification, getSubscriptions } from './push.js';
import { createSystemSnapshot, listSystemBackups, restoreSystemSnapshot } from './backup.js';
import { LUCKYCAT_QUESTION_BANK, generateRandomWeeklyQuiz } from './quizBank.js';
import {
  MOMENTS_MAX_PHOTOS_PER_DAY,
  MOMENTS_RETENTION_DAYS,
  isCloudinaryConfigured,
  readMomentsPosts,
  writeMomentsPosts,
  uploadMomentPhoto,
  deleteMomentPhoto,
  pruneExpiredMoments,
  countStaffPhotoPostsToday,
  readMomentsStories,
  writeMomentsStories,
  pruneExpiredStories,
  resolveMomentPhotoUrl,
  getPortalgramLastSeen,
  markPortalgramSeen
} from './teamMoments.js';
import {
  getScheduleFloorsMap,
  setScheduleFloor,
  getRosterCaptains,
  setRosterCaptains,
  getRosterDivisionsMap,
  setStaffRosterDivision,
  resolveEffectiveRosterDivision,
  getAllRosterWeeks,
  getRosterWeek,
  overlayApprovedLeavesOnRosterWeek,
  saveRosterEntriesBulk,
  applyApprovedLeaveToRoster,
  removeLeaveFromRoster,
  copyPreviousWeekRoster,
  getSwapRequests,
  createSwapRequest,
  respondPeerSwapRequest,
  reviewSwapRequest,
  resolveRosterEntryForStaffDate,
  isSplitRosterEntry,
  resolveSplitSessionForTime,
  computeRosterAudit,
  computeExecutiveAnalytics,
  getToiletPicketAlerts,
  runShiftRemindersCycle,
  getMondayOfWeekYMD,
  addDaysYMD,
  getDefaultRosterStartYMD,
  getRosterWeekApprovals,
  saveRosterWeekApprovals,
  getRosterApprovalKey,
  getEffectiveWeekDivisionApproval,
  computeDailyShiftBriefing
} from './roster.js';

const router = express.Router();

// Real-Time Server-Sent Events (SSE) Client Pool & Supabase Realtime Broadcast
const sseClients = new Set();
let realtimeChannel = null;
if (isSupabaseConfigured && supabase && !process.env.VERCEL) {
  try {
    realtimeChannel = supabase.channel('app-realtime');
    realtimeChannel.subscribe();
  } catch {}
}

export function broadcastEvent(eventType, data = {}) {
  const message = `event: ${eventType}\ndata: ${JSON.stringify({ ...data, timestamp: Date.now() })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(message);
    } catch {
      sseClients.delete(client);
    }
  }

  // Cross-instance Realtime Broadcast over Supabase (Zero Vercel provisioned memory cost)
  if (isSupabaseConfigured && supabase) {
    try {
      const payload = { ...data, timestamp: Date.now() };
      if (realtimeChannel) {
        realtimeChannel.send({
          type: 'broadcast',
          event: eventType,
          payload
        }).catch(() => {});
      } else {
        const httpChannel = supabase.channel('app-realtime');
        httpChannel
          .httpSend(eventType, payload)
          .catch(() => {})
          .finally(() => {
            try { supabase.removeChannel(httpChannel); } catch {}
          });
      }
    } catch {}
  }
}

// SSE Connection Endpoint (Migrated to direct Supabase Realtime; closes immediately to avoid holding serverless functions open)
router.get('/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'close'
  });
  res.write(`event: connected\ndata: ${JSON.stringify({ message: 'Live Sync active via Supabase Realtime' })}\n\n`);
  res.end();
});

// Lightweight In-Memory Caches for Serverless (30-60s TTL to preserve Vercel compute & Supabase quota)
let schedulesCache = { data: null, ts: 0 };
let announcementsCache = { data: null, ts: 0 };
const staffPinCache = new Map();
const STAFF_PIN_CACHE_TTL_MS = 60000;

// ==========================================
// PUSH NOTIFICATION ROUTES
// ==========================================

// 1. Get VAPID Public Key for client subscription
router.get('/push/vapid-key', async (req, res) => {
  try {
    const publicKey = await getVapidPublicKey();
    res.json({ publicKey });
  } catch (err) {
    res.status(500).json({ error: 'Gagal memuat kunci notifikasi: ' + err.message });
  }
});

// 2. Subscribe staff device to push notifications
router.post('/push/subscribe', async (req, res) => {
  const { staffId, subscription, userAgent } = req.body;
  if (!staffId || !subscription) {
    return res.status(400).json({ error: 'staffId dan subscription wajib disertakan.' });
  }
  try {
    const result = await savePushSubscription({ staffId, subscription, userAgent });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2b. Check whether a staff member has at least one active push subscription
router.get('/push/status', async (req, res) => {
  const staffId = String(req.query.staffId || '').trim();
  const staffUuid = String(req.query.staffUuid || '').trim();
  if (!staffId && !staffUuid) {
    return res.status(400).json({ error: 'staffId wajib disertakan.' });
  }
  try {
    const allSubs = await getSubscriptions();
    const idSet = new Set([staffId, staffUuid].filter(Boolean));
    const count = (allSubs || []).filter((s) => idSet.has(String(s.staff_id))).length;
    res.json({ subscribed: count > 0, count });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Send test push notification
router.post('/push/test', async (req, res) => {
  const { staffId } = req.body;
  try {
    const result = await sendPushNotification({
      staffIds: staffId ? [String(staffId)] : 'ALL',
      title: '🔔 Notifikasi JP & LuckyCat Aktif!',
      body: 'Push notification berhasil terpasang di HP Anda persis seperti pesan WhatsApp.',
      url: '/',
      tag: 'test-notification'
    });
    res.json({ success: true, result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// SYSTEM HEALTH & DISASTER RECOVERY ROUTES
// ==========================================

// 1. Health Check Endpoint
router.get('/health', async (req, res) => {
  const isSupaAlive = isSupabaseConfigured && Boolean(supabase);
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    supabase: isSupaAlive,
    uptime: process.uptime(),
    venueName: getSetting('venue_name') || 'JP Karaoke & LuckyCat Outlets'
  });
});

const pinAttemptMap = new Map();
const PIN_RATE_WINDOW_MS = 10 * 60 * 1000;
const PIN_RATE_MAX_FAILS = 10;

function getPinRateKey(req, scope) {
  const ip = getClientIp(req) || 'unknown';
  return `${scope}:${ip}`;
}

function isPinRateLimited(req, scope) {
  const key = getPinRateKey(req, scope);
  const rec = pinAttemptMap.get(key);
  if (!rec) return false;
  if (Date.now() > rec.resetAt) {
    pinAttemptMap.delete(key);
    return false;
  }
  return rec.fails >= PIN_RATE_MAX_FAILS;
}

function recordPinFailure(req, scope) {
  const key = getPinRateKey(req, scope);
  const now = Date.now();
  const rec = pinAttemptMap.get(key);
  if (!rec || now > rec.resetAt) {
    pinAttemptMap.set(key, { fails: 1, resetAt: now + PIN_RATE_WINDOW_MS });
  } else {
    rec.fails += 1;
  }
}

function clearPinFailures(req, scope) {
  pinAttemptMap.delete(getPinRateKey(req, scope));
}

function extractManagerPin(req) {
  return String(
    req.headers['x-manager-pin'] ||
      req.headers['x-admin-pin'] ||
      req.body?.pin ||
      req.body?.managerPin ||
      req.query?.pin ||
      ''
  ).trim();
}

async function requireManager(req, res, next) {
  const pin = extractManagerPin(req);
  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized) {
    return res.status(403).json({ error: 'Akses ditolak: Otorisasi Manager diperlukan.' });
  }
  req.managerAuth = auth;
  return next();
}

async function requireFullManager(req, res, next) {
  const pin = extractManagerPin(req);
  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized || auth.role !== 'MANAGER') {
    return res.status(403).json({ error: 'Akses ditolak: Khusus Full Manager / Owner.' });
  }
  req.managerAuth = auth;
  req.adminAuth = auth;
  return next();
}

async function requireManagerOrCaptain(req, res, next) {
  const mgrPin = extractManagerPin(req);
  if (mgrPin) {
    const auth = await verifyManagementAuth(mgrPin);
    if (auth.authorized) {
      req.managerAuth = auth;
      return next();
    }
  }
  const staffId = req.body?.staffId || req.headers['x-staff-id'];
  const staffPin = String(req.body?.staffPin || req.headers['x-staff-pin'] || '').trim();
  if (staffId && staffPin) {
    try {
      const captains = await getRosterCaptains();
      const capSet = new Set((captains || []).map((c) => String(c).trim().toUpperCase()));
      let st = null;
      if (isSupabaseConfigured) {
        st = await findStaffInSupabase(staffId);
      }
      if (!st) {
        st = db.prepare('SELECT * FROM staff WHERE (id = ? OR uuid = ?) AND is_active = 1').get(String(staffId), String(staffId));
      }
      const keys = st ? [st.id, st.legacy_code, st.uuid].filter(Boolean).map((k) => String(k).trim().toUpperCase()) : [];
      if (st && st.is_active !== false && st.is_active !== 0 && String(st.pin || '').trim() === staffPin && keys.some((k) => capSet.has(k))) {
        req.captainAuth = { staffId: st.legacy_code || st.id, name: st.name };
        return next();
      }
    } catch {}
  }
  return res.status(403).json({ error: 'Akses ditolak: Diperlukan otorisasi Manager atau Captain.' });
}

// 2. List Disaster Recovery Backups
router.get('/admin/backups', requireManager, async (req, res) => {
  try {
    const backups = await listSystemBackups();
    res.json({ success: true, backups });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 3. Create Backup Snapshot (Manager Pin Required)
router.post('/admin/backups/snapshot', async (req, res) => {
  const { pin, createdBy } = req.body || {};
  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized) {
    return res.status(403).json({ error: 'Akses ditolak: PIN Manager salah.' });
  }
  try {
    const snapshot = await createSystemSnapshot(createdBy || auth.reviewerName);
    res.json(snapshot);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 4. Restore Backup Snapshot (Manager Pin Required)
router.post('/admin/backups/restore', async (req, res) => {
  const { pin, backupId } = req.body || {};
  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized) {
    return res.status(403).json({ error: 'Akses ditolak: PIN Manager salah.' });
  }
  try {
    const result = await restoreSystemSnapshot(backupId);
    await recordAuditLog({
      actor: auth.reviewerName || 'Manager',
      role: auth.role || 'MANAGER',
      action: 'BACKUP_RESTORE',
      target: String(backupId || 'snapshot'),
      detail: 'Restore snapshot cadangan sistem.'
    }).catch(() => {});
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 5. Auto-Purge Old Attendance Photos (>60 Days) Manual Trigger (Manager Pin Required)
router.post('/admin/photos/purge', async (req, res) => {
  const { pin, retentionDays = 60 } = req.body || {};
  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized) {
    return res.status(403).json({ error: 'Akses ditolak: PIN Manager salah.' });
  }
  try {
    const result = await autoPurgeOldAttendancePhotos(Number(retentionDays) || 60, true);
    await recordAuditLog({
      actor: auth.reviewerName || 'Manager',
      role: auth.role || 'MANAGER',
      action: 'PHOTO_PURGE',
      target: `>${Number(retentionDays) || 60} hari`,
      detail: `Manual purge foto absensi lama (${result?.deletedCount ?? 0} foto).`
    }).catch(() => {});
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 5. Emergency Bypass / Fault Switch Check-in (Kamera / Hardware Rusak)
router.post('/admin/emergency-bypass', async (req, res) => {
  const { pin, staffId, actionType = 'checkin', reason, reviewerName } = req.body || {};
  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized) {
    return res.status(403).json({ error: 'Akses ditolak: PIN Manager salah.' });
  }

  try {
    let staff = null;
    if (isSupabaseConfigured) {
      staff = await findStaffInSupabase(staffId);
    }
    if (!staff) {
      staff = db.prepare('SELECT * FROM staff WHERE id = ? OR uuid = ? OR name LIKE ?').get(staffId, staffId, `%${staffId}%`);
    }
    if (!staff) return res.status(404).json({ error: 'Staf tidak ditemukan.' });

    const localStaffId = String(staff.legacy_code || staff.id);
    const staffUuid = staff.uuid || (typeof staff.id === 'string' && staff.id.includes('-') ? staff.id : null);

    // 1. Ensure staff row is in SQLite staff table to eliminate FOREIGN KEY constraint error
    try {
      db.pragma('foreign_keys = OFF');
      db.prepare(`
        INSERT OR REPLACE INTO staff (id, name, venue, division, role, department, pin, shift_start, shift_end, standard_hours, is_active, uuid)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        localStaffId,
        staff.name,
        staff.venue || 'LuckyCat',
        staff.division || 'Server and Cashier',
        staff.role || 'Staff',
        staff.department || staff.division || 'Floor',
        staff.pin || '',
        staff.shift_start || '13:00',
        staff.shift_end || '22:00',
        staff.standard_hours || 8.5,
        staff.is_active ? 1 : 0,
        staffUuid
      );
      if (staffUuid && staffUuid !== localStaffId) {
        db.prepare(`
          INSERT OR REPLACE INTO staff (id, name, venue, division, role, department, pin, shift_start, shift_end, standard_hours, is_active, uuid)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          staffUuid,
          staff.name,
          staff.venue || 'LuckyCat',
          staff.division || 'Server and Cashier',
          staff.role || 'Staff',
          staff.department || staff.division || 'Floor',
          staff.pin || '',
          staff.shift_start || '13:00',
          staff.shift_end || '22:00',
          staff.standard_hours || 8.5,
          staff.is_active ? 1 : 0,
          staffUuid
        );
      }
    } catch (e) {
      console.warn('Mirror staff to SQLite error in bypass:', e.message);
    }

    const now = new Date();
    const bypassFlags = ['FLAG_MANUAL_ADMIN_OVERRIDE'];
    const notes = {
      is_manual_override: true,
      override_reason: reason || 'Kamera/Hardware staf bermasalah',
      authorized_by: reviewerName || auth.reviewerName || 'Operational Manager',
      authorized_at: now.toISOString()
    };
    const dateStr = getOperationalDateYMD(now.toISOString());

    if (actionType === 'checkout') {
      db.prepare(`
        UPDATE shifts
        SET checkout_time = ?, status = 'COMPLETED', flags = ?, notes = ?, updated_at = ?
        WHERE (staff_id = ? OR staff_id = ?) AND status != 'COMPLETED'
      `).run(now.toISOString(), JSON.stringify(bypassFlags), JSON.stringify(notes), now.toISOString(), localStaffId, String(staff.id));

      if (isSupabaseConfigured && supabase) {
        try {
          await supabase
            .from('attendance_logs')
            .update({
              check_out_time: now.toISOString(),
              status: 'COMPLETED',
              flags: bypassFlags,
              notes: JSON.stringify(notes),
              updated_at: now.toISOString()
            })
            .eq('staff_id', staffUuid || staff.id)
            .neq('status', 'COMPLETED');
        } catch (e) {
          console.warn('Supabase checkout bypass error:', e.message);
        }
      }
    } else if (actionType === 'break_start') {
      db.prepare(`
        UPDATE shifts
        SET break_status = 'ON_BREAK', break_start_time = ?, flags = ?, notes = ?, updated_at = ?
        WHERE (staff_id = ? OR staff_id = ?) AND status != 'COMPLETED'
      `).run(now.toISOString(), JSON.stringify(bypassFlags), JSON.stringify(notes), now.toISOString(), localStaffId, String(staff.id));

      if (isSupabaseConfigured && supabase) {
        try {
          const { data: openAtt } = await supabase
            .from('attendance_logs')
            .select('id')
            .eq('staff_id', staffUuid || staff.id)
            .neq('status', 'COMPLETED')
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (openAtt?.id) {
            await cloudDb.recordBreakStart({ attendanceId: openAtt.id, staffId: staffUuid || staff.id, photoUrl: null });
          }
        } catch {}
      }
    } else if (actionType === 'break_end') {
      db.prepare(`
        UPDATE shifts
        SET break_status = 'COMPLETED', break_end_time = ?, flags = ?, notes = ?, updated_at = ?
        WHERE (staff_id = ? OR staff_id = ?) AND status != 'COMPLETED'
      `).run(now.toISOString(), JSON.stringify(bypassFlags), JSON.stringify(notes), now.toISOString(), localStaffId, String(staff.id));

      if (isSupabaseConfigured && supabase) {
        try {
          const { data: openAtt } = await supabase
            .from('attendance_logs')
            .select('id')
            .eq('staff_id', staffUuid || staff.id)
            .neq('status', 'COMPLETED')
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (openAtt?.id) {
            await cloudDb.recordBreakEnd({ attendanceId: openAtt.id, staffId: staffUuid || staff.id, photoUrl: null, durationMinutes: 0, flags: bypassFlags });
          }
        } catch {}
      }
    } else {
      // actionType === 'checkin'
      try {
        db.pragma('foreign_keys = OFF');
        const existing = db.prepare(`
          SELECT id FROM shifts WHERE (staff_id = ? OR staff_id = ?) AND status != 'COMPLETED'
        `).get(localStaffId, String(staff.id));

        if (existing) {
          db.prepare(`
            UPDATE shifts
            SET flags = ?, notes = ?, updated_at = ?
            WHERE id = ?
          `).run(JSON.stringify(bypassFlags), JSON.stringify(notes), now.toISOString(), existing.id);
        } else {
          db.prepare(`
            INSERT INTO shifts (staff_id, date, scheduled_start, scheduled_end, checkin_time, checkin_lat, checkin_lng, status, flags, notes, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'IN_PROGRESS', ?, ?, ?)
          `).run(
            localStaffId,
            dateStr,
            staff.shift_start || '13:00',
            staff.shift_end || '22:00',
            now.toISOString(),
            getSetting('venue_lat') || -8.780981,
            getSetting('venue_lng') || 115.176863,
            JSON.stringify(bypassFlags),
            JSON.stringify(notes),
            now.toISOString()
          );
        }
      } catch (e) {
        console.warn('SQLite shift bypass insert note:', e.message);
      }

      if (isSupabaseConfigured && supabase) {
        try {
          const { data: supaActive } = await supabase
            .from('attendance_logs')
            .select('id')
            .eq('staff_id', staffUuid || staff.id)
            .neq('status', 'COMPLETED')
            .maybeSingle();

          if (supaActive) {
            await supabase
              .from('attendance_logs')
              .update({
                flags: bypassFlags,
                notes: JSON.stringify(notes),
                status: 'ON_DUTY',
                updated_at: now.toISOString()
              })
              .eq('id', supaActive.id);
          } else {
            await supabase
              .from('attendance_logs')
              .insert([{
                staff_id: staffUuid || staff.id,
                shift_date: dateStr,
                check_in_time: now.toISOString(),
                check_in_lat: getSetting('venue_lat') || -8.780981,
                check_in_lng: getSetting('venue_lng') || 115.176863,
                status: 'ON_DUTY',
                flags: bypassFlags,
                notes: JSON.stringify(notes)
              }]);
          }
        } catch (e) {
          console.warn('Supabase checkin bypass note:', e.message);
        }
      }
    }

    broadcastEvent('SHIFT_UPDATE', { action: 'BYPASS_PUNCH', staffId: localStaffId });

    return res.json({
      success: true,
      message: `Otorisasi darurat (${actionType}) untuk ${staff.name} berhasil dicatat. Staf langsung aktif tanpa perlu selfie kamera.`,
      staff: staff.name
    });
  } catch (err) {
    console.error('Error during emergency-bypass:', err);
    return res.status(500).json({ error: 'Gagal memproses bypass: ' + err.message });
  }
});

// Helper to save base64 photo to disk
function saveBase64Photo(dataUrl, prefix = 'photo') {
  if (!dataUrl || !dataUrl.startsWith('data:image')) {
    return null;
  }
  const matches = dataUrl.match(/^data:image\/([a-zA-Z0-9]+);base64,(.+)$/);
  if (!matches || matches.length !== 3) {
    return null;
  }
  const ext = matches[1] === 'jpeg' ? 'jpg' : matches[1];
  const buffer = Buffer.from(matches[2], 'base64');
  if (buffer.length < 500) {
    console.warn('Local photo buffer too small to be valid image:', buffer.length);
    return null;
  }
  const filename = `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${ext}`;
  const filepath = path.join(uploadsDir, filename);
  fs.writeFileSync(filepath, buffer);
  return `/uploads/${filename}`;
}

// Unified photo saver: uploads directly to Supabase Storage if configured, or falls back to local disk
async function savePhoto(dataUrl, prefix = 'photo') {
  if (typeof dataUrl === 'string' && (dataUrl.startsWith('http://') || dataUrl.startsWith('https://'))) {
    return dataUrl;
  }
  if (isCloudinaryConfigured()) {
    try {
      const cloudResult = await uploadMomentPhoto(dataUrl, prefix);
      const cloudUrl = typeof cloudResult === 'string' ? cloudResult : cloudResult?.url;
      if (cloudUrl) return cloudUrl;
    } catch (err) {
      console.warn('Cloudinary upload fallback:', err.message);
    }
  }
  if (isSupabaseConfigured) {
    try {
      const cloudUrl = await uploadPhotoToSupabase(dataUrl, prefix);
      if (cloudUrl) return cloudUrl;
    } catch (err) {
      console.warn('Supabase storage upload fallback to local disk:', err.message);
    }
  }
  return saveBase64Photo(dataUrl, prefix);
}

// Helper: Record Admin Login Audit Trail
async function recordAdminLogin({ role, staffName, req }) {
  try {
    const now = new Date().toISOString();
    const id = `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const userAgent = req?.headers ? (req.headers['user-agent'] || '') : '';
    const ip = req?.ip || req?.socket?.remoteAddress || '';

    // 1. Local SQLite
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS admin_login_logs (
          id TEXT PRIMARY KEY,
          role TEXT NOT NULL,
          staff_name TEXT NOT NULL,
          ip_address TEXT,
          user_agent TEXT,
          login_at TEXT DEFAULT (datetime('now'))
        );
      `);
      db.prepare(`
        INSERT INTO admin_login_logs (id, role, staff_name, ip_address, user_agent, login_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(id, role, staffName, ip, userAgent, now);
    } catch (eSql) {
      console.warn('SQLite admin login log note:', eSql.message);
    }

    // 2. Cloud Supabase app_settings sync (keep last 100 entries)
    if (isSupabaseConfigured) {
      try {
        const existingLogs = (await cloudDb.getSetting('admin_login_logs')) || [];
        const updatedLogs = [
          { id, role, staff_name: staffName, ip_address: ip, user_agent: userAgent, login_at: now },
          ...existingLogs
        ].slice(0, 100);
        await cloudDb.saveSetting('admin_login_logs', updatedLogs, 'Log riwayat login Manager & Assistant Manager');
      } catch (eSupa) {
        console.warn('Supabase admin login log note:', eSupa.message);
      }
    }
  } catch (err) {
    console.warn('recordAdminLogin warning:', err.message);
  }
}

// 1. Admin PIN Verification Endpoint (Full Manager PIN: 8980 | Assistant Manager / View Only PIN: 7070 or Management Staff PIN)
router.post('/admin/verify', async (req, res) => {
  if (isPinRateLimited(req, 'admin_verify')) {
    return res.status(429).json({ error: 'Terlalu banyak percobaan PIN gagal. Coba lagi dalam 10 menit.' });
  }
  const { pin } = req.body;
  if (!pin || !pin.trim()) {
    return res.status(400).json({ error: 'PIN wajib diisi.' });
  }

  const cleanPin = pin.trim();
  let adminPin = (process.env.ADMIN_PIN || getSetting('admin_pin') || '').trim();
  let supervisorPin = (process.env.SUPERVISOR_PIN || getSetting('supervisor_pin') || '').trim();
  if (isSupabaseConfigured) {
    try {
      const { data: supaPins } = await supabase
        .from('app_settings')
        .select('key, value')
        .in('key', ['admin_pin', 'supervisor_pin']);
      for (const row of supaPins || []) {
        const val = typeof row.value === 'string' ? row.value.replace(/"/g, '').trim() : String(row.value || '').trim();
        if (!val) continue;
        if (row.key === 'admin_pin') adminPin = val;
        if (row.key === 'supervisor_pin') supervisorPin = val;
      }
    } catch {}
  }

  if (adminPin && cleanPin === adminPin) {
    clearPinFailures(req, 'admin_verify');
    const mgrName = 'Operational Manager';
    recordAdminLogin({ role: 'OPERATIONAL_MANAGER', staffName: mgrName, req });
    return res.json({
      success: true,
      role: 'MANAGER',
      canEdit: true,
      staffName: mgrName,
      message: 'Operational Manager Full Access authenticated successfully',
      token: 'admin-authorized-session-token'
    });
  }

  if (supervisorPin && cleanPin === supervisorPin) {
    clearPinFailures(req, 'admin_verify');
    recordAdminLogin({ role: 'ASSISTANT_MANAGER', staffName: 'Assistant Manager', req });
    return res.json({
      success: true,
      role: 'VIEW_ONLY',
      canEdit: false,
      staffName: 'Assistant Manager',
      message: 'Assistant Manager (View Only) authenticated successfully',
      token: 'viewonly-authorized-session-token'
    });
  }

  // Helper to determine if a staff member belongs to strict View-Only division
  const isStrictViewOnlyStaff = (staff) => {
    if (!staff) return false;
    const div = (staff.division || '').trim().toLowerCase();
    const role = (staff.role || '').trim().toLowerCase();
    return (
      div === 'view only' ||
      div.includes('view only') ||
      role.includes('view only') ||
      role.includes('viewer')
    );
  };

  // Helper to determine if a staff member qualifies for View-Only Manager access
  const isManagementStaff = (staff) => {
    if (!staff) return false;
    const div = (staff.division || '').trim().toLowerCase();
    const role = (staff.role || '').trim().toLowerCase();
    return (
      div === 'management' ||
      role.includes('manager') ||
      role.includes('asst') ||
      role.includes('asisten') ||
      role.includes('supervisor') ||
      role.includes('spv') ||
      role.includes('pengawas')
    );
  };

  // 3. Check if PIN belongs to any View-Only or Management staff in Supabase Cloud
  if (isSupabaseConfigured) {
    try {
      const { data: supaStaffList, error: supaErr } = await supabase
        .from('staff')
        .select('name, role, division, is_active')
        .eq('pin', cleanPin);

      if (!supaErr && supaStaffList && supaStaffList.length > 0) {
        const viewerStaff = supaStaffList.find((s) => s.is_active && isStrictViewOnlyStaff(s));
        if (viewerStaff) {
          recordAdminLogin({ role: 'VIEW_ONLY', staffName: viewerStaff.name, req });
          return res.json({
            success: true,
            role: 'VIEW_ONLY',
            strictViewOnly: true,
            canEdit: false,
            staffName: viewerStaff.name,
            division: viewerStaff.division || 'View Only',
            message: `${viewerStaff.name} (View Only - Tanpa Akses Edit) authenticated successfully`,
            token: 'viewonly-authorized-session-token'
          });
        }

        const mgmtStaff = supaStaffList.find((s) => s.is_active && isManagementStaff(s));
        if (mgmtStaff) {
          recordAdminLogin({ role: 'ASSISTANT_MANAGER', staffName: mgmtStaff.name, req });
          return res.json({
            success: true,
            role: 'VIEW_ONLY',
            canEdit: false,
            staffName: mgmtStaff.name,
            message: `${mgmtStaff.name} (Assistant Manager View Only) authenticated successfully`,
            token: 'viewonly-authorized-session-token'
          });
        }
      }
    } catch (e) {
      console.warn('Supabase mgmt admin check note:', e.message);
    }
  }

  // 4. Check SQLite fallback for View-Only or Management staff
  try {
    const localStaffList = db.prepare(`
      SELECT name, role, division, is_active FROM staff WHERE pin = ? AND is_active = 1
    `).all(cleanPin);

    const localViewer = localStaffList.find((s) => isStrictViewOnlyStaff(s));
    if (localViewer) {
      recordAdminLogin({ role: 'VIEW_ONLY', staffName: localViewer.name, req });
      return res.json({
        success: true,
        role: 'VIEW_ONLY',
        strictViewOnly: true,
        canEdit: false,
        staffName: localViewer.name,
        division: localViewer.division || 'View Only',
        message: `${localViewer.name} (View Only - Tanpa Akses Edit) authenticated successfully`,
        token: 'viewonly-authorized-session-token'
      });
    }

    const localMgmt = localStaffList.find((s) => isManagementStaff(s));
    if (localMgmt) {
      recordAdminLogin({ role: 'ASSISTANT_MANAGER', staffName: localMgmt.name, req });
      return res.json({
        success: true,
        role: 'VIEW_ONLY',
        canEdit: false,
        staffName: localMgmt.name,
        message: `${localMgmt.name} (Assistant Manager View Only) authenticated successfully`,
        token: 'viewonly-authorized-session-token'
      });
    }
  } catch (e) {
    console.warn('SQLite local mgmt check note:', e.message);
  }

  return res.status(401).json({ error: 'PIN Manager / Assistant Manager salah. Akses ditolak.' });
});

// ==========================================
// AUDIT LOGS & LIVE PRESENCE
// ==========================================

// Get Manager & Assistant Manager Login Audit Logs (Strictly Operational Manager access)
router.get('/admin/login-logs', async (req, res) => {
  try {
    let logs = [];
    if (isSupabaseConfigured) {
      try {
        const supaLogs = await cloudDb.getSetting('admin_login_logs');
        if (Array.isArray(supaLogs) && supaLogs.length > 0) {
          logs = supaLogs;
        }
      } catch {}
    }
    if (logs.length === 0) {
      try {
        db.exec(`
          CREATE TABLE IF NOT EXISTS admin_login_logs (
            id TEXT PRIMARY KEY,
            role TEXT NOT NULL,
            staff_name TEXT NOT NULL,
            ip_address TEXT,
            user_agent TEXT,
            login_at TEXT DEFAULT (datetime('now'))
          );
        `);
        logs = db.prepare('SELECT * FROM admin_login_logs ORDER BY login_at DESC LIMIT 100').all();
      } catch {}
    }
    return res.json({ success: true, logs });
  } catch (err) {
    return res.status(500).json({ error: 'Gagal memuat log login: ' + err.message });
  }
});

// Presence In-Memory & Cloud Cache
const presenceMap = new Map();

router.post('/presence/heartbeat', async (req, res) => {
  try {
    const { id, name, role, venue, type } = req.body || {};
    if (!id || !name) {
      return res.status(400).json({ error: 'Data kehadiran tidak lengkap (id dan name wajib).' });
    }

    const now = Date.now();
    const nowIso = new Date().toISOString();
    const entry = {
      id: String(id),
      name: String(name),
      role: role || 'Staff',
      venue: venue || 'JP Karaoke',
      type: type || 'STAFF', // 'STAFF' | 'ASSISTANT_MANAGER' | 'MANAGER'
      lastSeen: now,
      lastSeenIso: nowIso
    };

    presenceMap.set(String(id), entry);

    // Also persist to SQLite
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS staff_presence (
          id TEXT PRIMARY KEY,
          type TEXT NOT NULL,
          name TEXT NOT NULL,
          role TEXT,
          venue TEXT,
          last_seen TEXT NOT NULL,
          last_seen_ms INTEGER NOT NULL
        );
      `);
      db.prepare(`
        INSERT INTO staff_presence (id, type, name, role, venue, last_seen, last_seen_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          role = excluded.role,
          venue = excluded.venue,
          last_seen = excluded.last_seen,
          last_seen_ms = excluded.last_seen_ms
      `).run(entry.id, entry.type, entry.name, entry.role, entry.venue, entry.lastSeenIso, entry.lastSeen);
    } catch {}

    return res.json({ success: true, timestamp: nowIso });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// Get Live Presence (All staff + Assistant Manager)
router.get('/presence', async (req, res) => {
  try {
    const now = Date.now();
    const thresholdMs = 90 * 1000; // 90 seconds = online

    // Restore from SQLite if memory is empty
    if (presenceMap.size === 0) {
      try {
        db.exec(`
          CREATE TABLE IF NOT EXISTS staff_presence (
            id TEXT PRIMARY KEY,
            type TEXT NOT NULL,
            name TEXT NOT NULL,
            role TEXT,
            venue TEXT,
            last_seen TEXT NOT NULL,
            last_seen_ms INTEGER NOT NULL
          );
        `);
        const rows = db.prepare('SELECT * FROM staff_presence').all();
        for (const r of rows) {
          presenceMap.set(String(r.id), {
            id: String(r.id),
            name: r.name,
            role: r.role,
            venue: r.venue,
            type: r.type,
            lastSeen: r.last_seen_ms,
            lastSeenIso: r.last_seen
          });
        }
      } catch {}
    }

    // Load active staff roster to ensure everyone has a presence slot
    let allStaff = [];
    if (isSupabaseConfigured) {
      try {
        allStaff = (await cloudDb.getStaff('ALL')) || [];
      } catch {}
    }
    if (allStaff.length === 0) {
      allStaff = db.prepare('SELECT id, name, role, venue, is_active FROM staff WHERE is_active = 1').all();
    }

    const presenceList = [];

    // 1. Map staff members
    for (const st of allStaff) {
      const p = presenceMap.get(String(st.id));
      const isOnline = p ? (now - p.lastSeen < thresholdMs) : false;
      presenceList.push({
        id: String(st.id),
        name: st.name,
        role: st.role,
        venue: st.venue,
        type: 'STAFF',
        isOnline,
        lastSeenIso: p?.lastSeenIso || null
      });
    }

    // 2. Map Assistant Manager & Management accounts
    for (const [key, p] of presenceMap.entries()) {
      if (p.type === 'ASSISTANT_MANAGER' || p.type === 'MANAGER') {
        const isOnline = now - p.lastSeen < thresholdMs;
        presenceList.push({
          id: p.id,
          name: p.name,
          role: p.role,
          venue: p.venue,
          type: p.type,
          isOnline,
          lastSeenIso: p.lastSeenIso
        });
      }
    }

    return res.json({
      success: true,
      presence: presenceList,
      onlineCount: presenceList.filter(p => p.isOnline).length,
      totalCount: presenceList.length
    });
  } catch (err) {
    return res.status(500).json({ error: 'Gagal memuat status presence: ' + err.message });
  }
});

// Daily Egress Bandwidth & Cloud Health Check Endpoint
router.get('/system/cloud-health', async (req, res) => {
  try {
    const health = await getCloudEgressHealth();
    return res.json(health);
  } catch (err) {
    return res.status(500).json({ error: 'Gagal memeriksa status cloud health: ' + err.message });
  }
});

// Official Synchronized Application Time Endpoint (Prevents Phone Time Manipulation)
router.get('/server-time', (req, res) => {
  const now = new Date();
  res.json({
    serverTime: now.toISOString(),
    timestamp: now.getTime(),
    timezone: 'Asia/Makassar'
  });
});

// 2. Network Status Check
router.get('/network-status', (req, res) => {
  const clientIp = getClientIp(req);
  const allowedSubnets = getSetting('allowed_subnets') || [];
  const enforceWifi = getSetting('enforce_wifi') || 0;
  const validation = validateClientNetwork(clientIp, allowedSubnets);

  res.json({
    clientIp,
    isMatch: validation.isMatch,
    matchedSubnet: validation.matchedSubnet,
    enforceWifi: Boolean(enforceWifi),
    venueName: getSetting('venue_name'),
    allowedSubnets,
    serverTime: new Date().toISOString()
  });
});

let lastSchedulesCloudSyncAt = 0;
const SCHEDULES_CLOUD_SYNC_TTL_MS = 5 * 60 * 1000;

export async function syncShiftSchedulesFromCloud(force = false) {
  if (!isSupabaseConfigured) return;
  const nowMs = Date.now();
  if (!force && nowMs - lastSchedulesCloudSyncAt < SCHEDULES_CLOUD_SYNC_TTL_MS) return;
  lastSchedulesCloudSyncAt = nowMs;
  try {
    const [{ data: cloudSchedules, error: schedErr }, { data: bwRow }] = await Promise.all([
      supabase
        .from('shift_schedules')
        .select('*')
        .order('venue', { ascending: true })
        .order('division', { ascending: true })
        .order('shift_number', { ascending: true }),
      supabase
        .from('app_settings')
        .select('value')
        .eq('key', 'shift_break_windows')
        .maybeSingle()
    ]);

    if (!schedErr && Array.isArray(cloudSchedules) && cloudSchedules.length > 0) {
      const breakWindows = (bwRow && bwRow.value && typeof bwRow.value === 'object') ? bwRow.value : {};

      db.prepare('DELETE FROM shift_schedules').run();

      const insert = db.prepare(`
        INSERT INTO shift_schedules (id, venue, division, shift_number, name, start_time, end_time, is_flexible_checkout, allows_break, max_break_end, break_start_time, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const s of cloudSchedules) {
        const normVenue = s.venue ? (s.venue.replace(/\s+/g, '').toLowerCase() === 'luckycat' ? 'LuckyCat' : s.venue) : 'LuckyCat';
        const bw = breakWindows[String(s.id)] || {};
        insert.run(
          s.id,
          normVenue,
          s.division,
          s.shift_number,
          s.name,
          s.start_time,
          s.end_time,
          s.is_flexible_checkout ? 1 : 0,
          s.allows_break ? 1 : 0,
          bw.max_break_end || s.max_break_end || null,
          bw.break_start_time || s.break_start_time || null,
          s.updated_at || new Date().toISOString()
        );
      }
      schedulesCache = { data: null, ts: 0 };
    }
  } catch (err) {
    console.warn('syncShiftSchedulesFromCloud error:', err.message);
  }
}

// 3. Shift Schedules Management (Timing Editor)
router.get('/schedules', async (req, res) => {
  const nowMs = Date.now();
  if (schedulesCache.data && nowMs - schedulesCache.ts < 60000) {
    return res.json(schedulesCache.data);
  }

  if (isSupabaseConfigured) {
    await syncShiftSchedulesFromCloud();
  }

  const floorsMap = await getScheduleFloorsMap().catch(() => ({}));
  let schedules = db.prepare('SELECT * FROM shift_schedules ORDER BY venue ASC, division ASC, shift_number ASC').all();
  // Ensure normalized venue + floor metadata
  schedules = schedules.map((s) => ({
    ...s,
    venue: s.venue && s.venue.replace(/\s+/g, '').toLowerCase() === 'luckycat' ? 'LuckyCat' : s.venue,
    floor: floorsMap[String(s.id)] || ''
  }));

  schedulesCache = { data: schedules, ts: Date.now() };
  res.json(schedules);
});

router.post('/schedules', requireManager, async (req, res) => {
  schedulesCache = { data: null, ts: 0 };
  const { venue, division, shift_number, name, start_time, end_time, is_flexible_checkout, allows_break, max_break_end, break_start_time, floor } = req.body;

  if (!division || !start_time || !end_time) {
    return res.status(400).json({ error: 'Division, start time, and end time are required' });
  }

  const normVenue = venue && venue.replace(/\s+/g, '').toLowerCase() === 'luckycat' ? 'LuckyCat' : (venue || 'LuckyCat');
  const shiftName = name || `Shift ${shift_number || 1}`;
  const shiftNum = parseInt(shift_number, 10) || 1;

  try {
    let cloudId = null;

    if (isSupabaseConfigured) {
      try {
        const { data: inserted, error: insErr } = await supabase.from('shift_schedules').insert({
          venue: normVenue,
          division: division.trim(),
          shift_number: shiftNum,
          name: shiftName.trim(),
          start_time: start_time.trim(),
          end_time: end_time.trim(),
          is_flexible_checkout: Boolean(is_flexible_checkout),
          allows_break: Boolean(allows_break),
          max_break_end: max_break_end ? max_break_end.trim().substring(0, 10) : null
        }).select().single();

        if (!insErr && inserted) {
          cloudId = inserted.id;
        }
      } catch (e) {
        console.warn('Supabase insert schedule note:', e.message);
      }
    }

    const info = db.prepare(`
      INSERT INTO shift_schedules (id, venue, division, shift_number, name, start_time, end_time, is_flexible_checkout, allows_break, max_break_end, break_start_time)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      cloudId,
      normVenue,
      division.trim(),
      shiftNum,
      shiftName.trim(),
      start_time.trim(),
      end_time.trim(),
      is_flexible_checkout ? 1 : 0,
      allows_break ? 1 : 0,
      max_break_end ? max_break_end.trim() : null,
      break_start_time ? break_start_time.trim() : null
    );

    const assignedId = cloudId || info.lastInsertRowid;

    if (floor !== undefined) {
      await setScheduleFloor(assignedId, floor).catch(() => {});
    }

    if (isSupabaseConfigured) {
      try {
        const { data: bwRow } = await supabase.from('app_settings').select('value').eq('key', 'shift_break_windows').maybeSingle();
        const currentBw = (bwRow && bwRow.value && typeof bwRow.value === 'object') ? bwRow.value : {};
        currentBw[String(assignedId)] = {
          allows_break: allows_break ? 1 : 0,
          break_start_time: break_start_time ? break_start_time.trim() : null,
          max_break_end: max_break_end ? max_break_end.trim() : null
        };
        await supabase.from('app_settings').upsert({
          key: 'shift_break_windows',
          value: currentBw,
          updated_at: new Date().toISOString()
        });
      } catch (e) {}
    }

    broadcastEvent('SCHEDULES_UPDATE', { action: 'CREATED', id: assignedId });
    res.json({ success: true, message: 'Shift schedule created successfully', id: assignedId });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/schedules/:id', requireManager, async (req, res) => {
  schedulesCache = { data: null, ts: 0 };
  const { id } = req.params;
  const { venue, division, name, start_time, end_time, is_flexible_checkout, allows_break, max_break_end, break_start_time, floor } = req.body;

  try {
    const oldSchedule = db.prepare('SELECT * FROM shift_schedules WHERE id = ?').get(id);

    db.prepare(`
      UPDATE shift_schedules SET
        venue = COALESCE(?, venue),
        division = COALESCE(?, division),
        name = COALESCE(?, name),
        start_time = COALESCE(?, start_time),
        end_time = COALESCE(?, end_time),
        is_flexible_checkout = COALESCE(?, is_flexible_checkout),
        allows_break = COALESCE(?, allows_break),
        max_break_end = COALESCE(?, max_break_end),
        break_start_time = COALESCE(?, break_start_time),
        updated_at = datetime('now')
      WHERE id = ?
    `).run(venue, division, name, start_time, end_time, is_flexible_checkout, allows_break, max_break_end, break_start_time, id);

    if (isSupabaseConfigured) {
      try {
        const updatePayload = { updated_at: new Date().toISOString() };
        if (venue !== undefined) updatePayload.venue = venue.replace(/\s+/g, '').toLowerCase() === 'luckycat' ? 'LuckyCat' : venue;
        if (division !== undefined) updatePayload.division = division;
        if (name !== undefined) updatePayload.name = name;
        if (start_time !== undefined) updatePayload.start_time = start_time;
        if (end_time !== undefined) updatePayload.end_time = end_time;
        if (is_flexible_checkout !== undefined) updatePayload.is_flexible_checkout = Boolean(is_flexible_checkout);
        if (allows_break !== undefined) updatePayload.allows_break = Boolean(allows_break);
        if (max_break_end !== undefined) updatePayload.max_break_end = max_break_end ? max_break_end.substring(0, 10) : null;

        await supabase.from('shift_schedules').update(updatePayload).eq('id', id);

        const { data: bwRow } = await supabase.from('app_settings').select('value').eq('key', 'shift_break_windows').maybeSingle();
        const currentBw = (bwRow && bwRow.value && typeof bwRow.value === 'object') ? bwRow.value : {};
        currentBw[String(id)] = {
          allows_break: allows_break ? 1 : 0,
          break_start_time: break_start_time || currentBw[String(id)]?.break_start_time || null,
          max_break_end: max_break_end || currentBw[String(id)]?.max_break_end || null
        };
        await supabase.from('app_settings').upsert({
          key: 'shift_break_windows',
          value: currentBw,
          updated_at: new Date().toISOString()
        });

        // Auto-update staff members' shift_start/shift_end who were assigned to this old timing
        const targetVenue = venue || oldSchedule?.venue;
        const targetDiv = division || oldSchedule?.division;
        const oldStart = oldSchedule?.start_time;

        if (targetVenue && targetDiv && oldStart && start_time && oldStart !== start_time) {
          try {
            await supabase
              .from('staff')
              .update({
                shift_start: start_time,
                shift_end: end_time || oldSchedule?.end_time || '22:00',
                updated_at: new Date().toISOString()
              })
              .eq('venue', targetVenue)
              .eq('division', targetDiv)
              .eq('shift_start', oldStart);

            db.prepare(`
              UPDATE staff SET shift_start = ?, shift_end = COALESCE(?, shift_end)
              WHERE venue = ? AND division = ? AND shift_start = ?
            `).run(start_time, end_time, targetVenue, targetDiv, oldStart);
          } catch (stErr) {
            console.warn('Auto-update staff shift timing note:', stErr.message);
          }
        }
      } catch (e) {
        console.warn('Supabase schedule update error:', e.message);
      }
    }

    if (floor !== undefined) {
      await setScheduleFloor(id, floor).catch(() => {});
    }

    broadcastEvent('SCHEDULES_UPDATE', { id });
    res.json({ success: true, message: 'Shift schedule timing updated' });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/schedules/:id', requireManager, async (req, res) => {
  schedulesCache = { data: null, ts: 0 };
  const { id } = req.params;
  try {
    db.prepare('DELETE FROM shift_schedules WHERE id = ?').run(id);

    if (isSupabaseConfigured) {
      try {
        await supabase.from('shift_schedules').delete().eq('id', id);
        const { data: bwRow } = await supabase.from('app_settings').select('value').eq('key', 'shift_break_windows').maybeSingle();
        if (bwRow && bwRow.value && bwRow.value[String(id)]) {
          delete bwRow.value[String(id)];
          await supabase.from('app_settings').upsert({
            key: 'shift_break_windows',
            value: bwRow.value,
            updated_at: new Date().toISOString()
          });
        }
      } catch (e) {
        console.warn('Supabase delete schedule note:', e.message);
      }
    }

    broadcastEvent('SCHEDULES_UPDATE', { action: 'DELETED', id });
    res.json({ success: true, message: 'Shift schedule deleted' });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Helper: Get staff IDs eligible for the Flexible 9-Hour Shift
export async function getEligibleFlexible9hStaff() {
  let list = null;
  if (isSupabaseConfigured) {
    try {
      list = await cloudDb.getSetting('flexible_9h_staff_ids');
    } catch (e) {}
  }
  if (!Array.isArray(list)) {
    list = getSetting('flexible_9h_staff_ids');
  }
  // Default pre-population with HOD/Management staff if not set yet
  if (!Array.isArray(list)) {
    list = ['JP-MAN-5613695', 'LC-ASS-1191207', 'JP-ASS-2071819'];
  }
  return list;
}

// 3b. Flexible 9-Hour Shift Template & Eligible Staff Management
router.get('/shift-schedules/flexible-9h', async (req, res) => {
  try {
    const eligibleStaffIds = await getEligibleFlexible9hStaff();
    res.json({
      template: {
        id: 'sched_flex_9h',
        name: 'Shift Fleksibel 9 Jam (HOD)',
        shift_number: 99,
        start_time: 'FLEXIBLE',
        end_time: 'FLEXIBLE (9 Jam)',
        standard_hours: 9,
        is_flexible_checkout: 1,
        allows_break: 1,
        description: 'Bebas masuk jam berapapun tanpa penalti terlambat. Target durasi kerja 9 jam.'
      },
      eligibleStaffIds
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/shift-schedules/flexible-9h/eligible-staff', async (req, res) => {
  try {
    const { staffIds = [] } = req.body || {};
    const cleanList = Array.isArray(staffIds)
      ? Array.from(new Set(staffIds.map(String).filter(Boolean)))
      : [];

    setSetting('flexible_9h_staff_ids', cleanList);
    if (isSupabaseConfigured) {
      await cloudDb.saveSetting('flexible_9h_staff_ids', cleanList, 'Staff Eligible for Flexible 9H Shift');
    }

    broadcastEvent('SCHEDULES_UPDATE', { action: 'FLEXIBLE_9H_UPDATED', eligibleStaffIds: cleanList });
    res.json({ success: true, eligibleStaffIds: cleanList });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Staff Endpoints (Public Roster for Kiosk)
router.get('/staff', async (req, res) => {
  const { venue } = req.query;

  // Authoritative Cloud Source if Supabase is configured
  if (isSupabaseConfigured) {
    try {
      let supaQuery = supabase
        .from('staff')
        .select('id, legacy_code, name, venue, division, role, department, shift_start, shift_end, standard_hours, is_active')
        .eq('is_active', true);

      if (venue && venue !== 'ALL') {
        supaQuery = supaQuery.ilike('venue', `%${venue.replace('JP Karaoke', 'JP')}%`);
      }

      const { data, error } = await supaQuery.order('venue', { ascending: true }).order('name', { ascending: true });
      if (!error && data && data.length > 0) {
        const [profilesMap, biosMap, captainsArr, rosterDivMap] = await Promise.all([
          cloudDb.getStaffProfilesMap().catch(() => null),
          cloudDb.getSetting('staff_bios').catch(() => null),
          getRosterCaptains().catch(() => []),
          getRosterDivisionsMap().catch(() => ({}))
        ]);
        const resolvedProfiles = profilesMap || getSetting('staff_profiles') || {};
        const resolvedBios = biosMap || getSetting('staff_bios') || {};
        const captainSet = new Set(captainsArr || []);

        const mapped = data.map(s => {
          const sId = s.legacy_code || s.id;
          const sUuid = s.id;
          const prof = resolvedProfiles[sUuid] || resolvedProfiles[sId];
          return {
            ...s,
            id: sId,
            uuid: sUuid,
            profile_photo_url: prof?.photo_url || null,
            bio: resolvedBios[sUuid] || resolvedBios[sId] || s.bio || '',
            is_captain: captainSet.has(String(sId)) || captainSet.has(String(sUuid)),
            roster_division: resolveEffectiveRosterDivision({ ...s, id: sId, uuid: sUuid }, rosterDivMap),
            is_active: 1
          };
        });
        await resolveAttendancePhotoUrls(mapped, ['profile_photo_url']);
        return res.json(mapped);
      }
    } catch (e) {
      console.warn('Supabase staff query error, falling back to SQLite:', e.message);
    }
  }

  // SQLite fallback
  let query = 'SELECT id, name, venue, division, role, department, shift_start, shift_end, standard_hours, is_active FROM staff WHERE is_active = 1';
  const params = [];

  if (venue && venue !== 'ALL') {
    query += ' AND venue = ?';
    params.push(venue);
  }

  query += ' ORDER BY venue ASC, division ASC, name ASC';
  const staff = db.prepare(query).all(...params);
  const profilesMap = getSetting('staff_profiles') || {};
  const biometricsMap = getSetting('staff_biometrics') || {};
  const biosMap = getSetting('staff_bios') || {};
  const captainSet = new Set(await getRosterCaptains().catch(() => []));
  const rosterDivMap = await getRosterDivisionsMap().catch(() => ({}));

  const mapped = staff.map(s => {
    const prof = profilesMap[s.uuid] || profilesMap[s.id];
    const bioM = biometricsMap[s.uuid] || biometricsMap[s.id];
    return {
      ...s,
      profile_photo_url: prof?.photo_url || bioM?.photo_url || null,
      bio: biosMap[s.uuid] || biosMap[s.id] || s.bio || '',
      is_captain: captainSet.has(String(s.id)) || (s.uuid ? captainSet.has(String(s.uuid)) : false),
      roster_division: resolveEffectiveRosterDivision(s, rosterDivMap)
    };
  });
  await resolveAttendancePhotoUrls(mapped, ['profile_photo_url']);
  res.json(mapped);
});

// 5. Manager Admin Staff Roster
router.get('/staff/admin', requireManager, async (req, res) => {
  // Authoritative Cloud Source if Supabase is configured
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from('staff')
        .select('*')
        .order('venue', { ascending: true })
        .order('is_active', { ascending: false })
        .order('name', { ascending: true });

      if (!error && data && data.length > 0) {
        // Upsert all into local SQLite so that foreign keys or local queries also know about all staff
        for (const s of data) {
          const staffId = s.legacy_code || s.id;
          try {
            db.prepare(`
              INSERT OR REPLACE INTO staff (id, name, venue, division, role, department, pin, shift_start, shift_end, standard_hours, is_active)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
              staffId,
              s.name,
              s.venue,
              s.division,
              s.role,
              s.department || s.division,
              s.pin,
              s.shift_start || '10:00',
              s.shift_end || '19:00',
              s.standard_hours || 9,
              s.is_active ? 1 : 0
            );
          } catch (e) {
            // ignore sqlite sync error
          }
        }

        // Return staff with last_shift_time
        const captainSet = new Set(await getRosterCaptains().catch(() => []));
        const rosterDivMap = await getRosterDivisionsMap().catch(() => ({}));
        const formatted = data.map(s => {
          const staffId = s.legacy_code || s.id;
          let lastShiftTime = null;
          try {
            const row = db.prepare('SELECT MAX(checkin_time) as last_shift_time FROM shifts WHERE staff_id = ?').get(staffId);
            lastShiftTime = row?.last_shift_time || null;
          } catch {}
          return {
            ...s,
            id: staffId,
            uuid: s.id,
            is_captain: captainSet.has(String(staffId)) || captainSet.has(String(s.id)),
            roster_division: resolveEffectiveRosterDivision({ ...s, id: staffId, uuid: s.id }, rosterDivMap),
            is_active: s.is_active ? 1 : 0,
            last_shift_time: lastShiftTime
          };
        });

        return res.json(formatted);
      }
    } catch (e) {
      console.warn('Supabase admin staff query error, falling back to SQLite:', e.message);
    }
  }

  // SQLite fallback
  const staff = db.prepare(`
    SELECT 
      st.*,
      (SELECT MAX(s.checkin_time) FROM shifts s WHERE s.staff_id = st.id) as last_shift_time
    FROM staff st 
    ORDER BY st.venue ASC, st.is_active DESC, st.name ASC
  `).all();

  res.json(staff);
});

// 6. Kiosk PIN Verification (PIN Only or StaffId + PIN)
router.post('/staff/verify-pin', async (req, res) => {
  const { staffId, pin } = req.body;
  const rateScope = staffId ? `staff_verify:${String(staffId).trim()}` : 'staff_verify';
  if (isPinRateLimited(req, rateScope)) {
    return res.status(429).json({ error: 'Terlalu banyak percobaan PIN gagal. Coba lagi dalam 10 menit.' });
  }

  if (!pin || !pin.trim()) {
    return res.status(400).json({ error: 'PIN wajib diisi.' });
  }

  const cleanPin = pin.trim();
  let staff = null;

  // 0. Check in-memory staffPinCache first (0.01ms)
  const pinCacheKey = staffId ? `id:${staffId}` : `pin:${cleanPin}`;
  const cachedStaff = staffPinCache.get(pinCacheKey);
  if (cachedStaff && Date.now() < cachedStaff.expiresAt && cachedStaff.data) {
    staff = cachedStaff.data;
  }

  // 1. Authoritative Cloud Lookup when Supabase is configured (never fall back to SQLite seed)
  if (!staff && isSupabaseConfigured) {
    try {
      if (staffId) {
        const supa = await findStaffInSupabase(staffId);
        if (supa) {
          staff = { ...supa, id: supa.legacy_code || supa.id, uuid: supa.id };
        }
      } else {
        const { data: supaStaff } = await supabase
          .from('staff')
          .select('*')
          .eq('pin', cleanPin)
          .eq('is_active', true)
          .maybeSingle();

        if (supaStaff) {
          staff = {
            ...supaStaff,
            id: supaStaff.legacy_code || supaStaff.id,
            uuid: supaStaff.id
          };
        }
      }

      if (staff) {
        try {
          db.prepare(`
            INSERT OR REPLACE INTO staff (id, name, venue, division, role, department, pin, shift_start, shift_end, standard_hours, is_active, uuid)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            staff.id,
            staff.name,
            staff.venue,
            staff.division,
            staff.role,
            staff.department || staff.division,
            staff.pin,
            staff.shift_start || '13:00',
            staff.shift_end || '22:00',
            staff.standard_hours || 8.5,
            staff.is_active ? 1 : 0,
            staff.uuid
          );
        } catch {}
      }
    } catch (e) {
      console.warn('Supabase pin query note:', e.message);
    }
  }

  // 2. Local SQLite fallback ONLY when Supabase is NOT configured
  if (!staff && !isSupabaseConfigured) {
    if (staffId) {
      staff = db.prepare('SELECT * FROM staff WHERE (id = ? OR uuid = ?) AND is_active = 1').get(staffId, staffId);
    } else {
      staff = db.prepare('SELECT * FROM staff WHERE pin = ? AND is_active = 1').get(cleanPin);
    }
  }

  if (!staff) {
    recordPinFailure(req, rateScope);
    return res.status(401).json({ error: 'PIN tidak terdaftar. Pastikan 4 digit PIN Anda benar.' });
  }

  if (!staff.is_active) {
    return res.status(403).json({
      error: 'Akun Anda dinonaktifkan oleh Manajer. Hubungi HR / Manajer Operasional.'
    });
  }

  if (staff.pin !== cleanPin) {
    recordPinFailure(req, rateScope);
    return res.status(401).json({ error: 'PIN salah. Silakan coba lagi.' });
  }
  clearPinFailures(req, rateScope);

  // Cache valid staff record in memory
  const pinCacheEntry = { data: staff, expiresAt: Date.now() + STAFF_PIN_CACHE_TTL_MS };
  if (staff.pin) staffPinCache.set(`pin:${staff.pin}`, pinCacheEntry);
  if (staff.id) staffPinCache.set(`id:${staff.id}`, pinCacheEntry);
  if (staff.uuid) staffPinCache.set(`id:${staff.uuid}`, pinCacheEntry);

  // Auto-close forgotten local SQLite shifts before reading activeShift
  try {
    const curOpDate = getOperationalDateYMD(new Date());
    db.prepare(`
      UPDATE shifts 
      SET status = 'COMPLETED', updated_at = datetime('now')
      WHERE staff_id = ? AND status != 'COMPLETED' AND date < ?
    `).run(staff.id, curOpDate);
  } catch {}

  // Get active shift (Local SQLite query first, 0.2ms latency)
  let activeShift = db.prepare(`
    SELECT s.*, st.name as staff_name, st.venue, st.division, st.role, st.department, st.standard_hours
    FROM shifts s
    JOIN staff st ON s.staff_id = st.id
    WHERE (s.staff_id = ? OR s.staff_id = ?) AND s.status != 'COMPLETED'
    ORDER BY s.id DESC
    LIMIT 1
  `).get(staff.id, staff.uuid || staff.id);

  if (activeShift) {
    activeShift.flags = JSON.parse(activeShift.flags || '[]');
    let parsedNotes = {};
    try { parsedNotes = JSON.parse(activeShift.notes || '{}'); } catch {}
    activeShift.early_checkout_authorized = Boolean(
      parsedNotes.early_checkout_authorized ||
      activeShift.flags.includes('FLAG_EARLY_CHECKOUT_AUTHORIZED')
    );
  }

  // Monthly calendar stats date calculation
  const nowWitaParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit'
  }).formatToParts(new Date());
  const witaYear = nowWitaParts.find((p) => p.type === 'year')?.value || '2026';
  const witaMonth = nowWitaParts.find((p) => p.type === 'month')?.value || '01';
  const currentYearMonth = `${witaYear}-${witaMonth}`;
  const currentOpDate = getOperationalDateYMD(new Date());

  // Fast SQLite local calculation as immediate baseline
  const localWitaDay = Number(currentOpDate.slice(8, 10)) || 1;
  let monthlyStats = { workDays: 0, lateCount: 0, totalWorkMinutes: 0, daysElapsed: localWitaDay, absentDays: localWitaDay, monthKey: currentYearMonth };
  try {
    const sqlLogs = db.prepare(`
      SELECT date, flags, notes, duration_minutes, checkin_time, checkout_time
      FROM shifts
      WHERE (staff_id = ? OR staff_id = ?) AND date >= ? AND date <= ?
    `).all(staff.id, staff.uuid || staff.id, `${currentYearMonth}-01`, `${currentYearMonth}-31`);
    const workDates = new Set();
    let lateCount = 0;
    let totalWorkMinutes = 0;
    for (const row of sqlLogs) {
      if (row.date) workDates.add(row.date);
      const explicitDur = Number(row.duration_minutes);
      if (Number.isFinite(explicitDur) && explicitDur > 0) {
        totalWorkMinutes += Math.round(explicitDur);
      } else if (row.checkin_time && row.checkout_time) {
        const diffMs = Date.parse(row.checkout_time) - Date.parse(row.checkin_time);
        if (Number.isFinite(diffMs) && diffMs > 0) totalWorkMinutes += Math.round(diffMs / 60000);
      }
      let rowFlags = [];
      try { rowFlags = JSON.parse(row.flags || '[]'); } catch {}
      let rowNotes = {};
      try {
        if (typeof row.notes === 'string' && row.notes.startsWith('{')) rowNotes = JSON.parse(row.notes);
      } catch {}
      const lateStatus = String(rowNotes.late_status || '').toUpperCase();
      const isExcused =
        lateStatus === 'EXCUSED' ||
        lateStatus === 'APPROVED' ||
        lateStatus === 'CLEARED_BY_MANAGER' ||
        rowFlags.some((f) => String(f).toUpperCase().includes('EXCUSED'));
      const isLate = rowFlags.some((f) => {
        const upper = String(f).toUpperCase();
        return upper.includes('LATE') && !upper.includes('EXCUSED');
      });
      if (isLate && !isExcused) {
        lateCount += 1;
      }
    }
    monthlyStats = {
      workDays: workDates.size,
      lateCount,
      totalWorkMinutes,
      daysElapsed: localWitaDay,
      absentDays: Math.max(0, localWitaDay - workDates.size),
      monthKey: currentYearMonth
    };
  } catch {}

  // Fetch Cloud active shift helper (parallelized, awaits cutoff auto-close first to prevent stale yesterday shift)
  const fetchCloudShift = async () => {
    if (!isSupabaseConfigured || !supabase) return null;
    try {
      await cloudDb.autoCloseCutoffShifts(staff.uuid || staff.id).catch(() => {});
      const { data: supaShift } = await supabase
        .from('attendance_logs')
        .select('*')
        .eq('staff_id', staff.uuid || staff.id)
        .neq('status', 'COMPLETED')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!supaShift) return null;

      // Safety guard: never return an unclosed shift from a previous operational day past cutoff
      const cinDate = supaShift.check_in_time ? new Date(supaShift.check_in_time) : new Date(supaShift.created_at);
      const elapsedHours = (Date.now() - cinDate.getTime()) / (1000 * 3600);
      if ((supaShift.shift_date && supaShift.shift_date < currentOpDate && elapsedHours >= 8) || elapsedHours >= 18) {
        return null;
      }

      let supaBreak = null;
      try {
        const { data: bLog } = await supabase
          .from('break_logs')
          .select('*')
          .eq('attendance_id', supaShift.id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        supaBreak = bLog;
      } catch {}

      let parsedNotes = {};
      try { parsedNotes = JSON.parse(supaShift.notes || '{}'); } catch {}

      const isOnBreak = supaShift.status === 'ON_BREAK' || supaBreak?.status === 'ON_BREAK';
      const hasCompletedBreak = supaBreak?.status === 'COMPLETED' || Boolean(supaBreak?.break_end);
      const supaFlags = supaShift.flags || [];

      return {
        ...supaShift,
        checkin_time: supaShift.check_in_time,
        checkin_photo: supaShift.check_in_photo_url,
        flags: supaFlags,
        early_checkout_authorized: Boolean(
          parsedNotes.early_checkout_authorized ||
          supaFlags.includes('FLAG_EARLY_CHECKOUT_AUTHORIZED')
        ),
        break_status: isOnBreak ? 'ON_BREAK' : (hasCompletedBreak ? 'COMPLETED' : 'NONE'),
        break_count: hasCompletedBreak ? 1 : 0,
        break_start_time: supaBreak?.break_start || supaShift.break_start_time || null,
        break_end_time: supaBreak?.break_end || supaShift.break_end_time || null,
        break_duration_minutes: supaBreak?.duration_minutes ?? supaShift.break_duration_minutes ?? null,
        shift_number: parsedNotes.shift_number != null ? Number(parsedNotes.shift_number) : null,
        shift_name: parsedNotes.shift_name || null,
        scheduled_start: supaShift.scheduled_start || parsedNotes.scheduled_start || staff.shift_start || '13:00',
        scheduled_end: supaShift.scheduled_end || parsedNotes.scheduled_end || staff.shift_end || '22:00'
      };
    } catch {
      return null;
    }
  };

  // Run all Supabase queries in parallel (drops login latency by 8x from ~2.8s to ~0.3s)
  const [
    cloudActiveShift,
    cProfiles,
    cBiometrics,
    cBios,
    cMonthlyStats
  ] = await Promise.all([
    !activeShift && isSupabaseConfigured ? fetchCloudShift() : Promise.resolve(null),
    isSupabaseConfigured ? cloudDb.getStaffProfilesMap().catch(() => ({})) : Promise.resolve({}),
    Promise.resolve({}),
    isSupabaseConfigured ? cloudDb.getSetting('staff_bios').catch(() => ({})) : Promise.resolve({}),
    isSupabaseConfigured ? cloudDb.getStaffMonthlyStats(staff.uuid || staff.id, currentYearMonth).catch(() => null) : Promise.resolve(null)
  ]);

  if (!activeShift && cloudActiveShift) {
    activeShift = cloudActiveShift;
  }

  if (cMonthlyStats && typeof cMonthlyStats.workDays === 'number') {
    monthlyStats = cMonthlyStats;
  }

  // Fetch schedules for staff member's venue & division (normalize venue name)
  const normVenue = staff.venue && staff.venue.replace(/\s+/g, '').toLowerCase() === 'luckycat' ? 'LuckyCat' : staff.venue;
  let schedules = db.prepare(`
    SELECT * FROM shift_schedules 
    WHERE REPLACE(LOWER(venue), ' ', '') = REPLACE(LOWER(?), ' ', '') AND division = ?
    ORDER BY shift_number ASC
  `).all(normVenue, staff.division);

  // Check if staff is authorized for Flexible 9H shift (e.g. HOD / chosen staff)
  const eligibleFlexibleStaff = await getEligibleFlexible9hStaff();
  const isEligibleFlexible = (
    eligibleFlexibleStaff.includes(String(staff.id)) ||
    (staff.legacy_code && eligibleFlexibleStaff.includes(String(staff.legacy_code))) ||
    (staff.uuid && eligibleFlexibleStaff.includes(String(staff.uuid))) ||
    staff.shift_start === 'FLEXIBLE'
  );

  const isMgmtNoBreakAccount =
    staff.division === 'Management' ||
    (staff.role && String(staff.role).toLowerCase().includes('manager')) ||
    ['JP-MAN-5613695', 'JP-ASS-1907860', 'JP-ASS-2071819'].includes(String(staff.legacy_code || staff.id || '').toUpperCase());

  const flex9hSchedule = {
    id: 'sched_flex_9h',
    venue: staff.venue,
    division: staff.division,
    shift_number: 99,
    name: isMgmtNoBreakAccount ? 'Shift Fleksibel 9 Jam (Tanpa Istirahat)' : 'Shift Fleksibel 9 Jam (HOD)',
    start_time: 'FLEXIBLE',
    end_time: 'FLEXIBLE (9 Jam)',
    is_flexible_checkout: 1,
    allows_break: isMgmtNoBreakAccount ? 0 : 1,
    max_break_end: null,
    break_start_time: null,
    standard_hours: 9
  };

  if (isEligibleFlexible) {
    // If staff is eligible for flexible 9h (e.g. HOD in flexible_9h_staff_ids),
    // always put flex9hSchedule at the front as primary schedule
    schedules = [flex9hSchedule, ...schedules.filter(s => s.id !== 'sched_flex_9h')];
  }

  let detectedShift = null;
  let breakAllowed = false;
  let breakCutoffTime = '20:00';
  let breakStartTime = null;

  if (activeShift) {
    const shiftEnd = activeShift.scheduled_end || staff.shift_end || '22:00';
    const shiftStart = activeShift.scheduled_start || staff.shift_start || '13:00';
    const cutoff = getBreakCutoff(shiftEnd);
    breakCutoffTime = cutoff.cutoffTimeStr;

    detectedShift = schedules.find((s) => s.start_time === activeShift.scheduled_start) ||
      (activeShift.scheduled_start === 'FLEXIBLE' ? flex9hSchedule : null) || {
      name: 'Shift Aktif',
      shift_number: 1,
      start_time: shiftStart,
      end_time: shiftEnd,
      max_break_end: cutoff.cutoffTimeStr,
      allows_break: 1
    };

    breakStartTime = detectedShift?.break_start_time || null;
    const isLuckyCat = (normVenue || '').toLowerCase().includes('luckycat');
    const isManagement = staff.division === 'Management' || (staff.role && staff.role.toLowerCase().includes('manager'));
    const shiftAllowsBreak = !isManagement && (Boolean(detectedShift?.allows_break) || isLuckyCat || staff.allows_break === 1 || staff.allows_break === true);

    const breakCount = activeShift.break_count || 0;
    const isCompletedBreak = activeShift.break_status === 'COMPLETED';
    const isOnBreak = activeShift.break_status === 'ON_BREAK';

    breakAllowed = shiftAllowsBreak && !isOnBreak && breakCount === 0 && !isCompletedBreak;
  } else {
    if (isEligibleFlexible || staff.shift_start === 'FLEXIBLE') {
      detectedShift = flex9hSchedule;
    } else {
      // Auto-detect directly from today's saved Roster first
      let rosterShift = null;
      try {
        const weekData = await getRosterWeek(currentOpDate);
        const idsToCheck = [staff.id, staff.uuid, staff.legacy_code].filter(Boolean).map(String);
        let rosterEntry = null;
        for (const idVal of idsToCheck) {
          if (weekData?.entriesByStaff?.[idVal]?.[currentOpDate]) {
            rosterEntry = weekData.entriesByStaff[idVal][currentOpDate];
            break;
          }
        }
        if (rosterEntry && !rosterEntry.isOff && !rosterEntry.leaveType && rosterEntry.startTime) {
          const matchedSched =
            (rosterEntry.scheduleId && schedules.find((s) => String(s.id) === String(rosterEntry.scheduleId))) ||
            schedules.find((s) => s.start_time === rosterEntry.startTime) ||
            (rosterEntry.shiftNumber != null && schedules.find((s) => Number(s.shift_number) === Number(rosterEntry.shiftNumber)));
          rosterShift = {
            ...(matchedSched || {}),
            id: matchedSched?.id || rosterEntry.scheduleId || `roster_${currentOpDate}`,
            shift_number: matchedSched?.shift_number ?? rosterEntry.shiftNumber ?? 1,
            name: matchedSched?.name || rosterEntry.label || 'Shift Roster',
            start_time: matchedSched?.start_time || rosterEntry.startTime,
            end_time: matchedSched?.end_time || rosterEntry.endTime || '22:00',
            floor: rosterEntry.floor || matchedSched?.floor || '',
            autoDetected: true,
            fromRoster: true
          };
        }
      } catch {}
      detectedShift = rosterShift || detectShiftSchedule(schedules, new Date());
    }
  }

  const isLuckyCatVenue = (normVenue || '').toLowerCase().includes('luckycat');
  const staffAllowsBreak = !isMgmtNoBreakAccount && ((detectedShift?.allows_break !== 0 && detectedShift?.allows_break !== false) || isLuckyCatVenue || staff.allows_break === 1);

  // Resolve Custom Profile Photo & Official Biometric Reference
  const profilesMap = { ...(getSetting('staff_profiles') || {}), ...(cProfiles || {}) };
  const biometricsMap = { ...(getSetting('staff_biometrics') || {}), ...(cBiometrics || {}) };
  const biosMap = { ...(getSetting('staff_bios') || {}), ...(cBios || {}) };

  const targetLookupKeys = [
    staff.uuid,
    staff.id,
    staff.legacy_code,
    staff.uuid ? String(staff.uuid).toUpperCase() : null,
    staff.id ? String(staff.id).toUpperCase() : null
  ].filter(Boolean).map(String);

  let profileEntry = null;
  let biometricEntry = null;
  for (const k of targetLookupKeys) {
    if (!profileEntry && profilesMap?.[k]) profileEntry = profilesMap[k];
    if (!biometricEntry && biometricsMap?.[k]) biometricEntry = biometricsMap[k];
  }

  const staffBio = biosMap?.[staff.uuid] || biosMap?.[staff.id] || biosMap?.[staff.legacy_code] || staff.bio || '';

  const isVip = (
    String(staff.name || '').toLowerCase().includes('ryan gerrit') ||
    staff.id === 'JP-MAN-5613695' ||
    staff.uuid === 'ed5f6cd5-9564-490a-b2b0-bfae2cc21379'
  );

  const staffStreak = staffStreaksCache.get(staff.uuid) || staffStreaksCache.get(staff.id) || (isVip ? 888 : 0);

  let staffDirectMessages = [];
  try {
    const allDm = await getAllDirectMessages();
    staffDirectMessages = filterDirectMessagesForStaff(allDm, [staff.id, staff.legacy_code, staff.uuid]);
  } catch (e) {
    console.warn('Direct messages login fetch note:', e.message);
  }

  const captainsList = await getRosterCaptains().catch(() => []);
  const rosterDivMap = await getRosterDivisionsMap().catch(() => ({}));
  const isStaffCaptain = captainsList.includes(String(staff.id)) ||
    (staff.uuid && captainsList.includes(String(staff.uuid))) ||
    (staff.legacy_code && captainsList.includes(String(staff.legacy_code)));
  const staffBlocksMap = await readStaffBlocks().catch(() => ({}));
  const activeBlockObj = getActiveBlockForStaff(staff, staffBlocksMap, currentOpDate);
  const activeBlock = activeBlockObj ? {
    ...activeBlockObj,
    message: formatBlockWarningMessage(activeBlockObj)
  } : null;

  const staffPayload = {
    id: staff.id,
    uuid: staff.uuid || null,
    legacy_code: staff.legacy_code || staff.id,
    name: staff.name,
    venue: staff.venue,
    division: staff.division,
    roster_division: resolveEffectiveRosterDivision(staff, rosterDivMap),
    role: staff.role,
    department: staff.department,
    is_captain: Boolean(isStaffCaptain),
    shift_start: detectedShift?.start_time || staff.shift_start || '13:00',
    shift_end: detectedShift?.end_time || staff.shift_end || '22:00',
    standard_hours: staff.standard_hours,
    allows_break: staffAllowsBreak ? 1 : 0,
    break_start_time: breakStartTime,
    max_break_end: detectedShift?.max_break_end || breakCutoffTime,
    breakAllowed,
    breakCutoffTime,
    isWithin2HoursOfEnd: false,
    detectedShift: detectedShift || null,
    availableSchedules: schedules,
    profile_photo_url: profileEntry?.photo_url || biometricEntry?.photo_url || staff.avatar || null,
    face_biometrics_registered: Boolean(biometricEntry?.photo_url || profileEntry?.photo_url || staff.avatar),
    biometric_photo_url: biometricEntry?.photo_url || profileEntry?.photo_url || staff.avatar || null,
    theme_id: staff.theme_id || getCachedStaffTheme(staff.id, staff.uuid, staff.name, isVip),
    streak: isVip ? 888 : staffStreak,
    longestStreak: isVip ? 888 : staffStreak,
    bio: staffBio,
    activeBlock,
    monthlyStats,
    directMessages: staffDirectMessages
  };

  if (isSupabaseConfigured) {
    try {
      const photoPromises = [resolveAttendancePhotoUrls([staffPayload], ['profile_photo_url', 'biometric_photo_url'])];
      if (activeShift) {
        photoPromises.push(resolveAttendancePhotoUrls([activeShift], ['checkin_photo']));
      }
      await Promise.all(photoPromises);
    } catch {}
  }

  res.json({
    success: true,
    staff: staffPayload,
    activeShift: activeShift || null,
    directMessages: staffDirectMessages
  });
});

// 7. Manager Admin: Add New Staff Member
router.post('/staff', requireManager, async (req, res) => {
  const { name, venue, division, role, department, pin, is_active, shift_start, shift_end, standard_hours } = req.body;
  if (!name || (!role && !division)) {
    return res.status(400).json({ error: 'Name and Division/Role are required' });
  }

  try {
    const assignedVenue = venue || 'JP Karaoke';
    const assignedDivision = division || 'Server and Cashier';
    const assignedRole = (role || assignedDivision).trim();

    // Auto-inherit shift template from division if not explicitly provided
    let sStart = shift_start;
    let sEnd = shift_end;
    let sHours = standard_hours;

    if (!sStart || !sEnd) {
      const template = db.prepare('SELECT start_time, end_time FROM shift_schedules WHERE venue = ? AND division = ? ORDER BY shift_number ASC LIMIT 1').get(assignedVenue, assignedDivision);
      if (template) {
        sStart = template.start_time;
        sEnd = template.end_time;
      } else {
        sStart = assignedVenue === 'LuckyCat' ? '10:00' : '13:00';
        sEnd = assignedVenue === 'LuckyCat' ? '19:00' : '22:00';
      }
    }
    if (!sHours) {
      sHours = 9.0;
    }

    const assignedPin = pin ? pin.trim() : Math.floor(1000 + Math.random() * 9000).toString();
    const activeStatus = is_active !== undefined ? (is_active ? 1 : 0) : 1;

    // Generate unique collision-free ID for legacy_code
    let assignedId = req.body.id;
    if (!assignedId) {
      const prefix = (assignedVenue === 'LuckyCat' ? 'LC' : 'JP') + '-' + (assignedRole.slice(0, 3).toUpperCase());
      const randNum = Math.floor(100 + Math.random() * 900);
      assignedId = `${prefix}-${Date.now().toString().slice(-4)}${randNum}`;
    }

    // Insert to Supabase Cloud as authoritative store
    let supaRecord = null;
    if (isSupabaseConfigured) {
      const { data, error } = await supabase.from('staff').insert({
        legacy_code: assignedId,
        name: name.trim(),
        venue: assignedVenue,
        division: assignedDivision,
        role: assignedRole,
        department: department || assignedDivision,
        pin: assignedPin,
        shift_start: sStart,
        shift_end: sEnd,
        standard_hours: parseFloat(sHours),
        is_active: activeStatus === 1
      }).select().single();

      if (error) {
        console.error('Supabase staff insert error:', error);
        throw new Error(`Gagal menyimpan ke database cloud: ${error.message}`);
      }
      supaRecord = data;
    }

    // Also cache/insert in local SQLite
    db.prepare(`
      INSERT OR REPLACE INTO staff (id, name, venue, division, role, department, pin, shift_start, shift_end, standard_hours, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      assignedId,
      name.trim(),
      assignedVenue,
      assignedDivision,
      assignedRole,
      department || assignedDivision,
      assignedPin,
      sStart,
      sEnd,
      parseFloat(sHours),
      activeStatus
    );

    if (req.body.roster_division) {
      await setStaffRosterDivision(assignedId, req.body.roster_division).catch(() => {});
    }

    broadcastEvent('STAFF_UPDATE', { action: 'CREATED', staffId: assignedId });

    staffPinCache.clear();
      res.json({
      success: true,
      message: 'Staff member provisioned successfully',
      id: assignedId,
      uuid: supaRecord?.id || assignedId,
      pin: assignedPin
    });
  } catch (err) {
    console.error('Error adding staff:', err);
    res.status(400).json({ error: err.message });
  }
});

// 8. Manager Admin: Reset Staff PIN
router.put('/staff/:id/pin', requireManager, async (req, res) => {
  const { id } = req.params;
  const { pin } = req.body;

  if (!pin || pin.trim().length < 4) {
    return res.status(400).json({ error: 'PIN must be at least 4 digits.' });
  }

  db.prepare('UPDATE staff SET pin = ? WHERE id = ?').run(pin.trim(), id);
  staffPinCache.clear();

  if (isSupabaseConfigured) {
    try {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
      let query = supabase.from('staff').update({ pin: pin.trim(), updated_at: new Date().toISOString() });
      query = isUuid ? query.eq('id', id) : query.eq('legacy_code', id);
      const { error } = await query;
      if (error) throw error;
    } catch (e) {
      console.warn('Supabase pin update note:', e.message);
    }
  }

  broadcastEvent('STAFF_UPDATE', { action: 'PIN_RESET', staffId: id });
  await recordAuditLog({
    actor: req.headers['x-manager-name'] || 'Manager',
    role: 'MANAGER',
    action: 'STAFF_PIN_RESET',
    target: String(id),
    detail: 'Reset / mengubah PIN login staf.'
  }).catch(() => {});
  res.json({ success: true, message: 'PIN updated successfully.' });
});

// 8b. Manager Admin: Rename Staff & Sync All Name Snapshots
router.put('/staff/:id/name', requireManager, async (req, res) => {
  try {
    const { id } = req.params;
    const newName = String(req.body?.name || '').trim();
    if (!newName || newName.length < 2 || newName.length > 60) {
      return res.status(400).json({ error: 'Nama staf harus antara 2 sampai 60 karakter.' });
    }

    let supaStaff = null;
    if (isSupabaseConfigured) {
      supaStaff = await findStaffInSupabase(id);
    }
    const localStaff = db.prepare('SELECT * FROM staff WHERE id = ? OR uuid = ? LIMIT 1').get(id, id);

    if (!supaStaff && !localStaff) {
      return res.status(404).json({ error: 'Staf tidak ditemukan.' });
    }

    const oldName = String(supaStaff?.name || localStaff?.name || '').trim();
    const oldNameLower = oldName.toLowerCase();
    const targetIds = new Set(
      [id, supaStaff?.id, supaStaff?.legacy_code, localStaff?.id, localStaff?.uuid]
        .filter(Boolean)
        .map((v) => String(v).trim().toUpperCase())
    );
    const matchesAnyStaffId = (val) => val != null && targetIds.has(String(val).trim().toUpperCase());

    if (oldName === newName) {
      return res.json({ success: true, staff: supaStaff || localStaff, oldName, newName, updatedSnapshots: 0 });
    }

    // 1. Update primary Supabase staff.name (must succeed before reporting success)
    if (isSupabaseConfigured && supaStaff) {
      const { error: updErr } = await supabase
        .from('staff')
        .update({ name: newName, updated_at: new Date().toISOString() })
        .eq('id', supaStaff.id);
      if (updErr) {
        return res.status(500).json({ error: 'Gagal memperbarui nama staf di Supabase: ' + updErr.message });
      }
    }

    // 2. Update SQLite staff & fallback snapshot tables
    try {
      db.prepare('UPDATE staff SET name = ? WHERE id = ? OR uuid = ?').run(newName, localStaff?.id || id, supaStaff?.id || id);
      const idArr = Array.from(targetIds);
      for (const sid of idArr) {
        try { db.prepare('UPDATE leave_requests SET staff_name = ? WHERE UPPER(staff_id) = ?').run(newName, sid); } catch {}
        try { db.prepare('UPDATE staff_points SET staff_name = ? WHERE UPPER(staff_id) = ? OR UPPER(staff_uuid) = ?').run(newName, sid, sid); } catch {}
        try { db.prepare('UPDATE point_deletion_logs SET staff_name = ? WHERE UPPER(staff_id) = ?').run(newName, sid); } catch {}
        try { db.prepare('UPDATE announcement_reads SET staff_name = ? WHERE UPPER(staff_id) = ?').run(newName, sid); } catch {}
        try { db.prepare('UPDATE staff_kudos SET from_staff_name = ? WHERE UPPER(from_staff_id) = ?').run(newName, sid); } catch {}
        try { db.prepare('UPDATE staff_kudos SET to_staff_name = ? WHERE UPPER(to_staff_id) = ?').run(newName, sid); } catch {}
        try { db.prepare('UPDATE lounge_chat_messages SET staff_name = ? WHERE UPPER(staff_id) = ?').run(newName, sid); } catch {}
      }
    } catch (sqlErr) {
      console.warn('SQLite staff rename sync note:', sqlErr.message);
    }

    // 3. Synchronize all name snapshots stored inside Supabase app_settings JSON arrays
    let updatedSnapshots = 0;
    if (isSupabaseConfigured) {
      const arrayKeys = [
        { key: 'leave_requests', fields: [{ idFields: ['staff_id', 'staff_uuid'], nameField: 'staff_name' }] },
        { key: 'staff_points', fields: [{ idFields: ['staff_id', 'staff_uuid'], nameField: 'staff_name' }] },
        { key: 'point_deletion_logs', fields: [{ idFields: ['staff_id', 'staff_uuid'], nameField: 'staff_name' }] },
        { key: 'staff_overtime_logs', fields: [{ idFields: ['staff_id', 'staff_uuid'], nameField: 'staff_name' }] },
        { key: 'staff_day_adjustments', fields: [{ idFields: ['staff_id', 'staff_uuid'], nameField: 'staff_name' }] },
        {
          key: 'shift_swap_requests',
          fields: [
            { idFields: ['requester_id', 'requester_uuid'], nameField: 'requester_name' },
            { idFields: ['target_id', 'target_uuid'], nameField: 'target_name' }
          ]
        },
        { key: 'management_announcement_reads', fields: [{ idFields: ['staff_id', 'staff_uuid'], nameField: 'staff_name' }] },
        {
          key: 'staff_kudos_logs',
          fields: [
            { idFields: ['from_staff_id'], nameField: 'from_staff_name' },
            { idFields: ['to_staff_id'], nameField: 'to_staff_name' }
          ]
        },
        { key: 'staff_whistleblower_reports', fields: [{ idFields: ['staff_id', 'staff_uuid'], nameField: 'staff_name' }] },
        { key: 'staff_suggestions_inbox', fields: [{ idFields: ['staff_id', 'staff_uuid'], nameField: 'staff_name' }] },
        { key: 'staff_quiz_completions', fields: [{ idFields: ['staff_id', 'staff_uuid'], nameField: 'staff_name' }] },
        { key: 'staff_audit_logs', fields: [{ idFields: ['staff_id', 'staff_uuid'], nameField: 'staff_name' }] },
        { key: 'roster_captains', fields: [{ idFields: ['id', 'staff_id', 'staff_uuid'], nameField: 'name' }] },
        { key: 'team_moments_posts', fields: [{ idFields: ['staff_id', 'author_id'], nameField: 'author_name' }] }
      ];

      await Promise.all(arrayKeys.map(async ({ key, fields }) => {
        try {
          const arr = await cloudDb.getSetting(key);
          if (!Array.isArray(arr) || arr.length === 0) return;
          let changed = 0;
          const nextArr = arr.map((item) => {
            if (!item || typeof item !== 'object') return item;
            let copy = item;
            let itemModified = false;
            for (const f of fields) {
              const idMatch = f.idFields.some((idF) => matchesAnyStaffId(item[idF]));
              const exactOldNameMatch = oldNameLower && String(item[f.nameField] || '').trim().toLowerCase() === oldNameLower;
              if ((idMatch || (exactOldNameMatch && f.idFields.every((idF) => !item[idF]))) && item[f.nameField] !== newName) {
                if (!itemModified) { copy = { ...item }; itemModified = true; }
                copy[f.nameField] = newName;
              }
            }
            if (itemModified) changed++;
            return copy;
          });
          if (changed > 0) {
            await cloudDb.saveSetting(key, nextArr);
            updatedSnapshots += changed;
          }
        } catch (err) {
          console.warn(`Snapshot name sync note (${key}):`, err.message);
        }
      }));
    }

    staffPinCache.clear();
    broadcastEvent('STAFF_UPDATE', { action: 'RENAMED', staffId: id, oldName, newName });
    await recordAuditLog({
      actor: req.headers['x-manager-name'] || 'Manager',
      role: 'MANAGER',
      action: 'UPDATE_STAFF_NAME',
      target: newName,
      detail: `Ubah nama staf: "${oldName}" -> "${newName}" (${updatedSnapshots} riwayat tersinkron).`
    }).catch((err) => console.warn('Audit log rename note:', err.message));

    return res.json({
      success: true,
      oldName,
      newName,
      updatedSnapshots,
      staff: { ...(supaStaff || localStaff), name: newName }
    });
  } catch (err) {
    return res.status(500).json({ error: 'Gagal mengubah nama staf: ' + err.message });
  }
});

// 9. Manager Admin: Toggle Staff Active/Suspended Status
router.put('/staff/:id/status', requireManager, async (req, res) => {
  const { id } = req.params;
  const { is_active } = req.body;

  const statusVal = is_active ? 1 : 0;
  db.prepare('UPDATE staff SET is_active = ? WHERE id = ?').run(statusVal, id);
  staffPinCache.clear();

  if (isSupabaseConfigured) {
    try {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
      let query = supabase.from('staff').update({ is_active: statusVal === 1, updated_at: new Date().toISOString() });
      query = isUuid ? query.eq('id', id) : query.eq('legacy_code', id);
      const { error } = await query;
      if (error) throw error;
    } catch (e) {
      console.warn('Supabase status update note:', e.message);
    }
  }

  broadcastEvent('STAFF_UPDATE', { action: 'STATUS_TOGGLED', staffId: id, is_active: statusVal });
  await recordAuditLog({
    actor: req.headers['x-manager-name'] || 'Manager',
    role: 'MANAGER',
    action: 'STAFF_STATUS_TOGGLE',
    target: String(id),
    detail: `Mengubah status akun staf menjadi ${statusVal ? 'Aktif' : 'Nonaktif/Suspended'}.`
  }).catch(() => {});
  res.json({ success: true, message: `Staff status changed to ${statusVal ? 'Active' : 'Suspended'}.` });
});

// 9b. Manager Admin: Delete Staff Member
router.delete('/staff/:id', requireManager, async (req, res) => {
  const { id } = req.params;

  if (isSupabaseConfigured) {
    try {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
      let query = supabase.from('staff').delete();
      query = isUuid ? query.eq('id', id) : query.eq('legacy_code', id);
      const { error } = await query;
      if (error) throw error;
    } catch (e) {
      console.warn('Supabase staff delete note:', e.message);
    }
  }

  db.prepare('DELETE FROM staff WHERE id = ?').run(id);

  broadcastEvent('STAFF_UPDATE', { action: 'DELETED', staffId: id });
  await recordAuditLog({
    actor: req.headers['x-manager-name'] || 'Manager',
    role: 'MANAGER',
    action: 'STAFF_DELETE',
    target: String(id),
    detail: 'Menghapus data akun staf.'
  }).catch(() => {});
  res.json({ success: true, message: 'Karyawan berhasil dihapus dari sistem.' });
});

// 9c. Staff Custom Profile Photo
router.post('/staff/:id/profile-photo', async (req, res) => {
  const { id } = req.params;
  const { photoBase64 } = req.body || {};

  if (!photoBase64 || typeof photoBase64 !== 'string' || !photoBase64.startsWith('data:image/')) {
    return res.status(400).json({ error: 'Pastikan memilih file foto asli dari galeri HP Anda.' });
  }

  try {
    let staff = null;
    if (isSupabaseConfigured) {
      const supa = await findStaffInSupabase(id);
      if (supa) {
        staff = { ...supa, id: supa.legacy_code || supa.id, uuid: supa.id };
      }
    }
    if (!staff) {
      staff = db.prepare('SELECT * FROM staff WHERE id = ? OR uuid = ?').get(id, id);
    }
    if (!staff) {
      return res.status(404).json({ error: 'Staff tidak ditemukan.' });
    }

    const photoUrl = await savePhoto(photoBase64, `profile_${staff.id}`);
    if (!photoUrl) {
      return res.status(400).json({ error: 'Gagal memproses file foto profil.' });
    }

    const record = { photo_url: photoUrl, updated_at: new Date().toISOString() };
    const localMap = getSetting('staff_profiles') || {};
    const nextLocalMap = { ...localMap };
    if (staff.uuid) nextLocalMap[String(staff.uuid)] = record;
    if (staff.id) nextLocalMap[String(staff.id)] = record;
    setSetting('staff_profiles', nextLocalMap);

    if (isSupabaseConfigured) {
      await cloudDb.saveStaffProfilePhoto({
        staffId: staff.id,
        staffUuid: staff.uuid,
        photoUrl
      });
    }

    const resolvedObj = { profile_photo_url: photoUrl };
    await resolveAttendancePhotoUrls([resolvedObj], ['profile_photo_url']);

    broadcastEvent('STAFF_UPDATE', { action: 'PROFILE_PHOTO_UPDATED', staffId: staff.id });
    return res.json({
      success: true,
      message: 'Foto profil berhasil diperbarui.',
      profile_photo_url: resolvedObj.profile_photo_url
    });
  } catch (err) {
    console.error('Error saving profile photo:', err);
    return res.status(500).json({ error: 'Gagal menyimpan foto profil: ' + err.message });
  }
});

// 9d-2. Staff Personal Biodata / HR Details (KTP, Emergency Contact, Active Bank Account)
async function readStaffBiodataMap() {
  let map = null;
  if (isSupabaseConfigured) {
    try { map = await cloudDb.getSetting('staff_biodata'); } catch {}
  }
  if (!map || typeof map !== 'object') {
    map = getSetting('staff_biodata') || {};
  }
  return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
}

async function writeStaffBiodataMap(map) {
  setSetting('staff_biodata', map);
  if (isSupabaseConfigured) {
    try { await cloudDb.saveSetting('staff_biodata', map, 'Data Pribadi Karyawan (KTP, Darurat, Rekening)'); } catch {}
  }
}

router.get('/staff/:id/biodata', async (req, res) => {
  try {
    const { id } = req.params;
    let staff = null;
    if (isSupabaseConfigured) {
      const supa = await findStaffInSupabase(id);
      if (supa) staff = { ...supa, id: supa.legacy_code || supa.id, uuid: supa.id };
    }
    if (!staff) staff = db.prepare('SELECT id, uuid FROM staff WHERE id = ? OR uuid = ?').get(id, id);
    const map = await readStaffBiodataMap();
    const keys = [String(id), staff?.id, staff?.uuid].filter(Boolean).map(String);
    let rec = null;
    for (const k of keys) {
      if (map[k]) { rec = { ...map[k] }; break; }
    }
    if (rec?.foto_ktp_url) {
      await resolveAttendancePhotoUrls([rec], ['foto_ktp_url']).catch(() => {});
    }
    return res.json({ biodata: rec });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.put('/staff/:id/biodata', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      no_ktp,
      nama_lengkap,
      alamat_sekarang,
      no_whatsapp,
      telp_darurat,
      hubungan_darurat,
      nama_rekening,
      nomor_rekening,
      nama_bank,
      tanggal_bergabung,
      outlet,
      foto_ktp_base64
    } = req.body || {};

    if (!no_ktp || !nama_lengkap || !alamat_sekarang || !telp_darurat || !nama_rekening || !nomor_rekening || !nama_bank || !tanggal_bergabung || !outlet) {
      return res.status(400).json({ error: 'Semua kolom data diri (No. KTP, Nama Lengkap, Alamat, No Wa Darurat, Nama Bank, Rekening, Tanggal Bergabung, Outlet) wajib diisi.' });
    }

    let staff = null;
    if (isSupabaseConfigured) {
      const supa = await findStaffInSupabase(id);
      if (supa) staff = { ...supa, id: supa.legacy_code || supa.id, uuid: supa.id };
    }
    if (!staff) staff = db.prepare('SELECT * FROM staff WHERE id = ? OR uuid = ?').get(id, id);
    if (!staff) return res.status(404).json({ error: 'Staff tidak ditemukan.' });

    const map = await readStaffBiodataMap();
    const keys = [String(id), staff.id, staff.uuid].filter(Boolean).map(String);
    const existing = keys.map((k) => map[k]).find(Boolean) || {};

    let fotoKtpRawUrl = existing.foto_ktp_raw_url || existing.foto_ktp_url || '';
    if (foto_ktp_base64 && typeof foto_ktp_base64 === 'string' && foto_ktp_base64.startsWith('data:image/')) {
      const saved = await savePhoto(foto_ktp_base64, `ktp_${staff.id}`);
      if (!saved) return res.status(400).json({ error: 'Gagal memproses foto KTP.' });
      fotoKtpRawUrl = saved;
    }
    if (!fotoKtpRawUrl) {
      return res.status(400).json({ error: 'Foto KTP wajib diunggah (kamera/galeri).' });
    }

    const record = {
      staff_id: String(staff.id),
      staff_name: staff.name,
      no_ktp: String(no_ktp).trim(),
      nama_lengkap: String(nama_lengkap).trim(),
      alamat_sekarang: String(alamat_sekarang).trim(),
      no_whatsapp: String(no_whatsapp || '').trim(),
      telp_darurat: String(telp_darurat).trim(),
      hubungan_darurat: String(hubungan_darurat || '').trim(),
      nama_rekening: String(nama_rekening).trim(),
      nomor_rekening: String(nomor_rekening).trim(),
      nama_bank: String(nama_bank).trim(),
      tanggal_bergabung: String(tanggal_bergabung).trim(),
      outlet: String(outlet).trim(),
      foto_ktp_raw_url: fotoKtpRawUrl,
      foto_ktp_url: fotoKtpRawUrl,
      updated_at: new Date().toISOString()
    };

    const nextMap = { ...map };
    for (const k of keys) nextMap[k] = record;
    await writeStaffBiodataMap(nextMap);

    const out = { ...record };
    await resolveAttendancePhotoUrls([out], ['foto_ktp_url']).catch(() => {});
    return res.json({ success: true, biodata: out });
  } catch (err) {
    console.error('Error saving staff biodata:', err);
    return res.status(500).json({ error: 'Gagal menyimpan data diri: ' + err.message });
  }
});

router.get('/manager/staff-biodata', requireManager, async (req, res) => {
  try {
    const map = await readStaffBiodataMap();
    const entries = Object.entries(map);
    const list = entries.map(([, v]) => v).filter(Boolean);
    if (list.length > 0) {
      await resolveAttendancePhotoUrls(list, ['foto_ktp_url']).catch(() => {});
    }
    return res.json({ biodataMap: map });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// 9e. Register Official Staff Biometric Face Reference (Liveness verified & separated from profile photo)
router.post('/staff/:id/biometrics', async (req, res) => {
  const { id } = req.params;
  const { photoBase64, livenessVerified } = req.body || {};

  if (!photoBase64) {
    return res.status(400).json({ error: 'Foto biometrik wajah wajib diambil.' });
  }

  let staff = null;
  if (isSupabaseConfigured) {
    const supaStaff = await findStaffInSupabase(id);
    if (supaStaff) staff = { ...supaStaff, id: supaStaff.legacy_code || supaStaff.id, uuid: supaStaff.id };
  }
  if (!staff) {
    staff = db.prepare('SELECT * FROM staff WHERE id = ? OR uuid = ?').get(id, id);
  }
  if (!staff) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });

  try {
    const photoUrl = await savePhoto(photoBase64, `biometric_${staff.id}`);
    if (!photoUrl) {
      return res.status(400).json({ error: 'Gagal memproses file foto biometrik.' });
    }

    const record = { photo_url: photoUrl, liveness_verified: Boolean(livenessVerified), updated_at: new Date().toISOString() };
    const localMap = getSetting('staff_biometrics') || {};
    const nextLocalMap = { ...localMap };
    if (staff.uuid) nextLocalMap[String(staff.uuid)] = record;
    if (staff.id) nextLocalMap[String(staff.id)] = record;
    setSetting('staff_biometrics', nextLocalMap);

    // Also mirror to profile photo if not yet set
    const localProfiles = getSetting('staff_profiles') || {};
    if (!localProfiles[String(staff.uuid)] && !localProfiles[String(staff.id)]) {
      const nextProfiles = { ...localProfiles };
      const profRec = { photo_url: photoUrl, updated_at: new Date().toISOString() };
      if (staff.uuid) nextProfiles[String(staff.uuid)] = profRec;
      if (staff.id) nextProfiles[String(staff.id)] = profRec;
      setSetting('staff_profiles', nextProfiles);
    }

    try {
      db.prepare('UPDATE staff SET avatar = ? WHERE id = ? OR uuid = ?').run(photoUrl, staff.id, staff.id);
    } catch {}

    if (isSupabaseConfigured) {
      try {
        await Promise.race([
          cloudDb.saveStaffBiometricPhoto({
            staffId: staff.id,
            staffUuid: staff.uuid,
            legacyCode: staff.legacy_code,
            photoUrl,
            livenessVerified: Boolean(livenessVerified)
          }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Cloud biometric sync timeout')), 6000))
        ]);
      } catch (e) {
        console.warn('saveStaffBiometricPhoto note:', e.message);
      }
    }

    const resolvedObj = { biometric_photo_url: photoUrl };
    try {
      await Promise.race([
        resolveAttendancePhotoUrls([resolvedObj], ['biometric_photo_url']),
        new Promise((_, reject) => setTimeout(() => reject(new Error('resolveAttendancePhotoUrls timeout')), 3000))
      ]);
    } catch {}

    broadcastEvent('STAFF_UPDATE', { action: 'BIOMETRICS_REGISTERED', staffId: staff.id });
    return res.json({
      success: true,
      message: 'Biometrik wajah berhasil didaftarkan.',
      biometric_photo_url: resolvedObj.biometric_photo_url,
      photo_url: resolvedObj.biometric_photo_url,
      biometrics: { photo_url: resolvedObj.biometric_photo_url }
    });
  } catch (err) {
    console.error('Error registering biometrics:', err);
    return res.status(500).json({ error: 'Gagal mendaftarkan biometrik: ' + err.message });
  }
});

// 9f. Staff Personal Attendance History (Late Check-Ins, Absences & Leaves)
router.get('/staff/:id/attendance-history', async (req, res) => {
  const { id } = req.params;
  const { monthKey } = req.query; // optional YYYY-MM
  
  let targetMonthKey = monthKey;
  if (!targetMonthKey || !/^\d{4}-\d{2}$/.test(targetMonthKey)) {
    const nowWita = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date());
    targetMonthKey = nowWita.substring(0, 7);
  }

  let staff = null;
  if (isSupabaseConfigured) {
    const supaStaff = await findStaffInSupabase(id);
    if (supaStaff) staff = { ...supaStaff, id: supaStaff.legacy_code || supaStaff.id, uuid: supaStaff.id };
  }
  if (!staff) {
    staff = db.prepare('SELECT * FROM staff WHERE id = ? OR uuid = ?').get(id, id);
  }
  if (!staff) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });

  const staffUuid = staff.uuid || staff.id;
  const staffCode = staff.id || staff.legacy_code;

  const [yr, mo] = targetMonthKey.split('-').map(Number);
  const lastDay = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
  const startDate = `${targetMonthKey}-01`;
  const endDate = `${targetMonthKey}-${String(lastDay).padStart(2, '0')}`;

  // 1. Fetch shifts
  let shifts = [];
  if (isSupabaseConfigured) {
    try {
      shifts = await cloudDb.getShifts({ startDate, endDate });
    } catch (e) {
      console.warn('Failed to load cloud shifts for staff history:', e.message);
    }
  }
  if (!shifts || shifts.length === 0) {
    try {
      shifts = db.prepare(`
        SELECT s.*, st.name as staff_name, st.venue as staff_venue, st.role as staff_role
        FROM shifts s
        JOIN staff st ON s.staff_id = st.id
        WHERE s.date >= ? AND s.date <= ?
        ORDER BY s.date DESC, s.id DESC
      `).all(startDate, endDate);
    } catch {}
  }

  // Filter shifts strictly belonging to this staff
  const staffShifts = (shifts || []).filter(s =>
    String(s.staff_id) === String(staffCode) ||
    String(s.staff_id) === String(staffUuid) ||
    String(s.staff_uuid) === String(staffUuid) ||
    String(s.staff_uuid) === String(staffCode)
  );

  // 2. Identify Late Records
  const lateRecords = [];
  const workedDates = new Set();

  for (const s of staffShifts) {
    const shiftDate = s.date || s.shift_date || '';
    if (shiftDate) workedDates.add(shiftDate);

    const flags = Array.isArray(s.flags) ? s.flags : (typeof s.flags === 'string' ? JSON.parse(s.flags || '[]') : []);
    const isLateFlag = flags.some(f => String(f).toLowerCase().includes('late'));
    const isLateStatus = s.late_status === 'PENDING_REVIEW' || s.late_status === 'APPROVED' || s.late_status === 'PARTIAL_APPROVED' || s.late_status === 'REJECTED';
    const isLate = isLateFlag || isLateStatus || Boolean(s.late_reason);

    if (isLate) {
      const schedStart = s.scheduled_start || s.start_time || staff.shift_start || '13:00';
      let lateMinutes = 0;
      let actualTimeWita = '-';

      if (s.checkin_time) {
        try {
          const parts = new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Asia/Makassar',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
          }).formatToParts(new Date(s.checkin_time));
          const h = parseInt(parts.find(p => p.type === 'hour')?.value || '0', 10);
          const m = parseInt(parts.find(p => p.type === 'minute')?.value || '0', 10);
          actualTimeWita = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} WITA`;

          if (schedStart && schedStart.includes(':')) {
            const [sh, sm] = schedStart.split(':').map(Number);
            let diff = (h * 60 + m) - (sh * 60 + sm);
            if (diff < -720) diff += 1440;
            if (diff > 720) diff -= 1440;
            lateMinutes = Math.max(0, diff);
          }
        } catch {}
      }

      lateRecords.push({
        shift_id: s.id,
        date: shiftDate,
        scheduled_start: schedStart,
        actual_time_wita: actualTimeWita,
        checkin_time: s.checkin_time,
        late_minutes: lateMinutes,
        late_reason: s.late_reason || null,
        late_photo_url: s.late_photo_url || null,
        late_status: s.late_status || (flags.includes('FLAG_LATE_EXCUSED') ? 'APPROVED' : (flags.includes('FLAG_LATE_PARTIAL') ? 'PARTIAL_APPROVED' : 'PENDING_REVIEW')),
        late_excused_minutes: s.late_excused_minutes || null,
        late_remaining_minutes: s.late_remaining_minutes != null ? s.late_remaining_minutes : (s.late_status === 'PARTIAL_APPROVED' ? Math.max(0, lateMinutes - (s.late_excused_minutes || 0)) : null),
        late_original_minutes: s.late_original_minutes || lateMinutes,
        late_reviewed_by: s.late_reviewed_by || null,
        late_reviewed_at: s.late_reviewed_at || null,
        late_manager_note: s.late_manager_note || null
      });
    }
  }

  lateRecords.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  // 3. Identify Leaves & Missed Days
  let allLeaves = [];
  if (isSupabaseConfigured) {
    try {
      allLeaves = await cloudDb.getLeaveRequests();
    } catch {}
  }
  if (!allLeaves || allLeaves.length === 0) {
    try {
      allLeaves = getSetting('leave_requests') || [];
    } catch {}
  }

  const staffLeaves = (allLeaves || []).filter(l =>
    (String(l.staff_id) === String(staffCode) ||
    String(l.staff_id) === String(staffUuid) ||
    String(l.staff_name) === String(staff.name)) &&
    (String(l.start_date || '').startsWith(targetMonthKey) || String(l.end_date || '').startsWith(targetMonthKey))
  );

  const leaveRecords = [];
  const leaveDates = new Set();

  for (const l of staffLeaves) {
    const sDate = l.start_date || '';
    const eDate = l.end_date || sDate;
    leaveRecords.push({
      id: l.id,
      type: 'LEAVE',
      category: l.category || l.type || 'IZIN',
      start_date: sDate,
      end_date: eDate,
      requested_days: l.requested_days || 1,
      reason: l.reason || '-',
      status: l.status || 'PENDING',
      reviewed_by: l.reviewed_by || null,
      reviewed_at: l.reviewed_at || null,
      manager_notes: l.manager_notes || null,
      document_url: l.document_url || null
    });

    if (sDate) {
      try {
        const cur = new Date(sDate);
        const end = new Date(eDate);
        while (cur <= end) {
          leaveDates.add(cur.toISOString().substring(0, 10));
          cur.setDate(cur.getDate() + 1);
        }
      } catch {}
    }
  }

  // 4. Identify Potential Unexcused Absences (Alpa) — strictly starting from staff registration date (created_at)
  const currentOpDate = getOperationalDateYMD(new Date());
  const unexcusedAbsences = [];
  const isCurrentMonth = currentOpDate.startsWith(targetMonthKey);
  const maxDayToCheck = isCurrentMonth 
    ? Math.max(1, parseInt(currentOpDate.split('-')[2], 10) - 1)
    : lastDay;

  let accountStartYmd = '';
  if (staff.created_at) {
    try {
      const cDt = new Date(staff.created_at);
      if (!Number.isNaN(cDt.getTime())) {
        accountStartYmd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(cDt);
      }
    } catch {}
  }

  if (staff.division !== 'Management' && staff.shift_start !== 'FLEXIBLE') {
    for (let d = 1; d <= maxDayToCheck; d++) {
      const dayStr = `${targetMonthKey}-${String(d).padStart(2, '0')}`;
      if (accountStartYmd && dayStr < accountStartYmd) continue;
      if (!workedDates.has(dayStr) && !leaveDates.has(dayStr)) {
        unexcusedAbsences.push({
          id: `unexcused_${dayStr}`,
          type: 'UNEXCUSED',
          category: 'ALPA',
          start_date: dayStr,
          end_date: dayStr,
          date: dayStr,
          scheduled_hours: staff.standard_hours || 9,
          scheduled_start: staff.shift_start || '13:00',
          scheduled_end: staff.shift_end || '22:00',
          status: 'TIDAK_HADIR',
          reason: 'Tidak ada data presensi & tidak ada pengajuan izin/cuti yang disetujui.'
        });
      }
    }
  }

  const allAbsences = [...leaveRecords, ...unexcusedAbsences];
  allAbsences.sort((a, b) => {
    const dateA = a.date || a.start_date || '';
    const dateB = b.date || b.start_date || '';
    return dateB.localeCompare(dateA);
  });

  // 5. Fetch Manager Audit Logs and Day Adjustments for this staff
  let auditLogs = [];
  let dayAdjustments = [];
  if (isSupabaseConfigured) {
    try {
      const logs = await cloudDb.getStaffAuditLogs(staffCode);
      const logsByUuid = staffUuid !== staffCode ? await cloudDb.getStaffAuditLogs(staffUuid) : [];
      auditLogs = [...logs, ...logsByUuid];
      
      const allAdj = await cloudDb.getStaffDayAdjustments(targetMonthKey);
      dayAdjustments = (allAdj || []).filter(a =>
        String(a.staff_id) === String(staffCode) ||
        String(a.staff_id) === String(staffUuid) ||
        String(a.staff_name) === String(staff.name)
      );
    } catch (e) {
      console.warn('Failed to fetch audit logs for staff history:', e.message);
    }
  }

  const manualDaysSum = dayAdjustments.reduce((sum, a) => sum + (Number(a.adjustment_days) || 0), 0);
  const totalWorkDaysFinal = Math.max(0, workedDates.size + manualDaysSum);

  const statsObj = {
    actualWorkDays: workedDates.size,
    manualDaysSum,
    workDays: totalWorkDaysFinal,
    totalLate: lateRecords.length,
    approvedLate: lateRecords.filter(r => r.late_status === 'APPROVED').length,
    pendingLate: lateRecords.filter(r => r.late_status === 'PENDING_REVIEW').length,
    rejectedLate: lateRecords.filter(r => r.late_status === 'REJECTED').length,
    totalLeave: leaveRecords.length,
    totalUnexcused: unexcusedAbsences.length
  };

  res.json({
    success: true,
    monthKey: targetMonthKey,
    stats: statsObj,
    summary: statsObj,
    shifts: staffShifts,
    lateRecords,
    absenceRecords: allAbsences,
    auditLogs,
    dayAdjustments
  });
});

// Helper: Auto-seed initial streaks from cloud logs if not yet populated
let isStreakSeeding = false;
async function seedInitialStreaksFromLogs() {
  if (isStreakSeeding || !supabase) return {};
  isStreakSeeding = true;
  try {
    const { data: logs } = await supabase
      .from('attendance_logs')
      .select('staff_id, shift_date, flags')
      .order('shift_date', { ascending: false })
      .limit(500);

    const { data: staffList } = await supabase
      .from('staff')
      .select('id, legacy_code');

    const codeByUuid = {};
    for (const s of staffList || []) {
      if (s.legacy_code) codeByUuid[s.id] = s.legacy_code;
    }

    const byStaff = {};
    for (const l of logs || []) {
      if (!byStaff[l.staff_id]) byStaff[l.staff_id] = [];
      byStaff[l.staff_id].push(l);
    }

    const streakMap = {};
    for (const [staffUuid, sLogs] of Object.entries(byStaff)) {
      let streak = 0;
      let lastOnTime = null;
      let lastCheckin = sLogs[0]?.shift_date || null;
      for (const log of sLogs) {
        const isLate = (log.flags || []).some(f => String(f).includes('Late') || String(f).includes('LATE'));
        if (!isLate) {
          streak++;
          if (!lastOnTime) lastOnTime = log.shift_date;
        } else {
          break;
        }
      }
      const record = {
        currentStreak: streak,
        longestStreak: streak,
        lastOnTimeDate: lastOnTime,
        lastCheckinDate: lastCheckin
      };
      streakMap[staffUuid] = record;
      const legCode = codeByUuid[staffUuid];
      if (legCode) streakMap[legCode] = record;
    }

    setSetting('staff_streaks', streakMap);
    await cloudDb.saveSetting('staff_streaks', streakMap, 'Live Staff On-Time Streaks');
    return streakMap;
  } catch (err) {
    console.warn('Initial streak auto-seed note:', err.message);
    return {};
  } finally {
    isStreakSeeding = false;
  }
}

// Helper: Get Staff Consecutive On-Time Streak Record
export async function getStaffStreakRecord(staffId, staffUuid = null) {
  let streakMap = getSetting('staff_streaks') || {};
  if (isSupabaseConfigured) {
    try {
      const cloudStreaks = await cloudDb.getSetting('staff_streaks');
      if (cloudStreaks && typeof cloudStreaks === 'object' && Object.keys(cloudStreaks).length > 0) {
        streakMap = cloudStreaks;
      } else {
        streakMap = await seedInitialStreaksFromLogs();
      }
    } catch {}
  }
  const key = staffUuid || staffId;
  const streak = streakMap[key] || streakMap[staffId] || {
    currentStreak: 0,
    longestStreak: 0,
    lastOnTimeDate: null,
    lastCheckinDate: null
  };
  return streak;
}

// Helper: Update Staff Streak on Check-In
export async function updateStaffStreak(staff, isLate, checkinTime) {
  let streakMap = getSetting('staff_streaks') || {};
  if (isSupabaseConfigured) {
    try {
      const cloudStreaks = await cloudDb.getSetting('staff_streaks');
      if (cloudStreaks && typeof cloudStreaks === 'object') streakMap = cloudStreaks;
    } catch {}
  }

  const staffKey = staff.uuid || staff.id;
  let userStreak = streakMap[staffKey] || streakMap[staff.id] || {
    currentStreak: 0,
    longestStreak: 0,
    lastOnTimeDate: null,
    lastCheckinDate: null
  };

  const now = new Date(checkinTime || Date.now());
  const dateStr = getOperationalDateYMD(now);
  const yesterdayStr = getOperationalYesterdayYMD(now);

  if (!isLate) {
    if (userStreak.lastOnTimeDate === dateStr) {
      // Same day checkin: maintain current streak
    } else if (userStreak.lastOnTimeDate === yesterdayStr) {
      // Consecutive on-time working day
      userStreak.currentStreak = (userStreak.currentStreak || 0) + 1;
    } else {
      // New streak initiated
      userStreak.currentStreak = 1;
    }
    userStreak.lastOnTimeDate = dateStr;
    userStreak.longestStreak = Math.max(userStreak.longestStreak || 0, userStreak.currentStreak);
  } else {
    // Reset streak on late check-in
    userStreak.currentStreak = 0;
  }
  userStreak.lastCheckinDate = dateStr;

  streakMap[staffKey] = userStreak;
  if (staff.id && staff.id !== staffKey) {
    streakMap[staff.id] = userStreak;
  }

  setSetting('staff_streaks', streakMap);
  try {
    db.prepare(`
      INSERT OR REPLACE INTO staff_streaks (staff_id, current_streak, longest_streak, last_ontime_date, last_checkin_date, updated_at)
      VALUES (?, ?, ?, ?, ?, datetime('now'))
    `).run(staff.id, userStreak.currentStreak, userStreak.longestStreak, userStreak.lastOnTimeDate, userStreak.lastCheckinDate);
  } catch {}

  if (isSupabaseConfigured) {
    try {
      await cloudDb.saveSetting('staff_streaks', streakMap, 'Live Staff On-Time Streaks');
    } catch (e) {
      console.warn('Failed to save staff_streaks to Supabase:', e.message);
    }
  }

  return userStreak;
}

// 10. Staff Check-In
const checkinInFlight = new Set();
router.post('/checkin', async (req, res) => {
  const { staffId, pin, lat, lng, accuracy, photoBase64, timestamp, confirmedShift, lateReason, latePhotoBase64 } = req.body;

  if (!staffId) return res.status(400).json({ error: 'Karyawan wajib dipilih.' });
  if (!photoBase64) return res.status(400).json({ error: 'Foto selfie langsung wajib diambil.' });

  const checkinLockKey = String(staffId);
  if (checkinInFlight.has(checkinLockKey)) {
    return res.status(409).json({ error: 'Check-in sedang diproses. Mohon tunggu sebentar lalu coba lagi.' });
  }
  checkinInFlight.add(checkinLockKey);

  try {
  let staff = db.prepare('SELECT * FROM staff WHERE id = ?').get(staffId);
  if (!staff && isSupabaseConfigured) {
    const supaStaff = await findStaffInSupabase(staffId);
    if (supaStaff) {
      staff = {
        ...supaStaff,
        id: supaStaff.legacy_code || supaStaff.id,
        uuid: supaStaff.id
      };
      try {
        db.prepare(`
          INSERT OR REPLACE INTO staff (id, name, venue, division, role, department, pin, shift_start, shift_end, standard_hours, is_active, uuid)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          staff.id,
          staff.name,
          staff.venue,
          staff.division,
          staff.role,
          staff.department || staff.division,
          staff.pin,
          staff.shift_start || '13:00',
          staff.shift_end || '22:00',
          staff.standard_hours || 8.5,
          staff.is_active ? 1 : 0,
          staff.uuid
        );
      } catch {}
    }
  }

  if (!staff) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
  if (!staff.is_active) return res.status(403).json({ error: 'Akun dinonaktifkan. Hubungi Manajer / HR.' });
  if (pin && staff.pin && staff.pin !== pin.trim()) return res.status(401).json({ error: 'PIN Rahasia salah.' });
  {
    const blocksMap = await readStaffBlocks().catch(() => ({}));
    const activeBlock = getActiveBlockForStaff(staff, blocksMap, getOperationalDateYMD(new Date()));
    if (activeBlock) {
      return res.status(403).json({
        error: formatBlockWarningMessage(activeBlock),
        blocked: true,
        block: activeBlock
      });
    }
  }

  // Auto-close any forgotten previous-day shifts that passed 07:00 WITA cutoff
  if (isSupabaseConfigured) {
    try {
      await cloudDb.autoCloseCutoffShifts(staff.uuid || staff.id);
    } catch {}
  }
  try {
    const curOpDate = getOperationalDateYMD(new Date());
    db.prepare(`
      UPDATE shifts 
      SET status = 'COMPLETED', updated_at = datetime('now')
      WHERE staff_id = ? AND status != 'COMPLETED' AND date < ?
    `).run(staff.id, curOpDate);
  } catch {}

  if (isSupabaseConfigured) {
    try {
      const targetId = staff.uuid || staff.id;
      const { data: supaActive } = await supabase
        .from('attendance_logs')
        .select('id, shift_date')
        .eq('staff_id', targetId)
        .neq('status', 'COMPLETED')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (supaActive) {
        return res.status(400).json({ error: 'Anda sudah memiliki shift yang sedang aktif. Silakan lakukan Check-Out terlebih dahulu.' });
      }

      const sixtySecsAgoIso = new Date(Date.now() - 60 * 1000).toISOString();
      const { data: recentCheckin } = await supabase
        .from('attendance_logs')
        .select('id, check_in_time')
        .eq('staff_id', targetId)
        .gte('check_in_time', sixtySecsAgoIso)
        .order('check_in_time', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (recentCheckin) {
        return res.status(409).json({ error: 'Check-in Anda baru saja tercatat. Mohon tunggu 1 menit lalu refresh halaman.' });
      }
    } catch {}
  }

  const existingActive = db.prepare("SELECT id FROM shifts WHERE (staff_id = ? OR staff_id = ?) AND status != 'COMPLETED'").get(staff.id, staff.uuid || staff.id);
  if (existingActive) {
    return res.status(400).json({ error: 'Anda sudah memiliki shift yang sedang aktif. Silakan lakukan Check-Out terlebih dahulu.' });
  }

  try {
    const sixtySecsAgoIso = new Date(Date.now() - 60 * 1000).toISOString();
    const recentLocal = db.prepare("SELECT id FROM shifts WHERE (staff_id = ? OR staff_id = ?) AND checkin_time >= ? LIMIT 1").get(staff.id, staff.uuid || staff.id, sixtySecsAgoIso);
    if (recentLocal) {
      return res.status(409).json({ error: 'Check-in Anda baru saja tercatat. Mohon tunggu 1 menit lalu refresh halaman.' });
    }
  } catch {}

  // Network info (Informational only - Wi-Fi lock disabled as requested)
  const clientIp = getClientIp(req);
  const wifiValidation = { isMatch: true, matchedSubnet: 'ALL_NETWORKS' };

  // Geofence Check & Input Sanitization (read live Supabase settings when configured)
  let venueLat = getSetting('venue_lat');
  let venueLng = getSetting('venue_lng');
  let geofenceRadius = Number(getSetting('geofence_radius')) || 75;
  if (isSupabaseConfigured) {
    try {
      const [cloudLat, cloudLng, cloudRadius] = await Promise.all([
        cloudDb.getSetting('venue_lat'),
        cloudDb.getSetting('venue_lng'),
        cloudDb.getSetting('geofence_radius')
      ]);
      if (cloudLat != null && Number.isFinite(Number(cloudLat))) venueLat = Number(cloudLat);
      if (cloudLng != null && Number.isFinite(Number(cloudLng))) venueLng = Number(cloudLng);
      if (cloudRadius != null && Number(cloudRadius) > 0) geofenceRadius = Number(cloudRadius);
    } catch {}
  }
  let userLat = lat != null ? parseFloat(lat) : null;
  let userLng = lng != null ? parseFloat(lng) : null;
  // Sanitize coordinates against out-of-range spoofing
  if (isNaN(userLat) || userLat < -90 || userLat > 90) userLat = null;
  if (isNaN(userLng) || userLng < -180 || userLng > 180) userLng = null;
  const distance = calculateDistanceMeters(userLat, userLng, venueLat, venueLng);

  // Hard-block check-in outside geofence radius (kecuali Hendy/Hendi dan Doni)
  const geoExemptCodes = new Set(['JP-SER-8978737', 'LC-SER-7857276', 'JP-MAN-5613695', 'JP-ASS-1907860', 'JP-ASS-2071819']);
  const geoExemptNames = new Set(['hendy', 'hendi', 'doni']);
  const isGeoExempt =
    geoExemptCodes.has(String(staff.legacy_code || staff.id || '').toUpperCase()) ||
    geoExemptNames.has(String(staff.name || '').trim().toLowerCase());
  if (!isGeoExempt && distance != null && geofenceRadius > 0 && distance > geofenceRadius) {
    return res.status(403).json({
      error: `Check-in ditolak: lokasi Anda (${Math.round(distance)} m) berada di luar radius geofence (${geofenceRadius} m). Pastikan Anda berada di lokasi kerja dan Lokasi Akurat (Precise Location) aktif.`,
      outsideGeofence: true,
      distance: Math.round(distance),
      geofenceRadius
    });
  }

  const photoUrl = await savePhoto(photoBase64, `in_${staff.id}`);
  const now = new Date();
  let checkinTime = now.toISOString();
  const offlineCap = req.headers['x-offline-synced'] === 'true' ? req.headers['x-offline-captured-at'] : null;
  if (offlineCap) {
    const capTs = new Date(offlineCap).getTime();
    if (!isNaN(capTs) && capTs <= now.getTime() + 60000 && now.getTime() - capTs <= 7 * 24 * 60 * 60 * 1000) {
      checkinTime = new Date(capTs).toISOString();
    }
  } else if (timestamp) {
    const clientTs = new Date(timestamp).getTime();
    if (!isNaN(clientTs) && Math.abs(now.getTime() - clientTs) <= 5 * 60 * 1000) {
      checkinTime = timestamp;
    }
  }
  const dateStr = getOperationalDateYMD(checkinTime);

  // Shift schedule determination (from staff confirmation dialog or 30-min window detection)
  let scheduledStart = confirmedShift?.start_time;
  let scheduledEnd = confirmedShift?.end_time;
  let shiftNumber = confirmedShift?.shift_number;
  let shiftName = confirmedShift?.name;

  const eligibleFlexibleStaff = await getEligibleFlexible9hStaff();
  const isEligibleFlexible = (
    eligibleFlexibleStaff.includes(String(staff.id)) ||
    (staff.legacy_code && eligibleFlexibleStaff.includes(String(staff.legacy_code))) ||
    (staff.uuid && eligibleFlexibleStaff.includes(String(staff.uuid))) ||
    staff.shift_start === 'FLEXIBLE'
  );

  const isFlex9h = (
    isEligibleFlexible ||
    scheduledStart === 'FLEXIBLE' ||
    (shiftName && shiftName.toLowerCase().includes('fleksibel 9')) ||
    staff.shift_start === 'FLEXIBLE'
  );

  if (isFlex9h) {
    const isMgmtCheckin =
      staff.division === 'Management' ||
      (staff.role && String(staff.role).toLowerCase().includes('manager')) ||
      ['JP-MAN-5613695', 'JP-ASS-1907860', 'JP-ASS-2071819'].includes(String(staff.legacy_code || staff.id || '').toUpperCase());
    scheduledStart = 'FLEXIBLE';
    shiftNumber = 99;
    shiftName = isMgmtCheckin ? 'Shift Fleksibel 9 Jam (Tanpa Istirahat)' : 'Shift Fleksibel 9 Jam (HOD)';
    try {
      const cinDate = new Date(checkinTime);
      const targetEnd = new Date(cinDate.getTime() + 9 * 60 * 60 * 1000);
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Makassar',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).formatToParts(targetEnd);
      const endH = parts.find(p => p.type === 'hour')?.value || '00';
      const endM = parts.find(p => p.type === 'minute')?.value || '00';
      scheduledEnd = `${endH}:${endM}`;
    } catch {
      scheduledEnd = 'FLEXIBLE';
    }
  } else {
    let splitHandled = false;
    try {
      const liveRosterEntry = await resolveRosterEntryForStaffDate(staff, dateStr);
      if (
        confirmedShift?.isSplit ||
        confirmedShift?.id === 'cs_split' ||
        String(confirmedShift?.name || '').toUpperCase().startsWith('SPLIT') ||
        isSplitRosterEntry(liveRosterEntry)
      ) {
        const mCfg = await readMasterSettings().catch(() => ({}));
        const sess = resolveSplitSessionForTime(liveRosterEntry || confirmedShift, mCfg, checkinTime);
        scheduledStart = sess.startTime;
        scheduledEnd = sess.endTime;
        shiftName = sess.name;
        shiftNumber = sess.sessionNumber;
        splitHandled = true;
      }
    } catch {}
    if (!splitHandled && !scheduledStart) {
      const schedules = db.prepare(`
        SELECT * FROM shift_schedules 
        WHERE venue = ? AND division = ?
        ORDER BY shift_number ASC
      `).all(staff.venue, staff.division);

      const rosterEntry = await resolveRosterEntryForStaffDate(staff, dateStr, schedules).catch(() => null);
      if (rosterEntry && !rosterEntry.isOff && rosterEntry.startTime) {
        scheduledStart = rosterEntry.startTime;
        scheduledEnd = rosterEntry.endTime || staff.shift_end || '22:00';
        shiftNumber = rosterEntry.shiftNumber || 1;
        shiftName = `${rosterEntry.floor ? rosterEntry.floor + ' • ' : ''}${rosterEntry.label || `Shift ${shiftNumber}`}`;
      } else {
        const matchedSchedule = detectShiftSchedule(schedules, checkinTime);
        scheduledStart = matchedSchedule ? matchedSchedule.start_time : (staff.shift_start || '13:00');
        scheduledEnd = matchedSchedule ? matchedSchedule.end_time : (staff.shift_end || '22:00');
        shiftNumber = matchedSchedule?.shift_number || 1;
        shiftName = matchedSchedule?.name || `Shift ${shiftNumber}`;
      }
    } else if (!splitHandled && !shiftNumber) {
      try {
        const matched = db.prepare('SELECT shift_number, name FROM shift_schedules WHERE venue = ? AND division = ? AND start_time = ? LIMIT 1').get(staff.venue, staff.division, scheduledStart);
        if (matched) {
          shiftNumber = matched.shift_number;
          shiftName = matched.name;
        }
      } catch {}
    }
  }

  const flags = evaluateCheckinFlags({
    clientIp,
    lat: userLat,
    lng: userLng,
    distance,
    accuracy: accuracy != null ? parseFloat(accuracy) : null,
    wifiPass: wifiValidation.isMatch,
    geofenceRadius,
    scheduledStart,
    checkinTime,
    division: staff.division
  });

  // Upload optional late proof photo if provided
  let latePhotoUrl = null;
  if (latePhotoBase64) {
    try {
      latePhotoUrl = await savePhoto(latePhotoBase64, 'late_proof');
    } catch (e) {
      console.warn('Late proof photo upload note:', e.message);
    }
  }

  // Biometric Face Recognition Verification against registered Official Staff Biometrics (Separated from Profile Photos)
  let refBiometricPhoto = null;
  try {
    let biometricsMap = getSetting('staff_biometrics') || {};
    if (isSupabaseConfigured) {
      const cloudBiometrics = await cloudDb.getStaffBiometricsMap();
      if (cloudBiometrics && Object.keys(cloudBiometrics).length > 0) biometricsMap = cloudBiometrics;
    }
    const bEntry = biometricsMap?.[staff.uuid] || biometricsMap?.[staff.id] || null;
    if (bEntry?.photo_url) {
      const resolvedTarget = [{ photo_url: bEntry.photo_url }];
      await resolveAttendancePhotoUrls(resolvedTarget, ['photo_url']);
      refBiometricPhoto = resolvedTarget[0].photo_url;
    }
  } catch (err) {
    console.warn('Error resolving staff biometric photo for face match:', err.message);
  }

  const faceRecogResult = { verified: true, status: 'DISABLED', similarity: null, distance: null };

  // Sync to Supabase Cloud if connected
  let supaShift = null;
  if (isSupabaseConfigured) {
    try {
      supaShift = await cloudDb.recordCheckin({
        staffId: staff.uuid || staff.id || staffId,
        checkinTime,
        userLat,
        userLng,
        accuracy,
        distance,
        photoUrl,
        clientIp,
        wifiPass: wifiValidation.isMatch,
        flags,
        scheduledStart,
        scheduledEnd,
        shiftNumber,
        shiftName,
        lateReason,
        latePhotoUrl,
        faceRecogStatus: faceRecogResult.status,
        faceRecogSimilarity: faceRecogResult.similarity,
        faceRecogDistance: faceRecogResult.distance
      });
    } catch (e) {
      console.warn('Supabase Checkin Cloud Sync Note:', e.message);
    }
  }

  const isLate = (flags || []).some(f => String(f).includes('Late') || String(f).includes('LATE'));
  const shiftNotesJson = JSON.stringify({
    scheduled_start: scheduledStart,
    scheduled_end: scheduledEnd,
    shift_number: shiftNumber,
    shift_name: shiftName,
    late_reason: lateReason || null,
    late_photo_url: latePhotoUrl || null,
    late_status: isLate ? (lateReason ? 'PENDING_REVIEW' : null) : null,
    face_recog_status: faceRecogResult.status,
    face_recog_similarity: faceRecogResult.similarity,
    face_recog_distance: faceRecogResult.distance
  });

  let newShift = null;
  try {
    const result = db.prepare(`
      INSERT INTO shifts (
        staff_id, date, scheduled_start, scheduled_end,
        checkin_time, checkin_lat, checkin_lng, checkin_accuracy,
        checkin_distance, checkin_photo, checkin_ip, checkin_wifi_pass,
        status, flags, supabase_id, notes
      ) VALUES (
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        'IN_PROGRESS', ?, ?, ?
      )
    `).run(
      staff.id,
      dateStr,
      scheduledStart,
      scheduledEnd,
      checkinTime,
      userLat,
      userLng,
      accuracy || null,
      distance,
      photoUrl,
      clientIp,
      wifiValidation.isMatch ? 1 : 0,
      JSON.stringify(flags),
      supaShift?.id || null,
      shiftNotesJson
    );

    newShift = db.prepare(`
      SELECT s.*, st.name as staff_name, st.venue, st.division, st.role, st.department
      FROM shifts s
      JOIN staff st ON s.staff_id = st.id
      WHERE s.id = ?
    `).get(result.lastInsertRowid);
    if (newShift) newShift.flags = flags;
  } catch (localErr) {
    if (supaShift) {
      console.warn('Local check-in insert failed but Supabase succeeded; continuing with cloud record:', localErr.message);
    } else {
      throw localErr;
    }
  }

  let streakRecord = { currentStreak: 0 };
  try {
    streakRecord = await updateStaffStreak(staff, isLate, checkinTime);
  } catch (streakErr) {
    console.warn('Streak update failed (non-critical):', streakErr.message);
  }

  const shiftResponse = newShift || supaShift;
  if (shiftResponse) {
    shiftResponse.streak = streakRecord.currentStreak || 0;
    await resolveAttendancePhotoUrls([shiftResponse]);
  }

  broadcastEvent('SHIFT_UPDATE', { action: 'CHECKIN', shift: shiftResponse });
  broadcastEvent('LEADERBOARD_UPDATE');

  let responseMessage = 'Absensi Masuk Berhasil Dicatat!';
  if (faceRecogResult.status === 'MISMATCH') {
    responseMessage = 'Absensi Masuk Tercatat (Catatan: Wajah Tidak Cocok & Dilaporkan ke Manajer)';
  }

  res.json({
    success: true,
    message: responseMessage,
    shift: shiftResponse,
    streak: streakRecord.currentStreak || 0,
    flags,
    faceRecog: faceRecogResult
  });
  } catch (err) {
    console.error('Check-in error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Gagal memproses check-in. Silakan coba lagi.' });
    }
  } finally {
    checkinInFlight.delete(checkinLockKey);
  }
});

// 11. Staff Start Break
const DEFAULT_BREAK_AUTH_SETTINGS = {
  enabled: true,
  requiredDivisions: ['Server', 'Bar', 'Cashier'],
  allowManagement: true,
  authorizerStaffIds: []
};

async function getBreakAuthSettings() {
  let raw = null;
  if (isSupabaseConfigured) {
    try {
      raw = await cloudDb.getSetting(APP_SETTINGS_KEYS.BREAK_AUTH_SETTINGS);
    } catch {}
  }
  if (!raw) {
    try { raw = getSetting(APP_SETTINGS_KEYS.BREAK_AUTH_SETTINGS); } catch {}
  }
  const merged = { ...DEFAULT_BREAK_AUTH_SETTINGS, ...(raw && typeof raw === 'object' ? raw : {}) };
  merged.enabled = merged.enabled !== false;
  merged.allowManagement = merged.allowManagement !== false;
  merged.requiredDivisions = Array.isArray(merged.requiredDivisions) ? merged.requiredDivisions : DEFAULT_BREAK_AUTH_SETTINGS.requiredDivisions;
  merged.authorizerStaffIds = Array.isArray(merged.authorizerStaffIds) ? merged.authorizerStaffIds.map(String) : [];
  return merged;
}

async function getBreakAuthNonces() {
  let raw = null;
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('app_settings')
        .select('value')
        .eq('key', APP_SETTINGS_KEYS.BREAK_AUTH_NONCES)
        .maybeSingle();
      if (!error && data?.value !== undefined && data?.value !== null) {
        raw = data.value;
      }
    } catch {}
  }
  if (!raw && isSupabaseConfigured) {
    try { raw = await cloudDb.getSetting(APP_SETTINGS_KEYS.BREAK_AUTH_NONCES); } catch {}
  }
  if (!raw) {
    try { raw = getSetting(APP_SETTINGS_KEYS.BREAK_AUTH_NONCES); } catch {}
  }
  return raw && typeof raw === 'object' ? { ...raw } : {};
}

async function bumpBreakAuthNonce(authorizerId) {
  const key = String(authorizerId || 'MANAGEMENT');
  const nonces = await getBreakAuthNonces();
  const nextVal = (Number(nonces[key]) || 1) + 1;
  nonces[key] = nextVal;
  try { setSetting(APP_SETTINGS_KEYS.BREAK_AUTH_NONCES, nonces); } catch {}
  if (isSupabaseConfigured) {
    await cloudDb.saveSetting(APP_SETTINGS_KEYS.BREAK_AUTH_NONCES, nonces, 'Single-use break authorization PIN nonces');
  }
  return nextVal;
}

function computeBreakTotpCode(authorizerId, nonce) {
  const secret = process.env.ADMIN_PIN || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error('Break TOTP secret is not configured');
  const digest = crypto.createHmac('sha256', secret).update(`${String(authorizerId)}:nonce:${Number(nonce) || 1}`).digest();
  const num = ((digest[0] << 24) | (digest[1] << 16) | (digest[2] << 8) | digest[3]) >>> 0;
  return String(num % 10000).padStart(4, '0');
}

async function resolveBreakAuthorizers(cfg) {
  let allStaff = [];
  if (isSupabaseConfigured) {
    try { allStaff = await cloudDb.getStaff(); } catch {}
  } else {
    try { allStaff = db.prepare('SELECT * FROM staff WHERE is_active = 1').all(); } catch {}
  }
  const activeStaff = (allStaff || []).filter((s) => s.is_active !== false && s.is_active !== 0);
  const selectedSet = new Set((cfg.authorizerStaffIds || []).map((x) => String(x).trim().toUpperCase()));
  const list = [];

  for (const s of activeStaff) {
    const keys = [s.id, s.legacy_code, s.uuid].filter(Boolean).map((x) => String(x).trim().toUpperCase());
    if (keys.some((k) => selectedSet.has(k))) {
      list.push({ id: String(s.legacy_code || s.id), uuid: String(s.id), name: s.name });
    }
  }
  if (cfg.allowManagement) {
    list.push({ id: 'MANAGEMENT', uuid: 'MANAGEMENT', name: 'Team Management' });
  }
  const names = list.map((a) => a.name);
  let authorizerText = 'Team Management';
  if (names.length === 1) {
    authorizerText = names[0];
  } else if (names.length > 1) {
    authorizerText = `${names.slice(0, -1).join(', ')}, atau ${names[names.length - 1]}`;
  }
  return { list, names, authorizerText };
}

function staffRequiresBreakAuth(staff, cfg) {
  if (!cfg?.enabled || !staff) return false;
  const venue = String(staff.venue || '').replace(/\s+/g, '').toLowerCase();
  if (!venue.includes('luckycat')) return false;
  const divLower = String(staff.division || staff.role || '').toLowerCase();
  return (cfg.requiredDivisions || []).some((d) => divLower.includes(String(d).toLowerCase()));
}

async function verifyBreakAuthCode(inputCode, cfg) {
  const clean = String(inputCode || '').trim();
  if (!/^\d{4}$/.test(clean)) return { valid: false };
  const { list } = await resolveBreakAuthorizers(cfg);
  const nonces = await getBreakAuthNonces();
  for (const auth of list) {
    const candidates = [auth.id, auth.uuid].filter(Boolean);
    for (const aid of candidates) {
      const nonce = Number(nonces[aid]) || 1;
      if (computeBreakTotpCode(aid, nonce) === clean) {
        await bumpBreakAuthNonce(aid);
        return { valid: true, authorizerId: auth.id, authorizerName: auth.name };
      }
    }
  }
  return { valid: false };
}

async function mergeAttendanceNotes(attendanceId, patchObj) {
  if (!isSupabaseConfigured || !attendanceId || !patchObj) return;
  try {
    const { data } = await supabase.from('attendance_logs').select('notes').eq('id', attendanceId).maybeSingle();
    let parsed = {};
    try { parsed = typeof data?.notes === 'string' ? JSON.parse(data.notes || '{}') : (data?.notes || {}); } catch {}
    const nextNotes = JSON.stringify({ ...parsed, ...patchObj });
    await supabase.from('attendance_logs').update({ notes: nextNotes, updated_at: new Date().toISOString() }).eq('id', attendanceId);
  } catch (e) {
    console.warn('mergeAttendanceNotes error:', e.message);
  }
}

router.get('/breaks/auth-config', async (req, res) => {
  try {
    const cfg = await getBreakAuthSettings();
    const { names, authorizerText } = await resolveBreakAuthorizers(cfg);
    res.json({
      enabled: cfg.enabled,
      requiredDivisions: cfg.requiredDivisions,
      allowManagement: cfg.allowManagement,
      authorizerStaffIds: cfg.authorizerStaffIds,
      authorizerNames: names,
      authorizerText
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/breaks/auth-code', async (req, res) => {
  try {
    const { staffId, role } = req.query || {};
    const cfg = await getBreakAuthSettings();
    const nonces = await getBreakAuthNonces();

    const adminPin = req.headers['x-admin-pin'] || req.query.pin;
    if (role === 'manager' || adminPin) {
      const auth = await verifyManagementAuth(adminPin);
      if (auth.authorized) {
        const nonce = Number(nonces['MANAGEMENT']) || 1;
        return res.json({
          authorized: true,
          authorizerId: 'MANAGEMENT',
          authorizerName: auth.reviewerName || 'Team Management',
          code: computeBreakTotpCode('MANAGEMENT', nonce),
          nonce,
          singleUse: true
        });
      }
    }

    if (staffId) {
      let staff = null;
      if (isSupabaseConfigured) {
        const supa = await findStaffInSupabase(staffId);
        if (supa) staff = { ...supa, id: supa.legacy_code || supa.id, uuid: supa.id };
      }
      if (!staff) {
        try { staff = db.prepare('SELECT * FROM staff WHERE id = ? OR uuid = ?').get(staffId, staffId); } catch {}
      }
      if (staff) {
        const keys = [staff.id, staff.legacy_code, staff.uuid].filter(Boolean).map((x) => String(x).trim().toUpperCase());
        const selectedSet = new Set((cfg.authorizerStaffIds || []).map((x) => String(x).trim().toUpperCase()));
        const isMgmt =
          cfg.allowManagement &&
          (String(staff.role || '').toLowerCase().includes('manager') ||
            String(staff.division || '').toLowerCase().includes('management') ||
            String(staff.role || '').toLowerCase() === 'supervisor');
        if (keys.some((k) => selectedSet.has(k))) {
          const aid = String(staff.legacy_code || staff.id);
          const nonce = Number(nonces[aid]) || 1;
          return res.json({
            authorized: true,
            authorizerId: aid,
            authorizerName: staff.name,
            code: computeBreakTotpCode(aid, nonce),
            nonce,
            singleUse: true
          });
        }
        if (isMgmt) {
          const nonce = Number(nonces['MANAGEMENT']) || 1;
          return res.json({
            authorized: true,
            authorizerId: 'MANAGEMENT',
            authorizerName: staff.name || 'Team Management',
            code: computeBreakTotpCode('MANAGEMENT', nonce),
            nonce,
            singleUse: true
          });
        }
      }
    }

    res.json({ authorized: false });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/admin/break-auth-settings', async (req, res) => {
  const pin = req.headers['x-admin-pin'] || req.query.pin;
  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
  const cfg = await getBreakAuthSettings();
  const { names, authorizerText } = await resolveBreakAuthorizers(cfg);
  res.json({ ...cfg, authorizerNames: names, authorizerText });
});

router.put('/admin/break-auth-settings', async (req, res) => {
  const pin = req.headers['x-admin-pin'] || req.body?.pin;
  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized) return res.status(403).json({ error: 'Akses ditolak.' });
  const prev = await getBreakAuthSettings();
  const next = {
    enabled: req.body?.enabled !== undefined ? Boolean(req.body.enabled) : prev.enabled,
    requiredDivisions: Array.isArray(req.body?.requiredDivisions) ? req.body.requiredDivisions : prev.requiredDivisions,
    allowManagement: req.body?.allowManagement !== undefined ? Boolean(req.body.allowManagement) : prev.allowManagement,
    authorizerStaffIds: Array.isArray(req.body?.authorizerStaffIds) ? req.body.authorizerStaffIds.map(String) : prev.authorizerStaffIds
  };
  try { setSetting(APP_SETTINGS_KEYS.BREAK_AUTH_SETTINGS, next); } catch {}
  if (isSupabaseConfigured) {
    await cloudDb.saveSetting(APP_SETTINGS_KEYS.BREAK_AUTH_SETTINGS, next, 'Pengaturan PIN Dinamis Otorisasi Istirahat');
  }
  const { names, authorizerText } = await resolveBreakAuthorizers(next);
  await recordAuditLog({
    actor: auth.reviewerName || 'Manager',
    role: auth.role || 'MANAGER',
    action: 'BREAK_AUTH_UPDATE',
    target: 'PIN Istirahat',
    detail: `Enabled: ${next.enabled ? 'Ya' : 'Tidak'} · Divisi: ${(next.requiredDivisions || []).join(', ') || '-'}`
  }).catch(() => {});
  res.json({ success: true, ...next, authorizerNames: names, authorizerText });
});

router.post('/break/start', async (req, res) => {
  const { shiftId, staffId, pin, photoBase64, timestamp, lat, lng, accuracy, breakAuthCode } = req.body;

  let staff = null;
  if (isSupabaseConfigured) {
    const supaStaff = await findStaffInSupabase(staffId);
    if (supaStaff) {
      staff = { ...supaStaff, id: supaStaff.legacy_code || supaStaff.id, uuid: supaStaff.id };
    }
  }
  if (!staff) {
    staff = db.prepare('SELECT * FROM staff WHERE id = ?').get(staffId);
  }

  if (!staff) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });

  let breakStartAuthorizedBy = null;
  const breakCfg = await getBreakAuthSettings();
  if (staffRequiresBreakAuth(staff, breakCfg)) {
    const check = await verifyBreakAuthCode(breakAuthCode, breakCfg);
    if (!check.valid) {
      const { authorizerText } = await resolveBreakAuthorizers(breakCfg);
      return res.status(403).json({
        error: `PIN dinamis diperlukan. Minta PIN istirahat ke ${authorizerText}.`,
        requiresBreakAuth: true,
        authorizerText
      });
    }
    breakStartAuthorizedBy = check.authorizerName;
  }

  let shift = null;
  const isShiftUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(shiftId || ''));

  if (isShiftUuid && isSupabaseConfigured) {
    try {
      const { data: cloudShift } = await supabase
        .from('attendance_logs')
        .select('*')
        .eq('id', shiftId)
        .maybeSingle();

      if (cloudShift) {
        let parsedNotes = {};
        try { parsedNotes = JSON.parse(cloudShift.notes || '{}'); } catch {}
        let supaBreaks = [];
        try {
          const { data: brRows } = await supabase
            .from('break_logs')
            .select('status, break_start')
            .eq('attendance_id', cloudShift.id);
          if (Array.isArray(brRows)) supaBreaks = brRows;
        } catch {}
        const completedOrActiveBreak = supaBreaks.length > 0;
        shift = {
          id: cloudShift.id,
          supabase_id: cloudShift.id,
          staff_id: cloudShift.staff_id,
          status: cloudShift.status,
          break_status: cloudShift.status === 'ON_BREAK' ? 'ON_BREAK' : (completedOrActiveBreak ? 'COMPLETED' : 'NONE'),
          break_count: supaBreaks.length,
          break_start_time: supaBreaks[0]?.break_start || null,
          flags: JSON.stringify(cloudShift.flags || []),
          checkin_time: cloudShift.check_in_time,
          scheduled_start: parsedNotes.scheduled_start || staff.shift_start || '13:00',
          scheduled_end: parsedNotes.scheduled_end || staff.shift_end || '22:00'
        };
      }
    } catch (e) {}
  }

  if (!shift && shiftId && !isShiftUuid) {
    try { shift = db.prepare('SELECT * FROM shifts WHERE id = ?').get(shiftId); } catch {}
  }
  if (!shift) {
    try { shift = db.prepare("SELECT * FROM shifts WHERE staff_id = ? AND status != 'COMPLETED' ORDER BY id DESC LIMIT 1").get(staff.id); } catch {}
  }

  // Cloud fallback if shift is missing in this serverless container
  if (!shift && isSupabaseConfigured) {
    try {
      const targetStaffUuid = staff?.uuid || (await findStaffInSupabase(staff?.id || staffId))?.id || staffId;
      const { data } = await supabase
        .from('attendance_logs')
        .select('*')
        .eq('staff_id', targetStaffUuid)
        .neq('status', 'COMPLETED')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (data) {
        let parsedNotes = {};
        try { parsedNotes = JSON.parse(data.notes || '{}'); } catch {}
        let supaBreaks = [];
        try {
          const { data: brRows } = await supabase
            .from('break_logs')
            .select('status, break_start')
            .eq('attendance_id', data.id);
          if (Array.isArray(brRows)) supaBreaks = brRows;
        } catch {}
        const completedOrActiveBreak = supaBreaks.length > 0;
        shift = {
          id: data.id,
          supabase_id: data.id,
          staff_id: data.staff_id,
          status: data.status,
          break_status: data.status === 'ON_BREAK' ? 'ON_BREAK' : (completedOrActiveBreak ? 'COMPLETED' : 'NONE'),
          break_count: supaBreaks.length,
          break_start_time: supaBreaks[0]?.break_start || null,
          flags: JSON.stringify(data.flags || []),
          checkin_time: data.check_in_time,
          scheduled_start: parsedNotes.scheduled_start || staff.shift_start || '13:00',
          scheduled_end: parsedNotes.scheduled_end || staff.shift_end || '22:00'
        };
      }
    } catch (e) {}
  }

  if (!shift) return res.status(404).json({ error: 'Shift aktif tidak ditemukan.' });

  const staffOwnerKeys = [staff?.id, staff?.uuid, staff?.legacy_code].filter(Boolean).map(String);
  const shiftOwnerKeys = [shift.staff_id, shift.staff_uuid].filter(Boolean).map(String);
  if (shiftOwnerKeys.length > 0 && staffOwnerKeys.length > 0 && !shiftOwnerKeys.some((k) => staffOwnerKeys.includes(k))) {
    return res.status(403).json({ error: 'Shift ini bukan milik Anda.' });
  }

  // STRICT RULE: Break is only allowed 1 time per shift (max 1 hour duration enforced)
  if (shift.break_count >= 1 || shift.break_start_time || shift.break_status === 'COMPLETED' || shift.break_status === 'ON_BREAK') {
    return res.status(400).json({ error: 'Istirahat hanya diperbolehkan 1 kali per shift dan sudah pernah diambil.' });
  }

  if (!photoBase64) return res.status(400).json({ error: 'Foto selfie mulai istirahat wajib diambil.' });

  const photoUrl = await savePhoto(photoBase64, `break_start_${staff.id}`);
  const startTime = timestamp || new Date().toISOString();

  try {
    const localExists = db.prepare('SELECT 1 FROM shifts WHERE id = ?').get(shift.id);
    if (localExists) {
      const upd = db.prepare(`
        UPDATE shifts SET
          break_status = 'ON_BREAK',
          break_start_time = ?,
          break_start_photo = ?,
          updated_at = datetime('now')
        WHERE id = ? AND (break_status IS NULL OR break_status = 'NONE') AND COALESCE(break_count, 0) = 0
      `).run(startTime, photoUrl, shift.id);
      if (upd.changes === 0) {
        return res.status(400).json({ error: 'Istirahat hanya diperbolehkan 1 kali per shift dan sudah pernah diambil.' });
      }
    }
  } catch {}

  const brkStartLat = lat != null && Number.isFinite(parseFloat(lat)) ? parseFloat(lat) : null;
  const brkStartLng = lng != null && Number.isFinite(parseFloat(lng)) ? parseFloat(lng) : null;
  const brkStartAcc = accuracy != null && Number.isFinite(parseFloat(accuracy)) ? parseFloat(accuracy) : null;
  let brkStartDist = null;
  if (brkStartLat != null && brkStartLng != null) {
    const vLat = getSetting('venue_lat') || -8.780981;
    const vLng = getSetting('venue_lng') || 115.176863;
    brkStartDist = Math.round(calculateDistanceMeters(vLat, vLng, brkStartLat, brkStartLng));
  }
  const breakStartGeoNotes = {};
  if (breakStartAuthorizedBy) breakStartGeoNotes.break_start_authorized_by = breakStartAuthorizedBy;
  if (brkStartLat != null && brkStartLng != null) {
    breakStartGeoNotes.break_start_lat = brkStartLat;
    breakStartGeoNotes.break_start_lng = brkStartLng;
    breakStartGeoNotes.break_start_accuracy = brkStartAcc;
    breakStartGeoNotes.break_start_distance = brkStartDist;
  }

  if (isSupabaseConfigured) {
    try {
      await cloudDb.recordBreakStart({
        attendanceId: shift.supabase_id || shift.id,
        staffId: staff.uuid || staff.id,
        photoUrl
      });
      if (Object.keys(breakStartGeoNotes).length > 0) {
        await mergeAttendanceNotes(shift.supabase_id || shift.id, breakStartGeoNotes);
      }
    } catch (e) {
      console.warn('Supabase Break Start Cloud Sync Note:', e.message);
    }
  }

  let updatedShift = null;
  try {
    updatedShift = db.prepare('SELECT s.*, st.name as staff_name, st.venue, st.division FROM shifts s JOIN staff st ON s.staff_id = st.id WHERE s.id = ?').get(shift.id);
  } catch {}

  if (updatedShift) {
    updatedShift.flags = JSON.parse(updatedShift.flags || '[]');
  } else {
    updatedShift = {
      ...shift,
      break_status: 'ON_BREAK',
      break_start_time: startTime,
      break_start_photo: photoUrl,
      staff_name: staff.name,
      staff_venue: staff.venue,
      staff_division: staff.division
    };
  }

  if (updatedShift) await resolveAttendancePhotoUrls([updatedShift]);

  broadcastEvent('SHIFT_UPDATE', { action: 'BREAK_START', shift: updatedShift });

  res.json({
    success: true,
    message: 'Waktu Istirahat Dimulai! Maksimal 1 jam.',
    shift: updatedShift
  });
});

// 12. Staff End Break (LuckyCat Only)
router.post('/break/end', async (req, res) => {
  const { shiftId, staffId, pin, photoBase64, timestamp, lat, lng, accuracy, breakAuthCode } = req.body;

  let staff = null;
  if (isSupabaseConfigured) {
    const supaStaff = await findStaffInSupabase(staffId);
    if (supaStaff) {
      staff = { ...supaStaff, id: supaStaff.legacy_code || supaStaff.id, uuid: supaStaff.id };
    }
  }
  if (!staff) {
    staff = db.prepare('SELECT * FROM staff WHERE id = ?').get(staffId);
  }

  let breakEndAuthorizedBy = null;
  if (staff) {
    const breakCfg = await getBreakAuthSettings();
    if (staffRequiresBreakAuth(staff, breakCfg)) {
      const check = await verifyBreakAuthCode(breakAuthCode, breakCfg);
      if (!check.valid) {
        const { authorizerText } = await resolveBreakAuthorizers(breakCfg);
        return res.status(403).json({
          error: `PIN dinamis diperlukan. Minta PIN selesai istirahat ke ${authorizerText}.`,
          requiresBreakAuth: true,
          authorizerText
        });
      }
      breakEndAuthorizedBy = check.authorizerName;
    }
  }

  let shift = null;
  const isShiftUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(shiftId || ''));

  if (isShiftUuid && isSupabaseConfigured) {
    try {
      const { data: cloudShift } = await supabase
        .from('attendance_logs')
        .select('*')
        .eq('id', shiftId)
        .maybeSingle();

      if (cloudShift) {
        let parsedNotes = {};
        try { parsedNotes = JSON.parse(cloudShift.notes || '{}'); } catch {}

        // Query active break record to get true break_start time!
        let supaBreakStart = null;
        try {
          const { data: activeBrk } = await supabase
            .from('break_logs')
            .select('break_start')
            .eq('attendance_id', cloudShift.id)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (activeBrk?.break_start) supaBreakStart = activeBrk.break_start;
        } catch {}

        shift = {
          id: cloudShift.id,
          supabase_id: cloudShift.id,
          staff_id: cloudShift.staff_id,
          status: cloudShift.status,
          break_status: cloudShift.status === 'ON_BREAK' ? 'ON_BREAK' : 'NONE',
          break_start_time: supaBreakStart || cloudShift.break_start_time || null,
          scheduled_start: parsedNotes.scheduled_start || staff?.shift_start || '13:00',
          scheduled_end: parsedNotes.scheduled_end || staff?.shift_end || '22:00',
          flags: JSON.stringify(cloudShift.flags || []),
          venue: staff?.venue || 'JP Karaoke',
          division: staff?.division || 'Server and Cashier'
        };
      }
    } catch (e) {}
  }

  if (!shift && shiftId && !isShiftUuid) {
    try { shift = db.prepare('SELECT s.*, st.venue, st.division, st.shift_start FROM shifts s JOIN staff st ON s.staff_id = st.id WHERE s.id = ?').get(shiftId); } catch {}
  }
  if (!shift && staff) {
    try { shift = db.prepare("SELECT s.*, st.venue, st.division, st.shift_start FROM shifts s JOIN staff st ON s.staff_id = st.id WHERE s.staff_id = ? AND s.status != 'COMPLETED' ORDER BY s.id DESC LIMIT 1").get(staff.id); } catch {}
  }

  // Cloud fallback if shift is missing in SQLite
  if (!shift && isSupabaseConfigured) {
    try {
      const targetStaffUuid = staff?.uuid || (await findStaffInSupabase(staff?.id || staffId))?.id || staffId;
      const { data } = await supabase
        .from('attendance_logs')
        .select('*')
        .eq('staff_id', targetStaffUuid)
        .eq('status', 'ON_BREAK')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (data) {
        let supaBreakStart = null;
        try {
          const { data: activeBrk } = await supabase
            .from('break_logs')
            .select('break_start')
            .eq('attendance_id', data.id)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (activeBrk?.break_start) supaBreakStart = activeBrk.break_start;
        } catch {}

        shift = {
          id: data.id,
          supabase_id: data.id,
          staff_id: data.staff_id,
          status: data.status,
          break_status: 'ON_BREAK',
          break_start_time: supaBreakStart || data.break_start_time || null,
          flags: JSON.stringify(data.flags || []),
          venue: staff.venue,
          division: staff.division
        };
      }
    } catch (e) {}
  }

  if (!shift) return res.status(404).json({ error: 'Shift aktif tidak ditemukan.' });

  const staffOwnerKeysEnd = [staff?.id, staff?.uuid, staff?.legacy_code].filter(Boolean).map(String);
  const shiftOwnerKeysEnd = [shift.staff_id, shift.staff_uuid].filter(Boolean).map(String);
  if (shiftOwnerKeysEnd.length > 0 && staffOwnerKeysEnd.length > 0 && !shiftOwnerKeysEnd.some((k) => staffOwnerKeysEnd.includes(k))) {
    return res.status(403).json({ error: 'Shift ini bukan milik Anda.' });
  }

  if (shift.break_status !== 'ON_BREAK') {
    return res.status(400).json({ error: 'Anda belum memulai waktu istirahat.' });
  }
  if (!photoBase64) return res.status(400).json({ error: 'Foto selfie selesai istirahat wajib diambil.' });

  const photoUrl = await savePhoto(photoBase64, `break_end_${shift.staff_id}`);
  const endTime = timestamp || new Date().toISOString();
  const startTime = shift.break_start_time ? new Date(shift.break_start_time).getTime() : Date.now();
  const durationMinutes = Math.max(0, Math.round((new Date(endTime).getTime() - startTime) / (1000 * 60)));

  // Determine max break end
  let maxBreakEnd = '16:00';
  try {
    const schedule = db.prepare(`
      SELECT max_break_end FROM shift_schedules 
      WHERE venue = ? AND division = ? AND start_time = ?
      LIMIT 1
    `).get(shift.venue, shift.division, shift.scheduled_start);
    maxBreakEnd = schedule?.max_break_end || (shift.scheduled_start?.startsWith('18') ? '01:00' : '16:00');
  } catch {}

  let flags = [];
  try {
    flags = JSON.parse(shift.flags || '[]');
  } catch {
    flags = [];
  }

  const masterCfg = await readMasterSettings().catch(() => ({}));
  const maxBreakDurationMinutes = Number(masterCfg?.break_max_duration_minutes) > 0
    ? Number(masterCfg.break_max_duration_minutes)
    : 60;
  const updatedFlags = evaluateBreakFlags({
    durationMinutes,
    maxBreakEnd,
    breakEndTime: endTime,
    existingFlags: flags,
    maxBreakDurationMinutes
  });

  try {
    const localExistsEnd = db.prepare('SELECT 1 FROM shifts WHERE id = ?').get(shift.id);
    if (localExistsEnd) {
      const updEnd = db.prepare(`
        UPDATE shifts SET
          break_status = 'COMPLETED',
          break_end_time = ?,
          break_end_photo = ?,
          break_duration_minutes = ?,
          break_count = 1,
          flags = ?,
          updated_at = datetime('now')
        WHERE id = ? AND break_status = 'ON_BREAK'
      `).run(endTime, photoUrl, durationMinutes, JSON.stringify(updatedFlags), shift.id);
      if (updEnd.changes === 0) {
        return res.status(400).json({ error: 'Anda belum memulai waktu istirahat.' });
      }
    }
  } catch {}

  const brkEndLat = lat != null && Number.isFinite(parseFloat(lat)) ? parseFloat(lat) : null;
  const brkEndLng = lng != null && Number.isFinite(parseFloat(lng)) ? parseFloat(lng) : null;
  const brkEndAcc = accuracy != null && Number.isFinite(parseFloat(accuracy)) ? parseFloat(accuracy) : null;
  let brkEndDist = null;
  if (brkEndLat != null && brkEndLng != null) {
    const vLat = getSetting('venue_lat') || -8.780981;
    const vLng = getSetting('venue_lng') || 115.176863;
    brkEndDist = Math.round(calculateDistanceMeters(vLat, vLng, brkEndLat, brkEndLng));
  }
  const breakEndGeoNotes = {};
  if (breakEndAuthorizedBy) breakEndGeoNotes.break_end_authorized_by = breakEndAuthorizedBy;
  if (brkEndLat != null && brkEndLng != null) {
    breakEndGeoNotes.break_end_lat = brkEndLat;
    breakEndGeoNotes.break_end_lng = brkEndLng;
    breakEndGeoNotes.break_end_accuracy = brkEndAcc;
    breakEndGeoNotes.break_end_distance = brkEndDist;
  }

  if (isSupabaseConfigured) {
    try {
      await cloudDb.recordBreakEnd({
        attendanceId: shift.supabase_id || shift.id,
        staffId: staff?.uuid || staff?.id,
        photoUrl,
        durationMinutes
      });
      if (Object.keys(breakEndGeoNotes).length > 0) {
        await mergeAttendanceNotes(shift.supabase_id || shift.id, breakEndGeoNotes);
      }
    } catch (e) {
      console.warn('Supabase Break End Cloud Sync Note:', e.message);
    }
  }

  let updatedShift = null;
  try {
    updatedShift = db.prepare('SELECT s.*, st.name as staff_name, st.venue, st.division FROM shifts s JOIN staff st ON s.staff_id = st.id WHERE s.id = ?').get(shift.id);
  } catch {}

  if (updatedShift) {
    updatedShift.flags = updatedFlags;
    updatedShift.status = 'ON_DUTY';
    updatedShift.break_status = 'COMPLETED';
    updatedShift.break_count = 1;
    updatedShift.break_end_time = endTime;
    updatedShift.break_duration_minutes = durationMinutes;
  } else {
    updatedShift = {
      ...shift,
      status: 'ON_DUTY',
      break_status: 'COMPLETED',
      break_count: 1,
      break_end_time: endTime,
      break_end_photo: photoUrl,
      break_duration_minutes: durationMinutes,
      flags: updatedFlags
    };
  }

  if (updatedShift) await resolveAttendancePhotoUrls([updatedShift]);

  // Automatic -1 point penalty if break duration exceeds allowed limit (default 60 minutes)
  let overBreakPenalty = null;
  if (durationMinutes > maxBreakDurationMinutes && staff) {
    const excessMinutes = durationMinutes - maxBreakDurationMinutes;
    const endDateObj = new Date(endTime);
    const witaDate = getWitaDateYMD(endDateObj);
    const cycle = getPointCycleInfo(endDateObj);
    const refBreakShiftId = String(shift.supabase_id || shift.id).replace(/[^a-zA-Z0-9_-]/g, '');
    const autoPointId = `pt_overbreak_${refBreakShiftId}_${witaDate}`;
    const penaltyMessage = `Kamu mendapatkan -1 poin karena break lebih dari ${maxBreakDurationMinutes} menit (${durationMinutes} menit, lebih ${excessMinutes} menit).`;
    const autoPointRecord = {
      id: autoPointId,
      staff_id: String(staff.id),
      staff_uuid: String(staff.uuid || staff.id),
      staff_name: staff.name || shift.staff_name || 'Staff',
      staff_role: staff.role || 'Staff',
      staff_venue: staff.venue || shift.venue || 'LuckyCat',
      staff_division: staff.division || shift.division || 'Staff',
      points: 1,
      point_type: 'MINUS',
      reason: `Otomatis: Istirahat melebihi ${maxBreakDurationMinutes} menit (${durationMinutes} menit, +${excessMinutes} menit)`,
      proof_photo_url: photoUrl || null,
      cycle_key: cycle.cycleKey,
      cycle_label: cycle.label,
      wita_date: witaDate,
      given_by: 'Sistem (Otomatis)',
      given_by_role: 'SYSTEM',
      status: 'ACKNOWLEDGED',
      agreed_pledge: null,
      acknowledged_at: new Date().toISOString(),
      acknowledged_by: 'Sistem (Otomatis)',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    try {
      let alreadyExists = false;
      if (isSupabaseConfigured) {
        const existingPts = await cloudDb.getSetting('staff_points').catch(() => []);
        if (Array.isArray(existingPts) && existingPts.some((p) => String(p?.id) === autoPointId)) {
          alreadyExists = true;
        } else {
          await cloudDb.createStaffPoints([autoPointRecord]);
        }
      }
      if (!alreadyExists) {
        try {
          db.prepare(`
            INSERT OR IGNORE INTO staff_points (
              id, staff_id, staff_uuid, staff_name, staff_role, staff_venue, staff_division,
              points, reason, proof_photo_url, cycle_key, cycle_label, wita_date, given_by, given_by_role,
              status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACKNOWLEDGED', ?, ?)
          `).run(
            autoPointRecord.id,
            autoPointRecord.staff_id,
            autoPointRecord.staff_uuid,
            autoPointRecord.staff_name,
            autoPointRecord.staff_role,
            autoPointRecord.staff_venue,
            autoPointRecord.staff_division,
            autoPointRecord.points,
            autoPointRecord.reason,
            autoPointRecord.proof_photo_url,
            autoPointRecord.cycle_key,
            autoPointRecord.cycle_label,
            autoPointRecord.wita_date,
            autoPointRecord.given_by,
            autoPointRecord.given_by_role,
            autoPointRecord.created_at,
            autoPointRecord.updated_at
          );
        } catch {}
        broadcastEvent('POINT_UPDATE', { action: 'AUTO_OVER_BREAK', staffId: autoPointRecord.staff_id, pointId: autoPointId });
      }
      overBreakPenalty = {
        points: -1,
        pointId: autoPointId,
        durationMinutes,
        maxBreakDurationMinutes,
        excessMinutes,
        message: penaltyMessage,
        alreadyRecorded: alreadyExists
      };
    } catch (ptErr) {
      console.warn('Auto over-break point error:', ptErr.message);
    }
  }

  broadcastEvent('SHIFT_UPDATE', { action: 'BREAK_END', shift: updatedShift });

  res.json({
    success: true,
    message: overBreakPenalty
      ? `Istirahat Selesai (${durationMinutes} menit). ${overBreakPenalty.message}`
      : `Istirahat Selesai! Durasi: ${durationMinutes} menit. Selamat kembali bertugas!`,
    shift: updatedShift,
    durationMinutes,
    ...(overBreakPenalty ? { overBreakPenalty } : {})
  });
});

// 13. Staff Check-Out
router.post('/checkout', async (req, res) => {
  const { shiftId, staffId, pin, lat, lng, accuracy, photoBase64, timestamp, notes } = req.body;

  let staff = null;
  if (isSupabaseConfigured) {
    const supaStaff = await findStaffInSupabase(staffId);
    if (supaStaff) {
      staff = { ...supaStaff, id: supaStaff.legacy_code || supaStaff.id, uuid: supaStaff.id };
    }
  }
  if (!staff) {
    staff = db.prepare('SELECT * FROM staff WHERE id = ?').get(staffId);
  }
  if (staff) {
    const blocksMap = await readStaffBlocks().catch(() => ({}));
    const activeBlock = getActiveBlockForStaff(staff, blocksMap, getOperationalDateYMD(new Date()));
    if (activeBlock) {
      return res.status(403).json({
        error: formatBlockWarningMessage(activeBlock),
        blocked: true,
        block: activeBlock
      });
    }
  }

  let shift = null;

  // 1. Direct Supabase Cloud lookup by shiftId if it's a UUID
  const isShiftUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(shiftId || ''));
  if (isShiftUuid && isSupabaseConfigured) {
    try {
      const { data: cloudShift } = await supabase
        .from('attendance_logs')
        .select('*')
        .eq('id', shiftId)
        .maybeSingle();

      if (cloudShift) {
        let parsedNotes = {};
        try { parsedNotes = JSON.parse(cloudShift.notes || '{}'); } catch {}
        shift = {
          id: cloudShift.id,
          supabase_id: cloudShift.id,
          staff_id: staff?.id || staffId,
          checkin_time: cloudShift.check_in_time,
          status: cloudShift.status,
          flags: JSON.stringify(cloudShift.flags || []),
          scheduled_start: parsedNotes.scheduled_start || staff?.shift_start || '13:00',
          scheduled_end: parsedNotes.scheduled_end || staff?.shift_end || '22:00',
          standard_hours: staff?.standard_hours || 8.5,
          venue: staff?.venue || 'JP Karaoke',
          division: staff?.division || 'Server and Cashier',
          pin: staff?.pin
        };
      }
    } catch (e) {
      console.warn('Supabase checkout shiftId lookup note:', e.message);
    }
  }

  // 2. Local SQLite lookup if not found yet
  if (!shift && shiftId && !isShiftUuid) {
    try {
      shift = db.prepare('SELECT s.*, st.standard_hours, st.pin, st.is_active, st.venue, st.division FROM shifts s JOIN staff st ON s.staff_id = st.id WHERE s.id = ?').get(shiftId);
    } catch {}
  }

  if (!shift && staff) {
    try {
      shift = db.prepare("SELECT s.*, st.standard_hours, st.pin, st.is_active, st.venue, st.division FROM shifts s JOIN staff st ON s.staff_id = st.id WHERE s.staff_id = ? AND s.status != 'COMPLETED' ORDER BY s.id DESC LIMIT 1").get(staff.id);
    } catch {}
  }

  // 3. Fallback to Supabase Cloud active shift by staff UUID or ID lookup
  if (!shift && isSupabaseConfigured) {
    try {
      const targetUuid = staff?.uuid || (await findStaffInSupabase(staff?.id || staffId))?.id || staffId;
      const { data } = await supabase
        .from('attendance_logs')
        .select('*')
        .eq('staff_id', targetUuid)
        .neq('status', 'COMPLETED')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (data) {
        let parsedNotes = {};
        try { parsedNotes = JSON.parse(data.notes || '{}'); } catch {}
        shift = {
          id: data.id,
          supabase_id: data.id,
          staff_id: staff?.id || staffId,
          checkin_time: data.check_in_time,
          status: data.status,
          flags: JSON.stringify(data.flags || []),
          scheduled_start: parsedNotes.scheduled_start || staff?.shift_start || '13:00',
          scheduled_end: parsedNotes.scheduled_end || staff?.shift_end || '22:00',
          standard_hours: staff?.standard_hours || 8.5,
          venue: staff?.venue || 'JP Karaoke',
          division: staff?.division || 'Server and Cashier',
          pin: staff?.pin
        };
      }
    } catch (e) {
      console.warn('Supabase checkout staff fallback note:', e.message);
    }
  }

  if (!shift) return res.status(404).json({ error: 'Tidak ditemukan shift aktif untuk Check-Out.' });
  if (pin && shift.pin && shift.pin !== pin.trim()) return res.status(401).json({ error: 'PIN Rahasia salah.' });
  if (!photoBase64) return res.status(400).json({ error: 'Foto selfie keluar wajib diambil.' });

  // Network info (Informational only - Wi-Fi lock disabled as requested)
  const clientIp = getClientIp(req);
  const wifiValidation = { isMatch: true, matchedSubnet: 'ALL_NETWORKS' };

  // Geofence Check & Input Sanitization (read live Supabase settings when configured)
  let venueLat = getSetting('venue_lat');
  let venueLng = getSetting('venue_lng');
  let geofenceRadius = Number(getSetting('geofence_radius')) || 75;
  if (isSupabaseConfigured) {
    try {
      const [cloudLat, cloudLng, cloudRadius] = await Promise.all([
        cloudDb.getSetting('venue_lat'),
        cloudDb.getSetting('venue_lng'),
        cloudDb.getSetting('geofence_radius')
      ]);
      if (cloudLat != null && Number.isFinite(Number(cloudLat))) venueLat = Number(cloudLat);
      if (cloudLng != null && Number.isFinite(Number(cloudLng))) venueLng = Number(cloudLng);
      if (cloudRadius != null && Number(cloudRadius) > 0) geofenceRadius = Number(cloudRadius);
    } catch {}
  }
  let userLat = lat != null ? parseFloat(lat) : null;
  let userLng = lng != null ? parseFloat(lng) : null;
  // Sanitize coordinates against out-of-range spoofing
  if (isNaN(userLat) || userLat < -90 || userLat > 90) userLat = null;
  if (isNaN(userLng) || userLng < -180 || userLng > 180) userLng = null;
  const distance = calculateDistanceMeters(userLat, userLng, venueLat, venueLng);

  // Time & Duration with Server-Authoritative Drift Protection (5m tolerance)
  const now = new Date();
  let checkoutTime = now.toISOString();
  if (timestamp) {
    const clientTs = new Date(timestamp).getTime();
    if (!isNaN(clientTs) && Math.abs(now.getTime() - clientTs) <= 5 * 60 * 1000) {
      checkoutTime = timestamp;
    }
  }
  const startTime = new Date(shift.checkin_time).getTime();
  const endTime = new Date(checkoutTime).getTime();
  const durationMinutes = Math.max(0, Math.round((endTime - startTime) / (1000 * 60)));

  let existingFlags = [];
  try {
    existingFlags = JSON.parse(shift.flags || '[]');
  } catch {
    existingFlags = [];
  }

  let isFlexible = shift.division === 'Management' ? 1 : 0;
  let scheduledStart = shift.scheduled_start;
  let scheduledEnd = shift.scheduled_end;

  try {
    const schedule = db.prepare(`
      SELECT is_flexible_checkout, start_time, end_time FROM shift_schedules 
      WHERE venue = ? AND division = ? AND start_time = ?
      LIMIT 1
    `).get(shift.venue, shift.division, shift.scheduled_start);
    if (schedule) {
      isFlexible = schedule.is_flexible_checkout ? 1 : 0;
      if (schedule.end_time) scheduledEnd = schedule.end_time;
    }
  } catch {}

  if (isSupabaseConfigured) {
    try {
      const { data: supaSched } = await supabase
        .from('shift_schedules')
        .select('is_flexible_checkout, end_time, start_time')
        .eq('venue', shift.venue)
        .eq('division', shift.division)
        .eq('start_time', scheduledStart)
        .maybeSingle();
      if (supaSched) {
        isFlexible = supaSched.is_flexible_checkout ? 1 : 0;
        if (supaSched.end_time) scheduledEnd = supaSched.end_time;
      }
    } catch {}
  }

  if (scheduledEnd === '03:00' || scheduledEnd === '03:30' || shift.division === 'Management') {
    isFlexible = 1;
  }

  // 9-Hour Flexible Shift Lock Protection (Clock-out locked until full 9 hours)
  const eligibleFlex9hIds = await getEligibleFlexible9hStaff().catch(() => []);
  const isStaffInFlex9hList = [shift.staff_id, staff?.id, staff?.uuid, staff?.legacy_code]
    .filter(Boolean)
    .some((idVal) => eligibleFlex9hIds.includes(String(idVal)));
  const isShiftFlex9h = (
    shift.shift_number === 99 ||
    shift.scheduled_start === 'FLEXIBLE' ||
    isStaffInFlex9hList ||
    staff?.shift_start === 'FLEXIBLE' ||
    String(shift.name || '').toLowerCase().includes('fleksibel 9') ||
    String(shift.shift_name || '').toLowerCase().includes('fleksibel 9') ||
    String(shift.scheduled_end || '').toLowerCase().includes('9 jam')
  );

  let parsedShiftNotes = {};
  try { parsedShiftNotes = JSON.parse(shift.notes || '{}'); } catch {}

  const isEarlyAuthorized = Boolean(
    shift.early_checkout_authorized ||
    parsedShiftNotes.early_checkout_authorized ||
    existingFlags.includes('FLAG_EARLY_CHECKOUT_AUTHORIZED') ||
    existingFlags.includes('FLAG_EARLY_CHECKOUT_APPROVED')
  );

  if (isShiftFlex9h && !isEarlyAuthorized && shift.checkin_time) {
    const cinMs = new Date(shift.checkin_time).getTime();
    if (!isNaN(cinMs)) {
      // Full 9 hours = 540 minutes (cannot check out early before 9 hours are fulfilled)
      const unlockMs = cinMs + (9 * 60 * 60 * 1000);
      if (Date.now() < (unlockMs - 60 * 1000)) {
        const unlockTimeStr = new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Makassar',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false
        }).format(new Date(unlockMs));
        return res.status(403).json({
          error: `Check-Out masih terkunci hingga 9 jam kerja terpenuhi (Pukul ${unlockTimeStr} WITA). Hubungi Manager jika ada izin pulang awal darurat.`
        });
      }
    }
  }

  // Regular shift checkout lock: always prefer live roster entry (covers approved swaps including already-swapped shifts!)
  const opDateStrForLock = shift.shift_date || shift.date || getOperationalDateYMD(shift.checkin_time || new Date());
  let effectiveSchedStart = scheduledStart;
  let effectiveSchedEnd = scheduledEnd;
  try {
    if (opDateStrForLock && staff) {
      const liveRosterEntry = await resolveRosterEntryForStaffDate(staff, opDateStrForLock);
      if (
        liveRosterEntry &&
        !liveRosterEntry.isOff &&
        liveRosterEntry.startTime &&
        liveRosterEntry.endTime &&
        liveRosterEntry.startTime !== 'FLEXIBLE' &&
        liveRosterEntry.endTime !== 'FLEXIBLE'
      ) {
        if (isSplitRosterEntry(liveRosterEntry)) {
          const mCfg = await readMasterSettings().catch(() => ({}));
          const sess = resolveSplitSessionForTime(liveRosterEntry, mCfg, shift.checkin_time || new Date());
          effectiveSchedStart = sess.startTime;
          effectiveSchedEnd = sess.endTime;
        } else {
          effectiveSchedStart = liveRosterEntry.startTime;
          effectiveSchedEnd = liveRosterEntry.endTime;
        }
      }
    }
  } catch (reErr) {
    console.warn('Live roster checkout lock check note:', reErr.message);
  }

  const staffRoleLower = String(staff?.role || '').toLowerCase();
  const isMgmtOrViewer =
    shift.division === 'Management' ||
    staffRoleLower.includes('management') ||
    staffRoleLower.includes('view only');
  if (
    !isShiftFlex9h &&
    !isEarlyAuthorized &&
    !isMgmtOrViewer &&
    effectiveSchedEnd &&
    effectiveSchedEnd !== 'FLEXIBLE' &&
    !(effectiveSchedStart === '00:00' && effectiveSchedEnd === '23:59')
  ) {
    const [sH, sM] = String(effectiveSchedStart || '13:00').split(':').map((n) => parseInt(n, 10) || 0);
    const [eH, eM] = String(effectiveSchedEnd).split(':').map((n) => parseInt(n, 10) || 0);
    const opDateStr = opDateStrForLock;
    if (opDateStr && /^\d{4}-\d{2}-\d{2}$/.test(opDateStr)) {
      const [y, m, d] = opDateStr.split('-').map(Number);
      const endDateObj = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
      if (eH * 60 + eM <= sH * 60 + sM) {
        endDateObj.setUTCDate(endDateObj.getUTCDate() + 1);
      }
      const endY = endDateObj.getUTCFullYear();
      const endM = String(endDateObj.getUTCMonth() + 1).padStart(2, '0');
      const endD = String(endDateObj.getUTCDate()).padStart(2, '0');
      const shiftEndMs = new Date(`${endY}-${endM}-${endD}T${String(eH).padStart(2, '0')}:${String(eM).padStart(2, '0')}:00+08:00`).getTime();
      if (!isNaN(shiftEndMs) && Date.now() < (shiftEndMs - 60 * 1000)) {
        return res.status(403).json({
          error: `Absen Pulang terkunci hingga ${effectiveSchedEnd} WITA (tepat jam pulang shift). Gunakan Pengajuan → Izin Pulang Awal jika perlu pulang lebih awal.`
        });
      }
    }
  }

  const finalFlags = evaluateCheckoutFlags({
    checkinTime: shift.checkin_time,
    checkoutTime,
    scheduledStart,
    scheduledEnd,
    scheduledHours: shift.standard_hours || 8.5,
    isFlexibleCheckout: isFlexible,
    clientIp,
    lat: userLat,
    lng: userLng,
    distance,
    accuracy: accuracy != null ? parseFloat(accuracy) : null,
    wifiPass: wifiValidation.isMatch,
    geofenceRadius,
    existingFlags,
    division: shift.division
  });

  const photoUrl = await savePhoto(photoBase64, `out_${shift.staff_id}`);
  let mergedNotes = notes || null;
  try {
    let existingNotesObj = {};
    if (typeof shift.notes === 'string' && shift.notes.startsWith('{')) {
      existingNotesObj = JSON.parse(shift.notes);
    } else if (shift.notes && typeof shift.notes === 'object') {
      existingNotesObj = { ...shift.notes };
    }
    if (notes && typeof notes === 'string' && notes.trim()) {
      existingNotesObj.checkout_note = notes.trim();
    }
    if (Object.keys(existingNotesObj).length > 0) {
      mergedNotes = JSON.stringify(existingNotesObj);
    }
  } catch {}

  let localUpdated = false;
  try {
    const updRes = db.prepare(`
      UPDATE shifts SET
        checkout_time = ?,
        checkout_lat = ?,
        checkout_lng = ?,
        checkout_accuracy = ?,
        checkout_distance = ?,
        checkout_photo = ?,
        checkout_ip = ?,
        checkout_wifi_pass = ?,
        duration_minutes = ?,
        status = 'COMPLETED',
        flags = ?,
        notes = ?,
        updated_at = datetime('now')
      WHERE id = ?
    `).run(
      checkoutTime,
      userLat,
      userLng,
      accuracy || null,
      distance,
      photoUrl,
      clientIp,
      wifiValidation.isMatch ? 1 : 0,
      durationMinutes,
      JSON.stringify(finalFlags),
      mergedNotes,
      shift.id
    );
    localUpdated = updRes.changes > 0;
  } catch {}

  let cloudUpdated = false;
  if (isSupabaseConfigured) {
    try {
      const cloudRes = await cloudDb.recordCheckout({
        attendanceId: shift.supabase_id || shift.id,
        staffId: staff?.uuid || staff?.id,
        checkoutTime,
        userLat,
        userLng,
        accuracy,
        distance,
        photoUrl,
        clientIp,
        wifiPass: wifiValidation.isMatch,
        durationMinutes,
        flags: finalFlags,
        notes
      });
      cloudUpdated = Boolean(cloudRes);
    } catch (e) {
      console.warn('Supabase Checkout Cloud Sync Note:', e.message);
    }
  }

  if (!localUpdated && !cloudUpdated) {
    return res.status(500).json({ error: 'Gagal menyimpan data check-out ke database.' });
  }

  let updatedShift = null;
  try {
    updatedShift = db.prepare(`
      SELECT s.*, st.name as staff_name, st.venue, st.division, st.role, st.department
      FROM shifts s
      JOIN staff st ON s.staff_id = st.id
      WHERE s.id = ?
    `).get(shift.id);
  } catch {}

  if (updatedShift) {
    updatedShift.flags = finalFlags;
  } else {
    updatedShift = {
      ...shift,
      checkout_time: checkoutTime,
      checkout_photo: photoUrl,
      duration_minutes: durationMinutes,
      status: 'COMPLETED',
      flags: finalFlags
    };
  }

  // Fetch current streak
  const streakRecord = await getStaffStreakRecord(shift.staff_id, staff?.uuid);
  const checkoutPayload = {
    ...updatedShift,
    streak: streakRecord.currentStreak || 0
  };

  if (checkoutPayload) await resolveAttendancePhotoUrls([checkoutPayload]);

  broadcastEvent('SHIFT_UPDATE', { action: 'CHECKOUT', shift: checkoutPayload });
  broadcastEvent('LEADERBOARD_UPDATE');

  res.json({
    success: true,
    message: 'Absensi Keluar Berhasil Dicatat! Shift selesai.',
    shift: checkoutPayload,
    streak: streakRecord.currentStreak || 0,
    durationMinutes,
    flags: finalFlags
  });
});

// 14. Manager Shifts List with Advanced Filters
let lastShiftAuditAt = 0;
router.get('/shifts', async (req, res) => {
  if (Date.now() - lastShiftAuditAt > 60000) {
    lastShiftAuditAt = Date.now();
    await auditOpenShifts();
  }

  const effectiveQuery = { ...req.query };
  if (!effectiveQuery.startDate && !effectiveQuery.endDate && effectiveQuery.all !== 'true') {
    const todayWita = getOperationalDateYMD();
    const d = new Date(`${todayWita}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 35);
    effectiveQuery.startDate = d.toISOString().slice(0, 10);
  }

  // Primary: Supabase Cloud (authoritative & persistent across serverless containers)
  if (isSupabaseConfigured) {
    try {
      const [cloudShifts, eligibleFlexIds] = await Promise.all([
        cloudDb.getShifts(effectiveQuery),
        getEligibleFlexible9hStaff().catch(() => [])
      ]);
      if (cloudShifts !== null) {
        const flexSet = new Set((eligibleFlexIds || []).map(String));
        const normalized = cloudShifts.map((s) => {
          const isFlexStaff = flexSet.has(String(s.staff_id)) || (s.staff_uuid && flexSet.has(String(s.staff_uuid))) || (s.legacy_code && flexSet.has(String(s.legacy_code)));
          if (!isFlexStaff) return s;
          const cleanFlags = (Array.isArray(s.flags) ? s.flags : []).filter((f) => !String(f).toLowerCase().includes('late'));
          return {
            ...s,
            scheduled_start: 'FLEXIBLE',
            shift_number: 99,
            shift_name: 'Shift Fleksibel 9 Jam (HOD)',
            flags: cleanFlags,
            late_status: null
          };
        });
        return res.json(normalized);
      }
    } catch (e) {
      console.warn('Supabase cloud shifts fetch note, falling back to SQLite:', e.message);
    }
  }

  const { startDate, endDate, venue, department, flagFilter, search } = req.query;

  let query = `
    SELECT 
      s.*, 
      st.name as staff_name, 
      st.venue as staff_venue,
      st.division as staff_division,
      st.role as staff_role, 
      st.department as staff_department,
      st.standard_hours
    FROM shifts s
    JOIN staff st ON s.staff_id = st.id
    WHERE 1=1
  `;
  const params = [];

  if (startDate) {
    query += ` AND s.date >= ?`;
    params.push(startDate);
  }
  if (endDate) {
    query += ` AND s.date <= ?`;
    params.push(endDate);
  }
  if (venue && venue !== 'ALL') {
    query += ` AND st.venue = ?`;
    params.push(venue);
  }
  if (department && department !== 'ALL') {
    query += ` AND (st.department = ? OR st.division = ?)`;
    params.push(department, department);
  }
  if (search) {
    query += ` AND (st.name LIKE ? OR s.staff_id LIKE ? OR st.role LIKE ?)`;
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  query += ` ORDER BY s.id DESC`;

  const rows = db.prepare(query).all(...params);

  const localProfiles = getSetting('staff_profiles') || {};

  const curMonthKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date()).slice(0, 7);
  let monthRows = [];
  try {
    monthRows = db.prepare(`SELECT staff_id, date, flags, notes FROM shifts WHERE date >= ?`).all(`${curMonthKey}-01`);
  } catch {}

  const sqliteMonthStats = {};
  for (const mr of monthRows) {
    const sId = mr.staff_id;
    if (!sqliteMonthStats[sId]) sqliteMonthStats[sId] = { dates: new Set(), lateCount: 0 };
    if (mr.date) sqliteMonthStats[sId].dates.add(mr.date);
    let fl = [];
    try { fl = JSON.parse(mr.flags || '[]'); } catch {}
    let pn = {};
    try { pn = JSON.parse(mr.notes || '{}'); } catch {}
    const isExcused = pn.late_status === 'APPROVED' || pn.late_status === 'CLEARED_BY_MANAGER';
    if (!isExcused && fl.some(f => String(f).toLowerCase().includes('late') && !String(f).includes('EXCUSED'))) {
      sqliteMonthStats[sId].lateCount++;
    }
  }

  let processed = rows.map(r => {
    let parsedNotes = {};
    try {
      if (typeof r.notes === 'string' && r.notes.startsWith('{')) parsedNotes = JSON.parse(r.notes);
    } catch {}
    const profEntry = localProfiles?.[r.staff_id] || null;
    return {
      ...r,
      monthly_work_days: sqliteMonthStats[r.staff_id]?.dates?.size || 0,
      monthly_late_count: sqliteMonthStats[r.staff_id]?.lateCount || 0,
      monthly_leave_days: 0,
      monthly_leave_count: 0,
      flags: JSON.parse(r.flags || '[]'),
      staff_profile_photo_url: profEntry?.photo_url || null,
      face_recog_status: parsedNotes.face_recog_status || null,
      face_recog_similarity: parsedNotes.face_recog_similarity != null ? Number(parsedNotes.face_recog_similarity) : null,
      face_recog_distance: parsedNotes.face_recog_distance != null ? Number(parsedNotes.face_recog_distance) : null,
      late_reason: parsedNotes.late_reason || null,
      late_photo_url: parsedNotes.late_photo_url || null,
      late_status: parsedNotes.late_status || null,
      late_reviewed_by: parsedNotes.late_reviewed_by || null,
      late_reviewed_at: parsedNotes.late_reviewed_at || null,
      late_manager_note: parsedNotes.late_manager_note || null,
      late_excused_minutes: parsedNotes.late_excused_minutes != null ? Number(parsedNotes.late_excused_minutes) : null,
      late_remaining_minutes: parsedNotes.late_remaining_minutes != null ? Number(parsedNotes.late_remaining_minutes) : null,
      late_original_minutes: parsedNotes.late_original_minutes != null ? Number(parsedNotes.late_original_minutes) : null,
      break_start_authorized_by: parsedNotes.break_start_authorized_by || null,
      break_end_authorized_by: parsedNotes.break_end_authorized_by || null
    };
  });

  if (flagFilter === 'FLAGS_ONLY') {
    processed = processed.filter(r => r.flags.length > 0);
  } else if (flagFilter === 'NORMAL_ONLY') {
    processed = processed.filter(r => r.flags.length === 0);
  }

  await resolveAttendancePhotoUrls(processed, [
    'checkin_photo',
    'break_start_photo',
    'break_end_photo',
    'checkout_photo',
    'late_photo_url',
    'staff_profile_photo_url'
  ]);

  res.json(processed);
});

// 15. Manager KPI Stats
router.get('/stats', async (req, res) => {
  await auditOpenShifts();

  // Primary: Supabase Cloud (authoritative & persistent across serverless containers)
  if (isSupabaseConfigured) {
    try {
      const cloudStats = await cloudDb.getStats();
      if (cloudStats !== null) {
        return res.json({
          ...cloudStats,
          venueName: getSetting('venue_name')
        });
      }
    } catch (e) {
      console.warn('Supabase cloud stats fetch note, falling back to SQLite:', e.message);
    }
  }

  const todayStr = getOperationalDateYMD(new Date());

  const todayShifts = db.prepare(`
    SELECT s.*, st.venue, st.department 
    FROM shifts s 
    JOIN staff st ON s.staff_id = st.id 
    WHERE s.date = ?
  `).all(todayStr);

  const activeCount = todayShifts.filter(s => s.status !== 'COMPLETED').length;
  const onBreakCount = todayShifts.filter(s => s.break_status === 'ON_BREAK').length;
  const completedCount = todayShifts.filter(s => s.status === 'COMPLETED').length;

  let totalFlags = 0;
  let outsideGeofenceCount = 0;

  for (const s of todayShifts) {
    const flags = JSON.parse(s.flags || '[]');
    totalFlags += flags.length;
    if (flags.includes('FLAG_OUTSIDE_GEOFENCE')) {
      outsideGeofenceCount++;
    }
  }

  const gpsComplianceRate = todayShifts.length > 0 ? Math.round(((todayShifts.length - outsideGeofenceCount) / todayShifts.length) * 100) : 100;

  res.json({
    todayDate: todayStr,
    totalToday: todayShifts.length,
    activeShifts: activeCount,
    onBreakShifts: onBreakCount,
    completedShifts: completedCount,
    flaggedAnomalies: totalFlags,
    gpsComplianceRate,
    wifiComplianceRate: gpsComplianceRate,
    venueName: getSetting('venue_name')
  });
});

// 16. Venue Settings GET / PUT
router.get('/settings', async (req, res) => {
  if (isSupabaseConfigured) {
    try {
      const targetConfigKeys = [
        'venue_name',
        'venue_lat',
        'venue_lng',
        'geofence_radius',
        'allowed_subnets',
        'enforce_wifi',
        'timezone',
        'notify_announcements',
        'shift_break_windows',
        'admin_pin'
      ];
      const { data: cloudSettings, error } = await supabase
        .from('app_settings')
        .select('key, value')
        .in('key', targetConfigKeys);
      if (!error && cloudSettings && cloudSettings.length > 0) {
        for (const item of cloudSettings) {
          setSetting(item.key, item.value);
        }
      }
    } catch (e) {
      console.warn('Supabase settings fetch note:', e.message);
    }
  }

  res.json({
    venue_name: getSetting('venue_name'),
    venue_lat: getSetting('venue_lat'),
    venue_lng: getSetting('venue_lng'),
    geofence_radius: getSetting('geofence_radius'),
    allowed_subnets: getSetting('allowed_subnets'),
    enforce_wifi: getSetting('enforce_wifi'),
    timezone: getSetting('timezone'),
    notify_announcements: getSetting('notify_announcements') ?? 1,
    notify_leave_decisions: getSetting('notify_leave_decisions') ?? 1,
    notify_points: getSetting('notify_points') ?? 1
  });
});

router.put('/settings', async (req, res) => {
  const {
    venue_name,
    venue_lat,
    venue_lng,
    geofence_radius,
    allowed_subnets,
    enforce_wifi,
    notify_announcements,
    notify_leave_decisions,
    notify_points
  } = req.body;

  if (venue_name !== undefined) setSetting('venue_name', venue_name);
  if (venue_lat !== undefined) setSetting('venue_lat', parseFloat(venue_lat));
  if (venue_lng !== undefined) setSetting('venue_lng', parseFloat(venue_lng));
  if (geofence_radius !== undefined) setSetting('geofence_radius', parseInt(geofence_radius, 10));
  if (allowed_subnets !== undefined) setSetting('allowed_subnets', allowed_subnets);
  if (enforce_wifi !== undefined) setSetting('enforce_wifi', enforce_wifi ? 1 : 0);
  if (notify_announcements !== undefined) setSetting('notify_announcements', notify_announcements ? 1 : 0);
  if (notify_leave_decisions !== undefined) setSetting('notify_leave_decisions', notify_leave_decisions ? 1 : 0);
  if (notify_points !== undefined) setSetting('notify_points', notify_points ? 1 : 0);

  // Sync directly to Supabase Cloud app_settings
  if (isSupabaseConfigured) {
    try {
      const upsertItems = [];
      if (venue_name !== undefined) upsertItems.push({ key: 'venue_name', value: venue_name });
      if (venue_lat !== undefined) upsertItems.push({ key: 'venue_lat', value: parseFloat(venue_lat) });
      if (venue_lng !== undefined) upsertItems.push({ key: 'venue_lng', value: parseFloat(venue_lng) });
      if (geofence_radius !== undefined) upsertItems.push({ key: 'geofence_radius', value: parseInt(geofence_radius, 10) });
      if (allowed_subnets !== undefined) upsertItems.push({ key: 'allowed_subnets', value: allowed_subnets });
      if (enforce_wifi !== undefined) upsertItems.push({ key: 'enforce_wifi', value: enforce_wifi ? 1 : 0 });
      if (notify_announcements !== undefined) upsertItems.push({ key: 'notify_announcements', value: notify_announcements ? 1 : 0 });
      if (notify_leave_decisions !== undefined) upsertItems.push({ key: 'notify_leave_decisions', value: notify_leave_decisions ? 1 : 0 });
      if (notify_points !== undefined) upsertItems.push({ key: 'notify_points', value: notify_points ? 1 : 0 });

      for (const item of upsertItems) {
        await supabase.from('app_settings').upsert({
          key: item.key,
          value: item.value,
          updated_at: new Date().toISOString()
        });
      }
    } catch (err) {
      console.warn('Supabase cloud settings save note:', err.message);
    }
  }

  broadcastEvent('SETTINGS_UPDATE', { message: 'Settings modified' });
  res.json({ success: true, message: 'Venue settings updated' });
});

// Real-Time Monthly Staff Leaderboard (Attendance & Restroom Inspection)
router.get('/leaderboard', async (req, res) => {
  try {
    const { month } = req.query;
    const data = await computeLeaderboard(month);
    res.json(data);
  } catch (err) {
    console.error('Error fetching leaderboard:', err);
    res.status(500).json({ error: 'Gagal memuat data leaderboard: ' + err.message });
  }
});

// Manager-Only Leaderboard & Trial Data Management Endpoint
router.post('/admin/wipe-leaderboard', async (req, res) => {
  const { pin, mode = 'reset_only', scope = 'all', targetMonth = null } = req.body || {};

  const cleanPin = (pin || '').trim();
  let adminPin = (process.env.ADMIN_PIN || getSetting('admin_pin') || '').trim();
  if (isSupabaseConfigured) {
    try {
      const { data: supaPin } = await supabase.from('app_settings').select('value').eq('key', 'admin_pin').maybeSingle();
      if (supaPin?.value) {
        adminPin = typeof supaPin.value === 'string' ? supaPin.value.replace(/"/g, '') : String(supaPin.value);
      }
    } catch {}
  }

  // Strictly check Manager PIN (8980)
  if (!cleanPin || cleanPin !== adminPin) {
    return res.status(403).json({
      success: false,
      error: 'Akses ditolak: PIN Manager tidak valid. Hanya Full Manager yang dapat mengelola reset/wipe leaderboard.'
    });
  }

  try {
    // Mode 1: Reset Leaderboard Saja (Tanpa menghapus data riwayat trial)
    if (mode === 'reset_only') {
      const resetAt = new Date().toISOString();
      setSetting('leaderboard_reset_at', resetAt);
      if (isSupabaseConfigured) {
        try {
          await supabase.from('app_settings').upsert({
            key: 'leaderboard_reset_at',
            value: resetAt,
            updated_at: resetAt
          });
        } catch (e) {
          console.warn('Failed to save leaderboard_reset_at to Supabase:', e.message);
        }
      }

      broadcastEvent('LEADERBOARD_UPDATE');

      return res.json({
        success: true,
        mode: 'reset_only',
        resetAt,
        message: 'Leaderboard berhasil di-reset ke nol! Riwayat absensi & inspeksi trial tetap aman dan tersimpan utuh di sistem audit.'
      });
    }

    // Mode 2: Undo Reset Leaderboard (Kembalikan hitungan bulan penuh)
    if (mode === 'undo_reset') {
      setSetting('leaderboard_reset_at', null);
      if (isSupabaseConfigured) {
        try {
          await supabase.from('app_settings').delete().eq('key', 'leaderboard_reset_at');
        } catch (e) {
          console.warn('Failed to delete leaderboard_reset_at in Supabase:', e.message);
        }
      }

      broadcastEvent('LEADERBOARD_UPDATE');

      return res.json({
        success: true,
        mode: 'undo_reset',
        message: 'Reset leaderboard dibatalkan. Leaderboard kembali menghitung akumulasi dari awal bulan penuh.'
      });
    }

    // Mode 3: Wipe Permanen Data Trial
    if (mode === 'wipe_records') {
      // Clear reset timestamp since records are wiped
      setSetting('leaderboard_reset_at', null);
      if (isSupabaseConfigured) {
        try {
          await supabase.from('app_settings').delete().eq('key', 'leaderboard_reset_at');
        } catch (e) {}
      }

      // 1. Wipe SQLite tables if scope includes attendance
      if (scope === 'attendance' || scope === 'all') {
        try {
          if (db) {
            const todayYmd = new Date().toISOString().slice(0, 10);
            db.prepare('DELETE FROM shifts WHERE date < ?').run(todayYmd);
            try {
              db.prepare('DELETE FROM breaks WHERE created_at < ?').run(todayYmd);
            } catch (e) {}
          }
        } catch (sqliteErr) {
          console.warn('SQLite shifts wipe note:', sqliteErr.message);
        }
      }

      // 2. Wipe Supabase Cloud tables
      let result = { success: true };
      if (isSupabaseConfigured) {
        result = await cloudDb.wipeLeaderboardData({ scope, targetMonth });
      }

      // 3. Broadcast real-time update events
      broadcastEvent('SHIFT_UPDATE');
      broadcastEvent('LEADERBOARD_UPDATE');

      return res.json({
        success: true,
        mode: 'wipe_records',
        message: 'Master Reset Berhasil! Data absensi, keterlambatan, hari kerja, dan checklist inspeksi toilet telah kembali bersih ke 0. Poin, riwayat izin/cuti, nama staf, PIN, dan biometrik tetap aman 100%.',
        scope,
        result
      });
    }

    return res.status(400).json({ error: 'Mode tidak valid. Pilih reset_only, undo_reset, atau wipe_records.' });
  } catch (err) {
    console.error('Failed to process leaderboard wipe/reset:', err);
    return res.status(500).json({
      success: false,
      error: 'Gagal melakukan aksi: ' + err.message
    });
  }
});

// Helper: Verify Management (Manager & Assistant Manager) Authorization
const verifyManagementAuth = async (pin) => {
  if (!pin) return { authorized: false };
  const cleanPin = String(pin).trim();
  if (!cleanPin) return { authorized: false };
  let adminPin = (process.env.ADMIN_PIN || getSetting('admin_pin') || '').trim();
  let supervisorPin = (process.env.SUPERVISOR_PIN || getSetting('supervisor_pin') || '').trim();
  if (isSupabaseConfigured) {
    try {
      const { data: supaPins } = await supabase
        .from('app_settings')
        .select('key, value')
        .in('key', ['admin_pin', 'supervisor_pin']);
      for (const row of supaPins || []) {
        const val = typeof row.value === 'string' ? row.value.replace(/"/g, '').trim() : String(row.value || '').trim();
        if (!val) continue;
        if (row.key === 'admin_pin') adminPin = val;
        if (row.key === 'supervisor_pin') supervisorPin = val;
      }
    } catch {}
  }

  if (adminPin && cleanPin === adminPin) {
    return { authorized: true, role: 'MANAGER', reviewerName: 'Operational Manager' };
  }

  if (supervisorPin && cleanPin === supervisorPin) {
    return { authorized: true, role: 'ASSISTANT_MANAGER', reviewerName: 'Assistant Manager' };
  }

  if (isSupabaseConfigured) {
    try {
      const { data: supaStaffList } = await supabase
        .from('staff')
        .select('name, role, division, is_active')
        .eq('pin', cleanPin);

      if (supaStaffList && supaStaffList.length > 0) {
        for (const st of supaStaffList) {
          if (!st.is_active) continue;
          const div = (st.division || '').trim().toLowerCase();
          const role = (st.role || '').trim().toLowerCase();
          const isStrictViewer = div === 'view only' || div.includes('view only') || role.includes('view only') || role.includes('viewer');
          if (isStrictViewer) {
            return { authorized: false, strictViewOnly: true };
          }
          const isFullManager = role === 'manager' || role === 'operational manager' || role.includes('general manager');
          if (isFullManager) {
            return { authorized: true, role: 'MANAGER', reviewerName: st.name };
          }
          if (
            div === 'management' ||
            role.includes('asst') ||
            role.includes('asisten') ||
            role.includes('supervisor') ||
            role.includes('spv')
          ) {
            return { authorized: true, role: 'ASSISTANT_MANAGER', reviewerName: `Assistant Manager (${st.name})` };
          }
        }
      }
    } catch (e) {}
  }

  try {
    const localStaff = db.prepare('SELECT * FROM staff WHERE pin = ? AND is_active = 1').all(cleanPin);
    for (const st of localStaff) {
      const div = (st.division || '').trim().toLowerCase();
      const role = (st.role || '').trim().toLowerCase();
      const isStrictViewer = div === 'view only' || div.includes('view only') || role.includes('view only') || role.includes('viewer');
      if (isStrictViewer) {
        return { authorized: false, strictViewOnly: true };
      }
      const isFullManager = role === 'manager' || role === 'operational manager' || role.includes('general manager');
      if (isFullManager) {
        return { authorized: true, role: 'MANAGER', reviewerName: st.name };
      }
      if (
        div === 'management' ||
        role.includes('asst') ||
        role.includes('asisten') ||
        role.includes('supervisor') ||
        role.includes('spv')
      ) {
        return { authorized: true, role: 'ASSISTANT_MANAGER', reviewerName: `Assistant Manager (${st.name})` };
      }
    }
  } catch (e) {}

  return { authorized: false };
};

// 1. Review Late Check-in Anomaly (Manager & Assistant Manager)
router.post('/shifts/:id/review-late', async (req, res) => {
  const { id } = req.params;
  const { pin, action, managerNotes, toleratedMinutes, originalMinutes } = req.body || {};

  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized) {
    return res.status(403).json({ error: 'Akses ditolak: Hanya Manager / Assistant Manager yang dapat me-review alasan keterlambatan.' });
  }

  if (!action || !['APPROVE', 'REJECT', 'PARTIAL'].includes(action)) {
    return res.status(400).json({ error: 'Aksi review tidak valid (wajib APPROVE, REJECT, atau PARTIAL).' });
  }

  if (action === 'PARTIAL') {
    const tol = Number(toleratedMinutes);
    if (isNaN(tol) || tol < 0) {
      return res.status(400).json({ error: 'Jumlah menit toleransi tidak valid.' });
    }
  }

  try {
    let updatedShift = null;
    if (isSupabaseConfigured) {
      updatedShift = await cloudDb.reviewLateCheckin({
        shiftId: id,
        action,
        managerNotes,
        reviewerName: auth.reviewerName,
        toleratedMinutes,
        originalMinutes
      });
    }

    // Also update SQLite shifts table
    try {
      const shiftRow = db.prepare('SELECT * FROM shifts WHERE id = ? OR supabase_id = ?').get(id, id);
      if (shiftRow) {
        let parsedNotes = {};
        try { parsedNotes = JSON.parse(shiftRow.notes || '{}'); } catch {}
        const isPartial = action === 'PARTIAL';
        const isApprove = action === 'APPROVE';

        parsedNotes.late_status = isApprove ? 'APPROVED' : (isPartial ? 'PARTIAL_APPROVED' : 'REJECTED');
        parsedNotes.late_reviewed_by = auth.reviewerName;
        parsedNotes.late_reviewed_at = new Date().toISOString();
        parsedNotes.late_manager_note = managerNotes || null;

        if (isPartial) {
          const orig = Number(originalMinutes) || Number(parsedNotes.late_original_minutes) || 0;
          const tol = Math.max(0, Number(toleratedMinutes) || 0);
          const rem = Math.max(0, orig - tol);
          parsedNotes.late_excused_minutes = tol;
          parsedNotes.late_remaining_minutes = rem;
          parsedNotes.late_original_minutes = orig;
        } else if (isApprove) {
          parsedNotes.late_excused_minutes = Number(originalMinutes) || Number(parsedNotes.late_original_minutes) || null;
          parsedNotes.late_remaining_minutes = 0;
        } else {
          parsedNotes.late_excused_minutes = 0;
          parsedNotes.late_remaining_minutes = Number(originalMinutes) || Number(parsedNotes.late_original_minutes) || null;
        }

        let parsedFlags = JSON.parse(shiftRow.flags || '[]');
        if (isApprove) {
          parsedFlags = parsedFlags.map(f => String(f).includes('Late') || String(f).includes('LATE') || f === 'FLAG_LATE_PARTIAL' ? 'FLAG_LATE_EXCUSED' : f);
        } else if (isPartial) {
          parsedFlags = parsedFlags.map(f => String(f).includes('Late') || String(f).includes('LATE') || f === 'FLAG_LATE_EXCUSED' ? 'FLAG_LATE_PARTIAL' : f);
          if (!parsedFlags.includes('FLAG_LATE_PARTIAL')) parsedFlags.push('FLAG_LATE_PARTIAL');
        } else {
          parsedFlags = parsedFlags.map(f => f === 'FLAG_LATE_EXCUSED' || f === 'FLAG_LATE_PARTIAL' ? 'FLAG: Late Check-In (>10m Grace)' : f);
        }

        db.prepare('UPDATE shifts SET notes = ?, flags = ?, updated_at = datetime("now") WHERE id = ?').run(
          JSON.stringify(parsedNotes),
          JSON.stringify(parsedFlags),
          shiftRow.id
        );
      }
    } catch (e) {
      console.warn('SQLite review late note:', e.message);
    }

    broadcastEvent('SHIFT_UPDATE');
    broadcastEvent('LEADERBOARD_UPDATE');

    let lateTargetName =
      updatedShift?.staff_name ||
      updatedShift?.staff?.name ||
      null;
    if (!lateTargetName && isSupabaseConfigured && updatedShift?.staff_id) {
      try {
        const sRow = await findStaffInSupabase(updatedShift.staff_id);
        if (sRow?.name) lateTargetName = sRow.name;
      } catch {}
    }
    if (!lateTargetName) {
      try {
        const sr = db.prepare('SELECT s.name FROM shifts sh LEFT JOIN staff s ON s.id = sh.staff_id WHERE sh.id = ? OR sh.supabase_id = ?').get(id, id);
        lateTargetName = sr?.name || null;
      } catch {}
    }
    const lateOutcomeTag =
      action === 'APPROVE'
        ? 'Telat Di-ACC Penuh'
        : action === 'PARTIAL'
        ? 'Telat Di-ACC Partial'
        : 'Telat Ditolak';
    const lateActionLabel =
      action === 'APPROVE'
        ? 'ACC penuh keterlambatan (bebas penalti)'
        : action === 'PARTIAL'
        ? `ACC sebagian keterlambatan (toleransi ${toleratedMinutes} mnt)`
        : 'Tolak alasan keterlambatan (penalti berlaku)';
    const lateDateLabel = updatedShift?.date || updatedShift?.shift_date || '';
    await recordAuditLog({
      actor: auth?.reviewerName || 'Manager',
      role: auth?.role || 'MANAGER',
      action: 'LATE_REVIEW',
      target: `${lateTargetName || 'Staf'} (${lateOutcomeTag})`,
      detail: `${lateActionLabel}${lateDateLabel ? ` · ${lateDateLabel}` : ''}${managerNotes ? ` · Catatan: ${managerNotes}` : ''}`
    }).catch(() => {});

    const msg = action === 'APPROVE'
      ? 'Alasan terlambat berhasil di-ACC (Dimaafkan / Bebas Penalti).'
      : (action === 'PARTIAL'
        ? `Alasan terlambat di-ACC Sebagian (Toleransi ${toleratedMinutes} menit).`
        : 'Alasan terlambat ditolak (Penalti tetap berlaku).');

    return res.json({
      success: true,
      message: msg,
      shift: updatedShift
    });
  } catch (err) {
    console.error('Error reviewing late shift:', err);
    return res.status(500).json({ error: 'Gagal me-review keterlambatan: ' + err.message });
  }
});

// 1b. Clear Shift Lateness (Hapus status telat shift - Manager Only)
router.post('/shifts/:id/clear-late', async (req, res) => {
  const { id } = req.params;
  const pin = req.headers['x-manager-pin'] || req.body?.pin;
  const { reason } = req.body || {};

  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized || (auth.role !== 'MANAGER' && auth.role !== 'FULL_ADMIN')) {
    return res.status(403).json({ error: 'Akses ditolak: Hanya Operational Manager yang berwenang menghapus status telat staf.' });
  }

  try {
    let targetStaffId = null;
    let shiftDate = '-';

    if (isSupabaseConfigured) {
      const updated = await cloudDb.clearShiftLateness({
        shiftId: id,
        reviewerName: auth.reviewerName,
        reason: reason || 'Dihapus oleh Manajer'
      });
      if (updated) {
        targetStaffId = updated.staff_id || updated.staff_code;
        shiftDate = updated.date || '-';
      }
    }

    try {
      const shiftRow = db.prepare('SELECT * FROM shifts WHERE id = ? OR supabase_id = ?').get(id, id);
      if (shiftRow) {
        if (!targetStaffId) targetStaffId = shiftRow.staff_id;
        if (shiftDate === '-') shiftDate = shiftRow.date || '-';

        let parsedNotes = {};
        try { parsedNotes = JSON.parse(shiftRow.notes || '{}'); } catch {}
        parsedNotes.late_status = 'CLEARED_BY_MANAGER';
        parsedNotes.late_reason = null;
        parsedNotes.late_manager_note = reason || 'Keterlambatan dibatalkan oleh Manajer';
        parsedNotes.late_reviewed_by = auth.reviewerName;
        parsedNotes.late_reviewed_at = new Date().toISOString();

        let parsedFlags = JSON.parse(shiftRow.flags || '[]');
        parsedFlags = parsedFlags.filter(f => !String(f).toLowerCase().includes('late'));

        db.prepare('UPDATE shifts SET notes = ?, flags = ?, updated_at = datetime("now") WHERE id = ?').run(
          JSON.stringify(parsedNotes),
          JSON.stringify(parsedFlags),
          shiftRow.id
        );
      }
    } catch (e) {
      console.warn('SQLite clear late warning:', e.message);
    }

    if (isSupabaseConfigured && targetStaffId) {
      await cloudDb.recordStaffAuditLog({
        staff_id: targetStaffId,
        action: 'LATE_CLEARED',
        actor: auth.reviewerName || 'Manajer',
        description: `Status keterlambatan shift tanggal ${shiftDate} dihapus/dibatalkan oleh Manajer.`,
        reason: reason || 'Dibatalkan oleh Manajer'
      });
    }

    broadcastEvent('SHIFT_UPDATE');
    broadcastEvent('LEADERBOARD_UPDATE');

    let clearTargetName = null;
    if (isSupabaseConfigured && targetStaffId) {
      try {
        const sRow = await findStaffInSupabase(targetStaffId);
        if (sRow?.name) clearTargetName = sRow.name;
      } catch {}
    }
    if (!clearTargetName && targetStaffId) {
      try {
        const sr = db.prepare('SELECT name FROM staff WHERE id = ? OR uuid = ?').get(targetStaffId, targetStaffId);
        if (sr?.name) clearTargetName = sr.name;
      } catch {}
    }

    await recordAuditLog({
      actor: auth?.reviewerName || 'Manager',
      role: auth?.role || 'MANAGER',
      action: 'LATE_REVIEW',
      target: `${clearTargetName || 'Staf'} (Flag Telat Dihapus)`,
      detail: `Hapus status keterlambatan shift${shiftDate ? ` · ${shiftDate}` : ''}${reason ? ` · Catatan: ${reason}` : ''}`
    }).catch(() => {});
    return res.json({ success: true, message: 'Status keterlambatan shift berhasil dihapus.' });
  } catch (err) {
    console.error('Error clearing shift lateness:', err);
    return res.status(500).json({ error: 'Gagal menghapus status telat: ' + err.message });
  }
});

// 1ba. Authorize Early Check-Out (Buka kunci checkout pulang lebih awal - Manager Only)
router.post('/shifts/:id/authorize-early-checkout', async (req, res) => {
  const { id } = req.params;
  const pin = req.headers['x-manager-pin'] || req.body?.pin;
  const { reason } = req.body || {};

  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized || (auth.role !== 'MANAGER' && auth.role !== 'FULL_ADMIN')) {
    return res.status(403).json({ error: 'Akses ditolak: Hanya Operational Manager yang berwenang menghapus status telat staf.' });
  }

  try {
    let updatedShift = null;
    let targetStaffId = null;

    if (isSupabaseConfigured) {
      updatedShift = await cloudDb.authorizeEarlyCheckout({
        shiftId: id,
        reviewerName: auth.reviewerName,
        reason: reason || 'Diizinkan pulang lebih awal oleh Manajer'
      });
      if (updatedShift) {
        targetStaffId = updatedShift.staff_id;
      }
    }

    try {
      const shiftRow = db.prepare('SELECT * FROM shifts WHERE id = ? OR supabase_id = ?').get(id, id);
      if (shiftRow) {
        if (!targetStaffId) targetStaffId = shiftRow.staff_id;
        let parsedNotes = {};
        try { parsedNotes = JSON.parse(shiftRow.notes || '{}'); } catch {}
        let parsedFlags = [];
        try { parsedFlags = JSON.parse(shiftRow.flags || '[]'); } catch {}

        if (!parsedFlags.includes('FLAG_EARLY_CHECKOUT_AUTHORIZED')) {
          parsedFlags.push('FLAG_EARLY_CHECKOUT_AUTHORIZED');
        }

        parsedNotes.early_checkout_authorized = true;
        parsedNotes.early_checkout_authorized_by = auth.reviewerName;
        parsedNotes.early_checkout_authorized_at = new Date().toISOString();
        parsedNotes.early_checkout_reason = reason || 'Diizinkan pulang lebih awal oleh Manajer';

        db.prepare('UPDATE shifts SET notes = ?, flags = ?, updated_at = datetime("now") WHERE id = ?').run(
          JSON.stringify(parsedNotes),
          JSON.stringify(parsedFlags),
          shiftRow.id
        );
      }
    } catch (e) {
      console.warn('SQLite authorize early checkout warning:', e.message);
    }

    if (targetStaffId) {
      try {
        await logStaffAudit({
          staffId: targetStaffId,
          action: 'EARLY_CHECKOUT_AUTHORIZED',
          description: `Otorisasi buka kunci check-out (pulang lebih awal) disetujui oleh Manajer.`,
          reason: reason || 'Diizinkan pulang lebih awal oleh Manajer',
          actor: auth.reviewerName
        });
      } catch (auditErr) {
        console.warn('Audit trail logging note:', auditErr.message);
      }
    }

    broadcastEvent('SHIFT_UPDATE');

    return res.json({
      success: true,
      message: 'Otorisasi buka kunci check-out berhasil diberikan.',
      shift: updatedShift
    });
  } catch (err) {
    console.error('Error authorizing early checkout:', err);
    return res.status(500).json({ error: 'Gagal memberikan otorisasi pulang awal: ' + err.message });
  }
});

// 1c. Delete Shift Record (Hapus riwayat shift - Manager Only)
router.delete('/shifts/:id', async (req, res) => {
  const { id } = req.params;
  const pin = req.headers['x-manager-pin'] || req.body?.pin;
  const { reason } = req.body || {};

  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized || (auth.role !== 'MANAGER' && auth.role !== 'FULL_ADMIN')) {
    return res.status(403).json({ error: 'Akses ditolak: Hanya Operational Manager yang berwenang menghapus riwayat shift staf.' });
  }

  try {
    let targetStaffId = null;
    let shiftDate = '-';

    try {
      const shiftRow = db.prepare('SELECT * FROM shifts WHERE id = ? OR supabase_id = ?').get(id, id);
      if (shiftRow) {
        targetStaffId = shiftRow.staff_id;
        shiftDate = shiftRow.date || '-';
        db.prepare('DELETE FROM shifts WHERE id = ?').run(shiftRow.id);
      }
    } catch {}

    if (isSupabaseConfigured) {
      try {
        const { data: sData } = await supabase.from('attendance_logs').select('staff_id, shift_date').eq('id', id).maybeSingle();
        if (sData) {
          if (!targetStaffId) targetStaffId = sData.staff_id;
          if (shiftDate === '-') shiftDate = sData.shift_date || '-';
        }
        await cloudDb.deleteShift(id);
      } catch (e) {
        console.warn('Supabase delete shift warning:', e.message);
      }
    }

    if (isSupabaseConfigured && targetStaffId) {
      await cloudDb.recordStaffAuditLog({
        staff_id: targetStaffId,
        action: 'SHIFT_REMOVED',
        actor: auth.reviewerName || 'Manajer',
        description: `Riwayat shift tanggal ${shiftDate} dihapus oleh Manajer.`,
        reason: reason || 'Dihapus oleh Manajer'
      });
    }

    broadcastEvent('SHIFT_UPDATE');
    broadcastEvent('LEADERBOARD_UPDATE');

    return res.json({ success: true, message: 'Riwayat shift berhasil dihapus.' });
  } catch (err) {
    console.error('Error deleting shift:', err);
    return res.status(500).json({ error: 'Gagal menghapus shift: ' + err.message });
  }
});

const parseWitaOrIsoToUtc = (val) => {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  // If already has Z or timezone offset, parse directly
  if (s.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  // Treat naive YYYY-MM-DDTHH:mm or YYYY-MM-DD HH:mm as WITA (+08:00)
  const norm = s.replace(' ', 'T');
  const withSec = norm.length === 16 ? `${norm}:00` : norm;
  const d = new Date(`${withSec}+08:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

// 1d. Edit Shift Record (Adjust check-in/out time, shift number, status, clear lateness - Manager Only)
router.put('/shifts/:id', async (req, res) => {
  const { id } = req.params;
  const pin = req.headers['x-manager-pin'] || req.body?.pin;
  const { checkinTime, checkoutTime, shiftNumber, shiftName, status, clearLate, reason } = req.body || {};

  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized || (auth.role !== 'MANAGER' && auth.role !== 'FULL_ADMIN')) {
    return res.status(403).json({ error: 'Akses ditolak: Hanya Operational Manager yang berwenang mengubah data shift.' });
  }

  try {
    const parsedCheckin = checkinTime ? parseWitaOrIsoToUtc(checkinTime) : undefined;
    const parsedCheckout = checkoutTime === null || checkoutTime === ''
      ? null
      : (checkoutTime ? parseWitaOrIsoToUtc(checkoutTime) : undefined);

    if (checkinTime && !parsedCheckin) {
      return res.status(400).json({ error: 'Format jam masuk tidak valid.' });
    }
    if (checkoutTime && !parsedCheckout) {
      return res.status(400).json({ error: 'Format jam pulang tidak valid.' });
    }

    let updatedShift = null;
    if (isSupabaseConfigured) {
      updatedShift = await cloudDb.updateShiftRecord({
        shiftId: id,
        checkinTime: parsedCheckin,
        checkoutTime: parsedCheckout,
        shiftNumber,
        shiftName,
        status,
        clearLate: Boolean(clearLate),
        reviewerName: auth.reviewerName,
        reason
      });
    }

    try {
      const shiftRow = db.prepare('SELECT * FROM shifts WHERE id = ? OR supabase_id = ?').get(id, id);
      if (shiftRow) {
        let parsedNotes = {};
        try { parsedNotes = JSON.parse(shiftRow.notes || '{}'); } catch {}
        let parsedFlags = [];
        try { parsedFlags = JSON.parse(shiftRow.flags || '[]'); } catch {}

        if (shiftNumber !== undefined && shiftNumber !== null && shiftNumber !== '') {
          if (String(shiftNumber).toUpperCase() === 'FLEX') {
            parsedNotes.shift_number = null;
            parsedNotes.shift_name = shiftName || 'Shift Fleksibel (Management)';
          } else {
            parsedNotes.shift_number = Number(shiftNumber);
            parsedNotes.shift_name = shiftName || `Shift ${shiftNumber}`;
          }
        }
        if (clearLate) {
          parsedFlags = parsedFlags.filter((f) => !String(f).toLowerCase().includes('late'));
          parsedNotes.late_status = 'CLEARED_BY_MANAGER';
        }
        if (parsedCheckout) {
          parsedFlags = parsedFlags.filter((f) => f !== 'FLAG_MISSING_CHECKOUT' && f !== 'CUTOFF_07_MISSED_CHECKOUT' && f !== 'CUTOFF_06_MISSED_CHECKOUT');
        }
        parsedNotes.manager_edited_by = auth.reviewerName;
        parsedNotes.manager_edited_at = new Date().toISOString();
        parsedNotes.manager_edit_reason = reason || 'Penyesuaian audit oleh Manajer';

        db.prepare(`
          UPDATE shifts SET
            checkin_time = COALESCE(?, checkin_time),
            checkout_time = ?,
            status = COALESCE(?, status),
            notes = ?,
            flags = ?,
            updated_at = datetime('now')
          WHERE id = ?
        `).run(
          parsedCheckin || null,
          parsedCheckout === undefined ? shiftRow.checkout_time : parsedCheckout,
          parsedCheckout ? (status || 'COMPLETED') : (status || null),
          JSON.stringify(parsedNotes),
          JSON.stringify(parsedFlags),
          shiftRow.id
        );
      }
    } catch (e) {
      console.warn('SQLite edit shift warning:', e.message);
    }

    broadcastEvent('SHIFT_UPDATE');
    return res.json({
      success: true,
      message: 'Data shift berhasil disesuaikan.',
      shift: updatedShift
    });
  } catch (err) {
    console.error('Error updating shift:', err);
    return res.status(500).json({ error: 'Gagal mengubah data shift: ' + err.message });
  }
});

// 1e. Create Manual Shift Record (Input shift manual saat audit HOD - Manager Only)
router.post('/shifts/manual', async (req, res) => {
  const pin = req.headers['x-manager-pin'] || req.body?.pin;
  const { staffId, shiftDate, shiftNumber, shiftName, checkinTime, checkoutTime, reason } = req.body || {};

  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized || (auth.role !== 'MANAGER' && auth.role !== 'FULL_ADMIN')) {
    return res.status(403).json({ error: 'Akses ditolak: Hanya Operational Manager yang berwenang menambah shift manual.' });
  }

  if (!staffId || !shiftDate || !checkinTime) {
    return res.status(400).json({ error: 'Staff, tanggal shift, dan jam masuk wajib diisi.' });
  }

  const parsedCheckin = parseWitaOrIsoToUtc(checkinTime);
  const parsedCheckout = checkoutTime ? parseWitaOrIsoToUtc(checkoutTime) : null;

  if (!parsedCheckin) {
    return res.status(400).json({ error: 'Format jam masuk tidak valid.' });
  }
  if (checkoutTime && !parsedCheckout) {
    return res.status(400).json({ error: 'Format jam pulang tidak valid.' });
  }

  try {
    let createdShift = null;
    if (isSupabaseConfigured) {
      createdShift = await cloudDb.createManualShift({
        staffId,
        shiftDate,
        shiftNumber,
        shiftName,
        checkinTime: parsedCheckin,
        checkoutTime: parsedCheckout,
        reviewerName: auth.reviewerName,
        reason
      });
    }

    broadcastEvent('SHIFT_UPDATE');
    return res.json({
      success: true,
      message: 'Shift manual berhasil ditambahkan.',
      shift: createdShift
    });
  } catch (err) {
    console.error('Error creating manual shift:', err);
    return res.status(500).json({ error: 'Gagal menambah shift manual: ' + err.message });
  }
});

// 2. Get Staff Leave Quota Balance
router.get('/leave-balance/:staffId', async (req, res) => {
  const { staffId } = req.params;
  const year = req.query.year || new Date().getFullYear();

  try {
    let balance;
    if (isSupabaseConfigured) {
      balance = await cloudDb.getStaffLeaveBalance(staffId, year);
    } else {
      const rows = db.prepare(`
        SELECT COALESCE(SUM(COALESCE(approved_days, requested_days, 0)), 0) as used
        FROM leave_requests 
        WHERE staff_id = ? AND type = 'CUTI' AND status IN ('APPROVED', 'ADJUSTED') AND year = ?
      `).get(staffId, Number(year));

      const used = rows?.used || 0;
      balance = {
        staffId,
        year: Number(year),
        maxQuota: 12,
        usedDays: used,
        remainingDays: Math.max(0, 12 - used)
      };
    }

    return res.json(balance);
  } catch (err) {
    console.error('Error getting leave balance:', err);
    return res.status(500).json({ error: 'Gagal memuat kuota cuti: ' + err.message });
  }
});

// 3. List Leave & Permission Requests
router.get('/leave-requests', async (req, res) => {
  const { staffId, status, type, year } = req.query;

  try {
    let list = [];
    if (isSupabaseConfigured) {
      list = await cloudDb.getLeaveRequests({ staffId, status, type, year });
    } else {
      let q = 'SELECT * FROM leave_requests WHERE 1=1';
      const params = [];
      if (staffId && staffId !== 'ALL') {
        q += ' AND staff_id = ?';
        params.push(staffId);
      }
      if (status && status !== 'ALL') {
        q += ' AND status = ?';
        params.push(status);
      }
      if (type && type !== 'ALL') {
        q += ' AND type = ?';
        params.push(type);
      }
      if (year) {
        q += ' AND year = ?';
        params.push(Number(year));
      }
      q += ' ORDER BY created_at DESC';
      list = db.prepare(q).all(...params);
    }

    return res.json(list);
  } catch (err) {
    console.error('Error getting leave requests:', err);
    return res.status(500).json({ error: 'Gagal memuat data pengajuan cuti/izin: ' + err.message });
  }
});

// 4. Create Leave or Permission Request (Staff)
router.post('/leave-requests', async (req, res) => {
  const {
    staffId,
    pin,
    type,
    category,
    startDate,
    endDate,
    requestedDays,
    reason,
    photoBase64,
    documentBase64,
    departureTime,
    activeShiftId
  } = req.body || {};

  if (!staffId) return res.status(400).json({ error: 'ID Staf wajib dicantumkan.' });
  if (!startDate || !endDate) return res.status(400).json({ error: 'Tanggal mulai dan selesai cuti/izin wajib diisi.' });
  const cleanStartDate = String(startDate).trim().slice(0, 10);
  const cleanEndDate = String(endDate).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanStartDate) || !/^\d{4}-\d{2}-\d{2}$/.test(cleanEndDate)) {
    return res.status(400).json({ error: 'Format tanggal tidak valid. Gunakan format YYYY-MM-DD.' });
  }
  if (cleanEndDate < cleanStartDate) {
    return res.status(400).json({ error: 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.' });
  }
  if (!reason || !reason.trim()) return res.status(400).json({ error: 'Alasan permohonan cuti/izin wajib diisi.' });

  // Verify staff
  let staff = null;
  if (isSupabaseConfigured) {
    const supa = await findStaffInSupabase(staffId);
    if (supa) staff = supa;
  }
  if (!staff) {
    staff = db.prepare('SELECT * FROM staff WHERE id = ?').get(staffId);
  }
  if (!staff) return res.status(404).json({ error: 'Data staf tidak ditemukan.' });

  // Verify staff PIN
  if (pin && staff.pin && staff.pin.trim() !== pin.trim()) {
    return res.status(401).json({ error: 'PIN Rahasia salah. Pengajuan tidak sah.' });
  }

  let existingLeaves = [];
  if (isSupabaseConfigured) {
    try {
      existingLeaves = (await cloudDb.getLeaveRequests({})) || [];
    } catch {}
  }
  if (!Array.isArray(existingLeaves) || existingLeaves.length === 0) {
    try {
      existingLeaves = db.prepare('SELECT * FROM leave_requests').all() || [];
    } catch {}
  }
  const overlappingLeave = findOverlappingActiveLeave({
    existingRequests: existingLeaves,
    staff: { ...staff, id: staff.id || staffId },
    startDate: cleanStartDate,
    endDate: cleanEndDate
  });
  if (overlappingLeave) {
    const ovStart = String(overlappingLeave.approved_start_date || overlappingLeave.start_date || '').slice(0, 10);
    const ovEnd = String(overlappingLeave.approved_end_date || overlappingLeave.end_date || ovStart).slice(0, 10);
    const ovRange = ovEnd && ovEnd !== ovStart ? `${ovStart} s/d ${ovEnd}` : ovStart;
    const ovStatus = String(overlappingLeave.status || 'PENDING').toUpperCase();
    const ovLabel = overlappingLeave.category || overlappingLeave.type || 'IZIN';
    return res.status(409).json({
      error: `Anda sudah memiliki pengajuan ${ovLabel} (${ovStatus}) pada tanggal ${ovRange}. Setiap staf hanya boleh mengajukan 1 izin/cuti untuk tanggal yang sama. Pengajuan ulang hanya bisa dilakukan jika pengajuan sebelumnya ditolak.`
    });
  }

  const currentYear = new Date().getFullYear();
  const todayWitaStr = getOperationalDateYMD(new Date());

  // Rule checks for CUTI
  if (type === 'CUTI') {
    // 1. Minimal 14 hari sebelumnya (H-14 rule)
    const todayD = new Date(`${todayWitaStr}T00:00:00Z`);
    const startD = new Date(`${startDate}T00:00:00Z`);
    const diffTime = startD.getTime() - todayD.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays < 14) {
      return res.status(400).json({
        error: `Pengajuan cuti wajib diajukan minimal 2 minggu (14 hari) sebelumnya. Anda mengajukan H-${diffDays}.`
      });
    }

    // 2. Kuota 12 hari/tahun
    let balance;
    if (isSupabaseConfigured) {
      balance = await cloudDb.getStaffLeaveBalance(staff.legacy_code || staff.id, currentYear);
    } else {
      const rows = db.prepare(`
        SELECT COALESCE(SUM(COALESCE(approved_days, requested_days, 0)), 0) as used
        FROM leave_requests 
        WHERE staff_id = ? AND type = 'CUTI' AND status IN ('APPROVED', 'ADJUSTED') AND year = ?
      `).get(staff.id, currentYear);
      const used = rows?.used || 0;
      balance = { maxQuota: 12, usedDays: used, remainingDays: Math.max(0, 12 - used) };
    }

    const daysCount = requestedDays || 1;
    if (daysCount > balance.remainingDays) {
      return res.status(400).json({
        error: `Jatah cuti tidak mencukupi. Anda mengajukan ${daysCount} hari, tetapi sisa kuota tahun ${currentYear} hanya ${balance.remainingDays} hari.`
      });
    }

    // 3. Wajib foto selfie
    if (!photoBase64) {
      return res.status(400).json({ error: 'Foto selfie biometrik wajib diambil untuk pengajuan cuti.' });
    }
  }

  // Rule checks for IZIN (Sakit / Izin Darurat / Izin Pulang di Tengah Shift)
  if (type === 'IZIN') {
    // Selfie wajib untuk verifikasi pemohon
    if (!photoBase64) {
      return res.status(400).json({ error: 'Foto selfie biometrik pemohon wajib diambil untuk verifikasi permohonan izin.' });
    }
    // Dokumen surat dokter / bukti bersifat opsional
  }

  try {
    let photoUrl = null;
    if (photoBase64) {
      photoUrl = await savePhoto(photoBase64, 'leave_selfie');
    }

    let documentUrl = null;
    if (documentBase64) {
      documentUrl = await savePhoto(documentBase64, 'leave_doc');
    }

    const reqId = `req_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const newRequest = {
      id: reqId,
      staff_id: staff.legacy_code || staff.id,
      staff_name: staff.name,
      staff_role: staff.role || 'Staff',
      staff_venue: staff.venue || 'JP Karaoke',
      staff_division: staff.division || 'Server and Cashier',
      type: type || 'CUTI',
      category: category || (type === 'CUTI' ? 'CUTI_TAHUNAN' : 'SAKIT'),
      start_date: startDate,
      end_date: endDate,
      requested_days: requestedDays ? Number(requestedDays) : 1,
      departure_time: departureTime || null,
      active_shift_id: activeShiftId || null,
      approved_days: null,
      approved_start_date: null,
      approved_end_date: null,
      reason: reason.trim(),
      photo_url: photoUrl,
      document_url: documentUrl,
      status: 'PENDING',
      manager_notes: null,
      reviewed_by: null,
      reviewed_at: null,
      year: currentYear,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    if (isSupabaseConfigured) {
      await cloudDb.saveLeaveRequest(newRequest);
    }

    // Also insert to SQLite
    try {
      db.prepare(`
        INSERT INTO leave_requests (
          id, staff_id, staff_name, staff_role, staff_venue, staff_division,
          type, category, start_date, end_date, requested_days, departure_time, active_shift_id,
          reason, photo_url, document_url, status, year, created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, 'PENDING', ?, ?, ?
        )
      `).run(
        newRequest.id,
        newRequest.staff_id,
        newRequest.staff_name,
        newRequest.staff_role,
        newRequest.staff_venue,
        newRequest.staff_division,
        newRequest.type,
        newRequest.category,
        newRequest.start_date,
        newRequest.end_date,
        newRequest.requested_days,
        newRequest.departure_time,
        newRequest.active_shift_id,
        newRequest.reason,
        newRequest.photo_url,
        newRequest.document_url,
        newRequest.year,
        newRequest.created_at,
        newRequest.updated_at
      );
    } catch (e) {
      console.warn('SQLite leave_requests insert note:', e.message);
    }

    await resolveAttendancePhotoUrls([newRequest], ['photo_url', 'document_url']);

    broadcastEvent('LEAVE_UPDATE', { action: 'CREATED', request: newRequest });

    return res.json({
      success: true,
      message: type === 'CUTI'
        ? 'Pengajuan cuti berhasil dikirim ke management.'
        : (category === 'IZIN_PULANG_AWAL'
            ? 'Permohonan izin pulang awal berhasil dikirim ke management.'
            : (category === 'IZIN_BIASA'
                ? 'Permohonan izin biasa / dispensasi berhasil dikirim ke management.'
                : 'Permohonan izin berhasil dikirim ke management.')),
      request: newRequest
    });
  } catch (err) {
    console.error('Error creating leave request:', err);
    return res.status(500).json({ error: 'Gagal mengirim pengajuan: ' + err.message });
  }
});

// 5. Review Leave or Permission Request (Manager & Assistant Manager)
router.post('/leave-requests/:id/review', async (req, res) => {
  const { id } = req.params;
  const { pin, action, approvedDays, approvedStartDate, approvedEndDate, managerNotes } = req.body || {};

  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized) {
    return res.status(403).json({ error: 'Akses ditolak: Hanya Manager / Assistant Manager yang dapat me-review pengajuan cuti & izin.' });
  }

  if (!action || !['APPROVE', 'ADJUST', 'REJECT'].includes(action)) {
    return res.status(400).json({ error: 'Aksi review tidak valid (APPROVE, ADJUST, atau REJECT).' });
  }

  try {
    let updated = null;
    if (isSupabaseConfigured) {
      updated = await cloudDb.reviewLeaveRequest(id, {
        action,
        approvedDays,
        approvedStartDate,
        approvedEndDate,
        managerNotes,
        reviewerName: auth.reviewerName
      });
    }

    // Also update SQLite
    const now = new Date().toISOString();
    let status = 'APPROVED';
    if (action === 'ADJUST') status = 'ADJUSTED';
    if (action === 'REJECT') status = 'REJECTED';

    try {
      db.prepare(`
        UPDATE leave_requests
        SET status = ?, approved_days = ?, approved_start_date = ?, approved_end_date = ?,
            manager_notes = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ?
        WHERE id = ?
      `).run(
        status,
        action === 'APPROVE' ? null : (approvedDays || null),
        action === 'ADJUST' ? (approvedStartDate || null) : null,
        action === 'ADJUST' ? (approvedEndDate || null) : null,
        managerNotes || null,
        auth.reviewerName,
        now,
        now,
        id
      );
    } catch (e) {
      console.warn('SQLite leave review sync note:', e.message);
    }

    // Auto-sync APPROVED / ADJUSTED Cuti, Izin, Sakit directly into Roster Matrix
    if ((action === 'APPROVE' || action === 'ADJUST') && updated && updated.category !== 'IZIN_PULANG_AWAL') {
      try {
        await applyApprovedLeaveToRoster(updated, auth.reviewerName);
        broadcastEvent('ROSTER_UPDATE', { action: 'LEAVE_APPROVED', staffId: updated.staff_id });
      } catch (rosterSyncErr) {
        console.warn('Roster leave sync note:', rosterSyncErr.message);
      }
    }

    // SPECIAL HANDLING: If Early Departure Request (IZIN_PULANG_AWAL) is APPROVED
    // Automatically close open shift or waive penalty on already checked-out shift!
    if (action === 'APPROVE' && updated?.category === 'IZIN_PULANG_AWAL') {
      try {
        const staffId = updated.staff_id;
        const activeShiftId = updated.active_shift_id;

        // 1. Cloud Supabase shift update
        if (isSupabaseConfigured) {
          let query = supabase.from('attendance_logs').select('*');
          if (activeShiftId) {
            query = query.eq('id', activeShiftId);
          } else {
            query = query.eq('staff_id', staffId).order('created_at', { ascending: false }).limit(1);
          }
          const { data: supaShift } = await query.maybeSingle();

          if (supaShift) {
            let flags = Array.isArray(supaShift.flags) ? supaShift.flags : (typeof supaShift.flags === 'string' ? JSON.parse(supaShift.flags || '[]') : []);
            // Remove any early checkout penalty flag and replace with early checkout approved flag
            flags = flags.filter(f => !String(f).includes('EARLY_CHECKOUT'));
            flags.push('FLAG_EARLY_CHECKOUT_APPROVED');

            let notes = {};
            try {
              if (typeof supaShift.notes === 'string') notes = JSON.parse(supaShift.notes);
              else if (supaShift.notes) notes = supaShift.notes;
            } catch {}
            notes.early_checkout_status = 'APPROVED';
            notes.early_checkout_reviewed_by = auth.reviewerName;
            notes.early_checkout_reason = updated.reason;

            const updatePayload = {
              flags,
              notes: JSON.stringify(notes)
            };
            // If shift is still open, close it right now!
            if (supaShift.status !== 'COMPLETED') {
              updatePayload.check_out_time = now;
              updatePayload.status = 'COMPLETED';
            }

            await supabase.from('attendance_logs').update(updatePayload).eq('id', supaShift.id);
            broadcastEvent('SHIFT_UPDATE', { id: supaShift.id, action: 'EARLY_CHECKOUT_APPROVED' });
          }
        }

        // 2. Local SQLite shift update
        try {
          let localShift = null;
          if (activeShiftId) {
            localShift = db.prepare('SELECT * FROM shifts WHERE id = ? OR supabase_id = ?').get(activeShiftId, activeShiftId);
          }
          if (!localShift) {
            localShift = db.prepare('SELECT * FROM shifts WHERE staff_id = ? ORDER BY id DESC LIMIT 1').get(staffId);
          }

          if (localShift) {
            let localFlags = JSON.parse(localShift.flags || '[]');
            localFlags = localFlags.filter(f => !String(f).includes('EARLY_CHECKOUT'));
            localFlags.push('FLAG_EARLY_CHECKOUT_APPROVED');

            let localNotes = {};
            try {
              localNotes = JSON.parse(localShift.notes || '{}');
            } catch {}
            localNotes.early_checkout_status = 'APPROVED';
            localNotes.early_checkout_reviewed_by = auth.reviewerName;
            localNotes.early_checkout_reason = updated.reason;

            const checkOutTime = localShift.checkout_time || now;
            const status = 'COMPLETED';

            db.prepare(`
              UPDATE shifts
              SET checkout_time = ?, status = ?, flags = ?, notes = ?, updated_at = ?
              WHERE id = ?
            `).run(
              checkOutTime,
              status,
              JSON.stringify(localFlags),
              JSON.stringify(localNotes),
              now,
              localShift.id
            );
          }
        } catch (e) {
          console.warn('SQLite local shift update for early departure note:', e.message);
        }
      } catch (errEarly) {
        console.warn('Note while approving early checkout shift:', errEarly.message);
      }
    }

    broadcastEvent('LEAVE_UPDATE', { action: 'REVIEWED', request: updated });

    const leaveActionCode = action === 'APPROVE' ? 'LEAVE_APPROVE' : action === 'ADJUST' ? 'LEAVE_EDIT' : 'LEAVE_REJECT';
    const leaveTargetName =
      updated?.staff_name ||
      (() => {
        try {
          const lr = db.prepare('SELECT staff_name, staff_id FROM leave_requests WHERE id = ?').get(id);
          return lr?.staff_name || lr?.staff_id || null;
        } catch {
          return null;
        }
      })() ||
      String(id);
    const leaveTypeText = updated?.type || updated?.category || 'IZIN';
    const leaveRangeText = updated?.approved_start_date || updated?.start_date || '';
    const leaveEndText = updated?.approved_end_date || updated?.end_date || '';
    const leavePeriod = leaveRangeText
      ? (leaveEndText && leaveEndText !== leaveRangeText ? `${leaveRangeText} s/d ${leaveEndText}` : leaveRangeText)
      : '';
    const leaveActionLabel =
      action === 'APPROVE'
        ? `ACC penuh ${leaveTypeText}`
        : action === 'ADJUST'
        ? `ACC sebagian ${leaveTypeText} (${approvedDays ?? updated?.approved_days ?? '-'} hari)`
        : `Tolak ${leaveTypeText}`;
    await recordAuditLog({
      actor: auth?.reviewerName || 'Manager',
      role: auth?.role || 'MANAGER',
      action: leaveActionCode,
      target: String(leaveTargetName),
      detail: `${leaveActionLabel}${leavePeriod ? ` · ${leavePeriod}` : ''}${managerNotes ? ` · Catatan: ${managerNotes}` : ''}`
    }).catch(() => {});

    try {
      const isApprove = action === 'APPROVE';
      const isAdjust = action === 'ADJUST';
      const statusTitle = isApprove ? '✅ Izin Anda Disetujui' : isAdjust ? '🟡 Izin Disetujui Sebagian' : '❌ Izin Belum Disetujui';
      const typeLabel = updated?.type === 'SAKIT' ? 'Izin Sakit' : updated?.type === 'CUTI_TAHUNAN' ? 'Cuti Tahunan' : 'Izin Tidak Masuk';
      const statusBody = isApprove
        ? `Pengajuan ${typeLabel} Anda telah DISETUJUI oleh Management.`
        : isAdjust
        ? `Pengajuan ${typeLabel} Anda disesuaikan menjadi ${approvedDays} hari. Catatan: "${managerNotes || '-'}"`
        : `Pengajuan ${typeLabel} Anda belum disetujui. Catatan: "${managerNotes || '-'}"`;

      const notifyLeaveEnabled = getSetting('notify_leave_decisions') !== 0 && getSetting('notify_leave_decisions') !== 'false';
      if (updated?.staff_id && notifyLeaveEnabled) {
        sendPushNotification({
          staffIds: [String(updated.staff_id)],
          title: statusTitle,
          body: statusBody,
          url: '/',
          tag: `leave_review_${id}`
        }).catch(errPush => console.warn('Push error:', errPush.message));
      }
    } catch (e) {
      console.warn('Push dispatch error for leave review:', e.message);
    }

    return res.json({
      success: true,
      message: action === 'APPROVE'
        ? (updated?.category === 'IZIN_PULANG_AWAL' ? 'Izin pulang awal disetujui. Shift otomatis ditutup & penalti ditiadakan.' : 'Pengajuan berhasil disetujui (ACC Penuh).')
        : (action === 'ADJUST' ? 'Pengajuan berhasil disesuaikan (ACC Sebagian).' : 'Pengajuan ditolak.'),
      request: updated
    });
  } catch (err) {
    console.error('Error reviewing leave request:', err);
    return res.status(500).json({ error: 'Gagal me-review pengajuan: ' + err.message });
  }
});

// ==========================================
// 6. MANAGEMENT ANNOUNCEMENTS (OPERATIONAL MANAGER ONLY EDIT)
// ==========================================

// Get Announcements (Staff & Manager)
function normalizeTargetDivisions(raw) {
  if (!raw || raw === 'ALL') return ['ALL'];
  let arr = [];
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      arr = Array.isArray(parsed) ? parsed : [raw];
    } catch {
      arr = raw.split(',');
    }
  }
  const cleaned = [...new Set(arr.map((d) => String(d || '').trim()).filter(Boolean))];
  if (cleaned.length === 0 || cleaned.some((d) => d.toUpperCase() === 'ALL')) return ['ALL'];
  return cleaned;
}

function matchesAnnouncementDivision(announcement, division) {
  const divs = normalizeTargetDivisions(announcement?.target_divisions);
  if (divs.includes('ALL')) return true;
  if (!division) return false;
  const dLow = String(division).trim().toLowerCase();
  return divs.some((d) => d.toLowerCase() === dLow);
}

function matchesAnnouncementVenue(announcement, venue) {
  if (!announcement?.target_venue || announcement.target_venue === 'ALL') return true;
  if (!venue) return false;
  const vLow = String(venue).toLowerCase();
  const tLow = String(announcement.target_venue).toLowerCase();
  if (tLow === vLow) return true;
  if (vLow.includes('jp') && tLow.includes('jp')) return true;
  if (vLow.includes('lucky') && tLow.includes('lucky')) return true;
  return false;
}

async function resolveAnnouncementTargetStaffIds(announcement) {
  const venueTargeted = announcement?.target_venue && announcement.target_venue !== 'ALL';
  const divs = normalizeTargetDivisions(announcement?.target_divisions);
  const divTargeted = !divs.includes('ALL');
  if (!venueTargeted && !divTargeted) return 'ALL';
  try {
    let staffList = [];
    if (isSupabaseConfigured) {
      staffList = await cloudDb.getStaff(venueTargeted ? announcement.target_venue : 'ALL');
    } else {
      staffList = db.prepare('SELECT id, venue, division FROM staff WHERE is_active = 1').all();
    }
    if (!Array.isArray(staffList)) return [];
    const filtered = staffList.filter((s) =>
      matchesAnnouncementVenue(announcement, s.venue) &&
      matchesAnnouncementDivision(announcement, s.division)
    );
    return filtered.flatMap((s) => [s.id, s.code, s.legacy_code, s.uuid].filter(Boolean).map(String));
  } catch {
    return [];
  }
}

router.get('/announcements', async (req, res) => {
  const { staffId, staffUuid, staffLegacyCode, staffName, venue, division, activeOnly } = req.query;

  try {
    let announcements = [];
    let reads = [];

    if (isSupabaseConfigured) {
      const now = Date.now();
      if (!announcementsCache.data || now - announcementsCache.ts > 30000) {
        const [aData, rData] = await Promise.all([
          cloudDb.getAnnouncements(),
          cloudDb.getAnnouncementReads()
        ]);
        announcementsCache = { data: [aData || [], rData || []], ts: now };
      }
      [announcements, reads] = announcementsCache.data;
    } else {
      announcements = db.prepare('SELECT * FROM announcements ORDER BY created_at DESC').all();
      reads = db.prepare('SELECT * FROM announcement_reads').all();
    }

    // Filter by active status and expiration
    if (activeOnly === 'true' || activeOnly === true || activeOnly === undefined) {
      const nowTs = new Date().getTime();
      announcements = announcements.filter(a => {
        if (a.is_active === false || a.is_active === 0) return false;
        if (a.expires_at) {
          const expTs = new Date(a.expires_at).getTime();
          if (!isNaN(expTs) && nowTs > expTs) return false;
        }
        return true;
      });
    }

    // Filter by target venue (case-insensitive & supports JP/LuckyCat partial matching)
    if (venue && venue !== 'ALL') {
      announcements = announcements.filter((a) => matchesAnnouncementVenue(a, venue));
    }

    // Filter by target division
    if (division && division !== 'ALL') {
      announcements = announcements.filter((a) => matchesAnnouncementDivision(a, division));
    }

    const staffIdStr = staffId ? String(staffId).trim().toLowerCase() : '';
    const staffUuidStr = staffUuid ? String(staffUuid).trim().toLowerCase() : '';
    const staffLegacyCodeStr = staffLegacyCode ? String(staffLegacyCode).trim().toLowerCase() : '';
    const staffNameStr = staffName ? String(staffName).trim().toLowerCase() : '';

    // If staff identifier is provided, attach reader info
    const enriched = announcements.map(a => {
      const staffRead = (staffIdStr || staffUuidStr || staffLegacyCodeStr || staffNameStr)
        ? reads.find(r => {
            if (String(r.announcement_id) !== String(a.id)) return false;
            const rStaffId = String(r.staff_id || '').trim().toLowerCase();
            const rStaffUuid = String(r.staff_uuid || '').trim().toLowerCase();
            const rStaffName = String(r.staff_name || '').trim().toLowerCase();
            return (
              (staffIdStr && rStaffId === staffIdStr) ||
              (staffUuidStr && rStaffId === staffUuidStr) ||
              (staffLegacyCodeStr && rStaffId === staffLegacyCodeStr) ||
              (staffIdStr && rStaffUuid === staffIdStr) ||
              (staffUuidStr && rStaffUuid === staffUuidStr) ||
              (staffNameStr && rStaffName === staffNameStr)
            );
          })
        : null;
      const totalReads = reads.filter(r => String(r.announcement_id) === String(a.id)).length;
      let parsedImages = [];
      if (Array.isArray(a.images)) {
        parsedImages = a.images;
      } else if (typeof a.images === 'string') {
        try { parsedImages = JSON.parse(a.images || '[]'); } catch { parsedImages = []; }
      }
      return {
        ...a,
        images: parsedImages,
        isRead: Boolean(staffRead),
        readAt: staffRead ? staffRead.read_at : null,
        totalReads
      };
    });

    return res.json(enriched);
  } catch (err) {
    console.error('Error fetching announcements:', err);
    return res.status(500).json({ error: 'Gagal memuat pengumuman: ' + err.message });
  }
});

// Create Announcement (Strictly Operational Manager - PIN 8980)
router.post('/announcements', async (req, res) => {
  const { pin, title, content, urgency, targetVenue, targetDivisions, expiresAt, images } = req.body || {};

  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized || (auth.role !== 'FULL_ADMIN' && auth.role !== 'MANAGER')) {
    return res.status(403).json({ error: 'Akses ditolak: Hanya Operational Manager yang berwenang membuat pengumuman resmi.' });
  }

  if (!title || !title.trim()) return res.status(400).json({ error: 'Judul pengumuman wajib diisi.' });
  if (!content || !content.trim()) return res.status(400).json({ error: 'Isi pengumuman wajib diisi.' });

  const now = new Date().toISOString();
  const announcementId = `ann_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

  // Process flyer / promo images
  let savedImages = [];
  if (Array.isArray(images) && images.length > 0) {
    for (let i = 0; i < images.length; i++) {
      const img = images[i];
      if (typeof img === 'string') {
        if (img.startsWith('data:image')) {
          const url = await savePhoto(img, `ann_${announcementId}_${i}`);
          savedImages.push(url || img);
        } else {
          savedImages.push(img);
        }
      }
    }
  }

  const normalizedDivisions = normalizeTargetDivisions(targetDivisions);
  const newAnnouncement = {
    id: announcementId,
    title: title.trim(),
    content: content.trim(),
    urgency: urgency || 'NORMAL', // 'NORMAL' | 'URGENT'
    target_venue: targetVenue || 'ALL', // 'ALL' | 'JP Karaoke' | 'LuckyCat'
    target_divisions: normalizedDivisions,
    author_name: auth.reviewerName || 'Operational Manager',
    expires_at: expiresAt || null,
    images: savedImages,
    is_active: 1,
    created_at: now,
    updated_at: now
  };

  try {
    if (isSupabaseConfigured) {
      await cloudDb.saveAnnouncement(newAnnouncement);
    }

    try {
      db.prepare(`
        INSERT INTO announcements (id, title, content, urgency, target_venue, target_divisions, author_name, expires_at, images, is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      `).run(
        newAnnouncement.id,
        newAnnouncement.title,
        newAnnouncement.content,
        newAnnouncement.urgency,
        newAnnouncement.target_venue,
        JSON.stringify(normalizedDivisions),
        newAnnouncement.author_name,
        newAnnouncement.expires_at,
        JSON.stringify(savedImages),
        now,
        now
      );
    } catch (e) {
      console.warn('SQLite announcement insert note:', e.message);
    }

    announcementsCache = { data: null, ts: 0 };
    broadcastEvent('ANNOUNCEMENT_UPDATE', { action: 'CREATED', announcement: newAnnouncement });

    // Send Web Push notification to all staff (if enabled in settings)
    const notifyAnnouncementsEnabled = getSetting('notify_announcements') !== 0 && getSetting('notify_announcements') !== 'false';
    let pushResult = { sentCount: 0 };
    if (notifyAnnouncementsEnabled) {
      try {
        const urgencyTag = newAnnouncement.urgency === 'URGENT' ? '🚨 [URGENT] ' : '📢 ';

        const targetStaffIds = await resolveAnnouncementTargetStaffIds(newAnnouncement);

        // Await push delivery with a timeout so Vercel serverless does not terminate prematurely
        pushResult = (Array.isArray(targetStaffIds) && targetStaffIds.length === 0)
          ? { sentCount: 0 }
          : await Promise.race([
          sendPushNotification({
            staffIds: targetStaffIds,
            title: `${urgencyTag}Pengumuman Management: ${newAnnouncement.title}`,
            body: newAnnouncement.content.slice(0, 120) + (newAnnouncement.content.length > 120 ? '...' : ''),
            url: '/',
            tag: `announcement_${newAnnouncement.id}`
          }),
          new Promise((resolve) => setTimeout(() => resolve({ sentCount: 0, timeout: true }), 4500))
        ]);
        console.log(`Push notification sent to ${pushResult?.sentCount || 0} staff devices for announcement: ${newAnnouncement.title}`);
      } catch (e) {
        console.warn('Push dispatch error for announcement:', e.message);
      }
    }

    return res.json({
      success: true,
      message: `Pengumuman resmi berhasil diterbitkan. Notifikasi push terkirim ke ${pushResult?.sentCount || 0} perangkat staf.`,
      pushSentCount: pushResult?.sentCount || 0,
      announcement: newAnnouncement
    });
  } catch (err) {
    console.error('Error creating announcement:', err);
    return res.status(500).json({ error: 'Gagal menerbitkan pengumuman: ' + err.message });
  }
});

// Update Announcement (Operational Manager Only)
router.put('/announcements/:id', async (req, res) => {
  const { id } = req.params;
  const { pin, title, content, urgency, targetVenue, targetDivisions, expiresAt, isActive, images } = req.body || {};

  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized || (auth.role !== 'FULL_ADMIN' && auth.role !== 'MANAGER')) {
    return res.status(403).json({ error: 'Akses ditolak: Hanya Operational Manager yang berwenang mengubah pengumuman.' });
  }

  const now = new Date().toISOString();

  try {
    let existing = null;
    if (isSupabaseConfigured) {
      const list = await cloudDb.getAnnouncements();
      existing = list.find(a => String(a.id) === String(id));
    }
    if (!existing) {
      existing = db.prepare('SELECT * FROM announcements WHERE id = ?').get(id);
    }
    if (!existing) return res.status(404).json({ error: 'Pengumuman tidak ditemukan.' });

    let savedImages = existing.images || [];
    if (images !== undefined && Array.isArray(images)) {
      savedImages = [];
      for (let i = 0; i < images.length; i++) {
        const img = images[i];
        if (typeof img === 'string') {
          if (img.startsWith('data:image')) {
            const url = await savePhoto(img, `ann_${id}_${i}`);
            savedImages.push(url || img);
          } else {
            savedImages.push(img);
          }
        }
      }
    }

    const updated = {
      ...existing,
      title: title !== undefined ? title.trim() : existing.title,
      content: content !== undefined ? content.trim() : existing.content,
      urgency: urgency !== undefined ? urgency : existing.urgency,
      target_venue: targetVenue !== undefined ? targetVenue : existing.target_venue,
      target_divisions: targetDivisions !== undefined ? normalizeTargetDivisions(targetDivisions) : normalizeTargetDivisions(existing.target_divisions),
      expires_at: expiresAt !== undefined ? (expiresAt || null) : existing.expires_at,
      is_active: isActive !== undefined ? (isActive ? 1 : 0) : existing.is_active,
      images: savedImages,
      updated_at: now
    };

    if (isSupabaseConfigured) {
      await cloudDb.saveAnnouncement(updated);
    }

    try {
      db.prepare(`
        UPDATE announcements
        SET title = ?, content = ?, urgency = ?, target_venue = ?, target_divisions = ?, is_active = ?, images = ?, updated_at = ?
        WHERE id = ?
      `).run(
        updated.title,
        updated.content,
        updated.urgency,
        updated.target_venue,
        JSON.stringify(updated.target_divisions),
        updated.is_active ? 1 : 0,
        JSON.stringify(savedImages),
        now,
        id
      );
    } catch (e) {
      console.warn('SQLite announcement update note:', e.message);
    }

    announcementsCache = { data: null, ts: 0 };
    broadcastEvent('ANNOUNCEMENT_UPDATE', { action: 'UPDATED', announcement: updated });

    return res.json({
      success: true,
      message: 'Pengumuman berhasil diperbarui.',
      announcement: updated
    });
  } catch (err) {
    console.error('Error updating announcement:', err);
    return res.status(500).json({ error: 'Gagal memperbarui pengumuman: ' + err.message });
  }
});

// Staff Acknowledge / "Saya Mengerti"
router.post('/announcements/:id/acknowledge', async (req, res) => {
  const { id } = req.params;
  const { staffId, staffUuid, staffName, venue, division } = req.body || {};
  const cleanStaffId = String(staffId || staffUuid || '').trim();

  if (!cleanStaffId && !staffName) return res.status(400).json({ error: 'ID Staf atau Nama wajib dicantumkan.' });

  try {
    let receipt = null;
    if (isSupabaseConfigured) {
      receipt = await cloudDb.recordAnnouncementRead({
        announcementId: id,
        staffId: cleanStaffId,
        staffName: staffName || 'Staff',
        staffVenue: venue || 'JP Karaoke',
        staffDivision: division || 'Staff'
      });
    }

    const now = new Date().toISOString();
    try {
      const readId = `read_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      db.prepare(`
        INSERT OR IGNORE INTO announcement_reads (id, announcement_id, staff_id, staff_name, staff_venue, staff_division, read_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        receipt?.id || readId,
        id,
        cleanStaffId,
        staffName || 'Staff',
        venue || 'JP Karaoke',
        division || 'Staff',
        now
      );
    } catch (e) {
      console.warn('SQLite announcement_reads note:', e.message);
    }

    announcementsCache = { data: null, ts: 0 };
    broadcastEvent('ANNOUNCEMENT_READ', { announcementId: id, staffId: cleanStaffId, staffName });

    return res.json({
      success: true,
      message: 'Terima kasih, konfirmasi telah tercatat.',
      receipt
    });
  } catch (err) {
    console.error('Error acknowledging announcement:', err);
    return res.status(500).json({ error: 'Gagal mencatat konfirmasi: ' + err.message });
  }
});

// Read Receipts Report (Manager & Assistant Manager)
router.get('/announcements/:id/readers', async (req, res) => {
  const { id } = req.params;

  try {
    let reads = [];
    let staffList = [];

    if (isSupabaseConfigured) {
      [reads, staffList] = await Promise.all([
        cloudDb.getAnnouncementReads(),
        cloudDb.getStaff('ALL')
      ]);
    } else {
      reads = db.prepare('SELECT * FROM announcement_reads WHERE announcement_id = ?').all(id);
      staffList = db.prepare('SELECT * FROM staff WHERE is_active = 1').all();
    }

    // Filter reads for this announcement
    const thisReads = reads.filter(r => String(r.announcement_id) === String(id));
    const readStaffIds = new Set(thisReads.map(r => String(r.staff_id || '').toLowerCase()));
    const readStaffNames = new Set(thisReads.map(r => String(r.staff_name || '').toLowerCase()));

    // Active operational staff pool (exclude Management unless explicitly targeted) filtered by announcement target
    let announcementObj = null;
    if (isSupabaseConfigured) {
      const anns = await cloudDb.getAnnouncements();
      announcementObj = (anns || []).find((a) => String(a.id) === String(id)) || null;
    } else {
      try { announcementObj = db.prepare('SELECT * FROM announcements WHERE id = ?').get(id); } catch {}
    }
    const targetedDivs = normalizeTargetDivisions(announcementObj?.target_divisions);
    const includesMgmt = targetedDivs.some((d) => d.toLowerCase() === 'management');
    const activeStaff = staffList.filter((s) =>
      s.is_active &&
      (includesMgmt || s.division !== 'Management') &&
      (!announcementObj || (matchesAnnouncementVenue(announcementObj, s.venue) && matchesAnnouncementDivision(announcementObj, s.division)))
    );

    const readers = thisReads.map(r => ({
      staff_id: r.staff_id,
      staff_name: r.staff_name,
      staff_venue: r.staff_venue,
      staff_division: r.staff_division,
      read_at: r.read_at
    })).sort((a, b) => new Date(b.read_at) - new Date(a.read_at));

    const unread = activeStaff
      .filter(s => 
        !readStaffIds.has(String(s.id || '').toLowerCase()) && 
        !readStaffIds.has(String(s.uuid || '').toLowerCase()) &&
        !readStaffIds.has(String(s.legacy_code || '').toLowerCase()) &&
        !readStaffNames.has(String(s.name || '').toLowerCase())
      )
      .map(s => ({
        staff_id: s.id,
        staff_name: s.name,
        staff_venue: s.venue,
        staff_division: s.division
      }))
      .sort((a, b) => a.staff_name.localeCompare(b.staff_name));

    const totalCount = activeStaff.length;
    const readCount = readers.length;
    const percentage = totalCount > 0 ? Math.round((readCount / totalCount) * 100) : 0;

    return res.json({
      announcement_id: id,
      total_active_staff: totalCount,
      read_count: readCount,
      percentage,
      readers,
      unread
    });
  } catch (err) {
    console.error('Error fetching announcement readers:', err);
    return res.status(500).json({ error: 'Gagal memuat laporan pembaca: ' + err.message });
  }
});

// Re-send Web Push Notification for an Announcement (Operational Manager Only)
router.post('/announcements/:id/send-push', async (req, res) => {
  const { id } = req.params;
  const pin = req.body?.pin || req.headers['x-manager-pin'];

  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized || (auth.role !== 'FULL_ADMIN' && auth.role !== 'MANAGER')) {
    return res.status(403).json({ error: 'Akses ditolak: Hanya Operational Manager yang berwenang mengirim notifikasi push.' });
  }

  try {
    let announcement = null;
    if (isSupabaseConfigured) {
      const anns = await cloudDb.getAnnouncements();
      announcement = anns.find((a) => String(a.id) === String(id));
    }
    if (!announcement) {
      try {
        announcement = db.prepare('SELECT * FROM announcements WHERE id = ?').get(id);
      } catch {}
    }
    if (!announcement) {
      return res.status(404).json({ error: 'Pengumuman tidak ditemukan.' });
    }

    const urgencyTag = announcement.urgency === 'URGENT' ? '🚨 [URGENT] ' : '📢 ';
    const targetStaffIds = await resolveAnnouncementTargetStaffIds(announcement);

    const pushResult = (Array.isArray(targetStaffIds) && targetStaffIds.length === 0)
      ? { sentCount: 0 }
      : await Promise.race([
      sendPushNotification({
        staffIds: targetStaffIds,
        title: `${urgencyTag}Pengumuman Management: ${announcement.title}`,
        body: announcement.content.slice(0, 120) + (announcement.content.length > 120 ? '...' : ''),
        url: '/',
        tag: `announcement_${announcement.id}`
      }),
      new Promise((resolve) => setTimeout(() => resolve({ sentCount: 0, timeout: true }), 4500))
    ]);

    broadcastEvent('ANNOUNCEMENT_UPDATE', { action: 'PUSH_RESENT', announcementId: id });

    return res.json({
      success: true,
      message: `Notifikasi push berhasil dikirim ke ${pushResult?.sentCount || 0} perangkat HP staf.`,
      sentCount: pushResult?.sentCount || 0
    });
  } catch (err) {
    console.error('Error resending push notification:', err);
    return res.status(500).json({ error: 'Gagal mengirim push notifikasi: ' + err.message });
  }
});

// ==========================================
// STAFF VIOLATION POINTS SYSTEM (OM & AM)
// Monthly cutoff cycle: 17th -> 13th next month
// ==========================================

const POINT_PLEDGE_TEXT = 'Dengan menyetujui ini saya berjanji akan memperbaiki kesalahan saya dan tidak mengulangi lagi';

function doesPointMatchStaff(point, staffId, staffUuid) {
  const targets = new Set([staffId, staffUuid].filter(Boolean).map(String));
  if (targets.size === 0) return false;
  return (
    (point.staff_id && targets.has(String(point.staff_id))) ||
    (point.staff_uuid && targets.has(String(point.staff_uuid)))
  );
}

router.get('/points', async (req, res) => {
  try {
    const { staffId, staffUuid, cycleKey = 'CURRENT', status = 'ALL' } = req.query;
    const currentCycle = getPointCycleInfo(new Date());
    const targetCycleKey = !cycleKey || cycleKey === 'CURRENT' ? currentCycle.cycleKey : cycleKey;

    let allPoints = [];
    let staffList = [];

    if (isSupabaseConfigured) {
      [allPoints, staffList] = await Promise.all([
        cloudDb.getStaffPoints(),
        cloudDb.getStaff('ALL').catch(() => [])
      ]);
    } else {
      allPoints = db.prepare('SELECT * FROM staff_points ORDER BY created_at DESC').all();
      staffList = db.prepare('SELECT * FROM staff WHERE is_active = 1').all();
    }

    const normalized = (allPoints || []).map((p) => {
      const isWhistleblower = (p.reason && p.reason.includes('[Apresiasi Whistleblower]')) ||
                              (p.cycle_label && p.cycle_label.includes('Apresiasi'));
      const rawPtType = String(p.point_type || '').trim().toUpperCase();
      const rawLegacyType = String(p.type || '').trim().toUpperCase();
      const resolvedType = rawPtType || rawLegacyType || (isWhistleblower ? 'PLUS' : 'MINUS');
      const isPlusResolved = isWhistleblower
        ? (rawPtType === 'MINUS' || rawPtType === 'VIOLATION' ? false : true)
        : (resolvedType === 'PLUS' || resolvedType === 'REWARD' || resolvedType === 'BONUS' || resolvedType === 'MERIT');
      const pointType = isPlusResolved ? 'PLUS' : (resolvedType === 'VIOLATION' ? 'VIOLATION' : 'MINUS');
      const cInfo = p.created_at ? getPointCycleInfo(p.created_at) : (p.cycle_key ? getPointCycleFromKey(p.cycle_key) : currentCycle);
      return {
        ...p,
        points: Math.abs(Number(p.points || 0)),
        point_type: pointType,
        type: pointType,
        cycle_key: cInfo.cycleKey,
        cycle_label: cInfo.label,
        status: p.acknowledged_at || p.status === 'ACKNOWLEDGED' ? 'ACKNOWLEDGED' : 'PENDING'
      };
    });

    // Build available cycles dropdown list
    const recentCycles = getRecentPointCycles(6, new Date());
    const cycleMap = new Map(recentCycles.map((c) => [c.cycleKey, c]));
    for (const p of normalized) {
      if (p.cycle_key && !cycleMap.has(p.cycle_key)) {
        cycleMap.set(p.cycle_key, getPointCycleFromKey(p.cycle_key));
      }
    }
    const availableCycles = Array.from(cycleMap.values()).sort((a, b) => b.cycleKey.localeCompare(a.cycleKey));

    // Staff-scoped metrics (used by Staff Portal & notifications)
    const staffScopedPoints = (staffId || staffUuid)
      ? normalized.filter((p) => doesPointMatchStaff(p, staffId, staffUuid))
      : normalized;

    const pendingForStaff = (staffId || staffUuid)
      ? staffScopedPoints.filter((p) => p.status !== 'ACKNOWLEDGED')
      : [];

    const currentCycleTotalForStaff = (staffId || staffUuid)
      ? staffScopedPoints
          .filter((p) => p.cycle_key === currentCycle.cycleKey)
          .reduce((sum, p) => {
            const t = String(p.point_type || p.type || '').trim().toUpperCase();
            const isPlus = t === 'PLUS' || t === 'REWARD' || t === 'BONUS' || t === 'MERIT';
            const pts = Math.abs(Number(p.points || 0));
            return isPlus ? sum + pts : sum - pts;
          }, 0)
      : 0;

    // Cycle filter
    let cycleFiltered = staffScopedPoints;
    if (targetCycleKey !== 'ALL') {
      cycleFiltered = staffScopedPoints.filter((p) => p.cycle_key === targetCycleKey);
    }

    // Status filter
    let pointsFiltered = cycleFiltered;
    if (status && status !== 'ALL') {
      pointsFiltered = cycleFiltered.filter((p) => p.status === status);
    }

    // Build per-staff summary across selected cycle (for Manager & AM cut-off calculation)
    const summaryMap = new Map();
    for (const st of staffList || []) {
      const stKey = String(st.id || st.legacy_code || st.uuid);
      summaryMap.set(stKey, {
        staff_id: st.id || st.legacy_code || st.uuid,
        staff_uuid: st.uuid || st.id,
        staff_name: st.name,
        staff_venue: st.venue || 'JP Karaoke',
        staff_division: st.division || st.role || 'Staff',
        staff_role: st.role || 'Staff',
        total_points: 0,
        plus_points: 0,
        violation_points: 0,
        plus_count: 0,
        violation_count: 0,
        pending_count: 0,
        acknowledged_count: 0,
        last_point_at: null
      });
    }

    // Match points into summary map (using cycleFiltered without status filter so totals match cutoff)
    const allCyclePoints = targetCycleKey === 'ALL'
      ? normalized
      : normalized.filter((p) => p.cycle_key === targetCycleKey);

    for (const p of allCyclePoints) {
      let matchedKey = null;
      for (const [k, row] of summaryMap.entries()) {
        if (doesPointMatchStaff(p, row.staff_id, row.staff_uuid)) {
          matchedKey = k;
          break;
        }
      }
      if (!matchedKey) {
        matchedKey = String(p.staff_id || p.staff_uuid);
        summaryMap.set(matchedKey, {
          staff_id: p.staff_id,
          staff_uuid: p.staff_uuid || p.staff_id,
          staff_name: p.staff_name || 'Staff',
          staff_venue: p.staff_venue || '-',
          staff_division: p.staff_division || '-',
          staff_role: p.staff_role || 'Staff',
          total_points: 0,
          plus_points: 0,
          violation_points: 0,
          plus_count: 0,
          violation_count: 0,
          pending_count: 0,
          acknowledged_count: 0,
          last_point_at: null
        });
      }
      const entry = summaryMap.get(matchedKey);
      const t = String(p.point_type || p.type || '').trim().toUpperCase();
      const isPlus = t === 'PLUS' || t === 'REWARD' || t === 'BONUS' || t === 'MERIT';
      const pts = Math.abs(Number(p.points || 0));
      if (isPlus) {
        entry.plus_points = Math.round(((entry.plus_points || 0) + pts) * 100) / 100;
        entry.plus_count = (entry.plus_count || 0) + 1;
        entry.total_points = Math.round(((entry.total_points || 0) + pts) * 100) / 100;
      } else {
        entry.violation_points = Math.round(((entry.violation_points || 0) + pts) * 100) / 100;
        entry.violation_count += 1;
        entry.total_points = Math.round(((entry.total_points || 0) - pts) * 100) / 100;
      }

      if (p.status === 'ACKNOWLEDGED') {
        entry.acknowledged_count += 1;
      } else {
        entry.pending_count += 1;
      }
      if (!entry.last_point_at || new Date(p.created_at) > new Date(entry.last_point_at)) {
        entry.last_point_at = p.created_at;
      }
    }

    const isStaffScoped = Boolean(staffId || staffUuid);

    let staffTotals = [];
    if (!isStaffScoped) {
      staffTotals = Array.from(summaryMap.values()).sort((a, b) => {
        if (a.total_points !== b.total_points) return a.total_points - b.total_points;
        if (b.violation_count !== a.violation_count) return b.violation_count - a.violation_count;
        return (a.staff_name || '').localeCompare(b.staff_name || '');
      });
    }

    await resolveAttendancePhotoUrls(pointsFiltered, ['proof_photo_url']);
    await resolveAttendancePhotoUrls(pendingForStaff, ['proof_photo_url']);

    return res.json({
      currentCycle,
      selectedCycle: targetCycleKey === 'ALL' ? null : getPointCycleFromKey(targetCycleKey),
      availableCycles,
      points: pointsFiltered,
      pendingForStaff,
      currentCycleTotalForStaff: Math.round(currentCycleTotalForStaff * 100) / 100,
      staffTotals
    });
  } catch (err) {
    console.error('Error fetching points:', err);
    return res.status(500).json({ error: 'Gagal memuat data poin: ' + err.message });
  }
});

router.post('/points', async (req, res) => {
  const { pin, staffId, staffIds, points, pointType, point_type, reason, proofPhotoBase64, proofPhoto } = req.body || {};

  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized) {
    return res.status(403).json({
      error: 'Akses ditolak: Hanya Operational Manager atau Assistant Manager yang dapat memberikan poin.'
    });
  }

  const targetStaffIds = [...new Set([
    ...(Array.isArray(staffIds) ? staffIds : []),
    ...(staffId ? [staffId] : [])
  ].filter(Boolean).map(String))];

  if (targetStaffIds.length === 0) {
    return res.status(400).json({ error: 'Silakan pilih minimal 1 staff terlebih dahulu.' });
  }

  const numericPoints = Number(points);
  if (!Number.isFinite(numericPoints) || numericPoints === 0) {
    return res.status(400).json({ error: 'Jumlah poin harus berupa angka yang valid (tidak boleh 0).' });
  }

  if (!reason || !String(reason).trim()) {
    return res.status(400).json({ error: 'Alasan pemberian poin wajib diisi.' });
  }

  const rawReqType = String(pointType || point_type || '').trim().toUpperCase();
  const isExplicitMinus = rawReqType === 'MINUS' || rawReqType === 'VIOLATION' || rawReqType === 'DEMERIT' || rawReqType === 'PENALTY' || numericPoints < 0;
  const isPlusMode = !isExplicitMinus && (rawReqType === 'PLUS' || rawReqType === 'REWARD' || rawReqType === 'BONUS' || String(points).trim().startsWith('+'));
  const cleanPointType = isPlusMode ? 'PLUS' : 'VIOLATION';

  // Handle optional violation proof photo
  let savedProofPhotoUrl = null;
  const rawPhoto = proofPhotoBase64 || proofPhoto;
  if (rawPhoto && typeof rawPhoto === 'string' && rawPhoto.startsWith('data:image/')) {
    try {
      savedProofPhotoUrl = await savePhoto(rawPhoto, `point_proof_${Date.now()}`);
    } catch (err) {
      console.warn('Failed to save point proof photo:', err.message);
    }
  }

  // Resolve each target staff individually so every record stays private & isolated per person
  const resolvedStaffList = [];
  for (const targetId of targetStaffIds) {
    let staff = null;
    if (isSupabaseConfigured) {
      const supa = await findStaffInSupabase(targetId);
      if (supa) {
        staff = { ...supa, id: supa.legacy_code || supa.id, uuid: supa.id };
      }
    }
    if (!staff) {
      staff = db.prepare('SELECT * FROM staff WHERE id = ? OR uuid = ?').get(targetId, targetId);
    }
    if (!staff) {
      return res.status(404).json({ error: `Data staff (${targetId}) tidak ditemukan.` });
    }
    resolvedStaffList.push(staff);
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const cycle = getPointCycleInfo(now);
  const witaDate = getWitaDateYMD(now);
  const roundedPoints = Number.isInteger(numericPoints)
    ? Math.abs(numericPoints)
    : Math.round(Math.abs(numericPoints) * 100) / 100;
  const cleanReason = String(reason).trim();

  const createdRecords = resolvedStaffList.map((staff, idx) => ({
    id: `pt_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
    staff_id: String(staff.id),
    staff_uuid: String(staff.uuid || staff.id),
    staff_name: staff.name,
    staff_role: staff.role || 'Staff',
    staff_venue: staff.venue || 'JP Karaoke',
    staff_division: staff.division || 'Staff',
    points: roundedPoints,
    point_type: cleanPointType,
    reason: cleanReason,
    proof_photo_url: savedProofPhotoUrl || null,
    cycle_key: cycle.cycleKey,
    cycle_label: cycle.label,
    wita_date: witaDate,
    given_by: auth.reviewerName,
    given_by_role: auth.role === 'MANAGER' ? 'OPERATIONAL_MANAGER' : 'ASSISTANT_MANAGER',
    status: 'PENDING',
    agreed_pledge: null,
    acknowledged_at: null,
    acknowledged_by: null,
    created_at: nowIso,
    updated_at: nowIso
  }));

  try {
    if (isSupabaseConfigured) {
      await cloudDb.createStaffPoints(createdRecords);
    }

    const insertStmt = db.prepare(`
      INSERT INTO staff_points (
        id, staff_id, staff_uuid, staff_name, staff_role, staff_venue, staff_division,
        points, reason, proof_photo_url, cycle_key, cycle_label, wita_date, given_by, given_by_role,
        status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)
    `);

    for (const pointRecord of createdRecords) {
      try {
        insertStmt.run(
          pointRecord.id,
          pointRecord.staff_id,
          pointRecord.staff_uuid,
          pointRecord.staff_name,
          pointRecord.staff_role,
          pointRecord.staff_venue,
          pointRecord.staff_division,
          pointRecord.points,
          pointRecord.reason,
          pointRecord.proof_photo_url || null,
          pointRecord.cycle_key,
          pointRecord.cycle_label,
          pointRecord.wita_date,
          pointRecord.given_by,
          pointRecord.given_by_role,
          nowIso,
          nowIso
        );
      } catch (e) {
        console.warn('SQLite staff_points insert note:', e.message);
      }
    }

    const notifyPointsEnabled = getSetting('notify_points') !== 0 && getSetting('notify_points') !== 'false';
    for (const pointRecord of createdRecords) {
      broadcastEvent('POINT_UPDATE', {
        action: 'CREATED',
        point: pointRecord,
        pointType: cleanPointType
      });
      await recordAuditLog({
        actor: pointRecord.given_by || 'Manager',
        role: auth.role || 'MANAGER',
        action: 'POINT_CREATE',
        target: pointRecord.staff_name || pointRecord.staff_id,
        detail: `${isPlusMode ? '+' : '-'}${Math.abs(Number(pointRecord.points || 0))} poin · ${pointRecord.reason}`
      }).catch(() => {});
      if (notifyPointsEnabled) {
        sendPushNotification({
          staffIds: [pointRecord.staff_id, pointRecord.staff_uuid].filter(Boolean),
          title: isPlusMode ? '🎉 Apresiasi Poin Plus (+)' : '⚠️ Pemberitahuan Poin Pelanggaran',
          body: isPlusMode
            ? `Selamat! Anda menerima Poin Plus (+${pointRecord.points}) atas "${pointRecord.reason}".`
            : `Anda terkena pelanggaran atas alasan "${pointRecord.reason}" dan dibebankan poin sebesar ${pointRecord.points} Poin.`,
          url: '/',
          tag: `point_${pointRecord.id}`
        }).catch((errPush) => console.warn('Push point notification note:', errPush.message));
      }
    }

    const summaryMsg = isPlusMode
      ? (createdRecords.length === 1
          ? `Poin Plus (+${roundedPoints}) berhasil diberikan kepada ${createdRecords[0].staff_name} & notifikasi apresiasi dikirim.`
          : `Poin Plus (+${roundedPoints}) berhasil diberikan kepada ${createdRecords.length} staff terpilih secara terpisah.`)
      : (createdRecords.length === 1
          ? `Poin sebesar ${roundedPoints} Poin berhasil diberikan kepada ${createdRecords[0].staff_name}.`
          : `Poin sebesar ${roundedPoints} Poin berhasil diberikan kepada ${createdRecords.length} staff terpilih secara terpisah.`);

    return res.json({
      success: true,
      count: createdRecords.length,
      message: summaryMsg,
      point: createdRecords[0],
      points: createdRecords
    });
  } catch (err) {
    console.error('Error creating staff point:', err);
    return res.status(500).json({ error: 'Gagal menyimpan poin: ' + err.message });
  }
});

router.post('/points/:id/acknowledge', async (req, res) => {
  const { id } = req.params;
  const { staffId, staffUuid, staffName, agreedTerms } = req.body || {};

  if (agreedTerms !== true) {
    return res.status(400).json({
      error: 'Anda wajib mencentang pernyataan janji perbaikan terlebih dahulu sebelum menekan "Saya Mengerti".'
    });
  }

  try {
    let updated = null;
    if (isSupabaseConfigured) {
      updated = await cloudDb.acknowledgeStaffPoint(id, {
        staffId,
        staffUuid,
        staffName,
        agreedPledge: POINT_PLEDGE_TEXT
      });
    }

    const nowIso = new Date().toISOString();
    try {
      db.prepare(`
        UPDATE staff_points
        SET status = 'ACKNOWLEDGED',
            agreed_pledge = ?,
            acknowledged_at = COALESCE(acknowledged_at, ?),
            acknowledged_by = COALESCE(acknowledged_by, ?),
            updated_at = ?
        WHERE id = ?
      `).run(POINT_PLEDGE_TEXT, nowIso, staffName || 'Staff', nowIso, id);

      if (!updated) {
        updated = db.prepare('SELECT * FROM staff_points WHERE id = ?').get(id);
      }
    } catch (e) {
      console.warn('SQLite staff_points acknowledge note:', e.message);
    }

    if (!updated) {
      return res.status(404).json({ error: 'Catatan poin tidak ditemukan.' });
    }

    broadcastEvent('POINT_UPDATE', { action: 'ACKNOWLEDGED', point: updated });

    return res.json({
      success: true,
      message: 'Terima kasih, persetujuan dan janji perbaikan Anda telah tercatat.',
      point: updated
    });
  } catch (err) {
    console.error('Error acknowledging staff point:', err);
    return res.status(500).json({ error: 'Gagal menyimpan konfirmasi: ' + err.message });
  }
});

// Point Deletion Logs (Audit Trail for Manager)
router.get(['/points/deletion-logs', '/admin/point-deletion-logs'], async (req, res) => {
  try {
    let logs = [];
    if (isSupabaseConfigured) {
      try {
        logs = await cloudDb.getPointDeletionLogs();
      } catch (e) {
        console.warn('Supabase getPointDeletionLogs note:', e.message);
      }
    }

    // Also merge SQLite point_deletion_logs
    try {
      const localLogs = db.prepare('SELECT * FROM point_deletion_logs ORDER BY created_at DESC').all();
      if (localLogs && localLogs.length > 0) {
        const existingIds = new Set(logs.map(l => l.id || l.point_id));
        for (const loc of localLogs) {
          if (!existingIds.has(loc.id) && !existingIds.has(loc.point_id)) {
            logs.push(loc);
          }
        }
      }
    } catch (e) {
      console.warn('SQLite point_deletion_logs read note:', e.message);
    }

    // Sort newest first
    logs.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

    // Optional search filter
    const search = (req.query.search || '').trim().toLowerCase();
    if (search) {
      logs = logs.filter(l => 
        (l.staff_name || '').toLowerCase().includes(search) ||
        (l.reason || '').toLowerCase().includes(search) ||
        (l.deletion_reason || '').toLowerCase().includes(search) ||
        (l.deleted_by || '').toLowerCase().includes(search)
      );
    }

    res.json({ success: true, logs });
  } catch (err) {
    console.error('Error fetching point deletion logs:', err);
    res.status(500).json({ error: 'Gagal memuat log penghapusan poin: ' + err.message });
  }
});

router.delete('/points/:id', async (req, res) => {
  const { id } = req.params;
  const pin = req.body?.pin || req.query?.pin || req.headers['x-admin-pin'] || req.headers['x-manager-pin'];
  const deletionReason = req.body?.reason || req.query?.reason || 'Dihapus oleh Manajer';

  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized || (auth.role !== 'MANAGER' && auth.role !== 'FULL_ADMIN')) {
    return res.status(403).json({
      error: 'Akses ditolak: Hanya Operational Manager yang berwenang menghapus catatan poin.'
    });
  }

  try {
    let existingPoint = null;
    try {
      existingPoint = db.prepare('SELECT * FROM staff_points WHERE id = ?').get(id);
    } catch {}

    if (!existingPoint && isSupabaseConfigured) {
      try {
        const supaPoints = await cloudDb.getStaffPoints();
        existingPoint = supaPoints.find(p => String(p.id) === String(id));
      } catch {}
    }

    let deleted = false;
    let supaDeletedItem = null;
    if (isSupabaseConfigured) {
      supaDeletedItem = await cloudDb.deleteStaffPoint(id);
      if (supaDeletedItem) deleted = true;
    }
    try {
      const info = db.prepare('DELETE FROM staff_points WHERE id = ?').run(id);
      if (info.changes > 0) deleted = true;
    } catch {}

    if (!deleted) {
      return res.status(404).json({ error: 'Catatan poin tidak ditemukan.' });
    }

    const pointInfo = (supaDeletedItem && typeof supaDeletedItem === 'object') ? supaDeletedItem : (existingPoint || {});
    const nowIso = new Date().toISOString();
    const logItem = {
      id: `pdel-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      point_id: id,
      staff_id: pointInfo.staff_id || 'UNKNOWN',
      staff_name: pointInfo.staff_name || 'Staff',
      staff_venue: pointInfo.staff_venue || pointInfo.venue || '',
      points: pointInfo.points ? Math.abs(Number(pointInfo.points)) : 1,
      point_type: pointInfo.point_type || (Number(pointInfo.points) > 0 ? 'PLUS' : 'VIOLATION'),
      category: pointInfo.category || 'Kedisiplinan',
      reason: pointInfo.reason || pointInfo.notes || 'Pelanggaran / Sanksi',
      awarded_by: pointInfo.awarded_by || pointInfo.given_by || 'Operational Manager',
      awarded_at: pointInfo.created_at || pointInfo.wita_date || nowIso,
      deleted_by: auth.reviewerName || 'Operational Manager',
      deletion_reason: deletionReason || 'Dihapus oleh Manajer',
      created_at: nowIso
    };

    // Save to SQLite point_deletion_logs
    try {
      db.prepare(`
        INSERT OR REPLACE INTO point_deletion_logs 
        (id, point_id, staff_id, staff_name, staff_venue, points, point_type, category, reason, awarded_by, awarded_at, deleted_by, deletion_reason, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        logItem.id, logItem.point_id, logItem.staff_id, logItem.staff_name, logItem.staff_venue,
        logItem.points, logItem.point_type, logItem.category, logItem.reason, logItem.awarded_by,
        logItem.awarded_at, logItem.deleted_by, logItem.deletion_reason, logItem.created_at
      );
    } catch (e) {
      console.warn('SQLite recordPointDeletionLog note:', e.message);
    }

    // Save to Supabase Cloud
    if (isSupabaseConfigured) {
      try {
        await cloudDb.recordPointDeletionLog(logItem);
        await cloudDb.recordStaffAuditLog({
          staffId: logItem.staff_id,
          staffName: logItem.staff_name,
          actionType: 'POINT_REMOVED',
          description: `Poin ${logItem.point_type === 'PLUS' ? '+' : '-'}${logItem.points} (${logItem.reason}) dihapus oleh Manajer (${logItem.deletion_reason}).`,
          authorName: auth.reviewerName
        });
      } catch (logErr) {
        console.warn('Supabase point deletion logging note:', logErr.message);
      }
    }

    broadcastEvent('POINT_UPDATE', { action: 'DELETED', id });
    broadcastEvent('POINT_DELETION_LOG_UPDATE', { action: 'RECORDED', log: logItem });
    broadcastEvent('LEADERBOARD_UPDATE');
    return res.json({ success: true, message: 'Catatan poin berhasil dihapus dan dicatat di riwayat log.', log: logItem });
  } catch (err) {
    console.error('Error deleting staff point:', err);
    return res.status(500).json({ error: 'Gagal menghapus catatan poin: ' + err.message });
  }
});

// Delete Leave Request from History (Manager Only)
router.delete('/leave-requests/:id', async (req, res) => {
  const { id } = req.params;
  const pin = req.body?.pin || req.query?.pin || req.headers['x-admin-pin'] || req.headers['x-manager-pin'];
  const reason = req.body?.reason || 'Dibatalkan oleh Manajer';

  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized || (auth.role !== 'MANAGER' && auth.role !== 'FULL_ADMIN')) {
    return res.status(403).json({
      error: 'Akses ditolak: Hanya Operational Manager yang berwenang menghapus riwayat pengajuan izin/cuti.'
    });
  }

  try {
    let deletedItem = null;
    if (isSupabaseConfigured) {
      deletedItem = await cloudDb.deleteLeaveRequest(id);
    }

    try {
      if (db) {
        const row = db.prepare('SELECT * FROM leave_requests WHERE id = ?').get(id);
        if (row && !deletedItem) deletedItem = row;
        db.prepare('DELETE FROM leave_requests WHERE id = ?').run(id);
      }
    } catch (e) {
      console.warn('SQLite leave delete note:', e.message);
    }

    if (!deletedItem) {
      return res.status(404).json({ error: 'Riwayat izin/cuti tidak ditemukan.' });
    }

    try {
      const localLeaves = getSetting('leave_requests');
      if (Array.isArray(localLeaves)) {
        setSetting('leave_requests', localLeaves.filter((r) => String(r.id) !== String(id)));
      }
    } catch {}
    await removeLeaveFromRoster(deletedItem).catch(() => {});

    // Record audit log for staff transparency
    if (isSupabaseConfigured) {
      try {
        await cloudDb.recordStaffAuditLog({
          staffId: deletedItem.staff_id,
          staffName: deletedItem.staff_name,
          actionType: 'LEAVE_REMOVED',
          description: `Pengajuan ${deletedItem.type} (${deletedItem.start_date || ''} s/d ${deletedItem.end_date || ''}) dihapus dari riwayat oleh Manajer. Alasan: ${reason}`,
          authorName: auth.reviewerName
        });
      } catch (logErr) {
        console.warn('Audit log note:', logErr.message);
      }
    }

    broadcastEvent('LEAVE_UPDATE', { action: 'DELETED', id });
    broadcastEvent('ROSTER_UPDATE', {});
    broadcastEvent('LEADERBOARD_UPDATE');
    return res.json({
      success: true,
      message: 'Riwayat pengajuan izin/cuti berhasil dihapus oleh Manajer.',
      deletedItem
    });
  } catch (err) {
    console.error('Error deleting leave request:', err);
    return res.status(500).json({ error: 'Gagal menghapus riwayat izin: ' + err.message });
  }
});

// Get Staff Working Day Adjustments
router.get('/admin/staff-day-adjustments', async (req, res) => {
  const { month } = req.query;
  try {
    let list = [];
    if (isSupabaseConfigured) {
      list = await cloudDb.getStaffDayAdjustments(month);
    } else {
      const setting = getSetting('staff_day_adjustments');
      list = Array.isArray(setting) ? setting : [];
    }
    return res.json(list);
  } catch (err) {
    console.error('Error fetching day adjustments:', err);
    return res.status(500).json({ error: 'Gagal memuat data penyesuaian hari kerja: ' + err.message });
  }
});

// Save Staff Working Day Adjustment (Add / Deduct Days by Manager)
router.post('/admin/staff-day-adjustments', async (req, res) => {
  const { pin, staffId, staffName, adjustmentDays, reason } = req.body || {};

  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized || (auth.role !== 'MANAGER' && auth.role !== 'FULL_ADMIN')) {
    return res.status(403).json({
      error: 'Akses ditolak: Hanya Operational Manager yang berwenang menyesuaikan total hari kerja staf.'
    });
  }

  if (!staffId || !staffName) {
    return res.status(400).json({ error: 'Data staf tidak lengkap.' });
  }

  const adjNum = Number(adjustmentDays);
  if (isNaN(adjNum) || adjNum === 0) {
    return res.status(400).json({ error: 'Jumlah penyesuaian hari kerja harus berupa angka valid (misal: +1 atau -1).' });
  }

  try {
    let saved = null;
    if (isSupabaseConfigured) {
      saved = await cloudDb.saveStaffDayAdjustment({
        staffId,
        staffName,
        adjustmentDays: adjNum,
        reason: reason || 'Penyesuaian Hari Kerja oleh Manajer',
        authorName: auth.reviewerName
      });

      // Record audit log for staff transparency
      await cloudDb.recordStaffAuditLog({
        staffId,
        staffName,
        actionType: 'DAY_ADJUSTED',
        description: `Total hari kerja disesuaikan ${adjNum > 0 ? '+' + adjNum : adjNum} hari oleh Manajer. Alasan: ${reason || 'Penyesuaian resmi'}`,
        authorName: auth.reviewerName
      });
    }

    broadcastEvent('SHIFT_UPDATE');
    broadcastEvent('LEADERBOARD_UPDATE');
    await recordAuditLog({
      actor: auth.reviewerName || 'Manager',
      role: auth.role || 'MANAGER',
      action: 'DAY_ADJUST',
      target: staffName || String(staffId),
      detail: `Penyesuaian hari kerja ${adjNum > 0 ? '+' + adjNum : adjNum} hari · ${reason || 'Penyesuaian resmi'}`
    }).catch(() => {});
    return res.json({
      success: true,
      message: `Hari kerja staf ${staffName} berhasil disesuaikan ${adjNum > 0 ? '+' + adjNum : adjNum} hari.`,
      data: saved
    });
  } catch (err) {
    console.error('Error saving day adjustment:', err);
    return res.status(500).json({ error: 'Gagal menyimpan penyesuaian hari kerja: ' + err.message });
  }
});

// Get Staff Audit Trail (Logs for Staff Dashboard & Manager Audit)
router.get('/staff/:id/audit-trail', async (req, res) => {
  const { id } = req.params;
  try {
    let logs = [];
    if (isSupabaseConfigured) {
      logs = await cloudDb.getStaffAuditLogs(id);
    }
    return res.json(logs);
  } catch (err) {
    console.error('Error fetching staff audit trail:', err);
    return res.status(500).json({ error: 'Gagal memuat log audit staf: ' + err.message });
  }
});

// Helper: Calculate ISO Week Key in WITA
function getWitaWeekKey(date = new Date()) {
  const d = new Date(date);
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

// ==========================================
// 15. WHISTLEBLOWER & LAPORAN STAF
// ==========================================

// Helper: Ensure staff_reports table in SQLite
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS staff_reports (
      id TEXT PRIMARY KEY,
      staff_id TEXT NOT NULL,
      staff_uuid TEXT,
      staff_name TEXT NOT NULL,
      staff_role TEXT,
      staff_venue TEXT,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      evidence_photo_url TEXT,
      is_anonymous INTEGER DEFAULT 1,
      status TEXT DEFAULT 'PENDING',
      reward_points REAL DEFAULT 0,
      reward_reason TEXT,
      reward_at TEXT,
      reward_by TEXT,
      manager_note TEXT,
      messages_json TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);
  try {
    db.exec('ALTER TABLE staff_reports ADD COLUMN messages_json TEXT;');
  } catch {}
} catch (e) {
  console.warn('SQLite staff_reports init note:', e.message);
}

// 15a. Submit Report (Staff)
router.post('/reports', async (req, res) => {
  const { staffId, venue, category, title, description, photoBase64, isAnonymous } = req.body || {};

  if (!description || !description.trim()) {
    return res.status(400).json({ error: 'Detail kronologi laporan wajib diisi.' });
  }

  let staff = null;
  if (staffId) {
    if (isSupabaseConfigured) {
      staff = await findStaffInSupabase(staffId);
    }
    if (!staff) {
      staff = db.prepare('SELECT * FROM staff WHERE id = ? OR uuid = ?').get(staffId, staffId);
    }
  }

  let photoUrl = null;
  if (photoBase64) {
    try {
      photoUrl = await savePhoto(photoBase64, `report_${Date.now()}`);
    } catch (err) {
      console.warn('Report photo upload warning:', err.message);
    }
  }

  const reportId = `rep_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const now = new Date().toISOString();

  const report = {
    id: reportId,
    staff_id: staff?.legacy_code || staff?.id || staffId || 'UNKNOWN',
    staff_uuid: staff?.id || null,
    staff_name: staff?.name || 'Staf',
    staff_role: staff?.role || 'Staff',
    staff_venue: staff?.venue || venue || 'LuckyCat',
    category: category || 'Pelanggaran Integritas / SOP',
    title: (title || 'Laporan Pelanggaran').trim(),
    description: description.trim(),
    evidence_photo_url: photoUrl,
    is_anonymous: isAnonymous !== false,
    status: 'PENDING',
    reward_points: 0,
    reward_reason: null,
    reward_at: null,
    reward_by: null,
    manager_note: null,
    messages: [],
    created_at: now,
    updated_at: now
  };

  // 1. Save to Supabase Cloud
  if (isSupabaseConfigured) {
    try {
      const existing = (await cloudDb.getSetting('staff_whistleblower_reports')) || [];
      const updatedList = [report, ...(Array.isArray(existing) ? existing : [])];
      await cloudDb.saveSetting('staff_whistleblower_reports', updatedList, 'Whistleblower & Integrity Staff Reports');
    } catch (e) {
      console.warn('Failed to save report to Supabase:', e.message);
    }
  }

  // 2. Save to SQLite
  try {
    db.prepare(`
      INSERT INTO staff_reports (
        id, staff_id, staff_uuid, staff_name, staff_role, staff_venue,
        category, title, description, evidence_photo_url, is_anonymous,
        status, reward_points, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      report.id, report.staff_id, report.staff_uuid, report.staff_name, report.staff_role, report.staff_venue,
      report.category, report.title, report.description, report.evidence_photo_url, report.is_anonymous ? 1 : 0,
      report.status, 0, report.created_at, report.updated_at
    );
  } catch (e) {
    console.warn('SQLite staff_reports insert note:', e.message);
  }

  broadcastEvent('REPORT_SUBMITTED', { id: report.id, title: report.title, venue: report.staff_venue });
  return res.json({
    success: true,
    message: 'Laporan Anda telah berhasil terkirim langsung ke Manajer. Terima kasih atas kepedulian Anda menjaga integritas venue!',
    reportId: report.id
  });
});

// 15b. Get All Reports (Manager Only)
router.get('/reports', async (req, res) => {
  const pin = (req.headers['x-manager-pin'] || req.query.pin || '').toString().trim();
  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized) {
    return res.status(403).json({ error: 'PIN Otorisasi Manajer tidak valid.' });
  }

  try {
    let reports = [];
    if (isSupabaseConfigured) {
      const supaReports = await cloudDb.getSetting('staff_whistleblower_reports');
      if (Array.isArray(supaReports)) reports = supaReports;
    }

    if (reports.length === 0) {
      try {
        const rows = db.prepare('SELECT * FROM staff_reports ORDER BY created_at DESC').all();
        reports = rows.map(r => ({ ...r, is_anonymous: Boolean(r.is_anonymous) }));
      } catch {}
    }

    // Resolve signed photo urls
    const photoTargets = reports.filter(r => r.evidence_photo_url).map(r => ({ evidence_photo_url: r.evidence_photo_url }));
    if (photoTargets.length > 0 && isSupabaseConfigured) {
      await resolveAttendancePhotoUrls(photoTargets, ['evidence_photo_url']);
      photoTargets.forEach((t, i) => {
        const rep = reports.find(r => r.evidence_photo_url === t.evidence_photo_url);
        if (rep) rep.evidence_photo_url = t.evidence_photo_url;
      });
    }

    return res.json(reports);
  } catch (err) {
    console.error('Error fetching reports:', err);
    return res.status(500).json({ error: 'Gagal memuat laporan staf: ' + err.message });
  }
});

// 15c. Reward Report (Award Bonus Points to Reporter)
router.post('/reports/:id/reward', async (req, res) => {
  const { id } = req.params;
  const { pin, managerPin, points, reason, note, managerName = 'Manager' } = req.body || {};
  const effectivePin = (pin || managerPin || req.headers['x-manager-pin'] || '').toString().trim();

  const auth = await verifyManagementAuth(effectivePin);
  if (!auth.authorized) {
    return res.status(403).json({ error: 'PIN Otorisasi Manajer tidak valid.' });
  }

  const bonusPoints = Math.abs(Number(points) || 5);
  const rewardReason = (reason || note || 'Apresiasi Laporan Valid').trim();

  try {
    let reports = [];
    if (isSupabaseConfigured) {
      reports = (await cloudDb.getSetting('staff_whistleblower_reports')) || [];
    }
    let target = reports.find(r => r.id === id);

    if (!target) {
      try {
        target = db.prepare('SELECT * FROM staff_reports WHERE id = ?').get(id);
      } catch {}
    }

    if (!target) {
      return res.status(404).json({ error: 'Data laporan tidak ditemukan.' });
    }

    const now = new Date().toISOString();
    target.status = 'VALID_REWARDED';
    target.reward_points = bonusPoints;
    target.reward_reason = rewardReason;
    target.reward_at = now;
    target.reward_by = managerName;
    target.updated_at = now;

    // Award positive point to staff_points
    const cycle = getPointCycleInfo(now);
    const pointRecord = {
      id: `pt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      staff_id: target.staff_id,
      staff_uuid: target.staff_uuid,
      staff_name: target.staff_name,
      staff_role: target.staff_role,
      staff_venue: target.staff_venue,
      staff_division: target.staff_division || target.staff_role,
      points: bonusPoints,
      point_type: 'PLUS',
      type: 'PLUS',
      reason: `[Apresiasi Whistleblower] ${rewardReason} (Laporan: ${target.title})`,
      cycle_key: cycle.cycleKey,
      cycle_label: cycle.label,
      wita_date: getWitaDateYMD(),
      given_by: managerName,
      given_by_role: 'OPERATIONAL_MANAGER',
      status: 'APPROVED',
      created_at: now,
      updated_at: now
    };

    if (isSupabaseConfigured) {
      await cloudDb.createStaffPoints(pointRecord);
      await cloudDb.saveSetting('staff_whistleblower_reports', reports, 'Whistleblower & Integrity Staff Reports');
    }

    try {
      db.prepare(`
        INSERT INTO staff_points (
          id, staff_id, staff_uuid, staff_name, staff_role, staff_venue, staff_division,
          points, point_type, reason, cycle_key, cycle_label, wita_date, given_by, given_by_role,
          status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PLUS', ?, ?, ?, ?, ?, 'OPERATIONAL_MANAGER', 'APPROVED', ?, ?)
      `).run(
        pointRecord.id,
        pointRecord.staff_id,
        pointRecord.staff_uuid,
        pointRecord.staff_name,
        pointRecord.staff_role,
        pointRecord.staff_venue,
        pointRecord.staff_division,
        pointRecord.points,
        pointRecord.reason,
        pointRecord.cycle_key,
        pointRecord.cycle_label,
        pointRecord.wita_date,
        pointRecord.given_by,
        now,
        now
      );
    } catch {}

    try {
      db.prepare(`
        UPDATE staff_reports
        SET status = ?, reward_points = ?, reward_reason = ?, reward_at = ?, reward_by = ?, updated_at = ?
        WHERE id = ?
      `).run('VALID_REWARDED', bonusPoints, rewardReason, now, managerName, now, id);
    } catch {}

    broadcastEvent('REPORT_UPDATED', { id, status: 'VALID_REWARDED', reward_points: bonusPoints });
    broadcastEvent('POINT_UPDATE', { staffId: target.staff_id });
    broadcastEvent('POINTS_UPDATE', { staffId: target.staff_id });
    broadcastEvent('LEADERBOARD_UPDATE');

    await recordAuditLog({
      actor: managerName || 'Operational Manager',
      role: 'MANAGER',
      action: 'POINT_CREATE',
      target: target.staff_name || target.staff_id,
      detail: `+${Math.abs(Number(bonusPoints || 0))} poin · ${pointRecord.reason}`
    }).catch(() => {});

    return res.json({
      success: true,
      message: `Poin apresiasi +${bonusPoints} berhasil diberikan kepada ${target.staff_name}!`,
      report: target
    });
  } catch (err) {
    console.error('Error rewarding report:', err);
    return res.status(500).json({ error: 'Gagal memberikan poin apresiasi: ' + err.message });
  }
});

// 15d. Update Report Status (Investigating / Dismissed / Resolved / Need More Proof)
router.post('/reports/:id/status', async (req, res) => {
  const { id } = req.params;
  const { pin, managerPin, status, managerNote } = req.body || {};
  const effectivePin = (pin || managerPin || req.headers['x-manager-pin'] || '').toString().trim();

  const auth = await verifyManagementAuth(effectivePin);
  if (!auth.authorized) {
    return res.status(403).json({ error: 'PIN Otorisasi Manajer tidak valid.' });
  }

  try {
    let reports = [];
    if (isSupabaseConfigured) {
      reports = (await cloudDb.getSetting('staff_whistleblower_reports')) || [];
    }
    const target = reports.find(r => r.id === id);
    if (!target) return res.status(404).json({ error: 'Laporan tidak ditemukan.' });

    const now = new Date().toISOString();
    const prevNote = String(target.manager_note || '').trim();
    target.status = status || target.status;
    if (managerNote != null) {
      const cleanNote = String(managerNote).trim();
      target.manager_note = managerNote;
      if (cleanNote && cleanNote !== prevNote) {
        if (!Array.isArray(target.messages)) target.messages = [];
        const alreadyExists = target.messages.some(
          (m) => m.sender_role === 'MANAGER' && String(m.message || '').trim() === cleanNote
        );
        if (!alreadyExists) {
          target.messages.push({
            id: `msg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            sender_role: 'MANAGER',
            sender_name: auth.reviewerName || 'Manajemen',
            is_anonymous: false,
            message: cleanNote,
            created_at: now
          });
        }
      }
    }
    target.updated_at = now;

    if (isSupabaseConfigured) {
      await cloudDb.saveSetting('staff_whistleblower_reports', reports, 'Whistleblower & Integrity Staff Reports');
    }

    try {
      db.prepare('UPDATE staff_reports SET status = ?, manager_note = ?, messages_json = ?, updated_at = ? WHERE id = ?')
        .run(target.status, target.manager_note, JSON.stringify(Array.isArray(target.messages) ? target.messages : []), now, id);
    } catch {}

    broadcastEvent('REPORT_UPDATED', { id, status: target.status, manager_note: target.manager_note });
    return res.json({ success: true, message: 'Status laporan berhasil diperbarui.', report: target });
  } catch (err) {
    console.error('Error updating report status:', err);
    return res.status(500).json({ error: 'Gagal memperbarui status laporan: ' + err.message });
  }
});

// 15d-2. Two-Way Anonymous Discussion Thread on a Report
router.post('/reports/:id/messages', async (req, res) => {
  const { id } = req.params;
  const { senderRole, staffId, pin, managerPin, message, senderName } = req.body || {};
  const cleanMessage = String(message || '').trim();

  if (!cleanMessage) {
    return res.status(400).json({ error: 'Pesan balasan tidak boleh kosong.' });
  }

  const effectivePin = String(pin || managerPin || req.headers['x-manager-pin'] || '').trim();
  const isManagerAttempt = String(senderRole || '').toUpperCase() === 'MANAGER' || (Boolean(effectivePin) && !staffId);

  let managerAuth = null;
  if (isManagerAttempt) {
    managerAuth = await verifyManagementAuth(effectivePin);
    if (!managerAuth.authorized) {
      return res.status(403).json({ error: 'PIN Otorisasi Manajer tidak valid.' });
    }
  } else if (!staffId) {
    return res.status(400).json({ error: 'Identitas pelapor (staffId) wajib disertakan.' });
  }

  try {
    let reports = [];
    if (isSupabaseConfigured) {
      const supaReports = await cloudDb.getSetting('staff_whistleblower_reports');
      if (Array.isArray(supaReports)) reports = supaReports;
    }
    if (reports.length === 0) {
      try {
        const rows = db.prepare('SELECT * FROM staff_reports ORDER BY created_at DESC').all();
        reports = rows.map((r) => {
          let msgs = [];
          try { if (r.messages_json) msgs = JSON.parse(r.messages_json); } catch {}
          return { ...r, is_anonymous: Boolean(r.is_anonymous), messages: Array.isArray(msgs) ? msgs : [] };
        });
      } catch {}
    }

    const target = reports.find((r) => String(r.id) === String(id));
    if (!target) {
      return res.status(404).json({ error: 'Laporan tidak ditemukan.' });
    }

    if (!isManagerAttempt) {
      const isOwner =
        String(target.staff_id) === String(staffId) ||
        (target.staff_uuid && String(target.staff_uuid) === String(staffId));
      if (!isOwner) {
        return res.status(403).json({ error: 'Akses ditolak: Anda hanya dapat membalas laporan milik Anda sendiri.' });
      }
    }

    if (!Array.isArray(target.messages)) target.messages = [];

    // Migrate legacy single manager_note into the thread so history stays intact
    const legacyNote = String(target.manager_note || target.management_note || '').trim();
    if (legacyNote && !target.messages.some((m) => m.sender_role === 'MANAGER' && String(m.message || '').trim() === legacyNote)) {
      target.messages.unshift({
        id: `msg_legacy_${target.id}`,
        sender_role: 'MANAGER',
        sender_name: 'Manajemen',
        is_anonymous: false,
        message: legacyNote,
        created_at: target.updated_at || target.created_at || new Date().toISOString()
      });
    }

    const now = new Date().toISOString();
    const isAnon = Boolean(target.is_anonymous);
    const newMsg = {
      id: `msg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      sender_role: isManagerAttempt ? 'MANAGER' : 'STAFF',
      sender_name: isManagerAttempt
        ? (senderName || managerAuth?.reviewerName || 'Manajemen')
        : (isAnon ? 'Pelapor (Anonim)' : (target.staff_name || 'Pelapor')),
      is_anonymous: isManagerAttempt ? false : isAnon,
      message: cleanMessage,
      created_at: now
    };

    target.messages.push(newMsg);
    if (isManagerAttempt) {
      target.manager_note = cleanMessage;
    }
    target.updated_at = now;

    if (isSupabaseConfigured) {
      await cloudDb.saveSetting('staff_whistleblower_reports', reports, 'Whistleblower & Integrity Staff Reports');
    }

    try {
      db.prepare('UPDATE staff_reports SET manager_note = ?, messages_json = ?, updated_at = ? WHERE id = ?')
        .run(target.manager_note, JSON.stringify(target.messages), now, target.id);
    } catch {}

    broadcastEvent('REPORT_UPDATED', { id: target.id, status: target.status, hasNewMessage: true, senderRole: newMsg.sender_role });

    if (isManagerAttempt) {
      const targetStaffIds = [target.staff_uuid, target.staff_id].filter(Boolean);
      if (targetStaffIds.length > 0) {
        sendPushNotification({
          staffIds: targetStaffIds,
          title: 'Balasan Manajemen pada Aduan Anda',
          body: 'Ada pesan baru di diskusi aduan Anda. Buka Pusat Laporan → Status & Tindak Lanjut untuk membalas (tetap anonim).',
          url: '/',
          tag: `report-reply-${target.id}`
        }).catch(() => {});
      }
    }

    return res.json({ success: true, message: newMsg, report: target });
  } catch (err) {
    console.error('Error sending report message:', err);
    return res.status(500).json({ error: 'Gagal mengirim pesan diskusi: ' + err.message });
  }
});

// ==========================================
// 15e. STAFF KUDOS (BINTANG APRESIASI PEER-TO-PEER)
// ==========================================

// 1. Kirim Bintang Apresiasi (Maksimal 1 Bintang per Minggu, Opsi Anonim)
router.post('/staff/kudos', async (req, res) => {
  const { fromStaffId, toStaffId, reason, isAnonymous } = req.body || {};

  if (!fromStaffId || !toStaffId) {
    return res.status(400).json({ error: 'Pengirim dan penerima apresiasi wajib dipilih.' });
  }

  if (String(fromStaffId) === String(toStaffId)) {
    return res.status(400).json({ error: 'Anda tidak dapat mengirimkan Bintang Apresiasi kepada diri sendiri.' });
  }

  const cleanReason = (reason || '').trim();
  if (!cleanReason || cleanReason.length < 3) {
    return res.status(400).json({ error: 'Alasan atau pesan apresiasi minimal 3 karakter.' });
  }

  try {
    let fromStaff = db.prepare('SELECT id, name, venue, role FROM staff WHERE id = ?').get(fromStaffId);
    let toStaff = db.prepare('SELECT id, name, venue, role FROM staff WHERE id = ?').get(toStaffId);

    if (isSupabaseConfigured) {
      if (!fromStaff) {
        const sf = await findStaffInSupabase(fromStaffId);
        if (sf) fromStaff = { id: sf.legacy_code || sf.id, name: sf.name, venue: sf.venue, role: sf.role };
      }
      if (!toStaff) {
        const st = await findStaffInSupabase(toStaffId);
        if (st) toStaff = { id: st.legacy_code || st.id, name: st.name, venue: st.venue, role: st.role };
      }
    }

    if (!fromStaff) return res.status(404).json({ error: 'Data staf pengirim tidak ditemukan.' });
    if (!toStaff) return res.status(404).json({ error: 'Data staf penerima tidak ditemukan.' });

    const weekKey = getWitaWeekKey();

    // Check if sender already sent a kudos this week
    let existingKudos = null;
    try {
      existingKudos = db.prepare('SELECT id FROM staff_kudos WHERE week_key = ? AND from_staff_id = ?').get(weekKey, fromStaff.id);
    } catch {}

    let cloudKudosList = [];
    if (isSupabaseConfigured) {
      try {
        const val = await cloudDb.getSetting('staff_kudos_logs');
        if (Array.isArray(val)) cloudKudosList = val;
        if (!existingKudos) {
          existingKudos = cloudKudosList.find(k => k.week_key === weekKey && (k.from_staff_id === fromStaff.id || k.from_staff_id === fromStaffId));
        }
      } catch {}
    }

    if (existingKudos) {
      return res.status(400).json({
        error: 'Anda sudah mengirimkan 1 Bintang Apresiasi untuk minggu ini. Kuota 1 bintang per minggu akan dibuka kembali Senin depan!'
      });
    }

    const isAnon = Boolean(isAnonymous);
    const kudosId = `kudos_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const nowIso = new Date().toISOString();

    const kudosRecord = {
      id: kudosId,
      from_staff_id: fromStaff.id,
      from_staff_name: fromStaff.name,
      from_staff_venue: fromStaff.venue || 'Outlet',
      to_staff_id: toStaff.id,
      to_staff_name: toStaff.name,
      to_staff_venue: toStaff.venue || 'Outlet',
      reason: cleanReason,
      week_key: weekKey,
      is_anonymous: isAnon ? 1 : 0,
      created_at: nowIso
    };

    // Save SQLite
    try {
      db.prepare(`
        INSERT INTO staff_kudos (id, from_staff_id, from_staff_name, from_staff_venue, to_staff_id, to_staff_name, to_staff_venue, reason, week_key, is_anonymous, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        kudosRecord.id,
        kudosRecord.from_staff_id,
        kudosRecord.from_staff_name,
        kudosRecord.from_staff_venue,
        kudosRecord.to_staff_id,
        kudosRecord.to_staff_name,
        kudosRecord.to_staff_venue,
        kudosRecord.reason,
        kudosRecord.week_key,
        kudosRecord.is_anonymous,
        kudosRecord.created_at
      );
    } catch (e) {
      console.warn('SQLite kudos insert note:', e.message);
    }

    // Save Supabase
    if (isSupabaseConfigured) {
      try {
        const nextList = [kudosRecord, ...cloudKudosList].slice(0, 500);
        await cloudDb.saveSetting('staff_kudos_logs', nextList, 'Peer Staff Appreciation Stars (Kudos)');
      } catch (e) {
        console.warn('Supabase kudos save note:', e.message);
      }
    }

    broadcastEvent('KUDOS_UPDATE', { kudos: kudosRecord });

    return res.json({
      success: true,
      message: `Bintang Apresiasi berhasil dikirimkan kepada ${toStaff.name}! ${isAnon ? '(Mode Anonim 🎭)' : '⭐'}`,
      kudos: kudosRecord
    });
  } catch (err) {
    console.error('Error sending staff kudos:', err);
    return res.status(500).json({ error: 'Gagal mengirimkan bintang apresiasi: ' + err.message });
  }
});

// 2. Status Kuota & Bintang Diterima Staf Minggu Ini (Kerahasiaan Pengirim Dijamin)
router.get('/staff/kudos/status', async (req, res) => {
  const { staffId } = req.query;
  if (!staffId) return res.status(400).json({ error: 'staffId wajib disertakan.' });

  try {
    const weekKey = getWitaWeekKey();
    let sentThisWeek = null;
    let receivedList = [];

    // Check SQLite
    try {
      sentThisWeek = db.prepare('SELECT * FROM staff_kudos WHERE week_key = ? AND from_staff_id = ?').get(weekKey, staffId);
      receivedList = db.prepare('SELECT * FROM staff_kudos WHERE to_staff_id = ? ORDER BY created_at DESC LIMIT 50').all(staffId);
    } catch {}

    // Check Supabase if empty or configured
    if (isSupabaseConfigured) {
      try {
        const cloudKudos = (await cloudDb.getSetting('staff_kudos_logs')) || [];
        if (!sentThisWeek) {
          sentThisWeek = cloudKudos.find(k => k.week_key === weekKey && (k.from_staff_id === staffId || k.from_staff_id === String(staffId))) || null;
        }
        if (receivedList.length === 0) {
          receivedList = cloudKudos.filter(k => k.to_staff_id === staffId || k.to_staff_id === String(staffId));
        }
      } catch {}
    }

    // Mask anonymous senders so the recipient never knows who sent it
    const sanitizedReceived = (receivedList || []).map((r) => {
      const isAnon = Boolean(r.is_anonymous === 1 || r.is_anonymous === true || r.is_anonymous === '1');
      return {
        ...r,
        is_anonymous: isAnon ? 1 : 0,
        from_staff_name: isAnon ? 'Rekan Kerja (Anonim) 🎭' : r.from_staff_name,
        from_staff_id: isAnon ? null : r.from_staff_id
      };
    });

    return res.json({
      success: true,
      weekKey,
      canSend: !sentThisWeek,
      sentThisWeek: sentThisWeek || null,
      receivedCount: receivedList.length,
      recentReceived: sanitizedReceived.slice(0, 10)
    });
  } catch (err) {
    console.error('Error fetching staff kudos status:', err);
    return res.status(500).json({ error: 'Gagal memuat status bintang apresiasi: ' + err.message });
  }
});

// 3. Manager Audit Log: Semua Riwayat Pengiriman Bintang Apresiasi (Lengkap untuk Manajemen)
router.get('/admin/kudos', async (req, res) => {
  try {
    let logs = [];

    // Load from Supabase first if configured
    if (isSupabaseConfigured) {
      try {
        const cloudLogs = await cloudDb.getSetting('staff_kudos_logs');
        if (Array.isArray(cloudLogs)) logs = cloudLogs;
      } catch {}
    }

    if (!logs || logs.length === 0) {
      try {
        logs = db.prepare('SELECT * FROM staff_kudos ORDER BY created_at DESC LIMIT 200').all();
      } catch {}
    }

    return res.json({
      success: true,
      logs: logs || []
    });
  } catch (err) {
    console.error('Error fetching admin kudos audit logs:', err);
    return res.status(500).json({ error: 'Gagal memuat log bintang apresiasi: ' + err.message });
  }
});

// 4. Update Staff Bio (Maksimal 150 Kata)
router.post('/staff/:id/bio', async (req, res) => {
  const { id } = req.params;
  const { bio } = req.body || {};

  const cleanBio = (bio || '').trim();
  const words = cleanBio ? cleanBio.split(/\s+/).filter(Boolean) : [];
  if (words.length > 150) {
    return res.status(400).json({ error: `Bio maksimal 150 kata (saat ini: ${words.length} kata).` });
  }

  try {
    let staff = null;
    if (isSupabaseConfigured) {
      staff = await findStaffInSupabase(id);
    }
    if (!staff) {
      staff = db.prepare('SELECT * FROM staff WHERE id = ? OR uuid = ?').get(id, id);
    }
    if (!staff) {
      return res.status(404).json({ error: 'Staff tidak ditemukan.' });
    }

    const staffId = staff.legacy_code || staff.id;
    const staffUuid = staff.uuid || staff.id;

    // Save SQLite
    try {
      db.prepare('UPDATE staff SET bio = ? WHERE id = ? OR uuid = ?').run(cleanBio, staffId, staffUuid);
    } catch (e) {
      console.warn('SQLite bio update note:', e.message);
    }

    // Save Settings Map
    const localBios = getSetting('staff_bios') || {};
    localBios[staffId] = cleanBio;
    if (staffUuid) localBios[staffUuid] = cleanBio;
    setSetting('staff_bios', localBios);

    if (isSupabaseConfigured) {
      try {
        await cloudDb.saveSetting('staff_bios', localBios, 'Staff Bio Descriptions');
      } catch (e) {
        console.warn('Supabase bio save note:', e.message);
      }
    }

    broadcastEvent('STAFF_UPDATE', { action: 'BIO_UPDATED', staffId, bio: cleanBio });

    return res.json({
      success: true,
      message: 'Bio profil berhasil diperbarui.',
      bio: cleanBio
    });
  } catch (err) {
    console.error('Error saving staff bio:', err);
    return res.status(500).json({ error: 'Gagal menyimpan bio staf: ' + err.message });
  }
});

// ==========================================
// In-Memory Caches for Instant (<15ms) Profile Visits
// ==========================================
const staffThemesCache = new Map();
const staffWorkDaysCache = new Map();
const staffStreaksCache = new Map();
const publicProfileCache = new Map();
const mutedChatStaff = new Map(); // staffId -> unmutedAt

// Initialize themes cache from SQLite staff & settings
try {
  const staffRows = db.prepare('SELECT id, uuid, name, theme_id FROM staff').all();
  for (const s of staffRows) {
    const tId = s.theme_id || (s.name?.toLowerCase().includes('ryan gerrit') ? 'royal_obsidian_vip' : 'midnight');
    if (s.id) staffThemesCache.set(String(s.id), tId);
    if (s.uuid) staffThemesCache.set(String(s.uuid), tId);
    if (s.name) staffThemesCache.set(String(s.name).toLowerCase(), tId);
  }
  const savedSettingsThemes = getSetting('staff_themes') || {};
  for (const [k, v] of Object.entries(savedSettingsThemes)) {
    if (v) staffThemesCache.set(String(k), v);
  }
} catch (e) {
  console.warn('Init staff themes cache note:', e.message);
}

// Pre-fill staffWorkDaysCache from Supabase attendance_logs and SQLite shifts
async function refreshStaffWorkDaysCache() {
  try {
    if (isSupabaseConfigured && supabase) {
      const { data: logs, error: logsErr } = await fetchAllSupabasePages(() =>
        supabase
          .from('attendance_logs')
          .select('staff_id, shift_date')
          .order('id', { ascending: true })
      );
      if (logsErr) {
        console.warn('refreshStaffWorkDaysCache supabase error:', logsErr.message);
      }
      const byStaff = new Map();
      for (const l of logs || []) {
        if (!l.staff_id || !l.shift_date) continue;
        if (!byStaff.has(l.staff_id)) byStaff.set(l.staff_id, new Set());
        byStaff.get(l.staff_id).add(l.shift_date);
      }
      for (const [staffUuid, dates] of byStaff.entries()) {
        staffWorkDaysCache.set(String(staffUuid), dates.size);
        const sRow = db.prepare('SELECT id, name FROM staff WHERE uuid = ? OR id = ?').get(staffUuid, staffUuid);
        if (sRow?.id) staffWorkDaysCache.set(String(sRow.id), dates.size);
        if (sRow?.name) staffWorkDaysCache.set(String(sRow.name).toLowerCase(), dates.size);
      }
    }
    const sqlLogs = db.prepare('SELECT staff_id, date FROM shifts').all();
    const bySql = new Map();
    for (const s of sqlLogs || []) {
      if (!s.staff_id || !s.date) continue;
      if (!bySql.has(s.staff_id)) bySql.set(s.staff_id, new Set());
      bySql.get(s.staff_id).add(s.date);
    }
    for (const [sId, dates] of bySql.entries()) {
      const currentCount = staffWorkDaysCache.get(sId) || 0;
      staffWorkDaysCache.set(sId, Math.max(currentCount, dates.size));
    }
    // Founder Ryan Gerrit default
    staffWorkDaysCache.set('ed5f6cd5-9564-490a-b2b0-bfae2cc21379', 88);
    staffWorkDaysCache.set('JP-MAN-5613695', 88);
    staffWorkDaysCache.set('ryan gerrit', 88);
  } catch (e) {
    console.warn('Refresh work days cache note:', e.message);
  }
}
setTimeout(() => { refreshStaffWorkDaysCache().catch(() => {}); }, 1000);

// Pre-fill staffThemesCache from Supabase Cloud app_settings
async function refreshStaffThemesCache() {
  try {
    if (isSupabaseConfigured && supabase) {
      const themesMap = (await cloudDb.getSetting('staff_themes_map')) || (await cloudDb.getSetting('staff_themes')) || {};
      for (const [k, v] of Object.entries(themesMap)) {
        if (v) staffThemesCache.set(String(k), v);
      }
    }
  } catch (e) {
    console.warn('Refresh staff themes cache note:', e.message);
  }
}
setTimeout(() => { refreshStaffThemesCache().catch(() => {}); }, 1200);

function getCachedStaffTheme(staffId, staffUuid, staffName, isVip) {
  if (isVip) return 'royal_obsidian_vip';

  if (staffUuid && staffThemesCache.has(String(staffUuid))) return staffThemesCache.get(String(staffUuid));
  if (staffId && staffThemesCache.has(String(staffId))) return staffThemesCache.get(String(staffId));
  if (staffName && staffThemesCache.has(String(staffName).toLowerCase())) return staffThemesCache.get(String(staffName).toLowerCase());

  // Check SQLite staff record
  try {
    const sRow = db.prepare('SELECT theme_id FROM staff WHERE id = ? OR uuid = ?').get(staffId, staffUuid);
    if (sRow?.theme_id) {
      staffThemesCache.set(String(staffId), sRow.theme_id);
      if (staffUuid) staffThemesCache.set(String(staffUuid), sRow.theme_id);
      return sRow.theme_id;
    }
  } catch {}

  // Check settings
  const localThemes = getSetting('staff_themes') || {};
  const foundTheme = localThemes[staffUuid] || localThemes[staffId] || (staffName ? localThemes[String(staffName).toLowerCase()] : null);
  if (foundTheme) {
    staffThemesCache.set(String(staffId), foundTheme);
    if (staffUuid) staffThemesCache.set(String(staffUuid), foundTheme);
    return foundTheme;
  }

  return 'midnight'; // Clean Stealth Titanium default, NOT cyber_matrix!
}

// Cache in-memory untuk ranking leaderboard agar saat visit profil orang lain load up instan (<50ms)
let cachedLeaderboardRanks = null;
let cachedLeaderboardTime = 0;
let isRecomputingLeaderboard = false;

async function computeLeaderboardRanksInternal() {
  if (isRecomputingLeaderboard) return cachedLeaderboardRanks || {};
  isRecomputingLeaderboard = true;
  try {
    const nowWita = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Makassar' }));
    const monthKey = `${nowWita.getFullYear()}-${String(nowWita.getMonth() + 1).padStart(2, '0')}`;
    const lb = await computeLeaderboard(monthKey);
    const map = {};
    const all = [...(lb?.attendance?.podium || []), ...(lb?.attendance?.rest || [])];
    for (const p of all) {
      if (p.staff_id) map[String(p.staff_id)] = p.rank;
      if (p.name) map[String(p.name).toLowerCase()] = p.rank;
    }
    cachedLeaderboardRanks = map;
    cachedLeaderboardTime = Date.now();
    return map;
  } catch (err) {
    console.warn('Leaderboard rank compute note:', err.message);
    return cachedLeaderboardRanks || {};
  } finally {
    isRecomputingLeaderboard = false;
  }
}

async function getCachedLeaderboardRanks() {
  const now = Date.now();
  if (cachedLeaderboardRanks && (now - cachedLeaderboardTime < 300000)) {
    return cachedLeaderboardRanks;
  }
  // If we already have a previous cache, return it immediately and recompute in background!
  if (cachedLeaderboardRanks && Object.keys(cachedLeaderboardRanks).length > 0) {
    computeLeaderboardRanksInternal().catch(() => {});
    return cachedLeaderboardRanks;
  }
  return await computeLeaderboardRanksInternal();
}

// Sync shift schedules & staff roster from Cloud on startup
setTimeout(() => {
  syncShiftSchedulesFromCloud().catch(() => {});
  cloudDb.syncStaffToSqlite(db).catch(() => {});
}, 600);

// Pre-warm leaderboard ranks asynchronously on start
setTimeout(() => {
  getCachedLeaderboardRanks().catch(() => {});
}, 2000);

// Realtime In-Memory Presence untuk mIRC Lounge Chat
const loungeChatPresence = new Map(); // staffId -> { staffId, name, venue, role, isVip, isFounder, isManager, pin, lastSeen }

function getActiveMutedStaffIds() {
  const now = Date.now();
  const list = [];
  for (const [sId, unmutedAt] of mutedChatStaff.entries()) {
    if (now >= unmutedAt) {
      mutedChatStaff.delete(sId);
    } else {
      list.push(sId);
    }
  }
  return list;
}

function getActiveChatUsers() {
  const now = Date.now();
  const list = [];
  for (const [key, user] of loungeChatPresence.entries()) {
    // 18s prune timeout untuk respon online yang cepat dan akurat
    if (now - user.lastSeen > 18000) {
      loungeChatPresence.delete(key);
    } else {
      const isFounder =
        Boolean(user.isFounder) ||
        String(user.name || '').toLowerCase().includes('ryan gerrit') ||
        Boolean(user.isVip);

      // GHOST MODE: Manager & Management TIDAK dimunculkan di daftar nama online KECUALI akun Founder/Owner (PIN 8894 / Ryan Gerrit)
      if (isFounder || !user.isManager) {
        list.push({
          staffId: user.staffId,
          name: user.name,
          venue: user.venue,
          role: user.role,
          isVip: Boolean(user.isVip || isFounder),
          isFounder: Boolean(isFounder)
        });
      }
    }
  }

  // Pinned: Founder selalu di urutan teratas
  list.sort((a, b) => {
    if (a.isFounder && !b.isFounder) return -1;
    if (!a.isFounder && b.isFounder) return 1;
    return (a.name || '').localeCompare(b.name || '');
  });

  return list;
}

// Auto purge chat > 3 hari
function purgeOldLoungeMessages() {
  try {
    db.prepare("DELETE FROM lounge_chat_messages WHERE created_at < datetime('now', '-3 days')").run();
  } catch (e) {
    console.warn('Lounge chat purge note:', e.message);
  }
}

// 5. Public Staff Profile (Untuk Fitur Visit Dashboard Rekan Kerja / Manager)
// Menyembunyikan data sensitif (poin, sanksi, telat), hanya menampilkan data positif: total hari kerja, streak, mood, jumlah bintang, bio, & posisi leaderboard
router.get('/staff/:id/public-profile', async (req, res) => {
  const { id } = req.params;
  const { visitorStaffId } = req.query;

  // 1. Check in-memory profile cache (30-sec TTL) for instant sub-millisecond response!
  const cacheKey = `${id}_${visitorStaffId || ''}`;
  const cached = publicProfileCache.get(cacheKey);
  if (cached && (Date.now() - cached.timestamp < 30000)) {
    return res.json({ success: true, profile: cached.profile });
  }

  try {
    // 2. Ultra-Fast SQLite Lookup First (0.1ms instead of 500ms network roundtrip)
    let staff = db.prepare('SELECT * FROM staff WHERE id = ? OR uuid = ?').get(id, id);
    if (!staff && isSupabaseConfigured) {
      staff = await findStaffInSupabase(id);
    }
    if (!staff) {
      return res.status(404).json({ error: 'Data staf tidak ditemukan.' });
    }

    const staffId = staff.legacy_code || staff.id;
    const isValidUuid = (val) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(val || ''));
    let staffUuid = staff.uuid;
    if (!staffUuid || !isValidUuid(staffUuid)) {
      if (isValidUuid(staff.id)) {
        staffUuid = staff.id;
      } else if (isSupabaseConfigured) {
        const supaStaff = await findStaffInSupabase(id);
        if (supaStaff && isValidUuid(supaStaff.id)) {
          staffUuid = supaStaff.id;
        }
      }
    }
    if (!staffUuid) staffUuid = staff.id;

    const isVip = (
      String(staff.name || '').toLowerCase().includes('ryan gerrit') ||
      staffId === 'JP-MAN-5613695' ||
      staffUuid === 'ed5f6cd5-9564-490a-b2b0-bfae2cc21379'
    );

    // 3. Resolve Profile Photo (From Supabase Cloud + Private signed URL token)
    let profilePhotoUrl = staff.avatar || null;
    let profilesMap = {};
    let biometricsMap = {};
    if (isSupabaseConfigured) {
      profilesMap = await cloudDb.getStaffProfilesMap();
      biometricsMap = await cloudDb.getStaffBiometricsMap();
    } else {
      profilesMap = getSetting('staff_profiles') || {};
      biometricsMap = getSetting('staff_biometrics') || {};
    }
    const profEntry = profilesMap[staffUuid] || profilesMap[staffId] || (staff.name ? profilesMap[String(staff.name).toLowerCase()] : null);
    const bioMEntry = biometricsMap[staffUuid] || biometricsMap[staffId] || (staff.name ? biometricsMap[String(staff.name).toLowerCase()] : null);
    if (profEntry?.photo_url || bioMEntry?.photo_url) {
      profilePhotoUrl = profEntry?.photo_url || bioMEntry?.photo_url;
    }
    if (profilePhotoUrl && isSupabaseConfigured) {
      const tempPhotoObj = [{ profile_photo_url: profilePhotoUrl }];
      await resolveAttendancePhotoUrls(tempPhotoObj, ['profile_photo_url']);
      profilePhotoUrl = tempPhotoObj[0].profile_photo_url;
    }

    // 4. Resolve Bio
    let biosMap = {};
    if (isSupabaseConfigured) {
      try { biosMap = (await cloudDb.getSetting('staff_bios')) || {}; } catch {}
    }
    if (!biosMap || Object.keys(biosMap).length === 0) {
      biosMap = getSetting('staff_bios') || {};
    }
    const bio = biosMap[staffUuid] || biosMap[staffId] || (staff.name ? biosMap[String(staff.name).toLowerCase()] : null) || staff.bio || '';

    // 5. Resolve Streak (Instant memory/SQLite lookup)
    const currentOpDate = getOperationalDateYMD();
    let streak = 0;
    if (isVip) {
      streak = 888;
    } else {
      if (staffStreaksCache.has(staffUuid)) {
        streak = staffStreaksCache.get(staffUuid);
      } else if (staffStreaksCache.has(staffId)) {
        streak = staffStreaksCache.get(staffId);
      } else {
        try {
          const sRow = db.prepare('SELECT current_streak FROM staff_streaks WHERE staff_id = ? OR staff_id = ?').get(staffId, staffUuid);
          if (sRow) {
            streak = sRow.current_streak || 0;
            staffStreaksCache.set(staffId, streak);
            staffStreaksCache.set(staffUuid, streak);
          } else {
            const streakRecord = await getStaffStreakRecord(staffId, staffUuid);
            streak = streakRecord?.currentStreak || 0;
            staffStreaksCache.set(staffId, streak);
            staffStreaksCache.set(staffUuid, streak);
          }
        } catch {
          streak = 0;
        }
      }
    }

    // 7. Total Hari Kerja (Accurate UUID lookup from Supabase attendance_logs)
    let workDays = staffWorkDaysCache.get(staffUuid) || staffWorkDaysCache.get(staffId) || (staff.name ? staffWorkDaysCache.get(String(staff.name).toLowerCase()) : 0);
    if (typeof workDays !== 'number' || workDays === 0) {
      if (isSupabaseConfigured && isValidUuid(staffUuid)) {
        try {
          const { data: logs } = await fetchAllSupabasePages(() =>
            supabase
              .from('attendance_logs')
              .select('shift_date')
              .eq('staff_id', staffUuid)
              .order('shift_date', { ascending: true })
          );
          if (logs && logs.length > 0) {
            const uniqueDays = new Set(logs.map((l) => l.shift_date).filter(Boolean));
            workDays = uniqueDays.size;
          }
        } catch (e) {
          console.warn('Error querying workDays in supabase:', e.message);
        }
      }
      if (!workDays || workDays === 0) {
        try {
          const countRow = db.prepare(`
            SELECT COUNT(DISTINCT date) as cnt
            FROM shifts
            WHERE (staff_id = ? OR staff_id = ?)
          `).get(staffId, staffUuid);
          workDays = countRow?.cnt || 0;
        } catch {}
      }
      if (isVip && (!workDays || workDays === 0)) {
        workDays = 88;
      }
      staffWorkDaysCache.set(staffId, workDays);
      staffWorkDaysCache.set(staffUuid, workDays);
      if (staff.name) staffWorkDaysCache.set(String(staff.name).toLowerCase(), workDays);
    }

    // 8. Total Kudos Stars Received
    let kudosCount = 0;
    try {
      const kRow = db.prepare('SELECT COUNT(*) as cnt FROM staff_kudos WHERE to_staff_id = ? OR to_staff_id = ?').get(staffId, staffUuid);
      kudosCount = kRow?.cnt || 0;
    } catch {}

    // 9. Fast Leaderboard Rank (Instant Cached In-Memory Map)
    let leaderboardRank = null;
    try {
      const rankMap = await getCachedLeaderboardRanks();
      leaderboardRank = rankMap[String(staffUuid)] || rankMap[String(staffId)] || (staff.name ? rankMap[String(staff.name).toLowerCase()] : null) || null;
    } catch {}

    // 10. Staff Dashboard Theme Preference (Direct Cloud + Cache lookup)
    let themeId = isVip ? 'royal_obsidian_vip' : null;
    if (!themeId) {
      if (staffUuid && staffThemesCache.has(String(staffUuid))) themeId = staffThemesCache.get(String(staffUuid));
      else if (staffId && staffThemesCache.has(String(staffId))) themeId = staffThemesCache.get(String(staffId));
      else if (staff.name && staffThemesCache.has(String(staff.name).toLowerCase())) themeId = staffThemesCache.get(String(staff.name).toLowerCase());
    }
    if (!themeId && isSupabaseConfigured) {
      try {
        const cloudThemes = (await cloudDb.getSetting('staff_themes_map')) || (await cloudDb.getSetting('staff_themes')) || {};
        themeId = cloudThemes[staffUuid] || cloudThemes[staffId] || (staff.name ? cloudThemes[String(staff.name).toLowerCase()] : null);
        if (themeId) {
          staffThemesCache.set(String(staffId), themeId);
          if (staffUuid) staffThemesCache.set(String(staffUuid), themeId);
          if (staff.name) staffThemesCache.set(String(staff.name).toLowerCase(), themeId);
        }
      } catch (e) {
        console.warn('Error reading cloud themes in profile:', e.message);
      }
    }
    if (!themeId) {
      themeId = getCachedStaffTheme(staffId, staffUuid, staff.name, isVip);
    }

    // 11. Visitor's ability to give star
    let canGiveStar = false;
    if (visitorStaffId && String(visitorStaffId) !== String(staffId) && String(visitorStaffId) !== String(staffUuid)) {
      const weekKey = getWitaWeekKey();
      let alreadySent = null;
      try {
        alreadySent = db.prepare('SELECT id FROM staff_kudos WHERE week_key = ? AND from_staff_id = ?').get(weekKey, visitorStaffId);
      } catch {}
      canGiveStar = !alreadySent;
    }

    const profileData = {
      id: staffId,
      uuid: staffUuid,
      name: staff.name,
      venue: staff.venue,
      division: staff.division,
      role: staff.role,
      department: staff.department,
      profile_photo_url: profilePhotoUrl,
      bio,
      theme_id: themeId,
      is_vip: isVip,
      streak,
      work_days: workDays,
      kudos_count: kudosCount,
      leaderboard_rank: leaderboardRank,
      can_give_star: canGiveStar
    };

    publicProfileCache.set(cacheKey, { profile: profileData, timestamp: Date.now() });

    return res.json({
      success: true,
      profile: profileData
    });
  } catch (err) {
    console.error('Error fetching public staff profile:', err);
    return res.status(500).json({ error: 'Gagal memuat profil staf: ' + err.message });
  }
});

// ==========================================
// 15f. LOUNGE ROOM CHAT (mIRC STYLE REALTIME)
// ==========================================

// Simpan preferensi tema staf ke cloud & lokal
router.post('/staff/:id/theme', async (req, res) => {
  const { id } = req.params;
  const { themeId } = req.body || {};
  if (!themeId) return res.status(400).json({ error: 'themeId wajib disertakan.' });

  try {
    let staff = db.prepare('SELECT id, uuid, name FROM staff WHERE id = ? OR uuid = ?').get(id, id);
    if (!staff && isSupabaseConfigured) {
      staff = await findStaffInSupabase(id);
    }

    const sId = staff?.legacy_code || staff?.id || id;
    const sUuid = staff?.uuid || staff?.id || id;
    const sName = staff?.name ? staff.name.toLowerCase() : null;

    // 1. Update in-memory themes cache
    staffThemesCache.set(String(sId), themeId);
    staffThemesCache.set(String(sUuid), themeId);
    if (sName) staffThemesCache.set(String(sName), themeId);

    // 2. Update SQLite staff table column directly
    try {
      db.prepare('UPDATE staff SET theme_id = ? WHERE id = ? OR uuid = ?').run(themeId, sId, sUuid);
    } catch (e) {}

    // 3. Load & Merge with existing Cloud / Local Themes Map
    let themesMap = {};
    if (isSupabaseConfigured) {
      try {
        themesMap = (await cloudDb.getSetting('staff_themes_map')) || (await cloudDb.getSetting('staff_themes')) || {};
      } catch {}
    }
    if (!themesMap || Object.keys(themesMap).length === 0) {
      themesMap = getSetting('staff_themes') || {};
    }
    themesMap[String(sId)] = themeId;
    themesMap[String(sUuid)] = themeId;
    if (sName) themesMap[String(sName)] = themeId;
    setSetting('staff_themes', themesMap);

    // 4. Invalidate profile cache so visited profiles get new theme instantly
    publicProfileCache.clear();

    // 5. Background sync to Supabase app_settings
    if (isSupabaseConfigured) {
      await cloudDb.saveSetting('staff_themes_map', themesMap, 'Staff Dashboard Theme Preferences').catch(() => {});
      await cloudDb.saveSetting('staff_themes', themesMap, 'Staff Dashboard Theme Preferences').catch(() => {});
    }

    broadcastEvent('THEME_UPDATE', { staffId: sId, staffUuid: sUuid, themeId });

    return res.json({ success: true, themeId });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Ambil Pesan Lounge Chat (Ephemeral Session: Masuk/Keluar ruang chat selalu mulai dari kondisi bersih)
router.get('/lounge/chat/messages', async (req, res) => {
  try {
    purgeOldLoungeMessages();
    return res.json({
      success: true,
      messages: [], // Ephemeral: room bersih saat masuk kembali
      onlineUsers: getActiveChatUsers(),
      mutedStaffIds: getActiveMutedStaffIds()
    });
  } catch (err) {
    console.error('Error fetching lounge messages:', err);
    return res.status(500).json({ error: 'Gagal memuat pesan lounge: ' + err.message });
  }
});

// Endpoint Membisukan Staf oleh Manager (PIN 8894 / 8980)
router.post('/lounge/chat/mute', async (req, res) => {
  const { staffId, staffName, managerPin, managerName } = req.body || {};
  if (!staffId) return res.status(400).json({ error: 'staffId wajib disertakan.' });

  const cleanPin = String(managerPin || req.headers['x-manager-pin'] || req.headers['x-admin-pin'] || '').trim();
  const mgrAuth = await verifyManagementAuth(cleanPin);
  if (!mgrAuth.authorized) {
    return res.status(403).json({ error: 'Hanya Manager yang dapat membisukan staf.' });
  }

  const cleanName = staffName || 'Staf';
  const unmutedAt = Date.now() + 10 * 60 * 1000;

  // Resolve both id and uuid from SQLite staff table to eliminate ID mismatch
  const targetIds = [String(staffId)];
  try {
    const row = db.prepare('SELECT id, uuid FROM staff WHERE id = ? OR uuid = ? OR name = ?').get(String(staffId), String(staffId), cleanName);
    if (row) {
      if (row.id) targetIds.push(String(row.id));
      if (row.uuid) targetIds.push(String(row.uuid));
    }
  } catch (e) {}

  for (const id of targetIds) {
    mutedChatStaff.set(id, unmutedAt);
  }

  const sysMsg = {
    id: `sys_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    staff_id: 'system',
    staff_name: '📢 SISTEM',
    staff_role: 'System',
    staff_venue: 'Lounge',
    is_vip: 0,
    is_manager: 1,
    is_system: 1,
    message: `${cleanName} telah dibisukan, wkwkwk`,
    created_at: new Date().toISOString()
  };

  const mutedList = getActiveMutedStaffIds();
  broadcastEvent('CHAT_MESSAGE_NEW', { message: sysMsg });
  broadcastEvent('CHAT_STAFF_MUTED', { staffId: String(staffId), staffName: cleanName, targetIds, mutedStaffIds: mutedList });

  return res.json({ success: true, message: `${cleanName} telah dibisukan, wkwkwk`, mutedStaffIds: mutedList });
});

// Endpoint Memulihkan Suara Staf oleh Manager (PIN 8894 / 8980)
router.post('/lounge/chat/unmute', async (req, res) => {
  const { staffId, staffName, managerPin, managerName } = req.body || {};
  if (!staffId) return res.status(400).json({ error: 'staffId wajib disertakan.' });

  const cleanPin = String(managerPin || req.headers['x-manager-pin'] || req.headers['x-admin-pin'] || '').trim();
  const mgrAuth = await verifyManagementAuth(cleanPin);
  if (!mgrAuth.authorized) {
    return res.status(403).json({ error: 'Hanya Manager yang dapat memulihkan suara staf.' });
  }

  const cleanName = staffName || 'Staf';

  // Resolve both id and uuid from SQLite staff table
  const targetIds = [String(staffId)];
  try {
    const row = db.prepare('SELECT id, uuid FROM staff WHERE id = ? OR uuid = ? OR name = ?').get(String(staffId), String(staffId), cleanName);
    if (row) {
      if (row.id) targetIds.push(String(row.id));
      if (row.uuid) targetIds.push(String(row.uuid));
    }
  } catch (e) {}

  for (const id of targetIds) {
    mutedChatStaff.delete(id);
  }

  const sysMsg = {
    id: `sys_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    staff_id: 'system',
    staff_name: '📢 SISTEM',
    staff_role: 'System',
    staff_venue: 'Lounge',
    is_vip: 0,
    is_manager: 1,
    is_system: 1,
    message: `Suara ${cleanName} telah dipulihkan. Selamat mengobrol kembali!`,
    created_at: new Date().toISOString()
  };

  const mutedList = getActiveMutedStaffIds();
  broadcastEvent('CHAT_MESSAGE_NEW', { message: sysMsg });
  broadcastEvent('CHAT_STAFF_UNMUTED', { staffId: String(staffId), staffName: cleanName, targetIds, mutedStaffIds: mutedList });

  return res.json({ success: true, message: `Suara ${cleanName} telah dipulihkan.`, mutedStaffIds: mutedList });
});

// Kirim Pesan Lounge Chat (Anti-Lag, Realtime SSE/Supabase Sync)
router.post('/lounge/chat/messages', async (req, res) => {
  const { staffId, staffName, staffRole, staffVenue, isVip, isManager, pin, isFounder, message } = req.body || {};
  const cleanMsg = (message || '').trim();

  if (!cleanMsg) {
    return res.status(400).json({ error: 'Pesan tidak boleh kosong.' });
  }
  if (cleanMsg.length > 500) {
    return res.status(400).json({ error: 'Pesan maksimal 500 karakter.' });
  }

  // Cek apakah staf sedang dibisukan oleh manager (cek ID, UUID, atau nama)
  const sIdStr = String(staffId || '');
  let muteExpire = mutedChatStaff.get(sIdStr) || 0;
  if (!muteExpire) {
    try {
      const sRow = db.prepare('SELECT id, uuid FROM staff WHERE id = ? OR uuid = ? OR name = ?').get(sIdStr, sIdStr, String(staffName || ''));
      if (sRow) {
        if (sRow.id && mutedChatStaff.has(String(sRow.id))) muteExpire = mutedChatStaff.get(String(sRow.id));
        else if (sRow.uuid && mutedChatStaff.has(String(sRow.uuid))) muteExpire = mutedChatStaff.get(String(sRow.uuid));
      }
    } catch (e) {}
  }

  if (muteExpire > 0) {
    if (Date.now() < muteExpire) {
      return res.status(403).json({ error: `${staffName || 'Anda'} telah dibisukan oleh Manager, wkwkwk` });
    } else {
      mutedChatStaff.delete(sIdStr);
    }
  }

  try {
    purgeOldLoungeMessages();

    const msgId = `lmsg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();

    const cleanPin = String(pin || '').trim();
    const nameClean = String(staffName || '').toLowerCase();
    const roleClean = String(staffRole || '').toLowerCase();
    const founderDetected =
      Boolean(isFounder) ||
      nameClean.includes('ryan gerrit') ||
      Boolean(isVip);

    const managerDetected = Boolean(isManager) || roleClean.includes('manager') || roleClean.includes('management');

    const msgRecord = {
      id: msgId,
      staff_id: staffId || 'unknown',
      staff_name: staffName || (founderDetected ? 'Ryan Gerrit' : 'Staff'),
      staff_role: staffRole || (founderDetected ? 'Founder & Owner' : 'Staff'),
      staff_venue: staffVenue || 'Outlet',
      is_vip: (isVip || founderDetected) ? 1 : 0,
      is_founder: founderDetected ? 1 : 0,
      is_manager: managerDetected ? 1 : 0,
      message: cleanMsg,
      created_at: nowIso
    };

    db.prepare(`
      INSERT INTO lounge_chat_messages (id, staff_id, staff_name, staff_role, staff_venue, is_vip, is_manager, is_founder, message, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      msgRecord.id,
      msgRecord.staff_id,
      msgRecord.staff_name,
      msgRecord.staff_role,
      msgRecord.staff_venue,
      msgRecord.is_vip,
      msgRecord.is_manager,
      msgRecord.is_founder,
      msgRecord.message,
      msgRecord.created_at
    );

    broadcastEvent('CHAT_MESSAGE_NEW', { message: msgRecord });

    return res.json({
      success: true,
      message: msgRecord
    });
  } catch (err) {
    console.error('Error sending lounge chat message:', err);
    return res.status(500).json({ error: 'Gagal mengirim pesan: ' + err.message });
  }
});

// Presence Heartbeat (Online List, Ghost Mode untuk Manager kecuali PIN 8894)
router.post('/lounge/chat/presence', async (req, res) => {
  const { staffId, name, venue, role, isVip, isManager, pin, isFounder } = req.body || {};
  if (!staffId) return res.status(400).json({ error: 'staffId wajib disertakan' });

  const cleanPin = String(pin || '').trim();
  const nameClean = String(name || '').toLowerCase();
  const roleClean = String(role || '').toLowerCase();
  const founderDetected =
    Boolean(isFounder) ||
    nameClean.includes('ryan gerrit') ||
    Boolean(isVip);

  const managerDetected = Boolean(isManager) || roleClean.includes('manager') || roleClean.includes('management');

  loungeChatPresence.set(String(staffId), {
    staffId: String(staffId),
    name: name || (founderDetected ? 'Ryan Gerrit' : 'Staff'),
    venue: venue || 'Outlet',
    role: role || (founderDetected ? 'Founder & Owner' : 'Staff'),
    isVip: Boolean(isVip || founderDetected),
    isFounder: Boolean(founderDetected),
    isManager: managerDetected,
    pin: cleanPin,
    lastSeen: Date.now()
  });

  const onlineList = getActiveChatUsers();
  const mutedList = getActiveMutedStaffIds();
  broadcastEvent('CHAT_PRESENCE_UPDATE', { onlineUsers: onlineList, mutedStaffIds: mutedList });

  return res.json({ success: true, onlineUsers: onlineList, mutedStaffIds: mutedList });
});

// Leave Presence
router.post('/lounge/chat/leave', async (req, res) => {
  const { staffId } = req.body || {};
  if (staffId) {
    loungeChatPresence.delete(String(staffId));
    const onlineList = getActiveChatUsers();
    const mutedList = getActiveMutedStaffIds();
    broadcastEvent('CHAT_PRESENCE_UPDATE', { onlineUsers: onlineList, mutedStaffIds: mutedList });
  }
  return await recordAuditLog({
      actor: 'Manager',
      role: 'MANAGER',
      action: 'STAFF_UPDATE',
      target: String(req.params.id || ''),
      detail: `Ubah penempatan: ${req.body?.venue || '-'} · ${req.body?.division || '-'} · ${req.body?.role || '-'}`
    }).catch(() => {});
    res.json({ success: true });
});

// 15e. Get My Reports (Staff Tracker & Notification)
router.get('/reports/my-reports', async (req, res) => {
  const { staffId } = req.query;
  if (!staffId) return res.status(400).json({ error: 'staffId wajib disertakan.' });

  try {
    let reports = [];
    if (isSupabaseConfigured) {
      const supaReports = await cloudDb.getSetting('staff_whistleblower_reports');
      if (Array.isArray(supaReports)) reports = supaReports;
    }

    if (reports.length === 0) {
      try {
        reports = db.prepare('SELECT * FROM staff_reports ORDER BY created_at DESC').all();
      } catch {}
    }

    const myReports = (Array.isArray(reports) ? reports : [])
      .filter((r) => String(r.staff_id) === String(staffId) || String(r.staff_uuid) === String(staffId))
      .map((r) => {
        let msgs = Array.isArray(r.messages) ? r.messages : [];
        if (msgs.length === 0 && r.messages_json) {
          try { msgs = JSON.parse(r.messages_json); } catch {}
        }
        return {
          ...r,
          is_anonymous: Boolean(r.is_anonymous),
          messages: Array.isArray(msgs) ? msgs : []
        };
      });

    return res.json(myReports);
  } catch (err) {
    console.error('Error fetching my reports:', err);
    return res.status(500).json({ error: 'Gagal memuat status laporan staf: ' + err.message });
  }
});

// ==========================================
// 16. DYNAMIC RANDOMIZED WEEKLY QUIZ
// ==========================================

// 16a. Get Weekly Quiz
router.get('/quiz/weekly', async (req, res) => {
  const { staffId } = req.query;
  const weekKey = getWitaWeekKey();

  if (!staffId) {
    return res.status(400).json({ error: 'staffId wajib disertakan.' });
  }

  try {
    let staff = null;
    if (isSupabaseConfigured) {
      staff = await findStaffInSupabase(staffId);
    }
    if (!staff) {
      staff = db.prepare('SELECT * FROM staff WHERE id = ? OR uuid = ?').get(staffId, staffId);
    }

    const staffVenue = staff?.venue || req.query.venue || 'LuckyCat';
    const isLuckyCat = String(staffVenue).toLowerCase().includes('lucky');

    // RESTRIKSI KETAT: Soal kuis ini khusus untuk staf LuckyCat. Staf JP Karaoke tidak dapat mengakses kuis ini.
    if (!isLuckyCat) {
      return res.json({
        available: false,
        notApplicable: true,
        alreadyCompleted: true, // Tidak memblokir staf JP saat ingin istirahat
        weekKey,
        venue: staffVenue,
        message: 'Kuis mingguan saat ini hanya dikhususkan untuk tim LuckyCat. Tim JP Karaoke tidak perlu mengisi kuis ini.'
      });
    }

    // Check if staff has already completed this week's quiz
    let completions = [];
    if (isSupabaseConfigured) {
      completions = (await cloudDb.getSetting('staff_quiz_completions')) || [];
    }

    const completion = (Array.isArray(completions) ? completions : []).find(
      (c) => (c.staff_id === staffId || c.staff_uuid === staffId) && c.week_key === weekKey
    );

    if (completion) {
      return res.json({
        alreadyCompleted: true,
        weekKey,
        completion
      });
    }

    // Generate 10 randomized questions with shuffled options
    const rawQuestions = generateRandomWeeklyQuiz(10, 'LuckyCat');
    // STRICT ANTI-CHEAT: Ensure correctAnswer and explanation are completely stripped from client payload
    const sanitizedQuestions = rawQuestions.map(q => ({
      index: q.index,
      id: q.id,
      category: q.category,
      question: q.question,
      options: q.options
    }));

    return res.json({
      alreadyCompleted: false,
      weekKey,
      durationMinutes: 8,
      durationSeconds: 480,
      totalQuestions: sanitizedQuestions.length,
      questions: sanitizedQuestions
    });
  } catch (err) {
    console.error('Error fetching weekly quiz:', err);
    return res.status(500).json({ error: 'Gagal memuat kuis mingguan: ' + err.message });
  }
});

// Helper to diagnose quiz performance, categorizing errors and generating manager recommendations
export function computeQuizDiagnostic(record) {
  const score = Number(record.score ?? 0);
  const correctCount = Number(record.correct_count ?? 0);
  const totalQuestions = Number(record.total_questions ?? 10);
  const durationSeconds = Number(record.duration_seconds ?? 0);
  const results = Array.isArray(record.results) ? record.results : [];

  // 1. Kecepatan Pengerjaan
  let speedCategory = 'NORMAL';
  let speedLabel = 'Normal / Standar';
  let speedBadge = '⏱️ Normal';
  if (durationSeconds > 0 && durationSeconds <= 180) {
    speedCategory = 'FAST';
    speedLabel = 'Sangat Cepat (< 3m)';
    speedBadge = '⚡ Sangat Cepat';
  } else if (durationSeconds > 360) {
    speedCategory = 'SLOW';
    speedLabel = 'Lambat / Ragu-ragu (> 6m)';
    speedBadge = '⚠️ Lambat / Ragu';
  }

  // 2. Ketepatan / Grade
  let accuracyGrade = 'D';
  let accuracyLabel = 'Kurang (< 60)';
  let gradeColor = 'rose';
  if (score >= 90) {
    accuracyGrade = 'A';
    accuracyLabel = 'Sangat Menguasai (A)';
    gradeColor = 'emerald';
  } else if (score >= 75) {
    accuracyGrade = 'B';
    accuracyLabel = 'Menguasai / Baik (B)';
    gradeColor = 'blue';
  } else if (score >= 60) {
    accuracyGrade = 'C';
    accuracyLabel = 'Cukup / Standar (C)';
    gradeColor = 'amber';
  }

  // 3. Domain Breakdown
  const domainBreakdown = {
    bar: { key: 'bar', name: 'Bar & Minuman', total: 0, wrong: 0, wrongQuestions: [] },
    kitchen: { key: 'kitchen', name: 'Kitchen & Makanan', total: 0, wrong: 0, wrongQuestions: [] },
    billiard: { key: 'billiard', name: 'Billiard & Fasilitas', total: 0, wrong: 0, wrongQuestions: [] },
    management: { key: 'management', name: 'Manajemen & SOP', total: 0, wrong: 0, wrongQuestions: [] }
  };

  const classifyCategory = (cat = '') => {
    const c = cat.toLowerCase();
    if (c.includes('bar') || c.includes('cocktail') || c.includes('mocktail') || c.includes('kopi') || c.includes('minuman') || c.includes('arak')) return 'bar';
    if (c.includes('kitchen') || c.includes('makanan') || c.includes('western') || c.includes('snack') || c.includes('wings') || c.includes('soup') || c.includes('nasi') || c.includes('main course') || c.includes('add-on')) return 'kitchen';
    if (c.includes('meja') || c.includes('billiard') || c.includes('fasilitas') || c.includes('loker') || c.includes('gear') || c.includes('promo meja') || c.includes('paket meja') || c.includes('birthday') || c.includes('arisan') || c.includes('turnamen')) return 'billiard';
    return 'management';
  };

  for (const item of results) {
    const domainKey = classifyCategory(item.category || '');
    domainBreakdown[domainKey].total++;
    if (!item.isCorrect) {
      domainBreakdown[domainKey].wrong++;
      domainBreakdown[domainKey].wrongQuestions.push({
        id: item.id,
        category: item.category,
        question: item.question,
        staffAnswer: item.staffAnswer,
        correctAnswer: item.correctAnswer,
        explanation: item.explanation
      });
    }
  }

  // Find weak domains
  const weakDomains = Object.values(domainBreakdown).filter(d => d.wrong > 0);
  weakDomains.sort((a, b) => b.wrong - a.wrong);

  // Formulate summary of weaknesses
  let weaknessSummary = '';
  if (score === 100) {
    weaknessSummary = 'Sempurna (100% Menguasai Seluruh Materi)';
  } else if (weakDomains.length === 0) {
    weaknessSummary = 'Perlu pendalaman materi umum.';
  } else {
    const parts = weakDomains.map(w => `${w.name} (${w.wrong} salah)`);
    weaknessSummary = `Kekurangan di: ${parts.join(', ')}`;
    if (speedCategory === 'SLOW') {
      weaknessSummary += ' • Kecepatan pengerjaan lambat / ragu-ragu';
    }
  }

  // Formulate Manager Improvement Recommendation
  const recs = [];
  if (score >= 90) {
    recs.push('Pertahankan penguasaan materi produk. Staf siap direkomendasikan menjadi buddy/mentor menu bagi staf junior di floor.');
  } else {
    for (const w of weakDomains) {
      if (w.key === 'bar') {
        recs.push('Briefing resep Bar: Manager/Head Bar perlu mereview takaran signature cocktail/mocktail & varian arak bersama staf.');
      } else if (w.key === 'kitchen') {
        recs.push('Review menu Kitchen: Head Chef Anto/Manager perlu evaluasi pemahaman menu masakan, upgrade nasi daun jeruk, & porsi platter.');
      } else if (w.key === 'billiard') {
        recs.push('Edukasi paket Billiard: Berikan lembar panduan tarif reguler/VIP, promo gratis main F&B 300K, & regulasi loker.');
      } else if (w.key === 'management') {
        recs.push('Review SOP operasional: Ingatkan jam operasional LuckyCat (11:00-03:00) dan struktur hirarki manajemen operasional.');
      }
    }

    if (speedCategory === 'SLOW') {
      recs.push('Latihan kecepatan tanggap: Berikan drill kuis cepat (flashcard menu) agar staf tidak ragu di depan pelanggan saat peak hours.');
    }
    if (score < 60) {
      recs.push('Tindakan Prioritas: Jadwalkan sesi coaching 1-on-1 dengan Assistant Manager sebelum akhir pekan.');
    }
  }

  const managerRecommendation = recs.length > 0 ? recs.join(' ') : 'Lakukan pemantauan rutin pada shift kerja berikutnya.';

  return {
    accuracyGrade,
    accuracyLabel,
    gradeColor,
    speedCategory,
    speedLabel,
    speedBadge,
    domainBreakdown,
    weakDomains,
    weaknessSummary,
    managerRecommendation
  };
}

// 16b. Submit Quiz
router.post('/quiz/submit', async (req, res) => {
  const { staffId, weekKey, questionIds = [], answers = {}, durationSeconds = 0, venue = 'LuckyCat' } = req.body || {};
  const currentWeek = weekKey || getWitaWeekKey();

  if (!staffId) return res.status(400).json({ error: 'staffId wajib disertakan.' });

  let staff = null;
  if (isSupabaseConfigured) {
    staff = await findStaffInSupabase(staffId);
  }
  if (!staff) {
    staff = db.prepare('SELECT * FROM staff WHERE id = ? OR legacy_code = ?').get(staffId, staffId);
  }

  const staffVenue = staff?.venue || venue;
  const isLuckyCat = String(staffVenue).toLowerCase().includes('lucky');
  if (!isLuckyCat) {
    return res.status(403).json({
      error: 'Akses ditolak: Kuis ini hanya untuk tim LuckyCat.',
      notApplicable: true
    });
  }

  try {
    let completions = [];
    if (isSupabaseConfigured) {
      completions = (await cloudDb.getSetting('staff_quiz_completions')) || [];
    }

    // Evaluate answers against question bank
    const questionsPool = LUCKYCAT_QUESTION_BANK;
    let correctCount = 0;
    const reviewList = [];

    // Determine complete question set to evaluate (all 10 questions, answered or unanswered)
    let targetQuestionIds = Array.isArray(questionIds) && questionIds.length > 0
      ? questionIds
      : Object.keys(answers);

    if (targetQuestionIds.length === 0) {
      targetQuestionIds = LUCKYCAT_QUESTION_BANK.slice(0, 10).map(q => q.id);
    }

    const totalQuestions = Math.max(10, targetQuestionIds.length);

    for (const qId of targetQuestionIds) {
      const qObj = questionsPool.find(q => q.id === qId);
      if (!qObj) continue;
      const staffAns = (answers[qId] || '').trim();
      const isCorrect = staffAns ? staffAns === qObj.correctAnswer.trim() : false;
      if (isCorrect) correctCount++;

      const opts = qObj.options || [];
      const sIdx = opts.indexOf(staffAns);
      const staffLetter = sIdx >= 0 ? String.fromCharCode(65 + sIdx) : '';
      const cIdx = opts.indexOf(qObj.correctAnswer.trim());
      const correctLetter = cIdx >= 0 ? String.fromCharCode(65 + cIdx) : 'A';

      reviewList.push({
        id: qObj.id,
        category: qObj.category,
        question: qObj.question,
        options: opts,
        staffAnswer: staffAns,
        staffAnswerLetter: staffLetter,
        correctAnswer: qObj.correctAnswer,
        correctAnswerLetter: correctLetter,
        isCorrect,
        explanation: qObj.explanation
      });
    }

    const score = Math.round((correctCount / totalQuestions) * 100);
    // Strict 8-minute maximum duration (480s)
    const boundedDuration = Math.min(480, Math.max(1, Number(durationSeconds) || 480));
    const now = new Date().toISOString();

    const record = {
      id: `qz_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      staff_id: staff?.legacy_code || staff?.id || staffId,
      staff_uuid: staff?.id || null,
      staff_name: staff?.name || 'Staff',
      staff_role: staff?.role || 'Staff',
      staff_venue: staff?.venue || venue || 'LuckyCat',
      week_key: currentWeek,
      score,
      correct_count: correctCount,
      total_questions: totalQuestions,
      duration_seconds: boundedDuration,
      results: reviewList,
      completed_at: now
    };

    // Calculate diagnostic evaluation
    record.diagnostic = computeQuizDiagnostic(record);

    const updatedCompletions = [record, ...(Array.isArray(completions) ? completions.filter(c => !(c.staff_id === record.staff_id && c.week_key === currentWeek)) : [])];

    if (isSupabaseConfigured) {
      await cloudDb.saveSetting('staff_quiz_completions', updatedCompletions, 'Staff Weekly Quiz Results');
    }

    broadcastEvent('QUIZ_COMPLETED', { staffId: record.staff_id, score, weekKey: currentWeek });

    return res.json({
      success: true,
      score,
      correctCount,
      totalQuestions,
      durationSeconds,
      results: reviewList,
      completion: record
    });
  } catch (err) {
    console.error('Error submitting quiz:', err);
    return res.status(500).json({ error: 'Gagal mengirim jawaban kuis: ' + err.message });
  }
});

// 16d. Reset Staff Quiz Completions (Manager / Admin Action)
router.post('/quiz/reset', requireManager, async (req, res) => {
  try {
    if (isSupabaseConfigured) {
      await cloudDb.saveSetting('staff_quiz_completions', [], 'Admin reset all staff quiz completions');
    }
    setSetting('staff_quiz_completions', []);
    broadcastEvent('QUIZ_RESET', { message: 'Semua riwayat kuis telah di-reset.' });
    return res.json({ success: true, message: 'Seluruh riwayat kuis staf berhasil di-reset ke 0.' });
  } catch (err) {
    console.error('Error resetting quiz:', err);
    return res.status(500).json({ error: 'Gagal mereset kuis: ' + err.message });
  }
});

// 16c. Quiz Leaderboard
router.get('/quiz/leaderboard', async (req, res) => {
  const currentWeek = getWitaWeekKey();
  const requestedWeekKey = req.query.weekKey;
  const requestedVenue = req.query.venue;

  try {
    let completions = [];
    if (isSupabaseConfigured) {
      completions = (await cloudDb.getSetting('staff_quiz_completions')) || [];
    }

    const allCompletions = Array.isArray(completions) ? completions : [];
    const availableWeeks = Array.from(new Set(allCompletions.map(c => c.week_key).filter(Boolean))).sort().reverse();
    if (!availableWeeks.includes(currentWeek)) {
      availableWeeks.unshift(currentWeek);
    }

    // Determine target week filter
    // If requestedWeekKey is provided and not 'ALL', filter by it
    // If requestedWeekKey is undefined/null, default to currentWeek. If no data in currentWeek, client can switch to ALL or W47.
    let targetWeek = requestedWeekKey;
    if (targetWeek === undefined) {
      targetWeek = currentWeek;
    }

    let filtered = allCompletions;
    if (targetWeek && targetWeek !== 'ALL') {
      filtered = filtered.filter(c => c.week_key === targetWeek);
    }

    if (requestedVenue && requestedVenue !== 'ALL') {
      const vq = requestedVenue.toLowerCase();
      filtered = filtered.filter(c => String(c.staff_venue || c.venue || '').toLowerCase().includes(vq));
    }

    // Enrich each record with automated diagnostics and multiple choice options
    const enriched = filtered.map(item => {
      const diag = item.diagnostic || computeQuizDiagnostic(item);
      const enrichedResults = (item.results || []).map(r => {
        const qObj = LUCKYCAT_QUESTION_BANK.find(q => q.id === r.id);
        const options = r.options && r.options.length > 0 ? r.options : (qObj?.options || []);

        let staffAnswerLetter = r.staffAnswerLetter;
        if (!staffAnswerLetter && options.length > 0 && r.staffAnswer) {
          const sIdx = options.indexOf(r.staffAnswer.trim());
          if (sIdx >= 0) staffAnswerLetter = String.fromCharCode(65 + sIdx);
        }

        let correctAnswerLetter = r.correctAnswerLetter;
        if (!correctAnswerLetter && options.length > 0 && (r.correctAnswer || qObj?.correctAnswer)) {
          const cAns = (r.correctAnswer || qObj?.correctAnswer || '').trim();
          const cIdx = options.indexOf(cAns);
          if (cIdx >= 0) correctAnswerLetter = String.fromCharCode(65 + cIdx);
        }

        return {
          ...r,
          options,
          staffAnswerLetter: staffAnswerLetter || '',
          correctAnswerLetter: correctAnswerLetter || ''
        };
      });

      return {
        ...item,
        results: enrichedResults,
        diagnostic: diag
      };
    });

    // Sort by score DESC, then durationSeconds ASC
    enriched.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return (a.duration_seconds || 0) - (b.duration_seconds || 0);
    });

    // Compute aggregate statistics for the view
    const totalParticipants = enriched.length;
    const averageScore = totalParticipants > 0
      ? Math.round(enriched.reduce((acc, c) => acc + (c.score || 0), 0) / totalParticipants)
      : 0;
    const averageDuration = totalParticipants > 0
      ? Math.round(enriched.reduce((acc, c) => acc + (c.duration_seconds || 0), 0) / totalParticipants)
      : 0;

    const domainMistakes = {
      bar: enriched.reduce((acc, c) => acc + (c.diagnostic?.domainBreakdown?.bar?.wrong || 0), 0),
      kitchen: enriched.reduce((acc, c) => acc + (c.diagnostic?.domainBreakdown?.kitchen?.wrong || 0), 0),
      billiard: enriched.reduce((acc, c) => acc + (c.diagnostic?.domainBreakdown?.billiard?.wrong || 0), 0),
      management: enriched.reduce((acc, c) => acc + (c.diagnostic?.domainBreakdown?.management?.wrong || 0), 0)
    };

    return res.json({
      weekKey: targetWeek,
      currentWeek,
      availableWeeks,
      leaderboard: enriched,
      stats: {
        totalParticipants,
        averageScore,
        averageDuration,
        domainMistakes
      }
    });
  } catch (err) {
    console.error('Error fetching quiz leaderboard:', err);
    return res.status(500).json({ error: 'Gagal memuat leaderboard kuis: ' + err.message });
  }
});

// ============================================================================
// 17. DIRECT MESSAGES (Manager -> Specific Staff IDs, Shown on Staff Login)
// ============================================================================
async function getAllDirectMessages({ bypassCache = false } = {}) {
  let list = [];
  if (isSupabaseConfigured && supabase) {
    try {
      if (bypassCache) {
        const { data, error } = await supabase
          .from('app_settings')
          .select('value')
          .eq('key', 'staff_direct_messages')
          .maybeSingle();
        if (!error && Array.isArray(data?.value)) {
          list = data.value;
        }
      } else {
        const cloudList = await cloudDb.getSetting('staff_direct_messages');
        if (Array.isArray(cloudList)) list = cloudList;
      }
    } catch (e) {
      console.warn('getAllDirectMessages supabase note:', e.message);
    }
  }
  if (!Array.isArray(list) || list.length === 0) {
    const localList = getSetting('staff_direct_messages');
    if (Array.isArray(localList) && localList.length > 0) {
      list = localList;
    }
  }
  return Array.isArray(list) ? list : [];
}

async function saveAllDirectMessages(messages) {
  const safeList = Array.isArray(messages) ? messages.slice(0, 500) : [];
  setSetting('staff_direct_messages', safeList);
  if (isSupabaseConfigured) {
    await cloudDb.saveSetting('staff_direct_messages', safeList, 'Manager Direct Messages to Specific Staff IDs');
  }
  return safeList;
}

function filterDirectMessagesForStaff(allMessages, staffKeys = []) {
  const keySet = new Set(staffKeys.filter(Boolean).map((k) => String(k).trim().toUpperCase()));
  if (keySet.size === 0) return [];
  return (Array.isArray(allMessages) ? allMessages : [])
    .filter((m) => {
      const candidates = [m.staff_id, m.staff_uuid, m.legacy_code].filter(Boolean).map((k) => String(k).trim().toUpperCase());
      return candidates.some((c) => keySet.has(c));
    })
    .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
}

// 17a. Manager: List all direct messages
router.get('/manager/direct-messages', async (req, res) => {
  try {
    const messages = await getAllDirectMessages({ bypassCache: true });
    const sorted = [...messages].sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
    return res.json({ success: true, messages: sorted });
  } catch (err) {
    console.error('Error fetching manager direct messages:', err);
    return res.status(500).json({ error: 'Gagal memuat riwayat pesan: ' + err.message });
  }
});

// 17b. Manager: Send direct message to one or more staff IDs
router.post('/manager/direct-messages', async (req, res) => {
  const { staffIds, title, message, senderName } = req.body;
  if (!Array.isArray(staffIds) || staffIds.length === 0) {
    return res.status(400).json({ error: 'Pilih minimal 1 nama karyawan penerima pesan.' });
  }
  const cleanMessage = String(message || '').trim();
  if (!cleanMessage) {
    return res.status(400).json({ error: 'Isi pesan tidak boleh kosong.' });
  }
  const cleanTitle = String(title || '').trim() || 'Pesan dari Manager';
  const cleanSender = String(senderName || '').trim() || 'Management';

  try {
    // Load staff directory from Supabase & local SQLite to resolve names/UUIDs/venues cleanly
    let staffDirectory = [];
    if (isSupabaseConfigured && supabase) {
      try {
        const { data } = await supabase.from('staff').select('id, legacy_code, name, venue, division, role');
        if (Array.isArray(data)) staffDirectory = data;
      } catch {}
    }
    if (staffDirectory.length === 0) {
      staffDirectory = db.prepare('SELECT id, name, venue, division, role FROM staff').all();
    }

    const existing = await getAllDirectMessages({ bypassCache: true });
    const nowIso = new Date().toISOString();
    const batchId = `batch_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const newEntries = [];

    for (const rawId of staffIds) {
      const idStr = String(rawId || '').trim();
      if (!idStr) continue;
      const matchedStaff = staffDirectory.find(
        (s) => String(s.id) === idStr || (s.legacy_code && String(s.legacy_code) === idStr)
      );

      newEntries.push({
        id: `dm_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        batch_id: batchId,
        staff_id: matchedStaff?.legacy_code || matchedStaff?.id || idStr,
        staff_uuid: matchedStaff?.id && matchedStaff.id !== matchedStaff?.legacy_code ? matchedStaff.id : null,
        staff_name: matchedStaff?.name || idStr,
        staff_venue: matchedStaff?.venue || '',
        staff_division: matchedStaff?.division || '',
        staff_role: matchedStaff?.role || '',
        title: cleanTitle,
        message: cleanMessage,
        sender_name: cleanSender,
        created_at: nowIso,
        read_at: null
      });
    }

    if (newEntries.length === 0) {
      return res.status(400).json({ error: 'Tidak ada ID karyawan yang valid.' });
    }

    const updated = await saveAllDirectMessages([...newEntries, ...existing]);
    broadcastEvent('DIRECT_MESSAGE_UPDATE', { batchId, count: newEntries.length });

    return res.json({
      success: true,
      sentCount: newEntries.length,
      batchId,
      created: newEntries,
      messages: updated
    });
  } catch (err) {
    console.error('Error sending direct messages:', err);
    return res.status(500).json({ error: 'Gagal mengirim pesan langsung: ' + err.message });
  }
});

// 17c. Manager: Delete a direct message (single ID or entire batch)
router.delete('/manager/direct-messages/:id', async (req, res) => {
  const targetId = String(req.params.id || '').trim();
  const deleteBatch = req.query.batch === '1' || req.query.batch === 'true';

  try {
    const existing = await getAllDirectMessages({ bypassCache: true });
    const filtered = deleteBatch
      ? existing.filter((m) => String(m.batch_id) !== targetId && String(m.id) !== targetId)
      : existing.filter((m) => String(m.id) !== targetId);

    await saveAllDirectMessages(filtered);
    broadcastEvent('DIRECT_MESSAGE_UPDATE', { deletedId: targetId });
    return res.json({ success: true, messages: filtered });
  } catch (err) {
    console.error('Error deleting direct message:', err);
    return res.status(500).json({ error: 'Gagal menghapus pesan: ' + err.message });
  }
});

// 17d. Staff: Fetch direct messages for a specific staff
router.get('/staff/direct-messages', async (req, res) => {
  const { staffId, staffUuid, legacyCode } = req.query;
  try {
    const allMessages = await getAllDirectMessages({ bypassCache: true });
    const list = filterDirectMessagesForStaff(allMessages, [staffId, staffUuid, legacyCode]);
    return res.json({ success: true, messages: list });
  } catch (err) {
    console.error('Error fetching staff direct messages:', err);
    return res.status(500).json({ error: 'Gagal memuat pesan staff: ' + err.message });
  }
});

// 17e. Staff: Mark direct messages as read
router.post('/staff/direct-messages/read', async (req, res) => {
  const { staffId, staffUuid, legacyCode, messageIds } = req.body;
  try {
    const allMessages = await getAllDirectMessages({ bypassCache: true });
    const keySet = new Set([staffId, staffUuid, legacyCode].filter(Boolean).map((k) => String(k).trim().toUpperCase()));
    const targetIds = Array.isArray(messageIds) && messageIds.length > 0 ? new Set(messageIds.map(String)) : null;
    const nowIso = new Date().toISOString();

    let changed = false;
    const updated = allMessages.map((m) => {
      const candidates = [m.staff_id, m.staff_uuid, m.legacy_code].filter(Boolean).map((k) => String(k).trim().toUpperCase());
      const matchesStaff = keySet.size === 0 || candidates.some((c) => keySet.has(c));
      const matchesMsg = !targetIds || targetIds.has(String(m.id));
      if (matchesStaff && matchesMsg && !m.read_at) {
        changed = true;
        return { ...m, read_at: nowIso };
      }
      return m;
    });

    if (changed) {
      await saveAllDirectMessages(updated);
      broadcastEvent('DIRECT_MESSAGE_UPDATE', { staffId: staffId || staffUuid });
    }

    const staffMessages = filterDirectMessagesForStaff(updated, [staffId, staffUuid, legacyCode]);
    return res.json({ success: true, messages: staffMessages });
  } catch (err) {
    console.error('Error marking direct messages read:', err);
    return res.status(500).json({ error: 'Gagal memperbarui status baca pesan: ' + err.message });
  }
});

// ============================================================================
// 18. STAFF OVERTIME (LEMBUR) SYSTEM & DEDICATED LOG
// ============================================================================
async function getAllOvertimeLogs({ bypassCache = false } = {}) {
  let list = [];
  if (isSupabaseConfigured && supabase) {
    try {
      if (bypassCache) {
        const { data, error } = await supabase
          .from('app_settings')
          .select('value')
          .eq('key', 'staff_overtime_logs')
          .maybeSingle();
        if (!error && Array.isArray(data?.value)) {
          list = data.value;
        }
      } else {
        const cloudList = await cloudDb.getSetting('staff_overtime_logs');
        if (Array.isArray(cloudList)) list = cloudList;
      }
    } catch (e) {
      console.warn('getAllOvertimeLogs supabase note:', e.message);
    }
  }
  if (!Array.isArray(list) || list.length === 0) {
    const localList = getSetting('staff_overtime_logs');
    if (Array.isArray(localList) && localList.length > 0) {
      list = localList;
    }
  }
  return Array.isArray(list) ? list : [];
}

async function saveAllOvertimeLogs(logs) {
  const safeList = Array.isArray(logs) ? logs.slice(0, 1000) : [];
  setSetting('staff_overtime_logs', safeList);
  if (isSupabaseConfigured) {
    await cloudDb.saveSetting('staff_overtime_logs', safeList, 'Staff Overtime Requests & Approved Logs');
  }
  return safeList;
}

function filterOvertimeForStaff(allLogs, staffKeys = []) {
  const keySet = new Set(staffKeys.filter(Boolean).map((k) => String(k).trim().toUpperCase()));
  if (keySet.size === 0) return [];
  return (Array.isArray(allLogs) ? allLogs : [])
    .filter((item) => {
      const candidates = [item.staff_id, item.staff_uuid, item.legacy_code].filter(Boolean).map((k) => String(k).trim().toUpperCase());
      return candidates.some((c) => keySet.has(c));
    })
    .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
}

async function resolveStaffRecordForOvertime(staffId, staffUuid, legacyCode) {
  let staff = null;
  const lookupIds = [staffId, staffUuid, legacyCode].filter(Boolean);
  for (const id of lookupIds) {
    if (isSupabaseConfigured) {
      const supaStaff = await findStaffInSupabase(id);
      if (supaStaff) {
        staff = {
          ...supaStaff,
          id: supaStaff.legacy_code || supaStaff.id,
          uuid: supaStaff.id,
          legacy_code: supaStaff.legacy_code || supaStaff.id
        };
        break;
      }
    }
    const local = db.prepare('SELECT * FROM staff WHERE id = ?').get(String(id));
    if (local) {
      staff = local;
      break;
    }
  }
  return staff;
}

// 18a. Staff: Get own overtime logs + active IN_PROGRESS overtime
router.get('/staff/overtime', async (req, res) => {
  const { staffId, staffUuid, legacyCode } = req.query;
  try {
    const allLogs = await getAllOvertimeLogs({ bypassCache: true });
    const rawLogs = filterOvertimeForStaff(allLogs, [staffId, staffUuid, legacyCode]);
    if (isSupabaseConfigured && rawLogs.length > 0) {
      try {
        await resolveAttendancePhotoUrls(rawLogs, ['start_photo_url', 'end_photo_url']);
      } catch {}
    }
    // Mask silently cancelled overtime so staff does not see manager's silent cancellation
    const logs = rawLogs.map((l) => {
      if (l.silent_revoked || l.status === 'CANCELLED_SILENT') {
        return {
          ...l,
          status: l.previous_status || 'APPROVED',
          approved_minutes: l.previous_approved_minutes ?? l.requested_minutes,
          silent_revoked: undefined,
          previous_status: undefined,
          previous_approved_minutes: undefined
        };
      }
      return l;
    });
    const activeOvertime = logs.find((l) => l.status === 'IN_PROGRESS') || null;
    return res.json({
      success: true,
      todayWitaYmd: getWitaDateYMD(new Date()),
      activeOvertime,
      logs
    });
  } catch (err) {
    console.error('Error fetching staff overtime logs:', err);
    return res.status(500).json({ error: 'Gagal memuat riwayat lembur: ' + err.message });
  }
});

// 18b. Staff: Start Live Overtime (Same Day - Mandatory Start Photo)
router.post('/staff/overtime/start', async (req, res) => {
  const { staffId, staffUuid, legacyCode, reason, photoBase64 } = req.body;
  if (!photoBase64 || !String(photoBase64).startsWith('data:image')) {
    return res.status(400).json({ error: 'Foto datang lembur wajib diambil untuk pengajuan lembur hari ini.' });
  }
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) {
    return res.status(400).json({ error: 'Alasan / tugas lembur wajib diisi.' });
  }

  try {
    const staff = await resolveStaffRecordForOvertime(staffId, staffUuid, legacyCode);
    if (!staff) {
      return res.status(404).json({ error: 'Data karyawan tidak ditemukan.' });
    }

    const allLogs = await getAllOvertimeLogs({ bypassCache: true });
    const staffKeys = [staff.id, staff.uuid, staff.legacy_code, staffId, staffUuid, legacyCode];
    const existingActive = filterOvertimeForStaff(allLogs, staffKeys).find((l) => l.status === 'IN_PROGRESS');
    if (existingActive) {
      return res.status(400).json({ error: 'Anda masih memiliki sesi lembur yang sedang berjalan. Selesaikan & foto pulang terlebih dahulu.' });
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const todayWitaYmd = getWitaDateYMD(now);
    const startHm = getWitaTimeString(now);
    const photoUrl = await savePhoto(photoBase64, `overtime_in_${staff.legacy_code || staff.id}`);

    const entry = {
      id: `ot_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      staff_id: staff.legacy_code || staff.id,
      staff_uuid: staff.uuid || null,
      staff_name: staff.name,
      staff_venue: staff.venue || 'LuckyCat',
      staff_division: staff.division || '',
      staff_role: staff.role || 'Staff',
      mode: 'LIVE',
      overtime_date: todayWitaYmd,
      start_time: nowIso,
      end_time: null,
      start_time_hm: startHm,
      end_time_hm: null,
      start_photo_url: photoUrl,
      end_photo_url: null,
      reason: cleanReason,
      requested_minutes: 0,
      approved_minutes: null,
      status: 'IN_PROGRESS',
      manager_note: '',
      reviewed_by: null,
      reviewed_at: null,
      created_at: nowIso,
      updated_at: nowIso
    };

    const updated = await saveAllOvertimeLogs([entry, ...allLogs]);
    broadcastEvent('OVERTIME_UPDATE', { action: 'START', overtimeId: entry.id, staffId: entry.staff_id });

    const staffLogs = filterOvertimeForStaff(updated, staffKeys);
    if (isSupabaseConfigured) {
      try { await resolveAttendancePhotoUrls(staffLogs, ['start_photo_url', 'end_photo_url']); } catch {}
    }
    return res.json({ success: true, overtime: entry, activeOvertime: entry, logs: staffLogs });
  } catch (err) {
    console.error('Error starting live overtime:', err);
    return res.status(500).json({ error: 'Gagal memulai lembur: ' + err.message });
  }
});

// 18c. Staff: End Live Overtime (Same Day - Mandatory End Photo -> Sends to Manager as PENDING)
router.post('/staff/overtime/end', async (req, res) => {
  const { overtimeId, staffId, staffUuid, legacyCode, photoBase64, notes } = req.body;
  if (!photoBase64 || !String(photoBase64).startsWith('data:image')) {
    return res.status(400).json({ error: 'Foto pulang lembur wajib diambil untuk menyelesaikan lembur hari ini.' });
  }

  try {
    const allLogs = await getAllOvertimeLogs({ bypassCache: true });
    const keySet = new Set([staffId, staffUuid, legacyCode].filter(Boolean).map((k) => String(k).trim().toUpperCase()));

    const targetIndex = allLogs.findIndex((item) => {
      if (overtimeId && String(item.id) === String(overtimeId)) return item.status === 'IN_PROGRESS';
      const candidates = [item.staff_id, item.staff_uuid, item.legacy_code].filter(Boolean).map((k) => String(k).trim().toUpperCase());
      return item.status === 'IN_PROGRESS' && candidates.some((c) => keySet.has(c));
    });

    if (targetIndex === -1) {
      return res.status(404).json({ error: 'Sesi lembur aktif tidak ditemukan.' });
    }

    const target = allLogs[targetIndex];
    const now = new Date();
    const nowIso = now.toISOString();
    const endHm = getWitaTimeString(now);
    const startMs = new Date(target.start_time).getTime();
    const durationMinutes = Math.max(1, Math.round((now.getTime() - startMs) / 60000));
    const endPhotoUrl = await savePhoto(photoBase64, `overtime_out_${target.staff_id}`);

    const cleanExtraNote = String(notes || '').trim();
    const updatedItem = {
      ...target,
      end_time: nowIso,
      end_time_hm: endHm,
      end_photo_url: endPhotoUrl,
      requested_minutes: durationMinutes,
      reason: cleanExtraNote ? `${target.reason} (${cleanExtraNote})` : target.reason,
      status: 'PENDING',
      updated_at: nowIso
    };

    const nextLogs = [...allLogs];
    nextLogs[targetIndex] = updatedItem;
    await saveAllOvertimeLogs(nextLogs);
    broadcastEvent('OVERTIME_UPDATE', { action: 'END', overtimeId: updatedItem.id, staffId: updatedItem.staff_id });

    const staffLogs = filterOvertimeForStaff(nextLogs, [staffId, staffUuid, legacyCode, target.staff_id, target.staff_uuid]);
    if (isSupabaseConfigured) {
      try { await resolveAttendancePhotoUrls(staffLogs, ['start_photo_url', 'end_photo_url']); } catch {}
    }
    return res.json({ success: true, overtime: updatedItem, activeOvertime: null, logs: staffLogs });
  } catch (err) {
    console.error('Error ending live overtime:', err);
    return res.status(500).json({ error: 'Gagal menyelesaikan lembur: ' + err.message });
  }
});

// 18d. Staff: Retroactive Overtime Submission (Past Date Only - No Mandatory Photo, Required Date + Start/End Time)
router.post('/staff/overtime/retroactive', async (req, res) => {
  const { staffId, staffUuid, legacyCode, overtimeDate, startTime, endTime, reason, photoBase64 } = req.body;

  const cleanDate = String(overtimeDate || '').trim();
  const cleanStart = String(startTime || '').trim();
  const cleanEnd = String(endTime || '').trim();
  const cleanReason = String(reason || '').trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    return res.status(400).json({ error: 'Tanggal lembur wajib diisi dengan format yang valid.' });
  }
  if (!/^\d{2}:\d{2}$/.test(cleanStart) || !/^\d{2}:\d{2}$/.test(cleanEnd)) {
    return res.status(400).json({ error: 'Jam mulai dan jam selesai lembur wajib diisi (format HH:MM).' });
  }
  if (!cleanReason) {
    return res.status(400).json({ error: 'Alasan / keterangan lembur wajib diisi.' });
  }

  const todayWitaYmd = getWitaDateYMD(new Date());
  if (cleanDate >= todayWitaYmd) {
    return res.status(400).json({
      error: 'Pengajuan lembur di hari yang sama wajib menggunakan mode Live (Foto Datang & Foto Pulang). Pengajuan tanpa foto hanya untuk tanggal yang telah terlewat.'
    });
  }

  try {
    const staff = await resolveStaffRecordForOvertime(staffId, staffUuid, legacyCode);
    if (!staff) {
      return res.status(404).json({ error: 'Data karyawan tidak ditemukan.' });
    }

    const [sH, sM] = cleanStart.split(':').map(Number);
    const [eH, eM] = cleanEnd.split(':').map(Number);
    if (sH > 23 || sM > 59 || eH > 23 || eM > 59) {
      return res.status(400).json({ error: 'Format jam tidak valid.' });
    }

    const startIsoWita = `${cleanDate}T${cleanStart}:00+08:00`;
    const startMs = new Date(startIsoWita).getTime();

    // Handle overnight overtime (e.g., 21:00 -> 01:30 next calendar day)
    let endDateStr = cleanDate;
    if (eH * 60 + eM <= sH * 60 + sM) {
      const [y, m, d] = cleanDate.split('-').map(Number);
      const nextDay = new Date(Date.UTC(y, m - 1, d + 1, 12, 0, 0));
      endDateStr = `${nextDay.getUTCFullYear()}-${String(nextDay.getUTCMonth() + 1).padStart(2, '0')}-${String(nextDay.getUTCDate()).padStart(2, '0')}`;
    }
    const endIsoWita = `${endDateStr}T${cleanEnd}:00+08:00`;
    const endMs = new Date(endIsoWita).getTime();
    const durationMinutes = Math.round((endMs - startMs) / 60000);

    if (isNaN(durationMinutes) || durationMinutes <= 0 || durationMinutes > 24 * 60) {
      return res.status(400).json({ error: 'Durasi jam lembur tidak valid.' });
    }

    let optionalPhotoUrl = null;
    if (photoBase64 && String(photoBase64).startsWith('data:image')) {
      optionalPhotoUrl = await savePhoto(photoBase64, `overtime_retro_${staff.legacy_code || staff.id}`);
    }

    const nowIso = new Date().toISOString();
    const entry = {
      id: `ot_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      staff_id: staff.legacy_code || staff.id,
      staff_uuid: staff.uuid || null,
      staff_name: staff.name,
      staff_venue: staff.venue || 'LuckyCat',
      staff_division: staff.division || '',
      staff_role: staff.role || 'Staff',
      mode: 'RETROACTIVE',
      overtime_date: cleanDate,
      start_time: new Date(startMs).toISOString(),
      end_time: new Date(endMs).toISOString(),
      start_time_hm: cleanStart,
      end_time_hm: cleanEnd,
      start_photo_url: optionalPhotoUrl,
      end_photo_url: null,
      reason: cleanReason,
      requested_minutes: durationMinutes,
      approved_minutes: null,
      status: 'PENDING',
      manager_note: '',
      reviewed_by: null,
      reviewed_at: null,
      created_at: nowIso,
      updated_at: nowIso
    };

    const allLogs = await getAllOvertimeLogs({ bypassCache: true });
    const updated = await saveAllOvertimeLogs([entry, ...allLogs]);
    broadcastEvent('OVERTIME_UPDATE', { action: 'RETROACTIVE', overtimeId: entry.id, staffId: entry.staff_id });

    const staffLogs = filterOvertimeForStaff(updated, [staff.id, staff.uuid, staff.legacy_code, staffId, staffUuid, legacyCode]);
    if (isSupabaseConfigured) {
      try { await resolveAttendancePhotoUrls(staffLogs, ['start_photo_url', 'end_photo_url']); } catch {}
    }
    return res.json({ success: true, overtime: entry, logs: staffLogs });
  } catch (err) {
    console.error('Error submitting retroactive overtime:', err);
    return res.status(500).json({ error: 'Gagal mengirim pengajuan lembur susulan: ' + err.message });
  }
});

// 18e. Manager: Get all overtime logs
router.get('/manager/overtime', requireManager, async (req, res) => {
  try {
    const allLogs = await getAllOvertimeLogs({ bypassCache: true });
    const sorted = [...allLogs].sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
    if (isSupabaseConfigured && sorted.length > 0) {
      try {
        await resolveAttendancePhotoUrls(sorted, ['start_photo_url', 'end_photo_url']);
      } catch {}
    }
    return res.json({ success: true, logs: sorted });
  } catch (err) {
    console.error('Error fetching manager overtime logs:', err);
    return res.status(500).json({ error: 'Gagal memuat log lembur: ' + err.message });
  }
});

// 18f. Manager: Review overtime request (APPROVE_FULL | APPROVE_PARTIAL | REJECT | SILENT_CANCEL)
router.post('/manager/overtime/:id/review', requireManager, async (req, res) => {
  const targetId = String(req.params.id || '').trim();
  const { action, approvedMinutes, managerNote, reviewedBy } = req.body;

  if (!['APPROVE_FULL', 'APPROVE_PARTIAL', 'REJECT', 'SILENT_CANCEL'].includes(action)) {
    return res.status(400).json({ error: 'Aksi review lembur tidak valid.' });
  }

  try {
    const allLogs = await getAllOvertimeLogs({ bypassCache: true });
    const idx = allLogs.findIndex((item) => String(item.id) === targetId);
    if (idx === -1) {
      return res.status(404).json({ error: 'Data pengajuan lembur tidak ditemukan.' });
    }

    const item = allLogs[idx];
    const reqMins = Number(item.requested_minutes || 0);
    let nextStatus = item.status;
    let nextApprovedMins = item.approved_minutes;
    let silentMeta = {};

    if (action === 'APPROVE_FULL') {
      nextStatus = 'APPROVED';
      nextApprovedMins = reqMins;
      silentMeta = { silent_revoked: false };
    } else if (action === 'APPROVE_PARTIAL') {
      const mins = Math.round(Number(approvedMinutes));
      if (!Number.isFinite(mins) || mins <= 0 || mins > reqMins) {
        return res.status(400).json({
          error: `Menit ACC partial harus antara 1 hingga ${reqMins} menit.`
        });
      }
      nextStatus = mins === reqMins ? 'APPROVED' : 'PARTIAL';
      nextApprovedMins = mins;
      silentMeta = { silent_revoked: false };
    } else if (action === 'REJECT') {
      nextStatus = 'REJECTED';
      nextApprovedMins = 0;
      silentMeta = { silent_revoked: false };
    } else if (action === 'SILENT_CANCEL') {
      nextStatus = 'CANCELLED_SILENT';
      nextApprovedMins = 0;
      silentMeta = {
        silent_revoked: true,
        previous_status: item.status,
        previous_approved_minutes: item.approved_minutes,
        silent_revoked_at: new Date().toISOString(),
        silent_revoked_by: String(reviewedBy || '').trim() || 'Management'
      };
    }

    const nowIso = new Date().toISOString();
    const updatedItem = {
      ...item,
      ...silentMeta,
      status: nextStatus,
      approved_minutes: nextApprovedMins,
      manager_note: action === 'SILENT_CANCEL' ? (item.manager_note || '') : String(managerNote || '').trim(),
      reviewed_by: action === 'SILENT_CANCEL' ? (item.reviewed_by || 'Management') : (String(reviewedBy || '').trim() || 'Management'),
      reviewed_at: action === 'SILENT_CANCEL' ? (item.reviewed_at || nowIso) : nowIso,
      updated_at: nowIso
    };

    const nextLogs = [...allLogs];
    nextLogs[idx] = updatedItem;
    await saveAllOvertimeLogs(nextLogs);
    if (action !== 'SILENT_CANCEL') {
      broadcastEvent('OVERTIME_UPDATE', { action: 'REVIEW', overtimeId: updatedItem.id, status: nextStatus });
    }

    if (isSupabaseConfigured) {
      try { await resolveAttendancePhotoUrls([updatedItem], ['start_photo_url', 'end_photo_url']); } catch {}
    }
    await recordAuditLog({
      actor: auth?.reviewerName || 'Manager',
      role: auth?.role || 'MANAGER',
      action: 'OVERTIME_REVIEW',
      target: updatedItem?.staff_name || req.params.id,
      detail: `Status lembur: ${updatedItem?.status || req.body?.status || '-'}`
    }).catch(() => {});
    return res.json({ success: true, overtime: updatedItem });
  } catch (err) {
    console.error('Error reviewing overtime:', err);
    return res.status(500).json({ error: 'Gagal memproses persetujuan lembur: ' + err.message });
  }
});

// 18g. Manager: Manual Overtime Entry / Grant Overtime (for early arrival, verbal approvals, etc.)
router.post('/manager/overtime/manual', requireManager, async (req, res) => {
  const { staffId, overtimeDate, startTime, endTime, durationMinutes: rawDurationMins, reason, approvedMinutes, managerNote, reviewedBy } = req.body;
  const cleanDate = String(overtimeDate || '').trim();
  let cleanStart = String(startTime || '').trim();
  let cleanEnd = String(endTime || '').trim();
  const cleanReason = String(reason || '').trim();
  const directMins = rawDurationMins != null && rawDurationMins !== '' ? Math.round(Number(rawDurationMins)) : null;

  if (!staffId) return res.status(400).json({ error: 'Pilih karyawan terlebih dahulu.' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return res.status(400).json({ error: 'Tanggal lembur wajib diisi.' });
  if (!cleanReason) return res.status(400).json({ error: 'Alasan lembur wajib diisi.' });

  if (directMins != null && Number.isFinite(directMins) && directMins > 0 && directMins <= 24 * 60) {
    if (!/^\d{2}:\d{2}$/.test(cleanStart)) cleanStart = '09:00';
    if (!/^\d{2}:\d{2}$/.test(cleanEnd)) {
      const [sH, sM] = cleanStart.split(':').map(Number);
      const totalEndM = (sH * 60 + sM + directMins) % (24 * 60);
      cleanEnd = `${String(Math.floor(totalEndM / 60)).padStart(2, '0')}:${String(totalEndM % 60).padStart(2, '0')}`;
    }
  } else if (!/^\d{2}:\d{2}$/.test(cleanStart) || !/^\d{2}:\d{2}$/.test(cleanEnd)) {
    return res.status(400).json({ error: 'Jam mulai dan jam selesai (atau durasi menit) wajib diisi.' });
  }

  try {
    const staff = await resolveStaffRecordForOvertime(staffId, null, staffId);
    if (!staff) return res.status(404).json({ error: 'Data karyawan tidak ditemukan.' });

    const [sH, sM] = cleanStart.split(':').map(Number);
    const [eH, eM] = cleanEnd.split(':').map(Number);
    const startIsoWita = `${cleanDate}T${cleanStart}:00+08:00`;
    const startMs = new Date(startIsoWita).getTime();

    let endDateStr = cleanDate;
    if (eH * 60 + eM <= sH * 60 + sM) {
      const [y, m, d] = cleanDate.split('-').map(Number);
      const nextDay = new Date(Date.UTC(y, m - 1, d + 1, 12, 0, 0));
      endDateStr = `${nextDay.getUTCFullYear()}-${String(nextDay.getUTCMonth() + 1).padStart(2, '0')}-${String(nextDay.getUTCDate()).padStart(2, '0')}`;
    }
    const endIsoWita = `${endDateStr}T${cleanEnd}:00+08:00`;
    const endMs = new Date(endIsoWita).getTime();
    const durationMinutes = directMins && directMins > 0 ? directMins : Math.round((endMs - startMs) / 60000);

    if (isNaN(durationMinutes) || durationMinutes <= 0 || durationMinutes > 24 * 60) {
      return res.status(400).json({ error: 'Durasi jam lembur tidak valid.' });
    }

    const customApproved = approvedMinutes != null && approvedMinutes !== '' ? Math.round(Number(approvedMinutes)) : durationMinutes;
    const finalApproved = Math.min(durationMinutes, Math.max(1, customApproved));
    const finalStatus = finalApproved < durationMinutes ? 'PARTIAL' : 'APPROVED';
    const nowIso = new Date().toISOString();

    const entry = {
      id: `ot_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      staff_id: staff.legacy_code || staff.id,
      staff_uuid: staff.uuid || null,
      staff_name: staff.name,
      staff_venue: staff.venue || 'LuckyCat',
      staff_division: staff.division || '',
      staff_role: staff.role || 'Staff',
      mode: 'RETROACTIVE',
      overtime_date: cleanDate,
      start_time: new Date(startMs).toISOString(),
      end_time: new Date(endMs).toISOString(),
      start_time_hm: cleanStart,
      end_time_hm: cleanEnd,
      start_photo_url: null,
      end_photo_url: null,
      reason: cleanReason,
      requested_minutes: durationMinutes,
      approved_minutes: finalApproved,
      status: finalStatus,
      manager_note: String(managerNote || '').trim() || 'Dicatat & disetujui langsung oleh Manager',
      reviewed_by: String(reviewedBy || '').trim() || 'Management',
      reviewed_at: nowIso,
      created_at: nowIso,
      updated_at: nowIso
    };

    const allLogs = await getAllOvertimeLogs({ bypassCache: true });
    await saveAllOvertimeLogs([entry, ...allLogs]);
    broadcastEvent('OVERTIME_UPDATE', { action: 'MANUAL', overtimeId: entry.id, staffId: entry.staff_id });

    return res.json({ success: true, overtime: entry });
  } catch (err) {
    console.error('Error creating manual overtime:', err);
    return res.status(500).json({ error: 'Gagal mencatat lembur manual: ' + err.message });
  }
});

// 18h. Manager: Delete an overtime log entry
router.delete('/manager/overtime/:id', requireManager, async (req, res) => {
  const targetId = String(req.params.id || '').trim();
  try {
    const allLogs = await getAllOvertimeLogs({ bypassCache: true });
    const filtered = allLogs.filter((item) => String(item.id) !== targetId);
    await saveAllOvertimeLogs(filtered);
    broadcastEvent('OVERTIME_UPDATE', { action: 'DELETE', overtimeId: targetId });
    return res.json({ success: true, logs: filtered });
  } catch (err) {
    console.error('Error deleting overtime log:', err);
    return res.status(500).json({ error: 'Gagal menghapus log lembur: ' + err.message });
  }
});

// 18i. Manager Override: Edit Overtime, Points, and Leave/Cuti/Izin
router.patch('/manager/overtime/:id', requireManager, async (req, res) => {
  const targetId = String(req.params.id || '').trim();
  const pin = req.body?.pin || req.headers['x-admin-pin'] || req.headers['x-manager-pin'];
  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized || (auth.role !== 'MANAGER' && auth.role !== 'FULL_ADMIN')) {
    return res.status(403).json({ error: 'Akses ditolak: Hanya Operational Manager yang berwenang mengedit lembur.' });
  }
  try {
    const allLogs = await getAllOvertimeLogs({ bypassCache: true });
    const idx = allLogs.findIndex((item) => String(item.id) === targetId);
    if (idx === -1) return res.status(404).json({ error: 'Log lembur tidak ditemukan.' });

    const cur = allLogs[idx];
    const nextStatus = req.body.status || cur.status;
    const nextApprovedMins = req.body.approved_minutes != null ? Math.max(0, Math.round(Number(req.body.approved_minutes))) : cur.approved_minutes;
    const updatedItem = {
      ...cur,
      overtime_date: req.body.overtime_date || cur.overtime_date,
      status: nextStatus,
      approved_minutes: nextApprovedMins,
      requested_minutes: req.body.requested_minutes != null ? Math.max(0, Math.round(Number(req.body.requested_minutes))) : cur.requested_minutes,
      reason: req.body.reason != null ? String(req.body.reason).trim() : cur.reason,
      manager_note: req.body.manager_note != null ? String(req.body.manager_note).trim() : cur.manager_note,
      reviewed_by: auth.reviewerName || 'Operational Manager',
      updated_at: new Date().toISOString()
    };
    const nextLogs = [...allLogs];
    nextLogs[idx] = updatedItem;
    await saveAllOvertimeLogs(nextLogs);
    broadcastEvent('OVERTIME_UPDATE', { action: 'OVERRIDE', overtimeId: updatedItem.id, status: nextStatus });
    return res.json({ success: true, overtime: updatedItem });
  } catch (err) {
    return res.status(500).json({ error: 'Gagal mengubah log lembur: ' + err.message });
  }
});

router.patch('/points/:id', async (req, res) => {
  const { id } = req.params;
  const pin = req.body?.pin || req.headers['x-admin-pin'] || req.headers['x-manager-pin'];
  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized || (auth.role !== 'MANAGER' && auth.role !== 'FULL_ADMIN')) {
    return res.status(403).json({ error: 'Akses ditolak: Hanya Operational Manager yang berwenang mengedit poin.' });
  }
  try {
    const nextType = req.body.point_type === 'PLUS' ? 'PLUS' : 'MINUS';
    const rawVal = Math.abs(Math.round(Number(req.body.points || 0)));
    if (!Number.isFinite(rawVal) || rawVal <= 0) {
      return res.status(400).json({ error: 'Jumlah poin harus lebih dari 0.' });
    }
    const nextReason = String(req.body.reason || '').trim();
    const nowIso = new Date().toISOString();

    let updated = null;
    if (isSupabaseConfigured && supabase) {
      updated = await cloudDb.updateStaffPoint(id, {
        point_type: nextType,
        points: rawVal,
        reason: nextReason
      });
    }
    try {
      db.prepare('UPDATE staff_points SET point_type = ?, type = ?, points = ?, reason = ? WHERE id = ?')
        .run(nextType, nextType, rawVal, nextReason, id);
      if (!updated) {
        updated = db.prepare('SELECT * FROM staff_points WHERE id = ?').get(id);
      }
    } catch {
      try {
        db.prepare('UPDATE staff_points SET point_type = ?, points = ?, reason = ? WHERE id = ?')
          .run(nextType, rawVal, nextReason, id);
        if (!updated) {
          updated = db.prepare('SELECT * FROM staff_points WHERE id = ?').get(id);
        }
      } catch {}
    }

    if (!updated) return res.status(404).json({ error: 'Catatan poin tidak ditemukan.' });
    await recordAuditLog({
      actor: auth.reviewerName || 'Manager',
      role: auth.role || 'MANAGER',
      action: 'POINT_EDIT',
      target: updated.staff_name || id,
      detail: `Ubah poin menjadi ${nextType === 'PLUS' ? '+' : '-'}${rawVal} (${nextReason || '-'})`
    }).catch(() => {});
    broadcastEvent('POINT_UPDATE', { action: 'OVERRIDE', pointId: id });
    return res.json({ success: true, point: updated, updated_at: nowIso });
  } catch (err) {
    return res.status(500).json({ error: 'Gagal mengubah catatan poin: ' + err.message });
  }
});

router.patch('/leave-requests/:id', async (req, res) => {
  const { id } = req.params;
  const pin = req.body?.pin || req.headers['x-admin-pin'] || req.headers['x-manager-pin'];
  const auth = await verifyManagementAuth(pin);
  if (!auth.authorized || (auth.role !== 'MANAGER' && auth.role !== 'FULL_ADMIN')) {
    return res.status(403).json({ error: 'Akses ditolak: Hanya Operational Manager yang berwenang mengedit izin/cuti.' });
  }
  try {
    const nowIso = new Date().toISOString();
    const nextStatus = req.body.status || 'PENDING';
    const nextCategory = req.body.category || req.body.type || 'IZIN';
    const nextStartDate = req.body.start_date;
    const nextDays = req.body.total_days != null ? Math.max(1, Number(req.body.total_days)) : undefined;
    const nextApprovedDays = req.body.approved_days != null ? Math.max(0, Number(req.body.approved_days)) : nextDays;
    const nextReason = req.body.reason != null ? String(req.body.reason).trim() : undefined;
    const nextNote = req.body.manager_notes != null ? String(req.body.manager_notes).trim() : undefined;

    let updated = null;
    if (isSupabaseConfigured && supabase) {
      const patch = { status: nextStatus, category: nextCategory, updated_at: nowIso };
      if (nextStartDate) patch.start_date = nextStartDate;
      if (nextDays != null) {
        patch.total_days = nextDays;
        patch.requested_days = nextDays;
      }
      if (nextApprovedDays != null) patch.approved_days = nextApprovedDays;
      if (nextReason != null) patch.reason = nextReason;
      if (nextNote != null) patch.manager_notes = nextNote;
      updated = await cloudDb.updateLeaveRequest(id, patch);
    }

    try {
      if (db) {
        const curRow = db.prepare('SELECT * FROM leave_requests WHERE id = ?').get(id);
        if (curRow) {
          db.prepare(
            `UPDATE leave_requests SET status = ?, category = ?, start_date = ?, total_days = ?, approved_days = ?, reason = ?, manager_notes = ?, updated_at = ? WHERE id = ?`
          ).run(
            nextStatus,
            nextCategory,
            nextStartDate || curRow.start_date,
            nextDays ?? curRow.total_days,
            nextApprovedDays ?? curRow.approved_days,
            nextReason ?? curRow.reason,
            nextNote ?? curRow.manager_notes,
            nowIso,
            id
          );
          if (!updated) updated = db.prepare('SELECT * FROM leave_requests WHERE id = ?').get(id);
        }
      }
    } catch {}

    if (!updated) return res.status(404).json({ error: 'Pengajuan izin/cuti tidak ditemukan.' });

    if (nextStatus === 'APPROVED' && updated.category !== 'IZIN_PULANG_AWAL') {
      await applyApprovedLeaveToRoster(updated, auth.reviewerName).catch(() => {});
    } else {
      await removeLeaveFromRoster(updated).catch(() => {});
    }
    broadcastEvent('LEAVE_UPDATE', { action: 'OVERRIDE', leaveId: id, status: nextStatus });
    broadcastEvent('ROSTER_UPDATE', { action: 'LEAVE_OVERRIDE', staffId: updated.staff_id });
    await recordAuditLog({
      actor: auth?.reviewerName || 'Manager',
      role: auth?.role || 'MANAGER',
      action: 'LEAVE_EDIT',
      target: updated?.staff_name || req.params.id,
      detail: `Edit izin/cuti: ${updated?.category || updated?.type || ''} (${updated?.status || ''})`
    }).catch(() => {});
    return res.json({ success: true, leaveRequest: updated });
  } catch (err) {
    return res.status(500).json({ error: 'Gagal mengubah pengajuan izin/cuti: ' + err.message });
  }
});

// ============================================================================
// 19. ROSTER MINGGUAN, HAK CAPTAIN, TUKAR SHIFT, AUTO-AUDIT & PUSH REMINDERS
// ============================================================================

async function loadLiveSchedulesWithFloors() {
  if (isSupabaseConfigured) {
    await syncShiftSchedulesFromCloud().catch(() => {});
  }
  const floorsMap = await getScheduleFloorsMap().catch(() => ({}));
  const rows = db.prepare('SELECT * FROM shift_schedules ORDER BY venue ASC, division ASC, shift_number ASC').all();
  return rows.map((s) => ({
    ...s,
    venue: s.venue && s.venue.replace(/\s+/g, '').toLowerCase() === 'luckycat' ? 'LuckyCat' : s.venue,
    floor: floorsMap[String(s.id)] || ''
  }));
}

function isMockTestStaff(s) {
  return String(s?.name || '').trim().toLowerCase() === 'testt' || String(s?.pin || '').trim() === '9399';
}

async function loadAllActiveStaffBasic() {
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from('staff')
        .select('id, legacy_code, name, venue, division, role, department, shift_start, shift_end, is_active, created_at')
        .eq('is_active', true)
        .order('venue', { ascending: true })
        .order('name', { ascending: true });
      if (!error && Array.isArray(data) && data.length > 0) {
        return data
          .filter((s) => !isMockTestStaff(s))
          .map((s) => ({ ...s, id: s.legacy_code || s.id, uuid: s.id }));
      }
    } catch {}
  }
  return db
    .prepare('SELECT id, name, venue, division, role, department, shift_start, shift_end, is_active, created_at FROM staff WHERE is_active = 1 ORDER BY venue ASC, division ASC, name ASC')
    .all()
    .filter((s) => !isMockTestStaff(s));
}

// 19a. Captain Roster Permission Management
router.get('/roster/captains', async (req, res) => {
  try {
    const captains = await getRosterCaptains();
    res.json({ captains });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/roster/captains', requireManager, async (req, res) => {
  try {
    const { staffIds, staffId, isCaptain } = req.body || {};
    let updated;
    if (Array.isArray(staffIds)) {
      updated = await setRosterCaptains(staffIds);
    } else if (staffId) {
      const current = new Set(await getRosterCaptains());
      if (isCaptain) current.add(String(staffId));
      else current.delete(String(staffId));
      updated = await setRosterCaptains(Array.from(current));
    } else {
      return res.status(400).json({ error: 'staffIds atau staffId wajib diisi.' });
    }
    broadcastEvent('STAFF_UPDATE', { action: 'CAPTAINS_UPDATED', captains: updated });
    res.json({ success: true, captains: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/roster/staff-division', requireManager, async (req, res) => {
  try {
    const { staffId, rosterDivision } = req.body || {};
    if (!staffId) return res.status(400).json({ error: 'staffId wajib diisi.' });
    const divisionsMap = await setStaffRosterDivision(staffId, rosterDivision);

    staffPinCache.clear();
    broadcastEvent('STAFF_UPDATE', { action: 'ROSTER_DIVISION_UPDATED', staffId, rosterDivision });
    res.json({ success: true, divisionsMap });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/staff/:id/assignment', requireManager, async (req, res) => {
  const { id } = req.params;
  const { venue, division, role } = req.body || {};
  try {
    const normVenue = venue && venue.replace(/\s+/g, '').toLowerCase() === 'luckycat' ? 'LuckyCat' : venue;
    if (normVenue || division || role) {
      db.prepare(`
        UPDATE staff SET
          venue = COALESCE(?, venue),
          division = COALESCE(?, division),
          department = COALESCE(?, department),
          role = COALESCE(?, role)
        WHERE id = ? OR uuid = ?
      `).run(normVenue || null, division || null, division || null, role || null, id, id);
    }

    if (isSupabaseConfigured) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
      const upd = { updated_at: new Date().toISOString() };
      if (normVenue) upd.venue = normVenue;
      if (division) { upd.division = division; upd.department = division; }
      if (role) upd.role = role;
      let q = supabase.from('staff').update(upd);
      q = isUuid ? q.eq('id', id) : q.eq('legacy_code', id);
      await q;
    }

    if (division) {
      await setStaffRosterDivision(id, '').catch(() => {});
    }

    staffPinCache.clear();
    broadcastEvent('STAFF_UPDATE', { action: 'ASSIGNMENT_UPDATED', staffId: id, venue: normVenue, division, role });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 19b. Get Weekly Roster + Connected Schedules + Swaps (with Approved Leaves Overlaid)
async function loadAllLeaveRequestsSafe() {
  if (isSupabaseConfigured) {
    try {
      const list = await cloudDb.getSetting('leave_requests');
      if (Array.isArray(list) && list.length > 0) return list;
    } catch {}
  }
  const local = getSetting('leave_requests');
  return Array.isArray(local) ? local : [];
}

router.get('/roster', async (req, res) => {
  try {
    const weekStart = req.query.weekStart || getDefaultRosterStartYMD(getWitaDateYMD());
    const [rawWeekData, schedules, captains, swaps, leaves, allStaff, flexibleStaffIds, approvalsMap, staffBlocksMap] = await Promise.all([
      getRosterWeek(weekStart),
      loadLiveSchedulesWithFloors(),
      getRosterCaptains(),
      getSwapRequests(),
      loadAllLeaveRequestsSafe(),
      loadAllActiveStaffBasic(),
      getEligibleFlexible9hStaff(),
      getRosterWeekApprovals(),
      readStaffBlocks().catch(() => ({}))
    ]);
    const weekWithLeaves = overlayApprovedLeavesOnRosterWeek(rawWeekData, leaves, allStaff, flexibleStaffIds);
    const weekData = overlayStaffBlocksOnRosterWeek(weekWithLeaves, staffBlocksMap, allStaff);
    const weekApprovals = {};
    const prefix = `${weekData.weekStart}::`;
    for (const [k, v] of Object.entries(approvalsMap || {})) {
      if (k.startsWith(prefix)) weekApprovals[k.slice(prefix.length)] = v;
    }
    const mCfgForRoster = await readMasterSettings().catch(() => ({}));
    res.json({
      ...weekData,
      schedules,
      captains,
      swaps,
      approvals: weekApprovals,
      splitConfig: {
        s1Start: mCfgForRoster.cs_split_session1_start || '10:00',
        s1End: mCfgForRoster.cs_split_session1_end || '15:00',
        s2Start: mCfgForRoster.cs_split_session2_start || '22:00',
        s2End: mCfgForRoster.cs_split_session2_end || '03:00'
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 19c. Bulk Save Weekly Roster (Captain / Manager)
router.post('/roster/bulk', requireManagerOrCaptain, async (req, res) => {
  try {
    const { weekStart, entries, updatedBy, isManager } = req.body || {};
    if (!Array.isArray(entries)) {
      return res.status(400).json({ error: 'entries harus berupa array.' });
    }
    const targetWeek = weekStart || getDefaultRosterStartYMD(getWitaDateYMD());
    const [leaves, allStaff, flexibleStaffIds, approvalsMap] = await Promise.all([
      loadAllLeaveRequestsSafe(),
      loadAllActiveStaffBasic(),
      getEligibleFlexible9hStaff(),
      getRosterWeekApprovals()
    ]);
    if (!isManager) {
      const staffById = new Map();
      for (const s of allStaff) {
        [s.id, s.uuid, s.legacy_code].filter(Boolean).forEach((k) => staffById.set(String(k), s));
      }
      for (const item of entries) {
        const st = staffById.get(String(item?.staffId));
        if (!st) continue;
        const app = getEffectiveWeekDivisionApproval(approvalsMap, targetWeek, st.venue, st.division);
        if (app.status === 'PUBLISHED') {
          return res.status(403).json({
            error: `Roster ${st.division} minggu ${targetWeek} sudah di-ACC Manager & Terpublish. Hanya Manager yang bisa mengubah.`
          });
        }
      }
    }
    const rawResult = await saveRosterEntriesBulk({
      weekStart: targetWeek,
      entries,
      updatedBy: updatedBy || 'Captain',
      approvedLeaves: leaves,
      staffList: allStaff,
      flexibleStaffIds
    });
    const result = overlayApprovedLeavesOnRosterWeek(rawResult, leaves, allStaff, flexibleStaffIds);
    try {
      const staffByIdForFloor = new Map();
      for (const s of allStaff) {
        [s.id, s.uuid, s.legacy_code].filter(Boolean).forEach((k) => staffByIdForFloor.set(String(k), s));
      }
      const actorName = updatedBy || (isManager ? 'Manager' : 'Captain');
      for (const item of entries) {
        if (!item?.date || !item?.staffId) continue;
        const stObj = staffByIdForFloor.get(String(item.staffId));
        if (!stObj) continue;
        const isLcSrv = String(stObj.venue || '').toLowerCase().includes('luckycat') && String(stObj.division || '').toLowerCase().includes('server');
        if (!isLcSrv) continue;
        const isNonWork = Boolean(item.isOff || item.isAlpha || item.leaveType || ['OFF', 'ALPHA', 'CUTI', 'IZIN', 'SAKIT'].includes(String(item.label || '').toUpperCase()));
        const keepFloor = isNonWork ? null : normalizeRosterFloorKey(item.floor);
        const keepShift = isNonWork ? null : normalizeRosterShiftBucket(item.startTime, item.label);
        await removeStaffFromOtherFloorPlans({
          date: String(item.date).slice(0, 10),
          staffId: String(stObj.id),
          staffName: stObj.name,
          keepFloor,
          keepShift,
          actor: actorName
        });
      }
    } catch (fpErr) {
      console.warn('Floor plan sync from roster bulk note:', fpErr.message);
    }
    broadcastEvent('ROSTER_UPDATE', { weekStart: result.weekStart });
    await recordAuditLog({
      actor: updatedBy || (isManager ? 'Manager' : 'Captain'),
      role: isManager ? 'MANAGER' : 'CAPTAIN',
      action: 'ROSTER_EDIT',
      target: `${entries.length} sel roster (${weekStart || ''})`,
      detail: entries.slice(0, 3).map((e) => `${e.date}: ${e.label || (e.isOff ? 'OFF' : '-')}${e.isCustom ? ' [Custom]' : ''}`).join(', ')
    }).catch(() => {});
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 19c2. Captain Submit Weekly Roster for Manager Approval
router.post('/roster/submit', requireManagerOrCaptain, async (req, res) => {
  try {
    const { weekStart, venue, division, submittedBy } = req.body || {};
    if (!weekStart || !division) {
      return res.status(400).json({ error: 'weekStart dan division wajib diisi.' });
    }
    const approvalsMap = await getRosterWeekApprovals();
    const divKey = getRosterApprovalKey(venue, division);
    const fullKey = `${weekStart}::${divKey}`;
    const existing = getEffectiveWeekDivisionApproval(approvalsMap, weekStart, venue, division);
    if (existing.status === 'PUBLISHED') {
      return res.status(403).json({ error: 'Roster minggu ini sudah di-ACC & Terpublish.' });
    }
    const record = {
      status: 'PENDING_MANAGER',
      submittedBy: submittedBy || 'Captain',
      submittedAt: new Date().toISOString()
    };
    approvalsMap[fullKey] = record;
    await saveRosterWeekApprovals(approvalsMap);
    broadcastEvent('ROSTER_UPDATE', { weekStart });
    await recordAuditLog({
      actor: record?.approvedBy || 'Manager',
      role: 'MANAGER',
      action: 'ROSTER_APPROVE',
      target: divKey,
      detail: `ACC & publish roster minggu ${record?.weekStart || ''}`
    }).catch(() => {});
    res.json({ success: true, divKey, approval: record });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 19c3. Manager Approve & Publish (or Request Revision) Weekly Roster
router.post('/roster/approve', requireManager, async (req, res) => {
  try {
    const { weekStart, venue, division, decision, approvedBy, note } = req.body || {};
    if (!weekStart || !division) {
      return res.status(400).json({ error: 'weekStart dan division wajib diisi.' });
    }
    const approvalsMap = await getRosterWeekApprovals();
    const divKey = getRosterApprovalKey(venue, division);
    const fullKey = `${weekStart}::${divKey}`;
    const prev = approvalsMap[fullKey] || {};
    const nextStatus = decision === 'PUBLISH' ? 'PUBLISHED' : 'DRAFT';
    const record = {
      ...prev,
      status: nextStatus,
      approvedBy: approvedBy || 'Manager',
      approvedAt: new Date().toISOString(),
      note: note || ''
    };
    approvalsMap[fullKey] = record;
    await saveRosterWeekApprovals(approvalsMap);
    broadcastEvent('ROSTER_UPDATE', { weekStart });
    res.json({ success: true, divKey, approval: record });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 19c4. List ALL Pending Weekly Roster Submissions across all weeks (for Manager notification badge & quick ACC queue)
router.get('/roster/pending-approvals', async (req, res) => {
  try {
    const approvalsMap = await getRosterWeekApprovals();
    const pending = [];
    for (const [fullKey, rec] of Object.entries(approvalsMap || {})) {
      if (rec?.status !== 'PENDING_MANAGER') continue;
      const parts = fullKey.split('::');
      if (parts.length < 3) continue;
      const [weekStart, venue, division] = parts;
      const dEnd = new Date(`${weekStart}T12:00:00Z`);
      dEnd.setUTCDate(dEnd.getUTCDate() + 6);
      const weekEnd = !isNaN(dEnd.getTime()) ? dEnd.toISOString().slice(0, 10) : weekStart;
      pending.push({
        fullKey,
        weekStart,
        weekEnd,
        venue,
        division,
        submittedBy: rec.submittedBy || 'Captain',
        submittedAt: rec.submittedAt || null
      });
    }
    pending.sort((a, b) => a.weekStart.localeCompare(b.weekStart) || a.division.localeCompare(b.division));
    res.json({ pendingApprovals: pending });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 19d. Copy Previous Week Roster
router.post('/roster/copy-prev', requireManagerOrCaptain, async (req, res) => {
  try {
    const { weekStart, staffIds, updatedBy } = req.body || {};
    const result = await copyPreviousWeekRoster({
      weekStart: weekStart || getDefaultRosterStartYMD(getWitaDateYMD()),
      staffIds: Array.isArray(staffIds) ? staffIds : [],
      updatedBy: updatedBy || 'Captain'
    });
    broadcastEvent('ROSTER_UPDATE', { weekStart: result.weekStart });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 19e. Staff Portal: My Weekly Roster + My Swap Requests
router.get('/roster/my', async (req, res) => {
  try {
    const { staffId, weekStart } = req.query;
    if (!staffId) return res.status(400).json({ error: 'staffId wajib diisi.' });
    const targetWeek = weekStart || getDefaultRosterStartYMD(getWitaDateYMD());
    const [rawWeekData, schedules, allSwaps, leaves, allStaff, flexibleStaffIds, approvalsMap] = await Promise.all([
      getRosterWeek(targetWeek),
      loadLiveSchedulesWithFloors(),
      getSwapRequests(),
      loadAllLeaveRequestsSafe(),
      loadAllActiveStaffBasic(),
      getEligibleFlexible9hStaff(),
      getRosterWeekApprovals()
    ]);
    const weekData = overlayApprovedLeavesOnRosterWeek(rawWeekData, leaves, allStaff, flexibleStaffIds);

    const staffRow = allStaff.find(
      (s) => String(s.id) === String(staffId) || String(s.uuid) === String(staffId) || String(s.legacy_code) === String(staffId)
    ) || db.prepare('SELECT id, uuid, venue, division FROM staff WHERE id = ? OR uuid = ? LIMIT 1').get(staffId, staffId);
    const ids = [String(staffId), staffRow?.id, staffRow?.uuid, staffRow?.legacy_code].filter(Boolean).map(String);
    let myDays = {};
    for (const id of ids) {
      if (weekData.entriesByStaff[id]) {
        myDays = weekData.entriesByStaff[id];
        break;
      }
    }

    const approval = staffRow
      ? getEffectiveWeekDivisionApproval(approvalsMap, targetWeek, staffRow.venue, staffRow.division)
      : { status: 'PUBLISHED' };
    if (approval.status !== 'PUBLISHED') {
      const filteredDays = {};
      for (const [dKey, cell] of Object.entries(myDays)) {
        if (cell?.lockedByLeave || cell?.lockedByFlexible) {
          filteredDays[dKey] = cell;
        }
      }
      myDays = filteredDays;
    }

    const mCfgForMy = await readMasterSettings().catch(() => ({}));
    const mySwaps = allSwaps.filter((sw) => ids.includes(String(sw.requesterId)) || ids.includes(String(sw.targetStaffId)));
    res.json({
      weekStart: weekData.weekStart,
      dates: weekData.dates,
      myDays,
      schedules,
      swaps: mySwaps,
      approvalStatus: approval.status,
      splitConfig: {
        s1Start: mCfgForMy.cs_split_session1_start || '10:00',
        s1End: mCfgForMy.cs_split_session1_end || '15:00',
        s2Start: mCfgForMy.cs_split_session2_start || '22:00',
        s2End: mCfgForMy.cs_split_session2_end || '03:00'
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 19e2. Captain View: Division Leave Requests (Who, Status, Reason)
router.get('/roster/captain-leaves', async (req, res) => {
  try {
    const { staffId } = req.query;
    if (!staffId) return res.status(400).json({ error: 'staffId wajib diisi.' });
    const [allStaff, leaves, divMap] = await Promise.all([
      loadAllActiveStaffBasic(),
      loadAllLeaveRequestsSafe(),
      getRosterDivisionsMap().catch(() => ({}))
    ]);
    const cap = allStaff.find(
      (s) => String(s.id) === String(staffId) || String(s.uuid) === String(staffId) || String(s.legacy_code) === String(staffId)
    );
    if (!cap) return res.json({ leaves: [] });
    const capDiv = resolveEffectiveRosterDivision(cap, divMap);
    const isCS = String(capDiv || '').toLowerCase().includes('cleaning');
    const isLCServerCap = String(cap.venue || '').replace(/\s+/g, '').toLowerCase() === 'luckycat' && String(capDiv || '').trim().toLowerCase() === 'server';

    const allowedIds = new Set();
    for (const s of allStaff) {
      const tDiv = resolveEffectiveRosterDivision(s, divMap);
      const match = isCS
        ? String(tDiv || '').toLowerCase().includes('cleaning')
        : isLCServerCap
          ? (s.venue === cap.venue && (tDiv === 'Server' || tDiv === 'Cashier'))
          : (s.venue === cap.venue && tDiv === capDiv);
      if (match) {
        [s.id, s.uuid, s.legacy_code].filter(Boolean).forEach((k) => allowedIds.add(String(k)));
      }
    }

    const filtered = (leaves || [])
      .filter((lv) => allowedIds.has(String(lv.staff_id)))
      .map((lv) => ({
        id: lv.id,
        staff_id: lv.staff_id,
        staff_name: lv.staff_name || 'Staff',
        staff_division: lv.staff_division || '',
        type: lv.type || lv.category || 'IZIN',
        category: lv.category || '',
        start_date: lv.approved_start_date || lv.start_date || lv.date || '',
        end_date: lv.approved_end_date || lv.end_date || lv.start_date || lv.date || '',
        status: String(lv.status || 'PENDING').toUpperCase(),
        reason: lv.reason || '-',
        reviewed_by: lv.reviewed_by || '',
        created_at: lv.created_at || ''
      }))
      .sort((a, b) => String(b.start_date || b.created_at).localeCompare(String(a.start_date || a.created_at)));

    res.json({ leaves: filtered });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 19f. Sudden Shift Swap Requests (Mandatory Reason + Manager ACC)
router.get('/roster/swaps', async (req, res) => {
  try {
    const swaps = await getSwapRequests();
    res.json({ swaps });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/roster/swaps', async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.requesterId || !body.date || !String(body.reason || '').trim()) {
      return res.status(400).json({ error: 'Staff, tanggal, dan alasan tukar shift wajib diisi.' });
    }
    const swapDateStr = String(body.date).slice(0, 10);
    const todayWita = getWitaDateYMD(new Date());
    if (swapDateStr <= todayWita) {
      return res.status(400).json({ error: 'Tukar shift tidak boleh dilakukan di hari yang sama atau tanggal yang sudah lewat.' });
    }
    const nowMs = Date.now();
    const candidateTimes = [body.fromStartTime, body.toStartTime]
      .filter((t) => typeof t === 'string' && /^\d{1,2}:\d{2}/.test(t.trim()))
      .map((t) => {
        const [hh, mm] = t.trim().slice(0, 5).split(':').map(Number);
        return new Date(`${swapDateStr}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+08:00`).getTime();
      })
      .filter((ms) => Number.isFinite(ms));
    const earliestShiftMs = candidateTimes.length > 0
      ? Math.min(...candidateTimes)
      : new Date(`${swapDateStr}T09:00:00+08:00`).getTime();
    if (earliestShiftMs - nowMs < 12 * 3600 * 1000) {
      return res.status(400).json({ error: 'Pengajuan tukar shift wajib dilakukan minimal 12 jam sebelum jam shift dimulai.' });
    }
    const created = await createSwapRequest(body);
    if (created.targetStaffId) {
      const targetIds = new Set([String(created.targetStaffId)]);
      try {
        let allStaff = [];
        if (isSupabaseConfigured) {
          allStaff = await cloudDb.getStaff('ALL');
        } else {
          allStaff = db.prepare('SELECT id, uuid, code, legacy_code, name FROM staff').all();
        }
        const match = (allStaff || []).find((s) =>
          String(s.id || '') === String(created.targetStaffId) ||
          String(s.uuid || '') === String(created.targetStaffId) ||
          String(s.code || '') === String(created.targetStaffId) ||
          String(s.legacy_code || '') === String(created.targetStaffId) ||
          (created.targetStaffName && String(s.name || '').toLowerCase() === String(created.targetStaffName).toLowerCase())
        );
        if (match) {
          [match.id, match.uuid, match.code, match.legacy_code].filter(Boolean).forEach((v) => targetIds.add(String(v)));
        }
      } catch {}
      await sendPushNotification({
        staffIds: Array.from(targetIds),
        title: `🔄 Ajakan Tukar Shift dari ${created.requesterName}`,
        body: `${created.requesterName} mengajak tukar shift tgl ${created.date} (${created.fromLabel} ⇄ ${created.toLabel}). Buka Jadwal Saya untuk Setuju/Tolak.`,
        url: '/',
        tag: `swap-peer-${created.id}`
      }).catch(() => {});
    }
    broadcastEvent('ROSTER_SWAP_UPDATE', { action: 'CREATED', swap: created });
    res.json({ success: true, swap: created });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function syncSwapOpenShifts(updated) {
  if (!updated || updated.status !== 'APPROVED') return;
  try {
    const syncOpenShift = async (targetId, newStart, newEnd, newLabel) => {
      if (!targetId || !newStart || !newEnd || !updated.date) return;
      if (isSupabaseConfigured && supabase) {
        const { data: openLogs } = await supabase
          .from('attendance_logs')
          .select('id, notes')
          .eq('staff_id', targetId)
          .eq('shift_date', updated.date)
          .neq('status', 'COMPLETED');
        for (const row of openLogs || []) {
          let parsed = {};
          try {
            parsed = typeof row.notes === 'string' && row.notes.startsWith('{') ? JSON.parse(row.notes) : {};
          } catch {}
          parsed.scheduled_start = newStart;
          parsed.scheduled_end = newEnd;
          if (newLabel) parsed.scheduled_shift_name = newLabel;
          parsed.swap_synced_at = new Date().toISOString();
          await supabase
            .from('attendance_logs')
            .update({ notes: JSON.stringify(parsed), updated_at: new Date().toISOString() })
            .eq('id', row.id);
        }
      }
      try {
        const localRows = db.prepare(`SELECT id, notes FROM shifts WHERE staff_id = ? AND date = ? AND status != 'COMPLETED'`).all(targetId, updated.date);
        for (const lr of localRows || []) {
          let parsed = {};
          try {
            parsed = typeof lr.notes === 'string' && lr.notes.startsWith('{') ? JSON.parse(lr.notes) : {};
          } catch {}
          parsed.scheduled_start = newStart;
          parsed.scheduled_end = newEnd;
          if (newLabel) parsed.scheduled_shift_name = newLabel;
          db.prepare(`UPDATE shifts SET notes = ?, updated_at = datetime('now') WHERE id = ?`).run(JSON.stringify(parsed), lr.id);
        }
      } catch {}
    };

    await Promise.all([
      syncOpenShift(updated.requesterId, updated.toStartTime, updated.toEndTime, updated.toLabel),
      syncOpenShift(updated.targetStaffId, updated.fromStartTime, updated.fromEndTime, updated.fromLabel)
    ]);
    broadcastEvent('SHIFT_UPDATE', { action: 'SWAP_SYNC', date: updated.date });
  } catch (syncErr) {
    console.warn('Swap open shift sync note:', syncErr.message);
  }
  broadcastEvent('ROSTER_UPDATE', { date: updated.date });
}

router.put('/roster/swaps/:id/peer-respond', async (req, res) => {
  try {
    const { id } = req.params;
    const { decision, note } = req.body || {};
    if (!['APPROVED', 'REJECTED'].includes(String(decision))) {
      return res.status(400).json({ error: 'Decision harus APPROVED atau REJECTED.' });
    }
    const updated = await respondPeerSwapRequest({ id, decision, note });
    const notifyIds = updated.status === 'APPROVED'
      ? [updated.requesterId, updated.targetStaffId].filter(Boolean)
      : [updated.requesterId].filter(Boolean);
    await sendPushNotification({
      staffIds: notifyIds,
      title: updated.status === 'APPROVED' ? '✅ Tukar Shift Disetujui' : '❌ Ajakan Tukar Shift Ditolak',
      body: updated.status === 'APPROVED'
        ? `Tukar shift tgl ${updated.date} (${updated.requesterName} ⇄ ${updated.targetStaffName || 'Rekan'}) disetujui kedua belah pihak. Roster otomatis diperbarui.`
        : `${updated.targetStaffName || 'Rekan'} menolak ajakan tukar shift tgl ${updated.date}.`,
      url: '/',
      tag: `swap-peer-res-${updated.id}`
    }).catch(() => {});

    broadcastEvent('ROSTER_SWAP_UPDATE', { action: 'PEER_RESPONDED', swap: updated });
    if (updated.status === 'APPROVED') {
      await syncSwapOpenShifts(updated);
    }
    res.json({ success: true, swap: updated });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/roster/swaps/:id/review', requireManager, async (req, res) => {
  try {
    const { id } = req.params;
    const { decision, reviewedBy, reviewNote } = req.body || {};
    if (!['APPROVED', 'REJECTED'].includes(String(decision))) {
      return res.status(400).json({ error: 'Decision harus APPROVED atau REJECTED.' });
    }
    const updated = await reviewSwapRequest({ id, decision, reviewedBy, reviewNote });

    const notifyIds = [updated.requesterId, updated.targetStaffId].filter(Boolean);
    await sendPushNotification({
      staffIds: notifyIds,
      title: updated.status === 'APPROVED' ? '✅ Tukar Shift Disetujui Management' : '❌ Tukar Shift Ditolak Management',
      body: updated.status === 'APPROVED'
        ? `Tukar shift tgl ${updated.date} (${updated.requesterName} ⇄ ${updated.targetStaffName || 'Baru'}) disetujui ${updated.reviewedBy}. Roster otomatis diperbarui.`
        : `Pengajuan tukar shift tgl ${updated.date} ditolak Management${updated.reviewNote ? ': ' + updated.reviewNote : '.'}`,
      url: '/',
      tag: `swap-review-${updated.id}`
    }).catch(() => {});

    broadcastEvent('ROSTER_SWAP_UPDATE', { action: 'REVIEWED', swap: updated });
    await recordAuditLog({
      actor: reviewedBy || req.headers['x-manager-name'] || 'Manager',
      role: 'MANAGER',
      action: 'SWAP_REVIEW',
      target: `${updated.requesterName || '-'} ⇄ ${updated.targetStaffName || '-'}`,
      detail: `${decision === 'APPROVED' ? 'ACC' : 'Tolak'} tukar shift tgl ${updated.date}${reviewNote ? ` · ${reviewNote}` : ''}`
    }).catch(() => {});
    if (updated.status === 'APPROVED') {
      await syncSwapOpenShifts(updated);
    }
    res.json({ success: true, swap: updated });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 19g. Auto-Audit: Roster Expected vs Real Attendance
router.get('/roster/audit', async (req, res) => {
  try {
    const todayYMD = getWitaDateYMD();
    const startDate = req.query.startDate || getMondayOfWeekYMD(todayYMD);
    const endDate = req.query.endDate || todayYMD;
    const venueFilter = req.query.venue || 'ALL';
    const divisionFilter = req.query.division || 'ALL';

    const [allStaff, schedules, allWeeks, staffBlocksMap, masterSettings] = await Promise.all([
      loadAllActiveStaffBasic(),
      loadLiveSchedulesWithFloors(),
      getAllRosterWeeks(),
      readStaffBlocks().catch(() => ({})),
      readMasterSettings().catch(() => null)
    ]);

    const staffList = allStaff.filter((s) => {
      if (venueFilter !== 'ALL' && s.venue !== venueFilter) return false;
      if (divisionFilter !== 'ALL' && s.division !== divisionFilter) return false;
      return true;
    });

    let shifts = [];
    if (isSupabaseConfigured) {
      try {
        const { data, error: attErr } = await fetchAllSupabasePages(() =>
          supabase
            .from('attendance_logs')
            .select('id, staff_id, shift_date, status, notes')
            .gte('shift_date', startDate)
            .lte('shift_date', endDate)
            .order('shift_date', { ascending: true })
            .order('id', { ascending: true })
        );
        if (attErr) throw attErr;
        if (Array.isArray(data)) {
          shifts = data.map((r) => {
            let n = {};
            try { n = typeof r.notes === 'string' ? JSON.parse(r.notes) : (r.notes || {}); } catch {}
            return { ...r, date: r.shift_date, scheduled_start: n.scheduled_start || null };
          });
        }
      } catch (attErr) {
        console.warn('roster audit attendance_logs fetch err:', attErr.message);
      }
    } else {
      shifts = db.prepare('SELECT id, staff_id, date, scheduled_start, status FROM shifts WHERE date >= ? AND date <= ?').all(startDate, endDate);
    }

    let leaves = [];
    if (isSupabaseConfigured) {
      try {
        leaves = (await cloudDb.getLeaveRequests({})) || [];
      } catch {}
    }
    if (!Array.isArray(leaves) || leaves.length === 0) {
      leaves = getSetting('leave_requests') || [];
    }

    const auditPayrollCfg = normalizePayrollConfig(masterSettings, String(startDate || '').slice(0, 7));
    const audit = computeRosterAudit({
      startDate,
      endDate,
      staffList,
      shifts,
      leaves,
      allWeeks,
      schedules,
      defaultExpectedDays: auditPayrollCfg.divisorDays
    });

    if (audit && Array.isArray(audit.rows) && staffBlocksMap && Object.keys(staffBlocksMap).length > 0) {
      let extraAlpa = 0;
      const staffById = new Map();
      staffList.forEach((s) => {
        [s.id, s.uuid, s.legacy_code].filter(Boolean).forEach((k) => staffById.set(String(k), s));
      });
      for (const row of audit.rows) {
        const stObj = staffById.get(String(row.staffId)) || { id: row.staffId };
        const dm = row.dailyMatrix || {};
        for (const d of audit.dates || []) {
          const blk = getActiveBlockForStaff(stObj, staffBlocksMap, d);
          if (!blk) continue;
          const prev = dm[d] || {};
          if (prev.status === 'LEAVE' || prev.status === 'IZIN' || prev.status === 'SAKIT' || prev.status === 'CUTI') continue;
          if (prev.status !== 'ALPA') {
            row.alpaDays = (row.alpaDays || 0) + 1;
            extraAlpa += 1;
          }
          dm[d] = {
            ...prev,
            status: 'ALPA',
            label: 'ALPHA',
            isBlocked: true,
            blockStartDate: blk.startDate,
            blockEndDate: blk.endDate,
            blockReason: blk.reason || '',
            note: blk.reason ? `Diblokir: ${blk.reason}` : 'Diblokir Management'
          };
        }
        row.dailyMatrix = dm;
      }
      if (audit.summary) {
        audit.summary.alpa = (audit.summary.alpa || 0) + extraAlpa;
      }
    }

    res.json(audit);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 19h. Push Notification Shift Reminders (Cron endpoint + internal 10m scheduler)
export async function triggerShiftRemindersCycle() {
  const todayYMD = getWitaDateYMD();
  const [allStaff, schedules] = await Promise.all([
    loadAllActiveStaffBasic(),
    loadLiveSchedulesWithFloors()
  ]);

  let shiftsToday = [];
  if (isSupabaseConfigured) {
    try {
      const { data } = await supabase
        .from('attendance_logs')
        .select('id, staff_id, shift_date, status')
        .eq('shift_date', todayYMD);
      if (Array.isArray(data)) shiftsToday = data;
    } catch {}
  } else {
    shiftsToday = db.prepare('SELECT id, staff_id, date, status FROM shifts WHERE date = ?').all(todayYMD);
  }

  let leaves = [];
  if (isSupabaseConfigured) {
    try { leaves = (await cloudDb.getSetting('leave_requests')) || []; } catch {}
  }
  if (!Array.isArray(leaves) || leaves.length === 0) {
    leaves = getSetting('leave_requests') || [];
  }

  return runShiftRemindersCycle({ allStaff, schedules, shiftsToday, leaves });
}

async function handleShiftRemindersTrigger(req, res) {
  try {
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret) {
      const provided = req.headers['x-cron-secret'] || req.query.secret || req.headers.authorization?.replace('Bearer ', '');
      if (provided !== cronSecret) {
        return res.status(401).json({ error: 'Unauthorized cron trigger' });
      }
    }

    const result = await triggerShiftRemindersCycle();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

router.get('/cron/shift-reminders', handleShiftRemindersTrigger);
router.post('/cron/shift-reminders', handleShiftRemindersTrigger);

// 19i. Toilet Picket Replacement Alerts (for Captain & Manager)
router.get('/roster/toilet-alerts', async (req, res) => {
  try {
    const todayYMD = getWitaDateYMD();
    const [allStaff, schedules] = await Promise.all([
      loadAllActiveStaffBasic(),
      loadLiveSchedulesWithFloors()
    ]);

    let shiftsToday = [];
    if (isSupabaseConfigured) {
      try {
        const { data } = await supabase
          .from('attendance_logs')
          .select('id, staff_id, shift_date, status')
          .eq('shift_date', todayYMD);
        if (Array.isArray(data)) shiftsToday = data;
      } catch {}
    } else {
      shiftsToday = db.prepare('SELECT id, staff_id, date, status FROM shifts WHERE date = ?').all(todayYMD);
    }

    let leaves = [];
    if (isSupabaseConfigured) {
      try { leaves = (await cloudDb.getSetting('leave_requests')) || []; } catch {}
    }
    if (!Array.isArray(leaves) || leaves.length === 0) {
      leaves = getSetting('leave_requests') || [];
    }

    const result = await getToiletPicketAlerts({ allStaff, schedules, shiftsToday, leaves });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 19j. Manager-Only Executive Analytics (Monthly Insights, WoW, MoM, Red Flags)
router.get('/manager/executive-analytics', async (req, res) => {
  try {
    const todayYMD = getWitaDateYMD();
    const monthKey = String(req.query.month || todayYMD.slice(0, 7));
    const venueFilter = String(req.query.venue || 'ALL');

    const [y, m] = monthKey.split('-').map((n) => parseInt(n, 10));
    const prevD = new Date(Date.UTC(y, m - 2, 1));
    const prevStart = `${prevD.getUTCFullYear()}-${String(prevD.getUTCMonth() + 1).padStart(2, '0')}-01`;
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const curEnd = `${monthKey}-${String(lastDay).padStart(2, '0')}`;

    const [allStaff, schedules, allWeeks, swaps, leaves] = await Promise.all([
      loadAllActiveStaffBasic(),
      loadLiveSchedulesWithFloors(),
      getAllRosterWeeks(),
      getSwapRequests(),
      loadAllLeaveRequestsSafe()
    ]);

    let shiftsAll = [];
    let breakLogsAll = [];
    if (isSupabaseConfigured) {
      try {
        const pageSize = 1000;
        let offset = 0;
        const collected = [];
        for (let page = 0; page < 20; page++) {
          const { data, error: shErr } = await supabase
            .from('attendance_logs')
            .select('id, staff_id, shift_date, check_in_time, check_out_time, duration_minutes, status, flags, notes')
            .gte('shift_date', prevStart)
            .lte('shift_date', curEnd)
            .order('shift_date', { ascending: true })
            .order('id', { ascending: true })
            .range(offset, offset + pageSize - 1);
          if (shErr) {
            console.warn('analytics attendance_logs err:', shErr.message);
            break;
          }
          if (!Array.isArray(data) || data.length === 0) break;
          collected.push(...data);
          if (data.length < pageSize) break;
          offset += pageSize;
        }
        shiftsAll = collected.map((s) => {
          let n = {};
          try { n = typeof s.notes === 'string' ? JSON.parse(s.notes) : (s.notes || {}); } catch {}
          return {
            ...s,
            date: s.shift_date,
            scheduled_start: n.scheduled_start || null,
            break_duration_minutes: n.break_duration_minutes ?? null,
            break_start_time: n.break_start_time || null,
            break_end_time: n.break_end_time || null
          };
        });
      } catch {}

      try {
        const prevStartIso = `${addDaysYMD(prevStart, -1)}T00:00:00Z`;
        const curEndIso = `${addDaysYMD(curEnd, 1)}T23:59:59Z`;
        const pageSize = 1000;
        let offset = 0;
        for (let page = 0; page < 15; page++) {
          const { data: bData, error: bErr } = await supabase
            .from('break_logs')
            .select('id, attendance_id, staff_id, break_start, break_end, allowed_minutes, excess_minutes, duration_minutes, status, created_at')
            .gte('created_at', prevStartIso)
            .lte('created_at', curEndIso)
            .order('created_at', { ascending: true })
            .order('id', { ascending: true })
            .range(offset, offset + pageSize - 1);
          if (bErr) {
            console.warn('analytics break_logs err:', bErr.message);
            break;
          }
          if (!Array.isArray(bData) || bData.length === 0) break;
          breakLogsAll.push(...bData);
          if (bData.length < pageSize) break;
          offset += pageSize;
        }
      } catch (bCatchErr) {
        console.warn('analytics break_logs fetch err:', bCatchErr.message);
      }
    } else {
      shiftsAll = db.prepare('SELECT id, staff_id, date, scheduled_start, status, flags, notes, break_duration_minutes, break_start_time, break_end_time FROM shifts WHERE date >= ? AND date <= ?').all(prevStart, curEnd);
      try {
        breakLogsAll = db.prepare('SELECT * FROM break_logs WHERE created_at >= ?').all(`${prevStart}T00:00:00`);
      } catch {}
    }

    let pointsList = [];
    let overtimeLogs = [];
    let toiletInspections = [];
    if (isSupabaseConfigured) {
      const [storedPoints, storedOt, storedToilets] = await Promise.all([
        cloudDb.getSetting('staff_points').catch(() => null),
        cloudDb.getSetting('staff_overtime_logs').catch(() => null),
        cloudDb.getSetting('toilet_inspections_v2').catch(() => null)
      ]);
      if (Array.isArray(storedPoints)) pointsList = storedPoints;
      if (Array.isArray(storedOt)) overtimeLogs = storedOt;
      if (Array.isArray(storedToilets)) toiletInspections = storedToilets;
    } else {
      try {
        pointsList = db.prepare('SELECT * FROM staff_points WHERE created_at >= ?').all(`${prevStart}T00:00:00`);
      } catch {
        pointsList = getSetting('staff_points') || [];
      }
      overtimeLogs = getSetting('staff_overtime_logs') || [];
      toiletInspections = getSetting('toilet_inspections_v2') || [];
    }

    const analytics = computeExecutiveAnalytics({
      monthKey,
      venueFilter,
      staffList: allStaff,
      shiftsAll,
      breakLogs: breakLogsAll,
      leaves,
      pointsList: Array.isArray(pointsList) ? pointsList : [],
      overtimeLogs: Array.isArray(overtimeLogs) ? overtimeLogs : [],
      allWeeks,
      schedules,
      swaps,
      toiletInspections
    });

    res.json(analytics);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 19k. Manager-Only Daily Executive Shift Briefing (1-Page Floor/Shift/Piket Overview)
router.get('/manager/daily-shift-briefing', async (req, res) => {
  try {
    const dateYMD = String(req.query.date || getWitaDateYMD()).slice(0, 10);
    const venueFilter = String(req.query.venue || 'ALL');
    const weekStart = getMondayOfWeekYMD(dateYMD);

    const [rawWeekData, schedules, leaves, allStaff, flexibleStaffIds] = await Promise.all([
      getRosterWeek(weekStart),
      loadLiveSchedulesWithFloors(),
      loadAllLeaveRequestsSafe(),
      loadAllActiveStaffBasic(),
      getEligibleFlexible9hStaff()
    ]);
    const weekData = overlayApprovedLeavesOnRosterWeek(rawWeekData, leaves, allStaff, flexibleStaffIds);

    let shiftsOnDate = [];
    if (isSupabaseConfigured) {
      try {
        const { data } = await supabase
          .from('attendance_logs')
          .select('id, staff_id, shift_date, check_in_time, check_out_time, status, flags, notes')
          .eq('shift_date', dateYMD);
        if (Array.isArray(data)) {
          shiftsOnDate = data.map((s) => {
            let n = {};
            try { n = typeof s.notes === 'string' ? JSON.parse(s.notes) : (s.notes || {}); } catch {}
            return { ...s, date: s.shift_date, scheduled_start: n.scheduled_start || null };
          });
        }
      } catch {}
    } else {
      shiftsOnDate = db.prepare('SELECT id, staff_id, date, checkin_time, scheduled_start, status, flags, notes FROM shifts WHERE date = ?').all(dateYMD);
    }

    const result = computeDailyShiftBriefing({
      dateYMD,
      venueFilter,
      staffList: allStaff,
      entriesByStaff: weekData.entriesByStaff || {},
      shiftsOnDate,
      schedules
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =====================================================================
// 20. TEAM MOMENTS (ISOLATED STAFF SOCIAL FEED — 15-DAY AUTO-RETENTION)
// =====================================================================

router.get('/moments/unread-count', async (req, res) => {
  try {
    const staffId = String(req.query.staffId || '').trim();
    const defaultSince = Date.now() - 24 * 60 * 60 * 1000;
    const clientSince = parseInt(req.query.since || '0', 10) || 0;

    const [{ active: allPosts }, { active: activeStories }, allStaff] = await Promise.all([
      pruneExpiredMoments(),
      pruneExpiredStories(),
      staffId ? loadAllActiveStaffBasic().catch(() => []) : Promise.resolve([])
    ]);

    const viewer = (allStaff || []).find(
      (s) => String(s.id) === staffId || String(s.uuid) === staffId || String(s.legacy_code) === staffId
    );
    const viewerIds = viewer ? [viewer.id, viewer.uuid, viewer.legacy_code].filter(Boolean).map(String) : [staffId];
    const serverLastSeen = staffId ? await getPortalgramLastSeen(viewerIds) : 0;
    const sinceMs = Math.max(defaultSince, clientSince, serverLastSeen);

    let unreadCount = 0;
    for (const item of [...allPosts, ...activeStories]) {
      const ts = new Date(item.created_at || 0).getTime();
      if (Number.isNaN(ts) || ts <= sinceMs) continue;
      const authorIds = [item.author_id, item.author_uuid, item.author_legacy_code].filter(Boolean).map(String);
      if (staffId && viewerIds.some((id) => authorIds.includes(id))) continue;
      unreadCount += 1;
    }

    res.json({ unreadCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/moments', async (req, res) => {
  try {
    const staffId = String(req.query.staffId || '').trim();
    const venueFilter = String(req.query.venue || 'ALL').trim();
    const sort = String(req.query.sort || 'latest').trim();
    const offset = Math.max(0, parseInt(req.query.offset || '0', 10) || 0);
    const limit = Math.min(20, Math.max(1, parseInt(req.query.limit || '10', 10) || 10));

    const [{ active: allPosts }, { active: activeStories }, allStaff, cProfiles, cKudos] = await Promise.all([
      pruneExpiredMoments(),
      pruneExpiredStories(),
      loadAllActiveStaffBasic().catch(() => []),
      isSupabaseConfigured ? cloudDb.getSetting('staff_profiles').catch(() => ({})) : Promise.resolve({}),
      isSupabaseConfigured ? cloudDb.getSetting('staff_kudos_logs').catch(() => []) : Promise.resolve([])
    ]);

    const profilesMap = { ...(getSetting('staff_profiles') || {}), ...(cProfiles || {}) };
    const kudosArr = Array.isArray(cKudos) && cKudos.length > 0 ? cKudos : (getSetting('staff_kudos_logs') || []);

    const kudosCountByStaff = new Map();
    for (const k of kudosArr || []) {
      const tk = String(k.to_staff_id || k.to_staff_uuid || '');
      if (!tk) continue;
      kudosCountByStaff.set(tk, (kudosCountByStaff.get(tk) || 0) + 1);
    }

    const stories = (allStaff || []).map((st) => {
      const keys = [st.uuid, st.id, st.legacy_code].filter(Boolean).map(String);
      let prof = null;
      let kCount = 0;
      for (const k of keys) {
        if (!prof && profilesMap?.[k]) prof = profilesMap[k];
        kCount = Math.max(kCount, kudosCountByStaff.get(k) || 0);
      }
      const streak = staffStreaksCache.get(st.uuid) || staffStreaksCache.get(st.id) || 0;
      return {
        id: st.id,
        uuid: st.uuid || st.id,
        legacy_code: st.legacy_code || st.id,
        name: st.name,
        venue: st.venue,
        division: st.division,
        profile_photo_url: prof?.photo_url || prof?.photoUrl || st.profile_photo_url || null,
        streak,
        kudos_count: kCount
      };
    });

    if (isSupabaseConfigured) {
      await resolveAttendancePhotoUrls(stories, ['profile_photo_url']).catch(() => {});
    }
    const photoByStaffKey = new Map();
    for (const st of stories) {
      if (!st.profile_photo_url) continue;
      [st.id, st.uuid, st.legacy_code].filter(Boolean).forEach((k) => photoByStaffKey.set(String(k), st.profile_photo_url));
    }
    const lookupPhoto = (...keys) => {
      for (const k of keys) {
        if (k && photoByStaffKey.has(String(k))) return photoByStaffKey.get(String(k));
      }
      return null;
    };

    const filtered = allPosts.filter((p) => {
      if (venueFilter !== 'ALL' && p.venue !== venueFilter) return false;
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      if (sort === 'popular') {
        const sa = (a.likes?.length || 0) * 2 + (a.comments?.length || 0);
        const sb = (b.likes?.length || 0) * 2 + (b.comments?.length || 0);
        if (sb !== sa) return sb - sa;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

    const pagedRaw = sorted.slice(offset, offset + limit);
    const pagedResolved = await Promise.all(pagedRaw.map((p) => resolveMomentPhotoUrl(p)));
    const paged = pagedResolved.map((p) => ({
      ...p,
      author_photo: lookupPhoto(p.author_uuid, p.author_id, p.author_legacy_code) || p.author_photo || null,
      likes: (Array.isArray(p.likes) ? p.likes : []).map((l) => ({
        ...l,
        staffPhoto: lookupPhoto(l.staffId) || l.staffPhoto || null
      })),
      comments: (Array.isArray(p.comments) ? p.comments : []).map((c) => ({
        ...c,
        author_photo: lookupPhoto(c.staffId) || c.author_photo || null
      }))
    }));
    const hasMore = offset + paged.length < sorted.length;

    const viewer = stories.find(
      (s) => s.id === staffId || s.uuid === staffId || s.legacy_code === staffId
    );
    const viewerIds = viewer ? [viewer.id, viewer.uuid, viewer.legacy_code].filter(Boolean).map(String) : [staffId];
    const dailyPhotoUsed = staffId ? countStaffPhotoPostsToday(allPosts, viewerIds, activeStories) : 0;
    if (staffId && offset === 0) {
      markPortalgramSeen(viewerIds).catch(() => {});
    }

    const resolvedActiveStories = await Promise.all(activeStories.map((s) => resolveMomentPhotoUrl(s)));

    // Group active 24h stories by author
    const storyGroupsMap = new Map();
    for (const rawItem of resolvedActiveStories) {
      const resolvedAuthorPhoto = lookupPhoto(rawItem.author_uuid, rawItem.author_id, rawItem.author_legacy_code) || rawItem.author_photo || null;
      const item = {
        ...rawItem,
        author_photo: resolvedAuthorPhoto,
        likes: (Array.isArray(rawItem.likes) ? rawItem.likes : []).map((l) => ({
          ...l,
          staffPhoto: lookupPhoto(l.staffId) || l.staffPhoto || null
        })),
        replies: (Array.isArray(rawItem.replies) ? rawItem.replies : []).map((r) => ({
          ...r,
          author_photo: lookupPhoto(r.staffId) || r.author_photo || null
        }))
      };
      const aKey = String(item.author_uuid || item.author_id);
      if (!storyGroupsMap.has(aKey)) {
        storyGroupsMap.set(aKey, {
          author_id: item.author_id,
          author_uuid: item.author_uuid,
          author_name: item.author_name,
          author_venue: item.author_venue,
          author_division: item.author_division,
          author_photo: resolvedAuthorPhoto,
          items: [],
          hasUnseen: false
        });
      }
      const grp = storyGroupsMap.get(aKey);
      const seen = (item.views || []).some((v) => viewerIds.includes(String(v.staffId)));
      if (!seen) grp.hasUnseen = true;
      grp.items.push(item);
    }
    const storyGroups = Array.from(storyGroupsMap.values()).map((g) => ({
      ...g,
      items: g.items.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    }));

    const topMoments = [...allPosts]
      .sort((a, b) => ((b.likes?.length || 0) + (b.comments?.length || 0)) - ((a.likes?.length || 0) + (a.comments?.length || 0)))
      .slice(0, 3)
      .map((p) => ({
        id: p.id,
        author_name: p.author_name,
        caption: p.caption,
        photo_url: p.photo_url || null,
        likes_count: p.likes?.length || 0,
        comments_count: p.comments?.length || 0
      }));

    const topKudos = [...stories]
      .filter((s) => s.kudos_count > 0)
      .sort((a, b) => b.kudos_count - a.kudos_count)
      .slice(0, 5);

    res.json({
      posts: paged,
      hasMore,
      total: sorted.length,
      stories: stories.sort((a, b) => b.streak - a.streak),
      storyGroups,
      topMoments,
      topKudos,
      dailyPhotoUsed,
      dailyPhotoLimit: MOMENTS_MAX_PHOTOS_PER_DAY,
      retentionDays: MOMENTS_RETENTION_DAYS,
      storageProvider: isCloudinaryConfigured() ? 'cloudinary' : 'supabase'
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/moments', async (req, res) => {
  try {
    const { staffId, caption = '', photoBase64 = null, venue = '' } = req.body || {};
    if (!staffId) return res.status(400).json({ error: 'staffId wajib diisi.' });
    const cleanCaption = String(caption || '').trim().slice(0, 600);
    if (!cleanCaption && !photoBase64) {
      return res.status(400).json({ error: 'Tulis cerita atau pilih foto terlebih dahulu.' });
    }

    const allStaff = await loadAllActiveStaffBasic().catch(() => []);
    const author = allStaff.find(
      (s) => String(s.id) === String(staffId) || String(s.uuid) === String(staffId) || String(s.legacy_code) === String(staffId)
    );
    if (!author) return res.status(404).json({ error: 'Profil staff tidak ditemukan.' });

    const [{ active: existingPosts }, { active: existingStories }] = await Promise.all([
      pruneExpiredMoments(),
      pruneExpiredStories()
    ]);
    const authorIds = [author.id, author.uuid, author.legacy_code].filter(Boolean).map(String);

    if (photoBase64) {
      const usedToday = countStaffPhotoPostsToday(existingPosts, authorIds, existingStories);
      if (usedToday >= MOMENTS_MAX_PHOTOS_PER_DAY) {
        return res.status(429).json({
          error: `Batas upload foto hari ini (${MOMENTS_MAX_PHOTOS_PER_DAY} foto/hari untuk Feed & Story) sudah tercapai. Anda tetap bisa membuat postingan teks!`
        });
      }
    }

    let uploaded = null;
    if (photoBase64) {
      uploaded = await uploadMomentPhoto(photoBase64, author.legacy_code || author.id);
    }

    let cProfiles = {};
    if (isSupabaseConfigured) {
      try { cProfiles = (await cloudDb.getSetting('staff_profiles')) || {}; } catch {}
    }
    const profilesMap = { ...(getSetting('staff_profiles') || {}), ...cProfiles };
    const authorProf = profilesMap?.[author.uuid] || profilesMap?.[author.id] || profilesMap?.[author.legacy_code];
    const authorPhoto = authorProf?.photo_url || authorProf?.photoUrl || author.profile_photo_url || null;

    const newPost = {
      id: `mom_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      author_id: author.id,
      author_uuid: author.uuid || author.id,
      author_legacy_code: author.legacy_code || author.id,
      author_name: author.name,
      author_division: author.division || author.role || '',
      author_photo: authorPhoto,
      venue: venue || author.venue || 'LuckyCat',
      caption: cleanCaption,
      photo_url: uploaded?.url || null,
      photo_public_id: uploaded?.publicId || null,
      photo_storage_path: uploaded?.storagePath || null,
      photo_provider: uploaded?.provider || null,
      likes: [],
      comments: [],
      created_at: new Date().toISOString()
    };

    const updated = [newPost, ...existingPosts];
    await writeMomentsPosts(updated);

    // Send push notification to any @mentioned staff (e.g. @Sherly)
    if (cleanCaption.includes('@')) {
      const captionLower = cleanCaption.toLowerCase();
      const mentionedIds = [];
      for (const st of allStaff || []) {
        if (!st.name || String(st.id) === String(author.id)) continue;
        const fullLow = st.name.toLowerCase().trim();
        const firstLow = fullLow.split(/\s+/)[0];
        if (captionLower.includes(`@${fullLow}`) || (firstLow.length >= 2 && captionLower.includes(`@${firstLow}`))) {
          [st.id, st.uuid, st.legacy_code].filter(Boolean).forEach((k) => mentionedIds.push(String(k)));
        }
      }
      if (mentionedIds.length > 0) {
        sendPushNotification({
          staffIds: Array.from(new Set(mentionedIds)),
          title: `🏷️ ${author.name} menyebut kamu di Portalgram`,
          body: cleanCaption.slice(0, 100),
          url: '/',
          tag: `portalgram-mention-${newPost.id}`
        }).catch(() => {});
      }
    }

    const dailyPhotoUsed = countStaffPhotoPostsToday(updated, authorIds, existingStories);
    res.json({ post: newPost, dailyPhotoUsed, dailyPhotoLimit: MOMENTS_MAX_PHOTOS_PER_DAY });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/moments/:id/like', async (req, res) => {
  try {
    const { id } = req.params;
    const { staffId, staffName } = req.body || {};
    if (!staffId) return res.status(400).json({ error: 'staffId wajib diisi.' });

    const posts = await readMomentsPosts();
    const idx = posts.findIndex((p) => p.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Postingan tidak ditemukan.' });

    const post = { ...posts[idx] };
    const likes = Array.isArray(post.likes) ? [...post.likes] : [];
    const existingIdx = likes.findIndex((l) => String(l.staffId) === String(staffId));
    let liked = false;
    if (existingIdx >= 0) {
      likes.splice(existingIdx, 1);
    } else {
      likes.push({ staffId: String(staffId), staffName: staffName || 'Staff', at: new Date().toISOString() });
      liked = true;
    }
    post.likes = likes;
    posts[idx] = post;
    await writeMomentsPosts(posts);
    res.json({ id, likes, liked });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/moments/:id/comment', async (req, res) => {
  try {
    const { id } = req.params;
    const { staffId, text } = req.body || {};
    const cleanText = String(text || '').trim().slice(0, 300);
    if (!staffId || !cleanText) return res.status(400).json({ error: 'Komentar tidak boleh kosong.' });

    const [posts, allStaff, cProfiles] = await Promise.all([
      readMomentsPosts(),
      loadAllActiveStaffBasic().catch(() => []),
      isSupabaseConfigured ? cloudDb.getSetting('staff_profiles').catch(() => ({})) : Promise.resolve({})
    ]);
    const idx = posts.findIndex((p) => p.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Postingan tidak ditemukan.' });

    const author = allStaff.find(
      (s) => String(s.id) === String(staffId) || String(s.uuid) === String(staffId) || String(s.legacy_code) === String(staffId)
    );
    const profilesMap = { ...(getSetting('staff_profiles') || {}), ...(cProfiles || {}) };
    const cProf = author ? (profilesMap?.[author.uuid] || profilesMap?.[author.id] || profilesMap?.[author.legacy_code]) : profilesMap?.[staffId];
    const comment = {
      id: `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      staffId: String(staffId),
      author_name: author?.name || 'Staff',
      author_venue: author?.venue || '',
      author_photo: cProf?.photo_url || cProf?.photoUrl || author?.profile_photo_url || null,
      text: cleanText,
      created_at: new Date().toISOString()
    };

    const post = { ...posts[idx] };
    post.comments = [...(Array.isArray(post.comments) ? post.comments : []), comment];
    posts[idx] = post;
    await writeMomentsPosts(posts);
    res.json({ id, comment, comments: post.comments });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/moments/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const staffId = String(req.query.staffId || req.body?.staffId || '');
    const isManager = String(req.query.isManager || req.body?.isManager || '') === 'true';

    const posts = await readMomentsPosts();
    const target = posts.find((p) => p.id === id);
    if (!target) return res.status(404).json({ error: 'Postingan tidak ditemukan.' });

    const ownerIds = [target.author_id, target.author_uuid, target.author_legacy_code].filter(Boolean).map(String);
    if (!isManager && !ownerIds.includes(staffId)) {
      return res.status(403).json({ error: 'Anda hanya dapat menghapus postingan sendiri.' });
    }

    await deleteMomentPhoto(target);
    const next = posts.filter((p) => p.id !== id);
    await writeMomentsPosts(next);
    res.json({ ok: true, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 20b. 24-Hour Stories Endpoints
router.post('/moments/stories', async (req, res) => {
  try {
    const { staffId, photoBase64, caption = '' } = req.body || {};
    if (!staffId || !photoBase64) {
      return res.status(400).json({ error: 'staffId dan foto story wajib diisi.' });
    }

    const allStaff = await loadAllActiveStaffBasic().catch(() => []);
    const author = allStaff.find(
      (s) => String(s.id) === String(staffId) || String(s.uuid) === String(staffId) || String(s.legacy_code) === String(staffId)
    );
    if (!author) return res.status(404).json({ error: 'Profil staff tidak ditemukan.' });

    const [{ active: existingPosts }, { active: existingStories }] = await Promise.all([
      pruneExpiredMoments(),
      pruneExpiredStories()
    ]);
    const authorIds = [author.id, author.uuid, author.legacy_code].filter(Boolean).map(String);
    const usedToday = countStaffPhotoPostsToday(existingPosts, authorIds, existingStories);
    if (usedToday >= MOMENTS_MAX_PHOTOS_PER_DAY) {
      return res.status(429).json({
        error: `Batas upload foto hari ini (${MOMENTS_MAX_PHOTOS_PER_DAY} foto/hari untuk Feed & Story) sudah tercapai.`
      });
    }

    const uploaded = await uploadMomentPhoto(photoBase64, `story_${author.legacy_code || author.id}`);
    let cProfiles = {};
    if (isSupabaseConfigured) {
      try { cProfiles = (await cloudDb.getSetting('staff_profiles')) || {}; } catch {}
    }
    const profilesMap = { ...(getSetting('staff_profiles') || {}), ...cProfiles };
    const storyProf = profilesMap?.[author.uuid] || profilesMap?.[author.id] || profilesMap?.[author.legacy_code];
    const authorPhoto = storyProf?.photo_url || storyProf?.photoUrl || author.profile_photo_url || null;

    const newStory = {
      id: `sty_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      author_id: author.id,
      author_uuid: author.uuid || author.id,
      author_legacy_code: author.legacy_code || author.id,
      author_name: author.name,
      author_venue: author.venue || 'LuckyCat',
      author_division: author.division || author.role || '',
      author_photo: authorPhoto,
      caption: String(caption || '').trim().slice(0, 180),
      photo_url: uploaded.url,
      photo_public_id: uploaded.publicId || null,
      photo_storage_path: uploaded.storagePath || null,
      photo_provider: uploaded.provider || null,
      views: [],
      likes: [],
      replies: [],
      created_at: new Date().toISOString()
    };

    const updatedStories = [...existingStories, newStory];
    await writeMomentsStories(updatedStories);

    const dailyPhotoUsed = countStaffPhotoPostsToday(existingPosts, authorIds, updatedStories);
    res.json({ story: newStory, dailyPhotoUsed, dailyPhotoLimit: MOMENTS_MAX_PHOTOS_PER_DAY });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/moments/stories/:id/view', async (req, res) => {
  try {
    const { id } = req.params;
    const { staffId, staffName } = req.body || {};
    if (!staffId) return res.status(400).json({ error: 'staffId wajib diisi.' });

    const stories = await readMomentsStories();
    const idx = stories.findIndex((s) => s.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Story tidak ditemukan.' });

    const st = { ...stories[idx] };
    const views = Array.isArray(st.views) ? [...st.views] : [];
    if (!views.some((v) => String(v.staffId) === String(staffId))) {
      views.push({ staffId: String(staffId), staffName: staffName || 'Staff', at: new Date().toISOString() });
      st.views = views;
      stories[idx] = st;
      await writeMomentsStories(stories);
    }
    res.json({ ok: true, views });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/moments/stories/:id/like', async (req, res) => {
  try {
    const { id } = req.params;
    const { staffId, staffName } = req.body || {};
    if (!staffId) return res.status(400).json({ error: 'staffId wajib diisi.' });

    const stories = await readMomentsStories();
    const idx = stories.findIndex((s) => s.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Story tidak ditemukan.' });

    const st = { ...stories[idx] };
    const likes = Array.isArray(st.likes) ? [...st.likes] : [];
    const existingIdx = likes.findIndex((l) => String(l.staffId) === String(staffId));
    let liked = false;
    if (existingIdx >= 0) {
      likes.splice(existingIdx, 1);
    } else {
      likes.push({ staffId: String(staffId), staffName: staffName || 'Staff', at: new Date().toISOString() });
      liked = true;
    }
    st.likes = likes;
    stories[idx] = st;
    await writeMomentsStories(stories);
    res.json({ id, likes, liked });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/moments/stories/:id/reply', async (req, res) => {
  try {
    const { id } = req.params;
    const { staffId, text } = req.body || {};
    const cleanText = String(text || '').trim().slice(0, 300);
    if (!staffId || !cleanText) return res.status(400).json({ error: 'Balasan story tidak boleh kosong.' });

    const [stories, allStaff, cProfiles] = await Promise.all([
      readMomentsStories(),
      loadAllActiveStaffBasic().catch(() => []),
      isSupabaseConfigured ? cloudDb.getSetting('staff_profiles').catch(() => ({})) : Promise.resolve({})
    ]);
    const idx = stories.findIndex((s) => s.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Story tidak ditemukan.' });

    const author = allStaff.find(
      (s) => String(s.id) === String(staffId) || String(s.uuid) === String(staffId) || String(s.legacy_code) === String(staffId)
    );
    const profilesMap = { ...(getSetting('staff_profiles') || {}), ...(cProfiles || {}) };
    const rProf = author ? (profilesMap?.[author.uuid] || profilesMap?.[author.id] || profilesMap?.[author.legacy_code]) : profilesMap?.[staffId];
    const reply = {
      id: `srep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      staffId: String(staffId),
      author_name: author?.name || 'Staff',
      author_venue: author?.venue || '',
      author_photo: rProf?.photo_url || rProf?.photoUrl || author?.profile_photo_url || null,
      text: cleanText,
      created_at: new Date().toISOString()
    };

    const st = { ...stories[idx] };
    st.replies = [...(Array.isArray(st.replies) ? st.replies : []), reply];
    stories[idx] = st;
    await writeMomentsStories(stories);

    const targetAuthorIds = [st.author_id, st.author_uuid, st.author_legacy_code].filter(Boolean).map(String);
    if (!targetAuthorIds.includes(String(staffId))) {
      sendPushNotification({
        staffIds: targetAuthorIds,
        title: `💬 ${reply.author_name} membalas Story kamu`,
        body: cleanText.slice(0, 100),
        url: '/',
        tag: `story-reply-${st.id}`
      }).catch(() => {});
    }

    res.json({ id, reply, replies: st.replies });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/moments/stories/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const staffId = String(req.query.staffId || req.body?.staffId || '');
    const isManager = String(req.query.isManager || req.body?.isManager || '') === 'true';

    const stories = await readMomentsStories();
    const target = stories.find((s) => s.id === id);
    if (!target) return res.status(404).json({ error: 'Story tidak ditemukan.' });

    const ownerIds = [target.author_id, target.author_uuid, target.author_legacy_code].filter(Boolean).map(String);
    if (!isManager && !ownerIds.includes(staffId)) {
      return res.status(403).json({ error: 'Anda hanya dapat menghapus story sendiri.' });
    }

    await deleteMomentPhoto(target);
    await writeMomentsStories(stories.filter((s) => s.id !== id));
    res.json({ ok: true, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =====================================================================
// 21. STAFF SUGGESTIONS / IDEAS BOX (ANONIM OR TERBUKA, MANAGER SEES SENDER)
// =====================================================================
const SUGGESTIONS_KEY = 'staff_suggestions_inbox';

async function readSuggestionsList() {
  if (isSupabaseConfigured) {
    try {
      const val = await cloudDb.getSetting(SUGGESTIONS_KEY);
      if (Array.isArray(val)) return val;
    } catch {}
  }
  const local = getSetting(SUGGESTIONS_KEY);
  return Array.isArray(local) ? local : [];
}

async function writeSuggestionsList(list) {
  const clean = Array.isArray(list) ? list : [];
  try { setSetting(SUGGESTIONS_KEY, clean); } catch {}
  if (isSupabaseConfigured) {
    await cloudDb.saveSetting(SUGGESTIONS_KEY, clean, 'Staff Suggestions & Ideas Inbox');
  }
  return clean;
}

router.get('/suggestions', async (req, res) => {
  try {
    const staffId = String(req.query.staffId || '').trim();
    if (!staffId) return res.json([]);
    const list = await readSuggestionsList();
    const mine = list
      .filter((item) => {
        const ids = [item.staff_id, item.staff_uuid, item.staff_legacy_code].filter(Boolean).map(String);
        return ids.includes(staffId);
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    res.json(mine);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/suggestions', async (req, res) => {
  try {
    const { staffId, category = 'Lainnya', title = '', description = '', isAnonymous = false } = req.body || {};
    if (!staffId || !String(title).trim() || !String(description).trim()) {
      return res.status(400).json({ error: 'Judul dan isi saran/ide wajib diisi.' });
    }
    const allStaff = await loadAllActiveStaffBasic().catch(() => []);
    const sender = allStaff.find(
      (s) => String(s.id) === String(staffId) || String(s.uuid) === String(staffId) || String(s.legacy_code) === String(staffId)
    );
    if (!sender) return res.status(404).json({ error: 'Profil staff tidak ditemukan.' });

    const newItem = {
      id: `sug_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      staff_id: sender.id,
      staff_uuid: sender.uuid || sender.id,
      staff_legacy_code: sender.legacy_code || sender.id,
      staff_name: sender.name,
      staff_venue: sender.venue || 'LuckyCat',
      staff_division: sender.division || sender.role || '',
      staff_role: sender.role || sender.division || '',
      category: String(category).trim(),
      title: String(title).trim().slice(0, 120),
      description: String(description).trim().slice(0, 1500),
      is_anonymous: Boolean(isAnonymous),
      status: 'BARU',
      reward_points: 0,
      manager_note: '',
      reviewed_by: null,
      reviewed_at: null,
      created_at: new Date().toISOString()
    };

    const existing = await readSuggestionsList();
    await writeSuggestionsList([newItem, ...existing]);
    broadcastEvent('SUGGESTION_UPDATE', { id: newItem.id });
    res.json({ suggestion: newItem });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/admin/suggestions', async (req, res) => {
  try {
    const list = await readSuggestionsList();
    const sorted = [...list].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    res.json(sorted);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/admin/suggestions/:id/review', async (req, res) => {
  try {
    const { id } = req.params;
    const { status = 'DITINJAU', rewardPoints = 0, managerNote = '', reviewedBy = 'Operational Manager' } = req.body || {};

    const list = await readSuggestionsList();
    const idx = list.findIndex((s) => s.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Saran/ide tidak ditemukan.' });

    const target = { ...list[idx] };
    const now = new Date().toISOString();
    const pts = Math.max(0, Number(rewardPoints) || 0);
    const shouldAwardPoints = status === 'DIJALANKAN' && pts > 0 && !(target.reward_points > 0);

    target.status = status;
    target.manager_note = String(managerNote || '').trim();
    target.reviewed_by = reviewedBy;
    target.reviewed_at = now;
    if (shouldAwardPoints) {
      target.reward_points = pts;
    }

    list[idx] = target;
    await writeSuggestionsList(list);

    if (shouldAwardPoints) {
      const cycle = getPointCycleInfo(now);
      const pointRecord = {
        id: `pt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        staff_id: target.staff_id,
        staff_uuid: target.staff_uuid || target.staff_id,
        staff_name: target.staff_name,
        staff_role: target.staff_role || target.staff_division || 'Staff',
        staff_venue: target.staff_venue,
        staff_division: target.staff_division || target.staff_role || 'Staff',
        points: pts,
        point_type: 'PLUS',
        type: 'PLUS',
        reason: `💡 Ide/Saran Dijalankan: ${target.title}`,
        cycle_key: cycle.cycleKey,
        cycle_label: cycle.label,
        wita_date: getWitaDateYMD(),
        given_by: reviewedBy,
        given_by_role: 'OPERATIONAL_MANAGER',
        status: 'APPROVED',
        created_at: now,
        updated_at: now
      };

      if (isSupabaseConfigured) {
        await cloudDb.createStaffPoints(pointRecord);
      }
      try {
        db.prepare(`
          INSERT INTO staff_points (
            id, staff_id, staff_uuid, staff_name, staff_role, staff_venue, staff_division,
            points, point_type, reason, cycle_key, cycle_label, wita_date, given_by, given_by_role,
            status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PLUS', ?, ?, ?, ?, ?, 'OPERATIONAL_MANAGER', 'APPROVED', ?, ?)
        `).run(
          pointRecord.id,
          pointRecord.staff_id,
          pointRecord.staff_uuid,
          pointRecord.staff_name,
          pointRecord.staff_role,
          pointRecord.staff_venue,
          pointRecord.staff_division,
          pointRecord.points,
          pointRecord.reason,
          pointRecord.cycle_key,
          pointRecord.cycle_label,
          pointRecord.wita_date,
          pointRecord.given_by,
          now,
          now
        );
      } catch {}

      broadcastEvent('POINTS_UPDATE', { staffId: target.staff_id });
      broadcastEvent('LEADERBOARD_UPDATE');

      await recordAuditLog({
        actor: reviewedBy || 'Operational Manager',
        role: 'MANAGER',
        action: 'POINT_CREATE',
        target: target.staff_name || target.staff_id,
        detail: `+${Math.abs(Number(pts || 0))} poin · ${pointRecord.reason}`
      }).catch(() => {});

      await sendPushNotification({
        staffIds: [target.staff_id, target.staff_uuid, target.staff_legacy_code].filter(Boolean).map(String),
        title: `💡 Ide Kamu Dijalankan Management! (+${pts} Poin)`,
        body: `Saran "${target.title}" resmi dijalankan dan kamu mendapat +${pts} Poin Plus!`,
        url: '/',
        tag: `suggestion-reward-${target.id}`
      }).catch(() => {});
    }

    broadcastEvent('SUGGESTION_UPDATE', { id, status: target.status });
    res.json({ suggestion: target, awardedPoints: shouldAwardPoints ? pts : 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// MASTER SETTINGS (Centralized App Configuration for Operational Manager)
// ============================================================================
const DEFAULT_MASTER_SETTINGS = {
  assistant_manager_mode: 'PARTIAL_DECISION', // VIEW_ONLY | CAN_EDIT | PARTIAL_DECISION
  assistant_manager_permissions: {
    POINT: true,
    LEAVE: false,
    LATE_REVIEW: false,
    OVERTIME: false,
    ROSTER: false,
    SWAPS: false,
    SHIFT_EDIT: false,
    REPORTS: true,
    TOILET: true
  },
  point_cutoff_start_day: 13,
  point_cutoff_end_day: 13,
  leaderboard_reset_mode: 'MONTHLY_1ST', // MONTHLY_1ST | CUSTOM_DAY
  leaderboard_cutoff_day: 1,
  payroll_cutoff_mode: 'MONTH_FULL', // MONTH_FULL | CUSTOM_DAY
  payroll_cutoff_start_day: 1,
  payroll_cutoff_end_day: 31,
  daily_cutoff_hour: 6,
  missing_checkout_minutes: 540,
  late_grace_minutes: 10,
  late_penalty_interval_minutes: 10,
  late_penalty_amount_rp: 50000,
  point_minus_deduction_rp: 5000,
  point_plus_bonus_rp: 10000,
  sc_eligibility_months: 3,
  toilet_check_interval_minutes: 120,
  portalgram_max_photos_per_day: 3,
  portalgram_retention_days: 15,
  require_selfie_checkin: true,
  allow_early_checkout_request: true,
  roster_reminder_minutes_before: 30,
  // Geofence, Keamanan & Biometrik
  geofence_radius_meters: 75,
  enforce_wifi_check: false,
  min_face_match_percent: 50,
  allow_checkout_early_minutes: 0,
  flexible_shift_hours: 9,
  break_max_duration_minutes: 60,
  auto_purge_attendance_photos_days: 60,
  // Roster, Tukar Shift & Pengingat Captain
  roster_require_manager_approval: true,
  swap_require_peer_approval: true,
  swap_require_manager_approval: false,
  captain_roster_reminder_enabled: true,
  enable_piket_toilet_validation: true,
  cs_split_session1_start: '10:00',
  cs_split_session1_end: '15:00',
  cs_split_session2_start: '22:00',
  cs_split_session2_end: '03:00',
  // Izin, Cuti & Lembur
  annual_leave_quota_days: 12,
  annual_leave_min_notice_days: 14,
  enable_overtime_photo_proof: true,
  overtime_auto_round_minutes: 0,
  // Gamifikasi & Fitur Staff Portal
  enable_leaderboard: true,
  enable_zombie_spotlight: true,
  enable_weekly_quiz: true,
  weekly_quiz_mandatory: true,
  enable_portalgram: true,
  enable_kudos_stars: true,
  enable_staff_suggestions: true,
  // Export Excel & Arsip
  export_retention_days: 45,
  excel_show_inactive_staff_biodata: true,
  excel_include_berhak_sc: true,
  excel_export_config: {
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
  },
  // Push Notifications
  push_notify_shift_reminder: true,
  push_notify_swap_request: true,
  push_notify_leave_update: true,
  push_notify_point_update: true
};

async function readMasterSettings() {
  let saved = null;
  if (isSupabaseConfigured && supabase) {
    try {
      const { data } = await supabase
        .from('app_settings')
        .select('value')
        .eq('key', 'master_settings')
        .maybeSingle();
      if (data?.value) {
        saved = typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
      }
    } catch {}
  }
  if (!saved) {
    try {
      const local = getSetting('master_settings');
      if (local) saved = typeof local === 'string' ? JSON.parse(local) : local;
    } catch {}
  }
  return {
    ...DEFAULT_MASTER_SETTINGS,
    ...(saved && typeof saved === 'object' ? saved : {}),
    assistant_manager_permissions: {
      ...DEFAULT_MASTER_SETTINGS.assistant_manager_permissions,
      ...(saved?.assistant_manager_permissions || {})
    },
    excel_export_config: {
      ...DEFAULT_MASTER_SETTINGS.excel_export_config,
      ...(saved?.excel_export_config && typeof saved.excel_export_config === 'object' ? saved.excel_export_config : {})
    }
  };
}

router.get('/admin/master-settings', async (req, res) => {
  try {
    const settings = await readMasterSettings();
    // Hydrate live venue/security keys so UI always reflects active values
    settings.venue_name = settings.venue_name || getSetting('venue_name') || 'JP Karaoke & LuckyCat Outlets';
    settings.venue_lat = settings.venue_lat ?? getSetting('venue_lat') ?? -8.780981;
    settings.venue_lng = settings.venue_lng ?? getSetting('venue_lng') ?? 115.176863;
    settings.geofence_radius_meters = settings.geofence_radius_meters ?? getSetting('geofence_radius') ?? 75;
    settings.enforce_wifi_check = settings.enforce_wifi_check ?? Boolean(getSetting('enforce_wifi'));
    settings.allowed_subnets = Array.isArray(settings.allowed_subnets)
      ? settings.allowed_subnets
      : (Array.isArray(getSetting('allowed_subnets')) ? getSetting('allowed_subnets') : []);
    res.json({ settings });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/admin/master-settings', async (req, res) => {
  try {
    const pin = req.body?.pin || req.headers['x-admin-pin'] || req.headers['x-manager-pin'];
    const auth = await verifyManagementAuth(pin);
    if (!auth.authorized || (auth.role !== 'MANAGER' && auth.role !== 'FULL_ADMIN')) {
      return res.status(403).json({ error: 'Hanya Operational Manager yang dapat mengubah Master Settings.' });
    }
    const incoming = req.body?.settings || {};
    const current = await readMasterSettings();
    const merged = {
      ...current,
      ...incoming,
      assistant_manager_permissions: {
        ...current.assistant_manager_permissions,
        ...(incoming.assistant_manager_permissions || {})
      },
      excel_export_config: {
        ...current.excel_export_config,
        ...(incoming.excel_export_config && typeof incoming.excel_export_config === 'object' ? incoming.excel_export_config : {})
      },
      updated_at: new Date().toISOString(),
      updated_by: auth.reviewerName || 'Operational Manager'
    };

    try { setSetting('master_settings', JSON.stringify(merged)); } catch {}
    // Immediately sync live backend settings so changes take effect right away
    try {
      if (merged.venue_name) setSetting('venue_name', String(merged.venue_name));
      if (merged.venue_lat != null && Number.isFinite(Number(merged.venue_lat))) setSetting('venue_lat', Number(merged.venue_lat));
      if (merged.venue_lng != null && Number.isFinite(Number(merged.venue_lng))) setSetting('venue_lng', Number(merged.venue_lng));
      if (merged.geofence_radius_meters != null) setSetting('geofence_radius', Math.max(20, Number(merged.geofence_radius_meters)));
      if (merged.enforce_wifi_check != null) setSetting('enforce_wifi', merged.enforce_wifi_check ? 1 : 0);
      if (Array.isArray(merged.allowed_subnets)) setSetting('allowed_subnets', merged.allowed_subnets);
      if (merged.toilet_check_interval_minutes != null) setSetting('toilet_check_interval_minutes', Number(merged.toilet_check_interval_minutes));
    } catch {}

    if (isSupabaseConfigured && supabase) {
      await cloudDb.saveSetting('master_settings', merged, 'Centralized Master Settings');
    }
    broadcastEvent('SETTINGS_UPDATE', { source: 'master_settings' });
    await recordAuditLog({
      actor: auth.reviewerName || 'Operational Manager',
      role: auth.role || 'MANAGER',
      action: 'SETTINGS_UPDATE',
      target: 'Master Settings',
      detail: `Mengubah konfigurasi: ${Object.keys(incoming || {}).join(', ') || 'umum'}`
    }).catch(() => {});
    res.json({ success: true, settings: merged });
  } catch (err) {
    res.status(500).json({ error: 'Gagal menyimpan Master Settings: ' + err.message });
  }
});

function normalizeRosterFloorKey(val) {
  const s = String(val || '').toLowerCase();
  if (s.includes('1')) return 'lt1';
  if (s.includes('3')) return 'lt3';
  return null;
}

function normalizeRosterShiftBucket(startTime, label) {
  const lbl = String(label || '').toLowerCase();
  if (lbl.includes('morning') || lbl.includes('pagi') || lbl.includes('shift 1')) return 'morning';
  if (lbl.includes('night') || lbl.includes('malam') || lbl.includes('shift 2') || lbl.includes('shift 3')) return 'night';
  const m = String(startTime || '').trim().match(/^(\d{1,2}):/);
  if (m) {
    const h = parseInt(m[1], 10);
    if (!Number.isNaN(h)) return h < 15 ? 'morning' : 'night';
  }
  return null;
}

async function removeStaffFromOtherFloorPlans({ date, staffId, staffName, keepFloor = null, keepShift = null, actor = 'System' }) {
  const cleanDate = String(date || '').slice(0, 10);
  if (!cleanDate) return;
  const targetName = String(staffName || '').trim().toLowerCase();
  const targetId = staffId ? String(staffId).trim() : '';
  if (!targetId && !targetName) return;

  const floors = ['lt1', 'lt3'];
  const shifts = ['morning', 'night', 'pagi', 'malam'];
  const keepShiftNorm = keepShift === 'pagi' ? 'morning' : keepShift === 'malam' ? 'night' : keepShift;
  const nowIso = new Date().toISOString();

  for (const fl of floors) {
    const store = await readFloorPlanStore(fl);
    let changed = false;
    const nextSchedules = { ...(store.schedules || {}) };
    for (const sh of shifts) {
      const shNorm = sh === 'pagi' ? 'morning' : sh === 'malam' ? 'night' : sh;
      if (keepFloor === fl && keepShiftNorm === shNorm) continue;
      const key = `${cleanDate}_${sh}`;
      const sch = nextSchedules[key];
      if (!sch || !Array.isArray(sch.stations)) continue;
      let schChanged = false;
      const nextStations = sch.stations.map((st) => {
        const matchId = targetId && st.staffId && String(st.staffId).trim() === targetId;
        const matchName = targetName && st.staffName && String(st.staffName).trim().toLowerCase() === targetName;
        if (matchId || matchName) {
          schChanged = true;
          return { ...st, staffName: '', staffId: null };
        }
        return st;
      });
      if (schChanged) {
        changed = true;
        nextSchedules[key] = { ...sch, stations: nextStations, updatedAt: nowIso, updatedBy: actor };
      }
    }
    if (changed) {
      await writeFloorPlanStore(fl, { ...store, schedules: nextSchedules, updatedAt: nowIso, updatedBy: actor });
      broadcastEvent('FLOOR_PLAN_UPDATE', { floor: fl, date: cleanDate, updatedAt: nowIso });
    }
  }
}

async function reconcileFloorPlanWithRoster(floorKey, store) {
  if (!store || !store.schedules || typeof store.schedules !== 'object') return store;
  const keys = Object.keys(store.schedules);
  if (keys.length === 0) return store;

  try {
    const [allStaff, allWeeks] = await Promise.all([
      loadAllActiveStaffBasic(),
      getAllRosterWeeks()
    ]);
    const staffById = new Map();
    const staffByName = new Map();
    for (const s of allStaff || []) {
      [s.id, s.uuid, s.legacy_code].filter(Boolean).forEach((k) => staffById.set(String(k), s));
      if (s.name) staffByName.set(String(s.name).trim().toLowerCase(), s);
    }

    const blocksMap = await readStaffBlocks().catch(() => ({}));
    const getRosterEntry = (stObj, dateStr) => {
      if (!stObj) return null;
      const ids = [stObj.id, stObj.uuid, stObj.legacy_code].filter(Boolean).map(String);
      for (const wk of Object.values(allWeeks || {})) {
        const entriesByStaff = wk?.entriesByStaff || {};
        for (const id of ids) {
          if (entriesByStaff[id]?.[dateStr]) return entriesByStaff[id][dateStr];
        }
      }
      return null;
    };

    const nextSchedules = { ...store.schedules };
    for (const key of keys) {
      const m = key.match(/^(\d{4}-\d{2}-\d{2})_(morning|night|pagi|malam)$/);
      if (!m) continue;
      const [, dateStr, rawShiftKey] = m;
      const shiftKey = rawShiftKey === 'pagi' ? 'morning' : rawShiftKey === 'malam' ? 'night' : rawShiftKey;
      const sch = nextSchedules[key];
      if (!sch || !Array.isArray(sch.stations)) continue;
      const nextStations = sch.stations.map((st) => {
        if (!st?.staffName && !st?.staffId) return st;
        const stObj = (st.staffId && staffById.get(String(st.staffId))) ||
          (st.staffName && staffByName.get(String(st.staffName).trim().toLowerCase())) || null;
        if (!stObj) return st;
        if (getActiveBlockForStaff(stObj, blocksMap, dateStr)) {
          return { ...st, staffName: '', staffId: null };
        }
        const rEntry = getRosterEntry(stObj, dateStr);
        if (!rEntry) return st;
        const isNonWork = Boolean(
          rEntry.isOff ||
          rEntry.isAlpha ||
          rEntry.leaveType ||
          ['OFF', 'ALPHA', 'CUTI', 'IZIN', 'SAKIT'].includes(String(rEntry.label || '').toUpperCase())
        );
        if (isNonWork) return { ...st, staffName: '', staffId: null };
        const expFloor = normalizeRosterFloorKey(rEntry.floor);
        const expShift = normalizeRosterShiftBucket(rEntry.startTime, rEntry.label);
        if ((expFloor && expFloor !== floorKey) || (expShift && expShift !== shiftKey)) {
          return { ...st, staffName: '', staffId: null };
        }
        return st;
      });
      nextSchedules[key] = { ...sch, stations: nextStations };
    }
    return { ...store, schedules: nextSchedules };
  } catch {
    return store;
  }
}

async function readFloorPlanStore(floorKey) {
  const settingKey = floorKey === 'lt1' ? 'floor_plan_lt1' : 'floor_plan_lt3';
  let saved = null;
  if (isSupabaseConfigured && supabase) {
    try {
      const { data } = await supabase
        .from('app_settings')
        .select('value')
        .eq('key', settingKey)
        .maybeSingle();
      if (data?.value) {
        saved = typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
      }
    } catch {}
  }
  if (!saved) {
    try {
      const local = getSetting(settingKey);
      if (local) saved = typeof local === 'string' ? JSON.parse(local) : local;
    } catch {}
  }
  if (!saved || typeof saved !== 'object') {
    return { floor: floorKey === 'lt1' ? 'lt1' : 'lt3', stations: [], defaultStations: [], defaultPresets: {}, schedules: {}, updatedAt: null, updatedBy: null };
  }
  return {
    ...saved,
    floor: floorKey === 'lt1' ? 'lt1' : 'lt3',
    stations: Array.isArray(saved.stations) ? saved.stations : (Array.isArray(saved.defaultStations) ? saved.defaultStations : []),
    defaultStations: Array.isArray(saved.defaultStations) ? saved.defaultStations : (Array.isArray(saved.stations) ? saved.stations : []),
    defaultPresets: saved.defaultPresets && typeof saved.defaultPresets === 'object' ? saved.defaultPresets : {},
    schedules: saved.schedules && typeof saved.schedules === 'object' ? saved.schedules : {}
  };
}

async function writeFloorPlanStore(floorKey, payload) {
  const settingKey = floorKey === 'lt1' ? 'floor_plan_lt1' : 'floor_plan_lt3';
  const serialized = JSON.stringify(payload);
  try { setSetting(settingKey, serialized); } catch {}
  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase
      .from('app_settings')
      .upsert({ key: settingKey, value: serialized }, { onConflict: 'key' });
    if (error) throw error;
  }
}

router.get('/floor-plan', requireManager, async (req, res) => {
  try {
    const floorParam = String(req.query?.floor || 'lt3').toLowerCase() === 'lt1' ? 'lt1' : 'lt3';
    const saved = await readFloorPlanStore(floorParam);
    const reconciled = await reconcileFloorPlanWithRoster(floorParam, saved);
    res.json({ floorPlan: reconciled });
  } catch (err) {
    res.status(500).json({ error: 'Gagal memuat denah: ' + err.message });
  }
});

router.put('/floor-plan', requireManager, async (req, res) => {
  try {
    const pin = req.headers['x-manager-pin'] || req.headers['x-admin-pin'] || req.body?.pin;
    const auth = await verifyManagementAuth(pin);
    if (!auth.authorized || auth.role === 'VIEW_ONLY') {
      return res.status(403).json({ error: 'Akses ditolak: Anda tidak memiliki izin mengubah denah.' });
    }
    const floorParam = String(req.query?.floor || req.body?.floor || 'lt3').toLowerCase() === 'lt1' ? 'lt1' : 'lt3';
    const existing = await readFloorPlanStore(floorParam);
    const nowIso = new Date().toISOString();
    const reviewer = auth.reviewerName || 'Manager';
    const incoming = req.body?.floorPlan || {};
    const scheduleKey = req.body?.scheduleKey ? String(req.body.scheduleKey) : null;
    const presetCount = req.body?.presetCount ? String(req.body.presetCount) : null;

    let payload;
    if (scheduleKey && req.body?.scheduleData) {
      const prevSchedule = existing.schedules?.[scheduleKey] || {};
      const nextStatus = req.body.scheduleData.status || prevSchedule.status || 'APPROVED';
      const nextSchedule = {
        ...prevSchedule,
        ...req.body.scheduleData,
        status: nextStatus,
        updatedBy: reviewer,
        updatedAt: nowIso,
        overriddenBy: prevSchedule.submittedBy ? reviewer : prevSchedule.overriddenBy || null,
        overriddenAt: prevSchedule.submittedBy ? nowIso : prevSchedule.overriddenAt || null,
        approvedBy: nextStatus === 'APPROVED' ? reviewer : (prevSchedule.approvedBy || null),
        approvedAt: nextStatus === 'APPROVED' ? nowIso : (prevSchedule.approvedAt || null)
      };
      payload = {
        ...existing,
        schedules: {
          ...existing.schedules,
          [scheduleKey]: nextSchedule
        },
        updatedAt: nowIso,
        updatedBy: reviewer
      };
    } else if (presetCount && Array.isArray(incoming.stations)) {
      payload = {
        ...existing,
        defaultPresets: {
          ...(existing.defaultPresets || {}),
          [presetCount]: incoming.stations.map((s) => ({ ...s, staffName: '', staffId: null }))
        },
        updatedAt: nowIso,
        updatedBy: reviewer
      };
    } else {
      const nextStations = Array.isArray(incoming.stations) ? incoming.stations : existing.stations;
      payload = {
        ...existing,
        ...incoming,
        floor: floorParam,
        stations: nextStations,
        defaultStations: nextStations,
        defaultPresets: incoming.defaultPresets && typeof incoming.defaultPresets === 'object' ? incoming.defaultPresets : (existing.defaultPresets || {}),
        schedules: incoming.schedules && typeof incoming.schedules === 'object' ? incoming.schedules : existing.schedules,
        updatedAt: nowIso,
        updatedBy: reviewer
      };
    }

    await writeFloorPlanStore(floorParam, payload);
    await recordAuditLog({
      actor: reviewer,
      role: auth.role || 'MANAGER',
      action: scheduleKey ? 'FLOOR_PLAN_OVERRIDE' : 'FLOOR_PLAN_DEFAULT',
      target: `${floorParam.toUpperCase()}${scheduleKey ? ` · ${scheduleKey}` : ''}`,
      detail: presetCount ? `Simpan preset ${presetCount} station` : (scheduleKey ? `Override jadwal denah` : `Update layout default`)
    }).catch(() => {});
    broadcastEvent('FLOOR_PLAN_UPDATE', { floor: floorParam, scheduleKey, updatedAt: nowIso });
    res.json({ success: true, floorPlan: payload });
  } catch (err) {
    res.status(500).json({ error: 'Gagal menyimpan denah: ' + err.message });
  }
});

router.get('/floor-plan/public', async (req, res) => {
  try {
    const floorParam = String(req.query?.floor || 'lt3').toLowerCase() === 'lt1' ? 'lt1' : 'lt3';
    const date = req.query?.date ? String(req.query.date) : null;
    const shift = req.query?.shift ? (String(req.query.shift).toLowerCase() === 'night' ? 'night' : 'morning') : null;
    const includeDraft = String(req.query?.includeDraft || '') === '1';
    const rawStore = await readFloorPlanStore(floorParam);
    const store = await reconcileFloorPlanWithRoster(floorParam, rawStore);

    let schedule = null;
    if (date && shift) {
      const key = `${date}_${shift}`;
      const found = store.schedules?.[key] || null;
      if (found && (includeDraft || found.status === 'APPROVED')) {
        schedule = found;
      }
    }

    const approvedSchedules = {};
    Object.entries(store.schedules || {}).forEach(([k, v]) => {
      if (includeDraft || v?.status === 'APPROVED') {
        approvedSchedules[k] = v;
      }
    });

    res.json({
      floor: floorParam,
      defaultStations: store.defaultStations || store.stations || [],
      defaultPresets: store.defaultPresets || {},
      schedule,
      schedules: approvedSchedules,
      updatedAt: store.updatedAt || null
    });
  } catch (err) {
    res.status(500).json({ error: 'Gagal memuat denah publik: ' + err.message });
  }
});

router.get('/floor-plan/pending-count', requireManager, async (req, res) => {
  try {
    const [lt1, lt3] = await Promise.all([readFloorPlanStore('lt1'), readFloorPlanStore('lt3')]);
    const items = [];
    const scan = (floorKey, store) => {
      Object.entries(store.schedules || {}).forEach(([key, sch]) => {
        if (sch?.status === 'SUBMITTED') {
          items.push({
            floor: floorKey,
            date: sch.date || key.split('_')[0],
            shift: sch.shift || key.split('_')[1] || 'night',
            submittedBy: sch.submittedBy || 'Captain'
          });
        }
      });
    };
    scan('lt1', lt1);
    scan('lt3', lt3);
    res.json({ pendingCount: items.length, items });
  } catch (err) {
    res.status(500).json({ error: 'Gagal menghitung pengajuan denah: ' + err.message });
  }
});

router.post('/floor-plan/submit', requireManagerOrCaptain, async (req, res) => {
  try {
    const floorParam = String(req.body?.floor || 'lt3').toLowerCase() === 'lt1' ? 'lt1' : 'lt3';
    const date = String(req.body?.date || '').trim();
    const shift = String(req.body?.shift || 'night').toLowerCase() === 'morning' ? 'morning' : 'night';
    const stations = Array.isArray(req.body?.stations) ? req.body.stations : null;
    if (!date || !stations) {
      return res.status(400).json({ error: 'Tanggal dan daftar station wajib diisi.' });
    }
    const existing = await readFloorPlanStore(floorParam);
    const scheduleKey = `${date}_${shift}`;
    const nowIso = new Date().toISOString();
    const submitter = req.body?.submittedBy || req.headers['x-staff-name'] || 'Captain';

    const nextSchedule = {
      ...(existing.schedules?.[scheduleKey] || {}),
      date,
      shift,
      status: 'SUBMITTED',
      stations,
      submittedBy: submitter,
      submittedAt: nowIso,
      updatedBy: submitter,
      updatedAt: nowIso
    };

    const payload = {
      ...existing,
      schedules: {
        ...existing.schedules,
        [scheduleKey]: nextSchedule
      },
      updatedAt: nowIso,
      updatedBy: submitter
    };

    await writeFloorPlanStore(floorParam, payload);
    broadcastEvent('FLOOR_PLAN_UPDATE', { floor: floorParam, scheduleKey, status: 'SUBMITTED', updatedAt: nowIso });
    res.json({ success: true, schedule: nextSchedule, floorPlan: payload });
  } catch (err) {
    res.status(500).json({ error: 'Gagal mengajukan denah ke management: ' + err.message });
  }
});

router.post('/floor-plan/approve', requireManager, async (req, res) => {
  try {
    const pin = req.headers['x-manager-pin'] || req.headers['x-admin-pin'] || req.body?.pin;
    const auth = await verifyManagementAuth(pin);
    if (!auth.authorized || auth.role === 'VIEW_ONLY') {
      return res.status(403).json({ error: 'Akses ditolak: Hanya Manager yang dapat publish denah.' });
    }
    const floorParam = String(req.body?.floor || 'lt3').toLowerCase() === 'lt1' ? 'lt1' : 'lt3';
    const date = String(req.body?.date || '').trim();
    const shift = String(req.body?.shift || 'night').toLowerCase() === 'morning' ? 'morning' : 'night';
    if (!date) {
      return res.status(400).json({ error: 'Tanggal wajib diisi.' });
    }
    const existing = await readFloorPlanStore(floorParam);
    const scheduleKey = `${date}_${shift}`;
    const prev = existing.schedules?.[scheduleKey] || {};
    const stations = Array.isArray(req.body?.stations) ? req.body.stations : (prev.stations || existing.defaultStations || []);
    const nowIso = new Date().toISOString();
    const reviewer = auth.reviewerName || 'Manager';

    const nextSchedule = {
      ...prev,
      date,
      shift,
      status: 'APPROVED',
      stations,
      approvedBy: reviewer,
      approvedAt: nowIso,
      updatedBy: reviewer,
      updatedAt: nowIso
    };

    const payload = {
      ...existing,
      schedules: {
        ...existing.schedules,
        [scheduleKey]: nextSchedule
      },
      updatedAt: nowIso,
      updatedBy: reviewer
    };

    await writeFloorPlanStore(floorParam, payload);
    await recordAuditLog({
      actor: reviewer,
      role: auth.role || 'MANAGER',
      action: 'FLOOR_PLAN_APPROVE',
      target: `${floorParam.toUpperCase()} · ${date} (${shift})`,
      detail: `ACC & publish denah (${stations.length} station)`
    }).catch(() => {});
    broadcastEvent('FLOOR_PLAN_UPDATE', { floor: floorParam, scheduleKey, status: 'APPROVED', updatedAt: nowIso });
    res.json({ success: true, schedule: nextSchedule, floorPlan: payload });
  } catch (err) {
    res.status(500).json({ error: 'Gagal publish denah: ' + err.message });
  }
});

router.post('/floor-plan/sync-from-roster', requireManagerOrCaptain, async (req, res) => {
  try {
    const floorParam = String(req.body?.floor || 'lt3').toLowerCase() === 'lt1' ? 'lt1' : 'lt3';
    const date = String(req.body?.date || '').trim();
    const shift = String(req.body?.shift || 'night').toLowerCase() === 'morning' ? 'morning' : 'night';
    const staffName = String(req.body?.staffName || '').trim();
    const staffId = req.body?.staffId || null;
    const targetStationId = req.body?.stationId ? String(req.body.stationId) : '';
    const targetStationName = req.body?.stationName ? String(req.body.stationName).trim() : '';
    const asApproved = Boolean(req.body?.asApproved);
    const actor = req.body?.submittedBy || req.headers['x-staff-name'] || 'Captain';

    if (!date || !staffName) {
      return res.status(400).json({ error: 'Tanggal dan nama staf wajib diisi.' });
    }

    const existing = await readFloorPlanStore(floorParam);
    const scheduleKey = `${date}_${shift}`;
    const prev = existing.schedules?.[scheduleKey] || {};
    const templateStations = existing.defaultStations?.length ? existing.defaultStations : (existing.stations || []);
    const defaultColors = ['#D4AF37', '#38BDF8', '#22C55E', '#F97316', '#EF4444', '#A855F7', '#EC4899', '#14B8A6'];

    let baseStations = Array.isArray(prev.stations) && prev.stations.length > 0
      ? prev.stations.map((s) => ({ ...s }))
      : templateStations.map((s) => ({ ...s, staffName: '', staffId: null }));

    baseStations = baseStations.map((s) => {
      const sameStaff =
        (staffId && s.staffId && String(s.staffId) === String(staffId)) ||
        (s.staffName && String(s.staffName).trim().toLowerCase() === staffName.toLowerCase());
      return sameStaff ? { ...s, staffName: '', staffId: null } : s;
    });

    if (targetStationId || targetStationName) {
      let foundIdx = baseStations.findIndex(
        (s) => (targetStationId && s.id === targetStationId) || (targetStationName && String(s.name || '').toLowerCase() === targetStationName.toLowerCase())
      );
      if (foundIdx === -1) {
        const idxNum = Number(String(targetStationName || targetStationId).replace(/[^0-9]/g, '')) || (baseStations.length + 1);
        const tpl = templateStations[idxNum - 1];
        baseStations.push({
          id: targetStationId || tpl?.id || `st_${idxNum}`,
          name: targetStationName || tpl?.name || `STATION ${idxNum}`,
          color: tpl?.color || defaultColors[(idxNum - 1) % defaultColors.length],
          x: typeof tpl?.x === 'number' ? tpl.x : (240 + ((idxNum - 1) % 4) * 240),
          y: typeof tpl?.y === 'number' ? tpl.y : (320 + Math.floor((idxNum - 1) / 4) * 90),
          targets: Array.isArray(tpl?.targets) ? [...tpl.targets] : [],
          staffName,
          staffId
        });
      } else {
        baseStations[foundIdx] = {
          ...baseStations[foundIdx],
          staffName,
          staffId
        };
      }
    }

    const nowIso = new Date().toISOString();
    const nextStatus = asApproved ? 'APPROVED' : (prev.status === 'APPROVED' ? 'APPROVED' : 'SUBMITTED');
    const nextSchedule = {
      ...prev,
      date,
      shift,
      status: nextStatus,
      stations: baseStations,
      submittedBy: prev.submittedBy || actor,
      submittedAt: prev.submittedAt || nowIso,
      updatedBy: actor,
      updatedAt: nowIso
    };

    const payload = {
      ...existing,
      schedules: {
        ...existing.schedules,
        [scheduleKey]: nextSchedule
      },
      updatedAt: nowIso,
      updatedBy: actor
    };

    await writeFloorPlanStore(floorParam, payload);
    await removeStaffFromOtherFloorPlans({
      date,
      staffId,
      staffName,
      keepFloor: floorParam,
      keepShift: shift,
      actor
    }).catch(() => {});
    broadcastEvent('FLOOR_PLAN_UPDATE', { floor: floorParam, scheduleKey, status: nextStatus, updatedAt: nowIso });
    res.json({ success: true, schedule: nextSchedule });
  } catch (err) {
    res.status(500).json({ error: 'Gagal sinkronisasi station dari roster: ' + err.message });
  }
});

router.get('/floor-plan/assignments', async (req, res) => {
  try {
    const startDate = req.query?.startDate ? String(req.query.startDate) : null;
    const endDate = req.query?.endDate ? String(req.query.endDate) : null;
    const includePending = String(req.query?.includePending || '') === '1';
    const [rawLt1, rawLt3] = await Promise.all([readFloorPlanStore('lt1'), readFloorPlanStore('lt3')]);
    const [lt1, lt3] = await Promise.all([
      reconcileFloorPlanWithRoster('lt1', rawLt1),
      reconcileFloorPlanWithRoster('lt3', rawLt3)
    ]);
    const assignments = [];
    const collect = (floorKey, store) => {
      Object.entries(store.schedules || {}).forEach(([key, sch]) => {
        if (!sch || !Array.isArray(sch.stations)) return;
        if (!includePending && sch.status !== 'APPROVED') return;
        const d = sch.date || key.split('_')[0];
        if (startDate && d < startDate) return;
        if (endDate && d > endDate) return;
        sch.stations.forEach((st) => {
          if (!st.staffName && !st.staffId) return;
          assignments.push({
            floor: floorKey,
            date: d,
            shift: sch.shift || key.split('_')[1] || 'night',
            status: sch.status,
            stationId: st.id,
            stationName: st.name,
            note: st.note || '',
            color: st.color,
            staffId: st.staffId || null,
            staffName: st.staffName || '',
            targets: Array.isArray(st.targets) ? st.targets : []
          });
        });
      });
    };
    collect('lt1', lt1);
    collect('lt3', lt3);
    res.json({ assignments });
  } catch (err) {
    res.status(500).json({ error: 'Gagal memuat penugasan station: ' + err.message });
  }
});

router.get('/floor-plan/my-station', async (req, res) => {
  try {
    const staffId = req.query?.staffId ? String(req.query.staffId) : '';
    const staffName = req.query?.staffName ? String(req.query.staffName).trim().toLowerCase() : '';
    const date = req.query?.date ? String(req.query.date) : new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    const [rawLt1, rawLt3] = await Promise.all([readFloorPlanStore('lt1'), readFloorPlanStore('lt3')]);
    const [lt1, lt3] = await Promise.all([
      reconcileFloorPlanWithRoster('lt1', rawLt1),
      reconcileFloorPlanWithRoster('lt3', rawLt3)
    ]);
    const matches = [];
    const scan = (floorKey, store) => {
      Object.entries(store.schedules || {}).forEach(([key, sch]) => {
        if (!sch || sch.status !== 'APPROVED' || !Array.isArray(sch.stations)) return;
        const d = sch.date || key.split('_')[0];
        if (d !== date) return;
        sch.stations.forEach((st) => {
          const idMatch = staffId && st.staffId && String(st.staffId) === staffId;
          const nameMatch = staffName && st.staffName && String(st.staffName).trim().toLowerCase() === staffName;
          if (idMatch || nameMatch) {
            matches.push({
              floor: floorKey,
              date: d,
              shift: sch.shift || key.split('_')[1] || 'night',
              stationId: st.id,
              stationName: st.name,
              note: st.note || '',
              color: st.color,
              targets: Array.isArray(st.targets) ? st.targets : []
            });
          }
        });
      });
    };
    scan('lt1', lt1);
    scan('lt3', lt3);
    res.json({ date, stations: matches, primary: matches[0] || null });
  } catch (err) {
    res.status(500).json({ error: 'Gagal memuat station staf: ' + err.message });
  }
});

router.get('/manager/audit-logs', requireManager, async (req, res) => {
  try {
    const limit = Math.max(10, Math.min(500, Number(req.query?.limit) || 250));
    const liveLogs = await readAuditLogs();
    const combined = [...liveLogs];

    try {
      let pts = [];
      if (isSupabaseConfigured && supabase) {
        const { data, error } = await supabase
          .from('staff_points')
          .select('id, staff_name, points, point_type, reason, given_by, created_at')
          .order('created_at', { ascending: false })
          .limit(120);
        if (!error && Array.isArray(data)) pts = data;
      } else {
        pts = db.prepare('SELECT id, staff_name, points, point_type, reason, given_by, created_at FROM staff_points ORDER BY created_at DESC LIMIT 120').all();
      }
      pts.forEach((p) => {
        if (!p.created_at) return;
        const plus = isPointPlus(p);
        combined.push({
          id: `hist_pt_${p.id}`,
          at: p.created_at,
          actor: p.given_by || 'Management',
          role: 'MANAGER',
          action: 'POINT_CREATE',
          target: p.staff_name || '-',
          detail: `${plus ? '+' : '-'}${Math.abs(Number(p.points || 0))} poin · ${p.reason || '-'}`
        });
      });
    } catch {}

    try {
      let delLogs = [];
      if (isSupabaseConfigured && supabase) {
        const { data } = await supabase
          .from('point_deletion_logs')
          .select('id, staff_name, points, point_type, reason, deleted_by, deleted_at')
          .order('deleted_at', { ascending: false })
          .limit(80);
        if (Array.isArray(data)) delLogs = data;
      } else {
        delLogs = db.prepare('SELECT id, staff_name, points, point_type, reason, deleted_by, deleted_at FROM point_deletion_logs ORDER BY deleted_at DESC LIMIT 80').all();
      }
      delLogs.forEach((d) => {
        if (!d.deleted_at) return;
        combined.push({
          id: `hist_pdel_${d.id}`,
          at: d.deleted_at,
          actor: d.deleted_by || 'Management',
          role: 'MANAGER',
          action: 'POINT_DELETE',
          target: d.staff_name || '-',
          detail: `Hapus poin ${Math.abs(Number(d.points || 0))} · ${d.reason || '-'}`
        });
      });
    } catch {}

    try {
      let leaves = [];
      if (isSupabaseConfigured && supabase) {
        const { data } = await supabase
          .from('leave_requests')
          .select('id, staff_name, leave_type, status, start_date, end_date, reviewed_by, reviewed_at, updated_at')
          .in('status', ['APPROVED', 'REJECTED'])
          .order('updated_at', { ascending: false })
          .limit(120);
        if (Array.isArray(data)) leaves = data;
      } else {
        leaves = db.prepare("SELECT id, staff_name, leave_type, status, start_date, end_date, reviewed_by, reviewed_at, updated_at FROM leave_requests WHERE status IN ('APPROVED', 'REJECTED') ORDER BY updated_at DESC LIMIT 120").all();
      }
      leaves.forEach((lr) => {
        const ts = lr.reviewed_at || lr.updated_at;
        if (!ts) return;
        combined.push({
          id: `hist_lr_${lr.id}`,
          at: ts,
          actor: lr.reviewed_by || 'Management',
          role: 'MANAGER',
          action: lr.status === 'APPROVED' ? 'LEAVE_APPROVE' : 'LEAVE_REJECT',
          target: lr.staff_name || '-',
          detail: `${lr.leave_type || 'Izin'} (${lr.start_date || ''}${lr.end_date && lr.end_date !== lr.start_date ? ` s/d ${lr.end_date}` : ''}) — ${lr.status}`
        });
      });
    } catch {}

    try {
      const [lt1, lt3] = await Promise.all([readFloorPlanStore('lt1'), readFloorPlanStore('lt3')]);
      const pushFloor = (fk, st) => {
        Object.entries(st.schedules || {}).forEach(([key, sch]) => {
          const ts = sch?.approvedAt || sch?.submittedAt || sch?.updatedAt;
          if (!ts) return;
          combined.push({
            id: `hist_fp_${fk}_${key}`,
            at: ts,
            actor: sch.approvedBy || sch.submittedBy || sch.updatedBy || 'Management',
            role: sch.approvedBy ? 'MANAGER' : 'CAPTAIN',
            action: sch.status === 'APPROVED' ? 'FLOOR_PLAN_APPROVE' : 'FLOOR_PLAN_OVERRIDE',
            target: `${fk.toUpperCase()} · ${sch.date || key}`,
            detail: `${sch.status === 'APPROVED' ? 'ACC & publish' : 'Pengajuan/update'} denah (${Array.isArray(sch.stations) ? sch.stations.length : 0} station)`
          });
        });
      };
      pushFloor('lt1', lt1);
      pushFloor('lt3', lt3);
    } catch {}

    const seen = new Set();
    const deduped = combined
      .filter((it) => {
        if (!it?.id || seen.has(it.id)) return false;
        seen.add(it.id);
        return true;
      })
      .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));

    res.json({ logs: deduped.slice(0, limit), total: deduped.length });
  } catch (err) {
    res.status(500).json({ error: 'Gagal memuat audit log: ' + err.message });
  }
});

router.get('/manager/alerts/summary', requireManager, async (req, res) => {
  try {
    const nowMs = Date.now();
    const overdueBreaks = [];
    let openShifts = [];
    if (isSupabaseConfigured && supabase) {
      try {
        const { data } = await supabase
          .from('attendance_logs')
          .select('id, staff_id, staff_name, venue, division, break_status, break_start_time')
          .eq('break_status', 'ON_BREAK');
        if (Array.isArray(data)) openShifts = data;
      } catch {}
    }
    if (openShifts.length === 0) {
      try {
        openShifts = db.prepare("SELECT id, staff_id, staff_name, venue, division, break_status, break_start_time FROM shifts WHERE break_status = 'ON_BREAK'").all();
      } catch {}
    }
    openShifts.forEach((sh) => {
      if (!sh.break_start_time) return;
      const elapsedMins = Math.floor((nowMs - new Date(sh.break_start_time).getTime()) / 60000);
      if (elapsedMins > 60) {
        overdueBreaks.push({
          id: sh.id,
          staffId: sh.staff_id,
          staffName: sh.staff_name || 'Staf',
          venue: sh.venue || '',
          division: sh.division || '',
          elapsedMinutes: elapsedMins,
          breakStartTime: sh.break_start_time
        });
      }
    });

    const [lt1, lt3] = await Promise.all([readFloorPlanStore('lt1'), readFloorPlanStore('lt3')]);
    let pendingFloorPlanCount = 0;
    [lt1, lt3].forEach((store) => {
      Object.values(store.schedules || {}).forEach((sch) => {
        if (sch?.status === 'SUBMITTED') pendingFloorPlanCount += 1;
      });
    });

    res.json({ overdueBreaks, pendingFloorPlanCount, checkedAt: new Date(nowMs).toISOString() });
  } catch (err) {
    res.status(500).json({ error: 'Gagal memuat ringkasan peringatan: ' + err.message });
  }
});

async function readStaffBlocks() {
  let raw = null;
  if (isSupabaseConfigured) {
    try { raw = await cloudDb.getSetting(APP_SETTINGS_KEYS.STAFF_BLOCKS); } catch {}
  }
  if (!raw) {
    try { raw = getSetting(APP_SETTINGS_KEYS.STAFF_BLOCKS); } catch {}
  }
  if (!raw) return {};
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function saveStaffBlocks(blocksMap) {
  const clean = blocksMap && typeof blocksMap === 'object' && !Array.isArray(blocksMap) ? blocksMap : {};
  try { setSetting(APP_SETTINGS_KEYS.STAFF_BLOCKS, clean); } catch {}
  if (isSupabaseConfigured) {
    try {
      await cloudDb.saveSetting(APP_SETTINGS_KEYS.STAFF_BLOCKS, clean, 'Daftar blokir absen masuk/keluar sementara staf');
    } catch {}
  }
}

function formatBlockDateId(ymd) {
  const m = String(ymd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(ymd || '-');
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function formatBlockWarningMessage(block) {
  const startLabel = formatBlockDateId(block?.startDate);
  const endLabel = formatBlockDateId(block?.endDate);
  return `halo! akun km sedang diblokir oleh pihak management, mulai dari tanggal ${startLabel} hingga tanggal ${endLabel}, kamu tetap bisa menggunakan fungsi lain di dalam aplikasi kecuali absen masuk dan keluar. Silahkan hubungi management jika ada pertanyaan lebih lanjut, terimakasih!`;
}

function overlayStaffBlocksOnRosterWeek(weekData, blocksMap, allStaff) {
  if (!weekData || !blocksMap || typeof blocksMap !== 'object' || Object.keys(blocksMap).length === 0) {
    return weekData;
  }
  const dates = Array.isArray(weekData.dates) ? weekData.dates : [];
  if (dates.length === 0) return weekData;
  const nextEntries = { ...(weekData.entriesByStaff || {}) };

  for (const st of allStaff || []) {
    const sid = String(st.id);
    for (const dObj of dates) {
      const dateStr = typeof dObj === 'string' ? dObj : dObj?.date;
      if (!dateStr) continue;
      const blk = getActiveBlockForStaff(st, blocksMap, dateStr);
      if (!blk) continue;
      const curStaffMap = { ...(nextEntries[sid] || {}) };
      const existing = curStaffMap[dateStr] || null;
      if (existing?.leaveType || ['CUTI', 'IZIN', 'SAKIT'].includes(String(existing?.label || '').toUpperCase())) {
        continue;
      }
      curStaffMap[dateStr] = {
        ...(existing || {
          staffId: sid,
          date: dateStr,
          floor: '',
          scheduleId: null,
          startTime: null,
          endTime: null,
          shiftNumber: null
        }),
        isOff: false,
        isAlpha: true,
        isBlocked: true,
        blockStartDate: blk.startDate,
        blockEndDate: blk.endDate,
        blockReason: blk.reason || '',
        label: 'ALPHA',
        note: existing?.note || ''
      };
      nextEntries[sid] = curStaffMap;
    }
  }

  return { ...weekData, entriesByStaff: nextEntries };
}

function getActiveBlockForStaff(staff, blocksMap, dateYmd) {
  if (!staff || !blocksMap || typeof blocksMap !== 'object') return null;
  const targetDate = String(dateYmd || getOperationalDateYMD(new Date())).slice(0, 10);
  const keys = [staff.id, staff.uuid, staff.legacy_code].filter(Boolean).map(String);
  for (const k of keys) {
    const b = blocksMap[k];
    if (!b || !b.startDate || !b.endDate) continue;
    const s = String(b.startDate).slice(0, 10);
    const e = String(b.endDate).slice(0, 10);
    if (s <= targetDate && targetDate <= e) {
      return { ...b, startDate: s, endDate: e };
    }
  }
  return null;
}

router.get('/admin/staff-blocks', requireManager, async (_req, res) => {
  try {
    const blocks = await readStaffBlocks();
    const todayYmd = getOperationalDateYMD(new Date());
    let pruned = false;
    for (const [k, v] of Object.entries(blocks)) {
      if (!v?.endDate || String(v.endDate).slice(0, 10) < todayYmd) {
        delete blocks[k];
        pruned = true;
      }
    }
    if (pruned) {
      await saveStaffBlocks(blocks).catch(() => {});
    }
    res.json({ blocks });
  } catch (err) {
    res.status(500).json({ error: 'Gagal memuat daftar blokir staf: ' + err.message });
  }
});

router.post('/admin/staff-blocks', requireManager, async (req, res) => {
  try {
    const { staffId, staffUuid, staffName, startDate, endDate, reason } = req.body || {};
    const primaryId = String(staffId || '').trim();
    const sDate = String(startDate || '').trim().slice(0, 10);
    const eDate = String(endDate || '').trim().slice(0, 10);
    if (!primaryId) return res.status(400).json({ error: 'staffId wajib diisi.' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sDate) || !/^\d{4}-\d{2}-\d{2}$/.test(eDate)) {
      return res.status(400).json({ error: 'Format tanggal wajib YYYY-MM-DD.' });
    }
    if (eDate < sDate) {
      return res.status(400).json({ error: 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.' });
    }

    const blocks = await readStaffBlocks();
    const actor = req.headers['x-manager-name'] || 'Manager';
    const entry = {
      staffId: primaryId,
      staffUuid: staffUuid ? String(staffUuid).trim() : null,
      staffName: String(staffName || primaryId).trim(),
      startDate: sDate,
      endDate: eDate,
      reason: String(reason || '').trim(),
      blockedBy: String(actor),
      blockedAt: new Date().toISOString()
    };

    blocks[primaryId] = entry;
    if (entry.staffUuid && entry.staffUuid !== primaryId) {
      blocks[entry.staffUuid] = entry;
    }

    await saveStaffBlocks(blocks);
    await recordAuditLog({
      actor: String(actor),
      role: 'MANAGER',
      action: 'STAFF_BLOCK',
      target: entry.staffName,
      detail: `Blokir absen masuk & keluar ${formatBlockDateId(sDate)} s/d ${formatBlockDateId(eDate)}${entry.reason ? ` (${entry.reason})` : ''}`
    }).catch(() => {});

    try { broadcastEvent('STAFF_BLOCK_UPDATE', { staffId: primaryId }); } catch {}
    res.json({ success: true, block: entry, message: formatBlockWarningMessage(entry) });
  } catch (err) {
    res.status(500).json({ error: 'Gagal memblokir staf: ' + err.message });
  }
});

router.delete('/admin/staff-blocks/:staffId', requireManager, async (req, res) => {
  try {
    const targetId = String(req.params.staffId || '').trim();
    if (!targetId) return res.status(400).json({ error: 'staffId wajib diisi.' });
    const blocks = await readStaffBlocks();
    const existing = blocks[targetId] || Object.values(blocks).find((b) => b && (b.staffId === targetId || b.staffUuid === targetId));
    const keysToRemove = new Set([targetId]);
    if (existing?.staffId) keysToRemove.add(String(existing.staffId));
    if (existing?.staffUuid) keysToRemove.add(String(existing.staffUuid));
    keysToRemove.forEach((k) => delete blocks[k]);

    await saveStaffBlocks(blocks);
    const actor = req.headers['x-manager-name'] || 'Manager';
    await recordAuditLog({
      actor: String(actor),
      role: 'MANAGER',
      action: 'STAFF_UNBLOCK',
      target: existing?.staffName || targetId,
      detail: 'Membuka blokir absen masuk & keluar staf.'
    }).catch(() => {});

    try { broadcastEvent('STAFF_BLOCK_UPDATE', { staffId: targetId }); } catch {}
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Gagal membuka blokir staf: ' + err.message });
  }
});

const POINT_REMINDER_INTERVAL_MS = 55 * 60 * 1000;

async function readPointReminderLog() {
  if (isSupabaseConfigured) {
    try {
      const val = await cloudDb.getSetting('point_reminder_last_sent');
      if (val && typeof val === 'object') return val;
    } catch {}
  }
  try {
    const localVal = getSetting('point_reminder_last_sent');
    if (localVal && typeof localVal === 'object') return localVal;
  } catch {}
  return {};
}

async function savePointReminderLog(log) {
  try {
    setSetting('point_reminder_last_sent', log);
  } catch {}
  if (isSupabaseConfigured) {
    try {
      await cloudDb.saveSetting('point_reminder_last_sent', log, 'Last hourly push reminder timestamp per staff for unaccepted points');
    } catch {}
  }
}

async function runPointReminderCycle({ force = false } = {}) {
  const notifyPointsEnabled = getSetting('notify_points') !== 0 && getSetting('notify_points') !== 'false';
  if (!notifyPointsEnabled) {
    return { skipped: true, reason: 'notify_points disabled', remindedCount: 0, pendingStaffCount: 0 };
  }

  let points = [];
  if (isSupabaseConfigured) {
    try {
      points = await cloudDb.getStaffPoints();
    } catch {}
  }
  if (!Array.isArray(points) || points.length === 0) {
    try {
      points = db.prepare('SELECT * FROM staff_points').all();
    } catch {}
  }

  const unaccepted = (Array.isArray(points) ? points : []).filter((p) => {
    if (!p) return false;
    if (p.deleted_at) return false;
    return p.status !== 'ACKNOWLEDGED';
  });

  if (unaccepted.length === 0) {
    return { skipped: false, remindedCount: 0, pendingStaffCount: 0 };
  }

  const grouped = new Map();
  for (const p of unaccepted) {
    const key = String(p.staff_id || p.staff_uuid || '').trim();
    if (!key) continue;
    if (!grouped.has(key)) {
      grouped.set(key, {
        staffKey: key,
        staffIds: new Set(),
        staffName: p.staff_name || 'Staff',
        items: []
      });
    }
    const entry = grouped.get(key);
    if (p.staff_id) entry.staffIds.add(String(p.staff_id));
    if (p.staff_uuid) entry.staffIds.add(String(p.staff_uuid));
    entry.items.push(p);
  }

  const reminderLog = await readPointReminderLog();
  const activeKeys = new Set(grouped.keys());
  let logDirty = false;
  for (const k of Object.keys(reminderLog)) {
    if (!activeKeys.has(k)) {
      delete reminderLog[k];
      logDirty = true;
    }
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let remindedCount = 0;

  for (const [staffKey, group] of grouped.entries()) {
    const lastIso = reminderLog[staffKey];
    const lastMs = lastIso ? new Date(lastIso).getTime() : 0;
    if (!force && lastMs && nowMs - lastMs < POINT_REMINDER_INTERVAL_MS) {
      continue;
    }
    const count = group.items.length;
    const hasMinus = group.items.some((p) => String(p.point_type || p.type || '').toUpperCase() === 'MINUS' || Number(p.points) < 0);
    const title = hasMinus
      ? `Pengingat: ${count} Poin Menunggu Persetujuan`
      : `Pengingat: ${count} Poin Baru Belum Disetujui`;
    const body = `Halo ${group.staffName}, Anda memiliki ${count} catatan poin yang belum dibaca & disetujui. Buka Staff Portal dan klik "Saya Mengerti" untuk menghentikan pengingat ini.`;

    try {
      await Promise.race([
        sendPushNotification({
          staffIds: Array.from(group.staffIds),
          title,
          body,
          url: '/',
          tag: `point-reminder-${staffKey}`
        }),
        new Promise((resolve) => setTimeout(() => resolve({ sentCount: 0, timeout: true }), 4500))
      ]);
      reminderLog[staffKey] = nowIso;
      logDirty = true;
      remindedCount += 1;
    } catch {}
  }

  let swapsRemindedCount = 0;
  try {
    const allSwaps = await getSwapRequests();
    const pendingSwaps = (Array.isArray(allSwaps) ? allSwaps : []).filter((sw) => sw?.status === 'PENDING_PEER' && sw?.targetStaffId);
    let allStaffCache = null;
    for (const sw of pendingSwaps) {
      const swKey = `swap:${sw.id}`;
      const lastSwIso = reminderLog[swKey];
      const lastSwMs = lastSwIso ? new Date(lastSwIso).getTime() : 0;
      if (!force && lastSwMs && nowMs - lastSwMs < POINT_REMINDER_INTERVAL_MS) continue;
      if (!allStaffCache) {
        try {
          allStaffCache = isSupabaseConfigured
            ? await cloudDb.getStaff('ALL')
            : db.prepare('SELECT id, uuid, code, legacy_code, name FROM staff').all();
        } catch {
          allStaffCache = [];
        }
      }
      const targetIds = new Set([String(sw.targetStaffId)]);
      const match = (allStaffCache || []).find((s) =>
        String(s.id || '') === String(sw.targetStaffId) ||
        String(s.uuid || '') === String(sw.targetStaffId) ||
        String(s.code || '') === String(sw.targetStaffId) ||
        String(s.legacy_code || '') === String(sw.targetStaffId) ||
        (sw.targetStaffName && String(s.name || '').toLowerCase() === String(sw.targetStaffName).toLowerCase())
      );
      if (match) {
        [match.id, match.uuid, match.code, match.legacy_code].filter(Boolean).forEach((v) => targetIds.add(String(v)));
      }
      await Promise.race([
        sendPushNotification({
          staffIds: Array.from(targetIds),
          title: `🔄 Pengingat Tukar Shift dari ${sw.requesterName || 'Rekan'}`,
          body: `Ajakan tukar shift tgl ${sw.date || ''} masih menunggu persetujuan Anda. Buka Staff Portal → Jadwal Saya.`,
          url: '/',
          tag: `swap-peer-${sw.id}`
        }),
        new Promise((resolve) => setTimeout(() => resolve({ sentCount: 0, timeout: true }), 4500))
      ]).catch(() => {});
      reminderLog[swKey] = nowIso;
      logDirty = true;
      swapsRemindedCount += 1;
    }
  } catch {}

  if (logDirty) {
    await savePointReminderLog(reminderLog);
  }

  return {
    skipped: false,
    pendingStaffCount: grouped.size,
    unacceptedPointCount: unaccepted.length,
    remindedCount,
    swapsRemindedCount
  };
}

async function handlePointReminderCron(req, res) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const authHeader = String(req.headers.authorization || '');
    const managerPin = req.headers['x-manager-pin'];
    const isBearerValid = authHeader === `Bearer ${cronSecret}`;
    if (!isBearerValid) {
      const mgmt = managerPin ? await verifyManagementAuth(managerPin) : { authorized: false };
      if (!mgmt.authorized) {
        return res.status(401).json({ error: 'Unauthorized cron call.' });
      }
    }
  }
  try {
    const force = req.query?.force === '1' || req.body?.force === true;
    const result = await runPointReminderCycle({ force });
    return res.json({ success: true, ...result });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

router.get('/cron/point-reminders', handlePointReminderCron);
router.post('/cron/point-reminders', handlePointReminderCron);

if (!process.env.VERCEL && !globalThis.__pointReminderTimerStarted) {
  globalThis.__pointReminderTimerStarted = true;
  setInterval(() => {
    runPointReminderCycle().catch(() => {});
  }, 60 * 60 * 1000);
}

const TOILET_INSPECTIONS_KEY = 'toilet_inspections_v2';
const TOILET_INSPECTIONS_MAX = 250;
const TOILET_RESET_CUTOFF_ISO = '2026-11-22T16:00:00.000Z';

async function loadToiletInspections() {
  let list = null;
  if (isSupabaseConfigured) {
    try {
      const cloud = await cloudDb.getSetting(TOILET_INSPECTIONS_KEY);
      if (Array.isArray(cloud)) list = cloud;
    } catch {}
  }
  if (!Array.isArray(list)) {
    try {
      const local = getSetting(TOILET_INSPECTIONS_KEY);
      if (Array.isArray(local)) list = local;
    } catch {}
  }
  return Array.isArray(list) ? list : [];
}

async function saveToiletInspections(list) {
  const safeList = (Array.isArray(list) ? list : []).slice(0, TOILET_INSPECTIONS_MAX);
  try {
    setSetting(TOILET_INSPECTIONS_KEY, safeList);
  } catch {}
  if (isSupabaseConfigured) {
    await cloudDb.saveSetting(TOILET_INSPECTIONS_KEY, safeList, 'Checklist Inspeksi Toilet (Synced API + Cloudinary)');
  }
  return safeList;
}

router.get('/toilet/inspections', async (req, res) => {
  try {
    const rawLimit = Number(req.query?.limit || 25);
    const limit = Math.max(1, Math.min(100, Number.isFinite(rawLimit) ? rawLimit : 25));
    const all = await loadToiletInspections();
    const filtered = all
      .filter((item) => item && (!item.created_at || item.created_at >= TOILET_RESET_CUTOFF_ISO))
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
      .slice(0, limit);
    return res.json({ success: true, inspections: filtered });
  } catch (err) {
    console.error('Error fetching toilet inspections:', err);
    return res.status(500).json({ error: 'Gagal memuat data inspeksi toilet: ' + err.message });
  }
});

router.post('/toilet/upload-photo', async (req, res) => {
  try {
    const { base64Data, qrToken = 'QR' } = req.body || {};
    if (!base64Data || typeof base64Data !== 'string' || !base64Data.startsWith('data:image')) {
      return res.status(400).json({ error: 'Foto tidak valid.' });
    }
    const safePrefix = `toilet_${String(qrToken).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40)}`;
    const url = await savePhoto(base64Data, safePrefix);
    if (!url) {
      return res.status(500).json({ error: 'Gagal mengunggah foto toilet.' });
    }
    return res.json({ success: true, url });
  } catch (err) {
    console.error('Error uploading toilet photo:', err);
    return res.status(500).json({ error: 'Gagal mengunggah foto toilet: ' + err.message });
  }
});

router.post('/toilet/inspections', async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.location_id || !body.staff_name) {
      return res.status(400).json({ error: 'location_id dan staff_name wajib disertakan.' });
    }
    const nowIso = body.created_at || new Date().toISOString();
    const inspection = {
      id: body.id || `ins-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      location_id: String(body.location_id),
      qr_token: String(body.qr_token || ''),
      staff_id: body.staff_id ? String(body.staff_id) : null,
      staff_name: String(body.staff_name),
      overall_status: body.overall_status === 'fail' ? 'fail' : 'pass',
      photo_url: body.photo_url || null,
      notes: String(body.notes || ''),
      task_results: Array.isArray(body.task_results) ? body.task_results : [],
      upload_attempts: Number(body.upload_attempts || 1),
      telegram_notified: false,
      created_at: nowIso
    };

    const existing = await loadToiletInspections();
    const nextList = [inspection, ...existing.filter((x) => x && x.id !== inspection.id)];
    await saveToiletInspections(nextList);

    try {
      broadcastEvent('TOILET_UPDATE', { inspection });
    } catch {}

    return res.json({ success: true, inspection });
  } catch (err) {
    console.error('Error saving toilet inspection:', err);
    return res.status(500).json({ error: 'Gagal menyimpan inspeksi toilet: ' + err.message });
  }
});

const PAYROLL_PROFILES_KEY = 'staff_payroll_profiles_v1';
const PAYROLL_PAYSLIPS_KEY = 'staff_payslips_v1';
const PAYROLL_PAYSLIPS_MAX = 400;

async function loadPayrollProfiles() {
  let map = null;
  if (isSupabaseConfigured) {
    try {
      const cloud = await cloudDb.getSetting(PAYROLL_PROFILES_KEY);
      if (cloud && typeof cloud === 'object' && !Array.isArray(cloud)) map = cloud;
    } catch {}
  }
  if (!map) {
    try {
      const local = getSetting(PAYROLL_PROFILES_KEY);
      if (local && typeof local === 'object' && !Array.isArray(local)) map = local;
    } catch {}
  }
  return map || {};
}

async function savePayrollProfiles(map) {
  const safe = map && typeof map === 'object' && !Array.isArray(map) ? map : {};
  try { setSetting(PAYROLL_PROFILES_KEY, safe); } catch {}
  if (isSupabaseConfigured) {
    await cloudDb.saveSetting(PAYROLL_PROFILES_KEY, safe, 'Staff Base Salary Profiles (Manager Only)');
  }
  return safe;
}

async function loadPayslips() {
  let list = null;
  if (isSupabaseConfigured) {
    try {
      const cloud = await cloudDb.getSetting(PAYROLL_PAYSLIPS_KEY);
      if (Array.isArray(cloud)) list = cloud;
    } catch {}
  }
  if (!Array.isArray(list)) {
    try {
      const local = getSetting(PAYROLL_PAYSLIPS_KEY);
      if (Array.isArray(local)) list = local;
    } catch {}
  }
  return Array.isArray(list) ? list : [];
}

async function savePayslips(list) {
  const safe = (Array.isArray(list) ? list : []).slice(0, PAYROLL_PAYSLIPS_MAX);
  try { setSetting(PAYROLL_PAYSLIPS_KEY, safe); } catch {}
  if (isSupabaseConfigured) {
    await cloudDb.saveSetting(PAYROLL_PAYSLIPS_KEY, safe, 'Staff Monthly Payslip Snapshots');
  }
  return safe;
}

function getPayrollStaffKey(staffOrId) {
  if (!staffOrId) return '';
  if (typeof staffOrId === 'string') return staffOrId.trim();
  return String(staffOrId.legacy_code || staffOrId.id || staffOrId.uuid || '').trim();
}

function findPayrollProfileForStaff(profiles, staff) {
  if (!profiles || typeof profiles !== 'object') return null;
  const keys = [staff?.legacy_code, staff?.id, staff?.uuid, staff?.code].filter(Boolean).map(String);
  for (const k of keys) {
    if (profiles[k]) return profiles[k];
  }
  return null;
}

async function loadPayrollSourceData(periodKey) {
  const bounds = getMonthPeriodBounds(periodKey);
  let staffList = [];
  let shifts = [];
  let leaveRequests = [];
  let points = [];
  let overtimeLogs = [];
  let dayAdjustments = [];
  let flexibleStaffIds = [];
  let masterSettings = null;

  if (isSupabaseConfigured) {
    const [st, sh, lv, pt, ot, adj, flex, ms] = await Promise.all([
      cloudDb.getStaff().catch(() => []),
      cloudDb.getShifts({ startDate: bounds.startDate, endDate: bounds.endDate }).catch(() => []),
      cloudDb.getLeaveRequests().catch(() => []),
      cloudDb.getStaffPoints().catch(() => []),
      cloudDb.getSetting('staff_overtime_logs').catch(() => []),
      cloudDb.getStaffDayAdjustments(bounds.periodKey).catch(() => []),
      cloudDb.getSetting('flexible_9h_staff_ids').catch(() => []),
      cloudDb.getSetting('master_settings').catch(() => null)
    ]);
    staffList = Array.isArray(st) ? st : [];
    shifts = Array.isArray(sh) ? sh : [];
    leaveRequests = Array.isArray(lv) ? lv : [];
    points = Array.isArray(pt) ? pt : [];
    overtimeLogs = Array.isArray(ot) ? ot : [];
    dayAdjustments = Array.isArray(adj) ? adj : [];
    flexibleStaffIds = Array.isArray(flex) ? flex : [];
    if (typeof ms === 'string') {
      try { masterSettings = JSON.parse(ms); } catch { masterSettings = null; }
    } else {
      masterSettings = ms && typeof ms === 'object' ? ms : null;
    }
  }

  if (staffList.length === 0) {
    try { staffList = db.prepare('SELECT * FROM staff').all(); } catch {}
  }
  if (shifts.length === 0) {
    try { shifts = db.prepare('SELECT * FROM shifts WHERE shift_date >= ? AND shift_date <= ?').all(bounds.startDate, bounds.endDate); } catch {}
  }
  if (leaveRequests.length === 0) {
    try { leaveRequests = db.prepare('SELECT * FROM leave_requests').all(); } catch {}
  }
  if (points.length === 0) {
    try { points = db.prepare('SELECT * FROM staff_points').all(); } catch {}
  }
  if (overtimeLogs.length === 0) {
    try {
      const localOt = getSetting('staff_overtime_logs');
      if (Array.isArray(localOt)) overtimeLogs = localOt;
    } catch {}
  }
  if (dayAdjustments.length === 0) {
    try {
      const localAdj = getSetting('staff_day_adjustments');
      if (Array.isArray(localAdj)) dayAdjustments = localAdj;
    } catch {}
  }
  if (flexibleStaffIds.length === 0) {
    try {
      const localFlex = getSetting('flexible_9h_staff_ids');
      if (Array.isArray(localFlex)) flexibleStaffIds = localFlex;
    } catch {}
  }
  if (!masterSettings) {
    try {
      const localMs = getSetting('master_settings');
      masterSettings = typeof localMs === 'string' ? JSON.parse(localMs) : localMs;
    } catch {}
  }

  const payrollConfig = normalizePayrollConfig(masterSettings, bounds.periodKey);
  return { bounds, staffList, shifts, leaveRequests, points, overtimeLogs, dayAdjustments, flexibleStaffIds, payrollConfig };
}

function buildPayslipSnapshot({ staff, baseSalary, allowance = 0, attendanceAllowance = 0, mealAllowance = 0, serviceCharge = 0, kasbon = 0, notes = '', status = 'DRAFT', actor = 'Manager', sourceData }) {
  const { bounds, shifts, leaveRequests, points, overtimeLogs, dayAdjustments, flexibleStaffIds, payrollConfig } = sourceData;
  const metrics = aggregatePeriodPayrollMetrics({
    staff,
    shifts,
    leaveRequests,
    points,
    overtimeLogs,
    dayAdjustments,
    flexibleStaffIds,
    startDate: bounds.startDate,
    endDate: bounds.endDate
  });
  const breakdown = computePayslipBreakdown({
    baseSalary,
    allowance,
    attendanceAllowance,
    mealAllowance,
    serviceCharge,
    workDays: metrics.paidWorkDays ?? metrics.effectiveWorkDays,
    attendedDays: metrics.effectiveWorkDays,
    paidLeaveDays: metrics.paidLeaveDays || 0,
    approvedUnpaidLeaveDays: metrics.approvedUnpaidLeaveDays || 0,
    overtimeMinutes: metrics.overtimeMinutes || 0,
    totalPoints: metrics.accumulatedPoints,
    totalLateMinutes: metrics.accumulatedLateMinutes,
    kasbon,
    payrollConfig,
    prorateAllowance: staff?.is_active === false || staff?.is_active === 0
  });
  const staffKey = getPayrollStaffKey(staff);
  const nowIso = new Date().toISOString();
  return {
    id: `ps_${bounds.periodKey}_${staffKey}`,
    periodKey: bounds.periodKey,
    startDate: bounds.startDate,
    endDate: bounds.endDate,
    staffId: staffKey,
    staffUuid: staff?.id || staff?.uuid || null,
    staffName: String(staff?.name || staffKey),
    venue: String(staff?.venue || ''),
    division: String(staff?.division || staff?.role || ''),
    role: String(staff?.role || ''),
    status: status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT',
    metrics,
    breakdown,
    notes: String(notes || '').trim(),
    updatedBy: String(actor || 'Manager'),
    updatedAt: nowIso,
    publishedAt: status === 'PUBLISHED' ? nowIso : null
  };
}

router.get('/payroll/profiles', requireFullManager, async (req, res) => {
  try {
    const profiles = await loadPayrollProfiles();
    return res.json({ success: true, profiles });
  } catch (err) {
    return res.status(500).json({ error: 'Gagal memuat profil gaji: ' + err.message });
  }
});

router.get('/payroll/profile/:staffId', requireFullManager, async (req, res) => {
  try {
    const staffId = String(req.params.staffId || '').trim();
    const profiles = await loadPayrollProfiles();
    const profile = profiles[staffId] || { baseSalary: 0, allowance: 0, attendanceAllowance: 0, mealAllowance: 0, serviceCharge: 0, updatedAt: null, updatedBy: null };
    return res.json({ success: true, staffId, profile });
  } catch (err) {
    return res.status(500).json({ error: 'Gagal memuat profil gaji staf: ' + err.message });
  }
});

router.post('/payroll/profile/:staffId', requireFullManager, async (req, res) => {
  try {
    const staffId = String(req.params.staffId || '').trim();
    if (!staffId) return res.status(400).json({ error: 'staffId wajib disertakan.' });
    const rawBase = Number(req.body?.baseSalary);
    if (!Number.isFinite(rawBase) || rawBase < 0) {
      return res.status(400).json({ error: 'Gaji pokok harus berupa angka >= 0.' });
    }
    const baseSalary = Math.round(rawBase);
    const allowance = Math.max(0, Math.round(Number(req.body?.allowance) || 0));
    const attendanceAllowance = Math.max(0, Math.round(Number(req.body?.attendanceAllowance) || 0));
    const mealAllowance = Math.max(0, Math.round(Number(req.body?.mealAllowance) || 0));
    const serviceCharge = 0;
    const profiles = await loadPayrollProfiles();
    const actor = req.adminAuth?.reviewerName || req.body?.actor || 'Manager';
    profiles[staffId] = {
      baseSalary,
      allowance,
      attendanceAllowance,
      mealAllowance,
      serviceCharge,
      notes: String(req.body?.notes || '').trim(),
      updatedAt: new Date().toISOString(),
      updatedBy: actor
    };
    await savePayrollProfiles(profiles);
    await recordAuditLog({
      actor,
      role: req.adminAuth?.role || 'MANAGER',
      action: 'PAYROLL_UPDATE',
      target: String(req.body?.staffName || staffId),
      detail: `Update gaji pokok menjadi Rp ${baseSalary.toLocaleString('id-ID')} (Tunj: ${allowance.toLocaleString('id-ID')}, Hadir: ${attendanceAllowance.toLocaleString('id-ID')}, Makan: ${mealAllowance.toLocaleString('id-ID')})`
    }).catch(() => {});
    return res.json({ success: true, staffId, profile: profiles[staffId] });
  } catch (err) {
    return res.status(500).json({ error: 'Gagal menyimpan gaji pokok: ' + err.message });
  }
});

router.get('/payroll/preview', requireFullManager, async (req, res) => {
  try {
    const periodKey = String(req.query?.periodKey || '').trim() || undefined;
    const [sourceData, profiles, existingSlips] = await Promise.all([
      loadPayrollSourceData(periodKey),
      loadPayrollProfiles(),
      loadPayslips()
    ]);
    const activeStaff = sourceData.staffList.filter((s) => s && s.is_active !== false && s.is_active !== 0);
    const slipByStaff = new Map();
    for (const ps of existingSlips) {
      if (ps && ps.periodKey === sourceData.bounds.periodKey) {
        if (ps.staffId) slipByStaff.set(String(ps.staffId), ps);
        if (ps.staffUuid) slipByStaff.set(String(ps.staffUuid), ps);
      }
    }
    const previews = activeStaff.map((staff) => {
      const profile = findPayrollProfileForStaff(profiles, staff) || {};
      const key = getPayrollStaffKey(staff);
      const saved = slipByStaff.get(key) || slipByStaff.get(String(staff.id || '')) || null;
      const snap = buildPayslipSnapshot({
        staff,
        baseSalary: Math.max(0, Math.round(Number(profile.baseSalary) || 0)),
        allowance: Math.max(0, Math.round(Number(profile.allowance) || 0)),
        attendanceAllowance: Math.max(0, Math.round(Number(profile.attendanceAllowance) || 0)),
        mealAllowance: Math.max(0, Math.round(Number(profile.mealAllowance) || 0)),
        serviceCharge: 0,
        kasbon: Math.max(0, Math.round(Number(saved?.breakdown?.kasbon) || 0)),
        notes: saved?.notes || profile?.notes || '',
        status: saved?.status || 'PREVIEW',
        actor: req.adminAuth?.reviewerName || 'Manager',
        sourceData
      });
      return {
        ...snap,
        status: saved?.status || 'PREVIEW',
        isSaved: Boolean(saved),
        savedId: saved?.id || null
      };
    });
    return res.json({ success: true, periodKey: sourceData.bounds.periodKey, config: sourceData.payrollConfig, previews });
  } catch (err) {
    return res.status(500).json({ error: 'Gagal menghitung preview gaji: ' + err.message });
  }
});

router.get('/payroll/payslips', requireFullManager, async (req, res) => {
  try {
    const { periodKey, staffId } = req.query || {};
    let list = await loadPayslips();
    if (periodKey) list = list.filter((p) => p && p.periodKey === String(periodKey));
    if (staffId) {
      const target = String(staffId).trim();
      list = list.filter((p) => p && (p.staffId === target || p.staffUuid === target));
    }
    list.sort((a, b) => String(b.periodKey || '').localeCompare(String(a.periodKey || '')) || String(a.staffName || '').localeCompare(String(b.staffName || '')));
    return res.json({ success: true, payslips: list });
  } catch (err) {
    return res.status(500).json({ error: 'Gagal memuat daftar slip gaji: ' + err.message });
  }
});

router.post('/payroll/payslips', requireFullManager, async (req, res) => {
  try {
    const {
      staffId,
      periodKey,
      kasbon = 0,
      notes = '',
      status = 'DRAFT',
      baseSalaryOverride,
      allowanceOverride,
      attendanceAllowanceOverride,
      mealAllowanceOverride,
      serviceChargeOverride
    } = req.body || {};
    if (!staffId) return res.status(400).json({ error: 'staffId wajib disertakan.' });
    const safeKasbon = Math.max(0, Math.round(Number(kasbon) || 0));
    const sourceData = await loadPayrollSourceData(periodKey);
    const profiles = await loadPayrollProfiles();

    const targetId = String(staffId).trim();
    const staff = sourceData.staffList.find(
      (s) => [s.id, s.uuid, s.legacy_code, s.code].filter(Boolean).map(String).includes(targetId)
    );
    if (!staff) return res.status(404).json({ error: 'Data staf tidak ditemukan.' });

    const profile = findPayrollProfileForStaff(profiles, staff);
    const baseSalary = baseSalaryOverride != null
      ? Math.max(0, Math.round(Number(baseSalaryOverride) || 0))
      : Math.max(0, Math.round(Number(profile?.baseSalary) || 0));
    const allowance = allowanceOverride != null
      ? Math.max(0, Math.round(Number(allowanceOverride) || 0))
      : Math.max(0, Math.round(Number(profile?.allowance) || 0));
    const attendanceAllowance = attendanceAllowanceOverride != null
      ? Math.max(0, Math.round(Number(attendanceAllowanceOverride) || 0))
      : Math.max(0, Math.round(Number(profile?.attendanceAllowance) || 0));
    const mealAllowance = mealAllowanceOverride != null
      ? Math.max(0, Math.round(Number(mealAllowanceOverride) || 0))
      : Math.max(0, Math.round(Number(profile?.mealAllowance) || 0));
    const serviceCharge = 0;
    const actor = req.adminAuth?.reviewerName || 'Manager';

    const snapshot = buildPayslipSnapshot({
      staff,
      baseSalary,
      allowance,
      attendanceAllowance,
      mealAllowance,
      serviceCharge,
      kasbon: safeKasbon,
      notes,
      status: status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT',
      actor,
      sourceData
    });

    const existing = await loadPayslips();
    const next = [snapshot, ...existing.filter((p) => p && p.id !== snapshot.id)];
    await savePayslips(next);

    if (snapshot.status === 'PUBLISHED') {
      try { broadcastEvent('PAYROLL_UPDATE', { periodKey: snapshot.periodKey, staffId: snapshot.staffId }); } catch {}
    }
    await recordAuditLog({
      actor,
      role: req.adminAuth?.role || 'MANAGER',
      action: snapshot.status === 'PUBLISHED' ? 'PAYROLL_PUBLISH' : 'PAYROLL_UPDATE',
      target: snapshot.staffName,
      detail: `${snapshot.status === 'PUBLISHED' ? 'Terbitkan' : 'Simpan draft'} slip gaji ${snapshot.periodKey} · THP Rp ${snapshot.breakdown.thp.toLocaleString('id-ID')}`
    }).catch(() => {});

    return res.json({ success: true, payslip: snapshot });
  } catch (err) {
    return res.status(500).json({ error: 'Gagal menyimpan slip gaji: ' + err.message });
  }
});

router.post('/payroll/payslips/publish-all', requireFullManager, async (req, res) => {
  try {
    const { periodKey, kasbonMap = {} } = req.body || {};
    const sourceData = await loadPayrollSourceData(periodKey);
    const profiles = await loadPayrollProfiles();
    const existing = await loadPayslips();
    const actor = req.adminAuth?.reviewerName || 'Manager';

    const activeStaff = sourceData.staffList.filter((s) => s && s.is_active !== false && s.is_active !== 0);
    const createdSnapshots = [];

    for (const staff of activeStaff) {
      const profile = findPayrollProfileForStaff(profiles, staff);
      const baseSalary = Math.max(0, Math.round(Number(profile?.baseSalary) || 0));
      if (baseSalary <= 0) continue;

      const key = getPayrollStaffKey(staff);
      const prev = existing.find((p) => p && p.periodKey === sourceData.bounds.periodKey && (p.staffId === key || p.staffUuid === staff?.id));
      const overrideKasbon = kasbonMap[key] ?? kasbonMap[staff?.id] ?? prev?.breakdown?.kasbon ?? 0;

      createdSnapshots.push(
        buildPayslipSnapshot({
          staff,
          baseSalary,
          allowance: Math.max(0, Math.round(Number(profile?.allowance) || 0)),
          attendanceAllowance: Math.max(0, Math.round(Number(profile?.attendanceAllowance) || 0)),
          mealAllowance: Math.max(0, Math.round(Number(profile?.mealAllowance) || 0)),
          serviceCharge: 0,
          kasbon: Math.max(0, Math.round(Number(overrideKasbon) || 0)),
          notes: prev?.notes || '',
          status: 'PUBLISHED',
          actor,
          sourceData
        })
      );
    }

    if (createdSnapshots.length === 0) {
      return res.status(400).json({ error: 'Belum ada staf aktif dengan gaji pokok (> Rp 0) untuk diterbitkan.' });
    }

    const createdIds = new Set(createdSnapshots.map((s) => s.id));
    const next = [...createdSnapshots, ...existing.filter((p) => p && !createdIds.has(p.id))];
    await savePayslips(next);

    try { broadcastEvent('PAYROLL_UPDATE', { periodKey: sourceData.bounds.periodKey, count: createdSnapshots.length }); } catch {}
    await recordAuditLog({
      actor,
      role: req.adminAuth?.role || 'MANAGER',
      action: 'PAYROLL_PUBLISH_ALL',
      target: sourceData.bounds.periodKey,
      detail: `Publish massal ${createdSnapshots.length} slip gaji periode ${sourceData.bounds.periodKey}`
    }).catch(() => {});

    return res.json({
      success: true,
      periodKey: sourceData.bounds.periodKey,
      publishedCount: createdSnapshots.length,
      payslips: createdSnapshots
    });
  } catch (err) {
    return res.status(500).json({ error: 'Gagal publish massal slip gaji: ' + err.message });
  }
});

router.post('/payroll/payslips/:id/unpublish', requireFullManager, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const existing = await loadPayslips();
    const idx = existing.findIndex((p) => p && p.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Slip gaji tidak ditemukan.' });
    const target = existing[idx];
    const actor = req.adminAuth?.reviewerName || 'Manager';
    const updated = {
      ...target,
      status: 'DRAFT',
      publishedAt: null,
      updatedBy: actor,
      updatedAt: new Date().toISOString()
    };
    const next = [...existing];
    next[idx] = updated;
    await savePayslips(next);
    try { broadcastEvent('PAYROLL_UPDATE', { periodKey: updated.periodKey, staffId: updated.staffId }); } catch {}
    await recordAuditLog({
      actor,
      role: req.adminAuth?.role || 'MANAGER',
      action: 'PAYROLL_UNPUBLISH',
      target: updated.staffName || id,
      detail: `Tarik kembali slip gaji periode ${updated.periodKey} ke status DRAFT`
    }).catch(() => {});
    return res.json({ success: true, payslip: updated });
  } catch (err) {
    return res.status(500).json({ error: 'Gagal menarik kembali slip gaji: ' + err.message });
  }
});

router.delete('/payroll/payslips/:id', requireFullManager, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const existing = await loadPayslips();
    const target = existing.find((p) => p && p.id === id);
    if (!target) return res.status(404).json({ error: 'Slip gaji tidak ditemukan.' });
    const next = existing.filter((p) => p && p.id !== id);
    await savePayslips(next);
    await recordAuditLog({
      actor: req.adminAuth?.reviewerName || 'Manager',
      role: req.adminAuth?.role || 'MANAGER',
      action: 'PAYROLL_UPDATE',
      target: target.staffName || id,
      detail: `Hapus slip gaji periode ${target.periodKey}`
    }).catch(() => {});
    return res.json({ success: true, deletedId: id });
  } catch (err) {
    return res.status(500).json({ error: 'Gagal menghapus slip gaji: ' + err.message });
  }
});

router.post('/payroll/my-payslips', async (req, res) => {
  try {
    const cleanPin = String(req.body?.pin || '').trim();
    if (!cleanPin || cleanPin.length < 4) {
      return res.status(400).json({ error: 'PIN staf wajib diisi.' });
    }
    let staff = null;
    if (isSupabaseConfigured) {
      const list = await cloudDb.getStaff().catch(() => []);
      staff = (Array.isArray(list) ? list : []).find((s) => String(s.pin || '').trim() === cleanPin && s.is_active !== false);
    }
    if (!staff) {
      try {
        staff = db.prepare('SELECT * FROM staff WHERE pin = ? AND (is_active = 1 OR is_active IS NULL)').get(cleanPin);
      } catch {}
    }
    if (!staff) {
      return res.status(401).json({ error: 'PIN staf tidak valid.' });
    }

    const idSet = new Set([staff.id, staff.uuid, staff.legacy_code, staff.code].filter(Boolean).map(String));
    const all = await loadPayslips();
    const mine = all
      .filter((p) => p && p.status === 'PUBLISHED' && (idSet.has(String(p.staffId)) || (p.staffUuid && idSet.has(String(p.staffUuid)))))
      .sort((a, b) => String(b.periodKey || '').localeCompare(String(a.periodKey || '')));

    return res.json({ success: true, payslips: mine });
  } catch (err) {
    return res.status(500).json({ error: 'Gagal memuat slip gaji pribadi: ' + err.message });
  }
});

router.get('/admin/system-health', requireManager, async (req, res) => {
  try {
    const supaUrl = process.env.SUPABASE_URL || '';
    const refMatch = supaUrl.match(/https?:\/\/([a-z0-9-]+)\.supabase\.co/i);
    const supabaseRef = refMatch ? refMatch[1] : null;
    const cloudinaryActive = Boolean(isCloudinaryConfigured());

    let topSettings = [];
    let totalSettingsKB = 0;
    let settingsCount = 0;
    if (isSupabaseConfigured && supabase) {
      const { data } = await supabase.from('app_settings').select('key, value');
      if (Array.isArray(data)) {
        settingsCount = data.length;
        const sizes = data.map((row) => {
          const bytes = Buffer.byteLength(JSON.stringify(row.value ?? ''), 'utf8');
          totalSettingsKB += bytes / 1024;
          return { key: row.key, kb: Number((bytes / 1024).toFixed(1)) };
        });
        sizes.sort((a, b) => b.kb - a.kb);
        topSettings = sizes.slice(0, 5);
      }
    }

    return res.json({
      success: true,
      supabaseConfigured: isSupabaseConfigured,
      supabaseRef,
      cloudinaryActive,
      settingsCount,
      totalSettingsKB: Number(totalSettingsKB.toFixed(1)),
      topSettings,
      checkedAt: new Date().toISOString()
    });
  } catch (err) {
    return res.status(500).json({ error: 'Gagal mengecek kesehatan sistem: ' + err.message });
  }
});

export default router;
