import React, { useState, useEffect, useMemo } from 'react';
import {
  Clock,
  MapPin,
  Camera,
  LogIn,
  LogOut,
  Coffee,
  Lock,
  FileText,
  Calendar,
  ShieldAlert,
  Trophy,
  BookOpen,
  QrCode,
  Megaphone,
  Star,
  Lightbulb,
  AlertTriangle,
  Sparkles,
  Home,
  User,
  Zap,
  HelpCircle,
  Crown,
  X,
  Pencil,
  Check,
  Loader2,
  Bell
} from 'lucide-react';
import { getNotificationPermission, subscribeStaffToPush } from '../../utils/pushNotifications';
import { showToast } from '../Common/Toast';
import {
  getMyRoster,
  isLuckyCatServer,
  getStaffAttendanceHistory,
  getStaffOvertimeLogs,
  getStaffBiodata,
  saveStaffBiodata,
  getBreakAuthCode
} from '../../utils/api';
import { getNodeLabelsText, normalizeFloorKey } from '../../utils/floorPlanConfig';
import { isLiteModeEnabled, setLiteModeEnabled, applyLiteModeClass } from '../../utils/liteMode';
import {
  getAppNow,
  getOperationalDateYMD,
  formatWitaTimeOnly,
  formatTimerSeconds,
  computeCheckoutLockState
} from '../../utils/time';
import StaffOnboardingTour from './StaffOnboardingTour';
import LiveWitaClock from '../Common/LiveWitaClock';
import ProfilePhotoLightboxModal from './ProfilePhotoLightboxModal';

function BreakAuthGeneratorCard({ staffId }) {
  const [info, setInfo] = useState(null);

  const loadCode = () => {
    if (!staffId) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    getBreakAuthCode({ staffId })
      .then((res) => {
        setInfo(res?.authorized ? res : null);
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (!staffId) return;
    loadCode();
    const timer = setInterval(loadCode, 20000);
    const onVis = () => {
      if (!document.hidden) loadCode();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [staffId]);

  if (!info?.authorized || !info?.code) return null;

  return (
    <button
      type="button"
      onClick={loadCode}
      className="w-full bg-[#1E1E1E] hover:bg-[#242424] border border-[#D4AF37]/40 rounded-[16px] p-4 flex items-center justify-between gap-3 text-left cursor-pointer transition active:scale-[0.99]"
      title="Ketuk untuk cek kode terbaru"
    >
      <div className="min-w-0">
        <div className="text-[11px] font-bold uppercase tracking-[0.7px] text-[#D4AF37]">
          Kode Break (1x Pakai)
        </div>
        <div className="text-[11px] text-[#A9A7A0] mt-0.5 leading-snug">
          Hangus setelah dipakai &amp; otomatis ganti baru · ketuk untuk refresh
        </div>
      </div>
      <div className="px-3.5 py-2 rounded-[12px] bg-[#30291A] border border-[#D4AF37]/50 font-mono text-[20px] font-black tracking-[0.22em] text-[#D4AF37] shrink-0">
        {info.code}
      </div>
    </button>
  );
}

export function isTestThemeStaff(staff) {
  if (!staff) return false;
  const name = String(staff.name || '').trim().toLowerCase();
  const pin = String(staff.pin || '').trim();
  let sessPin = '';
  try {
    sessPin = typeof sessionStorage !== 'undefined' ? String(sessionStorage.getItem('staff_pin') || '').trim() : '';
  } catch {}
  return name === 'testt' || name === 'test' || pin === '9399' || sessPin === '9399';
}

export default function KioskPortalFigmaV2({
  staff,
  activeShift,
  hasApprovedEarlyLeaveToday = false,
  onSelectToilet,
  onOpenLeaderboard,
  onOpenStaffLeaveModal,
  onOpenRosterModal,
  onOpenFloorPlan,
  onOpenShiftDetails,
  onOpenSopModal,
  myStation = null,
  onTriggerCamera,
  onLogout,
  leaveUpdateCount = 0,
  announcements = [],
  unreadAnnouncementsCount = 0,
  onOpenAnnouncements,
  pointTotal = 0,
  pendingPointsCount = 0,
  pendingPeerSwaps = [],
  onOpenPointHistory,
  onOpenPendingPoints,
  onOpenAttendanceHistory,
  onOpenStaffReportModal,
  onOpenStaffQuizModal,
  activeOvertime = null,
  onOpenOvertimeModal,
  onOpenKudosModal,
  onOpenSuggestionModal,
  onProfilePhotoUpdated
}) {
  const [activeTab, setActiveTab] = useState('HOME');
  const [now, setNow] = useState(() => getAppNow());
  const [todayRosterEntry, setTodayRosterEntry] = useState(null);
  const [liteMode, setLiteMode] = useState(() => isLiteModeEnabled());
  const [pushPerm, setPushPerm] = useState(() => getNotificationPermission());
  const [enablingPush, setEnablingPush] = useState(false);

  const handleEnablePush = async () => {
    if (!staff?.id || enablingPush) return;
    setEnablingPush(true);
    try {
      await subscribeStaffToPush(staff.id);
      setPushPerm(getNotificationPermission());
      showToast('Notifikasi push berhasil diaktifkan di perangkat ini.', 'success');
    } catch (err) {
      setPushPerm(getNotificationPermission());
      showToast(err?.message || 'Gagal mengaktifkan notifikasi push.', 'error');
    } finally {
      setEnablingPush(false);
    }
  };
  const [showTour, setShowTour] = useState(false);
  const [photoLightboxOpen, setPhotoLightboxOpen] = useState(false);
  const [activityStats, setActivityStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [overtimeCount, setOvertimeCount] = useState(0);
  const [overtimeLoading, setOvertimeLoading] = useState(true);
  const [biodata, setBiodata] = useState(null);
  const [biodataLoaded, setBiodataLoaded] = useState(false);
  const [signalState, setSignalState] = useState('OK');
  const [biodataEditOpen, setBiodataEditOpen] = useState(false);
  const [biodataForm, setBiodataForm] = useState({
    no_ktp: '',
    nama_lengkap: '',
    alamat_sekarang: '',
    no_whatsapp: '',
    telp_darurat: '',
    hubungan_darurat: '',
    nama_rekening: '',
    nomor_rekening: '',
    nama_bank: '',
    tanggal_bergabung: '',
    outlet: staff?.venue || 'LuckyCat',
    foto_ktp_url: '',
    foto_ktp_base64: ''
  });
  const [savingBiodata, setSavingBiodata] = useState(false);
  const [biodataError, setBiodataError] = useState('');
  const [toastMsg, setToastMsg] = useState(null);


  useEffect(() => {
    applyLiteModeClass(liteMode);
    return () => applyLiteModeClass(false);
  }, [liteMode]);

  useEffect(() => {
    const checkSignal = () => {
      if (typeof navigator === 'undefined') return setSignalState('OK');
      if (!navigator.onLine) return setSignalState('OFFLINE');
      const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (conn) {
        const eff = String(conn.effectiveType || '').toLowerCase();
        const rtt = Number(conn.rtt || 0);
        const dl = Number(conn.downlink || 10);
        if (eff === 'slow-2g' || eff === '2g' || eff === '3g' || rtt > 450 || (dl > 0 && dl < 1.2)) {
          return setSignalState('WEAK');
        }
      }
      return setSignalState('OK');
    };
    checkSignal();
    window.addEventListener('online', checkSignal);
    window.addEventListener('offline', checkSignal);
    const conn = typeof navigator !== 'undefined' ? (navigator.connection || navigator.mozConnection || navigator.webkitConnection) : null;
    if (conn && conn.addEventListener) conn.addEventListener('change', checkSignal);
    return () => {
      window.removeEventListener('online', checkSignal);
      window.removeEventListener('offline', checkSignal);
      if (conn && conn.removeEventListener) conn.removeEventListener('change', checkSignal);
    };
  }, []);

  useEffect(() => {
    if (!staff?.id) return;
    const todayYmd = getOperationalDateYMD();
    const monthKey = todayYmd.slice(0, 7);
    setStatsLoading(true);
    setOvertimeLoading(true);
    getMyRoster(staff.id)
      .then((res) => {
        const entry = res?.myDays?.[todayYmd] || res?.entries?.[todayYmd] || res?.today || null;
        setTodayRosterEntry(entry ? { ...entry, date: todayYmd, splitConfig: res?.splitConfig || null } : null);
      })
      .catch(() => {});
    getStaffAttendanceHistory(staff.id, monthKey)
      .then((res) => {
        if (res?.stats) setActivityStats(res.stats);
      })
      .catch(() => {})
      .finally(() => setStatsLoading(false));
    getStaffOvertimeLogs({
      staffId: staff.id,
      staffUuid: staff.uuid || '',
      legacyCode: staff.legacy_code || ''
    })
      .then((res) => {
        const list = Array.isArray(res?.logs) ? res.logs : (Array.isArray(res) ? res : []);
        const monthly = list.filter((l) => {
          const d = String(l.date_ymd || l.start_time || l.created_at || '').slice(0, 7);
          const status = String(l.status || '').toUpperCase();
          return d === monthKey && status !== 'REJECTED' && status !== 'DITOLAK';
        });
        setOvertimeCount(monthly.length);
      })
      .catch(() => {})
      .finally(() => setOvertimeLoading(false));
    getStaffBiodata(staff.id)
      .then((res) => {
        const b = res?.biodata || res?.data || (res && typeof res === 'object' && res.nama_lengkap ? res : null);
        if (b) {
          setBiodata(b);
          setBiodataForm({
            no_ktp: b.no_ktp || '',
            nama_lengkap: b.nama_lengkap || staff.name || '',
            alamat_sekarang: b.alamat_sekarang || '',
            no_whatsapp: b.no_whatsapp || '',
            telp_darurat: b.telp_darurat || '',
            hubungan_darurat: b.hubungan_darurat || '',
            nama_rekening: b.nama_rekening || '',
            nomor_rekening: b.nomor_rekening || '',
            nama_bank: b.nama_bank || '',
            tanggal_bergabung: b.tanggal_bergabung || '',
            outlet: b.outlet || staff.venue || 'LuckyCat',
            foto_ktp_url: b.foto_ktp_url || b.foto_ktp_raw_url || '',
            foto_ktp_base64: ''
          });
        }
      })
      .catch(() => {})
      .finally(() => setBiodataLoaded(true));
  }, [staff?.id, staff?.uuid, staff?.legacy_code]);

  const handleOpenBiodataEdit = () => {
    setBiodataError('');
    setBiodataForm({
      no_ktp: biodata?.no_ktp || '',
      nama_lengkap: biodata?.nama_lengkap || staff?.name || '',
      alamat_sekarang: biodata?.alamat_sekarang || '',
      no_whatsapp: biodata?.no_whatsapp || '',
      telp_darurat: biodata?.telp_darurat || '',
      hubungan_darurat: biodata?.hubungan_darurat || '',
      nama_rekening: biodata?.nama_rekening || '',
      nomor_rekening: biodata?.nomor_rekening || '',
      nama_bank: biodata?.nama_bank || '',
      tanggal_bergabung: biodata?.tanggal_bergabung || '',
      outlet: biodata?.outlet || staff?.venue || 'LuckyCat',
      foto_ktp_url: biodata?.foto_ktp_url || '',
      foto_ktp_base64: ''
    });
    setBiodataEditOpen(true);
  };

  const handleKtpFileChange = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 1000;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL('image/jpeg', 0.82);
        setBiodataForm((prev) => ({ ...prev, foto_ktp_base64: compressed, foto_ktp_url: compressed }));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const handleSaveBiodata = async (e) => {
    e.preventDefault();
    if (!staff?.id) return;
    setSavingBiodata(true);
    setBiodataError('');
    try {
      const payload = {
        ...biodataForm,
        foto_ktp_url: biodataForm.foto_ktp_base64 || biodataForm.foto_ktp_url || biodata?.foto_ktp_url || ''
      };
      const res = await saveStaffBiodata(staff.id, payload);
      setBiodata(res?.biodata || { ...biodata, ...payload });
      setBiodataEditOpen(false);
      showNotice('Data profil berhasil diperbarui.');
    } catch (err) {
      setBiodataError(err?.message || 'Gagal menyimpan data profil.');
    } finally {
      setSavingBiodata(false);
    }
  };

  const showNotice = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 4500);
  };

  const detectedShift = staff?.detectedShift || null;
  const isRosterOff = Boolean(
    todayRosterEntry?.isOff ||
    String(todayRosterEntry?.label || '').toUpperCase() === 'OFF'
  );
  const rosterLeaveLabel =
    todayRosterEntry?.leaveType ||
    (['CUTI', 'IZIN', 'SAKIT', 'ALPHA'].includes(String(todayRosterEntry?.label || '').toUpperCase())
      ? String(todayRosterEntry.label).toUpperCase()
      : '');
  const shiftStartLabel = todayRosterEntry?.startTime || detectedShift?.start_time || staff?.shift_start || '10:00';
  const shiftEndLabel = todayRosterEntry?.endTime || detectedShift?.end_time || staff?.shift_end || '19:00';
  const activeFloorLabel =
    todayRosterEntry?.floor ||
    detectedShift?.floor ||
    (myStation?.floor ? (normalizeFloorKey(myStation.floor) === 'lt1' ? 'Lt. 1' : 'Lt. 3') : '');

  const shiftHeadline = [staff?.division || staff?.role || 'Staff', activeFloorLabel].filter(Boolean).join(' · ');
  const shiftLabelName = todayRosterEntry?.isSplit
    ? 'SPLIT (2x)'
    : todayRosterEntry?.isCustom
    ? todayRosterEntry?.label || 'Custom'
    : todayRosterEntry?.label || detectedShift?.name || '';
  const piketLabel = (() => {
    const raw = todayRosterEntry?.piket || todayRosterEntry?.note || '';
    const cleaned = String(raw).trim();
    if (!cleaned || cleaned.toLowerCase().includes('custom by manager')) return '';
    return cleaned;
  })();
  const resolvedStationText = (() => {
    if (myStation?.stationName) {
      return `${myStation.stationName}${myStation.note ? ` · ${myStation.note}` : ''}`;
    }
    const rName = todayRosterEntry?.stationName || todayRosterEntry?.stationLabel || '';
    if (rName) return rName;
    if (todayRosterEntry?.stationNumber) return `Station ${todayRosterEntry.stationNumber}`;
    if (todayRosterEntry?.stationId) {
      const m = String(todayRosterEntry.stationId).match(/\d+/);
      return m ? `Station ${m[0]}` : String(todayRosterEntry.stationId);
    }
    return '';
  })();

  const activeBlock = staff?.activeBlock || null;
  const isAttendanceBlocked = Boolean(activeBlock?.message);
  const roleStr = `${staff?.role || ''} ${staff?.division || ''} ${staff?.department || ''}`.toLowerCase();
  const isManagementRole =
    roleStr.includes('management') ||
    roleStr.includes('manager') ||
    roleStr.includes('owner') ||
    roleStr.includes('director') ||
    roleStr.includes('hod');
  const isMgmtShift =
    staff?.division === 'Management' ||
    (shiftStartLabel === '00:00' && shiftEndLabel === '23:59');

  const breakStatus = activeShift?.break_status || 'NONE';
  const isOnBreak = Boolean(
    activeShift && (breakStatus === 'ON_BREAK' || (activeShift.break_start_at && !activeShift.break_end_at))
  );

  useEffect(() => {
    const intervalMs = isOnBreak ? 1000 : 30000;
    const t = setInterval(() => {
      if (!document.hidden) setNow(getAppNow());
    }, intervalMs);
    const onVis = () => {
      if (!document.hidden) setNow(getAppNow());
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [isOnBreak]);
  const hasTakenBreak = Boolean(
    activeShift && ((activeShift.break_count >= 1) || breakStatus === 'COMPLETED')
  );
  const isOnDuty = Boolean(
    activeShift && !activeShift.checkout_time && !activeShift.actual_checkout_at && !isOnBreak
  );

  const normVenue = String(staff?.venue || '').replace(/\s+/g, '').toLowerCase();
  const shiftAllowsBreak = !isMgmtShift && (staff?.allows_break !== 0 || normVenue === 'luckycat' || activeShift?.allows_break !== 0);
  const canClickBreak = Boolean(activeShift) && (isOnBreak || (!hasTakenBreak && shiftAllowsBreak && !isMgmtShift));

  const checkoutLock = useMemo(
    () =>
      computeCheckoutLockState({
        activeShift,
        staff,
        now,
        isManagement: isManagementRole || isMgmtShift,
        hasApprovedEarlyLeave: hasApprovedEarlyLeaveToday,
        todayRosterEntry
      }),
    [activeShift, staff, now, isManagementRole, isMgmtShift, hasApprovedEarlyLeaveToday, todayRosterEntry]
  );

  const breakStartedRaw = activeShift?.break_start_time || activeShift?.break_start_at;
  const breakElapsedSec = useMemo(() => {
    if (!isOnBreak || !breakStartedRaw) return 0;
    return Math.max(0, Math.floor((now.getTime() - new Date(breakStartedRaw).getTime()) / 1000));
  }, [isOnBreak, breakStartedRaw, now]);

  const todayDateLabel = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Makassar',
        weekday: 'long',
        day: 'numeric',
        month: 'long'
      })
        .format(now)
        .toUpperCase();
    } catch {
      return '';
    }
  }, [now]);

  const operationalDateLabel = useMemo(() => {
    const ymd = todayRosterEntry?.date || getOperationalDateYMD();
    try {
      const [y, m, d] = String(ymd).split('-').map(Number);
      if (!y || !m || !d) return ymd;
      return new Intl.DateTimeFormat('id-ID', {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      }).format(new Date(y, m - 1, d));
    } catch {
      return ymd;
    }
  }, [todayRosterEntry?.date, now]);

  const countdowns = useMemo(() => {
    const build = (targetDay) => {
      try {
        const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(now);
        const [y, m, d] = ymd.split('-').map(Number);
        const today = new Date(y, m - 1, d);
        let target = new Date(y, m - 1, targetDay);
        let prev = new Date(y, m - 2, targetDay);
        if (d > targetDay) {
          prev = target;
          target = new Date(y, m, targetDay);
        }
        const daysLeft = Math.max(0, Math.round((target - today) / 86400000));
        const totalSpan = Math.max(1, Math.round((target - prev) / 86400000));
        const pct = daysLeft === 0 ? 100 : Math.min(98, Math.max(6, Math.round(((totalSpan - daysLeft) / totalSpan) * 100)));
        const dateLabel = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' }).format(target);
        return { daysLeft, pct, dateLabel };
      } catch {
        return { daysLeft: 0, pct: 0, dateLabel: '' };
      }
    };
    return { gajian: build(5), sc: build(20) };
  }, [now]);

  const firstName = String(staff?.name || 'Staff').trim().split(/\s+/)[0] || 'Staff';
  const lateCount = activityStats?.totalLate ?? staff?.monthlyStats?.lateCount ?? 0;
  const workDays = activityStats?.workDays ?? staff?.monthlyStats?.presentDays ?? staff?.monthlyStats?.workDays ?? 0;
  const alphaCount = activityStats?.totalUnexcused ?? 0;
  const leaveCount = activityStats?.totalLeave ?? 0;
  const latestAnnouncement = announcements?.[0] || null;
  const latestAnnouncementDate = useMemo(() => {
    const raw = latestAnnouncement?.created_at || latestAnnouncement?.date || '';
    if (!raw) return '';
    try {
      return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' }).format(new Date(raw));
    } catch {
      return '';
    }
  }, [latestAnnouncement]);
  const latestAnnouncementTitle = latestAnnouncement?.title
    ? `${latestAnnouncement.title}${latestAnnouncementDate ? ` · ${latestAnnouncementDate}` : ''}`
    : 'Belum ada pengumuman terbaru';

  const missingBiodataItems = useMemo(() => {
    const missing = [];
    if (!biodata?.no_whatsapp) missing.push('No. WA');
    if (!biodata?.no_ktp) missing.push('No. KTP');
    if (!biodata?.foto_ktp_url && !biodata?.foto_ktp_raw_url) missing.push('Foto KTP');
    if (!biodata?.nomor_rekening) missing.push('Rekening');
    return missing;
  }, [biodata]);

  const handleClockIn = () => {
    if (isAttendanceBlocked) {
      showNotice(activeBlock.message);
      return;
    }
    if (activeShift) {
      showNotice('Kamu sudah absen masuk untuk shift ini.');
      return;
    }
    if (isMgmtShift) {
      onTriggerCamera('checkin', detectedShift || {
        name: 'Shift Management',
        start_time: staff?.shift_start || '00:00',
        end_time: staff?.shift_end || '23:59'
      });
      return;
    }
    const availableSchedules = Array.isArray(staff?.availableSchedules) ? staff.availableSchedules : [];
    const isScheduledWork = Boolean(
      todayRosterEntry &&
      !todayRosterEntry.isOff &&
      !todayRosterEntry.leaveType &&
      !['CUTI', 'IZIN', 'SAKIT', 'ALPHA'].includes(String(todayRosterEntry.label || '').toUpperCase()) &&
      todayRosterEntry.startTime
    );
    if (isScheduledWork) {
      const isSplitEntry =
        todayRosterEntry.isSplit ||
        todayRosterEntry.scheduleId === 'cs_split' ||
        String(todayRosterEntry.label || '').toUpperCase().startsWith('SPLIT');
      if (isSplitEntry) {
        const scfg = todayRosterEntry.splitConfig || {};
        const s1s = todayRosterEntry.splitSessions?.[0]?.start || scfg.s1Start || '10:00';
        const s1e = todayRosterEntry.splitSessions?.[0]?.end || scfg.s1End || '15:00';
        const s2s = todayRosterEntry.splitSessions?.[1]?.start || scfg.s2Start || '22:00';
        const s2e = todayRosterEntry.splitSessions?.[1]?.end || scfg.s2End || '03:00';
        const witaHour = parseInt(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Makassar', hour: '2-digit', hour12: false }).format(now), 10);
        const witaMin = parseInt(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Makassar', minute: '2-digit' }).format(now), 10);
        const nowTotal = witaHour * 60 + witaMin;
        const [s1eH, s1eM] = String(s1e).split(':').map(Number);
        const s1EndTotal = (s1eH || 15) * 60 + (s1eM || 0);
        const isSess2 = nowTotal >= s1EndTotal + 60 || nowTotal < 240;
        onTriggerCamera('checkin', {
          id: 'cs_split',
          name: isSess2 ? 'SPLIT Sesi 2' : 'SPLIT Sesi 1',
          start_time: isSess2 ? s2s : s1s,
          end_time: isSess2 ? s2e : s1e,
          shift_number: isSess2 ? 2 : 1,
          floor: todayRosterEntry.floor || '',
          rosterNote: todayRosterEntry.note || ''
        });
        return;
      }
      const matched = availableSchedules.find(
        (s) =>
          (todayRosterEntry.scheduleId && String(s.id) === String(todayRosterEntry.scheduleId)) ||
          (todayRosterEntry.startTime && s.start_time === todayRosterEntry.startTime)
      );
      const rosterShift = matched
        ? { ...matched, floor: todayRosterEntry.floor || matched.floor || '', rosterNote: todayRosterEntry.note || '' }
        : {
            id: todayRosterEntry.scheduleId || null,
            name: todayRosterEntry.label || 'Shift Terjadwal',
            start_time: todayRosterEntry.startTime,
            end_time: todayRosterEntry.endTime || '',
            shift_number: todayRosterEntry.shiftNumber || null,
            floor: todayRosterEntry.floor || '',
            rosterNote: todayRosterEntry.note || ''
          };
      onTriggerCamera('checkin', rosterShift);
      return;
    }
    onTriggerCamera('checkin', detectedShift || {
      name: shiftLabelName || 'Shift',
      start_time: shiftStartLabel,
      end_time: shiftEndLabel,
      floor: activeFloorLabel
    });
  };

  const handleBreak = () => {
    if (!activeShift) return showNotice('Absen masuk dulu sebelum mengambil istirahat.');
    if (isOnBreak) return onTriggerCamera('break_end');
    if (hasTakenBreak) return showNotice('Istirahat 1x per shift sudah selesai.');
    if (!shiftAllowsBreak) return showNotice('Shift ini tidak memiliki kuota istirahat.');
    onTriggerCamera('break_start');
  };

  const handleClockOut = () => {
    if (isAttendanceBlocked) return showNotice(activeBlock.message);
    if (!activeShift) return showNotice('Kamu belum absen masuk.');
    if (checkoutLock.locked) return showNotice(checkoutLock.reason);
    onTriggerCamera('checkout');
  };

  const handlePointsClick = () => {
    if (pendingPointsCount > 0 && onOpenPendingPoints) onOpenPendingPoints();
    else if (onOpenPointHistory) onOpenPointHistory();
  };

  const toggleLite = () => {
    const next = !liteMode;
    setLiteMode(next);
    setLiteModeEnabled(next);
    showNotice(next ? 'Mode Lite aktif.' : 'Mode Normal aktif.');
  };

  const navItems = [
    { key: 'HOME', label: 'Home', Icon: Home, badge: pendingPointsCount > 0 || pendingPeerSwaps.length > 0 },
    { key: 'ACTIVITY', label: 'Aktivitas', Icon: Clock, badge: unreadAnnouncementsCount > 0 || Boolean(activeOvertime) },
    { key: 'PROFILE', label: 'Profil', Icon: User, badge: false }
  ];

  return (
    <div className="min-h-screen bg-[#121212] text-[#F6F5F2] pb-28">
      <div className="max-w-md lg:max-w-[980px] mx-auto px-4 sm:px-6 pt-0 pb-6">
        <header className="min-h-[64px] py-2.5 border-b border-[#292929] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <svg
              aria-label="SP Staff Portal"
              viewBox="0 0 120 76"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="w-12 h-8 sm:w-14 sm:h-9 shrink-0"
            >
              <rect x="61" y="21" width="10.5" height="18.5" rx="0.5" fill="none" stroke="#E8C96A" strokeWidth="2.1" />
              <rect x="61" y="50" width="10.5" height="17.5" rx="0.5" fill="none" stroke="#E8C96A" strokeWidth="2.1" />
              <path
                d="M52 44.5C50 40 44.5 38.5 38.5 37.5C29.5 36 22 33 22 23.5C22 13.5 30 7.5 44 7.5H77C92 7.5 101 15 101 26.5C101 38 92 45 77 45H66C60.5 45 57.5 47 54 51.5C49 58 43 62 33.5 62C25 62 18.5 58.5 14 54"
                stroke="#D4AF37"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M56 36.5C51.5 32.5 45.5 30.8 40 30C33.5 29 30 27 30 22.8C30 18.2 34 15.5 43.5 15.5H76.5C86 15.5 92.5 19.5 92.5 26.5C92.5 33.5 86 37 76.5 37H65C58 37 52.5 39.5 47.5 46C43 51.8 39 54 33.5 54C28 54 23 51.8 19.5 48.2"
                stroke="#D4AF37"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path d="M14 54L19.5 48.2" stroke="#D4AF37" strokeWidth="2.4" strokeLinecap="round" />
            </svg>
            <div className="min-w-0 space-y-0.5">
              <div className="text-[15px] sm:text-[16px] font-bold leading-tight tracking-[-0.3px] text-[#F6F5F2] truncate">
                Staff Portal
              </div>
              <div className="text-[10px] leading-tight font-medium text-[#D4AF37] truncate">
                Made by : Ryan Gerrit
              </div>
              <div className="text-[9.5px] sm:text-[10px] leading-tight text-[#A9A7A0] truncate">
                For : Lucky Cat Billiard &amp; JPE Karaoke
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {signalState === 'OFFLINE' && (
              <span className="px-2 py-1 rounded-[8px] bg-rose-500/15 border border-rose-500/40 text-rose-300 text-[10px] font-bold inline-flex items-center gap-1.5 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse" />
                <span>Tidak ada signal</span>
              </span>
            )}
            {signalState === 'WEAK' && (
              <span className="px-2 py-1 rounded-[8px] bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold inline-flex items-center gap-1.5 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                <span>Signal Lemah</span>
              </span>
            )}
            <button
              type="button"
              onClick={onLogout}
              title="Keluar dari akun"
              className="px-2.5 py-1.5 rounded-[10px] bg-[#1E1E1E] hover:bg-rose-500/15 border border-[#292929] hover:border-rose-500/40 text-[#D7D3C9] hover:text-rose-300 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </header>

        {toastMsg && (
          <div className="mt-4 bg-[#1E1E1E] border border-[#D4AF37]/40 rounded-[12px] px-4 py-3 text-xs text-[#F6F5F2] flex items-center justify-between gap-2">
            <span>{toastMsg}</span>
            <button type="button" onClick={() => setToastMsg(null)} className="text-[#A9A7A0] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <main className="pt-[18px] space-y-4 sm:space-y-5">
          {activeTab === 'HOME' && (
            <>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12px] sm:text-[13px] font-bold leading-[16px] tracking-[0.8px] text-[#F6F5F2] truncate">
                    {todayDateLabel}
                  </div>
                  <div className="text-[24px] sm:text-[28px] font-bold leading-[30px] sm:leading-[34px] font-mono tabular-nums tracking-[-0.5px] text-[#D4AF37] mt-0.5 flex items-baseline gap-1.5">
                    <LiveWitaClock showSuffix={true} suffixClassName="text-[11px] font-semibold tracking-widest text-[#A9A7A0]" separator=":" />
                  </div>
                </div>
                <span className="bg-[#282828] px-3 py-2 rounded-[20px] inline-flex items-center gap-[7px] text-[12px] font-medium text-[#D9D5CA] shrink-0">
                  <span
                    className={`w-[6px] h-[6px] rounded-[3px] ${
                      isOnBreak ? 'bg-[#D4AF37] animate-pulse' : isOnDuty ? 'bg-emerald-400 animate-pulse' : 'bg-[#B6B2A6]'
                    }`}
                  />
                  <span>{isOnBreak ? 'Istirahat' : isOnDuty ? 'On shift' : 'Off shift'}</span>
                </span>
              </div>

              {isAttendanceBlocked && (
                <div className="p-3.5 rounded-[14px] bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 leading-relaxed">
                  ⛔ {activeBlock.message}
                </div>
              )}

              {biodataLoaded && missingBiodataItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('PROFILE');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="w-full bg-[#30291A] border border-[#D4AF37]/35 rounded-[12px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <span className="text-[11.5px] text-[#E6D18E] leading-snug min-w-0 truncate">
                    Lengkapi Data Diri: <strong className="text-[#D4AF37]">{missingBiodataItems.join(', ')}</strong>
                  </span>
                  <span className="text-[11px] font-bold text-[#D4AF37] shrink-0">Isi →</span>
                </button>
              )}

              {pendingPointsCount > 0 && (
                <button
                  type="button"
                  onClick={onOpenPendingPoints}
                  className="w-full bg-rose-500/15 border border-rose-500/35 rounded-[14px] px-4 py-3 flex items-center justify-between text-left cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-rose-100">
                    <AlertTriangle className="w-4 h-4 text-rose-300" />
                    <span>{pendingPointsCount} Poin Baru Perlu Dikonfirmasi</span>
                  </span>
                  <span className="text-xs font-semibold text-rose-200">Cek →</span>
                </button>
              )}

              {pendingPeerSwaps.length > 0 && (
                <button
                  type="button"
                  onClick={() => (onOpenRosterModal ? onOpenRosterModal('SWAP_INCOMING') : setActiveTab('ROSTER'))}
                  className="w-full bg-[#30291A] border border-[#D4AF37]/55 rounded-[14px] px-4 py-3 flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold tracking-[1px] uppercase text-[#D4AF37]">
                      {pendingPeerSwaps.length} Ajakan Tukar Shift Menunggu ACC
                    </div>
                    <div className="text-xs text-[#F6F5F2] truncate mt-0.5">
                      {pendingPeerSwaps[0]?.requesterName || 'Rekan'} · {pendingPeerSwaps[0]?.date || ''}
                      {pendingPeerSwaps.length > 1 ? ` (+${pendingPeerSwaps.length - 1} lainnya)` : ''}
                    </div>
                  </div>
                  <span className="text-xs font-bold text-[#D4AF37] shrink-0">Tinjau →</span>
                </button>
              )}

              {unreadAnnouncementsCount > 0 && (
                <button
                  type="button"
                  onClick={onOpenAnnouncements}
                  className="w-full bg-[#30291A] border border-[#D4AF37]/30 rounded-[14px] px-4 py-3 flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold tracking-[1.1px] uppercase text-[#D4AF37]">
                      {unreadAnnouncementsCount} Pengumuman Baru
                    </div>
                    <div className="text-xs text-[#F6F5F2] truncate mt-0.5">{latestAnnouncementTitle}</div>
                  </div>
                  <span className="px-2.5 py-1 rounded-[8px] bg-[#D4AF37] text-[#121212] text-[11px] font-bold shrink-0">
                    Baca
                  </span>
                </button>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section className="lg:col-span-7 bg-[#1E1E1E] rounded-[16px] p-4 sm:p-5 relative overflow-hidden space-y-[18px]">
                  <div aria-hidden="true" className="pointer-events-none select-none absolute right-0 top-0 h-[156px] w-[156px]">
                    <svg
                      className="w-full h-full opacity-95"
                      viewBox="0 0 156 156"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <circle cx="104" cy="52" r="24" stroke="#D4AF37" strokeOpacity="0.28" strokeWidth="1" />
                      <circle cx="104" cy="52" r="44" stroke="#D4AF37" strokeOpacity="0.20" strokeWidth="1" />
                      <circle cx="104" cy="52" r="64" stroke="#D4AF37" strokeOpacity="0.12" strokeWidth="1" />
                      <circle cx="104" cy="52" r="84" stroke="#D4AF37" strokeOpacity="0.06" strokeWidth="1" />
                      <line x1="20" y1="52" x2="156" y2="52" stroke="#D4AF37" strokeOpacity="0.10" strokeDasharray="2 4" />
                      <line x1="104" y1="0" x2="104" y2="140" stroke="#D4AF37" strokeOpacity="0.10" strokeDasharray="2 4" />
                      <circle cx="104" cy="52" r="17" fill="#1E1E1E" fillOpacity="0.90" stroke="#D4AF37" strokeOpacity="0.55" strokeWidth="1.2" />
                      <g transform="translate(90.5, 42.5) scale(0.23)">
                        <rect x="61" y="21" width="10.5" height="18.5" rx="0.5" fill="none" stroke="#E8C96A" strokeWidth="3.2" />
                        <rect x="61" y="50" width="10.5" height="17.5" rx="0.5" fill="none" stroke="#E8C96A" strokeWidth="3.2" />
                        <path
                          d="M52 44.5C50 40 44.5 38.5 38.5 37.5C29.5 36 22 33 22 23.5C22 13.5 30 7.5 44 7.5H77C92 7.5 101 15 101 26.5C101 38 92 45 77 45H66C60.5 45 57.5 47 54 51.5C49 58 43 62 33.5 62C25 62 18.5 58.5 14 54"
                          stroke="#D4AF37"
                          strokeWidth="4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <path
                          d="M56 36.5C51.5 32.5 45.5 30.8 40 30C33.5 29 30 27 30 22.8C30 18.2 34 15.5 43.5 15.5H76.5C86 15.5 92.5 19.5 92.5 26.5C92.5 33.5 86 37 76.5 37H65C58 37 52.5 39.5 47.5 46C43 51.8 39 54 33.5 54C28 54 23 51.8 19.5 48.2"
                          stroke="#D4AF37"
                          strokeWidth="3.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <path d="M14 54L19.5 48.2" stroke="#D4AF37" strokeWidth="3.6" strokeLinecap="round" />
                      </g>
                    </svg>
                    <div
                      className="sp-orbit-cw absolute pointer-events-none"
                      style={{ left: '60px', top: '8px', width: '88px', height: '88px' }}
                    >
                      <span
                        className="absolute rounded-full bg-[#D4AF37] shadow-[0_0_8px_rgba(212,175,55,0.8)]"
                        style={{ width: '6px', height: '6px', top: '-3px', left: '50%', transform: 'translateX(-50%)' }}
                      />
                      <span
                        className="absolute rounded-full bg-[#D4AF37]/65"
                        style={{ width: '4px', height: '4px', top: '50%', right: '-2px', transform: 'translateY(-50%)' }}
                      />
                    </div>
                    <div
                      className="sp-orbit-ccw absolute pointer-events-none"
                      style={{ left: '40px', top: '-12px', width: '128px', height: '128px' }}
                    >
                      <span
                        className="absolute rounded-full bg-[#D4AF37]/90 shadow-[0_0_6px_rgba(212,175,55,0.65)]"
                        style={{ width: '5px', height: '5px', top: '50%', left: '-2.5px', transform: 'translateY(-50%)' }}
                      />
                      <span
                        className="absolute rounded-full bg-[#D4AF37]/55"
                        style={{ width: '4px', height: '4px', bottom: '-2px', left: '50%', transform: 'translateX(-50%)' }}
                      />
                    </div>
                  </div>

                  <div className="relative z-10 flex items-center gap-3.5 pr-16">
                    <button
                      type="button"
                      onClick={() => setPhotoLightboxOpen(true)}
                      title="Lihat / ganti foto profil"
                      className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-full shrink-0 border-2 border-[#D4AF37]/65 bg-[#171717] overflow-hidden flex items-center justify-center shadow-lg cursor-pointer active:scale-95 transition group"
                    >
                      {staff?.profile_photo_url ? (
                        <img
                          src={staff.profile_photo_url}
                          alt={staff?.name || 'Foto Profil'}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-[18px] font-bold text-[#D4AF37]">
                          {String(staff?.name || 'SP').trim().split(/\s+/).slice(0, 2).map((p) => p[0] || '').join('').toUpperCase()}
                        </span>
                      )}
                      <span className="absolute bottom-0 right-0 w-5 h-5 rounded-full bg-[#D4AF37] text-[#121212] border-2 border-[#1E1E1E] flex items-center justify-center shadow">
                        <Camera className="w-2.5 h-2.5" />
                      </span>
                    </button>
                    <div className="min-w-0">
                      <h1 className="text-[26px] sm:text-[30px] font-semibold leading-[32px] sm:leading-[36px] tracking-[-0.9px] text-[#F6F5F2] truncate">
                        Hi, {firstName}.
                      </h1>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-tour="shift-details"
                    onClick={() => onOpenShiftDetails?.()}
                    className="relative z-10 w-full text-left grid grid-cols-2 gap-x-3 gap-y-2.5 bg-[#171717] hover:bg-[#1c1c1c] border border-[#292929] hover:border-[#D4AF37]/45 rounded-[12px] p-3 transition cursor-pointer active:scale-[0.99]"
                    title="Klik untuk lihat detail shift besok, 1 minggu ke depan, atau tanggal tertentu"
                  >
                    <div className="col-span-2 pb-2 border-b border-[#292929] flex items-center justify-between gap-2 min-w-0">
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.6px] text-[#D4AF37] shrink-0">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>Jadwal Berlaku</span>
                      </span>
                      <span className="text-[12px] font-semibold text-[#F6F5F2] truncate">
                        {operationalDateLabel}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-medium uppercase tracking-[0.6px] text-[#8E8C84]">Divisi</div>
                      <div className="text-[12.5px] font-semibold text-[#F6F5F2] truncate mt-0.5">
                        {staff?.division || staff?.role || '—'}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-medium uppercase tracking-[0.6px] text-[#8E8C84]">Lantai</div>
                      <div className="text-[12.5px] font-semibold text-[#F6F5F2] truncate mt-0.5">
                        {activeFloorLabel || staff?.venue || '—'}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-medium uppercase tracking-[0.6px] text-[#8E8C84]">Shift & Jam Masuk</div>
                      <div className="text-[12.5px] font-semibold text-[#F6F5F2] truncate mt-0.5">
                        {rosterLeaveLabel
                          ? rosterLeaveLabel
                          : isRosterOff
                          ? 'OFF / Libur'
                          : shiftStartLabel === 'FLEXIBLE'
                          ? 'Fleksibel (9 Jam)'
                          : `${shiftLabelName || 'Masuk'} · ${shiftStartLabel}–${shiftEndLabel}`}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-medium uppercase tracking-[0.6px] text-[#8E8C84]">Station</div>
                      <div className={`text-[12.5px] font-semibold truncate mt-0.5 ${resolvedStationText ? 'text-[#D4AF37]' : 'text-[#A9A7A0]'}`}>
                        {resolvedStationText
                          ? resolvedStationText
                          : (isLuckyCatServer(staff?.venue, staff?.division) ? 'Belum diatur' : '—')}
                      </div>
                    </div>
                    <div className="col-span-2 pt-2 border-t border-[#292929] flex items-center justify-between gap-2 min-w-0">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="text-[10px] font-medium uppercase tracking-[0.6px] text-[#8E8C84] shrink-0">Piket</span>
                        <span className={`text-[12px] font-semibold truncate ${piketLabel ? 'text-[#D4AF37]' : 'text-[#A9A7A0]'}`}>
                          {piketLabel || 'Tidak ada piket'}
                        </span>
                      </div>
                      <span className="text-[10.5px] font-semibold text-[#D4AF37] shrink-0">Lihat jadwal →</span>
                    </div>
                  </button>

                  {myStation?.targets?.length > 0 && (
                    <div className="relative z-10 bg-[#171717] border border-[#292929] rounded-[10px] px-3 py-2 text-[11px] text-[#A9A7A0] truncate">
                      Area Station: <strong className="text-[#F6F5F2]">{getNodeLabelsText(normalizeFloorKey(myStation.floor), myStation.targets)}</strong>
                    </div>
                  )}

                  <div className="relative z-10 space-y-[9px]">
                    {!activeShift ? (
                      <>
                        <button
                          type="button"
                          data-tour="absen"
                          onClick={handleClockIn}
                          disabled={isAttendanceBlocked}
                          className={`w-full py-[16px] px-3 rounded-[12px] flex items-center justify-center gap-[9px] text-[15px] font-bold transition ${
                            isAttendanceBlocked
                              ? 'bg-[#292929] text-[#A9A7A0] cursor-not-allowed'
                              : 'bg-[#D4AF37] hover:bg-[#DFBD4F] text-[#121212] cursor-pointer active:scale-[0.98]'
                          }`}
                        >
                          <LogIn className="w-[19px] h-[19px]" />
                          <span>{isAttendanceBlocked ? 'Absen Masuk Diblokir' : 'Absen Masuk'}</span>
                        </button>
                        <p className="text-[11px] leading-[16px] text-[#A9A7A0] text-center">
                          Lokasi GPS dan foto selfie wajib untuk absen masuk.
                        </p>
                      </>
                    ) : (
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={handleBreak}
                          disabled={!canClickBreak}
                          className={`w-full px-4 py-3 rounded-[12px] flex items-center justify-between text-[13px] font-semibold transition ${
                            !canClickBreak
                              ? 'bg-[#292929] text-[#A9A7A0] cursor-not-allowed'
                              : isOnBreak
                              ? 'bg-[#D4AF37] text-[#121212] cursor-pointer'
                              : 'bg-[#292929] hover:bg-[#333333] text-[#F6F5F2] cursor-pointer'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            <Coffee className="w-4 h-4" />
                            <span>{isOnBreak ? 'Selesai Istirahat' : hasTakenBreak ? 'Istirahat Selesai' : 'Ambil Istirahat'}</span>
                          </span>
                          <span className="font-mono text-xs">{isOnBreak ? formatTimerSeconds(breakElapsedSec) : '→'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleClockOut}
                          disabled={isAttendanceBlocked || checkoutLock.locked}
                          className={`w-full py-[15px] px-4 rounded-[12px] flex items-center justify-between text-[14px] font-bold transition ${
                            isAttendanceBlocked || checkoutLock.locked
                              ? 'bg-[#292929] text-[#A9A7A0] cursor-not-allowed'
                              : 'bg-[#D4AF37] hover:bg-[#DFBD4F] text-[#121212] cursor-pointer'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            {isAttendanceBlocked || checkoutLock.locked ? <Lock className="w-4 h-4" /> : <LogOut className="w-4 h-4" />}
                            <span>{isAttendanceBlocked ? 'Absen Pulang Diblokir' : 'Absen Pulang'}</span>
                          </span>
                          <span className="text-xs">{checkoutLock.locked ? (checkoutLock.unlockTimeStr ? `Buka ${checkoutLock.unlockTimeStr}` : 'Terkunci') : 'Foto →'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </section>

                <div className="lg:col-span-5 space-y-[14px]">
                  <BreakAuthGeneratorCard staffId={staff?.id} />
                  <h2 className="text-[20px] font-semibold leading-[26px] tracking-[-0.48px] text-[#F6F5F2]">
                    Aksi Cepat
                  </h2>
                  <div className="grid grid-cols-2 gap-[12px]">
                    <button
                      type="button"
                      data-tour="toilet-qr"
                      onClick={onSelectToilet}
                      className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[16px] px-[14px] py-[13px] min-h-[100px] flex flex-col justify-between gap-[8px] text-left cursor-pointer"
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="bg-[#2C2922] p-[7px] rounded-[9px] inline-flex">
                          <QrCode className="w-[18px] h-[18px] text-[#D4AF37]" />
                        </span>
                      </div>
                      <div>
                        <div className="text-[14px] font-semibold text-[#F6F5F2]">Cek Restroom</div>
                        <div className="text-[11px] text-[#A9A7A0] mt-[2px]">Scan QR kebersihan</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      data-tour="roster"
                      onClick={() => (onOpenRosterModal ? onOpenRosterModal(pendingPeerSwaps.length > 0 ? 'SWAP_INCOMING' : (staff?.is_captain ? 'CAPTAIN' : 'MY')) : setActiveTab('ROSTER'))}
                      className={`relative bg-[#1E1E1E] hover:bg-[#242424] rounded-[16px] px-[14px] py-[13px] min-h-[100px] flex flex-col justify-between gap-[8px] text-left cursor-pointer ${
                        pendingPeerSwaps.length > 0 ? 'border border-[#D4AF37]/60' : ''
                      }`}
                    >
                      {pendingPeerSwaps.length > 0 && (
                        <span className="absolute top-2.5 right-2.5 min-w-[20px] h-[20px] px-1.5 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                          {pendingPeerSwaps.length}
                        </span>
                      )}
                      <div className="flex items-center justify-between w-full">
                        <span className="bg-[#2C2922] p-[7px] rounded-[9px] inline-flex">
                          <Calendar className="w-[18px] h-[18px] text-[#D4AF37]" />
                        </span>
                      </div>
                      <div>
                        <div className="text-[14px] font-semibold text-[#F6F5F2]">Roster &amp; Tukar Shift</div>
                        <div className="text-[11px] text-[#A9A7A0] mt-[2px]">Lihat shift mingguan</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={onOpenLeaderboard}
                      className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[16px] px-[14px] py-[13px] min-h-[100px] flex flex-col justify-between gap-[8px] text-left cursor-pointer"
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="bg-[#2C2922] p-[7px] rounded-[9px] inline-flex">
                          <Trophy className="w-[18px] h-[18px] text-[#D4AF37]" />
                        </span>
                      </div>
                      <div>
                        <div className="text-[14px] font-semibold text-[#F6F5F2]">Leaderboard</div>
                        <div className="text-[11px] text-[#A9A7A0] mt-[2px]">Peringkat tim</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      data-tour="lapor-integritas"
                      onClick={onOpenStaffReportModal}
                      className="bg-[#1E1E1E] hover:bg-[#242424] border border-[#D4AF37]/25 rounded-[16px] px-[14px] py-[13px] min-h-[100px] flex flex-col justify-between gap-[8px] text-left cursor-pointer"
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="bg-[#30291A] p-[7px] rounded-[9px] inline-flex">
                          <ShieldAlert className="w-[18px] h-[18px] text-[#D4AF37]" />
                        </span>
                        <span className="px-1.5 py-0.5 rounded-[6px] bg-[#30291A] text-[#D4AF37] text-[9px] font-bold">+Poin</span>
                      </div>
                      <div>
                        <div className="text-[14px] font-semibold text-[#F6F5F2]">Lapor!</div>
                        <div className="text-[11px] text-[#A9A7A0] mt-[2px]">Rahasia &amp; terlindungi</div>
                      </div>
                    </button>

                    {onOpenFloorPlan && isLuckyCatServer(staff?.venue, staff?.division) && (
                      <button
                        type="button"
                        data-tour="floor-plan"
                        onClick={onOpenFloorPlan}
                        className="col-span-2 bg-[#1E1E1E] hover:bg-[#242424] rounded-[16px] px-[14px] py-[13px] flex items-center justify-between gap-3 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="bg-[#2C2922] p-[8px] rounded-[9px] inline-flex shrink-0">
                            <MapPin className="w-[18px] h-[18px] text-[#D4AF37]" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-[14px] font-semibold text-[#F6F5F2]">Denah &amp; Station Saya</div>
                            <div className="text-[11px] text-[#A9A7A0] truncate">{myStation?.stationName || 'Lihat penugasan station'}</div>
                          </div>
                        </div>
                        <span className="text-[#A9A7A0] text-sm shrink-0">→</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={onOpenAnnouncements}
                      className="col-span-2 bg-[#1E1E1E] hover:bg-[#242424] rounded-[16px] px-[14px] py-[13px] flex items-center justify-between gap-3 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="bg-[#2C2922] p-[8px] rounded-[9px] inline-flex shrink-0">
                          <Megaphone className="w-[18px] h-[18px] text-[#D4AF37]" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-[14px] font-semibold text-[#F6F5F2]">Pengumuman</div>
                          <div className="text-[11px] text-[#A9A7A0] truncate">{latestAnnouncementTitle}</div>
                        </div>
                      </div>
                      {unreadAnnouncementsCount > 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-[#D4AF37] text-[#121212] text-[10px] font-bold shrink-0">{unreadAnnouncementsCount} Baru</span>
                      ) : (
                        <span className="text-[#A9A7A0] text-sm shrink-0">→</span>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-[12px]">
                <div className="bg-[#1E1E1E] border border-[#292929] rounded-[14px] p-3.5 flex flex-col justify-between gap-2">
                  <div className="space-y-1">
                    <div className="text-[10.5px] font-semibold leading-snug text-[#D4AF37]">
                      Menghitung hari sampai gajian
                    </div>
                    <div className="text-[10px] font-mono text-[#8E8C84]">{countdowns.gajian.dateLabel}</div>
                  </div>
                  <div className="space-y-2">
                    <div className="text-[19px] font-bold text-[#F6F5F2] tabular-nums leading-tight">
                      {countdowns.gajian.daysLeft === 0 ? 'Hari ini!' : `${countdowns.gajian.daysLeft} hari lagi`}
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[#292929] overflow-hidden">
                      <div className="h-full rounded-full bg-[#D4AF37] transition-all" style={{ width: `${countdowns.gajian.pct}%` }} />
                    </div>
                  </div>
                </div>
                <div className="bg-[#1E1E1E] border border-[#292929] rounded-[14px] p-3.5 flex flex-col justify-between gap-2">
                  <div className="space-y-1">
                    <div className="text-[10.5px] font-semibold leading-snug text-[#D4AF37]">
                      Menghitung hari sampai SC
                    </div>
                    <div className="text-[10px] font-mono text-[#8E8C84]">{countdowns.sc.dateLabel}</div>
                  </div>
                  <div className="space-y-2">
                    <div className="text-[19px] font-bold text-[#F6F5F2] tabular-nums leading-tight">
                      {countdowns.sc.daysLeft === 0 ? 'Hari ini!' : `${countdowns.sc.daysLeft} hari lagi`}
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[#292929] overflow-hidden">
                      <div className="h-full rounded-full bg-[#D4AF37] transition-all" style={{ width: `${countdowns.sc.pct}%` }} />
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {activeTab === 'ACTIVITY' && (
            <div className="space-y-5">
              <div>
                <div className="text-[11px] font-semibold tracking-[0.5px] text-[#A9A7A0]">Operasional &amp; Rekor</div>
                <h2 className="text-[28px] font-semibold leading-[34px] tracking-[-0.8px] text-[#F6F5F2] mt-1">Aktivitas</h2>
              </div>
              <div data-tour="points" className="grid grid-cols-3 gap-[10px]">
                <button type="button" onClick={handlePointsClick} className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[14px] p-3 text-left cursor-pointer">
                  <div className="text-[11px] font-semibold text-[#A9A7A0]">Poin</div>
                  <div className="text-[20px] font-semibold text-[#D4AF37] mt-1 tabular-nums">{pointTotal > 0 ? `+${pointTotal}` : pointTotal}</div>
                </button>
                <button type="button" onClick={() => onOpenAttendanceHistory?.('LATE')} className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[14px] p-3 text-left cursor-pointer">
                  <div className="text-[11px] font-semibold text-[#A9A7A0]">Telat</div>
                  <div className="text-[20px] font-semibold text-[#F6F5F2] mt-1 tabular-nums">{statsLoading ? '—' : `${lateCount}x`}</div>
                </button>
                <button type="button" onClick={() => onOpenAttendanceHistory?.('ABSENT')} className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[14px] p-3 text-left cursor-pointer">
                  <div className="text-[11px] font-semibold text-[#A9A7A0]">Hadir</div>
                  <div className="text-[20px] font-semibold text-[#F6F5F2] mt-1 tabular-nums">{statsLoading ? '—' : workDays}</div>
                </button>
                <button type="button" onClick={onOpenOvertimeModal} className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[14px] p-3 text-left cursor-pointer">
                  <div className="text-[11px] font-semibold text-[#A9A7A0]">Lembur</div>
                  <div className="text-[20px] font-semibold text-[#F6F5F2] mt-1 tabular-nums">{overtimeLoading ? '—' : `${overtimeCount}x`}</div>
                </button>
                <button type="button" onClick={() => onOpenAttendanceHistory?.('ABSENT')} className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[14px] p-3 text-left cursor-pointer">
                  <div className="text-[11px] font-semibold text-[#A9A7A0]">Alpha</div>
                  <div className={`text-[20px] font-semibold mt-1 tabular-nums ${!statsLoading && alphaCount > 0 ? 'text-rose-400' : 'text-[#F6F5F2]'}`}>{statsLoading ? '—' : alphaCount}</div>
                </button>
                <button type="button" onClick={onOpenStaffLeaveModal} className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[14px] p-3 text-left cursor-pointer">
                  <div className="text-[11px] font-semibold text-[#A9A7A0] truncate">Izin &amp; Sakit</div>
                  <div className="text-[20px] font-semibold text-[#F6F5F2] mt-1 tabular-nums">{statsLoading ? '—' : leaveCount}</div>
                </button>
              </div>
              <div className="bg-[#1E1E1E] rounded-[16px] overflow-hidden divide-y divide-[#292929]">
                <button type="button" data-tour="leave" onClick={onOpenStaffLeaveModal} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#242424] cursor-pointer">
                  <span className="flex items-center gap-3">
                    <span className="bg-[#2C2922] p-2 rounded-[9px]"><FileText className="w-[18px] h-[18px] text-[#D4AF37]" /></span>
                    <span>
                      <span className="block text-[13px] font-semibold text-[#F6F5F2]">Pengajuan Izin</span>
                      <span className="block text-[11px] text-[#A9A7A0]">Izin, sakit &amp; cuti</span>
                    </span>
                  </span>
                  {leaveUpdateCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#D4AF37] text-[#121212] text-[10px] font-bold">{leaveUpdateCount}</span>
                  )}
                </button>
                <button type="button" data-tour="overtime" onClick={onOpenOvertimeModal} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#242424] cursor-pointer">
                  <span className="flex items-center gap-3">
                    <span className="bg-[#2C2922] p-2 rounded-[9px]"><Clock className="w-[18px] h-[18px] text-[#D4AF37]" /></span>
                    <span>
                      <span className="block text-[13px] font-semibold text-[#F6F5F2]">{activeOvertime ? 'Lembur Sedang Berjalan' : 'Pengajuan Lembur'}</span>
                      <span className="block text-[11px] text-[#A9A7A0]">Mulai/selesai &amp; lembur susulan</span>
                    </span>
                  </span>
                </button>
                {onOpenStaffQuizModal && String(staff?.venue || '').toLowerCase().includes('lucky') && (
                  <button type="button" onClick={onOpenStaffQuizModal} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#242424] cursor-pointer">
                    <span className="flex items-center gap-3">
                      <span className="bg-[#2C2922] p-2 rounded-[9px]"><BookOpen className="w-[18px] h-[18px] text-[#D4AF37]" /></span>
                      <span className="block text-[13px] font-semibold text-[#F6F5F2]">Kuis Mingguan</span>
                    </span>
                    <span className="px-2 py-1 rounded-[8px] bg-[#30291A] text-[#D4AF37] text-[10px] font-bold">Wajib</span>
                  </button>
                )}
                {onOpenKudosModal && (
                  <button type="button" onClick={onOpenKudosModal} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#242424] cursor-pointer">
                    <span className="flex items-center gap-3">
                      <span className="bg-[#2C2922] p-2 rounded-[9px]"><Star className="w-[18px] h-[18px] text-[#D4AF37]" /></span>
                      <span className="block text-[13px] font-semibold text-[#F6F5F2]">Apresiasi Tim</span>
                    </span>
                  </button>
                )}
                {onOpenSuggestionModal && (
                  <button type="button" onClick={onOpenSuggestionModal} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#242424] cursor-pointer">
                    <span className="flex items-center gap-3">
                      <span className="bg-[#2C2922] p-2 rounded-[9px]"><Lightbulb className="w-[18px] h-[18px] text-[#D4AF37]" /></span>
                      <span className="block text-[13px] font-semibold text-[#F6F5F2]">Saran, Masukan &amp; Ide</span>
                    </span>
                    <span className="px-2 py-1 rounded-[8px] bg-[#30291A] text-[#D4AF37] text-[10px] font-bold">+Poin</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {activeTab === 'PROFILE' && (
            <div className="space-y-5">
              <div>
                <div className="text-[11px] font-semibold tracking-[0.5px] text-[#A9A7A0]">Akun &amp; Pengaturan</div>
                <h2 className="text-[28px] font-semibold leading-[34px] tracking-[-0.8px] text-[#F6F5F2] mt-1">Profil Saya</h2>
              </div>
              <div className="bg-[#1E1E1E] rounded-[16px] p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setPhotoLightboxOpen(true)}
                    title="Lihat / ganti foto profil"
                    className="relative w-14 h-14 rounded-full border-2 border-[#D4AF37]/65 bg-[#171717] overflow-hidden flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition"
                  >
                    {staff?.profile_photo_url ? (
                      <img src={staff.profile_photo_url} alt={staff?.name || 'Foto Profil'} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-[16px] font-bold text-[#D4AF37]">
                        {String(staff?.name || 'SP').trim().split(/\s+/).slice(0, 2).map((p) => p[0] || '').join('').toUpperCase()}
                      </span>
                    )}
                    <span className="absolute bottom-0 right-0 w-4 h-4 rounded-full bg-[#D4AF37] text-[#121212] border border-[#1E1E1E] flex items-center justify-center">
                      <Camera className="w-2.5 h-2.5" />
                    </span>
                  </button>
                  <div className="min-w-0">
                    <div className="text-[16px] font-semibold text-[#F6F5F2] truncate">{staff?.name}</div>
                    <div className="text-[12px] text-[#A9A7A0] truncate">{staff?.venue} · {staff?.division || staff?.role}</div>
                  </div>
                </div>
                <button
                  type="button"
                  data-tour="biodata"
                  onClick={handleOpenBiodataEdit}
                  className="px-3 py-1.5 rounded-[10px] bg-[#30291A] hover:bg-[#3d3421] border border-[#D4AF37]/40 text-[#D4AF37] text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              </div>

              <div className="bg-[#1E1E1E] rounded-[16px] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.6px] text-[#D4AF37]">Detail Data Diri</span>
                  {biodata?.no_ktp && biodata?.nama_lengkap && biodata?.nomor_rekening && biodata?.foto_ktp_url ? (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">Lengkap</span>
                  ) : (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#30291A] text-[#D4AF37] border border-[#D4AF37]/30">Belum Lengkap</span>
                  )}
                </div>
                <div className="divide-y divide-[#292929] text-[12.5px]">
                  <div className="py-2 flex items-center justify-between gap-3">
                    <span className="text-[#8E8C84] shrink-0">Nama Lengkap</span>
                    <span className="text-[#F6F5F2] font-medium text-right truncate">{biodata?.nama_lengkap || staff?.name || '—'}</span>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-3">
                    <span className="text-[#8E8C84] shrink-0">No. KTP / NIK</span>
                    <span className="text-[#F6F5F2] font-mono text-right truncate">{biodata?.no_ktp || '—'}</span>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-3">
                    <span className="text-[#8E8C84] shrink-0">No. WhatsApp</span>
                    {biodata?.no_whatsapp ? (
                      <span className="inline-flex items-center gap-1.5 text-[#F6F5F2] font-mono text-right truncate">
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="truncate">{biodata.no_whatsapp}</span>
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-[#30291A] text-[#D4AF37] border border-[#D4AF37]/30 text-[10px] font-semibold shrink-0">
                        Wajib diisi
                      </span>
                    )}
                  </div>
                  <div className="py-2 flex items-center justify-between gap-3">
                    <span className="text-[#8E8C84] shrink-0">No Wa Darurat</span>
                    <span className="text-[#F6F5F2] font-mono text-right truncate">{biodata?.telp_darurat || '—'}</span>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-3">
                    <span className="text-[#8E8C84] shrink-0">Hubungan dengan Kontak Darurat</span>
                    <span className="text-[#F6F5F2] font-medium text-right truncate">{biodata?.hubungan_darurat || '—'}</span>
                  </div>
                  <div className="py-2 flex items-start justify-between gap-3">
                    <span className="text-[#8E8C84] shrink-0">Alamat</span>
                    <span className="text-[#F6F5F2] font-medium text-right">{biodata?.alamat_sekarang || '—'}</span>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-3">
                    <span className="text-[#8E8C84] shrink-0">Bank &amp; No. Rekening</span>
                    <span className="text-[#F6F5F2] font-mono text-right truncate">
                      {biodata?.nama_bank || biodata?.nomor_rekening
                        ? `${biodata?.nama_bank || ''}${biodata?.nama_bank && biodata?.nomor_rekening ? ' · ' : ''}${biodata?.nomor_rekening || ''}`
                        : '—'}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-3">
                    <span className="text-[#8E8C84] shrink-0">Atas Nama</span>
                    <span className="text-[#F6F5F2] font-medium text-right truncate">{biodata?.nama_rekening || '—'}</span>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-3">
                    <span className="text-[#8E8C84] shrink-0">Tanggal Bergabung</span>
                    <span className="text-[#F6F5F2] font-medium text-right truncate">{biodata?.tanggal_bergabung || '—'}</span>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-3">
                    <span className="text-[#8E8C84] shrink-0">Foto KTP</span>
                    {biodata?.foto_ktp_url || biodata?.foto_ktp_raw_url ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                        <Check className="w-4 h-4" />
                        <span>Sudah</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-rose-400 font-semibold">
                        <X className="w-4 h-4" />
                        <span>Belum</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="bg-[#1E1E1E] rounded-[16px] overflow-hidden divide-y divide-[#292929]">
                {onOpenSopModal && (
                  <button type="button" data-tour="sop" onClick={onOpenSopModal} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#242424] cursor-pointer">
                    <span className="flex items-center gap-3">
                      <span className="bg-[#2C2922] p-2 rounded-[9px]"><BookOpen className="w-[18px] h-[18px] text-[#D4AF37]" /></span>
                      <span>
                        <span className="block text-[13px] font-semibold text-[#F6F5F2]">SOP &amp; Rules</span>
                        <span className="block text-[11px] text-[#A9A7A0]">SOP divisi &amp; peraturan umum</span>
                      </span>
                    </span>
                    <span className="text-[#8E8C84] text-base leading-none">›</span>
                  </button>
                )}
                <button type="button" onClick={toggleLite} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#242424] cursor-pointer">
                  <span className="flex items-center gap-3">
                    <span className="bg-[#2C2922] p-2 rounded-[9px]"><Zap className="w-[18px] h-[18px] text-[#D4AF37]" /></span>
                    <span className="text-[13px] font-semibold text-[#F6F5F2]">Mode Lite</span>
                  </span>
                  <span className={`px-2 py-1 rounded-[8px] text-[10px] font-bold ${liteMode ? 'bg-[#D4AF37] text-[#121212]' : 'bg-[#292929] text-[#A9A7A0]'}`}>
                    {liteMode ? 'ON' : 'OFF'}
                  </span>
                </button>
                <div className="w-full px-4 py-3.5 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-3 min-w-0">
                    <span className="bg-[#2C2922] p-2 rounded-[9px] shrink-0"><Bell className="w-[18px] h-[18px] text-[#D4AF37]" /></span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold text-[#F6F5F2]">Notifikasi HP</span>
                      <span className="block text-[11px] text-[#A9A7A0] truncate">
                        {pushPerm === 'granted'
                          ? 'Aktif di perangkat ini'
                          : pushPerm === 'denied'
                          ? 'Diblokir di pengaturan browser'
                          : pushPerm === 'unsupported'
                          ? 'Tidak didukung di browser ini'
                          : 'Belum aktif — agar info poin & tukar shift masuk'}
                      </span>
                    </span>
                  </span>
                  {pushPerm === 'granted' ? (
                    <span className="px-2 py-1 rounded-[8px] text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 shrink-0">
                      Aktif
                    </span>
                  ) : pushPerm === 'denied' ? (
                    <span className="px-2 py-1 rounded-[8px] text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/35 shrink-0">
                      Diblokir
                    </span>
                  ) : pushPerm !== 'unsupported' ? (
                    <button
                      type="button"
                      disabled={enablingPush}
                      onClick={handleEnablePush}
                      className="px-2.5 py-1.5 rounded-[9px] text-[10.5px] font-bold bg-[#D4AF37] hover:bg-[#E8C96A] text-[#121212] disabled:opacity-60 shrink-0 cursor-pointer"
                    >
                      {enablingPush ? '...' : 'Aktifkan'}
                    </button>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('HOME');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                    setTimeout(() => setShowTour(true), 120);
                  }}
                  className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[#242424] cursor-pointer"
                >
                  <span className="flex items-center gap-3">
                    <span className="bg-[#2C2922] p-2 rounded-[9px]"><HelpCircle className="w-[18px] h-[18px] text-[#D4AF37]" /></span>
                    <span className="text-[13px] font-semibold text-[#F6F5F2]">Panduan Portal</span>
                  </span>
                  <span className="text-[#8E8C84] text-base leading-none">›</span>
                </button>
                <button type="button" onClick={onLogout} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-rose-500/10 cursor-pointer">
                  <span className="flex items-center gap-3">
                    <span className="bg-[#2E1D1D] p-2 rounded-[9px]"><LogOut className="w-[18px] h-[18px] text-rose-400" /></span>
                    <span className="text-[13px] font-semibold text-rose-300">Keluar</span>
                  </span>
                  <span className="text-[#A9A7A0]">→</span>
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      <nav className="fixed bottom-0 inset-x-0 z-40 bg-[#171717] border-t border-[#292929] min-h-[84px] px-3 pt-2 pb-[max(12px,env(safe-area-inset-bottom))]">
        <div className="max-w-md lg:max-w-[980px] mx-auto flex items-center">
          {navItems.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setActiveTab(item.key);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="flex-1 min-h-[62px] flex flex-col items-center justify-center gap-1 cursor-pointer"
              >
                <span className={`relative px-[13px] py-[6px] rounded-[12px] flex items-center justify-center ${active ? 'bg-[#312A1B]' : ''}`}>
                  {React.createElement(item.Icon, {
                    className: `w-[20px] h-[20px] ${active ? 'text-[#D4AF37]' : 'text-[#A9A7A0]'}`
                  })}
                  {item.badge && <span className="absolute top-1 right-2 w-2 h-2 rounded-full bg-[#D4AF37]" />}
                </span>
                <span className={`text-[11px] leading-[14px] ${active ? 'font-semibold text-[#D4AF37]' : 'font-medium text-[#A9A7A0]'}`}>
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <StaffOnboardingTour
        staff={staff}
        isOpen={showTour}
        isLuckyCatServer={isLuckyCatServer(staff?.venue, staff?.division)}
        onSwitchTab={(tab) => setActiveTab(tab)}
        onFinish={() => setShowTour(false)}
      />

      <ProfilePhotoLightboxModal
        isOpen={photoLightboxOpen}
        onClose={() => setPhotoLightboxOpen(false)}
        staff={staff}
        onProfilePhotoUpdated={(url) => {
          onProfilePhotoUpdated?.(url);
          showNotice('Foto profil berhasil diperbarui.');
        }}
      />

      {biodataEditOpen && (
        <div className="fixed inset-0 z-[75] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setBiodataEditOpen(false)}>
          <form
            onSubmit={handleSaveBiodata}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[88vh] bg-[#1E1E1E] border border-[#292929] rounded-[20px] flex flex-col overflow-hidden shadow-2xl text-[#F6F5F2]"
          >
            <div className="px-5 py-4 border-b border-[#292929] flex items-center justify-between">
              <div>
                <h3 className="text-[15px] font-semibold text-[#F6F5F2]">Edit Detail Profil</h3>
                <p className="text-[11px] text-[#A9A7A0]">Perbarui data diri &amp; rekening kamu</p>
              </div>
              <button type="button" onClick={() => setBiodataEditOpen(false)} className="p-1.5 rounded-lg bg-[#292929] text-[#A9A7A0] hover:text-[#F6F5F2] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3 text-[12px]">
              <div>
                <label className="block text-[11px] text-[#A9A7A0] mb-1">Nama Lengkap</label>
                <input
                  type="text"
                  required
                  value={biodataForm.nama_lengkap}
                  onChange={(e) => setBiodataForm((p) => ({ ...p, nama_lengkap: e.target.value }))}
                  className="w-full px-3 py-2 rounded-[10px] bg-[#171717] border border-[#333333] text-[#F6F5F2]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#A9A7A0] mb-1">No. KTP / NIK</label>
                <input
                  type="text"
                  required
                  value={biodataForm.no_ktp}
                  onChange={(e) => setBiodataForm((p) => ({ ...p, no_ktp: e.target.value }))}
                  className="w-full px-3 py-2 rounded-[10px] bg-[#171717] border border-[#333333] text-[#F6F5F2] font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-[#A9A7A0] mb-1">No. WhatsApp Pribadi</label>
                  <input
                    type="tel"
                    placeholder="08xxxxxxxxxx"
                    value={biodataForm.no_whatsapp}
                    onChange={(e) => setBiodataForm((p) => ({ ...p, no_whatsapp: e.target.value }))}
                    className="w-full px-3 py-2 rounded-[10px] bg-[#171717] border border-[#333333] text-[#F6F5F2] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#A9A7A0] mb-1">No Wa Darurat</label>
                  <input
                    type="tel"
                    required
                    value={biodataForm.telp_darurat}
                    onChange={(e) => setBiodataForm((p) => ({ ...p, telp_darurat: e.target.value }))}
                    className="w-full px-3 py-2 rounded-[10px] bg-[#171717] border border-[#333333] text-[#F6F5F2] font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-[#A9A7A0] mb-1">Hubungan dengan Kontak Darurat</label>
                <input
                  type="text"
                  placeholder="Cth: Ibu / Kakak / Adek / Suami / Istri / Saudara / dll"
                  value={biodataForm.hubungan_darurat}
                  onChange={(e) => setBiodataForm((p) => ({ ...p, hubungan_darurat: e.target.value }))}
                  className="w-full px-3 py-2 rounded-[10px] bg-[#171717] border border-[#333333] text-[#F6F5F2]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#A9A7A0] mb-1">Alamat Domisili</label>
                <textarea
                  rows={2}
                  required
                  value={biodataForm.alamat_sekarang}
                  onChange={(e) => setBiodataForm((p) => ({ ...p, alamat_sekarang: e.target.value }))}
                  className="w-full px-3 py-2 rounded-[10px] bg-[#171717] border border-[#333333] text-[#F6F5F2]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-[#A9A7A0] mb-1">Nama Bank</label>
                  <input
                    type="text"
                    required
                    value={biodataForm.nama_bank}
                    onChange={(e) => setBiodataForm((p) => ({ ...p, nama_bank: e.target.value }))}
                    className="w-full px-3 py-2 rounded-[10px] bg-[#171717] border border-[#333333] text-[#F6F5F2]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#A9A7A0] mb-1">No. Rekening</label>
                  <input
                    type="text"
                    required
                    value={biodataForm.nomor_rekening}
                    onChange={(e) => setBiodataForm((p) => ({ ...p, nomor_rekening: e.target.value }))}
                    className="w-full px-3 py-2 rounded-[10px] bg-[#171717] border border-[#333333] text-[#F6F5F2] font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-[#A9A7A0] mb-1">Atas Nama Rekening</label>
                <input
                  type="text"
                  required
                  value={biodataForm.nama_rekening}
                  onChange={(e) => setBiodataForm((p) => ({ ...p, nama_rekening: e.target.value }))}
                  className="w-full px-3 py-2 rounded-[10px] bg-[#171717] border border-[#333333] text-[#F6F5F2]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-[#A9A7A0] mb-1">Tanggal Bergabung</label>
                  <input
                    type="date"
                    required
                    value={biodataForm.tanggal_bergabung}
                    onChange={(e) => setBiodataForm((p) => ({ ...p, tanggal_bergabung: e.target.value }))}
                    className="w-full px-3 py-2 rounded-[10px] bg-[#171717] border border-[#333333] text-[#F6F5F2]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#A9A7A0] mb-1">Outlet</label>
                  <select
                    value={biodataForm.outlet}
                    onChange={(e) => setBiodataForm((p) => ({ ...p, outlet: e.target.value }))}
                    className="w-full px-3 py-2 rounded-[10px] bg-[#171717] border border-[#333333] text-[#F6F5F2]"
                  >
                    <option value="LuckyCat">LuckyCat</option>
                    <option value="JP Karaoke">JP Karaoke</option>
                  </select>
                </div>
              </div>
              <div className="pt-1">
                <label className="block text-[11px] text-[#A9A7A0] mb-1.5">Foto KTP (Opsional Update)</label>
                <label className="w-full py-2.5 px-3 rounded-[10px] bg-[#171717] hover:bg-[#242424] border border-dashed border-[#D4AF37]/45 text-[#D4AF37] text-[12px] font-semibold flex items-center justify-center gap-2 cursor-pointer transition">
                  <Camera className="w-4 h-4" />
                  <span>{biodataForm.foto_ktp_base64 ? 'Foto KTP Baru Siap Disimpan' : biodataForm.foto_ktp_url ? 'Ganti Foto KTP (Sudah Ada)' : 'Upload / Foto KTP'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleKtpFileChange}
                    className="hidden"
                  />
                </label>
              </div>
              {biodataError && <p className="text-xs text-rose-400 font-medium text-center">{biodataError}</p>}
            </div>
            <div className="px-5 py-3.5 border-t border-[#292929] flex gap-2">
              <button type="button" onClick={() => setBiodataEditOpen(false)} className="flex-1 py-2.5 rounded-[12px] bg-[#292929] text-[#D7D3C9] text-[13px] font-semibold cursor-pointer">
                Batal
              </button>
              <button type="submit" disabled={savingBiodata} className="flex-1 py-2.5 rounded-[12px] bg-[#D4AF37] hover:bg-[#DFBD4F] disabled:opacity-50 text-[#121212] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                {savingBiodata ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                <span>{savingBiodata ? 'Menyimpan...' : 'Simpan'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
