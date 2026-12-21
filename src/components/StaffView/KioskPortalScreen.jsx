import React, { useState, useEffect, useRef } from 'react';
import {
  LogOut,
  Trophy,
  Megaphone,
  LogIn,
  Coffee,
  Lock,
  FileText,
  QrCode,
  AlertTriangle,
  Camera,
  Pencil,
  ChevronDown,
  X,
  Eye,
  Upload,
  Clock,
  CheckCircle2,
  Smartphone,
  ShieldCheck,
  ShieldAlert,
  BookOpen,
  Sparkles,
  Crown,
  Quote,
  Palette,
  Zap,
  Calendar,
  Star,
  Lightbulb,
  MapPin,
  HelpCircle
} from 'lucide-react';
import StaffOnboardingTour, { hasStaffSeenOnboarding } from './StaffOnboardingTour';
import { isLiteModeEnabled, setLiteModeEnabled, applyLiteModeClass } from '../../utils/liteMode';
import { getBreakAuthCode, isLuckyCatServer } from '../../utils/api';
import { getNodeLabelsText, normalizeFloorKey } from '../../utils/floorPlanConfig';
import {
  getAppNow,
  getOperationalDateYMD,
  formatWitaTimeOnly,
  formatTimerSeconds,
  computeCheckoutLockState
} from '../../utils/time';
import {
  updateStaffProfilePhoto,
  updateStaffMood,
  saveStaffThemeRemote,
  getMyRoster,
  getStaffBiodata,
  saveStaffBiodata
} from '../../utils/api';
import DevicePermissionModal from './DevicePermissionModal';
import StaffThemeModal, { getStaffTheme, saveStaffTheme } from './StaffThemeModal';
import StaffBioModal from './StaffBioModal';
import StaffPublicProfileModal from './StaffPublicProfileModal';
import StaffMampirModal from './StaffMampirModal';
import StreakAvatar from '../Common/StreakAvatar';
import { getStreakTier, isVipStaff } from '../../utils/streakFrames';

const MOOD_EMOJIS = ['😊', '🔥', '😐', '😴', '😮‍💨', '😢', '😡', '💔'];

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
    return () => clearInterval(timer);
  }, [staffId]);

  if (!info?.authorized || !info?.code) return null;

  return (
    <div
      onClick={loadCode}
      className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 flex items-center justify-between gap-3 cursor-pointer"
      title="Ketuk untuk cek kode terbaru"
    >
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">
          Kode Break (1x Pakai)
        </div>
        <div className="text-[11px] text-emerald-700 mt-0.5">
          Hangus setelah dipakai &amp; otomatis ganti baru
        </div>
      </div>
      <div className="px-3.5 py-1.5 rounded-xl bg-white border border-emerald-300 font-mono text-lg font-black tracking-[0.25em] text-emerald-900">
        {info.code}
      </div>
    </div>
  );
}

function cropImageToSquareBase64(file, targetSize = 480) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('File yang dipilih bukan gambar valid.'));
      img.onload = () => {
        const size = Math.min(img.width, img.height);
        const sx = Math.max(0, (img.width - size) / 2);
        const sy = Math.max(0, (img.height - size) / 2);

        const canvas = document.createElement('canvas');
        canvas.width = targetSize;
        canvas.height = targetSize;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Browser tidak mendukung pemrosesan gambar.'));
          return;
        }

        ctx.drawImage(img, sx, sy, size, size, 0, 0, targetSize, targetSize);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        resolve(dataUrl);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function getInitials(name) {
  const parts = String(name || 'S').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export default function KioskPortalScreen({
  staff,
  activeShift,
  hasApprovedEarlyLeaveToday = false,
  onSelectAttendance,
  onSelectToilet,
  onOpenLeaderboard,
  onOpenStaffLeaveModal,
  onOpenRosterModal,
  onOpenFloorPlan,
  onOpenShiftDetails,
  onOpenSopModal,
  myStation = null,
  onOpenMonitoring,
  onTriggerCamera,
  onLogout,
  leaveUpdateCount = 0,
  announcements = [],
  unreadAnnouncementsCount = 0,
  onOpenAnnouncements,
  pointTotal = 0,
  pendingPointsCount = 0,
  onOpenPointHistory,
  onOpenPendingPoints,
  onOpenAttendanceHistory,
  onOpenKudosModal,
  onOpenSuggestionModal,
  onProfilePhotoUpdated,
  onMoodUpdated,
  onOpenStaffReportModal,
  onOpenStaffQuizModal,
  activeOvertime = null,
  onOpenOvertimeModal
}) {
  const [now, setNow] = useState(() => getAppNow());
  const [moodDropdownOpen, setMoodDropdownOpen] = useState(false);
  const [savingMood, setSavingMood] = useState(false);
  const [permModalOpen, setPermModalOpen] = useState(false);
  const [showTour, setShowTour] = useState(false);
  const [liteMode, setLiteMode] = useState(() => isLiteModeEnabled());

  useEffect(() => {
    applyLiteModeClass(liteMode);
    return () => applyLiteModeClass(false);
  }, [liteMode]);

  const handleToggleLiteMode = () => {
    const next = !liteMode;
    setLiteMode(next);
    setLiteModeEnabled(next);
    setToastMessage(next ? 'Mode Lite aktif — lebih ringan & cepat di HP.' : 'Mode Normal aktif.');
  };

  useEffect(() => {
    if (!staff?.id) return;
    if (!hasStaffSeenOnboarding(staff.id)) {
      const t = setTimeout(() => setShowTour(true), 600);
      return () => clearTimeout(t);
    }
  }, [staff?.id]);

  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [photoError, setPhotoError] = useState('');
  const [savingPhoto, setSavingPhoto] = useState(false);
  const fileInputRef = useRef(null);

  const [biodataModalOpen, setBiodataModalOpen] = useState(false);
  const [biodataComplete, setBiodataComplete] = useState(false);
  const [savingBiodata, setSavingBiodata] = useState(false);
  const [biodataForm, setBiodataForm] = useState({
    no_ktp: '',
    nama_lengkap: '',
    alamat_sekarang: '',
    telp_darurat: '',
    nama_rekening: '',
    nomor_rekening: '',
    nama_bank: '',
    tanggal_bergabung: '',
    outlet: staff?.venue || 'JP Karaoke',
    foto_ktp_url: '',
    foto_ktp_base64: ''
  });
  const ktpInputRef = useRef(null);

  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [selectedShiftChoice, setSelectedShiftChoice] = useState(null);
  const [todayRosterEntry, setTodayRosterEntry] = useState(null);
  const [toastMessage, setToastMessage] = useState(null);

  const isVip = isVipStaff(staff);
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const [bioModalOpen, setBioModalOpen] = useState(false);
  const [staffBio, setStaffBio] = useState(staff?.bio || '');
  const [incomingSwapCount, setIncomingSwapCount] = useState(0);
  const [visitedStaffId, setVisitedStaffId] = useState(null);
  const [mampirModalOpen, setMampirModalOpen] = useState(false);
  const [staffTheme, setStaffTheme] = useState(() => getStaffTheme(staff?.id, staff));

  const currentStreak = isVip ? 888 : (staff?.streak || activeShift?.streak || 0);
  const streakTier = getStreakTier(currentStreak, isVip);

  useEffect(() => {
    if (staff) {
      const activeT = getStaffTheme(staff?.id, staff);
      setStaffTheme(activeT);
      setStaffBio(staff?.bio || '');

      // Auto-sync staff theme to remote server so all visitors immediately see this theme
      try {
        const localThemeId =
          localStorage.getItem(`staff_theme_${staff.id}`) ||
          (staff.uuid ? localStorage.getItem(`staff_theme_${staff.uuid}`) : null) ||
          (activeT?.id && activeT.id !== 'midnight' ? activeT.id : null);

        if (localThemeId) {
          saveStaffThemeRemote(staff.id, localThemeId);
          if (staff.uuid) saveStaffThemeRemote(staff.uuid, localThemeId);
        }
      } catch {}

      // Fetch today's roster entry so scheduled staff don't need to pick a shift at check-in
      const todayYMD = getOperationalDateYMD(getAppNow());
      getMyRoster(staff.id)
        .then((res) => {
          const entry = res?.myDays?.[todayYMD] || null;
          setTodayRosterEntry(entry ? { ...entry, splitConfig: res?.splitConfig || null } : null);
          const myIds = [staff.id, staff.uuid, staff.legacy_code].filter(Boolean).map(String);
          const pendingSwaps = (res?.swaps || []).filter(
            (sw) =>
              sw.status === 'PENDING_PEER' &&
              myIds.includes(String(sw.targetStaffId || sw.target_staff_id || ''))
          ).length;
          setIncomingSwapCount(pendingSwaps);
        })
        .catch(() => {
          setTodayRosterEntry(null);
          setIncomingSwapCount(0);
        });

      getStaffBiodata(staff.id)
        .then((bio) => {
          if (bio) {
            setBiodataForm({
              no_ktp: bio.no_ktp || '',
              nama_lengkap: bio.nama_lengkap || '',
              alamat_sekarang: bio.alamat_sekarang || '',
              telp_darurat: bio.telp_darurat || '',
              nama_rekening: bio.nama_rekening || '',
              nomor_rekening: bio.nomor_rekening || '',
              nama_bank: bio.nama_bank || '',
              tanggal_bergabung: bio.tanggal_bergabung || '',
              outlet: bio.outlet || staff?.venue || 'JP Karaoke',
              foto_ktp_url: bio.foto_ktp_url || '',
              foto_ktp_base64: ''
            });
            setBiodataComplete(Boolean(bio.no_ktp && bio.nama_lengkap && bio.nama_bank && bio.nomor_rekening && bio.tanggal_bergabung && bio.outlet && bio.foto_ktp_url));
          } else {
            setBiodataComplete(false);
          }
        })
        .catch(() => {});
    }
  }, [staff]);

  useEffect(() => {
    // Broad scan & sync: Kirim semua tema staf yang tersimpan di localStorage browser ini ke server
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('staff_theme_') && k !== 'staff_theme_global') {
          const sId = k.replace('staff_theme_', '');
          const tId = localStorage.getItem(k);
          if (sId && tId) {
            saveStaffThemeRemote(sId, tId);
          }
        }
      }
    } catch {}
  }, []);

  const moodContainerRef = useRef(null);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(getAppNow());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (moodContainerRef.current && !moodContainerRef.current.contains(e.target)) {
        setMoodDropdownOpen(false);
      }
    };
    if (moodDropdownOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [moodDropdownOpen]);

  useEffect(() => {
    if (!toastMessage) return undefined;
    const t = setTimeout(() => setToastMessage(null), 4000);
    return () => clearTimeout(t);
  }, [toastMessage]);

  const roleStr = String(staff?.role || '');
  const isManagementRole =
    roleStr === 'Operational Manager' ||
    roleStr === 'Assistant Manager' ||
    roleStr === 'Manager' ||
    roleStr === 'OM' ||
    roleStr === 'AM' ||
    staff?.division === 'Management';

  const availableSchedules = Array.isArray(staff?.availableSchedules) && staff.availableSchedules.length > 0
    ? staff.availableSchedules
    : (staff?.detectedShift
        ? [staff.detectedShift]
        : (staff?.shift_start && staff?.shift_end
            ? [{
                id: 'default',
                name: 'Shift Kerja',
                start_time: staff.shift_start,
                end_time: staff.shift_end
              }]
            : []));

  const detectedShift = staff?.detectedShift || (availableSchedules.length > 0 ? availableSchedules[0] : null);
  const shiftStartLabel = activeShift?.scheduled_start || detectedShift?.start_time || staff?.shift_start || '--:--';
  const shiftEndLabel = activeShift?.scheduled_end || detectedShift?.end_time || staff?.shift_end || '--:--';

  const isMgmtShift =
    staff?.division === 'Management' ||
    (shiftStartLabel === '00:00' && shiftEndLabel === '23:59');

  const breakStatus = activeShift?.break_status || 'NONE';
  const isOnBreak = Boolean(
    activeShift && (breakStatus === 'ON_BREAK' || (activeShift.break_start_at && !activeShift.break_end_at))
  );
  const hasTakenBreak = Boolean(
    activeShift && ((activeShift.break_count >= 1) || breakStatus === 'COMPLETED')
  );
  const isOnDuty = Boolean(activeShift && !activeShift.checkout_time && !activeShift.actual_checkout_at && !isOnBreak);

  const breakStartedRaw = activeShift?.break_start_time || activeShift?.break_start_at;
  const breakElapsedSec = isOnBreak && breakStartedRaw
    ? Math.max(0, Math.floor((now.getTime() - new Date(breakStartedRaw).getTime()) / 1000))
    : 0;

  const normVenue = (staff?.venue || '').replace(/\s+/g, '').toLowerCase();
  const shiftAllowsBreak = !isMgmtShift && (staff?.allows_break !== 0 || normVenue === 'luckycat' || activeShift?.allows_break !== 0);
  const canClickBreak = Boolean(activeShift) && (isOnBreak || (!hasTakenBreak && shiftAllowsBreak && !isMgmtShift));

  const checkoutLock = computeCheckoutLockState({
    activeShift,
    staff,
    now,
    isManagement: isManagementRole || isMgmtShift,
    hasApprovedEarlyLeave: hasApprovedEarlyLeaveToday,
    todayRosterEntry
  });

  const lateCount = staff?.monthlyStats?.lateCount ?? 0;
  const workDays = staff?.monthlyStats?.workDays ?? 0;
  const currentMood = staff?.mood_emoji || null;

  const handleSelectMood = async (emoji) => {
    setMoodDropdownOpen(false);
    if (!staff?.id || savingMood) return;
    setSavingMood(true);
    try {
      await updateStaffMood(staff.id, emoji);
      if (onMoodUpdated) onMoodUpdated(emoji);
    } catch (err) {
      setToastMessage(err?.message || 'Gagal menyimpan mood hari ini.');
    } finally {
      setSavingMood(false);
    }
  };

  const handleOpenPhotoModal = () => {
    setPhotoPreview(staff?.profile_photo_url || null);
    setPhotoError('');
    setPhotoModalOpen(true);
  };

  const handleGalleryFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError('');
    try {
      const base64 = await cropImageToSquareBase64(file, 480);
      setPhotoPreview(base64);
    } catch (err) {
      setPhotoError(err?.message || 'Gagal memproses foto dari galeri.');
    }
  };

  const handleSaveProfilePhoto = async () => {
    if (!photoPreview || !photoPreview.startsWith('data:image/')) {
      setPhotoError('Silakan pilih foto wajah dari galeri terlebih dahulu.');
      return;
    }
    setSavingPhoto(true);
    setPhotoError('');
    try {
      const res = await updateStaffProfilePhoto(staff.id, photoPreview);
      if (onProfilePhotoUpdated) {
        onProfilePhotoUpdated(res.profile_photo_url || photoPreview);
      }
      setPhotoModalOpen(false);
      setToastMessage('Foto profil berhasil diperbarui.');
    } catch (err) {
      setPhotoError(err?.message || 'Gagal menyimpan foto profil.');
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleKtpFileChange = (e) => {
    const file = e.target.files?.[0];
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
    const { no_ktp, nama_lengkap, alamat_sekarang, telp_darurat, nama_rekening, nomor_rekening, nama_bank, tanggal_bergabung, outlet, foto_ktp_base64, foto_ktp_url } = biodataForm;
    if (!no_ktp.trim() || !nama_lengkap.trim() || !alamat_sekarang.trim() || !telp_darurat.trim() || !nama_rekening.trim() || !nomor_rekening.trim() || !nama_bank.trim() || !tanggal_bergabung.trim() || !outlet.trim()) {
      setToastMessage('Mohon lengkapi semua kolom data diri.');
      return;
    }
    if (!foto_ktp_base64 && !foto_ktp_url) {
      setToastMessage('Foto KTP wajib diunggah.');
      return;
    }
    setSavingBiodata(true);
    try {
      const saved = await saveStaffBiodata(staff.id, {
        no_ktp: no_ktp.trim(),
        nama_lengkap: nama_lengkap.trim(),
        alamat_sekarang: alamat_sekarang.trim(),
        telp_darurat: telp_darurat.trim(),
        nama_rekening: nama_rekening.trim(),
        nomor_rekening: nomor_rekening.trim(),
        nama_bank: nama_bank.trim(),
        tanggal_bergabung: tanggal_bergabung.trim(),
        outlet: outlet.trim(),
        foto_ktp_base64: foto_ktp_base64 || undefined
      });
      setBiodataForm((prev) => ({
        ...prev,
        foto_ktp_url: saved?.foto_ktp_url || prev.foto_ktp_url,
        foto_ktp_base64: ''
      }));
      setBiodataComplete(true);
      setBiodataModalOpen(false);
      setToastMessage('Data diri karyawan berhasil disimpan!');
    } catch (err) {
      setToastMessage(err.message || 'Gagal menyimpan data diri.');
    } finally {
      setSavingBiodata(false);
    }
  };

  const activeBlock = staff?.activeBlock || null;
  const isAttendanceBlocked = Boolean(activeBlock?.message);

  const handleClickCheckIn = () => {
    if (isAttendanceBlocked) {
      setToastMessage(activeBlock.message);
      return;
    }
    if (activeShift) {
      setToastMessage('Kamu sudah absen masuk untuk shift ini.');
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
    const isScheduledWork = Boolean(
      todayRosterEntry &&
      !todayRosterEntry.isOff &&
      !todayRosterEntry.leaveType &&
      !['CUTI', 'IZIN', 'SAKIT'].includes(String(todayRosterEntry.label || '').toUpperCase()) &&
      todayRosterEntry.startTime
    );
    if (isScheduledWork) {
      const isSplitToday = Boolean(
        todayRosterEntry.isSplit ||
        todayRosterEntry.scheduleId === 'cs_split' ||
        String(todayRosterEntry.label || '').toUpperCase().startsWith('SPLIT')
      );
      if (isSplitToday) {
        const scfg = todayRosterEntry.splitConfig || {};
        const s1s = todayRosterEntry.splitSessions?.[0]?.start || scfg.s1Start || '10:00';
        const s1e = todayRosterEntry.splitSessions?.[0]?.end || scfg.s1End || '15:00';
        const s2s = todayRosterEntry.splitSessions?.[1]?.start || scfg.s2Start || '22:00';
        const s2e = todayRosterEntry.splitSessions?.[1]?.end || scfg.s2End || '03:00';
        let witaH = 10;
        try {
          const hStr = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Makassar', hour: '2-digit', hour12: false }).format(getAppNow());
          const p = parseInt(hStr, 10);
          if (!Number.isNaN(p)) witaH = p === 24 ? 0 : p;
        } catch {}
        const isSess2 = witaH >= 17 || witaH < 7;
        onTriggerCamera('checkin', {
          id: 'cs_split',
          isSplit: true,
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
    if (availableSchedules.length > 0) {
      setSelectedShiftChoice(detectedShift || availableSchedules[0]);
      setShiftModalOpen(true);
    } else if (onSelectAttendance) {
      onSelectAttendance();
    } else {
      onTriggerCamera('checkin', null);
    }
  };

  const handleConfirmCheckInShift = () => {
    const chosen = selectedShiftChoice || availableSchedules[0] || null;
    setShiftModalOpen(false);
    onTriggerCamera('checkin', chosen);
  };

  const handleClickBreak = () => {
    if (!activeShift) {
      setToastMessage('Absen masuk dulu sebelum mengambil istirahat.');
      return;
    }
    if (isOnBreak) {
      onTriggerCamera('break_end');
      return;
    }
    if (hasTakenBreak) {
      setToastMessage('Istirahat 1x per shift sudah selesai diambil.');
      return;
    }
    if (!shiftAllowsBreak || isMgmtShift) {
      setToastMessage('Shift ini tidak memiliki kuota istirahat.');
      return;
    }
    onTriggerCamera('break_start');
  };

  const handleClickCheckOut = () => {
    if (isAttendanceBlocked) {
      setToastMessage(activeBlock.message);
      return;
    }
    if (!activeShift) {
      setToastMessage('Kamu belum absen masuk.');
      return;
    }
    if (checkoutLock.locked) {
      setToastMessage(
        `${checkoutLock.reason} Gunakan menu Pengajuan → Izin Pulang Awal jika darurat.`
      );
      return;
    }
    onTriggerCamera('checkout');
  };

  const handleClickPointsCard = () => {
    if (pendingPointsCount > 0 && onOpenPendingPoints) {
      onOpenPendingPoints();
    } else if (onOpenPointHistory) {
      onOpenPointHistory();
    }
  };

  const latestAnnouncementTitle =
    announcements?.[0]?.title || 'Lihat info operasional & jadwal terbaru';

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#F5F4F0] via-[#F4F2EC] to-[#EAE7DF] text-[#18181B] pb-10 px-3 pt-3 sm:px-6 transition-all duration-500 relative overflow-hidden">

      <div className="max-w-md lg:max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-start relative z-10">
        {/* Toast feedback banner */}
        {toastMessage && (
          <div className="lg:col-span-12 bg-[#141a29]/95 backdrop-blur-xl border border-amber-500/40 text-amber-100 text-xs font-medium px-4 py-3 rounded-2xl shadow-lg flex items-center justify-between gap-2 animate-fade-in">
            <span className="leading-snug">{toastMessage}</span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              className="text-slate-400 hover:text-white shrink-0 p-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* LEFT COLUMN (Desktop): Profile, Stats & Announcements */}
        <div className="lg:col-span-5 lg:sticky lg:top-20 space-y-3">

        {/* =========================================================
            1. UNIFIED PROFILE & IDENTITY CARD (Mobile Optimized)
           ========================================================= */}
        <section className="bg-white border border-[#E7E5DE] rounded-2xl p-4 shadow-[0_1px_2px_rgba(20,20,19,0.04),0_8px_24px_-12px_rgba(20,20,19,0.08)] space-y-3 transition-colors duration-300">
          {/* Top Bar: Venue & Clock on Left | Duty Status & Logout on Right */}
          <div className="flex items-center justify-between gap-2 border-b border-[#EFECE4] pb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              {isVip ? (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold text-[10px] tracking-wide shrink-0 border border-amber-300 flex items-center gap-1">
                  <Crown className="w-3 h-3 text-amber-700" />
                  <span>VIP OWNER</span>
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full bg-[#F3F2ED] text-[#3F3F3A] border border-[#E2E0D8] font-semibold text-[10px] tracking-wide shrink-0">
                  {staff?.venue || 'LuckyCat'}
                </span>
              )}
              <span className="text-[11px] text-[#71716A] font-mono flex items-center gap-1 shrink-0">
                <Clock className="w-3 h-3 text-[#71716A]" />
                <span>{formatWitaTimeOnly(now)}</span>
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold border ${
                  isOnBreak
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : isOnDuty
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-[#F3F2ED] text-[#52524B] border-[#E5E3DC]'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isOnBreak
                      ? 'bg-amber-500 animate-pulse'
                      : isOnDuty
                      ? 'bg-emerald-500 animate-pulse'
                      : 'bg-[#A1A1AA]'
                  }`}
                />
                <span>{isOnBreak ? 'Istirahat' : isOnDuty ? 'On Duty' : 'Off Duty'}</span>
              </span>

              <button
                type="button"
                onClick={handleToggleLiteMode}
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold transition cursor-pointer border ${
                  liteMode
                    ? 'bg-emerald-600 text-white border-emerald-700'
                    : 'bg-[#FAF9F6] hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-200 text-[#52524B] border-[#E5E3DC]'
                }`}
                title="Mode Lite: matikan animasi & efek berat agar lebih ringan di HP"
              >
                <Zap className="w-3 h-3" />
                <span>{liteMode ? 'Lite ON' : 'Lite'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowTour(true)}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold transition cursor-pointer border bg-[#FAF9F6] hover:bg-amber-50 hover:text-amber-800 hover:border-amber-200 text-[#52524B] border-[#E5E3DC]"
                title="Lihat panduan singkat Portal"
              >
                <HelpCircle className="w-3 h-3" />
                <span>Panduan</span>
              </button>

              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold transition cursor-pointer border bg-[#FAF9F6] hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-[#52524B] border-[#E5E3DC]"
                title="Keluar dari akun staff"
              >
                <LogOut className="w-3 h-3" />
                <span>Keluar</span>
              </button>
            </div>
          </div>

          {/* Profile Details: Avatar + Name + Role + Actions */}
          <div className="flex items-center gap-4 sm:gap-5">
            {/* Real Profile Photo Avatar with Streak-Unlocked Fantasy Frame or Exclusive VIP Frame */}
            <StreakAvatar
              photo={staff?.profile_photo_url}
              name={staff?.name}
              streak={currentStreak}
              isVip={isVip}
              size="md"
              themeRing={staffTheme?.avatarRing}
              onClick={handleOpenPhotoModal}
            >
              <span className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full ${isVip ? 'bg-amber-400 text-slate-950 font-black' : 'bg-[#18181B] text-white'} flex items-center justify-center border-2 border-white shadow z-30 pointer-events-none`}>
                <Pencil className="w-2.5 h-2.5" />
              </span>
            </StreakAvatar>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className={`text-base sm:text-lg font-bold truncate leading-tight ${streakTier.nameGold ? streakTier.nameClass : 'text-[#18181B]'}`}>
                  {staff?.name || 'Staff'}
                </h1>
                {/* VIP Logo Badge */}
                {isVip && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-amber-100 text-amber-900 border border-amber-300 tracking-wider"
                    title="Executive VIP Owner"
                  >
                    <Crown className="w-3 h-3 text-amber-700" />
                    <span>VIP</span>
                  </span>
                )}
                {/* Streak Badge */}
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border bg-[#FAF9F6] border-[#E7E5DE] text-[#52524B]"
                  title={isVip ? 'Infinite VIP Streak: 888 Hari' : `Streak On-Time: ${currentStreak} hari berturut-turut (${streakTier.name})`}
                >
                  <span>{currentStreak} Hari Streak</span>
                </span>
              </div>
              <div className="text-xs text-[#71716A] font-medium flex items-center gap-1.5 mt-0.5 truncate">
                {isVip ? (
                  <>
                    <span className="text-amber-700 font-semibold">Executive Management</span>
                    <span className="text-[#D6D3C9]">•</span>
                    <span className="text-[#71716A] font-mono text-[11px]">Akses Penuh Seluruh Venue</span>
                  </>
                ) : (
                  <>
                    <span>{staff?.role || 'Staff'}</span>
                    <span className="text-[#D6D3C9]">•</span>
                    <span className="text-[#52524B] font-mono text-[11px]">
                      {shiftStartLabel === 'FLEXIBLE' ? 'Fleksibel (9 Jam Kerja)' : `${shiftStartLabel} - ${shiftEndLabel}`}
                    </span>
                  </>
                )}
              </div>

              {/* Staff Bio Display */}
              {staffBio ? (
                <div
                  onClick={() => setBioModalOpen(true)}
                  className="mt-1 text-[11px] text-[#52524B] italic line-clamp-2 cursor-pointer hover:text-[#18181B] transition flex items-start gap-1 group"
                  title="Ketuk untuk mengedit bio profil"
                >
                  <Quote className="w-2.5 h-2.5 text-[#71716A] shrink-0 mt-0.5" />
                  <span className="leading-tight">"{staffBio}"</span>
                  <Pencil className="w-2.5 h-2.5 text-[#71716A] group-hover:text-[#18181B] opacity-0 group-hover:opacity-100 transition shrink-0 ml-1" />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setBioModalOpen(true)}
                  className="mt-0.5 text-[10.5px] text-[#71716A] hover:text-[#18181B] transition flex items-center gap-1 font-medium cursor-pointer"
                >
                  <Quote className="w-2.5 h-2.5 text-[#71716A]" />
                  <span>+ Tulis bio singkat profil kamu</span>
                </button>
              )}

            </div>
          </div>

          {/* Primary Profile & HR Actions (Warm Light Pastel Cards) */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              data-tour="biodata"
              onClick={() => setBiodataModalOpen(true)}
              className={`py-2 px-2.5 rounded-xl border text-left transition cursor-pointer active:scale-95 flex items-center gap-2 ${
                biodataComplete
                  ? 'bg-[#FAF9F6] border-[#E7E5DE] text-[#18181B] hover:bg-white'
                  : 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100/70'
              }`}
            >
              <div className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${biodataComplete ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                <FileText className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-semibold leading-tight truncate">
                  {biodataComplete ? 'Data Diri' : 'Isi Data Diri'}
                </div>
                <div className="text-[9.5px] text-[#71716A] truncate">
                  {biodataComplete ? 'KTP & Rek' : 'Wajib Diisi'}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={handleOpenPhotoModal}
              className="py-2 px-2.5 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] hover:bg-white text-[#18181B] text-left transition cursor-pointer active:scale-95 flex items-center gap-2"
            >
              <div className="w-6 h-6 rounded-lg bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                <Camera className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-semibold leading-tight truncate">Foto Profil</div>
                <div className="text-[9.5px] text-[#71716A] truncate">Ganti Foto</div>
              </div>
            </button>
          </div>

          {/* Compact Mood Selector (Tema & Mampir removed for clean UI) */}
          <div className="relative" ref={moodContainerRef}>
            <button
              type="button"
              onClick={() => setMoodDropdownOpen((prev) => !prev)}
              disabled={savingMood}
              className="w-full py-1.5 px-3 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] hover:bg-white text-[#18181B] flex items-center justify-between transition cursor-pointer active:scale-95"
            >
              <span className="flex items-center gap-2">
                <span className="text-sm leading-none">{currentMood || '😶'}</span>
                <span className="text-[11px] font-semibold text-[#3F3F3A]">Mood Hari Ini</span>
              </span>
              <span className="text-[10.5px] text-[#71716A]">Ubah</span>
            </button>

            {moodDropdownOpen && (
              <div className="absolute left-0 top-full mt-1.5 z-40 bg-white border border-[#E7E5DE] rounded-2xl p-2 shadow-xl grid grid-cols-4 gap-1.5 w-44">
                {MOOD_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => handleSelectMood(emoji)}
                    className={`h-9 rounded-xl text-lg flex items-center justify-center transition cursor-pointer ${
                      currentMood === emoji
                        ? 'bg-[#F5F4F0] border border-[#18181B]/30 scale-105'
                        : 'bg-[#FAF9F6] hover:bg-[#F5F4F0] border border-transparent'
                    }`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 3 Metric Pills */}
          <div className="grid grid-cols-3 gap-2 pt-1 border-t border-[#EFECE4]">
            <button
              type="button"
              data-tour="points"
              onClick={handleClickPointsCard}
              className="bg-[#FAF9F6] hover:bg-[#F3F2ED] border border-[#EFECE4] rounded-xl p-2.5 text-left transition cursor-pointer active:scale-95"
            >
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#71716A] truncate">
                Total Poin
              </div>
              <div className={`text-lg font-bold tabular-nums mt-0.5 leading-none ${
                pointTotal > 0 ? 'text-emerald-700' : pointTotal < 0 ? 'text-rose-700' : 'text-[#18181B]'
              }`}>
                {pointTotal > 0 ? `+${pointTotal}` : pointTotal}
              </div>
              <div className="text-[10px] text-[#71716A] mt-1 truncate">
                Lihat riwayat →
              </div>
            </button>

            <button
              type="button"
              onClick={() => onOpenAttendanceHistory?.('LATE')}
              className="bg-[#FAF9F6] hover:bg-[#F3F2ED] border border-[#EFECE4] rounded-xl p-2.5 text-left transition cursor-pointer active:scale-95 group"
              title="Ketuk untuk melihat riwayat keterlambatan"
            >
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#71716A] truncate">
                Telat Bln Ini
              </div>
              <div className="text-lg font-bold tabular-nums text-[#18181B] mt-0.5 leading-none">
                {lateCount}x
              </div>
              <div className="text-[10px] text-amber-700 mt-1 truncate font-medium">
                Cek telat →
              </div>
            </button>

            <button
              type="button"
              onClick={() => onOpenAttendanceHistory?.('ABSENT')}
              className="bg-[#FAF9F6] hover:bg-[#F3F2ED] border border-[#EFECE4] rounded-xl p-2.5 text-left transition cursor-pointer active:scale-95 group"
              title="Ketuk untuk melihat riwayat hari kerja & izin/alpa"
            >
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#71716A] truncate">
                Hari Kerja
              </div>
              <div className="text-lg font-bold tabular-nums text-[#18181B] mt-0.5 leading-none">
                {workDays}
              </div>
              <div className="text-[10px] text-sky-700 mt-1 truncate font-medium">
                Cek hari →
              </div>
            </button>
          </div>

          {/* Highlighted New Point Notification Strip */}
          {pendingPointsCount > 0 && (
            <button
              type="button"
              onClick={onOpenPendingPoints}
              className="w-full mt-2 bg-rose-50 hover:bg-rose-100/70 border border-rose-200 rounded-2xl px-3 py-2 flex items-center justify-between gap-2 text-left transition cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-6 h-6 rounded-lg bg-rose-600 text-white flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <div className="text-[11.5px] font-bold text-rose-900 truncate">
                    {pendingPointsCount} Poin Baru Perlu Dikonfirmasi
                  </div>
                  <div className="text-[10px] text-rose-700 truncate">
                    Ketuk untuk membaca detail sanksi/apresiasi
                  </div>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-semibold shrink-0">
                Konfirmasi →
              </span>
            </button>
          )}

          {/* Top Priority Announcement Strip */}
          {unreadAnnouncementsCount > 0 ? (
            <button
              type="button"
              onClick={onOpenAnnouncements}
              className="w-full mt-2 bg-amber-50 hover:bg-amber-100/70 border border-amber-200 rounded-2xl px-3 py-2.5 flex items-center justify-between gap-2.5 text-left transition-all cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <Megaphone className="w-4 h-4 stroke-[2]" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-amber-900">PENGUMUMAN BARU</span>
                    <span className="px-1.5 py-0.2 rounded-full bg-amber-200 text-amber-900 text-[9px] font-bold">
                      {unreadAnnouncementsCount} Belum Dibaca
                    </span>
                  </div>
                  <div className="text-[11px] font-medium text-[#3F3F3A] truncate mt-0.5">
                    {latestAnnouncementTitle}
                  </div>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-xl bg-amber-200/70 text-amber-950 text-[10.5px] font-semibold shrink-0 transition">
                Buka →
              </span>
            </button>
          ) : announcements && announcements.length > 0 ? (
            <button
              type="button"
              onClick={onOpenAnnouncements}
              className="w-full mt-2 bg-[#FAF9F6] hover:bg-[#F3F2ED] border border-[#E7E5DE] rounded-2xl px-3 py-2 flex items-center justify-between gap-2 text-left transition cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <Megaphone className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold text-[#18181B] truncate block">
                    {latestAnnouncementTitle}
                  </span>
                </div>
              </div>
              <span className="text-[10.5px] font-semibold text-[#71716A] shrink-0">
                Lihat →
              </span>
            </button>
          ) : null}
        </section>
        </div>

        {/* RIGHT COLUMN (Desktop): Hero Attendance & Refined Action Hub */}
        <div className="lg:col-span-7 space-y-3.5">
        <section className="bg-white border border-[#E7E5DE] rounded-2xl p-4 shadow-[0_1px_2px_rgba(20,20,19,0.04),0_8px_24px_-12px_rgba(20,20,19,0.08)] space-y-3 transition-all duration-300">
          <div className="flex items-center justify-between border-b border-[#EFECE4] pb-2.5">
            <span className="text-xs font-semibold text-[#3F3F3A] flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full ${activeShift ? 'bg-emerald-500 animate-pulse' : 'bg-[#18181B]'}`} />
              <span>Absensi Shift Hari Ini</span>
            </span>
            <span className="px-2 py-0.5 rounded-md bg-[#F3F2ED] text-[11px] font-semibold text-[#52524B] font-mono">
              {activeShift ? 'Shift Aktif Berjalan' : 'Siap Bertugas'}
            </span>
          </div>

          <div className="space-y-2">
            {isAttendanceBlocked && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-[11px] font-semibold text-rose-900 leading-relaxed">
                ⛔ {activeBlock.message}
              </div>
            )}
            {/* Absen Masuk */}
            <button
              type="button"
              data-tour="absen"
              onClick={handleClickCheckIn}
              disabled={Boolean(activeShift) || isAttendanceBlocked}
              className={`w-full px-4 py-3.5 rounded-xl flex items-center justify-between text-xs font-semibold transition ${
                activeShift || isAttendanceBlocked
                  ? 'bg-[#FAF9F6] text-[#6B6B64] border border-[#E7E5DE] cursor-not-allowed'
                  : 'force-white-text bg-gradient-to-b from-[#1F2937] to-[#111827] hover:from-[#273446] hover:to-[#161F2E] !text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_6px_18px_-4px_rgba(17,24,39,0.35)] active:scale-[0.98] cursor-pointer'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <LogIn className="w-4 h-4 shrink-0" />
                <span className="text-sm">
                  {isAttendanceBlocked
                    ? 'Absen Masuk Diblokir'
                    : activeShift
                    ? 'Sudah Absen Masuk'
                    : 'Absen Masuk Sekarang'}
                </span>
              </span>
              {!activeShift && !isAttendanceBlocked && (
                <span className="px-2.5 py-1 rounded-lg bg-white/15 !text-white text-[11px] font-medium shrink-0">
                  Foto Selfie →
                </span>
              )}
            </button>

            {/* Ambil Istirahat / Selesai Break */}
            <button
              type="button"
              onClick={handleClickBreak}
              disabled={!canClickBreak}
              className={`w-full px-4 py-2.5 rounded-xl flex items-center justify-between text-xs font-semibold transition border ${
                !canClickBreak
                  ? 'bg-[#FAF9F6] text-[#6B6B64] border-[#EFECE4] cursor-not-allowed'
                  : isOnBreak
                  ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-500 shadow-sm cursor-pointer animate-pulse'
                  : 'bg-[#FAF9F6] hover:bg-[#F3F2ED] text-[#18181B] border-[#E7E5DE] cursor-pointer active:scale-[0.98]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Coffee className="w-4 h-4 shrink-0" />
                <span className="text-xs sm:text-sm">
                  {isOnBreak
                    ? 'Selesai Istirahat (Break)'
                    : hasTakenBreak
                    ? 'Istirahat Selesai (1x/shift)'
                    : 'Ambil Istirahat'}
                </span>
              </span>
              <span className="font-mono text-xs font-semibold shrink-0">
                {isOnBreak
                  ? `${formatTimerSeconds(breakElapsedSec)} →`
                  : canClickBreak
                  ? 'Kuis & Foto →'
                  : '—'}
              </span>
            </button>

            {/* Absen Pulang (Hex fallback for older Android WebViews without oklch support) */}
            <button
              type="button"
              onClick={handleClickCheckOut}
              disabled={isAttendanceBlocked}
              style={
                !activeShift || isAttendanceBlocked
                  ? { backgroundColor: '#FAF9F6', borderColor: '#EFECE4', color: '#A1A1AA' }
                  : checkoutLock.locked
                  ? { backgroundColor: '#FAF9F6', borderColor: '#DFDDD4', color: '#52524B' }
                  : { backgroundColor: '#E11D48', borderColor: '#E11D48', color: '#FFFFFF' }
              }
              className={`w-full px-4 py-2.5 rounded-xl flex items-center justify-between text-xs font-semibold transition border ${
                !activeShift || isAttendanceBlocked
                  ? 'cursor-not-allowed'
                  : checkoutLock.locked
                  ? 'cursor-not-allowed'
                  : 'force-white-text shadow-sm active:scale-[0.98] cursor-pointer'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                {checkoutLock.locked || !activeShift || isAttendanceBlocked ? (
                  <Lock className="w-4 h-4 shrink-0 text-[#71716A]" />
                ) : (
                  <LogOut className="w-4 h-4 shrink-0" />
                )}
                <span className="text-xs sm:text-sm truncate">
                  {isAttendanceBlocked ? 'Absen Pulang Diblokir' : 'Absen Pulang (Check-Out)'}
                </span>
              </span>
              <span className="text-xs shrink-0 font-semibold">
                {!activeShift
                  ? '—'
                  : checkoutLock.locked
                  ? checkoutLock.unlockTimeStr
                    ? `Buka ${checkoutLock.unlockTimeStr}`
                    : 'Terkunci'
                  : 'Foto Selfie →'}
              </span>
            </button>
          </div>
        </section>

        {/* Dynamic Break Auth Code Card (Visible ONLY to authorized staff & Management) */}
        {(() => {
          return <BreakAuthGeneratorCard staffId={staff?.id} />;
        })()}

        {/* =========================================================
            3. HIGHLIGHT ACTIONS (2 Primary Cards)
           ========================================================= */}
        <div className="grid grid-cols-2 gap-3">
          {/* C. PENGAJUAN (Izin, Cuti, Sakit, Pulang Awal) */}
          <button
            type="button"
            data-tour="leave"
            onClick={onOpenStaffLeaveModal}
            className="bg-white hover:bg-[#FAF9F6] border border-[#E7E5DE] hover:border-[#C9C6BC] rounded-2xl p-3.5 text-left shadow-[0_1px_2px_rgba(20,20,19,0.04)] transition active:scale-[0.98] cursor-pointer flex items-start gap-3"
          >
            <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-semibold text-[#18181B] truncate">Pengajuan Izin</span>
                {leaveUpdateCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-sky-600 text-white font-bold text-[9px] shrink-0">
                    {leaveUpdateCount}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-[#71716A] mt-0.5 truncate">
                Izin, sakit, cuti
              </div>
            </div>
          </button>

          {/* D. SCAN QR TOILET */}
          <button
            type="button"
            data-tour="toilet-qr"
            onClick={onSelectToilet}
            className="bg-white hover:bg-[#FAF9F6] border border-[#E7E5DE] hover:border-[#C9C6BC] rounded-2xl p-3.5 text-left shadow-[0_1px_2px_rgba(20,20,19,0.04)] transition active:scale-[0.98] cursor-pointer flex items-start gap-3"
          >
            <div className="w-9 h-9 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center shrink-0">
              <QrCode className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-[#18181B] truncate">Cek Restroom</div>
              <div className="text-[11px] text-[#71716A] mt-0.5 truncate">
                Scan QR toilet
              </div>
            </div>
          </button>
        </div>

        {/* =========================================================
            4. GROUPED ACTION HUB (Clean Hairline List)
           ========================================================= */}
        <div className="bg-white border border-[#E7E5DE] rounded-2xl overflow-hidden divide-y divide-[#EFECE4] shadow-[0_1px_2px_rgba(20,20,19,0.04)]">
          <div className="px-4 py-2 bg-[#FAF9F6] text-[10px] font-black uppercase tracking-wider text-[#71716A]">Kehadiran &amp; Pengajuan</div>

          {/* E. PENGAJUAN & ABSEN LEMBUR */}
          <button
            type="button"
            data-tour="overtime"
            onClick={onOpenOvertimeModal}
            className={`w-full px-4 py-3 flex items-center justify-between gap-3 transition text-left cursor-pointer ${
              activeOvertime ? 'bg-violet-50/70 hover:bg-violet-50' : 'hover:bg-[#FAF9F6]'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                activeOvertime ? 'bg-violet-600 text-white' : 'bg-violet-100 text-violet-700'
              }`}>
                <Clock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#18181B] flex items-center gap-1.5">
                  <span>{activeOvertime ? 'Lembur Sedang Berjalan' : 'Pengajuan Lembur'}</span>
                  {activeOvertime && (
                    <span className="px-1.5 py-0.5 rounded bg-violet-600 text-white text-[9px] font-bold">LIVE</span>
                  )}
                </div>
                {activeOvertime && (
                  <div className="text-[11px] text-[#71716A] truncate">
                    Mulai {activeOvertime.start_time_hm} WITA • Ketuk untuk selesai
                  </div>
                )}
              </div>
            </div>
            <span className="text-xs font-medium text-[#71716A] shrink-0">{activeOvertime ? 'Selesai →' : '→'}</span>
          </button>

          {onOpenRosterModal && staff?.is_captain && (
            <button
              type="button"
              onClick={() => onOpenRosterModal('CAPTAIN')}
              className="w-full px-4 py-2.5 flex items-center justify-between gap-2 bg-amber-50 hover:bg-amber-100/80 border-b border-amber-200 text-left cursor-pointer"
            >
              <span className="text-[11px] font-bold text-amber-900">
                ⭐ Reminder Captain: pastikan Roster &amp; Station minggu depan sudah diajukan ke Management.
              </span>
              <span className="text-[10.5px] font-black text-amber-800 shrink-0">Cek →</span>
            </button>
          )}

          {/* Highlighted Top Card: Lapor Integritas & SOP (Rahasia & Berhadiah +Poin) */}
          <button
            type="button"
            data-tour="lapor-integritas"
            onClick={onOpenStaffReportModal}
            className="w-full px-4 py-3 flex items-center justify-between gap-3 bg-gradient-to-r from-rose-50 via-amber-50 to-white hover:from-rose-100/70 transition text-left cursor-pointer border-b-2 border-rose-200"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <ShieldAlert className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-black text-rose-950 flex items-center gap-1.5">
                  <span>Lapor Integritas &amp; SOP</span>
                </div>
                <div className="text-[10.5px] font-semibold text-rose-800/90 mt-0.5 truncate">
                  Rahasia &amp; terlindungi · Lihat pelanggaran/titip absen? Laporkan!
                </div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-black shrink-0">+Poin</span>
          </button>

          <div className="px-4 py-2 bg-[#FAF9F6] text-[10px] font-black uppercase tracking-wider text-[#71716A]">Jadwal, Station &amp; SOP</div>

          {/* C2. JADWAL ROSTER & CAPTAIN ROSTER */}
          {onOpenRosterModal && (staff?.is_captain || (!String(staff?.division || '').toLowerCase().includes('management') && !String(staff?.role || '').toLowerCase().includes('view only'))) && (
            <button
              type="button"
              data-tour="roster"
              onClick={() => onOpenRosterModal(incomingSwapCount > 0 ? 'MY' : (staff?.is_captain ? 'CAPTAIN' : 'MY'))}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#FAF9F6] transition text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <Calendar className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#18181B] flex items-center gap-1.5 flex-wrap">
                    <span>{staff?.is_captain ? 'Roster Divisi' : 'Jadwal Saya'}</span>
                    {staff?.is_captain && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9.5px] font-bold">
                        Captain
                      </span>
                    )}
                    {incomingSwapCount > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold animate-pulse">
                        {incomingSwapCount} ACC Tukar Shift
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <span className="text-xs text-[#71716A] shrink-0">→</span>
            </button>
          )}

          {onOpenSopModal && (
            <button
              type="button"
              data-tour="sop"
              onClick={onOpenSopModal}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#FAF9F6] transition text-left cursor-pointer border-t border-[#F0EFE9]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                  <BookOpen className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#18181B]">SOP AND RULES</div>
                  <div className="text-[10.5px] text-[#71716A] truncate">
                    SOP divisi, tata tertib, grooming &amp; sanksi
                  </div>
                </div>
              </div>
              <span className="text-xs text-[#71716A] shrink-0">→</span>
            </button>
          )}

          {onOpenShiftDetails && (
            <button
              type="button"
              data-tour="shift-details"
              onClick={onOpenShiftDetails}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#FAF9F6] transition text-left cursor-pointer border-t border-[#F0EFE9]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#18181B]">Shift Details</div>
                  <div className="text-[10.5px] text-[#71716A] truncate">
                    Shift, lantai, piket &amp; jadwal 1 minggu ke depan
                  </div>
                </div>
              </div>
              <span className="text-xs text-[#71716A] shrink-0">→</span>
            </button>
          )}

          {onOpenFloorPlan && isLuckyCatServer(staff?.venue, staff?.division) && (
            <button
              type="button"
              data-tour="floor-plan"
              onClick={onOpenFloorPlan}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#FAF9F6] transition text-left cursor-pointer border-t border-[#F0EFE9]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#18181B] flex items-center gap-1.5 flex-wrap">
                    <span>{staff?.is_captain ? 'Atur Station & Denah' : 'Denah & Station Saya'}</span>
                    {myStation?.stationName && (
                      <span
                        className="px-1.5 py-0.5 rounded text-[9.5px] font-black text-slate-950"
                        style={{ background: myStation.color || '#D4AF37' }}
                      >
                        {myStation.stationName}{myStation.note ? ` · ${myStation.note}` : ''}
                      </span>
                    )}
                  </div>
                  {myStation?.targets?.length > 0 && (
                    <div className="text-[10.5px] text-[#71716A] truncate mt-0.5">
                      Area: {getNodeLabelsText(normalizeFloorKey(myStation.floor), myStation.targets)}
                    </div>
                  )}
                </div>
              </div>
              <span className="text-xs text-[#71716A] shrink-0">→</span>
            </button>
          )}

          {/* D2. APRESIASI TIM */}
          {onOpenKudosModal && (
            <button
              type="button"
              onClick={onOpenKudosModal}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#FAF9F6] transition text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <Star className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#18181B]">Apresiasi Tim</div>
                </div>
              </div>
              <span className="text-xs text-[#71716A] shrink-0">→</span>
            </button>
          )}

          {/* B. KUIS MINGGUAN (LuckyCat) / LEADERBOARD (JP) */}
          {String(staff?.venue || '').toLowerCase().includes('lucky') ? (
            <button
              type="button"
              onClick={onOpenStaffQuizModal}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#FAF9F6] transition text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <BookOpen className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#18181B]">Kuis Mingguan</div>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 text-[10.5px] font-semibold shrink-0">Wajib 1x</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenLeaderboard}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#FAF9F6] transition text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <Crown className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#18181B]">Leaderboard Tim</div>
                </div>
              </div>
              <span className="text-xs text-[#71716A] shrink-0">→</span>
            </button>
          )}

          <div className="px-4 py-2 bg-[#FAF9F6] text-[10px] font-black uppercase tracking-wider text-[#71716A]">Lainnya</div>

          {/* D3. SARAN, MASUKAN & IDE */}
          {onOpenSuggestionModal && (
            <button
              type="button"
              onClick={onOpenSuggestionModal}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#FAF9F6] transition text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                  <Lightbulb className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#18181B]">Saran, Masukan &amp; Ide</div>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[10.5px] font-semibold shrink-0">+Poin</span>
            </button>
          )}

          {/* A. LAPOR INTEGRITAS (Moved to top highlighted banner) */}
        </div>

        {/* =========================================================
            5. PENGUMUMAN & LEADERBOARD (Warm Light Compact Cards)
           ========================================================= */}
        <div className="space-y-2.5 pt-1">
          {/* Pengumuman Operasional */}
          <button
            type="button"
            onClick={onOpenAnnouncements}
            className={`w-full rounded-2xl p-3.5 flex items-center justify-between gap-2.5 text-left active:scale-[0.99] transition cursor-pointer border shadow-[0_1px_2px_rgba(20,20,19,0.04)] ${
              unreadAnnouncementsCount > 0
                ? 'bg-amber-50 hover:bg-amber-100/70 border-amber-200'
                : 'bg-white hover:bg-[#FAF9F6] border-[#E7E5DE]'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <Megaphone className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-[#18181B]">Pengumuman</span>
                  {unreadAnnouncementsCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-amber-200 text-amber-900 text-[9.5px] font-bold">
                      {unreadAnnouncementsCount} Baru
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[#71716A] truncate mt-0.5">
                  {latestAnnouncementTitle}
                </div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-xl text-[10.5px] font-semibold shrink-0 border bg-[#FAF9F6] text-[#18181B] border-[#E7E5DE]">
              Baca →
            </span>
          </button>

          {/* Leaderboard Tim (LuckyCat) */}
          {String(staff?.venue || '').toLowerCase().includes('lucky') && (
            <button
              type="button"
              onClick={onOpenLeaderboard}
              className="w-full bg-white hover:bg-[#FAF9F6] active:scale-[0.99] border border-amber-200 rounded-2xl p-3.5 flex items-center justify-between gap-2.5 text-left shadow-[0_1px_2px_rgba(20,20,19,0.04)] transition-all duration-200 cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <Crown className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#18181B] flex items-center gap-1.5">
                    <span>Leaderboard &amp; Peringkat Juara</span>
                  </div>
                  <div className="text-[11px] text-[#71716A] truncate mt-0.5">
                    Klasemen kedisiplinan &amp; perolehan poin tim
                  </div>
                </div>
              </div>
              <span className="px-3 py-1.5 rounded-xl bg-amber-100 text-amber-900 font-semibold text-[11px] shrink-0">
                Cek Juara →
              </span>
            </button>
          )}

          {/* Live Monitoring Dashboard (Only if OM/AM Management Role) */}
          {isManagementRole && onOpenMonitoring && (
            <button
              type="button"
              onClick={onOpenMonitoring}
              className="w-full bg-white hover:bg-[#FAF9F6] border border-[#E7E5DE] rounded-2xl p-3.5 flex items-center justify-between text-xs font-semibold text-[#18181B] transition cursor-pointer shadow-[0_1px_2px_rgba(20,20,19,0.04)]"
            >
              <span className="flex items-center gap-2.5">
                <Eye className="w-4 h-4 text-emerald-700" />
                <span>Pantau Laporan &amp; Live Dashboard Manajer</span>
              </span>
              <span className="text-emerald-700 font-semibold text-xs">Buka →</span>
            </button>
          )}

          {/* Bantuan Akses Izin HP (Discreet Troubleshooting Helper) */}
          <button
            type="button"
            onClick={() => setPermModalOpen(true)}
            className="w-full py-2 px-3 rounded-xl bg-[#141821] hover:bg-[#1a202c] border border-white/5 text-slate-400 hover:text-slate-200 text-[10.5px] font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <Smartphone className="w-3.5 h-3.5 text-blue-400" />
            <span>Kamera atau GPS bermasalah? <strong>Cek Izin Perangkat HP</strong></span>
          </button>
        </div>
        </div>
      </div>

      {/* SHIFT CONFIRMATION MODAL (for Check-In) */}
      {shiftModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#191d26] border border-white/15 rounded-3xl w-full max-w-sm p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">Konfirmasi Shift Masuk</h3>
              <button
                type="button"
                onClick={() => setShiftModalOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              {availableSchedules.map((sch) => {
                const isSelected =
                  selectedShiftChoice?.start_time === sch.start_time &&
                  selectedShiftChoice?.end_time === sch.end_time;
                const isFlex9 = sch.start_time === 'FLEXIBLE' || sch.name?.includes('Fleksibel 9');
                return (
                  <button
                    key={sch.id || `${sch.name || sch.shift_name}-${sch.start_time}-${sch.end_time}`}
                    type="button"
                    onClick={() => setSelectedShiftChoice(sch)}
                    className={`w-full p-3 rounded-2xl border text-left flex items-center justify-between transition cursor-pointer ${
                      isSelected
                        ? (isFlex9 ? 'bg-purple-500/20 border-purple-400 text-white shadow-md' : 'bg-emerald-500/15 border-emerald-400 text-white')
                        : 'bg-[#131720] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-bold flex items-center gap-1.5">
                        {isFlex9 && <Zap className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0" />}
                        <span>{sch.name || sch.shift_name || 'Shift Kerja'}</span>
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {isFlex9 ? '⚡ Bebas Masuk Jam Berapapun (Target 9 Jam Kerja)' : `${sch.start_time} - ${sch.end_time} WITA`}
                      </div>
                    </div>
                    {isSelected && <CheckCircle2 className={`w-5 h-5 ${isFlex9 ? 'text-purple-400' : 'text-emerald-400'}`} />}
                  </button>
                );
              })}
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShiftModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-[#232938] text-slate-300 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmCheckInShift}
                className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold cursor-pointer"
              >
                Lanjut Kamera →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* REAL PHOTO PROFILE MODAL (Gallery Upload Only, NO Emoji Presets) */}
      {photoModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#191d26] border border-white/15 rounded-3xl w-full max-w-sm p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">Ganti Foto Profil</h3>
              <button
                type="button"
                onClick={() => setPhotoModalOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col items-center gap-3">
              <div className="w-28 h-28 rounded-3xl bg-[#131720] border-2 border-dashed border-white/20 overflow-hidden flex items-center justify-center">
                {photoPreview ? (
                  <img
                    src={photoPreview}
                    alt="Preview Foto Profil"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-2xl font-black text-slate-400">
                    {getInitials(staff?.name)}
                  </span>
                )}
              </div>

              <div className="w-full bg-amber-500/10 border border-amber-400/35 rounded-2xl p-3 text-center">
                <p className="text-xs font-bold text-amber-200 leading-relaxed">
                  pastikan memakai foto asli, bukan gambar, dan bukan object lain
                </p>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleGalleryFileChange}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-2.5 px-4 rounded-2xl bg-[#232938] hover:bg-[#2c3345] border border-white/15 text-slate-100 text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Upload className="w-4 h-4 text-indigo-400" />
                <span>Pilih Foto Wajah dari Galeri</span>
              </button>

              {photoError && (
                <p className="text-xs text-rose-400 font-semibold text-center">{photoError}</p>
              )}
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPhotoModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-[#232938] text-slate-300 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveProfilePhoto}
                disabled={savingPhoto || !photoPreview || !photoPreview.startsWith('data:image/')}
                className="flex-1 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-45 text-white text-xs font-extrabold transition cursor-pointer"
              >
                {savingPhoto ? 'Menyimpan...' : 'Simpan Foto'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STAFF BIODATA / DATA DIRI MODAL */}
      {biodataModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSaveBiodata}
            className="bg-[#191d26] border border-white/15 rounded-t-3xl sm:rounded-3xl w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="p-4 border-b border-white/10 flex items-center justify-between bg-[#131720]">
              <div>
                <h3 className="text-sm font-black text-white">🪪 Data Diri Karyawan</h3>
                <p className="text-[11px] text-slate-400">Lengkapi data KTP, kontak darurat, dan rekening aktif</p>
              </div>
              <button
                type="button"
                onClick={() => setBiodataModalOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3 text-xs">
              <div>
                <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">No. KTP (NIK) *</label>
                <input
                  type="text"
                  required
                  value={biodataForm.no_ktp}
                  onChange={(e) => setBiodataForm((p) => ({ ...p, no_ktp: e.target.value }))}
                  placeholder="Contoh: 5171012345670001"
                  className="w-full bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-white font-semibold"
                />
              </div>

              <div>
                <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Nama Lengkap (Sesuai KTP) *</label>
                <input
                  type="text"
                  required
                  value={biodataForm.nama_lengkap}
                  onChange={(e) => setBiodataForm((p) => ({ ...p, nama_lengkap: e.target.value }))}
                  placeholder="Nama lengkap sesuai KTP"
                  className="w-full bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-white font-semibold"
                />
              </div>

              <div>
                <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Alamat Sekarang (Domisili) *</label>
                <textarea
                  rows={2}
                  required
                  value={biodataForm.alamat_sekarang}
                  onChange={(e) => setBiodataForm((p) => ({ ...p, alamat_sekarang: e.target.value }))}
                  placeholder="Alamat tempat tinggal saat ini..."
                  className="w-full bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-white font-semibold"
                />
              </div>

              <div>
                <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">
                  No. Telp Darurat (Orangtua / Saudara / Pasangan / Teman) *
                </label>
                <input
                  type="text"
                  required
                  value={biodataForm.telp_darurat}
                  onChange={(e) => setBiodataForm((p) => ({ ...p, telp_darurat: e.target.value }))}
                  placeholder="Contoh: 08123456789 (Ibu / Pasangan)"
                  className="w-full bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-white font-semibold"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Tanggal Mulai Bergabung *</label>
                  <input
                    type="date"
                    required
                    value={biodataForm.tanggal_bergabung}
                    onChange={(e) => setBiodataForm((p) => ({ ...p, tanggal_bergabung: e.target.value }))}
                    className="w-full bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-white font-semibold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Outlet *</label>
                  <select
                    required
                    value={biodataForm.outlet}
                    onChange={(e) => setBiodataForm((p) => ({ ...p, outlet: e.target.value }))}
                    className="w-full bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-white font-semibold"
                  >
                    <option value="JP Karaoke">JP (JP Karaoke)</option>
                    <option value="LuckyCat">LC (LuckyCat)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Nama Bank (Wajib Aktif) *</label>
                <input
                  type="text"
                  required
                  value={biodataForm.nama_bank}
                  onChange={(e) => setBiodataForm((p) => ({ ...p, nama_bank: e.target.value }))}
                  placeholder="Contoh: BCA / BRI / Mandiri / BNI"
                  className="w-full bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-white font-semibold"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Nama Rekening (Wajib Aktif) *</label>
                  <input
                    type="text"
                    required
                    value={biodataForm.nama_rekening}
                    onChange={(e) => setBiodataForm((p) => ({ ...p, nama_rekening: e.target.value }))}
                    placeholder="Atas nama rekening"
                    className="w-full bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-white font-semibold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Nomor Rekening (Wajib Aktif) *</label>
                  <input
                    type="text"
                    required
                    value={biodataForm.nomor_rekening}
                    onChange={(e) => setBiodataForm((p) => ({ ...p, nomor_rekening: e.target.value }))}
                    placeholder="Contoh: BCA 1234567890"
                    className="w-full bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-white font-semibold"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] font-black uppercase text-slate-400 block mb-1">Foto KTP (Kamera / Galeri) *</label>
                <input
                  ref={ktpInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleKtpFileChange}
                  className="hidden"
                />
                {biodataForm.foto_ktp_url && (
                  <div className="mb-2 rounded-xl overflow-hidden border border-slate-700 bg-black/40 max-h-44 flex items-center justify-center">
                    <img src={biodataForm.foto_ktp_url} alt="Foto KTP" className="max-h-44 w-auto object-contain" />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => ktpInputRef.current?.click()}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#232938] hover:bg-[#2c3345] border border-white/15 text-slate-100 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Camera className="w-4 h-4 text-emerald-400" />
                  <span>{biodataForm.foto_ktp_url ? 'Ganti Foto KTP (Kamera / Galeri)' : 'Ambil / Pilih Foto KTP'}</span>
                </button>
              </div>
            </div>

            <div className="p-4 border-t border-white/10 flex gap-2 bg-[#131720]">
              <button
                type="button"
                onClick={() => setBiodataModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-[#232938] text-slate-300 text-xs font-bold cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={savingBiodata}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
              >
                {savingBiodata ? 'Menyimpan...' : 'Simpan Data Diri'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Device Permission Helper Modal */}
      <DevicePermissionModal
        isOpen={permModalOpen}
        onClose={() => setPermModalOpen(false)}
      />

      {/* Staff Theme Customization Modal */}
      <StaffThemeModal
        isOpen={themeModalOpen}
        onClose={() => setThemeModalOpen(false)}
        staff={staff}
        currentThemeId={staffTheme?.id}
        onSelectTheme={(theme) => {
          setStaffTheme(theme);
          setToastMessage(`Tema ${theme.name} diterapkan! ${theme.icon}`);
        }}
      />

      {/* Staff Bio Customization Modal */}
      <StaffBioModal
        isOpen={bioModalOpen}
        staff={staff}
        currentBio={staffBio}
        onClose={() => setBioModalOpen(false)}
        onSuccess={(newBio) => {
          setStaffBio(newBio);
          setToastMessage('Bio profil berhasil diperbarui! ✨');
        }}
      />

      {/* Staff Public Profile Modal (When visiting colleague dashboard) */}
      <StaffPublicProfileModal
        isOpen={Boolean(visitedStaffId)}
        staffId={visitedStaffId}
        visitorStaff={staff}
        isManager={false}
        onClose={() => setVisitedStaffId(null)}
      />

      {/* Staff Mampir Modal (Explore & Visit Any Colleague Profile) */}
      <StaffMampirModal
        isOpen={mampirModalOpen}
        currentStaff={staff}
        onClose={() => setMampirModalOpen(false)}
        onSelectStaff={(target) => {
          setVisitedStaffId(target.id || target.uuid);
        }}
      />

      <StaffOnboardingTour
        staff={staff}
        isOpen={showTour}
        onFinish={() => setShowTour(false)}
        isLuckyCatServer={isLuckyCatServer(staff?.venue, staff?.division)}
      />
    </div>
  );
}
