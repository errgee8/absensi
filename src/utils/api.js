import { syncServerTime } from './time';
import { invalidateAndBroadcast } from './dataSync';
import { supabase, isSupabaseClientConfigured, fetchSettingFromSupabase } from './supabaseClient';

const API_BASE = '/api';

async function parseJsonSafe(res) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function throwHttpError(message, status) {
  const err = new Error(message);
  err.status = status;
  throw err;
}

const nativeFetch = window.fetch.bind(window);

async function fetchWithTimeout(url, options = {}, timeoutMs = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers = new Headers(options.headers || {});
  try {
    if (typeof sessionStorage !== 'undefined') {
      const mgrPin = sessionStorage.getItem('manager_pin');
      if (mgrPin && !headers.has('x-manager-pin') && !headers.has('x-admin-pin')) {
        headers.set('x-manager-pin', mgrPin);
      }
      const staffPin = sessionStorage.getItem('staff_pin');
      if (staffPin && !headers.has('x-staff-pin')) {
        headers.set('x-staff-pin', staffPin);
      }
    }
  } catch {}
  try {
    return await nativeFetch(url, { ...options, headers, signal: controller.signal });
  } catch (err) {
    if (err?.name === 'AbortError') {
      const timeoutErr = new Error('Permintaan ke server terlalu lama. Periksa koneksi internet Anda lalu coba lagi.');
      timeoutErr.code = 'FETCH_TIMEOUT';
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function getServerTime() {
  try {
    const res = await fetchWithTimeout(`${API_BASE}/server-time`);
    if (res.ok) {
      const data = await res.json();
      if (data?.serverTime) {
        syncServerTime(data.serverTime);
      }
      return data;
    }
  } catch (e) {
    console.warn('Failed to sync server time:', e);
  }
  return null;
}

export async function verifyAdminPin(pin) {
  const res = await fetchWithTimeout(`${API_BASE}/admin/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Invalid Admin PIN');
  return data;
}

export async function getNetworkStatus() {
  const res = await fetchWithTimeout(`${API_BASE}/network-status`);
  if (!res.ok) throw new Error('Failed to check network status');
  const data = await res.json();
  if (data?.serverTime) {
    syncServerTime(data.serverTime);
  }
  return data;
}

// In-memory staff list cache (45s TTL) for instant "Mampir" modal & roster lookups
const staffListCache = new Map();
const STAFF_LIST_CACHE_TTL_MS = 45000;

export function invalidateStaffListCache() {
  staffListCache.clear();
}

export async function getStaffList(venue = 'ALL', options = {}) {
  const cacheKey = venue || 'ALL';
  const now = Date.now();
  if (!options?.bypassCache && staffListCache.has(cacheKey)) {
    const cached = staffListCache.get(cacheKey);
    if (now - cached.timestamp < STAFF_LIST_CACHE_TTL_MS) {
      return cached.data;
    }
  }

  const query = venue && venue !== 'ALL' ? `?venue=${encodeURIComponent(venue)}` : '';
  const res = await fetchWithTimeout(`${API_BASE}/staff${query}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Gagal memuat daftar karyawan');
  const data = await res.json();
  staffListCache.set(cacheKey, { data, timestamp: now });
  return data;
}

export async function getAdminStaffList(pin = '') {
  const headers = pin ? { 'x-manager-pin': String(pin) } : undefined;
  const res = await fetchWithTimeout(`${API_BASE}/staff/admin`, headers ? { headers } : undefined);
  if (!res.ok) throw new Error('Failed to load admin staff roster');
  return res.json();
}

let schedulesCache = { data: null, expiresAt: 0 };
export function invalidateSchedulesCache() {
  schedulesCache = { data: null, expiresAt: 0 };
}

export async function getShiftSchedules(forceRefresh = false) {
  if (!forceRefresh && schedulesCache.data && Date.now() < schedulesCache.expiresAt) {
    return schedulesCache.data;
  }
  const res = await fetchWithTimeout(`${API_BASE}/schedules`);
  if (!res.ok) throw new Error('Failed to load shift schedules');
  const data = await res.json();
  schedulesCache = { data, expiresAt: Date.now() + 60000 };
  return data;
}

export async function updateShiftSchedule(id, payload) {
  invalidateSchedulesCache();
  const res = await fetchWithTimeout(`${API_BASE}/schedules/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to update schedule');
  return data;
}

export async function createShiftSchedule(payload) {
  invalidateSchedulesCache();
  const res = await fetchWithTimeout(`${API_BASE}/schedules`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to create schedule');
  return data;
}

export async function deleteShiftSchedule(id) {
  const res = await fetchWithTimeout(`${API_BASE}/schedules/${id}`, {
    method: 'DELETE'
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to delete schedule');
  return data;
}

export async function getFlexible9hSettings() {
  const res = await fetchWithTimeout(`${API_BASE}/shift-schedules/flexible-9h`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat template shift fleksibel');
  return data;
}

export async function updateFlexible9hEligibleStaff(staffIds) {
  const res = await fetchWithTimeout(`${API_BASE}/shift-schedules/flexible-9h/eligible-staff`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffIds })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memperbarui staf shift fleksibel');
  return data;
}

export async function verifyStaffPin({ staffId, pin }) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/verify-pin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, pin })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Verifikasi PIN gagal');
  return data;
}

export async function createStaff(staffData) {
  const res = await fetchWithTimeout(`${API_BASE}/staff`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(staffData)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to create staff');
  invalidateStaffListCache();
  return data;
}

export async function resetStaffPin(staffId, newPin) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/${staffId}/pin`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: newPin })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to reset PIN');
  invalidateStaffListCache();
  return data;
}

export async function toggleStaffStatus(staffId, isActive) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/${staffId}/status`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ is_active: isActive })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to toggle status');
  invalidateStaffListCache();
  return data;
}

export async function deleteStaff(staffId) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/${staffId}`, {
    method: 'DELETE'
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to delete staff');
  invalidateStaffListCache();
  return data;
}

export async function checkIn(payload) {
  const res = await fetchWithTimeout(`${API_BASE}/checkin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (res.status === 413) throwHttpError('Ukuran foto terlalu besar. Silakan ambil ulang foto.', 413);
  const data = await parseJsonSafe(res);
  if (!res.ok) throwHttpError(data.error || 'Check-in gagal', res.status);
  return data;
}

export async function checkOut(payload) {
  const res = await fetchWithTimeout(`${API_BASE}/checkout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (res.status === 413) throwHttpError('Ukuran foto terlalu besar. Silakan ambil ulang foto.', 413);
  const data = await parseJsonSafe(res);
  if (!res.ok) throwHttpError(data.error || 'Check-out gagal', res.status);
  return data;
}

export async function startBreak(payload) {
  const res = await fetchWithTimeout(`${API_BASE}/break/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (res.status === 413) throwHttpError('Ukuran foto terlalu besar. Silakan ambil ulang foto.', 413);
  const data = await parseJsonSafe(res);
  if (!res.ok) throwHttpError(data.error || 'Gagal memulai istirahat', res.status);
  return data;
}

export async function endBreak(payload) {
  const res = await fetchWithTimeout(`${API_BASE}/break/end`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (res.status === 413) throwHttpError('Ukuran foto terlalu besar. Silakan ambil ulang foto.', 413);
  const data = await parseJsonSafe(res);
  if (!res.ok) throwHttpError(data.error || 'Gagal mengakhiri istirahat', res.status);
  return data;
}

export async function getBreakAuthConfig() {
  const res = await fetchWithTimeout(`${API_BASE}/breaks/auth-config`);
  if (!res.ok) return { enabled: false, requiredDivisions: [], authorizerNames: [], authorizerText: 'Team Management' };
  return res.json();
}

export async function getBreakAuthCode({ staffId, role, pin } = {}) {
  const q = new URLSearchParams();
  if (staffId) q.append('staffId', staffId);
  if (role) q.append('role', role);
  const headers = {};
  if (pin) headers['x-admin-pin'] = pin;
  const res = await fetchWithTimeout(`${API_BASE}/breaks/auth-code?${q.toString()}`, { headers });
  if (!res.ok) return { authorized: false };
  return res.json();
}

export async function getAdminBreakAuthSettings(pin) {
  const headers = pin ? { 'x-admin-pin': pin } : {};
  const res = await fetchWithTimeout(`${API_BASE}/admin/break-auth-settings`, { headers });
  if (!res.ok) throw new Error('Gagal memuat pengaturan PIN istirahat');
  return res.json();
}

export async function saveAdminBreakAuthSettings(pin, payload) {
  const headers = { 'Content-Type': 'application/json' };
  if (pin) headers['x-admin-pin'] = pin;
  const res = await fetchWithTimeout(`${API_BASE}/admin/break-auth-settings`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ ...payload, pin })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyimpan pengaturan PIN istirahat');
  invalidateAndBroadcast('SETTINGS');
  return data;
}

export async function getShifts(params = {}) {
  const query = new URLSearchParams();
  if (params.startDate) query.append('startDate', params.startDate);
  if (params.endDate) query.append('endDate', params.endDate);
  if (params.venue && params.venue !== 'ALL') query.append('venue', params.venue);
  if (params.department && params.department !== 'ALL') query.append('department', params.department);
  if (params.flagFilter && params.flagFilter !== 'ALL') query.append('flagFilter', params.flagFilter);
  if (params.search) query.append('search', params.search);

  const res = await fetchWithTimeout(`${API_BASE}/shifts?${query.toString()}`);
  if (!res.ok) throw new Error('Failed to fetch shifts');
  return res.json();
}

export async function getStats() {
  const res = await fetchWithTimeout(`${API_BASE}/stats`);
  if (!res.ok) throw new Error('Failed to load stats');
  return res.json();
}

let settingsCache = { data: null, expiresAt: 0 };
export function invalidateSettingsCache() {
  settingsCache = { data: null, expiresAt: 0 };
}

export async function getSettings(forceRefresh = false) {
  if (!forceRefresh && settingsCache.data && Date.now() < settingsCache.expiresAt) {
    return settingsCache.data;
  }
  const res = await fetchWithTimeout(`${API_BASE}/settings`);
  if (!res.ok) throw new Error('Failed to load settings');
  const data = await res.json();
  settingsCache = { data, expiresAt: Date.now() + 60000 };
  return data;
}

export async function updateSettings(settings) {
  invalidateSettingsCache();
  const res = await fetchWithTimeout(`${API_BASE}/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to update settings');
  return data;
}

export async function wipeLeaderboardData({ pin, mode = 'reset_only', scope = 'all', targetMonth = null }) {
  const res = await fetchWithTimeout(`${API_BASE}/admin/wipe-leaderboard`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin, mode, scope, targetMonth })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memproses reset/wipe leaderboard');
  return data;
}

export async function getLeaveRequests(params = {}) {
  const query = new URLSearchParams();
  if (params.staffId) query.append('staffId', params.staffId);
  if (params.status && params.status !== 'ALL') query.append('status', params.status);
  if (params.type && params.type !== 'ALL') query.append('type', params.type);
  if (params.year) query.append('year', params.year);

  const res = await fetchWithTimeout(`${API_BASE}/leave-requests?${query.toString()}`);
  if (!res.ok) throw new Error('Gagal memuat pengajuan cuti/izin');
  return res.json();
}

export async function getStaffLeaveBalance(staffId, year) {
  const q = year ? `?year=${year}` : '';
  const res = await fetchWithTimeout(`${API_BASE}/leave-balance/${encodeURIComponent(staffId)}${q}`);
  if (!res.ok) throw new Error('Gagal memuat sisa kuota cuti');
  return res.json();
}

export async function submitLeaveRequest(payload) {
  const res = await fetchWithTimeout(`${API_BASE}/leave-requests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengirim pengajuan cuti/izin');
  invalidateAndBroadcast(['LEAVES', 'ROSTER', 'SHIFTS']);
  return data;
}

export async function reviewLeaveRequest(id, payload) {
  const res = await fetchWithTimeout(`${API_BASE}/leave-requests/${encodeURIComponent(id)}/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal me-review pengajuan');
  return data;
}

export async function reviewLateCheckin(shiftId, payload) {
  const res = await fetchWithTimeout(`${API_BASE}/shifts/${encodeURIComponent(shiftId)}/review-late`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal me-review keterlambatan');
  return data;
}

// Announcements API
export async function getAnnouncements(params = {}) {
  // Direct client read from Supabase to bypass serverless execution
  if (isSupabaseClientConfigured) {
    try {
      // Selalu fetch management_announcement_reads agar totalReads terhitung akurat untuk manajer dan staf
      const [annData, readsData] = await Promise.all([
        fetchSettingFromSupabase('management_announcements'),
        fetchSettingFromSupabase('management_announcement_reads')
      ]);

      if (Array.isArray(annData)) {
        let list = annData;
        const nowTs = Date.now();

        // 1. Filter by active status and expiration
        if (params.activeOnly !== false && params.activeOnly !== 'false') {
          list = list.filter((a) => {
            if (a.is_active === false || a.is_active === 0) return false;
            if (a.expires_at) {
              const expTs = new Date(a.expires_at).getTime();
              if (!isNaN(expTs) && nowTs > expTs) return false;
            }
            return true;
          });
        }

        // 2. Filter by target venue
        if (params.venue && params.venue !== 'ALL') {
          const vLow = params.venue.toLowerCase();
          list = list.filter((a) => {
            if (!a.target_venue || a.target_venue === 'ALL') return true;
            const tLow = a.target_venue.toLowerCase();
            if (tLow === vLow) return true;
            if (vLow.includes('jp') && tLow.includes('jp')) return true;
            if (vLow.includes('lucky') && tLow.includes('lucky')) return true;
            return false;
          });
        }

        // 2b. Filter by target divisions
        if (params.division && params.division !== 'ALL') {
          const dLow = String(params.division).trim().toLowerCase();
          list = list.filter((a) => {
            const rawDivs = a.target_divisions;
            if (!rawDivs || rawDivs === 'ALL') return true;
            let divs = [];
            if (Array.isArray(rawDivs)) {
              divs = rawDivs;
            } else if (typeof rawDivs === 'string') {
              try {
                const parsed = JSON.parse(rawDivs);
                divs = Array.isArray(parsed) ? parsed : [rawDivs];
              } catch {
                divs = rawDivs.split(',').map((s) => s.trim()).filter(Boolean);
              }
            }
            if (divs.length === 0 || divs.some((d) => String(d).trim().toUpperCase() === 'ALL')) return true;
            return divs.some((d) => String(d).trim().toLowerCase() === dLow);
          });
        }

        const reads = Array.isArray(readsData) ? readsData : [];
        const staffIdStr = params.staffId ? String(params.staffId).trim().toLowerCase() : '';
        const staffUuidStr = params.staffUuid ? String(params.staffUuid).trim().toLowerCase() : '';
        const staffLegacyCodeStr = params.staffLegacyCode ? String(params.staffLegacyCode).trim().toLowerCase() : '';
        const staffNameStr = params.staffName ? String(params.staffName).trim().toLowerCase() : '';

        // 3. Enrich with isRead, totalReads, images
        const enriched = list.map((a) => {
          const staffRead = (staffIdStr || staffUuidStr || staffLegacyCodeStr || staffNameStr)
            ? reads.find((r) => {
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
          const totalReads = reads.filter((r) => String(r.announcement_id) === String(a.id)).length;
          let parsedImages = [];
          if (Array.isArray(a.images)) {
            parsedImages = a.images;
          } else if (typeof a.images === 'string') {
            try {
              parsedImages = JSON.parse(a.images || '[]');
            } catch {
              parsedImages = [];
            }
          }
          return {
            ...a,
            images: parsedImages,
            isRead: Boolean(staffRead),
            readAt: staffRead ? staffRead.read_at : null,
            totalReads
          };
        });

        return enriched;
      }
    } catch (e) {
      console.warn('Direct Supabase fetch for announcements failed, falling back to API:', e);
    }
  }

  const q = new URLSearchParams();
  if (params.staffId) q.append('staffId', params.staffId);
  if (params.staffUuid) q.append('staffUuid', params.staffUuid);
  if (params.staffLegacyCode) q.append('staffLegacyCode', params.staffLegacyCode);
  if (params.staffName) q.append('staffName', params.staffName);
  if (params.venue) q.append('venue', params.venue);
  if (params.activeOnly !== undefined) q.append('activeOnly', params.activeOnly);

  const res = await fetchWithTimeout(`${API_BASE}/announcements?${q.toString()}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat pengumuman');
  return Array.isArray(data) ? data : (data.announcements || []);
}

export async function createAnnouncement(payload) {
  const res = await fetchWithTimeout(`${API_BASE}/announcements`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menerbitkan pengumuman');
  return data;
}

export async function updateAnnouncement(id, payload) {
  const res = await fetchWithTimeout(`${API_BASE}/announcements/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memperbarui pengumuman');
  return data;
}

export async function acknowledgeAnnouncement(id, payload) {
  const res = await fetchWithTimeout(`${API_BASE}/announcements/${encodeURIComponent(id)}/acknowledge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mencatat konfirmasi');
  return data;
}

export async function getAnnouncementReaders(id) {
  // Direct client read from Supabase if configured for fast and reliable response
  if (isSupabaseClientConfigured && supabase) {
    try {
      const [readsData, staffData] = await Promise.all([
        fetchSettingFromSupabase('management_announcement_reads'),
        supabase.from('staff').select('id, legacy_code, name, venue, division, is_active')
      ]);

      if (staffData?.error) {
        throw staffData.error;
      }

      const staffList = Array.isArray(staffData?.data) ? staffData.data : [];
      if (staffList.length === 0) {
        throw new Error('Staff list unavailable via anon client (RLS), falling back to server');
      }

      const allReads = Array.isArray(readsData) ? readsData : [];
      const thisReads = allReads.filter((r) => String(r.announcement_id) === String(id));
      const readStaffIds = new Set(thisReads.map((r) => String(r.staff_id || '').toLowerCase()));
      const readStaffNames = new Set(thisReads.map((r) => String(r.staff_name || '').toLowerCase()));

      const activeStaff = staffList.filter((s) => s.is_active && s.division !== 'Management');

      const readers = thisReads
        .map((r) => ({
          staff_id: r.staff_id,
          staff_name: r.staff_name,
          staff_venue: r.staff_venue,
          staff_division: r.staff_division,
          read_at: r.read_at
        }))
        .sort((a, b) => new Date(b.read_at) - new Date(a.read_at));

      const unread = activeStaff
        .filter(
          (s) =>
            !readStaffIds.has(String(s.id || '').toLowerCase()) &&
            !readStaffIds.has(String(s.uuid || '').toLowerCase()) &&
            !readStaffIds.has(String(s.legacy_code || '').toLowerCase()) &&
            !readStaffNames.has(String(s.name || '').toLowerCase())
        )
        .map((s) => ({
          staff_id: s.id,
          staff_name: s.name,
          staff_venue: s.venue,
          staff_division: s.division
        }))
        .sort((a, b) => a.staff_name.localeCompare(b.staff_name));

      const totalCount = activeStaff.length;
      const readCount = readers.length;
      const percentage = totalCount > 0 ? Math.round((readCount / totalCount) * 100) : 0;

      return {
        announcement_id: id,
        total_active_staff: totalCount,
        read_count: readCount,
        percentage,
        readers,
        unread
      };
    } catch (e) {
      console.warn('Direct getAnnouncementReaders error, falling back to server:', e);
    }
  }

  const res = await fetchWithTimeout(`${API_BASE}/announcements/${encodeURIComponent(id)}/readers`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat daftar pembaca');
  return data;
}

export async function resendAnnouncementPush(id, pin) {
  const res = await fetchWithTimeout(`${API_BASE}/announcements/${encodeURIComponent(id)}/send-push`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: String(pin || '').trim() })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengirim ulang notifikasi push');
  return data;
}

const REALTIME_EVENTS = [
  'SHIFT_UPDATE',
  'LEAVE_UPDATE',
  'STAFF_UPDATE',
  'SCHEDULES_UPDATE',
  'ANNOUNCEMENT_UPDATE',
  'ANNOUNCEMENT_READ',
  'POINT_UPDATE',
  'SETTINGS_UPDATE',
  'LEADERBOARD_UPDATE',
  'CHAT_MESSAGE_NEW',
  'CHAT_PRESENCE_UPDATE',
  'REPORT_SUBMITTED',
  'REPORT_UPDATED'
];
const realtimeListeners = new Set();
let sharedRealtimeChannel = null;
let hiddenDisconnectTimer = null;
let visibilityBound = false;

function disconnectSharedRealtime() {
  if (!sharedRealtimeChannel || !supabase) return;
  const ch = sharedRealtimeChannel;
  sharedRealtimeChannel = null;
  try {
    supabase.removeChannel(ch);
  } catch {}
}

function ensureSharedRealtime() {
  if (!isSupabaseClientConfigured || !supabase) return;
  if (sharedRealtimeChannel) return;
  if (realtimeListeners.size === 0) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

  const channel = supabase.channel('app-realtime');
  for (const eventType of REALTIME_EVENTS) {
    channel.on('broadcast', { event: eventType }, ({ payload }) => {
      for (const listener of Array.from(realtimeListeners)) {
        try {
          listener(eventType, payload);
        } catch {}
      }
    });
  }
  sharedRealtimeChannel = channel;
  channel.subscribe();
}

function bindRealtimeVisibility() {
  if (visibilityBound || typeof document === 'undefined') return;
  visibilityBound = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (hiddenDisconnectTimer) clearTimeout(hiddenDisconnectTimer);
      hiddenDisconnectTimer = setTimeout(() => {
        hiddenDisconnectTimer = null;
        disconnectSharedRealtime();
      }, 30000);
    } else {
      if (hiddenDisconnectTimer) {
        clearTimeout(hiddenDisconnectTimer);
        hiddenDisconnectTimer = null;
      }
      if (realtimeListeners.size > 0 && !sharedRealtimeChannel) {
        ensureSharedRealtime();
        try {
          window.dispatchEvent(new CustomEvent('app:master-refresh'));
        } catch {}
      }
    }
  });
}

export function subscribeRealtimeEvents(onEvent) {
  if (!isSupabaseClientConfigured || !supabase || typeof onEvent !== 'function') {
    return () => {};
  }
  bindRealtimeVisibility();
  realtimeListeners.add(onEvent);
  ensureSharedRealtime();

  return () => {
    realtimeListeners.delete(onEvent);
    if (realtimeListeners.size === 0) {
      if (hiddenDisconnectTimer) {
        clearTimeout(hiddenDisconnectTimer);
        hiddenDisconnectTimer = null;
      }
      disconnectSharedRealtime();
    }
  };
}

export async function getAdminLoginLogs() {
  const res = await fetchWithTimeout(`${API_BASE}/admin/login-logs`);
  if (!res.ok) throw new Error('Failed to load login logs');
  return res.json();
}

export async function sendPresenceHeartbeat(data) {
  try {
    const res = await fetchWithTimeout(`${API_BASE}/presence/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (!res.ok) return { success: false };
    return res.json();
  } catch {
    return { success: false };
  }
}

export async function getLivePresence() {
  const res = await fetchWithTimeout(`${API_BASE}/presence`);
  if (!res.ok) throw new Error('Failed to load live presence');
  return res.json();
}

// Violation Points System API
export async function getPoints(params = {}) {
  // Direct client read from Supabase to bypass serverless execution
  if (isSupabaseClientConfigured && !params.staffUuid && !params.cycleKey) {
    try {
      const data = await fetchSettingFromSupabase('staff_points');
      if (Array.isArray(data)) {
        let points = data;
        if (params.staffId) {
          points = points.filter((p) => String(p.staff_id) === String(params.staffId));
        }
        if (params.status && params.status !== 'ALL') {
          points = points.filter((p) => p.status === params.status);
        }
        return { success: true, points };
      }
    } catch {}
  }

  const q = new URLSearchParams();
  if (params.staffId) q.append('staffId', params.staffId);
  if (params.staffUuid) q.append('staffUuid', params.staffUuid);
  if (params.cycleKey) q.append('cycleKey', params.cycleKey);
  if (params.status) q.append('status', params.status);

  const res = await fetchWithTimeout(`${API_BASE}/points?${q.toString()}`, { cache: 'no-store' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat data poin');
  return data;
}

export async function createStaffPoint(payload) {
  const res = await fetchWithTimeout(`${API_BASE}/points`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memberikan poin');
  invalidateAndBroadcast('POINTS');
  return data;
}

export async function acknowledgeStaffPoint(id, payload) {
  const res = await fetchWithTimeout(`${API_BASE}/points/${encodeURIComponent(id)}/acknowledge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyetujui pemberitahuan poin');
  invalidateAndBroadcast('POINTS');
  return data;
}

export async function deleteStaffPoint(id, pin, reason = 'Dihapus oleh Manajer') {
  const res = await fetchWithTimeout(`${API_BASE}/points/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      'x-manager-pin': String(pin || '').trim()
    },
    body: JSON.stringify({
      pin: String(pin || '').trim(),
      reason: String(reason || 'Dihapus oleh Manajer').trim()
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menghapus catatan poin');
  invalidateAndBroadcast('POINTS');
  return data;
}

export async function getPointDeletionLogs(params = {}) {
  const query = new URLSearchParams();
  if (params.search) query.append('search', params.search);
  const qs = query.toString() ? `?${query.toString()}` : '';
  const res = await fetchWithTimeout(`${API_BASE}/points/deletion-logs${qs}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat log penghapusan poin');
  return data;
}

// Custom Staff Profile Photo
export async function registerStaffBiometrics(staffId, { photoBase64, livenessVerified = true }) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/${encodeURIComponent(staffId)}/biometrics`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ photoBase64, livenessVerified })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mendaftarkan biometrik wajah');
  return data;
}

export async function updateStaffProfilePhoto(staffId, photoBase64) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/${encodeURIComponent(staffId)}/profile-photo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ photoBase64 })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyimpan foto profil');
  return data;
}

export async function updateStaffBio(staffId, bio) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/${encodeURIComponent(staffId)}/bio`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bio })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyimpan bio profil');
  return data;
}

export async function getStaffPublicProfile(staffId, visitorStaffId = '') {
  const query = visitorStaffId ? `?visitorStaffId=${encodeURIComponent(visitorStaffId)}` : '';
  const res = await fetchWithTimeout(`${API_BASE}/staff/${encodeURIComponent(staffId)}/public-profile${query}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat profil staf');
  return data;
}

// 9f. Staff Personal Attendance History (Lates, Absences & Leaves)
export async function getStaffAttendanceHistory(staffId, monthKey) {
  const query = monthKey ? `?monthKey=${encodeURIComponent(monthKey)}` : '';
  const res = await fetchWithTimeout(`${API_BASE}/staff/${encodeURIComponent(staffId)}/attendance-history${query}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat riwayat kehadiran');
  return data;
}

// 9g. Delete Leave Request from History (Manager Only)
export async function deleteLeaveRequest(id, pin, reason) {
  const res = await fetchWithTimeout(`${API_BASE}/leave-requests/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      'x-manager-pin': String(pin || '').trim()
    },
    body: JSON.stringify({ pin: String(pin || '').trim(), reason })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menghapus riwayat izin/cuti');
  invalidateAndBroadcast(['LEAVES', 'ROSTER', 'SHIFTS']);
  return data;
}

// 9h. Staff Working Day Adjustments (Manager Override)
export async function getStaffDayAdjustments(month) {
  const query = month ? `?month=${encodeURIComponent(month)}` : '';
  const res = await fetchWithTimeout(`${API_BASE}/admin/staff-day-adjustments${query}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat data penyesuaian hari kerja');
  return data;
}

export async function saveStaffDayAdjustment({ pin, staffId, staffName, adjustmentDays, reason }) {
  const res = await fetchWithTimeout(`${API_BASE}/admin/staff-day-adjustments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin, staffId, staffName, adjustmentDays, reason })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyimpan penyesuaian hari kerja');
  return data;
}

// 9i. Staff Audit Trail
export async function getStaffAuditTrail(staffId) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/${encodeURIComponent(staffId)}/audit-trail`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat riwayat audit staf');
  return data;
}

// 9j. Clear Shift Lateness (Manager Only)
export async function clearShiftLateness(shiftId, pin, reason) {
  const res = await fetchWithTimeout(`${API_BASE}/shifts/${encodeURIComponent(shiftId)}/clear-late`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-manager-pin': String(pin || '').trim()
    },
    body: JSON.stringify({ pin: String(pin || '').trim(), reason })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menghapus status keterlambatan');
  return data;
}

// 9k. Delete Shift Record (Manager Only)
export async function deleteShift(shiftId, pin, reason) {
  const res = await fetchWithTimeout(`${API_BASE}/shifts/${encodeURIComponent(shiftId)}`, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      'x-manager-pin': String(pin || '').trim()
    },
    body: JSON.stringify({ pin: String(pin || '').trim(), reason })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menghapus riwayat shift');
  return data;
}

// 9l. Authorize Early Check-Out (Manager Override to Unlock Staff Checkout)
export async function authorizeEarlyCheckout(shiftId, pin, reason) {
  const res = await fetchWithTimeout(`${API_BASE}/shifts/${encodeURIComponent(shiftId)}/authorize-early-checkout`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-manager-pin': String(pin || '').trim()
    },
    body: JSON.stringify({ pin: String(pin || '').trim(), reason })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memberikan otorisasi check-out awal');
  return data;
}

// 9m. Edit Shift Record (Adjust check-in/out time, shift number, status, clear lateness - Manager Only)
export async function updateShiftRecord(shiftId, { pin, checkinTime, checkoutTime, shiftNumber, shiftName, status, clearLate, reason }) {
  const res = await fetchWithTimeout(`${API_BASE}/shifts/${encodeURIComponent(shiftId)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'x-manager-pin': String(pin || '').trim()
    },
    body: JSON.stringify({
      pin: String(pin || '').trim(),
      checkinTime,
      checkoutTime,
      shiftNumber,
      shiftName,
      status,
      clearLate,
      reason
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengubah data shift');
  return data;
}

// 9n. Create Manual Shift Record (Input shift manual saat audit HOD - Manager Only)
export async function createManualShift({ pin, staffId, shiftDate, shiftNumber, shiftName, checkinTime, checkoutTime, reason }) {
  const res = await fetchWithTimeout(`${API_BASE}/shifts/manual`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-manager-pin': String(pin || '').trim()
    },
    body: JSON.stringify({
      pin: String(pin || '').trim(),
      staffId,
      shiftDate,
      shiftNumber,
      shiftName,
      checkinTime,
      checkoutTime,
      reason
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menambah shift manual');
  return data;
}

// 10. Whistleblower & Staff Reports (LAPOR)
export async function submitStaffReport({ staffId, venue, category, title, description, photoBase64, isAnonymous }) {
  const res = await fetchWithTimeout(`${API_BASE}/reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, venue, category, title, description, photoBase64, isAnonymous })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengirim laporan');
  return data;
}

export async function getStaffReports(pin) {
  const res = await fetchWithTimeout(`${API_BASE}/reports?pin=${encodeURIComponent(String(pin || '').trim())}`, {
    headers: {
      'x-manager-pin': String(pin || '').trim()
    }
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat laporan staf');
  return data;
}

export async function rewardStaffReport(reportId, pinOrOptions, pointsArg, reasonArg, managerNameArg) {
  let pin, points, reason, managerName;
  if (typeof pinOrOptions === 'object' && pinOrOptions !== null) {
    pin = pinOrOptions.pin || pinOrOptions.managerPin || sessionStorage.getItem('manager_pin') || '';
    points = pinOrOptions.points;
    reason = pinOrOptions.reason || pinOrOptions.note;
    managerName = pinOrOptions.managerName;
  } else {
    pin = pinOrOptions;
    points = pointsArg;
    reason = reasonArg;
    managerName = managerNameArg;
  }

  const effectivePin = String(pin || sessionStorage.getItem('manager_pin') || '').trim();
  const res = await fetchWithTimeout(`${API_BASE}/reports/${encodeURIComponent(reportId)}/reward`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-manager-pin': effectivePin
    },
    body: JSON.stringify({
      pin: effectivePin,
      managerPin: effectivePin,
      points,
      reason,
      managerName
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memberikan poin apresiasi');
  invalidateAndBroadcast(['POINTS', 'REPORTS']);
  return data;
}

export async function updateStaffReportStatus(reportId, pinOrOptions, statusArg, managerNoteArg) {
  let pin, status, managerNote;
  if (typeof pinOrOptions === 'object' && pinOrOptions !== null) {
    pin = pinOrOptions.pin || pinOrOptions.managerPin || sessionStorage.getItem('manager_pin') || '';
    status = pinOrOptions.status;
    managerNote = pinOrOptions.managerNote || pinOrOptions.note;
  } else {
    pin = pinOrOptions;
    status = statusArg;
    managerNote = managerNoteArg;
  }

  const effectivePin = String(pin || sessionStorage.getItem('manager_pin') || '').trim();
  const res = await fetchWithTimeout(`${API_BASE}/reports/${encodeURIComponent(reportId)}/status`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-manager-pin': effectivePin
    },
    body: JSON.stringify({
      pin: effectivePin,
      managerPin: effectivePin,
      status,
      managerNote
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memperbarui status laporan');
  return data;
}

export async function getMyStaffReports(staffId) {
  const res = await fetchWithTimeout(`${API_BASE}/reports/my-reports?staffId=${encodeURIComponent(staffId)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat status laporan');
  return data;
}

export async function sendStaffReportMessage(reportId, { senderRole = 'STAFF', staffId, pin, message, senderName } = {}) {
  const effectivePin = String(pin || (senderRole === 'MANAGER' ? sessionStorage.getItem('manager_pin') || '' : '')).trim();
  const headers = { 'Content-Type': 'application/json' };
  if (effectivePin) headers['x-manager-pin'] = effectivePin;

  const res = await fetchWithTimeout(`${API_BASE}/reports/${encodeURIComponent(reportId)}/messages`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      senderRole,
      staffId,
      pin: effectivePin || undefined,
      message,
      senderName
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengirim balasan');
  return data;
}

// 11. Product Knowledge Weekly Quiz
export async function getWeeklyQuiz(staffId, venue = 'LuckyCat') {
  const res = await fetchWithTimeout(`${API_BASE}/quiz/weekly?staffId=${encodeURIComponent(staffId)}&venue=${encodeURIComponent(venue)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat kuis mingguan');
  return data;
}

export async function submitWeeklyQuiz({ staffId, weekKey, questionIds, answers, durationSeconds, venue }) {
  const res = await fetchWithTimeout(`${API_BASE}/quiz/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, weekKey, questionIds, answers, durationSeconds, venue })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengirim jawaban kuis');
  return data;
}

export async function getQuizLeaderboard(weekKey, venue) {
  const params = new URLSearchParams();
  if (weekKey && weekKey !== 'ALL') params.append('weekKey', weekKey);
  if (venue && venue !== 'ALL') params.append('venue', venue);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await fetchWithTimeout(`${API_BASE}/quiz/leaderboard${qs}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat leaderboard kuis');
  return data;
}

// 12. Peer Kudos (Bintang Apresiasi)
export async function sendStaffKudos({ fromStaffId, toStaffId, reason, isAnonymous = false }) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/kudos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fromStaffId, toStaffId, reason, isAnonymous })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengirim Bintang Apresiasi');
  return data;
}

export async function getStaffKudosStatus(staffId) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/kudos/status?staffId=${encodeURIComponent(staffId)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat status Bintang Apresiasi');
  return data;
}

export async function getAdminKudosLogs() {
  const res = await fetchWithTimeout(`${API_BASE}/admin/kudos`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat riwayat Bintang Apresiasi');
  return data;
}

// 13. Staff Theme Remote Sync
export async function saveStaffThemeRemote(staffId, themeId) {
  try {
    const res = await fetchWithTimeout(`${API_BASE}/staff/${encodeURIComponent(staffId)}/theme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ themeId })
    });
    return res.json();
  } catch (err) {
    console.warn('Failed to sync theme to remote:', err);
  }
}

// 14. Lounge Room Chat (mIRC Style)
export async function getLoungeChatMessages() {
  const res = await fetchWithTimeout(`${API_BASE}/lounge/chat/messages`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat pesan lounge');
  return data;
}

export async function sendLoungeChatMessage(payload) {
  const res = await fetchWithTimeout(`${API_BASE}/lounge/chat/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengirim pesan');
  return data;
}

export async function sendChatPresenceHeartbeat(payload) {
  const res = await fetchWithTimeout(`${API_BASE}/lounge/chat/presence`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function leaveChatPresence(staffId) {
  try {
    await fetchWithTimeout(`${API_BASE}/lounge/chat/leave`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ staffId })
    });
  } catch {}
}

export async function muteLoungeChatStaff({ staffId, staffName, managerPin, managerName, isManager }) {
  const res = await fetchWithTimeout(`${API_BASE}/lounge/chat/mute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, staffName, managerPin, managerName, isManager })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal membisukan staf');
  return data;
}

export async function unmuteLoungeChatStaff({ staffId, staffName, managerPin, managerName, isManager }) {
  const res = await fetchWithTimeout(`${API_BASE}/lounge/chat/unmute`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, staffName, managerPin, managerName, isManager })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memulihkan suara staf');
  return data;
}

// 18. Cloud Health & Supabase Egress Bandwidth Monitor
export async function getCloudHealth() {
  const res = await fetchWithTimeout(`${API_BASE}/system/cloud-health`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat status cloud health');
  return data;
}

// 19. Direct Messages from Manager to Specific Staff IDs
export async function getManagerDirectMessages() {
  const res = await fetchWithTimeout(`${API_BASE}/manager/direct-messages`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat riwayat pesan langsung');
  return data;
}

export async function sendManagerDirectMessages({ staffIds, title, message, senderName }) {
  const res = await fetchWithTimeout(`${API_BASE}/manager/direct-messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffIds, title, message, senderName })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengirim pesan ke staff');
  return data;
}

export async function deleteManagerDirectMessage(id, { batch = false } = {}) {
  const qs = batch ? '?batch=1' : '';
  const res = await fetchWithTimeout(`${API_BASE}/manager/direct-messages/${encodeURIComponent(id)}${qs}`, {
    method: 'DELETE'
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menghapus pesan');
  return data;
}

export async function getStaffDirectMessages({ staffId, staffUuid = '', legacyCode = '' }) {
  const params = new URLSearchParams();
  if (staffId) params.append('staffId', staffId);
  if (staffUuid) params.append('staffUuid', staffUuid);
  if (legacyCode) params.append('legacyCode', legacyCode);
  const res = await fetchWithTimeout(`${API_BASE}/staff/direct-messages?${params.toString()}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat pesan dari manager');
  return data;
}

export async function markStaffDirectMessagesRead({ staffId, staffUuid = '', legacyCode = '', messageIds = [] }) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/direct-messages/read`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, staffUuid, legacyCode, messageIds })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menandai pesan sudah dibaca');
  return data;
}

// 20. Staff Overtime (Lembur) System
export async function getStaffOvertimeLogs({ staffId, staffUuid = '', legacyCode = '' }) {
  const params = new URLSearchParams();
  if (staffId) params.append('staffId', staffId);
  if (staffUuid) params.append('staffUuid', staffUuid);
  if (legacyCode) params.append('legacyCode', legacyCode);
  const res = await fetchWithTimeout(`${API_BASE}/staff/overtime?${params.toString()}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat riwayat lembur');
  return data;
}

export async function startLiveOvertime({ staffId, staffUuid, legacyCode, reason, photoBase64 }) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/overtime/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, staffUuid, legacyCode, reason, photoBase64 })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memulai lembur');
  return data;
}

export async function endLiveOvertime({ overtimeId, staffId, staffUuid, legacyCode, photoBase64, notes }) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/overtime/end`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ overtimeId, staffId, staffUuid, legacyCode, photoBase64, notes })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyelesaikan lembur');
  return data;
}

export async function submitRetroactiveOvertime({ staffId, staffUuid, legacyCode, overtimeDate, startTime, endTime, reason, photoBase64 = null }) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/overtime/retroactive`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, staffUuid, legacyCode, overtimeDate, startTime, endTime, reason, photoBase64 })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengirim pengajuan lembur susulan');
  return data;
}

export async function getManagerOvertimeLogs() {
  const res = await fetchWithTimeout(`${API_BASE}/manager/overtime`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat log lembur');
  return data;
}

export async function reviewManagerOvertime(id, { action, approvedMinutes, managerNote, reviewedBy }) {
  const res = await fetchWithTimeout(`${API_BASE}/manager/overtime/${encodeURIComponent(id)}/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, approvedMinutes, managerNote, reviewedBy })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memproses persetujuan lembur');
  return data;
}

export async function deleteManagerOvertime(id) {
  const res = await fetchWithTimeout(`${API_BASE}/manager/overtime/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menghapus log lembur');
  return data;
}

export async function createManagerOvertimeLog({ staffId, overtimeDate, startTime, endTime, durationMinutes, reason, approvedMinutes, managerNote, reviewedBy }) {
  const res = await fetchWithTimeout(`${API_BASE}/manager/overtime/manual`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, overtimeDate, startTime, endTime, durationMinutes, reason, approvedMinutes, managerNote, reviewedBy })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mencatat lembur manual');
  return data;
}


// ============================================================================
// ROSTER, CAPTAINS, SWAP REQUESTS, AUTO-AUDIT & REMINDERS
// ============================================================================

export async function getRosterCaptains() {
  const res = await fetchWithTimeout(`${API_BASE}/roster/captains`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat daftar Captain');
  return data.captains || [];
}

export async function setRosterCaptainStatus({ staffIds, staffId, isCaptain }) {
  const res = await fetchWithTimeout(`${API_BASE}/roster/captains`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffIds, staffId, isCaptain })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyimpan hak akses Captain');
  return data;
}

export async function getRosterWeek(weekStart) {
  const q = weekStart ? `?weekStart=${encodeURIComponent(weekStart)}` : '';
  const res = await fetchWithTimeout(`${API_BASE}/roster${q}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat data Roster');
  return data;
}

export async function saveRosterBulk({ weekStart, entries, updatedBy, isManager = false, staffId = null, staffPin = null }) {
  const effectiveStaffPin = staffPin || (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('staff_pin') || '' : '');
  const res = await fetchWithTimeout(`${API_BASE}/roster/bulk`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ weekStart, entries, updatedBy, isManager, staffId, staffPin: effectiveStaffPin })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyimpan jadwal Roster');
  return data;
}

export function getRosterApprovalKey(venue, division) {
  const div = String(division || '').trim();
  if (div.toLowerCase().includes('cleaning')) return 'ALL::Cleaning Service';
  const v = String(venue || '').replace(/\s+/g, '').toLowerCase() === 'luckycat' ? 'LuckyCat' : String(venue || '').trim();
  return `${v}::${div}`;
}

export async function submitRosterForApproval({ weekStart, venue, division, submittedBy, staffId = null, staffPin = null }) {
  const effectiveStaffPin = staffPin || (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('staff_pin') || '' : '');
  const res = await fetchWithTimeout(`${API_BASE}/roster/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ weekStart, venue, division, submittedBy, staffId, staffPin: effectiveStaffPin })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengajukan ACC Roster');
  return data;
}

export async function reviewRosterApproval({ weekStart, venue, division, decision, approvedBy, note = '' }) {
  const res = await fetchWithTimeout(`${API_BASE}/roster/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ weekStart, venue, division, decision, approvedBy, note })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memproses ACC Roster');
  return data;
}

export async function getPendingRosterApprovals() {
  const res = await fetchWithTimeout(`${API_BASE}/roster/pending-approvals`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat antrean ACC Roster');
  return data.pendingApprovals || [];
}

export async function copyPreviousWeekRoster({ weekStart, staffIds, updatedBy, staffId = null, staffPin = null }) {
  const effectiveStaffPin = staffPin || (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('staff_pin') || '' : '');
  const res = await fetchWithTimeout(`${API_BASE}/roster/copy-prev`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ weekStart, staffIds, updatedBy, staffId, staffPin: effectiveStaffPin })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyalin jadwal minggu lalu');
  return data;
}

export async function getMyRoster(staffId, weekStart) {
  const params = new URLSearchParams({ staffId });
  if (weekStart) params.set('weekStart', weekStart);
  const res = await fetchWithTimeout(`${API_BASE}/roster/my?${params.toString()}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat jadwal saya');
  return data;
}

export async function getCaptainDivisionLeaves(staffId) {
  const res = await fetchWithTimeout(`${API_BASE}/roster/captain-leaves?staffId=${encodeURIComponent(staffId)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat daftar izin staff');
  return data.leaves || [];
}

export async function getRosterSwaps() {
  const res = await fetchWithTimeout(`${API_BASE}/roster/swaps`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat pengajuan tukar shift');
  return data.swaps || [];
}

export async function createRosterSwap(payload) {
  const res = await fetchWithTimeout(`${API_BASE}/roster/swaps`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengajukan tukar shift');
  return data;
}

export async function reviewRosterSwap(id, { decision, reviewedBy, reviewNote }) {
  const res = await fetchWithTimeout(`${API_BASE}/roster/swaps/${encodeURIComponent(id)}/review`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision, reviewedBy, reviewNote })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memproses persetujuan tukar shift');
  return data;
}

export async function getRosterAudit({ startDate, endDate, venue = 'ALL', division = 'ALL' }) {
  const params = new URLSearchParams();
  if (startDate) params.set('startDate', startDate);
  if (endDate) params.set('endDate', endDate);
  if (venue) params.set('venue', venue);
  if (division) params.set('division', division);
  const res = await fetchWithTimeout(`${API_BASE}/roster/audit?${params.toString()}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat Auto-Audit Roster');
  return data;
}

export async function triggerShiftReminders() {
  const res = await fetchWithTimeout(`${API_BASE}/cron/shift-reminders`, { method: 'POST' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menjalankan reminder shift');
  return data;
}

export async function setStaffRosterDivisionApi(staffId, rosterDivision) {
  const res = await fetchWithTimeout(`${API_BASE}/roster/staff-division`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, rosterDivision })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyimpan divisi roster staff');
  return data;
}

export async function respondPeerRosterSwap(id, { decision, note = '' }) {
  const res = await fetchWithTimeout(`${API_BASE}/roster/swaps/${encodeURIComponent(id)}/peer-respond`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision, note })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memproses persetujuan tukar shift');
  return data;
}

export async function getRosterToiletAlerts() {
  const res = await fetchWithTimeout(`${API_BASE}/roster/toilet-alerts`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat alert piket toilet');
  return data;
}

export async function updateStaffAssignmentApi(staffId, { venue, division, role }) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/${encodeURIComponent(staffId)}/assignment`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ venue, division, role })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memperbarui outlet/divisi staff');
  return data;
}

export async function updateStaffNameApi(staffId, name) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/${encodeURIComponent(staffId)}/name`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengubah nama staff');
  return data;
}

export async function getExecutiveAnalytics({ month, venue = 'ALL' } = {}) {
  const params = new URLSearchParams();
  if (month) params.set('month', month);
  if (venue) params.set('venue', venue);
  const res = await fetchWithTimeout(`${API_BASE}/manager/executive-analytics?${params.toString()}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat Executive Analytics');
  return data;
}

export async function getDailyShiftBriefing({ date, venue = 'ALL' } = {}) {
  const params = new URLSearchParams();
  if (date) params.set('date', date);
  if (venue) params.set('venue', venue);
  const res = await fetchWithTimeout(`${API_BASE}/manager/daily-shift-briefing?${params.toString()}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat Ringkasan Shift Harian');
  return data;
}

export async function getStaffBiodata(staffId) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/${encodeURIComponent(staffId)}/biodata`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat data diri');
  return data.biodata || null;
}

export async function saveStaffBiodata(staffId, payload) {
  const res = await fetchWithTimeout(`${API_BASE}/staff/${encodeURIComponent(staffId)}/biodata`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyimpan data diri');
  return data.biodata;
}

export async function getManagerStaffBiodata() {
  const res = await fetchWithTimeout(`${API_BASE}/manager/staff-biodata`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat data diri karyawan');
  return data.biodataMap || {};
}

export function isLuckyCatServer(venue, division) {
  const v = String(venue || '').replace(/\s+/g, '').toLowerCase();
  const d = String(division || '').trim().toLowerCase();
  return v === 'luckycat' && d === 'server';
}

export function isLuckyCatFloorDivision(venue, division) {
  const v = String(venue || '').replace(/\s+/g, '').toLowerCase();
  const d = String(division || '').trim().toLowerCase();
  return v === 'luckycat' && (d === 'server' || d === 'bar' || d === 'cashier');
}

export function expandScheduleOptionsWithFloors(schedules = []) {
  const out = [];
  for (const sc of schedules) {
    const divLow = String(sc.division || '').toLowerCase();
    if (divLow.includes('management') || divLow.includes('view only')) continue;
    if (isLuckyCatFloorDivision(sc.venue, sc.division)) {
      const startH = sc.start_time ? parseInt(String(sc.start_time).slice(0, 2), 10) : 10;
      const isNight = !Number.isNaN(startH) && startH >= 18;
      if (!isNight) {
        out.push({ ...sc, optionKey: String(sc.id), floor: sc.floor || 'Lt. 3' });
      } else {
        out.push({ ...sc, optionKey: `${sc.id}-lt1`, floor: 'Lt. 1' });
        out.push({ ...sc, optionKey: `${sc.id}-lt3`, floor: 'Lt. 3' });
      }
    } else {
      out.push({ ...sc, optionKey: String(sc.id), floor: sc.floor || '' });
    }
  }
  return out;
}

export function validateAndNormalizeServerFloors(entries = [], staffList = []) {
  const staffMap = new Map((staffList || []).map((s) => [String(s.id), s]));
  for (const e of entries) {
    if (!e || e.isOff) continue;
    if (e.leaveType || ['CUTI', 'IZIN', 'SAKIT'].includes(String(e.label || '').toUpperCase())) continue;
    const st = staffMap.get(String(e.staffId));
    if (!st || !isLuckyCatFloorDivision(st.venue, st.division)) continue;
    const startH = e.startTime ? parseInt(String(e.startTime).slice(0, 2), 10) : 10;
    const isNight = !Number.isNaN(startH) && startH >= 18;
    if (!isNight) {
      if (!String(e.floor || '').trim()) e.floor = 'Lt. 3';
    } else if (!String(e.floor || '').trim()) {
      return `Wajib pilih Lt. 1 atau Lt. 3 untuk Shift Malam ${st.division} LuckyCat (${st.name} tgl ${e.date})!`;
    }
  }
  return null;
}

export function isShiftUnexcusedLate(shift) {
  if (!shift) return false;
  const lateStatus = String(shift.late_status || '').toUpperCase();
  if (lateStatus === 'APPROVED' || lateStatus === 'EXCUSED' || lateStatus === 'CLEARED_BY_MANAGER') {
    return false;
  }
  const flags = Array.isArray(shift.flags) ? shift.flags : [];
  if (flags.some((f) => {
    const up = String(f).toUpperCase();
    return up.includes('EXCUSED') || up.includes('CLEARED');
  })) {
    return false;
  }
  return flags.some((f) => {
    const up = String(f).toUpperCase();
    return up.includes('LATE') && !up.includes('EXCUSED') && !up.includes('CLEARED') && !up.includes('APPROVED');
  });
}

export function validateLuckyCatServerPiketPerShift(dates = [], staffList = [], entriesByStaff = {}, weekAuditMap = {}) {
  const lcServers = (staffList || []).filter((s) => isLuckyCatServer(s.venue, s.division));
  if (lcServers.length === 0) return [];

  const warnings = [];
  for (const d of dates || []) {
    const slots = {
      'Morning (Lt. 3)': { total: 0, piket: 0 },
      'Night (Lt. 3)': { total: 0, piket: 0 },
      'Night (Lt. 1)': { total: 0, piket: 0 }
    };
    for (const st of lcServers) {
      const cell = entriesByStaff[String(st.id)]?.[d.date];
      if (!cell || cell.isOff) continue;
      if (cell.leaveType || ['CUTI', 'IZIN', 'SAKIT', 'ALPHA', 'ALPA'].includes(String(cell.label || '').toUpperCase())) continue;
      const auditSt = weekAuditMap?.[`${st.id}:${d.date}`] || (st.uuid ? weekAuditMap?.[`${st.uuid}:${d.date}`] : null);
      if (auditSt === 'ALPA') continue;
      const startH = cell.startTime ? parseInt(String(cell.startTime).slice(0, 2), 10) : 10;
      const isNight = !Number.isNaN(startH) && startH >= 18;
      const fl = String(cell.floor || (!isNight ? 'Lt. 3' : ''));
      const isLt1 = fl.includes('1');
      const slotKey = !isNight ? 'Morning (Lt. 3)' : isLt1 ? 'Night (Lt. 1)' : 'Night (Lt. 3)';
      slots[slotKey].total += 1;
      const noteLow = String(cell.note || '').toLowerCase();
      if (noteLow.includes('piket toilet')) {
        slots[slotKey].piket += 1;
      }
    }
    for (const [slotName, info] of Object.entries(slots)) {
      if (info.total === 0) continue;
      if (info.piket === 0) {
        warnings.push(`${d.dayName || d.shortName || ''} ${d.dayNum || d.date}: Belum ada Piket Toilet ${slotName}`);
      } else if (info.piket > 1) {
        warnings.push(`${d.dayName || d.shortName || ''} ${d.dayNum || d.date}: Piket Toilet ${slotName} ada ${info.piket} orang (wajib tepat 1 orang)`);
      }
    }
  }
  return warnings;
}

// =====================================================================
// TEAM MOMENTS (ISOLATED STAFF SOCIAL FEED)
// =====================================================================
export async function getPortalgramUnreadCount({ staffId = '', sinceMs = 0 } = {}) {
  const q = new URLSearchParams({ staffId: String(staffId || ''), since: String(sinceMs || 0) });
  const res = await fetchWithTimeout(`${API_BASE}/moments/unread-count?${q.toString()}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat notifikasi Portalgram');
  return data;
}

export async function getTeamMoments({ staffId = '', venue = 'ALL', sort = 'latest', offset = 0, limit = 10 } = {}) {
  const q = new URLSearchParams({
    staffId: String(staffId || ''),
    venue,
    sort,
    offset: String(offset),
    limit: String(limit)
  });
  const res = await fetchWithTimeout(`${API_BASE}/moments?${q.toString()}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat Portalgram');
  return data;
}

export async function createTeamMoment({ staffId, caption, photoBase64, venue }) {
  const res = await fetchWithTimeout(`${API_BASE}/moments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, caption, photoBase64, venue })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal membuat postingan');
  return data;
}

export async function toggleTeamMomentLike(postId, { staffId, staffName }) {
  const res = await fetchWithTimeout(`${API_BASE}/moments/${encodeURIComponent(postId)}/like`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, staffName })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyukai postingan');
  return data;
}

export async function addTeamMomentComment(postId, { staffId, text }) {
  const res = await fetchWithTimeout(`${API_BASE}/moments/${encodeURIComponent(postId)}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, text })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengirim komentar');
  return data;
}

export async function deleteTeamMoment(postId, { staffId, isManager = false } = {}) {
  const q = new URLSearchParams({ staffId: String(staffId || ''), isManager: String(Boolean(isManager)) });
  const res = await fetchWithTimeout(`${API_BASE}/moments/${encodeURIComponent(postId)}?${q.toString()}`, {
    method: 'DELETE'
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menghapus postingan');
  return data;
}

export async function createTeamStory({ staffId, photoBase64, caption = '' }) {
  const res = await fetchWithTimeout(`${API_BASE}/moments/stories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, photoBase64, caption })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengunggah story');
  return data;
}

export async function markTeamStoryViewed(storyId, { staffId, staffName }) {
  const res = await fetchWithTimeout(`${API_BASE}/moments/stories/${encodeURIComponent(storyId)}/view`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, staffName })
  });
  return res.json().catch(() => ({}));
}

export async function toggleTeamStoryLike(storyId, { staffId, staffName }) {
  const res = await fetchWithTimeout(`${API_BASE}/moments/stories/${encodeURIComponent(storyId)}/like`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, staffName })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyukai story');
  return data;
}

export async function replyTeamStory(storyId, { staffId, text }) {
  const res = await fetchWithTimeout(`${API_BASE}/moments/stories/${encodeURIComponent(storyId)}/reply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, text })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal membalas story');
  return data;
}

export async function deleteTeamStory(storyId, { staffId, isManager = false } = {}) {
  const q = new URLSearchParams({ staffId: String(staffId || ''), isManager: String(Boolean(isManager)) });
  const res = await fetchWithTimeout(`${API_BASE}/moments/stories/${encodeURIComponent(storyId)}?${q.toString()}`, {
    method: 'DELETE'
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menghapus story');
  return data;
}

// =====================================================================
// STAFF SUGGESTIONS & IDEAS BOX
// =====================================================================
export async function getMyStaffSuggestions(staffId) {
  const res = await fetchWithTimeout(`${API_BASE}/suggestions?staffId=${encodeURIComponent(staffId || '')}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat riwayat saran');
  return data;
}

export async function submitStaffSuggestion({ staffId, category, title, description, isAnonymous }) {
  const res = await fetchWithTimeout(`${API_BASE}/suggestions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffId, category, title, description, isAnonymous })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengirim saran/ide');
  return data;
}

export async function getAdminStaffSuggestions() {
  const res = await fetchWithTimeout(`${API_BASE}/admin/suggestions`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat inbox saran/ide');
  return data;
}

export async function reviewStaffSuggestion(id, { status, rewardPoints = 0, managerNote = '', reviewedBy = 'Operational Manager' }) {
  const res = await fetchWithTimeout(`${API_BASE}/admin/suggestions/${encodeURIComponent(id)}/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, rewardPoints, managerNote, reviewedBy })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memperbarui status saran');
  return data;
}

export async function overrideOvertimeLog(id, payload) {
  const res = await fetchWithTimeout(`${API_BASE}/manager/overtime/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengubah log lembur');
  return data;
}

export async function overridePointLog(id, payload) {
  const res = await fetchWithTimeout(`${API_BASE}/points/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengubah catatan poin');
  return data;
}

export async function overrideLeaveRequest(id, payload) {
  const res = await fetchWithTimeout(`${API_BASE}/leave-requests/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengubah pengajuan izin/cuti');
  return data;
}

export async function getMasterSettings() {
  const res = await fetchWithTimeout(`${API_BASE}/admin/master-settings`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat Master Settings');
  return data.settings || {};
}

export async function saveMasterSettings(settings, pin) {
  const res = await fetchWithTimeout(`${API_BASE}/admin/master-settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ settings, pin })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyimpan Master Settings');
  return data;
}

export async function getFloorPlan(floor = 'lt3') {
  const res = await fetchWithTimeout(`${API_BASE}/floor-plan?floor=${encodeURIComponent(floor)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat denah floor');
  return data.floorPlan || null;
}

export async function saveFloorPlan(floorPlan, pin, floor = 'lt3', extra = {}) {
  const res = await fetchWithTimeout(`${API_BASE}/floor-plan?floor=${encodeURIComponent(floor)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(pin ? { 'x-manager-pin': pin } : {}) },
    body: JSON.stringify({ floorPlan, floor, pin, ...extra })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyimpan denah floor');
  invalidateAndBroadcast(['FLOOR_PLAN', 'ROSTER'], { floor });
  return data;
}

export async function getPublicFloorPlan({ floor = 'lt3', date = '', shift = 'night', includeDraft = false } = {}) {
  const params = new URLSearchParams({ floor });
  if (date) params.set('date', date);
  if (shift) params.set('shift', shift);
  if (includeDraft) params.set('includeDraft', '1');
  const res = await fetchWithTimeout(`${API_BASE}/floor-plan/public?${params.toString()}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat denah floor');
  return data;
}

export async function submitFloorPlan({ floor = 'lt3', date, shift = 'night', stations, staffId, staffPin, submittedBy }) {
  const res = await fetchWithTimeout(`${API_BASE}/floor-plan/submit`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(staffPin ? { 'x-staff-pin': staffPin } : {})
    },
    body: JSON.stringify({ floor, date, shift, stations, staffId, staffPin, submittedBy })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal mengajukan denah ke management');
  invalidateAndBroadcast(['FLOOR_PLAN', 'ROSTER'], { floor, date, shift });
  return data;
}

export async function approveFloorPlan({ floor = 'lt3', date, shift = 'night', stations, pin }) {
  const res = await fetchWithTimeout(`${API_BASE}/floor-plan/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(pin ? { 'x-manager-pin': pin } : {}) },
    body: JSON.stringify({ floor, date, shift, stations, pin })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal publish denah');
  invalidateAndBroadcast(['FLOOR_PLAN', 'ROSTER'], { floor, date, shift });
  return data;
}

export async function getFloorPlanAssignments({ startDate = '', endDate = '', includePending = false } = {}) {
  const params = new URLSearchParams();
  if (startDate) params.set('startDate', startDate);
  if (endDate) params.set('endDate', endDate);
  if (includePending) params.set('includePending', '1');
  const res = await fetchWithTimeout(`${API_BASE}/floor-plan/assignments?${params.toString()}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat penugasan station');
  return data.assignments || [];
}

export async function getManagerAuditLogs(limit = 200) {
  const res = await fetchWithTimeout(`${API_BASE}/manager/audit-logs?limit=${encodeURIComponent(limit)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat audit log');
  return data.logs || [];
}

export async function getAdminStaffBlocks() {
  const res = await fetchWithTimeout(`${API_BASE}/admin/staff-blocks`);
  const data = await res.json();
  if (!res.ok) return {};
  return data.blocks || {};
}

export async function setStaffBlock(payload) {
  const res = await fetchWithTimeout(`${API_BASE}/admin/staff-blocks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memblokir staf');
  invalidateAndBroadcast(['STAFF', 'ROSTER'], { action: 'block', staffId: payload?.staffId });
  return data;
}

export async function removeStaffBlock(staffId) {
  const res = await fetchWithTimeout(`${API_BASE}/admin/staff-blocks/${encodeURIComponent(staffId)}`, {
    method: 'DELETE'
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal membuka blokir staf');
  invalidateAndBroadcast(['STAFF', 'ROSTER'], { action: 'unblock', staffId });
  return data;
}

export async function getManagerAlertsSummary() {
  const res = await fetchWithTimeout(`${API_BASE}/manager/alerts/summary`);
  const data = await res.json();
  if (!res.ok) return { overdueBreaks: [], pendingFloorPlanCount: 0 };
  return data;
}

export async function getFloorPlanPendingCount() {
  const res = await fetchWithTimeout(`${API_BASE}/floor-plan/pending-count`);
  const data = await res.json();
  if (!res.ok) return { pendingCount: 0, items: [] };
  return data;
}

export async function getMyFloorPlanStation({ staffId = '', staffName = '', date = '' } = {}) {
  const params = new URLSearchParams();
  if (staffId) params.set('staffId', String(staffId));
  if (staffName) params.set('staffName', String(staffName));
  if (date) params.set('date', String(date));
  const res = await fetchWithTimeout(`${API_BASE}/floor-plan/my-station?${params.toString()}`);
  const data = await res.json();
  if (!res.ok) return { date, stations: [], primary: null };
  return data;
}

export async function syncFloorPlanFromRoster({
  floor = 'lt3',
  date,
  shift = 'night',
  staffId = null,
  staffName,
  stationId = '',
  stationName = '',
  staffPin = '',
  managerPin = '',
  submittedBy = '',
  asApproved = false
}) {
  const res = await fetchWithTimeout(`${API_BASE}/floor-plan/sync-from-roster`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(staffPin ? { 'x-staff-pin': staffPin } : {}),
      ...(managerPin ? { 'x-manager-pin': managerPin } : {})
    },
    body: JSON.stringify({ floor, date, shift, staffId, staffName, stationId, stationName, staffPin, pin: managerPin || undefined, submittedBy, asApproved })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyimpan station ke denah');
  invalidateAndBroadcast(['FLOOR_PLAN', 'ROSTER'], { floor, date, shift });
  return data;
}

export async function getPayrollProfiles(pin) {
  const res = await fetchWithTimeout(`${API_BASE}/payroll/profiles`, {
    headers: { 'x-manager-pin': String(pin || '') }
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat profil gaji');
  return data.profiles || {};
}

export async function savePayrollProfile(staffId, payload, pin) {
  const res = await fetchWithTimeout(`${API_BASE}/payroll/profile/${encodeURIComponent(staffId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-manager-pin': String(pin || '') },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyimpan profil gaji');
  return data;
}

export async function getPayrollPreview(periodKey, pin) {
  const qs = new URLSearchParams();
  if (periodKey) qs.set('periodKey', periodKey);
  const res = await fetchWithTimeout(`${API_BASE}/payroll/preview?${qs.toString()}`, {
    headers: { 'x-manager-pin': String(pin || '') }
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menghitung preview gaji');
  return { previews: data.previews || [], config: data.config || null };
}

export async function getPayslips({ periodKey = '', staffId = '' } = {}, pin) {
  const qs = new URLSearchParams();
  if (periodKey) qs.set('periodKey', periodKey);
  if (staffId) qs.set('staffId', staffId);
  const res = await fetchWithTimeout(`${API_BASE}/payroll/payslips?${qs.toString()}`, {
    headers: { 'x-manager-pin': String(pin || '') }
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat daftar slip gaji');
  return data.payslips || [];
}

export async function savePayslip(payload, pin) {
  const res = await fetchWithTimeout(`${API_BASE}/payroll/payslips`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-manager-pin': String(pin || '') },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menyimpan slip gaji');
  return data.payslip;
}

export async function publishAllPayslips({ periodKey, kasbonMap = {} }, pin) {
  const res = await fetchWithTimeout(`${API_BASE}/payroll/payslips/publish-all`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-manager-pin': String(pin || '') },
    body: JSON.stringify({ periodKey, kasbonMap })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menerbitkan slip gaji massal');
  return data;
}

export async function unpublishPayslip(id, pin) {
  const res = await fetchWithTimeout(`${API_BASE}/payroll/payslips/${encodeURIComponent(id)}/unpublish`, {
    method: 'POST',
    headers: { 'x-manager-pin': String(pin || '') }
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menarik kembali slip gaji');
  return data.payslip;
}

export async function deletePayslip(id, pin) {
  const res = await fetchWithTimeout(`${API_BASE}/payroll/payslips/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { 'x-manager-pin': String(pin || '') }
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal menghapus slip gaji');
  return data;
}

export async function getMyPayslips(staffPin) {
  const res = await fetchWithTimeout(`${API_BASE}/payroll/my-payslips`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: String(staffPin || '') })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Gagal memuat slip gaji pribadi');
  return data.payslips || [];
}
