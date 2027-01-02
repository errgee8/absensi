import React, { useEffect, useMemo, useState } from 'react';
import {
  LogOut,
  Calendar,
  QrCode,
  Megaphone,
  ShieldAlert,
  FileText,
  Clock,
  Trophy,
  Star,
  MessageSquare,
  BookOpen,
  Award,
  ChevronRight,
  Sun,
  Moon,
  Map as MapIcon,
  KeyRound,
  Home,
  User,
  Pencil,
  X,
  Compass,
  Wallet,
  Camera
} from 'lucide-react';
import ProfilePhotoLightboxModal from './ProfilePhotoLightboxModal';
import { getMyRoster, getBreakAuthCode, isLuckyCatServer, getStaffBiodata, saveStaffBiodata } from '../../utils/api';
import { getNotificationPermission, checkStaffPushStatus, subscribeStaffToPush } from '../../utils/pushNotifications';
import { getOperationalDateYMD } from '../../utils/time';
import LiveWitaClock from '../Common/LiveWitaClock';
import { showToast } from '../Common/Toast';
import StaffOnboardingTour from './StaffOnboardingTour';
import { CAMERA_ACTIONS, BREAK_STATUS, ROSTER_TABS, HISTORY_TABS } from '../../utils/appConstants';
import '../../styles/portalTheme.css';

function getStoredStaffTheme() {
  if (typeof window === 'undefined') return 'dark';
  return window.localStorage.getItem('rz_staff_theme') || 'dark';
}

function getInitials(name = '') {
  return String(name)
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'SP';
}

function formatBreakElapsed(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function formatWorkHoursShort(totalMins) {
  const m = Math.max(0, Math.round(Number(totalMins) || 0));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return `${h}j ${rem}m`;
}

function BreakCodeCard({ staffId }) {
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
    const timer = setInterval(loadCode, 60000);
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
      className="w-full p-4 rounded-[20px] flex items-center justify-between gap-3 text-left cursor-pointer transition hover:opacity-95 active:scale-[0.99]"
      style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
      title="Ketuk untuk cek kode terbaru"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0"
          style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}
        >
          <KeyRound className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div className="text-[12.5px] font-bold" style={{ color: 'var(--sp-ink)' }}>
            Kode Break (1x Pakai)
          </div>
          <div className="text-[11px] leading-snug" style={{ color: 'var(--sp-muted)' }}>
            Hangus setelah dipakai · ketuk untuk refresh
          </div>
        </div>
      </div>
      <div
        className="px-3 py-1.5 rounded-[12px] font-mono text-[19px] font-black tracking-[0.2em] shrink-0"
        style={{ background: 'var(--sp-soft)', border: '1px solid var(--sp-badge-border, var(--sp-border))', color: 'var(--sp-accent)' }}
      >
        {info.code}
      </div>
    </button>
  );
}

export default function KioskPortalNordic({
  staff,
  activeShift,
  hasApprovedEarlyLeaveToday,
  onSelectToilet,
  onOpenStaffLeaveModal,
  onOpenRosterModal,
  onOpenFloorPlan,
  onOpenShiftDetails,
  onOpenSopModal,
  myStation,
  onTriggerCamera,
  onLogout,
  leaveUpdateCount = 0,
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
  activeOvertime,
  onOpenOvertimeModal,
  onOpenKudosModal,
  onOpenSuggestionModal,
  onOpenPayslipModal,
  onOpenLeaderboard,
  onProfilePhotoUpdated
}) {
  const [theme, setTheme] = useState(getStoredStaffTheme);
  const [activeTab, setActiveTab] = useState('HOME');
  const [showTour, setShowTour] = useState(false);
  const [photoLightboxOpen, setPhotoLightboxOpen] = useState(false);
  const avatarUrl = staff?.profile_photo_url || staff?.photo_url || null;
  const [todayRosterEntry, setTodayRosterEntry] = useState(null);
  const [now, setNow] = useState(() => new Date());

  const [biodata, setBiodata] = useState(null);
  const [biodataLoading, setBiodataLoading] = useState(false);
  const [pushChecking, setPushChecking] = useState(true);
  const [pushSubscribed, setPushSubscribed] = useState(true);
  const [enablingPush, setEnablingPush] = useState(false);
  const [pushSharedNote, setPushSharedNote] = useState('');
  const [geoAccuracy, setGeoAccuracy] = useState(null);
  const [geoStatus, setGeoStatus] = useState('idle'); // 'idle' | 'checking' | 'ok' | 'imprecise' | 'denied'
  const [geoHelpOpen, setGeoHelpOpen] = useState(false);
  const [biodataEditOpen, setBiodataEditOpen] = useState(false);
  const [savingBiodata, setSavingBiodata] = useState(false);
  const [biodataForm, setBiodataForm] = useState({
    nama_lengkap: '',
    no_ktp: '',
    no_whatsapp: '',
    alamat_sekarang: '',
    telp_darurat: '',
    hubungan_darurat: '',
    nama_bank: '',
    nomor_rekening: '',
    nama_rekening: '',
    tanggal_bergabung: ''
  });

  useEffect(() => {
    document.body.classList.add('sp-nordic-active');
    document.body.setAttribute('data-sp-theme', theme);
    return () => {
      document.body.classList.remove('sp-nordic-active');
      document.body.removeAttribute('data-sp-theme');
    };
  }, [theme]);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try {
      window.localStorage.setItem('rz_staff_theme', next);
    } catch {}
  };

  useEffect(() => {
    if (!staff?.id) return;
    let alive = true;
    const todayYmd = getOperationalDateYMD();
    getMyRoster(staff.id)
      .then((res) => {
        if (!alive) return;
        const entry = (res?.entries || []).find((e) => e.date === todayYmd) || null;
        setTodayRosterEntry(entry ? { ...entry, date: todayYmd } : null);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [staff?.id]);

  useEffect(() => {
    if (!staff?.id) return;
    let alive = true;
    setBiodataLoading(true);
    getStaffBiodata(staff.id)
      .then((res) => {
        if (!alive) return;
        const b = res?.biodata || res?.data || (res && typeof res === 'object' && res.nama_lengkap ? res : null);
        setBiodata(b);
      })
      .catch(() => {})
      .finally(() => { if (alive) setBiodataLoading(false); });
    return () => { alive = false; };
  }, [staff?.id]);

  useEffect(() => {
    let alive = true;
    const staffId = staff?.id || staff?.legacy_code;
    const staffUuid = staff?.uuid || staff?.id;
    if (!staffId) {
      setPushChecking(false);
      return;
    }
    setPushChecking(true);
    setPushSharedNote('');
    checkStaffPushStatus(staffId, staffUuid)
      .then((res) => {
        if (!alive) return;
        const perm = getNotificationPermission();
        setPushSubscribed(Boolean(res?.subscribed) && perm === 'granted');
      })
      .catch(() => {
        if (alive) setPushSubscribed(false);
      })
      .finally(() => {
        if (alive) setPushChecking(false);
      });
    return () => { alive = false; };
  }, [staff?.id, staff?.uuid, staff?.legacy_code]);

  const requestPreciseLocation = (isManual = false) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    setGeoStatus('checking');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const acc = Math.round(pos?.coords?.accuracy || 0);
        setGeoAccuracy(acc);
        if (acc >= 500) {
          setGeoStatus('imprecise');
          if (isManual) {
            showToast(`Lokasi masih perkiraan (±${acc}m). Aktifkan Lokasi Akurat di pengaturan HP.`, 'error');
          }
        } else {
          setGeoStatus('ok');
          setGeoHelpOpen(false);
          if (isManual) {
            showToast(`Lokasi akurat aktif (±${acc}m)!`, 'success');
          }
        }
      },
      (err) => {
        if (err?.code === 1) {
          setGeoStatus('denied');
          if (isManual) showToast('Izin lokasi ditolak. Aktifkan di pengaturan situs browser / HP.', 'error');
        } else {
          setGeoStatus('idle');
          if (isManual) showToast('Gagal membaca lokasi HP. Coba lagi.', 'error');
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 }
    );
  };

  useEffect(() => {
    requestPreciseLocation(false);
  }, [staff?.id]);

  const handleEnablePush = async () => {
    if (enablingPush || !staff?.id) return;
    setEnablingPush(true);
    setPushSharedNote('');
    try {
      const res = await subscribeStaffToPush(staff.id);
      if (res?.alreadyOwnedByOther) {
        setPushSharedNote(res.message || 'HP ini sudah terdaftar atas nama pemilik pertama — tidak ditimpa.');
        showToast(res.message || 'Notifikasi tetap terikat ke pemilik pertama HP ini.', 'info');
      } else {
        setPushSubscribed(true);
        showToast('Push notification berhasil diaktifkan di HP ini!', 'success');
      }
    } catch (err) {
      showToast(err?.message || 'Gagal mengaktifkan push notification.', 'error');
    } finally {
      setEnablingPush(false);
    }
  };

  const openBiodataEdit = () => {
    setBiodataForm({
      nama_lengkap: biodata?.nama_lengkap || staff?.name || '',
      no_ktp: biodata?.no_ktp || '',
      no_whatsapp: biodata?.no_whatsapp || '',
      alamat_sekarang: biodata?.alamat_sekarang || '',
      telp_darurat: biodata?.telp_darurat || '',
      hubungan_darurat: biodata?.hubungan_darurat || '',
      nama_bank: biodata?.nama_bank || '',
      nomor_rekening: biodata?.nomor_rekening || '',
      nama_rekening: biodata?.nama_rekening || '',
      tanggal_bergabung: biodata?.tanggal_bergabung || ''
    });
    setBiodataEditOpen(true);
  };

  const handleSaveBiodata = async (e) => {
    e.preventDefault();
    if (!staff?.id) return;
    setSavingBiodata(true);
    try {
      const payload = {
        ...biodataForm,
        outlet: biodata?.outlet || staff?.venue || 'LuckyCat',
        foto_ktp_url: biodata?.foto_ktp_url || ''
      };
      const res = await saveStaffBiodata(staff.id, payload);
      setBiodata(res?.biodata || { ...biodata, ...payload });
      setBiodataEditOpen(false);
      showToast('Data profil berhasil diperbarui.', 'success');
    } catch (err) {
      showToast(err?.message || 'Gagal menyimpan data profil.', 'error');
    } finally {
      setSavingBiodata(false);
    }
  };

  const breakStatus = String(activeShift?.break_status || BREAK_STATUS.NONE).toUpperCase();
  const hasTakenBreak = Boolean(
    activeShift && (
      (activeShift.break_count >= 1) ||
      breakStatus === BREAK_STATUS.COMPLETED ||
      Boolean(activeShift.break_end_at || activeShift.break_end_time)
    )
  );
  const isOnBreak = Boolean(
    activeShift && !hasTakenBreak && (
      breakStatus === BREAK_STATUS.ON_BREAK ||
      activeShift.status === BREAK_STATUS.ON_BREAK ||
      Boolean(activeShift.break_start_at || activeShift.break_start_time)
    )
  );
  const isOnDuty = Boolean(
    activeShift && !activeShift.checkout_time && !activeShift.check_out_time && !activeShift.actual_checkout_at && !isOnBreak
  );

  useEffect(() => {
    const ms = isOnBreak ? 1000 : 30000;
    const id = setInterval(() => {
      if (!document.hidden) setNow(new Date());
    }, ms);
    return () => clearInterval(id);
  }, [isOnBreak]);

  const breakStartedRaw = activeShift?.break_start_time || activeShift?.break_start_at;
  const breakElapsedSec = useMemo(() => {
    if (!isOnBreak || !breakStartedRaw) return 0;
    return Math.max(0, Math.floor((now.getTime() - new Date(breakStartedRaw).getTime()) / 1000));
  }, [isOnBreak, breakStartedRaw, now]);

  const normVenue = String(staff?.venue || '').toLowerCase();
  const isLuckyCat = normVenue.includes('lucky');
  const isRosterOff = Boolean(
    todayRosterEntry?.isOff || String(todayRosterEntry?.label || '').toUpperCase() === 'OFF'
  );
  const rosterLeaveLabel =
    todayRosterEntry?.leaveType ||
    (['CUTI', 'IZIN', 'SAKIT', 'ALPHA'].includes(String(todayRosterEntry?.label || '').toUpperCase())
      ? String(todayRosterEntry.label).toUpperCase()
      : '');
  const detectedShift = staff?.detectedShift || null;
  const shiftStartLabel = todayRosterEntry?.startTime || detectedShift?.start_time || staff?.shift_start || '10:00';
  const shiftEndLabel = todayRosterEntry?.endTime || detectedShift?.end_time || staff?.shift_end || '19:00';
  const shiftTypeLabel = isRosterOff
    ? 'OFF (Libur)'
    : rosterLeaveLabel
      ? rosterLeaveLabel
      : todayRosterEntry?.isSplit
        ? 'SPLIT Shift'
        : todayRosterEntry?.label || detectedShift?.name || 'Regular Shift';
  const rawFloor = todayRosterEntry?.floor || myStation?.floor || activeShift?.floor || '';
  const floorLabel = rawFloor
    ? String(rawFloor).toLowerCase().replace(/\s+/g, '') === 'lt1'
      ? 'Lt. 1'
      : String(rawFloor).toLowerCase().replace(/\s+/g, '') === 'lt3'
        ? 'Lt. 3'
        : String(rawFloor)
    : '-';
  const stationLabel = (() => {
    const rName =
      myStation?.stationName ||
      myStation?.label ||
      todayRosterEntry?.stationName ||
      todayRosterEntry?.stationLabel ||
      '';
    if (rName) return rName;
    if (todayRosterEntry?.stationNumber) return `Station ${todayRosterEntry.stationNumber}`;
    if (todayRosterEntry?.stationId) {
      const m = String(todayRosterEntry.stationId).match(/\d+/);
      return m ? `Station ${m[0]}` : String(todayRosterEntry.stationId);
    }
    return '-';
  })();
  const piketLabel = todayRosterEntry?.piket || todayRosterEntry?.note || myStation?.note || '-';
  const divisionLabel = `${staff?.venue || '-'} · ${staff?.division || staff?.role || 'Staff'}`;

  const isMinimalMgmtAttendance =
    ['JP-MAN-5613695', 'JP-ASS-1907860', 'JP-ASS-2071819'].includes(String(staff?.legacy_code || staff?.id || '').toUpperCase()) ||
    String(staff?.division || '').trim().toLowerCase() === 'management';
  const shiftAllowsBreak = !isMinimalMgmtAttendance && (isLuckyCat || staff?.allows_break === 1 || activeShift?.allows_break === 1);
  const canStartBreak = !isMinimalMgmtAttendance && isOnDuty && !hasTakenBreak && shiftAllowsBreak;
  const mgmtStats = {
    workDays: Number(staff?.monthlyStats?.workDays ?? 0),
    totalWorkMinutes: Number(staff?.monthlyStats?.totalWorkMinutes ?? 0),
    absentDays: Number(staff?.monthlyStats?.absentDays ?? 0),
    daysElapsed: Number(staff?.monthlyStats?.daysElapsed ?? 0),
    monthKey: String(staff?.monthlyStats?.monthKey || '')
  };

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

  const totalAlerts = pendingPointsCount + pendingPeerSwaps.length + unreadAnnouncementsCount + leaveUpdateCount;
  const handleNoticeClick = () => {
    if (pendingPointsCount > 0 && onOpenPendingPoints) onOpenPendingPoints();
    else if (pendingPeerSwaps.length > 0 && onOpenRosterModal) onOpenRosterModal(ROSTER_TABS.SWAP_INCOMING);
    else if (unreadAnnouncementsCount > 0 && onOpenAnnouncements) onOpenAnnouncements();
    else if (leaveUpdateCount > 0 && onOpenStaffLeaveModal) onOpenStaffLeaveModal();
  };

  const heroStatus = isOnBreak
    ? {
        label: `Sedang Istirahat · ${formatBreakElapsed(breakElapsedSec)}`,
        dot: breakElapsedSec > 3600 ? '#eb7663' : '#fbbf24'
      }
    : isOnDuty
      ? { label: 'On Duty', dot: '#6ea3ff' }
      : isRosterOff
        ? { label: 'Off Day', dot: '#94a3b8' }
        : rosterLeaveLabel
          ? { label: rosterLeaveLabel, dot: '#f3a194' }
          : { label: 'Off Duty', dot: '#94a3b8' };

  const noticeSummaryParts = [];
  if (pendingPointsCount > 0) noticeSummaryParts.push(`${pendingPointsCount} poin`);
  if (pendingPeerSwaps.length > 0) noticeSummaryParts.push(`${pendingPeerSwaps.length} tukar shift`);
  if (unreadAnnouncementsCount > 0) noticeSummaryParts.push(`${unreadAnnouncementsCount} pengumuman`);
  if (leaveUpdateCount > 0) noticeSummaryParts.push(`${leaveUpdateCount} update izin`);

  const todayDisplay = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Makassar',
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      }).format(now);
    } catch {
      return '';
    }
  }, [now]);

  const showFloorPlanTile = Boolean(onOpenFloorPlan && isLuckyCatServer(staff?.venue, staff?.division));

  const biodataRows = [
    { label: 'Nama Lengkap', val: biodata?.nama_lengkap || staff?.name || '-' },
    { label: 'NIK / No. KTP', val: biodata?.no_ktp || '-' },
    { label: 'No. WhatsApp', val: biodata?.no_whatsapp || '-' },
    { label: 'Alamat Sekarang', val: biodata?.alamat_sekarang || '-' },
    { label: 'No Wa Darurat', val: biodata?.telp_darurat || '-' },
    { label: 'Hubungan dengan Kontak Darurat', val: biodata?.hubungan_darurat || '-' },
    { label: 'Bank & Rekening', val: biodata?.nomor_rekening ? `${biodata?.nama_bank || ''} ${biodata.nomor_rekening}`.trim() : '-' },
    { label: 'Atas Nama Rekening', val: biodata?.nama_rekening || '-' },
    { label: 'Tanggal Bergabung', val: biodata?.tanggal_bergabung || '-' }
  ];

  const requiredBiodataFields = [
    ['nama_lengkap', 'Nama Lengkap'],
    ['no_ktp', 'NIK / No. KTP'],
    ['no_whatsapp', 'No. WA Pribadi'],
    ['alamat_sekarang', 'Alamat'],
    ['telp_darurat', 'No. WA Darurat'],
    ['hubungan_darurat', 'Hubungan Darurat'],
    ['nama_bank', 'Nama Bank'],
    ['nomor_rekening', 'No. Rekening'],
    ['nama_rekening', 'Atas Nama Rekening'],
    ['tanggal_bergabung', 'Tgl Bergabung'],
    ['foto_ktp_url', 'Foto KTP']
  ];
  const missingBioLabels = requiredBiodataFields
    .filter(([k]) => !String(biodata?.[k] || '').trim())
    .map(([, lbl]) => lbl);
  const bioCompletionPct = Math.round(
    ((requiredBiodataFields.length - missingBioLabels.length) / requiredBiodataFields.length) * 100
  );
  const showBioWarning = !biodataLoading && missingBioLabels.length > 0;

  return (
    <div
      className="sp-nb relative min-h-screen flex flex-col items-center"
      data-theme={theme}
      style={{ fontFamily: 'var(--sp-font-sans)', color: 'var(--sp-ink)' }}
    >
      <div aria-hidden="true" className="sp-login-backdrop pointer-events-none fixed inset-0 z-0" />

      <div className="relative z-10 w-full max-w-[460px] md:max-w-[820px] lg:max-w-[1080px] flex-1 flex flex-col px-4 sm:px-6 lg:px-8 pt-5 pb-28 md:pb-12 gap-4 lg:gap-5">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setPhotoLightboxOpen(true)}
              title="Lihat / Ganti Foto Profil"
              className="relative shrink-0 cursor-pointer"
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={staff?.name || 'Staf'}
                  className="w-11 h-11 rounded-[14px] object-cover"
                  style={{ border: '1px solid var(--sp-border)' }}
                />
              ) : (
                <div
                  className="w-11 h-11 rounded-[14px] flex items-center justify-center font-bold text-sm text-white"
                  style={{ background: 'linear-gradient(135deg, #4f739e 0%, #243b5a 100%)' }}
                >
                  {getInitials(staff?.name)}
                </div>
              )}
              <span
                className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full flex items-center justify-center text-white"
                style={{ background: '#2563eb', border: '1.5px solid var(--sp-surface)' }}
              >
                <Camera className="w-2.5 h-2.5" />
              </span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="text-[16px] font-bold tracking-[-0.02em] truncate" style={{ color: 'var(--sp-ink)' }}>
                  Halo, {staff?.name || 'Staf'}
                </div>
                {Boolean(staff?.is_captain) && (
                  <span
                    className="px-2 py-0.5 rounded-full font-mono text-[9.5px] font-bold uppercase tracking-[0.06em] shrink-0"
                    style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)', border: '1px solid var(--sp-border)' }}
                  >
                    Captain
                  </span>
                )}
              </div>
              <div className="text-[11.5px] truncate" style={{ color: 'var(--sp-muted)' }}>
                {divisionLabel}
              </div>
            </div>
          </div>

          <div
            className="hidden md:inline-flex items-center p-1 rounded-full gap-1"
            style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
          >
            {(isMinimalMgmtAttendance
              ? [
                  { id: 'HOME', label: 'Home', Icon: Home, dot: false },
                  { id: 'PROFILE', label: 'Profil', Icon: User, dot: false }
                ]
              : [
                  { id: 'HOME', label: 'Home', Icon: Home, dot: pendingPointsCount > 0 || pendingPeerSwaps.length > 0 },
                  { id: 'ACTIVITY', label: 'Aktivitas', Icon: Clock, dot: Boolean(activeOvertime) || leaveUpdateCount > 0 },
                  { id: 'PROFILE', label: 'Profil', Icon: User, dot: false }
                ]
            ).map((t) => {
              const isAct = activeTab === t.id;
              return (
                <button
                  key={`top-${t.id}`}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className="py-1.5 px-4 rounded-full text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                  style={isAct
                    ? { background: 'var(--sp-ink)', color: 'var(--sp-bg)' }
                    : { background: 'transparent', color: 'var(--sp-muted)' }}
                >
                  <t.Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                  {t.dot && !isAct && (
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: '#2563eb' }} />
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Ganti tema"
              title="Ganti tema"
              className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition hover:opacity-85"
              style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)', color: 'var(--sp-muted)' }}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Keluar"
              title="Keluar"
              className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition hover:opacity-85"
              style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)', color: 'var(--sp-muted)' }}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {activeTab === 'HOME' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 lg:gap-6 items-start">
            <div className="lg:col-span-5 flex flex-col gap-3.5">
            <div className="flex items-end justify-between gap-2 px-1 pt-0.5">
              <div>
                <div
                  className="font-mono text-[32px] sm:text-[36px] font-semibold leading-none tracking-[-0.03em] tabular-nums"
                  style={{ color: 'var(--sp-accent)' }}
                >
                  <LiveWitaClock separator="." suffixClassName="text-[12px] font-medium tracking-[0.08em] ml-1.5 text-[var(--sp-muted)]" />
                </div>
                <div className="text-[12px] font-medium mt-1" style={{ color: 'var(--sp-muted)' }}>
                  {todayDisplay}
                </div>
              </div>
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0"
                style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)', color: 'var(--sp-ink)' }}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: heroStatus.dot }} />
                <span>{heroStatus.label}</span>
              </span>
            </div>

            {!isMinimalMgmtAttendance && totalAlerts > 0 && (
              <button
                type="button"
                onClick={handleNoticeClick}
                className="w-full flex items-center justify-between gap-2.5 px-3.5 py-3 rounded-[16px] text-left text-[12.5px] font-semibold cursor-pointer transition hover:opacity-95"
                style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)', color: 'var(--sp-ink)' }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="inline-flex items-center justify-center rounded-full font-mono text-[10.5px] font-bold text-white shrink-0"
                    style={{ minWidth: '20px', height: '20px', padding: '0 6px', background: '#2563eb' }}
                  >
                    {totalAlerts}
                  </span>
                  <span className="truncate">Perlu dicek: {noticeSummaryParts.join(' · ')}</span>
                </div>
                <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--sp-muted)' }} />
              </button>
            )}

            {!isMinimalMgmtAttendance && (geoStatus === 'imprecise' || geoStatus === 'denied') && (
              <div
                className="w-full rounded-[18px] p-3.5 space-y-2"
                style={{
                  background: 'rgba(235, 118, 99, 0.14)',
                  border: '1.5px solid #eb7663',
                  boxShadow: '0 8px 24px rgba(235, 118, 99, 0.16)'
                }}
              >
                <button
                  type="button"
                  onClick={() => setGeoHelpOpen((v) => !v)}
                  className="w-full flex items-start justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" style={{ color: '#eb7663' }} />
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[12.5px] font-bold leading-snug" style={{ color: '#eb7663' }}>
                        {geoStatus === 'denied'
                          ? 'Akses Lokasi Diblokir!'
                          : `Lokasi Perkiraan Aktif (±${geoAccuracy}m)`}
                      </div>
                      <div className="text-[11px] leading-snug" style={{ color: 'var(--sp-ink)' }}>
                        {geoStatus === 'denied'
                          ? 'Izinkan lokasi akurat agar absen masuk tidak ter-flag di luar geofence.'
                          : 'HP masih memakai Lokasi Perkiraan (bukan Precise). Aktifkan Lokasi Akurat agar jarak tidak terbaca 1–5 km.'}
                      </div>
                    </div>
                  </div>
                  <ChevronRight
                    className={`w-4 h-4 shrink-0 mt-0.5 transition ${geoHelpOpen ? 'rotate-90' : ''}`}
                    style={{ color: '#eb7663' }}
                  />
                </button>

                {geoHelpOpen && (
                  <div
                    className="text-[11px] leading-relaxed rounded-xl p-2.5 space-y-1"
                    style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)', color: 'var(--sp-ink)' }}
                  >
                    <div><strong>Android:</strong> Pengaturan &rarr; Aplikasi &rarr; Chrome / Staff Portal &rarr; Izin &rarr; Lokasi &rarr; aktifkan <strong>Gunakan lokasi akurat</strong>.</div>
                    <div><strong>iPhone:</strong> Settings &rarr; Privacy &amp; Security &rarr; Location Services &rarr; Safari / App &rarr; nyalakan <strong>Precise Location</strong>.</div>
                  </div>
                )}

                <button
                  type="button"
                  disabled={geoStatus === 'checking'}
                  onClick={() => requestPreciseLocation(true)}
                  className="w-full py-2 px-3 rounded-xl text-[12px] font-bold text-white cursor-pointer transition disabled:opacity-60 hover:opacity-90"
                  style={{ background: '#dc2626' }}
                >
                  {geoStatus === 'checking' ? 'Memeriksa Lokasi...' : 'Minta Ulang Izin Lokasi'}
                </button>
              </div>
            )}

            {!isMinimalMgmtAttendance && !pushChecking && !pushSubscribed && (
              <div
                className="w-full rounded-[18px] p-3.5 space-y-2.5 animate-pulse"
                style={{
                  animationDuration: '3.2s',
                  background: 'rgba(235, 118, 99, 0.14)',
                  border: '1.5px solid #eb7663',
                  boxShadow: '0 8px 24px rgba(235, 118, 99, 0.18)'
                }}
              >
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" style={{ color: '#eb7663' }} />
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-[12.5px] font-bold leading-snug" style={{ color: '#eb7663' }}>
                      Push Notification Belum Aktif!
                    </div>
                    <div className="text-[11px] leading-snug" style={{ color: 'var(--sp-ink)' }}>
                      Aktifkan notifikasi HP agar pengumuman penting, izin, dan jadwal tidak terlewat.
                      {getNotificationPermission() === 'denied' ? ' Izin sedang diblokir di pengaturan browser.' : ''}
                    </div>
                    {pushSharedNote && (
                      <div className="text-[10.5px] font-semibold pt-0.5" style={{ color: 'var(--sp-muted)' }}>
                        {pushSharedNote}
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={enablingPush}
                  onClick={handleEnablePush}
                  className="w-full py-2.5 px-3 rounded-xl text-[12px] font-bold text-white cursor-pointer transition disabled:opacity-60 hover:opacity-90"
                  style={{ background: '#dc2626' }}
                >
                  {enablingPush ? 'Mengaktifkan...' : 'Enable Push Notification'}
                </button>
              </div>
            )}

            {!isMinimalMgmtAttendance && showBioWarning && (
              <div
                className="w-full rounded-[18px] p-4 space-y-3"
                style={{
                  background: 'rgba(220, 38, 38, 0.14)',
                  border: '2px solid rgba(239, 68, 68, 0.85)',
                  boxShadow: '0 8px 28px rgba(220, 38, 38, 0.22)'
                }}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full animate-pulse" style={{ background: 'rgba(220, 38, 38, 0.25)', color: '#fca5a5' }}>
                      <ShieldAlert className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[13px] font-extrabold leading-snug text-white">
                        WAJIB: Lengkapi Data Diri ({bioCompletionPct}%)
                      </div>
                      <div className="text-[11px] leading-snug" style={{ color: 'rgba(248, 250, 252, 0.9)' }}>
                        Data diri Anda belum lengkap. Mohon isi 100% sebelum <strong>31 Desember 2026</strong>.
                      </div>
                    </div>
                  </div>
                  <span
                    className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide animate-pulse"
                    style={{ background: '#dc2626', color: '#ffffff' }}
                  >
                    Batas 31 Des
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="w-full h-2 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.14)' }}>
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${Math.max(4, bioCompletionPct)}%`, background: '#ef4444' }}
                    />
                  </div>
                  <div className="text-[11px] leading-snug" style={{ color: '#fecaca' }}>
                    <strong>Belum diisi:</strong> {missingBioLabels.slice(0, 5).join(', ')}{missingBioLabels.length > 5 ? ` (+${missingBioLabels.length - 5} lainnya)` : ''}.
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('PROFILE');
                    openBiodataEdit();
                  }}
                  className="w-full py-2.5 px-3 rounded-xl text-[12px] font-bold text-white cursor-pointer transition hover:opacity-90 flex items-center justify-center gap-1.5"
                  style={{ background: '#dc2626' }}
                >
                  Lengkapi Data Diri Sekarang
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            <section
              data-tour="shift-details"
              className="rounded-[26px] p-5 flex flex-col gap-3.5"
              style={{
                background: 'linear-gradient(145deg, #274166 0%, #162336 100%)',
                border: '1px solid rgba(127, 167, 214, 0.28)',
                boxShadow: '0 14px 36px rgba(20, 40, 72, 0.28)',
                color: '#f1f5f9'
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'rgba(226,236,250,0.7)' }}>
                    {isMinimalMgmtAttendance ? 'Absensi Management' : 'Jadwal Shift Hari Ini'}
                  </div>
                  <div className="text-[28px] font-bold tracking-[-0.03em] leading-tight mt-0.5" style={{ color: '#ffffff' }}>
                    {isMinimalMgmtAttendance
                      ? '9 Jam Fleksibel'
                      : (isRosterOff ? 'OFF' : `${shiftStartLabel} – ${shiftEndLabel}`)}
                  </div>
                </div>
                <span
                  className="px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0"
                  style={{ background: 'rgba(255,255,255,0.14)', color: '#ffffff' }}
                >
                  {isMinimalMgmtAttendance ? 'Tanpa Istirahat' : shiftTypeLabel}
                </span>
              </div>

              {!isMinimalMgmtAttendance && (
              <div className="grid grid-cols-2 gap-2">
                {[
                  { k: 'Divisi', v: staff?.division || staff?.role || '-' },
                  { k: 'Lantai', v: floorLabel },
                  { k: 'Station', v: stationLabel },
                  { k: 'Piket', v: piketLabel }
                ].map((info) => (
                  <div
                    key={info.k}
                    className="rounded-[13px] px-3 py-2"
                    style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.10)' }}
                  >
                    <div className="font-mono text-[9.5px] uppercase tracking-[0.06em]" style={{ color: 'rgba(226,236,250,0.65)' }}>
                      {info.k}
                    </div>
                    <div className="text-[12.5px] font-semibold truncate mt-0.5" style={{ color: '#ffffff' }}>
                      {info.v}
                    </div>
                  </div>
                ))}
              </div>
              )}

              {hasApprovedEarlyLeaveToday && (
                <div className="text-[11px] font-semibold px-3 py-1.5 rounded-[10px]" style={{ background: 'rgba(140,224,173,0.16)', color: '#8ce0ad' }}>
                  Pulang awal hari ini sudah disetujui
                </div>
              )}

              <div data-tour="absen" className="grid grid-cols-2 gap-2.5 pt-0.5">
                {isOnBreak ? (
                  <>
                    <div
                      className="col-span-2 px-3 py-2 rounded-[12px] text-[11.5px] leading-snug text-center font-medium"
                      style={{ background: 'rgba(251, 191, 36, 0.14)', color: '#fde68a', border: '1px solid rgba(251, 191, 36, 0.28)' }}
                    >
                      Istirahat sudah tercatat dimulai. Tekan tombol di bawah <strong>hanya saat sudah kembali kerja</strong>.
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (breakElapsedSec < 300) {
                          const mins = Math.floor(breakElapsedSec / 60);
                          const secs = breakElapsedSec % 60;
                          const ok = window.confirm(
                            `Istirahat Anda baru berjalan ${mins} menit ${secs} detik.\n\nJika Anda baru saja mulai istirahat, tekan BATAL.\n\nYakin ingin MENGAKHIRI istirahat dan kembali kerja sekarang?`
                          );
                          if (!ok) return;
                        }
                        onTriggerCamera?.(CAMERA_ACTIONS.BREAK_END);
                      }}
                      className="col-span-2 py-3 rounded-[15px] text-[13px] font-bold cursor-pointer active:scale-[0.98] transition flex flex-col items-center justify-center gap-0.5"
                      style={{ background: '#ffffff', color: '#162e4d', border: 'none' }}
                    >
                      <span>Akhiri Istirahat (Kembali Kerja)</span>
                      <span className="text-[10.5px] font-medium opacity-75">
                        Durasi berjalan: {formatBreakElapsed(breakElapsedSec)}
                        {breakElapsedSec > 3600 ? ' (melewati 60 mnt)' : breakElapsedSec < 300 ? ' · baru dimulai' : ''}
                      </span>
                    </button>
                  </>
                ) : isOnDuty ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onTriggerCamera?.(CAMERA_ACTIONS.CHECKOUT)}
                      className={`${isMinimalMgmtAttendance ? 'col-span-2 py-3.5 text-[14px]' : 'py-3 text-[13px]'} rounded-[15px] font-bold cursor-pointer active:scale-[0.98] transition`}
                      style={{ background: '#ffffff', color: '#162e4d', border: 'none' }}
                    >
                      Check-Out
                    </button>
                    {!isMinimalMgmtAttendance && (canStartBreak ? (
                      <button
                        type="button"
                        onClick={() => onTriggerCamera?.(CAMERA_ACTIONS.BREAK_START)}
                        className="py-3 rounded-[15px] text-[13px] font-semibold cursor-pointer active:scale-[0.98] transition"
                        style={{ background: 'rgba(255,255,255,0.12)', color: '#ffffff', border: '1px solid rgba(255,255,255,0.24)' }}
                      >
                        Mulai Istirahat
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenShiftDetails?.()}
                        className="py-3 rounded-[15px] text-[13px] font-semibold cursor-pointer active:scale-[0.98] transition"
                        style={{ background: 'rgba(255,255,255,0.12)', color: '#ffffff', border: '1px solid rgba(255,255,255,0.24)' }}
                      >
                        Detail Shift
                      </button>
                    ))}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onTriggerCamera?.(CAMERA_ACTIONS.CHECKIN, detectedShift || {
                        shift_name: isMinimalMgmtAttendance ? 'Shift Fleksibel 9 Jam (Tanpa Istirahat)' : shiftTypeLabel,
                        start_time: isMinimalMgmtAttendance ? 'FLEXIBLE' : shiftStartLabel,
                        end_time: isMinimalMgmtAttendance ? 'FLEXIBLE (9 Jam)' : shiftEndLabel
                      })}
                      className={`${isMinimalMgmtAttendance ? 'col-span-2 py-3.5 text-[14px]' : 'py-3 text-[13px]'} rounded-[15px] font-bold cursor-pointer active:scale-[0.98] transition`}
                      style={{ background: '#ffffff', color: '#162e4d', border: 'none' }}
                    >
                      Check-In
                    </button>
                    {!isMinimalMgmtAttendance && (
                      <button
                        type="button"
                        onClick={() => onOpenShiftDetails?.()}
                        className="py-3 rounded-[15px] text-[13px] font-semibold cursor-pointer active:scale-[0.98] transition"
                        style={{ background: 'rgba(255,255,255,0.12)', color: '#ffffff', border: '1px solid rgba(255,255,255,0.24)' }}
                      >
                        Detail Shift
                      </button>
                    )}
                  </>
                )}
              </div>

              {!isMinimalMgmtAttendance && showFloorPlanTile && (
                <button
                  type="button"
                  onClick={onOpenFloorPlan}
                  className="w-full py-2.5 px-3.5 rounded-[13px] flex items-center justify-center gap-2 text-[12.5px] font-semibold cursor-pointer active:scale-[0.98] transition"
                  style={{ background: 'rgba(255,255,255,0.10)', color: '#ffffff', border: '1px solid rgba(255,255,255,0.18)' }}
                >
                  <MapIcon className="w-3.5 h-3.5" />
                  <span>Denah Saya{stationLabel !== '-' ? ` · ${stationLabel}` : ''}</span>
                </button>
              )}

              {isMinimalMgmtAttendance ? (
                <div
                  className="w-full pt-2.5 flex items-center justify-between text-[11.5px]"
                  style={{ borderTop: '1px solid rgba(255,255,255,0.12)', color: 'rgba(226,236,250,0.82)' }}
                >
                  <span>9 jam fleksibel · Tanpa istirahat · Bebas geofence</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpenShiftDetails?.()}
                  className="w-full pt-2.5 flex items-center justify-between text-[11.5px] cursor-pointer"
                  style={{ borderTop: '1px solid rgba(255,255,255,0.12)', color: 'rgba(226,236,250,0.8)', background: 'transparent' }}
                >
                  <span>{isLuckyCat ? 'Grace 10 menit · Break tersedia' : 'Grace 10 menit · JP No-Break'}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </section>
            </div>

            {isMinimalMgmtAttendance ? (
              <div className="lg:col-span-7 flex flex-col gap-3.5">
                <div className="rounded-[24px] p-5 space-y-4" style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[14.5px] font-bold" style={{ color: 'var(--sp-ink)' }}>
                        Rekap Absensi Bulan Ini
                      </div>
                      <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--sp-muted)' }}>
                        Periode {mgmtStats.monthKey || '-'} · {mgmtStats.daysElapsed} hari berjalan
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="rounded-[18px] p-3.5" style={{ background: 'var(--sp-soft)', border: '1px solid var(--sp-border)' }}>
                      <div className="text-[11px] font-medium" style={{ color: 'var(--sp-muted)' }}>Hari Kerja</div>
                      <div className="font-mono text-[22px] font-bold tabular-nums mt-1" style={{ color: 'var(--sp-ink)' }}>
                        {mgmtStats.workDays}
                      </div>
                      <div className="text-[10.5px]" style={{ color: 'var(--sp-muted)' }}>hari</div>
                    </div>

                    <div className="rounded-[18px] p-3.5" style={{ background: 'var(--sp-soft)', border: '1px solid var(--sp-border)' }}>
                      <div className="text-[11px] font-medium" style={{ color: 'var(--sp-muted)' }}>Jam Kerja</div>
                      <div className="font-mono text-[20px] font-bold tabular-nums mt-1 leading-tight" style={{ color: 'var(--sp-accent)' }}>
                        {formatWorkHoursShort(mgmtStats.totalWorkMinutes)}
                      </div>
                      <div className="text-[10.5px]" style={{ color: 'var(--sp-muted)' }}>total durasi</div>
                    </div>

                    <div className="rounded-[18px] p-3.5" style={{ background: 'var(--sp-soft)', border: '1px solid var(--sp-border)' }}>
                      <div className="text-[11px] font-medium" style={{ color: 'var(--sp-muted)' }}>Tidak Masuk</div>
                      <div className="font-mono text-[22px] font-bold tabular-nums mt-1" style={{ color: mgmtStats.absentDays > 0 ? '#f3a194' : 'var(--sp-ink)' }}>
                        {mgmtStats.absentDays}
                      </div>
                      <div className="text-[10.5px]" style={{ color: 'var(--sp-muted)' }}>hari</div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenAttendanceHistory?.(HISTORY_TABS.AUDIT)}
                    className="w-full py-3 px-4 rounded-[15px] text-[12.5px] font-semibold flex items-center justify-center gap-2 cursor-pointer transition hover:opacity-90"
                    style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)', border: '1px solid var(--sp-border)' }}
                  >
                    <Clock className="w-4 h-4" />
                    <span>Lihat Riwayat Absen</span>
                  </button>
                </div>
              </div>
            ) : (
            <div className="lg:col-span-7 flex flex-col gap-3.5">
            <div className="order-2 lg:order-1 grid grid-cols-2 gap-2.5 lg:gap-3.5">
              {[
                { key: 'gajian', label: 'Menghitung hari sampai gajian', data: countdowns.gajian },
                { key: 'sc', label: 'Menghitung hari sampai SC', data: countdowns.sc }
              ].map((item) => (
                <div
                  key={item.key}
                  className="rounded-[20px] p-3.5 flex flex-col justify-between gap-2.5"
                  style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
                >
                  <div className="space-y-0.5">
                    <div className="text-[11px] font-semibold leading-snug" style={{ color: 'var(--sp-accent)' }}>
                      {item.label}
                    </div>
                    <div className="text-[10.5px] font-mono" style={{ color: 'var(--sp-muted)' }}>
                      {item.data.dateLabel}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <div className="text-[19px] font-bold tabular-nums leading-tight" style={{ color: 'var(--sp-ink)' }}>
                      {item.data.daysLeft === 0 ? 'Hari ini!' : `${item.data.daysLeft} hari lagi`}
                    </div>
                    <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--sp-soft)' }}>
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${item.data.pct}%`, background: 'linear-gradient(90deg, #4f739e 0%, #7fa7d6 100%)' }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              data-tour="points"
              onClick={() => (pendingPointsCount > 0 && onOpenPendingPoints ? onOpenPendingPoints() : onOpenPointHistory?.())}
              className="order-3 lg:order-2 w-full flex items-center justify-between px-4 py-3.5 rounded-[20px] text-left cursor-pointer transition hover:opacity-95"
              style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
            >
              <div>
                <div className="text-[11.5px]" style={{ color: 'var(--sp-muted)' }}>Total Poin Aktif</div>
                <div
                  className="font-mono text-[20px] font-bold tabular-nums"
                  style={{ color: pointTotal < 0 ? '#f3a194' : '#8ce0ad' }}
                >
                  {pointTotal > 0 ? `+${pointTotal}` : pointTotal} Poin
                </div>
              </div>
              <span
                className="px-3 py-1.5 rounded-full text-[11.5px] font-semibold"
                style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}
              >
                {pendingPointsCount > 0 ? `${pendingPointsCount} Pending` : 'Riwayat'}
              </span>
            </button>

            <div className="order-4 lg:order-3 font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em] px-1 pt-0.5" style={{ color: 'var(--sp-muted)' }}>
              Akses Cepat
            </div>

            <div className="order-5 lg:order-4 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 gap-2.5 lg:gap-3">
              <button
                type="button"
                data-tour="roster"
                onClick={() => onOpenRosterModal?.(pendingPeerSwaps.length > 0 ? ROSTER_TABS.SWAP_INCOMING : (staff?.is_captain ? ROSTER_TABS.CAPTAIN : ROSTER_TABS.MY))}
                className="p-4 rounded-[20px] text-left flex flex-col gap-2 cursor-pointer transition hover:-translate-y-[1px] active:scale-[0.98]"
                style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
              >
                <div className="flex items-center justify-between w-full">
                  <div className="w-9 h-9 rounded-[12px] flex items-center justify-center" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                    <Calendar className="w-4 h-4" />
                  </div>
                  {pendingPeerSwaps.length > 0 && (
                    <span className="inline-flex items-center justify-center rounded-full font-mono text-[10px] font-bold text-white" style={{ minWidth: '18px', height: '18px', padding: '0 5px', background: '#2563eb' }}>
                      {pendingPeerSwaps.length}
                    </span>
                  )}
                </div>
                <div className="text-[13.5px] font-bold" style={{ color: 'var(--sp-ink)' }}>Roster &amp; Swap</div>
                <div className="text-[11px] -mt-1.5" style={{ color: 'var(--sp-muted)' }}>Jadwal &amp; tukar shift</div>
              </button>

              {showFloorPlanTile && (
                <button
                  type="button"
                  data-tour="floor-plan"
                  onClick={onOpenFloorPlan}
                  className="p-4 rounded-[20px] text-left flex flex-col gap-2 cursor-pointer transition hover:-translate-y-[1px] active:scale-[0.98]"
                  style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
                >
                  <div className="w-9 h-9 rounded-[12px] flex items-center justify-center" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                    <MapIcon className="w-4 h-4" />
                  </div>
                  <div className="text-[13.5px] font-bold" style={{ color: 'var(--sp-ink)' }}>Denah Floor</div>
                  <div className="text-[11px] -mt-1.5" style={{ color: 'var(--sp-muted)' }}>{stationLabel !== '-' ? stationLabel : 'Posisi jaga hari ini'}</div>
                </button>
              )}

              <button
                type="button"
                data-tour="toilet-qr"
                onClick={onSelectToilet}
                className="p-4 rounded-[20px] text-left flex flex-col gap-2 cursor-pointer transition hover:-translate-y-[1px] active:scale-[0.98]"
                style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
              >
                <div className="w-9 h-9 rounded-[12px] flex items-center justify-center" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                  <QrCode className="w-4 h-4" />
                </div>
                <div className="text-[13.5px] font-bold" style={{ color: 'var(--sp-ink)' }}>Scan Toilet QR</div>
                <div className="text-[11px] -mt-1.5" style={{ color: 'var(--sp-muted)' }}>Scan &amp; cek kebersihan</div>
              </button>

              <button
                type="button"
                data-tour="leave"
                onClick={onOpenStaffLeaveModal}
                className="p-4 rounded-[20px] text-left flex flex-col gap-2 cursor-pointer transition hover:-translate-y-[1px] active:scale-[0.98]"
                style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
              >
                <div className="flex items-center justify-between w-full">
                  <div className="w-9 h-9 rounded-[12px] flex items-center justify-center" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                    <FileText className="w-4 h-4" />
                  </div>
                  {leaveUpdateCount > 0 && (
                    <span className="inline-flex items-center justify-center rounded-full font-mono text-[10px] font-bold text-white" style={{ minWidth: '18px', height: '18px', padding: '0 5px', background: '#2563eb' }}>
                      {leaveUpdateCount}
                    </span>
                  )}
                </div>
                <div className="text-[13.5px] font-bold" style={{ color: 'var(--sp-ink)' }}>Ajukan Izin</div>
                <div className="text-[11px] -mt-1.5" style={{ color: 'var(--sp-muted)' }}>Izin, cuti &amp; sakit</div>
              </button>

              <button
                type="button"
                onClick={onOpenAnnouncements}
                className="p-4 rounded-[20px] text-left flex flex-col gap-2 cursor-pointer transition hover:-translate-y-[1px] active:scale-[0.98]"
                style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
              >
                <div className="flex items-center justify-between w-full">
                  <div className="w-9 h-9 rounded-[12px] flex items-center justify-center" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                    <Megaphone className="w-4 h-4" />
                  </div>
                  {unreadAnnouncementsCount > 0 && (
                    <span className="inline-flex items-center justify-center rounded-full font-mono text-[10px] font-bold text-white" style={{ minWidth: '18px', height: '18px', padding: '0 5px', background: '#2563eb' }}>
                      {unreadAnnouncementsCount}
                    </span>
                  )}
                </div>
                <div className="text-[13.5px] font-bold" style={{ color: 'var(--sp-ink)' }}>Pengumuman</div>
                <div className="text-[11px] -mt-1.5" style={{ color: 'var(--sp-muted)' }}>Info terbaru outlet</div>
              </button>

              <button
                type="button"
                data-tour="lapor-integritas"
                onClick={onOpenStaffReportModal}
                className="p-4 rounded-[20px] text-left flex flex-col gap-2 cursor-pointer transition hover:-translate-y-[1px] active:scale-[0.98]"
                style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
              >
                <div className="w-9 h-9 rounded-[12px] flex items-center justify-center" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                  <ShieldAlert className="w-4 h-4" />
                </div>
                <div className="text-[13.5px] font-bold" style={{ color: 'var(--sp-ink)' }}>Aduan Rahasia</div>
                <div className="text-[11px] -mt-1.5" style={{ color: 'var(--sp-muted)' }}>Laporan ke manajemen</div>
              </button>
            </div>

            <div className="order-1 lg:order-5 empty:hidden">
              <BreakCodeCard staffId={staff?.id} />
            </div>
            </div>
            )}
          </div>
        )}

        {activeTab === 'ACTIVITY' && (
          <div className="flex flex-col gap-3.5 max-w-[760px] w-full mx-auto">
            <div className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em] px-1" style={{ color: 'var(--sp-muted)' }}>
              Pengajuan &amp; Fitur
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 lg:gap-3.5">
              {[
                ...(onOpenLeaderboard ? [{ label: 'Leaderboard', sub: 'Peringkat performa & poin bulanan', Icon: Trophy, onClick: onOpenLeaderboard }] : []),
                ...(onOpenPayslipModal ? [{ label: 'Slip Gaji Saya', sub: 'Lihat & cetak slip gaji yang sudah terbit', Icon: Wallet, onClick: onOpenPayslipModal }] : []),
                { label: 'Lembur (Overtime)', sub: activeOvertime ? 'Ada sesi lembur aktif' : 'Catat & cek status lembur', Icon: Clock, onClick: onOpenOvertimeModal, badge: activeOvertime ? 1 : 0 },
                ...(onOpenStaffQuizModal && isLuckyCat ? [{ label: 'Kuis Mingguan', sub: 'Bonus poin · Khusus LuckyCat', Icon: Trophy, onClick: onOpenStaffQuizModal }] : []),
                ...(onOpenKudosModal ? [{ label: 'Beri Bintang Apresiasi', sub: 'Kirim kudos ke rekan kerja', Icon: Star, onClick: onOpenKudosModal }] : []),
                ...(onOpenSuggestionModal ? [{ label: 'Kirim Saran & Ide', sub: 'Masukan langsung ke manajemen', Icon: MessageSquare, onClick: onOpenSuggestionModal }] : [])
              ].map((row) => (
                <button
                  key={row.label}
                  type="button"
                  data-tour={row.label.startsWith('Lembur') ? 'overtime' : undefined}
                  onClick={row.onClick}
                  className="w-full p-4 rounded-[20px] flex items-center gap-3 text-left cursor-pointer transition hover:-translate-y-[1px] active:scale-[0.98]"
                  style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
                >
                  <div className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                    <row.Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13.5px] font-semibold" style={{ color: 'var(--sp-ink)' }}>{row.label}</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--sp-muted)' }}>{row.sub}</div>
                  </div>
                  {row.badge > 0 && (
                    <span className="inline-flex items-center justify-center rounded-full font-mono text-[10px] font-bold text-white" style={{ minWidth: '18px', height: '18px', padding: '0 5px', background: '#2563eb' }}>
                      {row.badge}
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--sp-muted)' }} />
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'PROFILE' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
            <div className="lg:col-span-5 flex flex-col gap-3.5">
            <div className="p-5 rounded-[24px] flex flex-col gap-3.5" style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}>
              <div className="flex items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => setPhotoLightboxOpen(true)}
                  className="relative shrink-0 cursor-pointer"
                  title="Ganti Foto Profil"
                >
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={staff?.name || 'Staf'}
                      className="w-14 h-14 rounded-[18px] object-cover"
                      style={{ border: '1px solid var(--sp-border)' }}
                    />
                  ) : (
                    <div
                      className="w-14 h-14 rounded-[18px] flex items-center justify-center font-bold text-lg text-white"
                      style={{ background: 'linear-gradient(135deg, #4f739e 0%, #243b5a 100%)' }}
                    >
                      {getInitials(staff?.name)}
                    </div>
                  )}
                  <span
                    className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full flex items-center justify-center text-white"
                    style={{ background: '#2563eb', border: '1.5px solid var(--sp-surface)' }}
                  >
                    <Camera className="w-2.5 h-2.5" />
                  </span>
                </button>
                <div className="flex-1 min-w-0">
                  <div className="text-[17px] font-bold truncate" style={{ color: 'var(--sp-ink)' }}>{staff?.name || 'Staf'}</div>
                  <div className="text-[12px] truncate" style={{ color: 'var(--sp-muted)' }}>{divisionLabel}</div>
                </div>
                <button
                  type="button"
                  onClick={openBiodataEdit}
                  className="px-3 py-1.5 rounded-full text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
                  style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}
                >
                  <Pencil className="w-3 h-3" />
                  <span>Edit</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setPhotoLightboxOpen(true)}
                className="w-full py-2.5 px-3 rounded-xl text-[12px] font-semibold flex items-center justify-center gap-2 cursor-pointer transition hover:opacity-90"
                style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)', border: '1px solid var(--sp-border)' }}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Ganti Foto Profil</span>
              </button>
            </div>

            <div className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em] px-1" style={{ color: 'var(--sp-muted)' }}>
              Informasi &amp; Aturan
            </div>

            <div className="rounded-[22px] overflow-hidden" style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}>
              {(isMinimalMgmtAttendance
                ? [{ label: 'Riwayat Kehadiran', sub: 'Hari kerja, jam kerja & tidak masuk', Icon: Clock, onClick: () => onOpenAttendanceHistory?.(HISTORY_TABS.AUDIT) }]
                : [
                    ...(onOpenSopModal ? [{ label: 'SOP & Aturan Divisi', sub: 'Panduan kerja terbaru', Icon: BookOpen, onClick: onOpenSopModal, tour: 'sop' }] : []),
                    { label: 'Panduan & Walkthrough', sub: 'Tur fitur aplikasi', Icon: Compass, onClick: () => { setActiveTab('HOME'); setTimeout(() => setShowTour(true), 120); } },
                    { label: 'Riwayat Kehadiran', sub: 'Absen, telat & alpa', Icon: Clock, onClick: () => onOpenAttendanceHistory?.(HISTORY_TABS.LATE) },
                    { label: 'Riwayat Poin', sub: 'Bonus & sanggahan poin', Icon: Award, onClick: onOpenPointHistory }
                  ]
              ).map((row, idx) => (
                <button
                  key={row.label}
                  type="button"
                  data-tour={row.tour}
                  onClick={row.onClick}
                  className="w-full px-4 py-3.5 flex items-center gap-3 text-left cursor-pointer transition hover:opacity-90"
                  style={idx > 0 ? { borderTop: '1px solid var(--sp-border)' } : undefined}
                >
                  <div className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                    <row.Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13.5px] font-semibold" style={{ color: 'var(--sp-ink)' }}>{row.label}</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--sp-muted)' }}>{row.sub}</div>
                  </div>
                  <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--sp-muted)' }} />
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onLogout}
              className="w-full px-4 py-3.5 rounded-[22px] flex items-center gap-3 text-left cursor-pointer transition hover:opacity-90"
              style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)', color: theme === 'light' ? '#c25548' : '#f3a194' }}
            >
              <div
                className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0"
                style={{ background: theme === 'light' ? '#fbeae7' : '#361e1a' }}
              >
                <LogOut className="w-4 h-4" />
              </div>
              <div className="flex-1 text-[13.5px] font-semibold">Keluar Akun</div>
              <ChevronRight className="w-4 h-4 shrink-0" />
            </button>
            </div>

            <div className="lg:col-span-7 flex flex-col gap-3.5">
              <div className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em] px-1" style={{ color: 'var(--sp-muted)' }}>
                Data Diri &amp; Biodata
              </div>

              <div data-tour="biodata" className="rounded-[22px] p-5 space-y-3" style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}>
                {biodataLoading ? (
                  <div className="text-xs py-3 text-center" style={{ color: 'var(--sp-muted)' }}>Memuat data diri…</div>
                ) : (
                  biodataRows.map((row, idx) => (
                    <div
                      key={row.label}
                      className={`flex items-start justify-between gap-3 text-[12.5px] ${idx > 0 ? 'pt-2.5' : ''}`}
                      style={idx > 0 ? { borderTop: '1px solid var(--sp-border)' } : undefined}
                    >
                      <span className="shrink-0" style={{ color: 'var(--sp-muted)' }}>{row.label}</span>
                      <span className="font-semibold text-right break-words" style={{ color: 'var(--sp-ink)' }}>{row.val}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {biodataEditOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setBiodataEditOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm sp-loader-root"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveBiodata}
            className="w-full max-w-[440px] max-h-[88vh] rounded-[24px] overflow-hidden flex flex-col shadow-2xl"
            style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)', color: 'var(--sp-ink)' }}
          >
            <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--sp-border)' }}>
              <h3 className="text-[15.5px] font-bold">Edit Data Diri</h3>
              <button
                type="button"
                onClick={() => setBiodataEditOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                style={{ background: 'var(--sp-surface-muted)', color: 'var(--sp-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3">
              {[
                { key: 'nama_lengkap', label: 'Nama Lengkap' },
                { key: 'no_ktp', label: 'NIK / No. KTP' },
                { key: 'no_whatsapp', label: 'No. WhatsApp' },
                { key: 'alamat_sekarang', label: 'Alamat Sekarang' },
                { key: 'telp_darurat', label: 'No Wa Darurat' },
                { key: 'hubungan_darurat', label: 'Hubungan dengan Kontak Darurat', placeholder: 'Cth: Ibu / Kakak / Adek / Suami / Istri / Saudara / dll' },
                { key: 'nama_bank', label: 'Nama Bank' },
                { key: 'nomor_rekening', label: 'Nomor Rekening' },
                { key: 'nama_rekening', label: 'Atas Nama Rekening' },
                { key: 'tanggal_bergabung', label: 'Tanggal Bergabung (YYYY-MM-DD)' }
              ].map((f) => (
                <div key={f.key} className="space-y-1">
                  <label className="text-[11.5px] font-semibold block" style={{ color: 'var(--sp-muted)' }}>{f.label}</label>
                  <input
                    type="text"
                    placeholder={f.placeholder || ''}
                    value={biodataForm[f.key] || ''}
                    onChange={(e) => setBiodataForm((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-[12px] text-[13px] focus:outline-none"
                    style={{ background: 'var(--sp-surface-muted)', border: '1px solid var(--sp-border)', color: 'var(--sp-ink)' }}
                  />
                </div>
              ))}
            </div>
            <div className="flex gap-2.5 px-5 py-3.5" style={{ borderTop: '1px solid var(--sp-border)', background: 'var(--sp-surface-muted)' }}>
              <button
                type="button"
                onClick={() => setBiodataEditOpen(false)}
                className="flex-1 py-2.5 rounded-[12px] text-xs font-semibold cursor-pointer"
                style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)', color: 'var(--sp-ink)' }}
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingBiodata}
                className="flex-1 py-2.5 rounded-[12px] text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                style={{ background: 'linear-gradient(135deg, #4f739e 0%, #2c4a70 100%)' }}
              >
                {savingBiodata ? 'Menyimpan…' : 'Simpan'}
              </button>
            </div>
          </form>
        </div>
      )}

      <nav className="md:hidden fixed left-1/2 -translate-x-1/2 bottom-4 z-30 w-[calc(100%-28px)] max-w-[428px]">
        <div
          className={`p-1.5 rounded-full grid ${isMinimalMgmtAttendance ? 'grid-cols-2' : 'grid-cols-3'} gap-1 shadow-2xl`}
          style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
        >
          {(isMinimalMgmtAttendance
            ? [
                { id: 'HOME', label: 'Home', Icon: Home, dot: false },
                { id: 'PROFILE', label: 'Profil', Icon: User, dot: false }
              ]
            : [
                { id: 'HOME', label: 'Home', Icon: Home, dot: pendingPointsCount > 0 || pendingPeerSwaps.length > 0 },
                { id: 'ACTIVITY', label: 'Aktivitas', Icon: Clock, dot: Boolean(activeOvertime) || leaveUpdateCount > 0 },
                { id: 'PROFILE', label: 'Profil', Icon: User, dot: false }
              ]
          ).map((t) => {
            const isAct = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className="py-2.5 px-2 rounded-full text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                style={isAct
                  ? { background: 'var(--sp-ink)', color: 'var(--sp-bg)' }
                  : { background: 'transparent', color: 'var(--sp-muted)' }}
              >
                <t.Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
                {t.dot && !isAct && (
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: '#2563eb' }} />
                )}
              </button>
            );
          })}
        </div>
      </nav>
      <StaffOnboardingTour
        staff={staff}
        isOpen={showTour}
        isLuckyCatServer={showFloorPlanTile}
        onSwitchTab={(t) => setActiveTab(t)}
        onFinish={() => setShowTour(false)}
      />
      <ProfilePhotoLightboxModal
        isOpen={photoLightboxOpen}
        onClose={() => setPhotoLightboxOpen(false)}
        staff={staff}
        onProfilePhotoUpdated={(url) => {
          onProfilePhotoUpdated?.(url);
          showToast('Foto profil berhasil diperbarui.', 'success');
        }}
      />
    </div>
  );
}
