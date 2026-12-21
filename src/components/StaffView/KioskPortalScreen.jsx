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
  HelpCircle,
  Home,
  User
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
  const [activeNavTab, setActiveNavTab] = useState('HOME');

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

  const todayDateLabel = (() => {
    try {
      return new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Makassar',
        weekday: 'long',
        day: 'numeric',
        month: 'long'
      }).format(now).toUpperCase();
    } catch {
      return '';
    }
  })();

  const activeFloorLabel = todayRosterEntry?.floor || detectedShift?.floor || (myStation?.floor ? (normalizeFloorKey(myStation.floor) === 'lt1' ? 'Lt. 1' : 'Lt. 3') : '');
  const shiftHeadline = [staff?.division || staff?.role || 'Staff', activeFloorLabel].filter(Boolean).join(' · ');
  const shiftLabelName = todayRosterEntry?.isSplit
    ? 'SPLIT (2x)'
    : todayRosterEntry?.isCustom
    ? (todayRosterEntry?.label || 'Custom')
    : (todayRosterEntry?.label || detectedShift?.name || '');
  const piketLabel = todayRosterEntry?.note && !String(todayRosterEntry.note).toLowerCase().includes('custom by manager')
    ? String(todayRosterEntry.note).trim()
    : '';
  const firstName = String(staff?.name || 'Staff').trim().split(/\s+/)[0] || 'Staff';

  return (
    <div className="min-h-screen bg-[#121212] text-[#F6F5F2] pb-28 relative overflow-x-hidden">
      <div className="max-w-md lg:max-w-[980px] mx-auto px-5 pt-5 pb-6 space-y-5 relative z-10">
        {toastMessage && (
          <div className="bg-[#1E1E1E] border border-[#D4AF37]/40 text-[#F6F5F2] text-xs font-medium px-4 py-3 rounded-[14px] shadow-xl flex items-center justify-between gap-2">
            <span className="leading-snug">{toastMessage}</span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              className="text-[#A9A7A0] hover:text-[#F6F5F2] shrink-0 p-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="flex items-center justify-between pb-4 border-b border-[#292929] gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="bg-[#30291A] p-[7px] rounded-[10px] shrink-0 flex items-center justify-center">
              <Clock className="w-[18px] h-[18px] text-[#D4AF37]" />
            </div>
            <div className="min-w-0">
              <div className="text-[16px] font-semibold leading-[20px] tracking-[-0.35px] text-[#F6F5F2] truncate">
                Staff Portal
              </div>
              <div className="text-[10px] font-mono text-[#A9A7A0] leading-tight">
                {formatWitaTimeOnly(now)}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isVip ? (
              <span className="px-2.5 py-1 rounded-full bg-[#30291A] text-[#D4AF37] text-[10px] font-bold tracking-[1.2px] inline-flex items-center gap-1">
                <Crown className="w-3 h-3" />
                <span>VIP OWNER</span>
              </span>
            ) : (
              <span className="text-[10px] font-semibold tracking-[1.4px] uppercase text-[#A9A7A0]">
                {staff?.venue || 'LUCKYCAT'}
              </span>
            )}
          </div>
        </div>

        {activeNavTab === 'HOME' && (
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold leading-[14px] tracking-[1.35px] uppercase text-[#A9A7A0]">
                  {todayDateLabel}
                </div>
                <h1 className={`text-[32px] sm:text-[34px] font-semibold leading-[38px] tracking-[-1.4px] truncate mt-1 ${streakTier.nameGold ? 'text-[#D4AF37]' : 'text-[#F6F5F2]'}`}>
                  Hi, {firstName}.
                </h1>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="bg-[#282828] px-3 py-2 rounded-[20px] inline-flex items-center gap-[7px] text-[12px] font-medium leading-[16px] text-[#D9D5CA] whitespace-nowrap">
                  <span
                    className={`w-[6px] h-[6px] rounded-[3px] ${
                      isOnBreak
                        ? 'bg-[#D4AF37] animate-pulse'
                        : isOnDuty
                        ? 'bg-emerald-400 animate-pulse'
                        : 'bg-[#B6B2A6]'
                    }`}
                  />
                  <span>{isOnBreak ? 'Istirahat' : isOnDuty ? 'On shift' : 'Off shift'}</span>
                </span>
              </div>
            </div>

            {(isAttendanceBlocked || pendingPointsCount > 0 || unreadAnnouncementsCount > 0 || !biodataComplete || incomingSwapCount > 0 || (onOpenRosterModal && staff?.is_captain)) && (
              <div className="space-y-2">
                {isAttendanceBlocked && (
                  <div className="p-3.5 rounded-[14px] bg-rose-500/15 border border-rose-500/35 text-[11.5px] font-medium text-rose-200 leading-relaxed">
                    ⛔ {activeBlock.message}
                  </div>
                )}

                {pendingPointsCount > 0 && (
                  <button
                    type="button"
                    onClick={onOpenPendingPoints}
                    className="w-full bg-rose-500/15 hover:bg-rose-500/20 border border-rose-500/35 rounded-[14px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[12px] font-semibold text-rose-100 truncate">
                          {pendingPointsCount} Poin Baru Perlu Dikonfirmasi
                        </div>
                        <div className="text-[10.5px] text-rose-200/80 truncate">Ketuk untuk membaca detail</div>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-rose-200 shrink-0">Cek →</span>
                  </button>
                )}

                {unreadAnnouncementsCount > 0 && (
                  <button
                    type="button"
                    onClick={onOpenAnnouncements}
                    className="w-full bg-[#30291A] hover:bg-[#3A3120] border border-[#D4AF37]/30 rounded-[14px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Megaphone className="w-4 h-4 text-[#D4AF37] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-[#D4AF37]">
                          {unreadAnnouncementsCount} Pengumuman Baru
                        </div>
                        <div className="text-[11.5px] text-[#F6F5F2] truncate">{latestAnnouncementTitle}</div>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-[8px] bg-[#D4AF37] text-[#121212] text-[10.5px] font-bold shrink-0">
                      Baca
                    </span>
                  </button>
                )}

                {!biodataComplete && (
                  <button
                    type="button"
                    data-tour="biodata"
                    onClick={() => setBiodataModalOpen(true)}
                    className="w-full bg-[#1E1E1E] hover:bg-[#252525] border border-[#D4AF37]/35 rounded-[14px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="w-4 h-4 text-[#D4AF37] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[12px] font-semibold text-[#F6F5F2]">Isi Data Diri (Wajib)</div>
                        <div className="text-[10.5px] text-[#A9A7A0] truncate">KTP, alamat, kontak darurat &amp; rekening</div>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-[#D4AF37] shrink-0">Isi →</span>
                  </button>
                )}

                {incomingSwapCount > 0 && onOpenRosterModal && (
                  <button
                    type="button"
                    onClick={() => onOpenRosterModal('MY')}
                    className="w-full bg-rose-500/15 hover:bg-rose-500/20 border border-rose-500/35 rounded-[14px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition cursor-pointer"
                  >
                    <span className="text-[12px] font-semibold text-rose-100">
                      {incomingSwapCount} Ajuan Tukar Shift Menunggu ACC Kamu
                    </span>
                    <span className="text-[11px] font-semibold text-rose-200 shrink-0">Buka →</span>
                  </button>
                )}

                {onOpenRosterModal && staff?.is_captain && (
                  <button
                    type="button"
                    onClick={() => onOpenRosterModal('CAPTAIN')}
                    className="w-full bg-[#1E1E1E] hover:bg-[#252525] border border-[#292929] rounded-[14px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition cursor-pointer"
                  >
                    <span className="text-[11px] font-medium text-[#D4AF37]">
                      ⭐ Reminder Captain: cek Roster &amp; Station minggu depan.
                    </span>
                    <span className="text-[11px] font-semibold text-[#F6F5F2] shrink-0">Cek →</span>
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-7 space-y-3.5">
                <section className="bg-[#1E1E1E] rounded-[16px] p-5 relative overflow-hidden space-y-[18px]">
                  <img
                    src="/figma-radar.svg"
                    alt=""
                    aria-hidden="true"
                    className="pointer-events-none select-none absolute right-0 top-0 h-[152px] w-[150px] opacity-95"
                  />

                  <div className="relative z-10 space-y-2">
                    <div className="flex items-center gap-[7px]">
                      <Clock className="w-[15px] h-[15px] text-[#D4AF37]" />
                      <span className="text-[10px] font-bold leading-[15px] tracking-[1.45px] uppercase text-[#D4AF37]">
                        {activeShift ? 'SHIFT AKTIF' : 'TIME CLOCK'}
                      </span>
                    </div>
                    <div>
                      <div className="text-[28px] font-semibold leading-[34px] tracking-[-0.8px] text-[#F6F5F2]">
                        {shiftHeadline}
                      </div>
                      <div className="text-[13px] font-normal leading-[20px] text-[#A9A7A0] mt-0.5">
                        {shiftStartLabel === 'FLEXIBLE'
                          ? 'Fleksibel • Target 9 Jam Kerja'
                          : `Hari ini${shiftLabelName ? ` · ${shiftLabelName}` : ''}, ${shiftStartLabel}–${shiftEndLabel} WITA`}
                      </div>
                    </div>
                  </div>

                  <div className="relative z-10 flex flex-wrap items-center gap-2">
                    {myStation?.stationName && (
                      <span className="bg-[#30291A] px-[9px] py-[7px] rounded-[8px] inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#D4AF37]">
                        <MapPin className="w-[14px] h-[14px]" />
                        <span>{myStation.stationName}{myStation.note ? ` · ${myStation.note}` : ''}</span>
                      </span>
                    )}
                    {piketLabel && (
                      <span className="bg-[#30291A] px-[9px] py-[7px] rounded-[8px] inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#D4AF37]">
                        <Sparkles className="w-[14px] h-[14px]" />
                        <span>{piketLabel}</span>
                      </span>
                    )}
                    <span className="bg-[#292929] px-[9px] py-[7px] rounded-[8px] inline-flex items-center gap-1.5 text-[11px] font-medium text-[#D7D3C9]">
                      <MapPin className="w-[14px] h-[14px] text-[#D7D3C9]" />
                      <span>Lokasi GPS</span>
                    </span>
                    <span className="bg-[#292929] px-[9px] py-[7px] rounded-[8px] inline-flex items-center gap-1.5 text-[11px] font-medium text-[#D7D3C9]">
                      <Camera className="w-[14px] h-[14px] text-[#D7D3C9]" />
                      <span>Foto Selfie</span>
                    </span>
                  </div>

                  {myStation?.targets?.length > 0 && (
                    <div className="relative z-10 text-[11px] text-[#A9A7A0] bg-[#171717] border border-[#292929] rounded-[10px] px-3 py-2 flex items-center justify-between gap-2">
                      <span className="truncate">
                        Area Station: <strong className="text-[#F6F5F2]">{getNodeLabelsText(normalizeFloorKey(myStation.floor), myStation.targets)}</strong>
                      </span>
                      {onOpenFloorPlan && (
                        <button
                          type="button"
                          onClick={onOpenFloorPlan}
                          className="text-[#D4AF37] font-semibold shrink-0 cursor-pointer"
                        >
                          Denah ↗
                        </button>
                      )}
                    </div>
                  )}

                  <div className="relative z-10 space-y-2.5">
                    {!activeShift ? (
                      <>
                        <button
                          type="button"
                          data-tour="absen"
                          onClick={handleClickCheckIn}
                          disabled={isAttendanceBlocked}
                          className={`w-full py-[16px] px-3 rounded-[12px] flex items-center justify-center gap-[9px] text-[15px] font-bold leading-[20px] transition ${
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
                          onClick={handleClickBreak}
                          disabled={!canClickBreak}
                          className={`w-full px-4 py-3 rounded-[12px] flex items-center justify-between text-[13px] font-semibold transition ${
                            !canClickBreak
                              ? 'bg-[#292929] text-[#A9A7A0] cursor-not-allowed'
                              : isOnBreak
                              ? 'bg-[#D4AF37] text-[#121212] cursor-pointer animate-pulse'
                              : 'bg-[#292929] hover:bg-[#333333] text-[#F6F5F2] cursor-pointer'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <Coffee className="w-4 h-4" />
                            <span>
                              {isOnBreak
                                ? 'Selesai Istirahat'
                                : hasTakenBreak
                                ? 'Istirahat Selesai (1x/shift)'
                                : 'Ambil Istirahat'}
                            </span>
                          </span>
                          <span className="font-mono text-xs">
                            {isOnBreak ? `${formatTimerSeconds(breakElapsedSec)} →` : canClickBreak ? 'Foto →' : '—'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={handleClickCheckOut}
                          disabled={isAttendanceBlocked}
                          className={`w-full py-[15px] px-4 rounded-[12px] flex items-center justify-between text-[14px] font-bold transition ${
                            isAttendanceBlocked
                              ? 'bg-[#292929] text-[#A9A7A0] cursor-not-allowed'
                              : checkoutLock.locked
                              ? 'bg-[#292929] text-[#A9A7A0] cursor-not-allowed'
                              : 'bg-[#D4AF37] hover:bg-[#DFBD4F] text-[#121212] cursor-pointer active:scale-[0.98]'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            {checkoutLock.locked || isAttendanceBlocked ? <Lock className="w-4 h-4" /> : <LogOut className="w-4 h-4" />}
                            <span>{isAttendanceBlocked ? 'Absen Pulang Diblokir' : 'Absen Pulang'}</span>
                          </span>
                          <span className="text-xs font-semibold">
                            {checkoutLock.locked
                              ? checkoutLock.unlockTimeStr
                                ? `Buka ${checkoutLock.unlockTimeStr}`
                                : 'Terkunci'
                              : 'Foto Selfie →'}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                </section>

                <BreakAuthGeneratorCard staffId={staff?.id} />
              </div>

              <div className="lg:col-span-5 space-y-4">
                <div>
                  <h2 className="text-[20px] font-semibold leading-[26px] tracking-[-0.48px] text-[#F6F5F2] mb-[14px]">
                    Aksi Cepat
                  </h2>
                  <div className="grid grid-cols-2 gap-[12px]">
                    <button
                      type="button"
                      data-tour="leave"
                      onClick={onOpenStaffLeaveModal}
                      className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[16px] px-[14px] py-[13px] min-h-[109px] flex flex-col justify-between gap-[10px] text-left transition cursor-pointer"
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="bg-[#2C2922] p-[7px] rounded-[9px] inline-flex">
                          <FileText className="w-[18px] h-[18px] text-[#D4AF37]" />
                        </span>
                        {leaveUpdateCount > 0 ? (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#D4AF37] text-[#121212] text-[9px] font-bold">
                            {leaveUpdateCount}
                          </span>
                        ) : (
                          <span className="text-[#A9A7A0] text-sm">↗</span>
                        )}
                      </div>
                      <div>
                        <div className="text-[14px] font-semibold leading-[19px] tracking-[-0.15px] text-[#F6F5F2]">
                          Pengajuan Izin
                        </div>
                        <div className="text-[11px] leading-[16px] text-[#A9A7A0] mt-[2px]">
                          Izin, sakit &amp; cuti
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      data-tour="roster"
                      onClick={() => onOpenRosterModal ? onOpenRosterModal(incomingSwapCount > 0 ? 'MY' : (staff?.is_captain ? 'CAPTAIN' : 'MY')) : setActiveNavTab('ROSTER')}
                      className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[16px] px-[14px] py-[13px] min-h-[109px] flex flex-col justify-between gap-[10px] text-left transition cursor-pointer"
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="bg-[#2C2922] p-[7px] rounded-[9px] inline-flex">
                          <Calendar className="w-[18px] h-[18px] text-[#D4AF37]" />
                        </span>
                        {incomingSwapCount > 0 ? (
                          <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[9px] font-bold">
                            {incomingSwapCount}
                          </span>
                        ) : (
                          <span className="text-[#A9A7A0] text-sm">↗</span>
                        )}
                      </div>
                      <div>
                        <div className="text-[14px] font-semibold leading-[19px] tracking-[-0.15px] text-[#F6F5F2]">
                          {staff?.is_captain ? 'Roster Divisi' : 'Jadwal Roster'}
                        </div>
                        <div className="text-[11px] leading-[16px] text-[#A9A7A0] mt-[2px]">
                          Lihat shift mingguan
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      data-tour="points"
                      onClick={handleClickPointsCard}
                      className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[16px] px-[14px] py-[13px] min-h-[109px] flex flex-col justify-between gap-[10px] text-left transition cursor-pointer"
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="bg-[#2C2922] p-[7px] rounded-[9px] inline-flex">
                          <ShieldAlert className="w-[18px] h-[18px] text-[#D4AF37]" />
                        </span>
                        <span className="text-[#A9A7A0] text-sm">↗</span>
                      </div>
                      <div>
                        <div className="text-[14px] font-semibold leading-[19px] tracking-[-0.15px] text-[#F6F5F2]">
                          Poin Disiplin
                        </div>
                        <div className={`text-[11px] leading-[16px] mt-[2px] font-semibold ${pointTotal > 0 ? 'text-emerald-400' : pointTotal < 0 ? 'text-rose-400' : 'text-[#A9A7A0]'}`}>
                          Total: {pointTotal > 0 ? `+${pointTotal}` : pointTotal} poin
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={onOpenLeaderboard}
                      className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[16px] px-[14px] py-[13px] min-h-[109px] flex flex-col justify-between gap-[10px] text-left transition cursor-pointer"
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="bg-[#2C2922] p-[7px] rounded-[9px] inline-flex">
                          <Trophy className="w-[18px] h-[18px] text-[#D4AF37]" />
                        </span>
                        <span className="text-[#A9A7A0] text-sm">↗</span>
                      </div>
                      <div>
                        <div className="text-[14px] font-semibold leading-[19px] tracking-[-0.15px] text-[#F6F5F2]">
                          Leaderboard
                        </div>
                        <div className="text-[11px] leading-[16px] text-[#A9A7A0] mt-[2px]">
                          Peringkat tim
                        </div>
                      </div>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={handleClickPointsCard}
                    className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[14px] p-3 text-left transition cursor-pointer"
                  >
                    <div className="text-[10px] font-semibold uppercase tracking-[0.8px] text-[#A9A7A0]">Poin</div>
                    <div className={`text-[20px] font-semibold tabular-nums mt-1 ${pointTotal > 0 ? 'text-emerald-400' : pointTotal < 0 ? 'text-rose-400' : 'text-[#D4AF37]'}`}>
                      {pointTotal > 0 ? `+${pointTotal}` : pointTotal}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAttendanceHistory?.('LATE')}
                    className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[14px] p-3 text-left transition cursor-pointer"
                  >
                    <div className="text-[10px] font-semibold uppercase tracking-[0.8px] text-[#A9A7A0]">Telat</div>
                    <div className="text-[20px] font-semibold tabular-nums text-[#F6F5F2] mt-1">{lateCount}x</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAttendanceHistory?.('ABSENT')}
                    className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[14px] p-3 text-left transition cursor-pointer"
                  >
                    <div className="text-[10px] font-semibold uppercase tracking-[0.8px] text-[#A9A7A0]">Hadir</div>
                    <div className="text-[20px] font-semibold tabular-nums text-[#F6F5F2] mt-1">{workDays}</div>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeNavTab === 'ROSTER' && (
          <div className="space-y-5">
            <div>
              <div className="text-[10px] font-semibold tracking-[1.35px] uppercase text-[#A9A7A0]">
                JADWAL &amp; AREA
              </div>
              <h2 className="text-[28px] font-semibold leading-[34px] tracking-[-0.8px] text-[#F6F5F2] mt-1">
                Roster &amp; Denah
              </h2>
            </div>

            <div className="bg-[#1E1E1E] rounded-[16px] overflow-hidden divide-y divide-[#292929]">
              {onOpenShiftDetails && (
                <button
                  type="button"
                  data-tour="shift-details"
                  onClick={onOpenShiftDetails}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#242424] transition text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="bg-[#2C2922] p-2 rounded-[10px] shrink-0">
                      <Clock className="w-[18px] h-[18px] text-[#D4AF37]" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-semibold text-[#F6F5F2]">Shift Details</div>
                      <div className="text-[11px] text-[#A9A7A0] truncate">
                        {shiftHeadline} · {shiftStartLabel === 'FLEXIBLE' ? 'Fleksibel 9 Jam' : `${shiftStartLabel}–${shiftEndLabel} WITA`}
                      </div>
                    </div>
                  </div>
                  <span className="text-[#A9A7A0] text-sm shrink-0">↗</span>
                </button>
              )}

              {onOpenFloorPlan && isLuckyCatServer(staff?.venue, staff?.division) && (
                <button
                  type="button"
                  data-tour="floor-plan"
                  onClick={onOpenFloorPlan}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#242424] transition text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="bg-[#2C2922] p-2 rounded-[10px] shrink-0">
                      <MapPin className="w-[18px] h-[18px] text-[#D4AF37]" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-semibold text-[#F6F5F2] flex items-center gap-2 flex-wrap">
                        <span>{staff?.is_captain ? 'Atur Station & Denah' : 'Denah & Station Saya'}</span>
                        {myStation?.stationName && (
                          <span className="px-2 py-0.5 rounded-[6px] bg-[#30291A] text-[#D4AF37] text-[10px] font-bold">
                            {myStation.stationName}{myStation.note ? ` · ${myStation.note}` : ''}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#A9A7A0] truncate">
                        {myStation?.targets?.length > 0
                          ? `Area: ${getNodeLabelsText(normalizeFloorKey(myStation.floor), myStation.targets)}`
                          : 'Lihat penugasan meja & area kerja'}
                      </div>
                    </div>
                  </div>
                  <span className="text-[#A9A7A0] text-sm shrink-0">↗</span>
                </button>
              )}

              {onOpenRosterModal && (staff?.is_captain || (!String(staff?.division || '').toLowerCase().includes('management') && !String(staff?.role || '').toLowerCase().includes('view only'))) && (
                <button
                  type="button"
                  onClick={() => onOpenRosterModal(incomingSwapCount > 0 ? 'MY' : (staff?.is_captain ? 'CAPTAIN' : 'MY'))}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#242424] transition text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="bg-[#2C2922] p-2 rounded-[10px] shrink-0">
                      <Calendar className="w-[18px] h-[18px] text-[#D4AF37]" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-semibold text-[#F6F5F2] flex items-center gap-2 flex-wrap">
                        <span>{staff?.is_captain ? 'Roster Divisi & Tukar Shift' : 'Jadwal Saya & Tukar Shift'}</span>
                        {staff?.is_captain && (
                          <span className="px-1.5 py-0.5 rounded bg-[#30291A] text-[#D4AF37] text-[9.5px] font-bold">Captain</span>
                        )}
                        {incomingSwapCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-[9.5px] font-bold">
                            {incomingSwapCount} ACC
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#A9A7A0] truncate">Jadwal mingguan &amp; pengajuan tukar shift</div>
                    </div>
                  </div>
                  <span className="text-[#A9A7A0] text-sm shrink-0">↗</span>
                </button>
              )}

              {onOpenSopModal && (
                <button
                  type="button"
                  data-tour="sop"
                  onClick={onOpenSopModal}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#242424] transition text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="bg-[#2C2922] p-2 rounded-[10px] shrink-0">
                      <BookOpen className="w-[18px] h-[18px] text-[#D4AF37]" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-semibold text-[#F6F5F2]">SOP AND RULES</div>
                      <div className="text-[11px] text-[#A9A7A0] truncate">SOP divisi, tata tertib, grooming &amp; sanksi</div>
                    </div>
                  </div>
                  <span className="text-[#A9A7A0] text-sm shrink-0">↗</span>
                </button>
              )}
            </div>
          </div>
        )}

        {activeNavTab === 'ACTIVITY' && (
          <div className="space-y-5">
            <div>
              <div className="text-[10px] font-semibold tracking-[1.35px] uppercase text-[#A9A7A0]">
                OPERASIONAL &amp; REKOR
              </div>
              <h2 className="text-[28px] font-semibold leading-[34px] tracking-[-0.8px] text-[#F6F5F2] mt-1">
                Aktivitas
              </h2>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <button type="button" onClick={handleClickPointsCard} className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[14px] p-3 text-left cursor-pointer">
                <div className="text-[10px] font-semibold uppercase tracking-[0.8px] text-[#A9A7A0]">Total Poin</div>
                <div className={`text-[22px] font-semibold tabular-nums mt-1 ${pointTotal > 0 ? 'text-emerald-400' : pointTotal < 0 ? 'text-rose-400' : 'text-[#D4AF37]'}`}>
                  {pointTotal > 0 ? `+${pointTotal}` : pointTotal}
                </div>
              </button>
              <button type="button" onClick={() => onOpenAttendanceHistory?.('LATE')} className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[14px] p-3 text-left cursor-pointer">
                <div className="text-[10px] font-semibold uppercase tracking-[0.8px] text-[#A9A7A0]">Telat</div>
                <div className="text-[22px] font-semibold tabular-nums text-[#F6F5F2] mt-1">{lateCount}x</div>
              </button>
              <button type="button" onClick={() => onOpenAttendanceHistory?.('ABSENT')} className="bg-[#1E1E1E] hover:bg-[#242424] rounded-[14px] p-3 text-left cursor-pointer">
                <div className="text-[10px] font-semibold uppercase tracking-[0.8px] text-[#A9A7A0]">Hari Kerja</div>
                <div className="text-[22px] font-semibold tabular-nums text-[#F6F5F2] mt-1">{workDays}</div>
              </button>
            </div>

            <div className="bg-[#1E1E1E] rounded-[16px] overflow-hidden divide-y divide-[#292929]">
              <button
                type="button"
                data-tour="lapor-integritas"
                onClick={onOpenStaffReportModal}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#242424] transition text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="bg-[#30291A] p-2 rounded-[10px] shrink-0">
                    <ShieldAlert className="w-[18px] h-[18px] text-[#D4AF37]" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-[#F6F5F2]">Lapor Integritas &amp; SOP</div>
                    <div className="text-[11px] text-[#A9A7A0] truncate">Rahasia &amp; terlindungi · Titip absen/pelanggaran</div>
                  </div>
                </div>
                <span className="px-2 py-1 rounded-[8px] bg-[#30291A] text-[#D4AF37] text-[10px] font-bold shrink-0">+Poin</span>
              </button>

              <button
                type="button"
                data-tour="toilet-qr"
                onClick={onSelectToilet}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#242424] transition text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="bg-[#2C2922] p-2 rounded-[10px] shrink-0">
                    <QrCode className="w-[18px] h-[18px] text-[#D4AF37]" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-[#F6F5F2]">Cek Restroom (Scan QR)</div>
                    <div className="text-[11px] text-[#A9A7A0] truncate">Laporan kebersihan toilet</div>
                  </div>
                </div>
                <span className="text-[#A9A7A0] text-sm shrink-0">↗</span>
              </button>

              <button
                type="button"
                data-tour="overtime"
                onClick={onOpenOvertimeModal}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#242424] transition text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="bg-[#2C2922] p-2 rounded-[10px] shrink-0">
                    <Clock className="w-[18px] h-[18px] text-[#D4AF37]" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-[#F6F5F2] flex items-center gap-2">
                      <span>{activeOvertime ? 'Lembur Sedang Berjalan' : 'Pengajuan Lembur'}</span>
                      {activeOvertime && (
                        <span className="px-1.5 py-0.5 rounded bg-[#D4AF37] text-[#121212] text-[9px] font-bold">LIVE</span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#A9A7A0] truncate">
                      {activeOvertime ? `Mulai ${activeOvertime.start_time_hm} WITA` : 'Mulai/selesai & lembur susulan'}
                    </div>
                  </div>
                </div>
                <span className="text-[#A9A7A0] text-sm shrink-0">↗</span>
              </button>

              <button
                type="button"
                onClick={onOpenAnnouncements}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#242424] transition text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="bg-[#2C2922] p-2 rounded-[10px] shrink-0">
                    <Megaphone className="w-[18px] h-[18px] text-[#D4AF37]" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-[#F6F5F2] flex items-center gap-2">
                      <span>Pengumuman</span>
                      {unreadAnnouncementsCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#D4AF37] text-[#121212] text-[9.5px] font-bold">
                          {unreadAnnouncementsCount} Baru
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#A9A7A0] truncate">{latestAnnouncementTitle}</div>
                  </div>
                </div>
                <span className="text-[#A9A7A0] text-sm shrink-0">↗</span>
              </button>

              {String(staff?.venue || '').toLowerCase().includes('lucky') && (
                <button
                  type="button"
                  onClick={onOpenStaffQuizModal}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#242424] transition text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="bg-[#2C2922] p-2 rounded-[10px] shrink-0">
                      <BookOpen className="w-[18px] h-[18px] text-[#D4AF37]" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-semibold text-[#F6F5F2]">Kuis Mingguan</div>
                      <div className="text-[11px] text-[#A9A7A0] truncate">Wajib 1x seminggu</div>
                    </div>
                  </div>
                  <span className="px-2 py-1 rounded-[8px] bg-[#30291A] text-[#D4AF37] text-[10px] font-bold shrink-0">Wajib</span>
                </button>
              )}

              {onOpenKudosModal && (
                <button
                  type="button"
                  onClick={onOpenKudosModal}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#242424] transition text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="bg-[#2C2922] p-2 rounded-[10px] shrink-0">
                      <Star className="w-[18px] h-[18px] text-[#D4AF37]" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-semibold text-[#F6F5F2]">Apresiasi Tim</div>
                      <div className="text-[11px] text-[#A9A7A0] truncate">Kirim bintang ke rekan kerja</div>
                    </div>
                  </div>
                  <span className="text-[#A9A7A0] text-sm shrink-0">↗</span>
                </button>
              )}

              {onOpenSuggestionModal && (
                <button
                  type="button"
                  onClick={onOpenSuggestionModal}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#242424] transition text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="bg-[#2C2922] p-2 rounded-[10px] shrink-0">
                      <Lightbulb className="w-[18px] h-[18px] text-[#D4AF37]" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-semibold text-[#F6F5F2]">Saran, Masukan &amp; Ide</div>
                      <div className="text-[11px] text-[#A9A7A0] truncate">Berhadiah poin plus jika dijalankan</div>
                    </div>
                  </div>
                  <span className="px-2 py-1 rounded-[8px] bg-[#30291A] text-[#D4AF37] text-[10px] font-bold shrink-0">+Poin</span>
                </button>
              )}
            </div>
          </div>
        )}

        {activeNavTab === 'PROFILE' && (
          <div className="space-y-5">
            <div>
              <div className="text-[10px] font-semibold tracking-[1.35px] uppercase text-[#A9A7A0]">
                AKUN &amp; PENGATURAN
              </div>
              <h2 className="text-[28px] font-semibold leading-[34px] tracking-[-0.8px] text-[#F6F5F2] mt-1">
                Profil Saya
              </h2>
            </div>

            <div className="bg-[#1E1E1E] rounded-[16px] p-4 flex items-center gap-4">
              <StreakAvatar
                photo={staff?.profile_photo_url}
                name={staff?.name}
                streak={currentStreak}
                isVip={isVip}
                size="md"
                themeRing={staffTheme?.avatarRing}
                onClick={handleOpenPhotoModal}
              >
                <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#D4AF37] text-[#121212] flex items-center justify-center border-2 border-[#1E1E1E] shadow z-30 pointer-events-none">
                  <Pencil className="w-2.5 h-2.5" />
                </span>
              </StreakAvatar>
              <div className="min-w-0 flex-1">
                <div className="text-[17px] font-semibold text-[#F6F5F2] truncate">{staff?.name || 'Staff'}</div>
                <div className="text-[12px] text-[#A9A7A0] truncate">{staff?.venue} · {staff?.division || staff?.role}</div>
                <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                  <span className="px-2 py-0.5 rounded-full bg-[#292929] text-[#D7D3C9] text-[10px] font-semibold">
                    {currentStreak} Hari Streak
                  </span>
                  {staffBio ? (
                    <button type="button" onClick={() => setBioModalOpen(true)} className="text-[11px] text-[#A9A7A0] italic truncate cursor-pointer hover:text-[#D4AF37]">
                      "{staffBio}"
                    </button>
                  ) : (
                    <button type="button" onClick={() => setBioModalOpen(true)} className="text-[10.5px] text-[#D4AF37] font-medium cursor-pointer">
                      + Tulis bio
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="bg-[#1E1E1E] rounded-[16px] overflow-hidden divide-y divide-[#292929]">
              <button
                type="button"
                onClick={() => setBiodataModalOpen(true)}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#242424] transition text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="bg-[#2C2922] p-2 rounded-[10px] shrink-0">
                    <FileText className="w-[18px] h-[18px] text-[#D4AF37]" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-[#F6F5F2]">Data Diri &amp; Rekening</div>
                    <div className="text-[11px] text-[#A9A7A0] truncate">KTP, alamat, kontak darurat &amp; bank</div>
                  </div>
                </div>
                <span className={`px-2 py-1 rounded-[8px] text-[10px] font-bold shrink-0 ${biodataComplete ? 'bg-[#2C2922] text-emerald-400' : 'bg-[#30291A] text-[#D4AF37]'}`}>
                  {biodataComplete ? 'Lengkap' : 'Wajib Diisi'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleOpenPhotoModal}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#242424] transition text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="bg-[#2C2922] p-2 rounded-[10px] shrink-0">
                    <Camera className="w-[18px] h-[18px] text-[#D4AF37]" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-[#F6F5F2]">Foto Profil</div>
                    <div className="text-[11px] text-[#A9A7A0] truncate">Ganti avatar tampilan portal</div>
                  </div>
                </div>
                <span className="text-[#A9A7A0] text-sm shrink-0">↗</span>
              </button>

              <div className="relative px-4 py-3.5" ref={moodContainerRef}>
                <button
                  type="button"
                  onClick={() => setMoodDropdownOpen((prev) => !prev)}
                  disabled={savingMood}
                  className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="bg-[#2C2922] w-[34px] h-[34px] rounded-[10px] flex items-center justify-center text-base shrink-0">
                      {currentMood || '😶'}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-semibold text-[#F6F5F2]">Mood Hari Ini</div>
                      <div className="text-[11px] text-[#A9A7A0]">Ketuk untuk memilih emoji mood</div>
                    </div>
                  </div>
                  <span className="text-[#D4AF37] text-xs font-semibold shrink-0">Ubah</span>
                </button>
                {moodDropdownOpen && (
                  <div className="mt-3 bg-[#171717] border border-[#292929] rounded-[14px] p-2 grid grid-cols-4 gap-1.5">
                    {MOOD_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => handleSelectMood(emoji)}
                        className={`h-10 rounded-[10px] text-lg flex items-center justify-center transition cursor-pointer ${
                          currentMood === emoji ? 'bg-[#30291A] border border-[#D4AF37]' : 'bg-[#1E1E1E] hover:bg-[#292929]'
                        }`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleToggleLiteMode}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#242424] transition text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="bg-[#2C2922] p-2 rounded-[10px] shrink-0">
                    <Zap className="w-[18px] h-[18px] text-[#D4AF37]" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-[#F6F5F2]">Mode Lite</div>
                    <div className="text-[11px] text-[#A9A7A0] truncate">Lebih ringan &amp; hemat baterai di HP</div>
                  </div>
                </div>
                <span className={`px-2 py-1 rounded-[8px] text-[10px] font-bold shrink-0 ${liteMode ? 'bg-[#D4AF37] text-[#121212]' : 'bg-[#292929] text-[#A9A7A0]'}`}>
                  {liteMode ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowTour(true)}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#242424] transition text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="bg-[#2C2922] p-2 rounded-[10px] shrink-0">
                    <HelpCircle className="w-[18px] h-[18px] text-[#D4AF37]" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-[#F6F5F2]">Panduan Portal</div>
                    <div className="text-[11px] text-[#A9A7A0] truncate">Putar ulang tur singkat fitur utama</div>
                  </div>
                </div>
                <span className="text-[#A9A7A0] text-sm shrink-0">↗</span>
              </button>

              <button
                type="button"
                onClick={() => setPermModalOpen(true)}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#242424] transition text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="bg-[#2C2922] p-2 rounded-[10px] shrink-0">
                    <Smartphone className="w-[18px] h-[18px] text-[#D4AF37]" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-[#F6F5F2]">Cek Izin Perangkat HP</div>
                    <div className="text-[11px] text-[#A9A7A0] truncate">Kamera atau GPS bermasalah?</div>
                  </div>
                </div>
                <span className="text-[#A9A7A0] text-sm shrink-0">↗</span>
              </button>

              {isManagementRole && onOpenMonitoring && (
                <button
                  type="button"
                  onClick={onOpenMonitoring}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#242424] transition text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="bg-[#2C2922] p-2 rounded-[10px] shrink-0">
                      <Eye className="w-[18px] h-[18px] text-[#D4AF37]" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-semibold text-[#F6F5F2]">Live Dashboard Manajer</div>
                      <div className="text-[11px] text-[#A9A7A0] truncate">Pantau laporan operasional</div>
                    </div>
                  </div>
                  <span className="text-[#D4AF37] text-xs font-semibold shrink-0">Buka →</span>
                </button>
              )}

              <button
                type="button"
                onClick={onLogout}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-rose-500/10 transition text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="bg-[#2E1D1D] p-2 rounded-[10px] shrink-0">
                    <LogOut className="w-[18px] h-[18px] text-rose-400" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-rose-300">Keluar</div>
                    <div className="text-[11px] text-[#A9A7A0] truncate">Logout dari akun Staff Portal</div>
                  </div>
                </div>
                <span className="text-[#A9A7A0] text-sm shrink-0">→</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <nav className="fixed bottom-0 inset-x-0 z-40 bg-[#171717] border-t border-[#292929] min-h-[76px] px-3 pt-2 pb-[max(12px,env(safe-area-inset-bottom))]">
        <div className="max-w-md lg:max-w-[980px] mx-auto flex items-center">
          {[
            { key: 'HOME', label: 'Home', Icon: Home, badge: pendingPointsCount > 0 },
            { key: 'ROSTER', label: 'Roster', Icon: Calendar, badge: incomingSwapCount > 0 },
            { key: 'ACTIVITY', label: 'Aktivitas', Icon: Clock, badge: unreadAnnouncementsCount > 0 || Boolean(activeOvertime) },
            { key: 'PROFILE', label: 'Profil', Icon: User, badge: !biodataComplete }
          ].map((navItem) => {
            const { key, label, badge } = navItem;
            const active = activeNavTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setActiveNavTab(key);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="flex-1 min-h-[56px] flex flex-col items-center justify-center gap-1 cursor-pointer relative"
              >
                <span className={`relative px-[13px] py-[6px] rounded-[12px] flex items-center justify-center transition ${active ? 'bg-[#312A1B]' : 'bg-transparent'}`}>
                  {React.createElement(navItem.Icon, {
                    className: `w-[20px] h-[20px] ${active ? 'text-[#D4AF37]' : 'text-[#A9A7A0]'}`
                  })}
                  {badge && (
                    <span className="absolute top-1 right-2 w-2 h-2 rounded-full bg-[#D4AF37]" />
                  )}
                </span>
                <span className={`text-[11px] leading-[14px] ${active ? 'font-semibold text-[#D4AF37]' : 'font-medium text-[#A9A7A0]'}`}>
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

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
