import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ChevronLeft,
  Edit3,
  Camera,
  Clock,
  CheckCircle2,
  AlertTriangle,
  XCircle
} from 'lucide-react';
import {
  getStaffAttendanceHistory,
  getStaffAuditTrail,
  getPoints,
  createStaffPoint,
  getLeaveRequests,
  reviewLeaveRequest,
  getStaffDayAdjustments,
  saveStaffDayAdjustment,
  updateShiftRecord,
  deleteShift,
  updateStaffAssignmentApi,
  resetStaffPin,
  toggleStaffStatus,
  getRosterAudit,
  isShiftUnexcusedLate
} from '../../utils/api';
import { getOperationalDateYMD, formatWitaTimeOnly, formatWitaDateOnly } from '../../utils/time';
import { readManagerCache, writeManagerCache } from '../../utils/managerLocalCache';
import { ManualShiftModal } from './ShiftEditModals';
import { showToast } from '../Common/Toast';

function getInitials(name = '') {
  return String(name)
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'ST';
}

function addDaysYmd(ymd, delta) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

const DIVISIONS = ['Server', 'Cashier', 'Bar', 'Kitchen', 'Storage Staff', 'Cleaning Service', 'Security', 'Floor'];
const VENUES = ['LuckyCat', 'JP Karaoke'];

export default function ManagerStaffTrailView({
  staff,
  shifts = [],
  adminPin = '',
  isReadOnly = false,
  isStrictViewOnly = false,
  onBack,
  onDataChanged,
  onInspectPhoto
}) {
  const todayYmd = getOperationalDateYMD();
  const monthKey = todayYmd.slice(0, 7);

  const trailCacheKey = staff?.id ? `staff_trail_${staff.id}_${monthKey}` : '';
  const initialTrail = trailCacheKey ? readManagerCache(trailCacheKey) : null;

  const [historyShifts, setHistoryShifts] = useState(() => initialTrail?.historyShifts || []);
  const [auditLogs, setAuditLogs] = useState(() => initialTrail?.auditLogs || []);
  const [staffPoints, setStaffPoints] = useState(() => initialTrail?.staffPoints || []);
  const [pendingLeaves, setPendingLeaves] = useState(() => initialTrail?.pendingLeaves || []);
  const [approvedLeaves, setApprovedLeaves] = useState(() => initialTrail?.approvedLeaves || []);
  const [dailyMatrix, setDailyMatrix] = useState(() => initialTrail?.dailyMatrix || {});
  const [dayAdjustment, setDayAdjustment] = useState(() => initialTrail?.dayAdjustment || 0);
  const [loading, setLoading] = useState(() => !initialTrail);
  const [busyAction, setBusyAction] = useState('');
  const [selectedDate, setSelectedDate] = useState(todayYmd);
  const [manualModalOpen, setManualModalOpen] = useState(false);

  // Control states
  const [checkinInput, setCheckinInput] = useState('');
  const [checkoutInput, setCheckoutInput] = useState('');
  const [lateChoice, setLateChoice] = useState('KEEP'); // 'KEEP' | 'CLEAR'
  const [adjDaysInput, setAdjDaysInput] = useState(0);
  const [adjReason, setAdjReason] = useState('Bonus hari (event)');
  const [customPoints, setCustomPoints] = useState('');
  const [customPointReason, setCustomPointReason] = useState('');
  const [showCustomPts, setShowCustomPts] = useState(false);

  const [editDiv, setEditDiv] = useState(staff?.division || 'Server');
  const [editVenue, setEditVenue] = useState(staff?.venue || 'LuckyCat');
  const [editRole, setEditRole] = useState(staff?.role || 'staff');

  const canMutate = !isReadOnly && !isStrictViewOnly;

  const loadStaffDetail = useCallback(async () => {
    if (!staff?.id) return;
    const cached = trailCacheKey ? readManagerCache(trailCacheKey) : null;
    if (cached) {
      setHistoryShifts(cached.historyShifts || []);
      setAuditLogs(cached.auditLogs || []);
      setStaffPoints(cached.staffPoints || []);
      setPendingLeaves(cached.pendingLeaves || []);
      setApprovedLeaves(cached.approvedLeaves || []);
      setDailyMatrix(cached.dailyMatrix || {});
      setDayAdjustment(cached.dayAdjustment || 0);
      setAdjDaysInput(cached.dayAdjustment || 0);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const start14 = addDaysYmd(todayYmd, -13);
      const [hist, trail, pts, leaves, adjs, rosterAuditRes] = await Promise.all([
        getStaffAttendanceHistory(staff.id, monthKey).catch(() => ({ shifts: [] })),
        getStaffAuditTrail(staff.id).catch(() => []),
        getPoints().catch(() => []),
        getLeaveRequests().catch(() => []),
        getStaffDayAdjustments(monthKey).catch(() => []),
        getRosterAudit({ startDate: start14, endDate: todayYmd }).catch(() => null)
      ]);

      const histList = Array.isArray(hist?.shifts) ? hist.shifts : Array.isArray(hist) ? hist : [];
      setHistoryShifts(histList);
      const trailList = Array.isArray(trail?.logs) ? trail.logs : Array.isArray(trail?.auditLogs) ? trail.auditLogs : Array.isArray(trail) ? trail : [];
      setAuditLogs(trailList);

      const idStr = String(staff.id);
      const uuidStr = staff.uuid ? String(staff.uuid) : '';

      const ptsList = Array.isArray(pts?.points) ? pts.points : Array.isArray(pts) ? pts : [];
      const myPts = ptsList.filter(
        (p) => String(p.staff_id) === idStr || (uuidStr && String(p.staff_id) === uuidStr)
      );
      setStaffPoints(myPts);

      const leavesList = Array.isArray(leaves?.requests) ? leaves.requests : Array.isArray(leaves) ? leaves : [];
      const myLeaves = leavesList.filter(
        (l) => String(l.staff_id) === idStr || (uuidStr && String(l.staff_id) === uuidStr)
      );
      const myPendingLeaves = myLeaves.filter((l) => String(l.status || '').toUpperCase() === 'PENDING');
      const myApprovedLeaves = myLeaves.filter((l) => String(l.status || '').toUpperCase() === 'APPROVED');
      setPendingLeaves(myPendingLeaves);
      setApprovedLeaves(myApprovedLeaves);

      const auditRow = (rosterAuditRes?.rows || []).find(
        (r) => String(r.staffId || '') === idStr || (uuidStr && String(r.staffId || '') === uuidStr)
      );
      const nextDailyMatrix = auditRow?.dailyMatrix || {};
      setDailyMatrix(nextDailyMatrix);

      const adjList = Array.isArray(adjs?.adjustments) ? adjs.adjustments : Array.isArray(adjs) ? adjs : [];
      const myAdj = adjList.find(
        (a) => String(a.staff_id) === idStr || (uuidStr && String(a.staff_id) === uuidStr)
      );
      const adjVal = Number(myAdj?.adjustment_days) || 0;
      setDayAdjustment(adjVal);
      setAdjDaysInput(adjVal);

      if (trailCacheKey) {
        writeManagerCache(trailCacheKey, {
          historyShifts: histList,
          auditLogs: trailList,
          staffPoints: myPts,
          pendingLeaves: myPendingLeaves,
          approvedLeaves: myApprovedLeaves,
          dailyMatrix: nextDailyMatrix,
          dayAdjustment: adjVal
        });
      }
    } finally {
      setLoading(false);
    }
  }, [staff?.id, staff?.uuid, monthKey, todayYmd, trailCacheKey]);

  useEffect(() => {
    setEditDiv(staff?.division || 'Server');
    setEditVenue(staff?.venue || 'LuckyCat');
    setEditRole(staff?.role || 'staff');
    setSelectedDate(todayYmd);
    loadStaffDetail();
  }, [staff, loadStaffDetail, todayYmd]);

  const allMyShifts = useMemo(() => {
    const idStr = String(staff?.id || '');
    const uuidStr = staff?.uuid ? String(staff.uuid) : '';
    const map = new Map();
    for (const s of [...shifts, ...historyShifts]) {
      if (String(s.staff_id) === idStr || (uuidStr && String(s.staff_id) === uuidStr)) {
        map.set(s.id, s);
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.checkin_time || b.check_in_time || 0) - new Date(a.checkin_time || a.check_in_time || 0)
    );
  }, [shifts, historyShifts, staff]);

  const getSDate = (s) => s.date || s.shift_date || (s.checkin_time || s.check_in_time || '').slice(0, 10);
  const todayShift = useMemo(
    () => allMyShifts.find((s) => getSDate(s) === todayYmd) || null,
    [allMyShifts, todayYmd]
  );
  const selectedShift = useMemo(
    () => allMyShifts.find((s) => getSDate(s) === selectedDate) || null,
    [allMyShifts, selectedDate]
  );

  useEffect(() => {
    if (selectedShift) {
      const ci = selectedShift.checkin_time || selectedShift.check_in_time;
      const co = selectedShift.checkout_time || selectedShift.check_out_time;
      setCheckinInput(ci ? formatWitaTimeOnly(ci) : '');
      setCheckoutInput(co ? formatWitaTimeOnly(co) : '');
      const hasLate = isShiftUnexcusedLate(selectedShift);
      setLateChoice(hasLate ? 'KEEP' : 'CLEAR');
    } else {
      setCheckinInput('');
      setCheckoutInput('');
      setLateChoice('KEEP');
    }
  }, [selectedShift]);

  const pointsBalance = useMemo(
    () =>
      staffPoints.reduce((sum, p) => {
        const val = Number(p.points) || 0;
        const signed = String(p.point_type || '').toUpperCase() === 'VIOLATION' ? -Math.abs(val) : val;
        return sum + signed;
      }, 0),
    [staffPoints]
  );

  const combinedManagerLogs = useMemo(() => {
    const items = [];
    for (const log of auditLogs || []) {
      items.push({
        id: log.id || `aud_${items.length}`,
        cls: 'in',
        ts: new Date(log.created_at || 0).getTime(),
        dateText: log.created_at ? formatWitaDateOnly(log.created_at).slice(0, 6) : '—',
        title: log.action || log.title || 'Aktivitas Manajer',
        desc: `${log.actor || 'Manager'} · ${log.reason || log.details || '-'}`
      });
    }
    for (const pt of staffPoints || []) {
      const isViolation = String(pt.point_type || '').toUpperCase() === 'VIOLATION';
      const val = Math.abs(Number(pt.points) || 0);
      const rawDate = pt.created_at || (pt.wita_date ? `${pt.wita_date}T12:00:00+08:00` : '');
      items.push({
        id: pt.id || `pt_${items.length}`,
        cls: isViolation ? 'dng' : 'ok',
        ts: rawDate ? new Date(rawDate).getTime() : 0,
        dateText: pt.created_at
          ? formatWitaDateOnly(pt.created_at).slice(0, 6)
          : pt.wita_date
          ? pt.wita_date.slice(5)
          : '—',
        title: `Poin ${isViolation ? `−${val}` : `+${val}`} (${isViolation ? 'Pelanggaran' : 'Apresiasi'})`,
        desc: `${pt.given_by || 'Manager'} · ${pt.reason || '-'}`
      });
    }
    return items.sort((a, b) => b.ts - a.ts);
  }, [auditLogs, staffPoints]);

  const classifyShiftLate = (sh) => {
    if (!sh) return 'NONE';
    const lateStatus = String(sh.late_status || '').toUpperCase();
    const flags = Array.isArray(sh.flags) ? sh.flags : [];
    if (
      lateStatus === 'APPROVED' ||
      lateStatus === 'EXCUSED' ||
      lateStatus === 'CLEARED_BY_MANAGER' ||
      flags.some((f) => /EXCUSED|CLEARED/i.test(String(f)))
    ) {
      return 'ACC_FULL';
    }
    if (lateStatus === 'PARTIAL_APPROVED' || flags.some((f) => /PARTIAL/i.test(String(f)))) {
      return 'ACC_PARTIAL';
    }
    if (lateStatus === 'REJECTED') {
      return 'REJECTED';
    }
    if (isShiftUnexcusedLate(sh)) {
      return 'UNEXCUSED';
    }
    return 'NONE';
  };

  const getNoShiftDayInfo = useCallback(
    (ymd) => {
      const lv = (approvedLeaves || []).find((l) => {
        const sD = String(l.approved_start_date || l.start_date || '').slice(0, 10);
        const eD = String(l.approved_end_date || l.end_date || sD).slice(0, 10);
        return sD && ymd >= sD && ymd <= eD;
      });
      if (lv) {
        const cat = String(lv.category || lv.type || 'IZIN').toUpperCase();
        const shortLbl = cat.includes('SAKIT') ? 'Sakit' : cat.includes('CUTI') ? 'Cuti' : 'Izin';
        return {
          st: 'leave',
          microLabel: shortLbl,
          label: `${cat} (ACC Manager)`,
          reason: lv.reason || 'Disetujui oleh Manager'
        };
      }
      const dm = dailyMatrix?.[ymd];
      const dmStatus = String(dm?.status || '').toUpperCase();
      if (dmStatus === 'ALPA') {
        return {
          st: 'alpa',
          microLabel: 'ALPA',
          label: 'ALPHA (Tidak Masuk)',
          reason: dm?.rosterLabel ? `Jadwal Roster: ${dm.rosterLabel}` : 'Terjadwal masuk tetapi tidak ada absensi'
        };
      }
      if (dmStatus === 'OFF' || dmStatus === 'LIBUR') {
        return {
          st: 'off',
          microLabel: 'OFF',
          label: 'OFF (Jadwal Libur)',
          reason: 'Hari libur sesuai roster'
        };
      }
      if (['SAKIT', 'IZIN', 'CUTI'].includes(dmStatus)) {
        const shortLbl = dmStatus === 'SAKIT' ? 'Sakit' : dmStatus === 'CUTI' ? 'Cuti' : 'Izin';
        return {
          st: 'leave',
          microLabel: shortLbl,
          label: `${dmStatus} (ACC Manager)`,
          reason: dm?.rosterLabel || 'Disetujui di roster'
        };
      }
      if (ymd === todayYmd) {
        return {
          st: 'off',
          microLabel: '—',
          label: 'Belum masuk / belum mulai shift',
          reason: dm?.rosterLabel ? `Jadwal hari ini: ${dm.rosterLabel}` : 'Belum ada catatan absensi hari ini'
        };
      }
      return {
        st: 'off',
        microLabel: 'OFF',
        label: 'OFF / Tidak Ada Jadwal Masuk',
        reason: 'Tidak terjadwal masuk pada tanggal ini'
      };
    },
    [approvedLeaves, dailyMatrix, todayYmd]
  );

  const days14 = useMemo(() => {
    const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
    const list = [];
    for (let i = 13; i >= 0; i--) {
      const ymd = addDaysYmd(todayYmd, -i);
      const dObj = new Date(`${ymd}T12:00:00Z`);
      const sh = allMyShifts.find((s) => getSDate(s) === ymd);
      let st = 'off';
      let microLabel = '';
      if (sh) {
        const lateKind = classifyShiftLate(sh);
        if (lateKind === 'ACC_PARTIAL') {
          st = 'partial_late';
          microLabel = 'Sebagian';
        } else if (lateKind === 'REJECTED') {
          st = 'rejected_late';
          microLabel = 'Ditolak';
        } else if (lateKind === 'UNEXCUSED') {
          st = 'late';
          microLabel = 'Telat';
        } else {
          st = 'ok';
        }
      } else {
        const info = getNoShiftDayInfo(ymd);
        st = info.st;
        microLabel = info.microLabel;
      }
      list.push({
        ymd,
        dn: dayNames[dObj.getUTCDay()],
        dd: parseInt(ymd.slice(8, 10), 10),
        st,
        microLabel
      });
    }
    return list;
  }, [allMyShifts, todayYmd, getNoShiftDayInfo]);

  const selectedDayNoShiftInfo = useMemo(
    () => (selectedShift ? null : getNoShiftDayInfo(selectedDate)),
    [selectedShift, selectedDate, getNoShiftDayInfo]
  );

  const todaySteps = useMemo(() => {
    if (!selectedShift) return [];
    const steps = [];
    const lateKind = classifyShiftLate(selectedShift);
    const ci = selectedShift.checkin_time || selectedShift.check_in_time;
    const co = selectedShift.checkout_time || selectedShift.check_out_time;
    const distIn = selectedShift.checkin_distance ?? selectedShift.check_in_distance;
    const wifiIn = selectedShift.checkin_wifi_pass ?? selectedShift.check_in_wifi_pass;
    const shiftLabel = selectedShift.shift_name || `Shift ${selectedShift.shift_number || 1}`;

    let cls = 'ok';
    let lateDesc = 'Tepat waktu';
    if (lateKind === 'ACC_FULL') {
      cls = 'ok';
      lateDesc = 'Tepat waktu (Telat di-ACC Penuh)';
    } else if (lateKind === 'ACC_PARTIAL') {
      cls = 'warn';
      lateDesc = 'Telat (ACC Sebagian)';
    } else if (lateKind === 'REJECTED') {
      cls = 'dng';
      lateDesc = 'Telat (ACC Ditolak)';
    } else if (lateKind === 'UNEXCUSED') {
      cls = 'warn';
      lateDesc = 'Terlambat';
    }

    steps.push({
      id: 'in',
      cls,
      time: ci ? formatWitaTimeOnly(ci) : '—',
      title: 'Check-in masuk',
      desc: `${shiftLabel} · ${lateDesc}`,
      photo: selectedShift.checkin_photo || selectedShift.check_in_photo_url,
      photoType: 'in',
      chips: [
        distIn != null ? `GPS ${Math.round(distIn)}m` : null,
        wifiIn ? 'Wi-Fi venue' : null,
        lateKind === 'ACC_PARTIAL' && selectedShift.late_remaining_minutes != null
          ? `Sisa telat +${selectedShift.late_remaining_minutes}m`
          : null
      ].filter(Boolean)
    });

    if (selectedShift.break_start_time) {
      steps.push({
        id: 'bs_main',
        cls: 'brk',
        time: formatWitaTimeOnly(selectedShift.break_start_time),
        title: 'Istirahat dimulai',
        desc: selectedShift.break_duration_minutes ? `Durasi ${selectedShift.break_duration_minutes} menit` : 'Sedang istirahat',
        photo: selectedShift.break_start_photo,
        photoType: 'break_start',
        chips: [
          selectedShift.break_start_authorized_by ? `ACC: ${selectedShift.break_start_authorized_by}` : null
        ].filter(Boolean)
      });
    }
    if (selectedShift.break_end_time) {
      steps.push({
        id: 'be_main',
        cls: 'in',
        time: formatWitaTimeOnly(selectedShift.break_end_time),
        title: 'Kembali dari istirahat',
        desc: 'Istirahat selesai',
        photo: selectedShift.break_end_photo,
        photoType: 'break_end',
        chips: [
          selectedShift.break_end_authorized_by ? `ACC: ${selectedShift.break_end_authorized_by}` : null
        ].filter(Boolean)
      });
    }

    if (co) {
      const distOut = selectedShift.checkout_distance ?? selectedShift.check_out_distance;
      steps.push({
        id: 'out',
        cls: 'ok',
        time: formatWitaTimeOnly(co),
        title: 'Check-out pulang',
        desc: selectedShift.duration_minutes ? `Total durasi ${Math.floor(selectedShift.duration_minutes / 60)}j ${selectedShift.duration_minutes % 60}m` : 'Shift selesai',
        photo: selectedShift.checkout_photo || selectedShift.check_out_photo_url,
        photoType: 'out',
        chips: [distOut != null ? `GPS ${Math.round(distOut)}m` : null].filter(Boolean)
      });
    } else {
      steps.push({
        id: 'out_wait',
        cls: '',
        time: '—',
        title: 'Menunggu check-out',
        desc: selectedDate === todayYmd ? 'Staf masih aktif bertugas' : 'Belum ada check-out pada tanggal ini',
        chips: []
      });
    }
    return steps;
  }, [selectedShift, selectedDate, todayYmd]);

  const handleSaveShiftTimes = async () => {
    if (!selectedShift || !canMutate) return;
    setBusyAction('shift');
    try {
      const toIso = (hhmm) => {
        if (!hhmm || hhmm === '—' || !/^\d{1,2}:\d{2}/.test(hhmm.trim())) return undefined;
        const [hh, mm] = hhmm.trim().split(':').map((v) => String(parseInt(v, 10) || 0).padStart(2, '0'));
        return `${selectedDate}T${hh}:${mm}:00+08:00`;
      };
      await updateShiftRecord(selectedShift.id, {
        pin: adminPin,
        checkinTime: toIso(checkinInput),
        checkoutTime: toIso(checkoutInput),
        clearLate: lateChoice === 'CLEAR',
        reason: 'Edit langsung dari Jejak & Kontrol Staf'
      });
      showToast('Jam shift berhasil diperbarui.', 'success');
      await loadStaffDetail();
      if (onDataChanged) onDataChanged();
    } catch (e) {
      showToast(e.message || 'Gagal menyimpan shift', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleQuickPoint = async (pts, reason) => {
    if (!canMutate) return;
    setBusyAction('point');
    try {
      await createStaffPoint({
        staffId: staff.id,
        points: pts > 0 ? `+${pts}` : pts,
        pointType: pts > 0 ? 'PLUS' : 'VIOLATION',
        reason,
        pin: adminPin
      });
      showToast(`Poin ${pts > 0 ? `+${pts}` : pts} berhasil dicatat.`, 'success');
      setShowCustomPts(false);
      setCustomPoints('');
      setCustomPointReason('');
      await loadStaffDetail();
      if (onDataChanged) onDataChanged();
    } catch (e) {
      showToast(e.message || 'Gagal memberi poin', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleSaveDayAdj = async () => {
    if (!canMutate) return;
    setBusyAction('adj');
    try {
      await saveStaffDayAdjustment({
        pin: adminPin,
        staffId: staff.id,
        staffName: staff.name,
        adjustmentDays: adjDaysInput,
        reason: adjReason
      });
      setDayAdjustment(adjDaysInput);
      showToast('Penyesuaian hari kerja disimpan.', 'success');
      await loadStaffDetail();
      if (onDataChanged) onDataChanged();
    } catch (e) {
      showToast(e.message || 'Gagal menyimpan penyesuaian hari', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleReviewLeave = async (leaveId, decision) => {
    if (!canMutate) return;
    setBusyAction('leave');
    try {
      await reviewLeaveRequest(leaveId, {
        status: decision,
        pin: adminPin,
        reviewedBy: 'Operational Manager'
      });
      showToast(`Pengajuan izin ${decision === 'APPROVED' ? 'disetujui' : 'ditolak'}.`, 'success');
      await loadStaffDetail();
      if (onDataChanged) onDataChanged();
    } catch (e) {
      showToast(e.message || 'Gagal memproses izin', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleSaveAssignment = async () => {
    if (!canMutate) return;
    setBusyAction('assign');
    try {
      await updateStaffAssignmentApi(staff.id, {
        venue: editVenue,
        division: editDiv,
        role: editRole
      });
      showToast('Penugasan staf diperbarui.', 'success');
      if (onDataChanged) onDataChanged();
    } catch (e) {
      showToast(e.message || 'Gagal memperbarui penugasan', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleResetPin = async () => {
    if (!canMutate) return;
    const newPin = window.prompt(`Masukkan PIN baru 4 digit untuk ${staff.name}:`);
    if (!newPin || !/^\d{4}$/.test(newPin.trim())) {
      if (newPin !== null) showToast('PIN harus 4 digit angka.', 'error');
      return;
    }
    setBusyAction('pin');
    try {
      await resetStaffPin(staff.id, newPin.trim());
      showToast(`PIN ${staff.name} berhasil direset.`, 'success');
      if (onDataChanged) onDataChanged();
    } catch (e) {
      showToast(e.message || 'Gagal reset PIN', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleForceCheckout = async () => {
    if (!canMutate || !todayShift || todayShift.check_out_time) return;
    if (!window.confirm(`Paksa absen pulang ${staff.name} sekarang?`)) return;
    setBusyAction('force_out');
    try {
      await updateShiftRecord(todayShift.id, {
        pin: adminPin,
        checkoutTime: new Date().toISOString(),
        status: 'COMPLETED',
        reason: 'Absen pulang paksa oleh Manajer'
      });
      showToast('Absen pulang paksa berhasil.', 'success');
      await loadStaffDetail();
      if (onDataChanged) onDataChanged();
    } catch (e) {
      showToast(e.message || 'Gagal absen pulang paksa', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleDeleteTodayShift = async () => {
    if (!canMutate || !todayShift) return;
    if (!window.confirm(`Hapus shift hari ini milik ${staff.name}? Aksi ini tercatat di audit log.`)) return;
    setBusyAction('del_shift');
    try {
      await deleteShift(todayShift.id);
      showToast('Shift hari ini dihapus.', 'success');
      await loadStaffDetail();
      if (onDataChanged) onDataChanged();
    } catch (e) {
      showToast(e.message || 'Gagal menghapus shift', 'error');
    } finally {
      setBusyAction('');
    }
  };

  const handleDeactivateStaff = async () => {
    if (!canMutate) return;
    if (!window.confirm(`Nonaktifkan akun ${staff.name}? Staf tidak akan bisa absen lagi.`)) return;
    setBusyAction('deactivate');
    try {
      await toggleStaffStatus(staff.id, false);
      showToast(`Akun ${staff.name} dinonaktifkan.`, 'success');
      if (onDataChanged) onDataChanged();
      if (onBack) onBack();
    } catch (e) {
      showToast(e.message || 'Gagal menonaktifkan akun', 'error');
    } finally {
      setBusyAction('');
    }
  };

  if (!staff) return null;

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 bg-transparent border-0 p-0 text-[12.5px] font-bold text-[#0A5C44] cursor-pointer hover:underline w-fit"
      >
        <ChevronLeft className="w-4 h-4" />
        Kembali ke Data Staf
      </button>

      <div className="mc-card flex items-center gap-4 px-5 py-4 flex-wrap">
        <span className="mc-ava" style={{ width: 52, height: 52, fontSize: 16 }}>
          {getInitials(staff.name)}
        </span>
        <div className="flex-1 min-w-[220px]">
          <h2 className="m-0 text-[18px] font-extrabold tracking-tight">{staff.name}</h2>
          <div className="text-[12.5px] text-[#7A828E] mt-0.5">
            <b className="text-[#3D434D] font-semibold">{staff.division || 'Staff'}</b> · {staff.venue || '-'} · ID {staff.id}
          </div>
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          {todayShift && !(todayShift.checkout_time || todayShift.check_out_time) ? (
            <span className="mc-tag run"><span className="dot" />Bertugas</span>
          ) : todayShift ? (
            <span className="mc-tag done"><span className="dot" />Selesai hari ini</span>
          ) : (
            <span className="mc-tag off"><span className="dot" />Belum masuk</span>
          )}
          {canMutate && (
            <>
              <button type="button" onClick={handleResetPin} disabled={!!busyAction} className="mc-ghost">
                <Edit3 className="w-3.5 h-3.5" />
                Reset PIN
              </button>
              {todayShift && !(todayShift.checkout_time || todayShift.check_out_time) && (
                <button type="button" onClick={handleForceCheckout} disabled={!!busyAction} className="mc-ghost dng">
                  Absen pulang paksa
                </button>
              )}
              <button type="button" onClick={handleDeactivateStaff} disabled={!!busyAction} className="mc-ghost dng">
                Nonaktifkan akun
              </button>
            </>
          )}
        </div>
      </div>

      <div className="mc-grid">
        {/* LEFT COLUMN: TIMELINE, 14-DAY HISTORY, AUDIT LOG */}
        <div className="flex flex-col gap-4 min-w-0">
          <div className="mc-card mc-panel">
            <div className="mc-panel-head">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="mc-lbl">
                  {selectedDate === todayYmd
                    ? 'Jejak hari ini — setiap langkah tercatat'
                    : `Jejak tanggal ${selectedDate} — setiap langkah tercatat`}
                </span>
                {selectedDate !== todayYmd && (
                  <button
                    type="button"
                    onClick={() => setSelectedDate(todayYmd)}
                    className="text-[11px] font-bold text-[#0A5C44] bg-[#E7F4EF] px-2 py-0.5 rounded-full cursor-pointer"
                  >
                    Kembali ke hari ini
                  </button>
                )}
              </div>
              <span className="hint">Foto, lokasi, & verifikasi wajah</span>
            </div>
            {loading ? (
              <p className="text-xs text-[#7A828E] py-4">Memuat jejak…</p>
            ) : todaySteps.length === 0 ? (
              <div className="py-3">
                <div
                  className={`rounded-xl border px-3.5 py-3 text-xs ${
                    selectedDayNoShiftInfo?.st === 'alpa'
                      ? 'bg-rose-50 border-rose-200 text-rose-800'
                      : selectedDayNoShiftInfo?.st === 'leave'
                      ? 'bg-sky-50 border-sky-200 text-sky-800'
                      : 'bg-[#FAFBFC] border-[#E6E8EC] text-[#525866]'
                  }`}
                >
                  <div className="font-bold">{selectedDayNoShiftInfo?.label || `Tidak ada catatan absensi (${selectedDate})`}</div>
                  {selectedDayNoShiftInfo?.reason && (
                    <div className="text-[11px] opacity-85 mt-0.5">{selectedDayNoShiftInfo.reason}</div>
                  )}
                </div>
              </div>
            ) : (
              <ul className="mc-trail">
                {todaySteps.map((st) => (
                  <li key={st.id} className={st.cls}>
                    <span className="tm">{st.time}</span>
                    <span className="rail"><span className="pt" /></span>
                    <div className="min-w-0">
                      <div className="flex gap-2.5 items-start">
                        {st.photo ? (
                          <button
                            type="button"
                            onClick={() => onInspectPhoto && onInspectPhoto({ shift: selectedShift, type: st.photoType || 'in' })}
                            className="w-11 h-11 rounded-[9px] bg-[#E6E8EC] overflow-hidden shrink-0 border border-[#E6E8EC] cursor-pointer grid place-items-center hover:ring-2 hover:ring-[#0E7C5B] transition"
                            title="Klik untuk perbesar foto"
                          >
                            <img
                              src={st.photo}
                              alt={st.title}
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                          </button>
                        ) : (
                          <span className="w-11 h-11 rounded-[9px] bg-[#F4F5F7] grid place-items-center text-[#5A6B7C] shrink-0">
                            <Clock className="w-4 h-4" />
                          </span>
                        )}
                        <div className="min-w-0">
                          <b className="block text-[13px] font-bold">{st.title}</b>
                          <small className="block text-[11.5px] text-[#7A828E] mt-0.5">{st.desc}</small>
                        </div>
                      </div>
                      {st.chips.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-1.5">
                          {st.chips.map((c, idx) => (
                            <span
                              key={idx}
                              className="mc-num text-[10.5px] text-[#7A828E] bg-[#FAFBFC] border border-[#EEF0F3] rounded-[5px] px-1.5 py-0.5"
                            >
                              {c}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mc-card mc-panel">
            <div className="mc-panel-head">
              <span className="mc-lbl">Riwayat 14 hari</span>
              <span className="hint">Hijau tepat · kuning/oranye telat · merah alpa/ditolak · biru izin</span>
            </div>
            <div className="grid grid-cols-7 gap-1.5 mt-1">
              {days14.map((d) => {
                const isSelected = d.ymd === selectedDate;
                return (
                  <button
                    key={d.ymd}
                    type="button"
                    onClick={() => setSelectedDate(d.ymd)}
                    className={`border rounded-lg py-1.5 text-center cursor-pointer transition ${
                      isSelected
                        ? 'border-[#0E7C5B] bg-[#E7F4EF]/60 ring-2 ring-[#0E7C5B]/30'
                        : 'border-[#EEF0F3] bg-white hover:bg-[#FAFBFC]'
                    }`}
                  >
                    <div className="text-[9.5px] font-bold text-[#A6ADB7] uppercase">{d.dn}</div>
                    <div className="mc-num text-xs font-semibold mt-0.5">{d.dd}</div>
                    <div
                      className="w-[22px] h-1 rounded-full mx-auto mt-1"
                      style={{
                        background:
                          d.st === 'ok'
                            ? 'var(--mc-accent)'
                            : d.st === 'partial_late'
                            ? '#F59E0B'
                            : d.st === 'rejected_late'
                            ? '#E11D48'
                            : d.st === 'late'
                            ? '#E8A33D'
                            : d.st === 'alpa'
                            ? '#DC2626'
                            : d.st === 'leave'
                            ? '#0284C7'
                            : 'var(--mc-line)'
                      }}
                    />
                    {d.microLabel && (
                      <div
                        className={`text-[8.5px] font-bold leading-none mt-1 ${
                          d.st === 'alpa' || d.st === 'rejected_late'
                            ? 'text-rose-600'
                            : d.st === 'partial_late' || d.st === 'late'
                            ? 'text-amber-700'
                            : d.st === 'leave'
                            ? 'text-sky-700'
                            : 'text-[#8C93A0]'
                        }`}
                      >
                        {d.microLabel}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mc-card mc-panel">
            <div className="mc-panel-head">
              <span className="mc-lbl">Log aktivitas manajer atas staf ini</span>
              <span className="hint">Perubahan & poin tercatat permanen</span>
            </div>
            {combinedManagerLogs.length === 0 ? (
              <p className="text-xs text-[#7A828E] py-3">Belum ada riwayat perubahan manajer.</p>
            ) : (
              <ul className="mc-trail">
                {combinedManagerLogs.slice(0, 20).map((log) => (
                  <li key={log.id} className={log.cls}>
                    <span className="tm">{log.dateText}</span>
                    <span className="rail"><span className="pt" /></span>
                    <div>
                      <b className="block text-[13px] font-bold">{log.title}</b>
                      <small className="block text-[11.5px] text-[#7A828E] mt-0.5">{log.desc}</small>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: KONTROL PENUH STAF */}
        <div className="flex flex-col gap-4 min-w-0">
          <div className="mc-card p-4 flex flex-col gap-3.5">
            <div className="mc-panel-head mb-0">
              <span className="mc-lbl">Kontrol penuh staf</span>
              <span className="hint">Semua aksi tercatat di audit log</span>
            </div>

            <div className="border border-[#EEF0F3] rounded-xl p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-extrabold">
                  Jam shift ({selectedDate === todayYmd ? 'hari ini' : selectedDate})
                </span>
                {canMutate && selectedShift && (
                  <button type="button" onClick={handleSaveShiftTimes} disabled={!!busyAction} className="mc-ghost">
                    Simpan
                  </button>
                )}
              </div>
              {!selectedShift ? (
                <div className="space-y-2 py-1">
                  <p className="text-xs text-[#7A828E]">Tidak ada shift pada tanggal {selectedDate}.</p>
                  {canMutate && (
                    <button
                      type="button"
                      onClick={() => setManualModalOpen(true)}
                      className="mc-ghost acc"
                    >
                      + Tambah Shift Manual ({selectedDate})
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2 text-xs">
                  <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                    <label className="text-[#7A828E] font-semibold">Check-in</label>
                    <input
                      value={checkinInput}
                      onChange={(e) => setCheckinInput(e.target.value)}
                      disabled={!canMutate}
                      placeholder="HH:MM"
                      className="w-full px-2.5 py-1.5 border border-[#E6E8EC] rounded-lg bg-white mc-num"
                    />
                  </div>
                  <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                    <label className="text-[#7A828E] font-semibold">Check-out</label>
                    <input
                      value={checkoutInput}
                      onChange={(e) => setCheckoutInput(e.target.value)}
                      disabled={!canMutate}
                      placeholder="belum ada (HH:MM)"
                      className="w-full px-2.5 py-1.5 border border-[#E6E8EC] rounded-lg bg-white mc-num"
                    />
                  </div>
                  <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                    <label className="text-[#7A828E] font-semibold">Status telat</label>
                    <select
                      value={lateChoice}
                      onChange={(e) => setLateChoice(e.target.value)}
                      disabled={!canMutate}
                      className="w-full px-2.5 py-1.5 border border-[#E6E8EC] rounded-lg bg-white"
                    >
                      <option value="CLEAR">Tepat waktu / Telat dibatalkan</option>
                      <option value="KEEP">Telat</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            <div className="border border-[#EEF0F3] rounded-xl p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-extrabold">Poin &amp; sanksi</span>
              </div>
              <div className="grid grid-cols-[110px_1fr] items-center gap-2 text-xs py-1">
                <label className="text-[#7A828E] font-semibold">Saldo saat ini</label>
                <span className="mc-num font-bold text-[#0A5C44]">
                  {pointsBalance > 0 ? `+${pointsBalance}` : pointsBalance} poin
                </span>
              </div>
              {canMutate && (
                <div className="mt-2 flex gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleQuickPoint(5, 'Apresiasi Manajer')}
                    disabled={!!busyAction}
                    className="mc-ghost acc"
                  >
                    +5 Apresiasi
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickPoint(-3, 'Pelanggaran Operasional')}
                    disabled={!!busyAction}
                    className="mc-ghost dng"
                  >
                    −3 Pelanggaran
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCustomPts((v) => !v)}
                    className="mc-ghost"
                  >
                    Custom…
                  </button>
                </div>
              )}
              {showCustomPts && canMutate && (
                <div className="mt-2.5 space-y-2 pt-2 border-t border-[#EEF0F3] text-xs">
                  <input
                    type="number"
                    value={customPoints}
                    onChange={(e) => setCustomPoints(e.target.value)}
                    placeholder="Jumlah poin (mis. 10 atau -5)"
                    className="w-full px-2.5 py-1.5 border border-[#E6E8EC] rounded-lg"
                  />
                  <input
                    value={customPointReason}
                    onChange={(e) => setCustomPointReason(e.target.value)}
                    placeholder="Alasan pemberian/potongan poin"
                    className="w-full px-2.5 py-1.5 border border-[#E6E8EC] rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={!customPoints || !!busyAction}
                    onClick={() => handleQuickPoint(Number(customPoints), customPointReason || 'Penyesuaian Manajer')}
                    className="mc-ghost acc"
                  >
                    Simpan Poin
                  </button>
                </div>
              )}
            </div>

            <div className="border border-[#EEF0F3] rounded-xl p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-extrabold">Penyesuaian hari kerja</span>
                {canMutate && (
                  <button type="button" onClick={handleSaveDayAdj} disabled={!!busyAction} className="mc-ghost">
                    Simpan
                  </button>
                )}
              </div>
              <div className="space-y-2 text-xs">
                <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                  <label className="text-[#7A828E] font-semibold">Penyesuaian</label>
                  <div className="inline-flex items-center border border-[#E6E8EC] rounded-lg overflow-hidden w-fit">
                    <button
                      type="button"
                      disabled={!canMutate}
                      onClick={() => setAdjDaysInput((v) => v - 1)}
                      className="w-8 h-8 border-0 bg-white font-bold cursor-pointer hover:bg-[#FAFBFC]"
                    >
                      −
                    </button>
                    <span className="min-w-[40px] text-center mc-num font-semibold border-x border-[#EEF0F3] py-1.5">
                      {adjDaysInput > 0 ? `+${adjDaysInput}` : adjDaysInput}
                    </span>
                    <button
                      type="button"
                      disabled={!canMutate}
                      onClick={() => setAdjDaysInput((v) => v + 1)}
                      className="w-8 h-8 border-0 bg-white font-bold cursor-pointer hover:bg-[#FAFBFC]"
                    >
                      +
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                  <label className="text-[#7A828E] font-semibold">Alasan</label>
                  <input
                    value={adjReason}
                    onChange={(e) => setAdjReason(e.target.value)}
                    disabled={!canMutate}
                    className="w-full px-2.5 py-1.5 border border-[#E6E8EC] rounded-lg bg-white"
                  />
                </div>
              </div>
            </div>

            <div className="border border-[#EEF0F3] rounded-xl p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-extrabold">Izin &amp; cuti pending</span>
              </div>
              {pendingLeaves.length === 0 ? (
                <p className="text-xs text-[#7A828E]">Tidak ada pengajuan izin pending.</p>
              ) : (
                <div className="space-y-2">
                  {pendingLeaves.map((lv) => (
                    <div key={lv.id} className="text-xs bg-[#FAFBFC] border border-[#EEF0F3] rounded-lg p-2.5 space-y-2">
                      <div className="font-semibold text-[#171B21]">
                        {lv.type || 'Izin'} · {lv.start_date} s/d {lv.end_date || lv.start_date}
                      </div>
                      <div className="text-[#7A828E]">{lv.reason || '-'}</div>
                      {canMutate && (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleReviewLeave(lv.id, 'APPROVED')}
                            disabled={!!busyAction}
                            className="mc-ghost acc"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Setujui
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReviewLeave(lv.id, 'REJECTED')}
                            disabled={!!busyAction}
                            className="mc-ghost dng"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Tolak
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border border-[#EEF0F3] rounded-xl p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-extrabold">Akun &amp; penugasan</span>
                {canMutate && (
                  <button type="button" onClick={handleSaveAssignment} disabled={!!busyAction} className="mc-ghost">
                    Simpan
                  </button>
                )}
              </div>
              <div className="space-y-2 text-xs">
                <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                  <label className="text-[#7A828E] font-semibold">Divisi</label>
                  <select
                    value={editDiv}
                    onChange={(e) => setEditDiv(e.target.value)}
                    disabled={!canMutate}
                    className="w-full px-2.5 py-1.5 border border-[#E6E8EC] rounded-lg bg-white"
                  >
                    {DIVISIONS.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                  <label className="text-[#7A828E] font-semibold">Venue</label>
                  <select
                    value={editVenue}
                    onChange={(e) => setEditVenue(e.target.value)}
                    disabled={!canMutate}
                    className="w-full px-2.5 py-1.5 border border-[#E6E8EC] rounded-lg bg-white"
                  >
                    {VENUES.map((v) => (
                      <option key={v} value={v}>{v}</option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-[110px_1fr] items-center gap-2">
                  <label className="text-[#7A828E] font-semibold">Role</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value)}
                    disabled={!canMutate}
                    className="w-full px-2.5 py-1.5 border border-[#E6E8EC] rounded-lg bg-white"
                  >
                    <option value="staff">Staff</option>
                    <option value="captain">Captain</option>
                    <option value="supervisor">Supervisor</option>
                  </select>
                </div>
              </div>
            </div>

            {canMutate && (
              <div className="border border-[#F3C6C2] bg-[#FFF7F6] rounded-xl p-3">
                <div className="text-xs font-extrabold text-[#D92D20] mb-2">Zona berbahaya</div>
                <div className="flex gap-1.5 flex-wrap">
                  {todayShift && !todayShift.check_out_time && (
                    <button type="button" onClick={handleForceCheckout} disabled={!!busyAction} className="mc-ghost dng">
                      Absen pulang paksa
                    </button>
                  )}
                  {todayShift && (
                    <button type="button" onClick={handleDeleteTodayShift} disabled={!!busyAction} className="mc-ghost dng">
                      Hapus shift hari ini
                    </button>
                  )}
                  <button type="button" onClick={handleDeactivateStaff} disabled={!!busyAction} className="mc-ghost dng">
                    Nonaktifkan akun
                  </button>
                </div>
                <small className="block mt-2 text-[11px] text-[#7A828E]">
                  Semua aksi di zona ini tercatat permanen di audit log.
                </small>
              </div>
            )}
          </div>
        </div>
      </div>

      {manualModalOpen && (
        <ManualShiftModal
          staff={staff}
          initialDate={selectedDate}
          adminAuth={{ pin: adminPin }}
          onClose={() => setManualModalOpen(false)}
          onSuccess={() => {
            setManualModalOpen(false);
            loadStaffDetail();
            if (onDataChanged) onDataChanged();
          }}
        />
      )}
    </div>
  );
}
