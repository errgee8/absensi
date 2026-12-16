import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Search,
  Calendar,
  RefreshCw,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Timer,
  FileText,
  Award,
  Edit3,
  Plus,
  Trash2,
  Check,
  Camera,
  UserCheck
} from 'lucide-react';
import {
  getStaffList,
  getShifts,
  getLeaveRequests,
  getManagerOvertimeLogs,
  getPoints,
  getStaffDayAdjustments,
  clearShiftLateness,
  reviewLateCheckin,
  overrideOvertimeLog,
  overridePointLog,
  overrideLeaveRequest,
  getRosterAudit,
  createStaffPoint,
  saveStaffDayAdjustment,
  reviewLeaveRequest,
  updateShiftRecord,
  deleteShift,
  deleteLeaveRequest,
  deleteStaffPoint
} from '../../utils/api';
import {
  getOperationalDateYMD,
  formatWitaTimeOnly,
  formatDuration
} from '../../utils/time';
import { resolveShift, computeShiftLateMinutes } from '../../utils/shiftResolver';
import { EditShiftModal, ManualShiftModal } from './ShiftEditModals';
import { showToast } from '../Common/Toast';

const CLEAN_RESET_DATE = '2026-11-23';

function getMonthKeysBetween(startDate, endDate) {
  if (!startDate || !endDate) return [];
  const keys = [];
  let cur = new Date(`${startDate}T12:00:00Z`);
  const endCur = new Date(`${endDate}T12:00:00Z`);
  while (cur <= endCur) {
    const ym = `${cur.getUTCFullYear()}-${String(cur.getUTCMonth() + 1).padStart(2, '0')}`;
    if (!keys.includes(ym)) keys.push(ym);
    cur.setUTCDate(cur.getUTCDate() + 15);
  }
  const endYm = endDate.slice(0, 7);
  if (!keys.includes(endYm)) keys.push(endYm);
  return keys;
}

function getWitaYmd(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(d);
}

export default function StaffAuditTab({
  schedules = [],
  adminAuth,
  isReadOnly = false,
  onReviewLateModal,
  onGiveOvertime,
  onDataChanged,
  initialStaff = null,
  onInspectPhoto = null
}) {
  const todayYmd = useMemo(() => getOperationalDateYMD(new Date()), []);
  const monthStartYmd = useMemo(() => `${todayYmd.slice(0, 7)}-01`, [todayYmd]);
  const [startDate, setStartDate] = useState(monthStartYmd);
  const [endDate, setEndDate] = useState(todayYmd);

  const [staffList, setStaffList] = useState([]);
  const [staffSearch, setStaffSearch] = useState('');
  const [selectedStaffId, setSelectedStaffId] = useState('');

  const [shifts, setShifts] = useState([]);
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [overtimeLogs, setOvertimeLogs] = useState([]);
  const [pointsData, setPointsData] = useState([]);
  const [dayAdjustments, setDayAdjustments] = useState([]);
  const [rosterAuditRows, setRosterAuditRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const [editingShift, setEditingShift] = useState(null);
  const [manualShiftOpen, setManualShiftOpen] = useState(false);
  const [manualShiftDate, setManualShiftDate] = useState('');
  const [overrideModal, setOverrideModal] = useState(null);
  const [overrideSaving, setOverrideSaving] = useState(false);
  const [expandedKpi, setExpandedKpi] = useState(null);
  const [quickPointType, setQuickPointType] = useState('MINUS');
  const [quickPointValue, setQuickPointValue] = useState(1);
  const [quickPointReason, setQuickPointReason] = useState('');
  const [adjDaysInput, setAdjDaysInput] = useState(0);
  const [adjReason, setAdjReason] = useState('Bonus hari (event)');

  useEffect(() => {
    if (!initialStaff || staffList.length === 0) return;
    const match = staffList.find((s) =>
      String(s.id) === String(initialStaff.id) ||
      (initialStaff.uuid && String(s.uuid) === String(initialStaff.uuid)) ||
      (initialStaff.name && String(s.name).trim().toLowerCase() === String(initialStaff.name).trim().toLowerCase())
    );
    if (match) setSelectedStaffId(String(match.id));
  }, [initialStaff, staffList]);

  // Load staff directory once
  useEffect(() => {
    getStaffList('ALL')
      .then((res) => {
        const list = Array.isArray(res) ? res : (res?.staff || []);
        const active = list
          .filter((s) => s.is_active !== 0 && s.status !== 'INACTIVE')
          .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
        setStaffList(active);
      })
      .catch(() => setStaffList([]));
  }, []);

  const filteredStaffOptions = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    if (!q) return staffList;
    return staffList.filter((s) => {
      const hay = `${s.name || ''} ${s.legacy_code || ''} ${s.id || ''} ${s.venue || ''} ${s.division || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [staffList, staffSearch]);

  // Auto-select first matching staff if search narrows to 1 result or none selected
  useEffect(() => {
    if (filteredStaffOptions.length === 1) {
      const only = filteredStaffOptions[0];
      const key = String(only.id || only.legacy_code || '');
      if (key && selectedStaffId !== key) {
        setSelectedStaffId(key);
      }
    }
  }, [filteredStaffOptions, selectedStaffId]);

  const selectedStaff = useMemo(() => {
    return (
      staffList.find(
        (s) =>
          String(s.id) === String(selectedStaffId) ||
          String(s.legacy_code) === String(selectedStaffId)
      ) || null
    );
  }, [staffList, selectedStaffId]);

  const loadRangeData = useCallback(async () => {
    if (!startDate || !endDate) return;
    setLoading(true);
    try {
      const monthKeys = getMonthKeysBetween(startDate, endDate);
      const [shiftsRes, leaveRes, otRes, ptRes, adjResults, rosterAuditRes] = await Promise.all([
        getShifts({ startDate, endDate }).catch(() => []),
        getLeaveRequests({}).catch(() => []),
        getManagerOvertimeLogs().catch(() => ({ logs: [] })),
        getPoints({ cycleKey: 'ALL' }).catch(() => ({ points: [] })),
        Promise.all(monthKeys.map((ym) => getStaffDayAdjustments(ym).catch(() => ({ adjustments: [] })))),
        getRosterAudit({ startDate, endDate }).catch(() => ({ rows: [] }))
      ]);

      setShifts(Array.isArray(shiftsRes) ? shiftsRes : []);
      setLeaveRequests(Array.isArray(leaveRes) ? leaveRes : []);
      setOvertimeLogs(otRes?.logs || []);
      setPointsData(ptRes?.points || []);
      setDayAdjustments(
        (adjResults || []).flatMap((r) => (Array.isArray(r) ? r : (r?.adjustments || [])))
      );
      setRosterAuditRows(Array.isArray(rosterAuditRes?.rows) ? rosterAuditRes.rows : []);
    } catch (err) {
      console.error('StaffAuditTab load error:', err);
      showToast('Gagal memuat data audit staff.', 'error');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    loadRangeData();
  }, [loadRangeData]);

  useEffect(() => {
    const onMasterRefresh = () => loadRangeData();
    window.addEventListener('app:master-refresh', onMasterRefresh);
    return () => window.removeEventListener('app:master-refresh', onMasterRefresh);
  }, [loadRangeData]);

  const applyPreset = (preset) => {
    const [y, m, d] = todayYmd.split('-').map(Number);
    if (preset === 'SINCE_RESET') {
      setStartDate(CLEAN_RESET_DATE);
      setEndDate(todayYmd);
    } else if (preset === 'THIS_MONTH') {
      const mStart = `${y}-${String(m).padStart(2, '0')}-01`;
      setStartDate(mStart < CLEAN_RESET_DATE ? CLEAN_RESET_DATE : mStart);
      setEndDate(todayYmd);
    } else if (preset === 'PREV_MONTH') {
      const prev = new Date(Date.UTC(y, m - 2, 15));
      const py = prev.getUTCFullYear();
      const pm = prev.getUTCMonth() + 1;
      const lastDay = new Date(Date.UTC(py, pm, 0)).getUTCDate();
      const pStart = `${py}-${String(pm).padStart(2, '0')}-01`;
      const pEnd = `${py}-${String(pm).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      setStartDate(pStart < CLEAN_RESET_DATE ? CLEAN_RESET_DATE : pStart);
      setEndDate(pEnd);
    } else if (preset === 'LAST_7') {
      const dt = new Date(Date.UTC(y, m - 1, d - 7, 12, 0, 0));
      const s = dt.toISOString().slice(0, 10);
      setStartDate(s < CLEAN_RESET_DATE ? CLEAN_RESET_DATE : s);
      setEndDate(todayYmd);
    }
  };

  // Staff-scoped records
  const staffData = useMemo(() => {
    if (!selectedStaff) return null;
    const sid = String(selectedStaff.id || '').toUpperCase();
    const suuid = String(selectedStaff.uuid || '').toUpperCase();
    const sleg = String(selectedStaff.legacy_code || '').toUpperCase();
    const sname = String(selectedStaff.name || '').trim().toLowerCase();

    const matches = (rec) => {
      if (!rec) return false;
      const rid = String(rec.staff_id || rec.staff?.id || '').toUpperCase();
      const ruuid = String(rec.staff_uuid || '').toUpperCase();
      const rleg = String(rec.legacy_code || rec.staff?.legacy_code || '').toUpperCase();
      const rname = String(rec.staff_name || rec.staff?.name || '').trim().toLowerCase();
      if (sid && (rid === sid || ruuid === sid || rleg === sid)) return true;
      if (suuid && (rid === suuid || ruuid === suuid || rleg === suuid)) return true;
      if (sleg && (rid === sleg || ruuid === sleg || rleg === sleg)) return true;
      if (sname && rname && rname === sname) return true;
      return false;
    };

    const inRange = (ymd) => {
      if (!ymd) return false;
      const clean = String(ymd).slice(0, 10);
      if (startDate && clean < startDate) return false;
      if (endDate && clean > endDate) return false;
      return true;
    };

    // 1. Shifts + Late minutes (computed identically to Excel export!)
    const staffShifts = (shifts || [])
      .filter((s) => matches(s))
      .map((s) => {
        const info = resolveShift(s, schedules);
        const flags = Array.isArray(s.flags) ? s.flags : [];
        const isExcused =
          s.late_status === 'APPROVED' ||
          s.late_status === 'CLEARED_BY_MANAGER' ||
          flags.includes('FLAG_LATE_EXCUSED');
        const isPartial =
          s.late_status === 'PARTIAL_APPROVED' || flags.includes('FLAG_LATE_PARTIAL');
        const rawLate = computeShiftLateMinutes(s, schedules, info);
        const beyondGrace = rawLate > 10 ? rawLate - 10 : 0;
        let effectiveLate = 0;
        if (!isExcused) {
          if (isPartial) {
            effectiveLate =
              s.late_remaining_minutes != null
                ? Number(s.late_remaining_minutes)
                : Math.max(0, beyondGrace - Number(s.late_excused_minutes || 0));
          } else if (rawLate > 10 || flags.some((f) => String(f).toLowerCase().includes('late'))) {
            effectiveLate = beyondGrace > 0 ? beyondGrace : 5;
          }
        }
        return {
          ...s,
          _info: info,
          _rawLate: rawLate,
          _effectiveLate: effectiveLate,
          _isExcused: isExcused,
          _isPartial: isPartial
        };
      })
      .sort((a, b) =>
        String(b.shift_date || b.date || '').localeCompare(String(a.shift_date || a.date || ''))
      );

    const uniqueWorkDates = new Set(
      staffShifts.map((s) => s.shift_date || getWitaYmd(s.checkin_time)).filter(Boolean)
    );
    const totalLateMinutes = staffShifts.reduce((acc, s) => acc + s._effectiveLate, 0);
    const lateCount = staffShifts.filter((s) => s._effectiveLate > 0).length;

    // 2. Day adjustments
    const adjDays = (dayAdjustments || [])
      .filter((a) => matches(a))
      .reduce((sum, a) => sum + Number(a.adjustment_days || 0), 0);

    // 3. Overtime
    const staffOt = (overtimeLogs || [])
      .filter((o) => matches(o) && inRange(o.overtime_date))
      .sort((a, b) => String(b.overtime_date || '').localeCompare(String(a.overtime_date || '')));
    const approvedOtMinutes = staffOt
      .filter((o) => o.status === 'APPROVED' || o.status === 'PARTIAL')
      .reduce((sum, o) => sum + Number(o.approved_minutes || 0), 0);

    // 4. Leave
    const staffLeave = (leaveRequests || [])
      .filter((lr) => matches(lr) && inRange(lr.start_date || lr.date || lr.created_at))
      .sort((a, b) => String(b.start_date || '').localeCompare(String(a.start_date || '')));
    const approvedLeaveDays = staffLeave
      .filter((lr) => lr.status === 'APPROVED')
      .reduce((sum, lr) => sum + Number(lr.total_days || lr.days || 1), 0);

    // 5. Points (filtered by range + cumulative total)
    const allStaffPoints = (pointsData || [])
      .filter((p) => matches(p))
      .sort((a, b) => String(b.created_at || b.awarded_at || '').localeCompare(String(a.created_at || a.awarded_at || '')));
    const staffPoints = allStaffPoints.filter((p) => {
      const pYmd = getWitaYmd(p.created_at || p.awarded_at || p.date) || String(p.date || '').slice(0, 10);
      return pYmd ? inRange(pYmd) : true;
    });
    const totalPoints = staffPoints.reduce((sum, p) => {
      const isPlus = p.point_type === 'PLUS' || p.type === 'PLUS';
      const val = Math.abs(Number(p.points || 0));
      return isPlus ? sum + val : sum - val;
    }, 0);

    const auditRow = (rosterAuditRows || []).find((r) => {
      const rid = String(r.staffId || '').toUpperCase();
      return (sid && rid === sid) || (suuid && rid === suuid) || (sleg && rid === sleg);
    });
    const myDailyMatrix = auditRow?.dailyMatrix || {};
    const staffCreatedYmd = selectedStaff?.created_at ? getWitaYmd(selectedStaff.created_at) : '';
    const shiftsByDateMap = new Map();
    for (const s of staffShifts) {
      const dk = String(s.shift_date || s.date || getWitaYmd(s.checkin_time)).slice(0, 10);
      if (!dk) continue;
      if (!shiftsByDateMap.has(dk)) shiftsByDateMap.set(dk, []);
      shiftsByDateMap.get(dk).push(s);
    }

    const calendarRows = [];
    const alpaDates = [];
    if (startDate && endDate && startDate <= endDate) {
      let cur = new Date(`${endDate}T12:00:00Z`);
      const minC = new Date(`${startDate}T12:00:00Z`);
      let guard = 0;
      while (cur >= minC && guard < 90) {
        const d = cur.toISOString().slice(0, 10);
        const dayShifts = shiftsByDateMap.get(d);
        if (dayShifts && dayShifts.length > 0) {
          for (const sh of dayShifts) {
            calendarRows.push({ type: 'SHIFT', date: d, shift: sh });
          }
        } else {
          const lv = staffLeave.find((lr) => {
            const sD = String(lr.approved_start_date || lr.start_date || lr.date || '').slice(0, 10);
            const eD = String(lr.approved_end_date || lr.end_date || sD).slice(0, 10);
            return (
              lr.status === 'APPROVED' &&
              sD &&
              d >= sD &&
              d <= eD &&
              String(lr.category || lr.type || '').toUpperCase() !== 'IZIN_PULANG_AWAL'
            );
          });
          const dm = myDailyMatrix[d];
          const dmStatus = String(dm?.status || '').toUpperCase();
          if (staffCreatedYmd && d < staffCreatedYmd) {
            calendarRows.push({
              type: 'PRE_JOIN',
              date: d,
              label: 'Belum Terdaftar',
              detail: `Akun dibuat ${staffCreatedYmd}`
            });
          } else if (lv) {
            calendarRows.push({
              type: 'LEAVE',
              date: d,
              leave: lv,
              label: `${lv.category || lv.type} (ACC)`,
              detail: lv.reason || 'Disetujui Manager'
            });
          } else if (['SAKIT', 'IZIN', 'CUTI'].includes(dmStatus)) {
            calendarRows.push({
              type: 'LEAVE',
              date: d,
              label: `${dmStatus} (ACC)`,
              detail: dm?.rosterLabel || 'Disetujui di roster'
            });
          } else if (dmStatus === 'ALPA') {
            alpaDates.push({ date: d, rosterLabel: dm?.rosterLabel || 'Terjadwal Masuk' });
            calendarRows.push({
              type: 'ALPA',
              date: d,
              label: dm?.rosterLabel || 'Terjadwal Masuk',
              detail: 'Terjadwal di roster tetapi tidak ada check-in'
            });
          } else {
            calendarRows.push({
              type: 'OFF',
              date: d,
              label: dmStatus === 'OFF' || dmStatus === 'LIBUR' ? 'OFF (Roster)' : 'OFF / Tidak Ada Jadwal',
              detail: dmStatus === 'OFF' || dmStatus === 'LIBUR' ? 'Hari libur sesuai roster' : 'Tidak terjadwal masuk'
            });
          }
        }
        cur.setUTCDate(cur.getUTCDate() - 1);
        guard++;
      }
    }

    return {
      shifts: staffShifts,
      calendarRows,
      alpaDates,
      alpaCount: alpaDates.length,
      rawDays: uniqueWorkDates.size,
      adjDays,
      totalDays: Math.max(0, uniqueWorkDates.size + adjDays),
      totalLateMinutes,
      lateCount,
      overtime: staffOt,
      approvedOtMinutes,
      leave: staffLeave,
      approvedLeaveDays,
      points: staffPoints,
      totalPoints
    };
  }, [selectedStaff, shifts, schedules, dayAdjustments, overtimeLogs, leaveRequests, pointsData, rosterAuditRows, startDate, endDate]);

  const getPin = () =>
    adminAuth?.pin || sessionStorage.getItem('manager_pin') || '';

  const handleQuickClearLate = async (shift) => {
    const pin = getPin();
    if (!pin) {
      showToast('PIN Manajer tidak ditemukan.', 'error');
      return;
    }
    setBusyId(shift.id);
    try {
      await clearShiftLateness(shift.id, pin, 'Dihapus melalui Tab Audit Staff');
      showToast(`Status telat ${shift.staff_name} tanggal ${shift.shift_date} dihapus.`, 'success');
      await loadRangeData();
      if (onDataChanged) onDataChanged();
    } catch (err) {
      showToast('Gagal menghapus status telat: ' + err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickApproveLate = async (shift) => {
    const pin = getPin();
    if (!pin) {
      showToast('PIN Manajer tidak ditemukan.', 'error');
      return;
    }
    setBusyId(shift.id);
    try {
      await reviewLateCheckin(shift.id, {
        pin,
        action: 'APPROVE',
        managerNotes: 'Di-ACC dari Tab Audit Staff',
        toleratedMinutes: shift._rawLate || 0,
        originalMinutes: shift._rawLate || 0
      });
      showToast(`Telat ${shift.staff_name} tanggal ${shift.shift_date} di-ACC.`, 'success');
      await loadRangeData();
      if (onDataChanged) onDataChanged();
    } catch (err) {
    showToast('Gagal ACC telat: ' + err.message, 'error');
  } finally {
    setBusyId(null);
  }
};

const handleQuickPoint = async () => {
  const pin = getPin();
  if (!pin || !selectedStaff) return;
  const val = Math.abs(Number(quickPointValue) || 0);
  if (!val) return;
  setBusyId('quick-point');
  try {
    await createStaffPoint({
      staffId: selectedStaff.id,
      points: quickPointType === 'PLUS' ? `+${val}` : -val,
      pointType: quickPointType === 'PLUS' ? 'PLUS' : 'VIOLATION',
      reason: quickPointReason.trim() || (quickPointType === 'PLUS' ? 'Apresiasi Manajer' : 'Pelanggaran Operasional'),
      pin
    });
    showToast(`Poin ${quickPointType === 'PLUS' ? '+' : '-'}${val} berhasil dicatat.`, 'success');
    setQuickPointReason('');
    await loadRangeData();
    if (onDataChanged) onDataChanged();
  } catch (err) {
    showToast('Gagal memberi poin: ' + err.message, 'error');
  } finally {
    setBusyId(null);
  }
};

const handleSaveDayAdj = async () => {
  const pin = getPin();
  if (!pin || !selectedStaff) return;
  setBusyId('day-adj');
  try {
    await saveStaffDayAdjustment({
      pin,
      staffId: selectedStaff.id,
      staffName: selectedStaff.name,
      adjustmentDays: Number(adjDaysInput) || 0,
      reason: adjReason.trim() || 'Penyesuaian hari kerja oleh Manajer'
    });
    showToast('Penyesuaian hari kerja disimpan.', 'success');
    await loadRangeData();
    if (onDataChanged) onDataChanged();
  } catch (err) {
    showToast('Gagal menyimpan penyesuaian hari: ' + err.message, 'error');
  } finally {
    setBusyId(null);
  }
};

const handleReviewLeave = async (leave, decision) => {
  const pin = getPin();
  if (!pin) return;
  setBusyId(leave.id);
  try {
    await reviewLeaveRequest(leave.id, {
      status: decision,
      pin,
      reviewedBy: adminAuth?.reviewerName || 'Operational Manager'
    });
    showToast(`Pengajuan izin ${decision === 'APPROVED' ? 'disetujui' : 'ditolak'}.`, 'success');
    await loadRangeData();
    if (onDataChanged) onDataChanged();
  } catch (err) {
    showToast('Gagal memproses izin: ' + err.message, 'error');
  } finally {
    setBusyId(null);
  }
};

const handleForceCheckout = async (shift) => {
  const pin = getPin();
  if (!pin || shift.checkout_time) return;
  if (!window.confirm(`Paksa absen pulang ${shift.staff_name} sekarang?`)) return;
  setBusyId(shift.id);
  try {
    await updateShiftRecord(shift.id, {
      pin,
      checkoutTime: new Date().toISOString(),
      status: 'COMPLETED',
      reason: 'Absen pulang paksa oleh Manajer'
    });
    showToast('Absen pulang paksa berhasil.', 'success');
    await loadRangeData();
    if (onDataChanged) onDataChanged();
  } catch (err) {
    showToast('Gagal absen pulang paksa: ' + err.message, 'error');
  } finally {
    setBusyId(null);
  }
};

const handleDeleteShift = async (shift) => {
  const pin = getPin();
  if (!pin) return;
  if (!window.confirm(`Hapus shift ${shift.staff_name} tanggal ${shift.shift_date || ''}? Aksi ini tercatat di audit log.`)) return;
  setBusyId(shift.id);
  try {
    await deleteShift(shift.id, pin, 'Dihapus melalui Jejak & Audit Staf');
    showToast('Shift berhasil dihapus.', 'success');
    await loadRangeData();
    if (onDataChanged) onDataChanged();
  } catch (err) {
    showToast('Gagal menghapus shift: ' + err.message, 'error');
  } finally {
    setBusyId(null);
  }
};

const handleDeleteLeave = async (leave) => {
  const pin = getPin();
  if (!pin) return;
  if (!window.confirm('Hapus pengajuan izin/cuti ini? Aksi ini tercatat di audit log.')) return;
  setBusyId(leave.id);
  try {
    await deleteLeaveRequest(leave.id, pin, 'Dihapus melalui Jejak & Audit Staf');
    showToast('Pengajuan izin berhasil dihapus.', 'success');
    await loadRangeData();
    if (onDataChanged) onDataChanged();
  } catch (err) {
    showToast('Gagal menghapus izin: ' + err.message, 'error');
  } finally {
    setBusyId(null);
  }
};

const handleDeletePoint = async (point) => {
  const pin = getPin();
  if (!pin) return;
  if (!window.confirm('Hapus catatan poin ini? Aksi ini tercatat di audit log.')) return;
  setBusyId(point.id);
  try {
    await deleteStaffPoint(point.id, pin, 'Dihapus melalui Jejak & Audit Staf');
    showToast('Catatan poin berhasil dihapus.', 'success');
    await loadRangeData();
    if (onDataChanged) onDataChanged();
  } catch (err) {
    showToast('Gagal menghapus poin: ' + err.message, 'error');
  } finally {
    setBusyId(null);
  }
};

return (
    <div className="space-y-5 animate-fade-in text-slate-200">
      {/* Top Search & Date Range Control Panel */}
      <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <div className="w-11 h-11 rounded-2xl bg-blue-600/20 border border-blue-500/30 text-blue-400 flex items-center justify-center shrink-0">
              <UserCheck className="w-5 h-5 stroke-[2.4]" />
            </div>
            <div>
              <h2 className="text-lg font-black text-white tracking-tight">
                Audit Staff 360° (Pencarian &amp; Rentang Waktu Custom)
              </h2>
              <p className="text-xs text-slate-400 font-bold mt-0.5">
                Cari nama staff &amp; tentukan tanggal mulai/akhir untuk melihat dan memperbaiki seluruh data absensi, telat, lembur, izin, &amp; poin di satu layar.
              </p>
            </div>
        </div>
      </div>

        {/* Staff Picker + Date Range Inputs */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-3 border-t border-slate-800">
          {/* Search Staff Input */}
          <div className="lg:col-span-3">
            <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
              1. Cari Nama / ID Staff
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={staffSearch}
                onChange={(e) => setStaffSearch(e.target.value)}
                placeholder="Ketik nama (mis. Aris)..."
                className="w-full bg-[#11151d] border border-slate-700 rounded-xl pl-8 pr-3 py-2 text-xs font-bold text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Select Staff Dropdown */}
          <div className="lg:col-span-4">
            <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
              2. Pilih Staff ({filteredStaffOptions.length})
            </label>
            <select
              value={selectedStaffId}
              onChange={(e) => setSelectedStaffId(e.target.value)}
              className="w-full bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value="">-- Pilih Staff untuk Diaudit --</option>
              {filteredStaffOptions.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name} — {st.venue} ({st.division})
                </option>
              ))}
            </select>
          </div>

          {/* Start Date */}
          <div className="lg:col-span-2">
            <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
              Dari Tanggal
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* End Date */}
          <div className="lg:col-span-3">
            <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
              Sampai Tanggal
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {/* Quick Date Presets */}
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-slate-400 font-bold flex items-center space-x-1">
            <Calendar className="w-3.5 h-3.5 text-blue-400" />
            <span>Preset Cepat:</span>
          </span>
          <button
            type="button"
            onClick={() => applyPreset('SINCE_RESET')}
            className="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-300 font-black cursor-pointer"
          >
            Sejak Reset (23 Nov - Hari Ini)
          </button>
          <button
            type="button"
            onClick={() => applyPreset('PREV_MONTH')}
            className="px-2.5 py-1 rounded-lg bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/40 text-amber-300 font-black cursor-pointer"
          >
            Bulan Lalu (23 - 30 Nov)
          </button>
          <button
            type="button"
            onClick={() => applyPreset('THIS_MONTH')}
            className="px-2.5 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-blue-300 font-black cursor-pointer"
          >
            Bulan Ini
          </button>
          <button
            type="button"
            onClick={() => applyPreset('LAST_7')}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 font-bold cursor-pointer"
          >
            7 Hari Terakhir
          </button>
        </div>
      </div>

      {/* Empty State if no staff selected */}
      {!selectedStaff ? (
        <div className="bg-[#161b24] border border-dashed border-slate-800 rounded-3xl p-12 text-center space-y-2">
          <Search className="w-10 h-10 text-blue-400 mx-auto" />
          <p className="text-sm font-black text-white">Pilih atau Cari Nama Staff di Atas</p>
          <p className="text-xs text-slate-400 font-bold">
            Ketik nama staff (misalnya &quot;Aris&quot;) lalu pilih rentang tanggal untuk melihat seluruh absensi, telat, lembur, izin, &amp; poinnya.
          </p>
        </div>
      ) : (
        staffData && (
          <div className="space-y-5">
            {/* Staff Summary Banner */}
            <div className="bg-[#161b24] border border-blue-500/30 rounded-3xl p-5 shadow-xl space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center space-x-2">
                    <h3 className="text-lg font-black text-white">{selectedStaff.name}</h3>
                    <span className="px-2 py-0.5 rounded-lg bg-slate-800 text-slate-300 font-mono text-[10px] font-bold">
                      {selectedStaff.legacy_code || selectedStaff.id}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 font-bold mt-0.5">
                    {selectedStaff.venue} • {selectedStaff.division} • Jadwal Default: {selectedStaff.shift_start || '-'} - {selectedStaff.shift_end || '-'}
                  </p>
                </div>

                {!isReadOnly && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setManualShiftDate('');
                        setManualShiftOpen(true);
                      }}
                      className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center space-x-1 cursor-pointer shadow-sm"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Shift Manual</span>
                    </button>
                    {onGiveOvertime && (
                      <button
                        type="button"
                        onClick={() =>
                          onGiveOvertime({
                            staff_id: selectedStaff.legacy_code || selectedStaff.id,
                            staff_uuid: selectedStaff.id,
                            staff_name: selectedStaff.name,
                            staff_venue: selectedStaff.venue,
                            staff_division: selectedStaff.division
                          })
                        }
                        className="px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-black flex items-center space-x-1 cursor-pointer shadow-sm"
                      >
                        <Timer className="w-3.5 h-3.5" />
                        <span>Beri Lembur</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* 6 Clickable KPI Cards (Expand Details on Click) */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                {[
                  {
                    key: 'DAYS',
                    label: 'Hari Kerja',
                    value: `${staffData.totalDays} hr`,
                    valueCls: 'text-emerald-700',
                    sub: staffData.adjDays !== 0
                      ? `(${staffData.rawDays}${staffData.adjDays > 0 ? `+${staffData.adjDays}` : staffData.adjDays} koreksi)`
                      : 'Klik lihat per tanggal'
                  },
                  {
                    key: 'ALPA',
                    label: 'Alpha',
                    value: `${staffData.alpaCount} hr`,
                    valueCls: staffData.alpaCount > 0 ? 'text-rose-700' : 'text-[#52524B]',
                    sub: staffData.alpaCount > 0 ? 'Klik lihat tgl alpha' : 'Tidak ada alpha'
                  },
                  {
                    key: 'LATE',
                    label: 'Telat (Excel)',
                    value: `${staffData.totalLateMinutes} mnt`,
                    valueCls: staffData.totalLateMinutes > 0 ? 'text-rose-700' : 'text-[#52524B]',
                    sub: `${staffData.lateCount} kejadian`
                  },
                  {
                    key: 'OVERTIME',
                    label: 'Lembur ACC',
                    value: `${Math.floor(staffData.approvedOtMinutes / 60)}j ${staffData.approvedOtMinutes % 60}m`,
                    valueCls: 'text-violet-700',
                    sub: `${staffData.overtime.length} riwayat`
                  },
                  {
                    key: 'LEAVE',
                    label: 'Izin / Cuti',
                    value: `${staffData.approvedLeaveDays} hr`,
                    valueCls: 'text-sky-700',
                    sub: `${staffData.leave.length} pengajuan`
                  },
                  {
                    key: 'POINTS',
                    label: 'Total Poin',
                    value: String(staffData.totalPoints),
                    valueCls: staffData.totalPoints < 0 ? 'text-rose-700' : 'text-amber-700',
                    sub: `${startDate} s/d ${endDate}`
                  }
                ].map((card) => {
                  const isOpen = expandedKpi === card.key;
                  return (
                    <button
                      key={card.key}
                      type="button"
                      onClick={() => setExpandedKpi((prev) => (prev === card.key ? null : card.key))}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        isOpen
                          ? 'bg-[#FAF9F6] border-[#18181B] ring-1 ring-[#18181B]/20'
                          : 'bg-white hover:bg-[#FAF9F6] border-[#E7E5DE]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-bold text-[#71716A] uppercase">{card.label}</span>
                        <span className="text-[10px] text-[#71716A]">{isOpen ? '▴' : '▾'}</span>
                      </div>
                      <span className={`text-lg font-black block mt-0.5 ${card.valueCls}`}>{card.value}</span>
                      <span className="text-[10px] text-[#71716A] block truncate">{card.sub}</span>
                    </button>
                  );
                })}
              </div>

              {/* Expandable KPI Breakdown Drawer */}
              {expandedKpi && (() => {
                if (expandedKpi === 'ALPA') {
                  return (
                    <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 space-y-2.5 animate-fade-in text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-rose-900">
                          Daftar Tanggal Alpha ({staffData.alpaCount} hari: {startDate} s/d {endDate})
                        </span>
                      </div>
                      {staffData.alpaDates.length === 0 ? (
                        <div className="text-[11px] text-rose-700">Tidak ada ketidakhadiran Alpha pada periode ini.</div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {staffData.alpaDates.map((a) => (
                            <div
                              key={a.date}
                              className="px-3 py-2 rounded-lg bg-white border border-rose-200 flex items-center justify-between gap-2"
                            >
                              <div>
                                <div className="font-mono font-bold text-rose-800">{a.date}</div>
                                <div className="text-[10.5px] text-rose-600">{a.rosterLabel}</div>
                              </div>
                              {!isReadOnly && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setManualShiftDate(a.date);
                                    setManualShiftOpen(true);
                                  }}
                                  className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black cursor-pointer"
                                >
                                  + Masuk
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                }

                if (expandedKpi === 'DAYS') {
                  const allDates = [];
                  if (startDate && endDate && startDate <= endDate) {
                    let cur = new Date(`${startDate}T12:00:00Z`);
                    const endC = new Date(`${endDate}T12:00:00Z`);
                    let guard = 0;
                    while (cur <= endC && guard < 90) {
                      allDates.push(cur.toISOString().slice(0, 10));
                      cur.setUTCDate(cur.getUTCDate() + 1);
                      guard++;
                    }
                  }
                  const shiftByDate = new Map();
                  for (const s of staffData.shifts) {
                    const dk = String(s.shift_date || getWitaYmd(s.checkin_time)).slice(0, 10);
                    if (dk && !shiftByDate.has(dk)) shiftByDate.set(dk, s);
                  }
                  const findLeaveOn = (ymd) =>
                    staffData.leave.find((lr) => {
                      const sD = String(lr.approved_start_date || lr.start_date || lr.date || '').slice(0, 10);
                      const eD = String(lr.approved_end_date || lr.end_date || sD).slice(0, 10);
                      return sD && ymd >= sD && ymd <= eD && String(lr.category || lr.type || '').toUpperCase() !== 'IZIN_PULANG_AWAL';
                    });

                  let hadirCnt = 0;
                  let leaveCnt = 0;
                  let absentCnt = 0;
                  const staffCreatedYmd = selectedStaff?.created_at ? getWitaYmd(selectedStaff.created_at) : '';
                  const rows = allDates.map((d) => {
                    const sh = shiftByDate.get(d);
                    const lv = findLeaveOn(d);
                    if (sh) {
                      hadirCnt++;
                      return { date: d, status: 'HADIR', shift: sh, label: sh._info?.label || sh.shift_name || 'Hadir', detail: `${sh.checkin_time ? formatWitaTimeOnly(sh.checkin_time) : '-'} – ${sh.checkout_time ? formatWitaTimeOnly(sh.checkout_time) : 'Aktif/Auto'}` };
                    }
                    if (lv) {
                      leaveCnt++;
                      return { date: d, status: lv.status === 'APPROVED' ? 'IZIN_ACC' : 'IZIN_PENDING', leave: lv, label: `${lv.category || lv.type} (${lv.status})`, detail: lv.reason || '-' };
                    }
                    if (staffCreatedYmd && d < staffCreatedYmd) {
                      return { date: d, status: 'PRE_JOIN', label: 'Belum Terdaftar', detail: `Akun dibuat ${staffCreatedYmd}` };
                    }
                    absentCnt++;
                    return { date: d, status: 'KOSONG', label: 'Tanpa Absen / OFF', detail: 'Tidak ada check-in & izin pada tanggal ini' };
                  });

                  const handleDayClick = (r) => {
                    if (isReadOnly) return;
                    if (r.shift) {
                      setEditingShift(r.shift);
                    } else if (r.leave) {
                      const lr = r.leave;
                      setOverrideModal({
                        kind: 'LEAVE',
                        item: lr,
                        form: {
                          start_date: lr.start_date || '',
                          category: lr.category || lr.type || 'IZIN',
                          status: lr.status || 'PENDING',
                          total_days: lr.approved_days ?? lr.total_days ?? 1,
                          reason: lr.reason || '',
                          manager_notes: lr.manager_notes || ''
                        }
                      });
                    } else {
                      setManualShiftOpen(true);
                    }
                  };

                  return (
                    <div className="p-3.5 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-2.5 animate-fade-in">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-[#18181B]">
                          Rincian Hari Kerja ({allDates.length} hari: {startDate} s/d {endDate})
                          {!isReadOnly && <span className="font-normal text-[#71716A] ml-1.5">• Klik tanggal untuk buka/edit</span>}
                        </span>
                        <div className="flex flex-wrap gap-1.5 text-[10.5px] font-bold">
                          <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">Hadir: {hadirCnt}</span>
                          <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800">Izin/Cuti: {leaveCnt}</span>
                          <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800">Tanpa Absen/OFF: {absentCnt}</span>
                          {staffData.adjDays !== 0 && (
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800">Koreksi: {staffData.adjDays > 0 ? `+${staffData.adjDays}` : staffData.adjDays}</span>
                          )}
        </div>
      </div>
      {!isReadOnly && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-bold text-[#18181B]">Penyesuaian Hari Kerja:</span>
          <input
            type="number"
            step="0.5"
            value={adjDaysInput}
            onChange={(e) => setAdjDaysInput(e.target.value)}
            className="w-20 px-2 py-1.5 rounded bg-white border border-[#E7E5DE] font-bold text-[#18181B]"
            placeholder="0"
          />
          <input
            type="text"
            value={adjReason}
            onChange={(e) => setAdjReason(e.target.value)}
            className="flex-1 min-w-[140px] px-2 py-1.5 rounded bg-white border border-[#E7E5DE] font-bold text-[#18181B]"
            placeholder="Alasan penyesuaian"
          />
          <button
            type="button"
            disabled={busyId === 'day-adj'}
            onClick={handleSaveDayAdj}
            className="px-3 py-1.5 rounded bg-[#18181B] hover:bg-[#27272A] text-white font-black cursor-pointer transition disabled:opacity-50"
          >
            Simpan
          </button>
          <span className="text-[#71716A] font-semibold">Saat ini: {staffData.adjDays > 0 ? `+${staffData.adjDays}` : staffData.adjDays} hari</span>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-60 overflow-y-auto text-[11px]">
                        {rows.map((r) => (
                          <button
                            key={r.date}
                            type="button"
                            onClick={() => handleDayClick(r)}
                            className={`px-2.5 py-1.5 rounded border flex items-center justify-between gap-2 text-left transition ${
                              !isReadOnly ? 'cursor-pointer hover:border-[#18181B]/60' : ''
                            } ${
                              r.status === 'HADIR'
                                ? 'bg-white border-emerald-200'
                                : r.status === 'IZIN_ACC'
                                ? 'bg-sky-50 border-sky-200'
                                : r.status === 'IZIN_PENDING'
                                ? 'bg-amber-50 border-amber-200'
                                : 'bg-rose-50/60 border-rose-200'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-mono font-bold text-[#18181B]">{r.date}</div>
                              <div className="text-[10px] text-[#71716A] truncate">{r.detail}</div>
                            </div>
                            <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold shrink-0 ${
                              r.status === 'HADIR'
                                ? 'bg-emerald-100 text-emerald-800'
                                : r.status === 'IZIN_ACC'
                                ? 'bg-sky-100 text-sky-800'
                                : r.status === 'IZIN_PENDING'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}>
                              {r.label}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                }

                if (expandedKpi === 'LATE') {
                  const lateShifts = staffData.shifts.filter(
                    (s) => s._effectiveLate > 0 || s._rawLate > 10 || s._isExcused || s._isPartial || Boolean(s.late_status)
                  );
                  return (
                    <div className="p-3.5 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-2 animate-fade-in text-xs">
                      <div className="font-bold text-[#18181B]">
                        Rincian Keterlambatan ({lateShifts.length} shift)
                        {!isReadOnly && <span className="font-normal text-[#71716A] ml-1.5">• Klik baris untuk ubah ACC</span>}
                      </div>
                      {lateShifts.length === 0 ? (
                        <div className="text-[#71716A]">Tidak ada riwayat keterlambatan pada rentang tanggal ini.</div>
                      ) : (
                        <div className="space-y-1.5 max-h-56 overflow-y-auto">
                          {lateShifts.map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => !isReadOnly && (onReviewLateModal ? onReviewLateModal(s) : setEditingShift(s))}
                              className={`w-full px-3 py-2 rounded bg-white border border-[#E7E5DE] flex items-center justify-between gap-2 text-left transition ${
                                !isReadOnly ? 'cursor-pointer hover:border-[#18181B]/60' : ''
                              }`}
                            >
                              <div>
                                <span className="font-mono font-bold">{s.shift_date}</span> • Raw: +{s._rawLate}m • Efektif: +{s._effectiveLate}m
                                <div className="text-[11px] text-[#71716A]">{s.late_reason || s.late_status || '-'}</div>
                              </div>
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                s._isExcused ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                              }`}>
                                {s._isExcused ? 'ACC / Bebas' : s.late_status || 'Terhitung Telat'}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                }

                if (expandedKpi === 'OVERTIME') {
                  return (
                    <div className="p-3.5 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-2 animate-fade-in text-xs">
                      <div className="font-bold text-[#18181B]">
                        Rincian Lembur ({staffData.overtime.length})
                        {!isReadOnly && <span className="font-normal text-[#71716A] ml-1.5">• Klik baris untuk edit/ACC</span>}
                      </div>
                      {staffData.overtime.length === 0 ? (
                        <div className="text-[#71716A]">Tidak ada riwayat lembur pada rentang tanggal ini.</div>
                      ) : (
                        <div className="space-y-1.5 max-h-56 overflow-y-auto">
                          {staffData.overtime.map((ot) => (
                            <button
                              key={ot.id}
                              type="button"
                              onClick={() =>
                                !isReadOnly &&
                                setOverrideModal({
                                  kind: 'OVERTIME',
                                  item: ot,
                                  form: {
                                    overtime_date: ot.overtime_date || '',
                                    status: ot.status || 'APPROVED',
                                    approved_minutes: ot.approved_minutes ?? ot.requested_minutes ?? 0,
                                    reason: ot.reason || '',
                                    manager_note: ot.manager_note || ''
                                  }
                                })
                              }
                              className={`w-full px-3 py-2 rounded bg-white border border-[#E7E5DE] flex items-center justify-between gap-2 text-left transition ${
                                !isReadOnly ? 'cursor-pointer hover:border-[#18181B]/60' : ''
                              }`}
                            >
                              <div>
                                <span className="font-mono font-bold">{ot.overtime_date}</span> • {ot.reason || '-'}
                              </div>
                              <span className="px-2 py-0.5 rounded bg-violet-100 text-violet-800 text-[10px] font-bold shrink-0">
                                {ot.status} ({ot.approved_minutes ?? ot.requested_minutes ?? 0}m)
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                }

                if (expandedKpi === 'LEAVE') {
                  return (
                    <div className="p-3.5 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-2 animate-fade-in text-xs">
                      <div className="font-bold text-[#18181B]">
                        Rincian Izin / Sakit / Cuti ({staffData.leave.length})
                        {!isReadOnly && <span className="font-normal text-[#71716A] ml-1.5">• Klik baris untuk buka &amp; ACC/edit</span>}
                      </div>
                      {staffData.leave.length === 0 ? (
                        <div className="text-[#71716A]">Tidak ada pengajuan izin/cuti pada rentang tanggal ini.</div>
                      ) : (
                        <div className="space-y-1.5 max-h-56 overflow-y-auto">
            {staffData.leave.map((lr) => (
              <div
                key={lr.id}
                className={`w-full px-3 py-2 rounded bg-white border border-[#E7E5DE] flex items-center justify-between gap-2 transition ${
                  !isReadOnly ? 'hover:border-[#18181B]/60' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() =>
                    !isReadOnly &&
                    setOverrideModal({
                      kind: 'LEAVE',
                      item: lr,
                      form: {
                        start_date: lr.start_date || '',
                        category: lr.category || lr.type || 'IZIN',
                        status: lr.status || 'PENDING',
                        total_days: lr.approved_days ?? lr.total_days ?? 1,
                        reason: lr.reason || '',
                        manager_notes: lr.manager_notes || ''
                      }
                    })
                  }
                  className={`flex-1 min-w-0 text-left ${!isReadOnly ? 'cursor-pointer' : ''}`}
                >
                  <span className="font-mono font-bold">{lr.start_date}</span> · {lr.category || lr.type} ({lr.approved_days ?? lr.total_days ?? 1} hr)
                  <div className="text-[11px] text-[#71716A] truncate">{lr.reason || '-'}</div>
                </button>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                  lr.status === 'APPROVED' ? 'bg-emerald-100 text-emerald-800' : lr.status === 'REJECTED' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                }`}>
                  {lr.status}
                </span>
                {!isReadOnly && (
                  <span className="flex items-center gap-1 shrink-0">
                    {String(lr.status || '').toUpperCase() === 'PENDING' && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === lr.id}
                          onClick={() => handleReviewLeave(lr, 'APPROVED')}
                          className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black cursor-pointer transition disabled:opacity-50"
                        >
                          ACC
                        </button>
                        <button
                          type="button"
                          disabled={busyId === lr.id}
                          onClick={() => handleReviewLeave(lr, 'REJECTED')}
                          className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-black cursor-pointer transition disabled:opacity-50"
                        >
                          Tolak
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={busyId === lr.id}
                      onClick={() => handleDeleteLeave(lr)}
                      className="p-1.5 rounded bg-rose-600/15 hover:bg-rose-600 text-rose-600 hover:text-white border border-rose-500/30 cursor-pointer transition disabled:opacity-50"
                      title="Hapus pengajuan izin"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </span>
                )}
              </div>
            ))}
                        </div>
                      )}
                    </div>
                  );
                }

                if (expandedKpi === 'POINTS') {
                  return (
                    <div className="p-3.5 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-2 animate-fade-in text-xs">
                      <div className="font-bold text-[#18181B]">
                        Rincian Poin ({staffData.points.length})
                        {!isReadOnly && <span className="font-normal text-[#71716A] ml-1.5">• Klik baris untuk edit</span>}
                      </div>
                      {staffData.points.length === 0 ? (
                        <div className="text-[#71716A]">Tidak ada catatan poin pada rentang tanggal ini.</div>
                      ) : (
                        <div className="space-y-1.5 max-h-56 overflow-y-auto">
            {staffData.points.map((pt) => {
              const isPlus = pt.point_type === 'PLUS' || pt.type === 'PLUS';
              const val = Math.abs(Number(pt.points || 0));
              return (
                <div
                  key={pt.id}
                  className={`w-full px-3 py-2 rounded bg-white border border-[#E7E5DE] flex items-center justify-between gap-2 transition ${
                    !isReadOnly ? 'hover:border-[#18181B]/60' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      !isReadOnly &&
                      setOverrideModal({
                        kind: 'POINT',
                        item: pt,
                        form: {
                          point_type: isPlus ? 'PLUS' : 'MINUS',
                          points: val,
                          reason: pt.reason || ''
                        }
                      })
                    }
                    className={`flex-1 min-w-0 text-left ${!isReadOnly ? 'cursor-pointer' : ''}`}
                  >
                    <span className="font-mono font-bold">{getWitaYmd(pt.created_at || pt.awarded_at || pt.date) || '-'}</span> · {pt.reason || '-'}
                  </button>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                    isPlus ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                  }`}>
                    {isPlus ? `+${val}` : `-${val}`}
                  </span>
                  {!isReadOnly && (
                    <button
                      type="button"
                      disabled={busyId === pt.id}
                      onClick={() => handleDeletePoint(pt)}
                      className="p-1.5 rounded bg-rose-600/15 hover:bg-rose-600 text-rose-600 hover:text-white border border-rose-500/30 cursor-pointer transition disabled:opacity-50 shrink-0"
                      title="Hapus catatan poin"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {!isReadOnly && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-[#E7E5DE]">
            <select
              value={quickPointType}
              onChange={(e) => setQuickPointType(e.target.value)}
              className="px-2 py-1.5 rounded bg-white border border-[#E7E5DE] text-[11px] font-bold text-[#18181B] cursor-pointer"
            >
              <option value="PLUS">Poin Plus (+)</option>
              <option value="MINUS">Sanksi (-)</option>
            </select>
            <input
              type="number"
              min="1"
              value={quickPointValue}
              onChange={(e) => setQuickPointValue(e.target.value)}
              className="w-16 px-2 py-1.5 rounded bg-white border border-[#E7E5DE] text-[11px] font-bold text-[#18181B]"
              placeholder="Nilai"
            />
            <input
              type="text"
              value={quickPointReason}
              onChange={(e) => setQuickPointReason(e.target.value)}
              className="flex-1 min-w-[140px] px-2 py-1.5 rounded bg-white border border-[#E7E5DE] text-[11px] font-bold text-[#18181B]"
              placeholder="Alasan pemberian/potongan poin"
            />
            <button
              type="button"
              disabled={busyId === 'quick-point'}
              onClick={handleQuickPoint}
              className="px-3 py-1.5 rounded bg-[#18181B] hover:bg-[#27272A] text-white text-[11px] font-black cursor-pointer transition disabled:opacity-50"
            >
              Catat Poin
            </button>
          </div>
        )}
      </div>
    );
  }
  return null;
              })()}
            </div>

            {/* Section 1: Attendance & Lateness Table */}
            <div className="bg-[#161b24] border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
              <div className="px-5 py-3.5 bg-[#12161f] border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <Clock className="w-4 h-4 text-blue-400" />
                  <h4 className="text-xs font-black text-white uppercase tracking-wider">
                    Riwayat Absensi &amp; Keterlambatan (Hadir: {staffData.shifts.length} · Alpha: {staffData.alpaCount})
                  </h4>
                </div>
                <span className="text-[11px] text-slate-400 font-bold">
                  {startDate} s/d {endDate}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#11151d] border-b border-slate-800 text-[10px] font-black uppercase text-slate-400">
                      <th className="py-2.5 px-3">Tanggal</th>
                      <th className="py-2.5 px-3">Shift</th>
                      <th className="py-2.5 px-3 text-center">Masuk</th>
                      <th className="py-2.5 px-3 text-center">Pulang</th>
                      <th className="py-2.5 px-3 text-center">Durasi</th>
                      <th className="py-2.5 px-3 text-center">Telat (Excel)</th>
                      <th className="py-2.5 px-3">Flag / Catatan</th>
                      {!isReadOnly && <th className="py-2.5 px-3 text-right">Aksi Cepat</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {staffData.calendarRows.length === 0 ? (
                      <tr>
                        <td colSpan={isReadOnly ? 7 : 8} className="py-8 text-center text-slate-400 font-bold">
                          Tidak ada tanggal pada rentang ini.
                        </td>
                      </tr>
                    ) : (
                      staffData.calendarRows.map((row, rowIdx) => {
                        if (row.type !== 'SHIFT') {
                          const isAlpa = row.type === 'ALPA';
                          const isLeave = row.type === 'LEAVE';
                          const isPre = row.type === 'PRE_JOIN';
                          return (
                            <tr
                              key={`${row.type}_${row.date}_${rowIdx}`}
                              className={isAlpa ? 'bg-rose-950/25 hover:bg-rose-950/40 transition' : 'hover:bg-[#1b2230]/35 transition opacity-80'}
                            >
                              <td className="py-2.5 px-3 font-mono text-[11px] text-slate-200 whitespace-nowrap">
                                {row.date}
                              </td>
                              <td className="py-2.5 px-3 text-[11px] font-bold whitespace-nowrap">
                                {isAlpa ? (
                                  <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black">
                                    ALPHA · {row.label}
                                  </span>
                                ) : isLeave ? (
                                  <span className="px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-500/40 text-[10px] font-black">
                                    {row.label}
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 text-[10px] font-bold">
                                    {row.label}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono text-[11px] text-slate-500">-</td>
                              <td className="py-2.5 px-3 text-center font-mono text-[11px] text-slate-500">-</td>
                              <td className="py-2.5 px-3 text-center font-mono text-[11px] text-slate-500">-</td>
                              <td className="py-2.5 px-3 text-center text-[10px] font-bold text-slate-500">-</td>
                              <td className={`py-2.5 px-3 text-[10px] max-w-xs truncate ${isAlpa ? 'text-rose-300 font-bold' : 'text-slate-400'}`}>
                                {row.detail}
                              </td>
                              {!isReadOnly && (
                                <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                  {!isPre && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setManualShiftDate(row.date);
                                        setManualShiftOpen(true);
                                      }}
                                      className={`px-2 py-1 rounded-lg text-[10px] font-black cursor-pointer transition ${
                                        isAlpa
                                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                          : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700'
                                      }`}
                                    >
                                      {isAlpa ? '+ Ubah ke Masuk' : '+ Shift Manual'}
                                    </button>
                                  )}
                                </td>
                              )}
                            </tr>
                          );
                        }
                        const s = row.shift;
                        const isBusy = busyId === s.id;
                        const flags = Array.isArray(s.flags) ? s.flags : [];
                        return (
                          <tr key={s.id} className="hover:bg-[#1b2230]/60 transition">
                            <td className="py-2.5 px-3 font-mono text-[11px] text-slate-200 whitespace-nowrap">
                              {s.shift_date || s.date || '-'}
                            </td>
                            <td className="py-2.5 px-3 text-[11px] font-bold text-slate-300 whitespace-nowrap">
                              {s._info?.shiftName || '-'} ({s._info?.startTime || '-'})
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono text-[11px] text-emerald-300 whitespace-nowrap">
                              {s.checkin_time ? formatWitaTimeOnly(s.checkin_time) : '-'}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono text-[11px] text-sky-300 whitespace-nowrap">
                              {s.checkout_time ? formatWitaTimeOnly(s.checkout_time) : 'Belum Out'}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono text-[11px] text-slate-300 whitespace-nowrap">
                              {s.duration_minutes ? formatDuration(s.duration_minutes) : '-'}
                            </td>
                            <td className="py-2.5 px-3 text-center whitespace-nowrap">
                              {s._isExcused ? (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-black">
                                  Bebas Telat
                                </span>
                              ) : s._effectiveLate > 0 ? (
                                <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30 text-[10px] font-black">
                                  +{s._effectiveLate} mnt
                                </span>
                              ) : (
                                <span className="text-slate-500 font-bold">0 mnt</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-[10px] text-slate-400 max-w-xs truncate">
                              {flags.length > 0 ? flags.join(', ') : (s.late_reason || 'Normal')}
                            </td>
                            {!isReadOnly && (
            <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
              {onInspectPhoto && s.checkin_photo && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onInspectPhoto(s, 'in')}
                  className="px-2 py-1 rounded-lg bg-sky-600/20 hover:bg-sky-600 text-sky-300 hover:text-white border border-sky-500/30 text-[10px] font-black cursor-pointer transition inline-flex items-center gap-1"
                  title="Lihat foto check-in"
                >
                  <Camera className="w-3 h-3" /> Foto
                </button>
              )}
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setEditingShift(s)}
                className="px-2 py-1 rounded-lg bg-amber-600/20 hover:bg-amber-600 text-amber-300 hover:text-white border border-amber-500/30 text-[10px] font-black cursor-pointer transition"
              >
                Edit Jam/Shift
              </button>
                                {(s._effectiveLate > 0 || s._rawLate > 10 || s._isExcused || s._isPartial || Boolean(s.late_status)) && (
                                  <>
                                    {onReviewLateModal && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => onReviewLateModal(s)}
                                        className="px-2 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-black cursor-pointer transition"
                                      >
                                        Ubah ACC Telat
                                      </button>
                                    )}
                                    {!s._isExcused && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleQuickApproveLate(s)}
                                        className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black cursor-pointer transition"
                                      >
                                        ACC Telat
                                      </button>
                                    )}
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleQuickClearLate(s)}
                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[10px] font-black cursor-pointer transition"
                >
                  Hapus Telat
                </button>
                </>
              )}
              {!s.checkout_time && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleForceCheckout(s)}
                  className="px-2 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 text-[10px] font-black cursor-pointer transition"
                >
                  Paksa Pulang
                </button>
              )}
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleDeleteShift(s)}
                className="px-2 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 text-[10px] font-black cursor-pointer transition inline-flex items-center gap-1"
                title="Hapus shift ini"
              >
                <Trash2 className="w-3 h-3" /> Hapus
              </button>
            </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Section 2: Overtime, Leave & Points */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Overtime */}
              <div className="bg-[#161b24] border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
                <div className="px-5 py-3 bg-[#12161f] border-b border-slate-800 flex items-center justify-between gap-2">
                  <div className="flex items-center space-x-2">
                    <Timer className="w-4 h-4 text-violet-400" />
                    <h4 className="text-xs font-black text-white uppercase tracking-wider">
                      Log Lembur ({staffData.overtime.length})
                    </h4>
                  </div>
                  <span className="text-[10px] font-mono text-slate-400">{startDate} s/d {endDate}</span>
                </div>
                <div className="divide-y divide-slate-800/70 max-h-72 overflow-y-auto text-xs">
                  {staffData.overtime.length === 0 ? (
                    <p className="p-6 text-center text-slate-500 font-bold">Tidak ada data lembur.</p>
                  ) : (
                    staffData.overtime.map((ot) => (
                      <div key={ot.id} className="p-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] font-black text-white">
                            {ot.overtime_date} • {formatWitaTimeOnly(ot.start_time)}–{ot.end_time ? formatWitaTimeOnly(ot.end_time) : 'Aktif'}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">{ot.reason}</div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                            ot.status === 'APPROVED' || ot.status === 'PARTIAL'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : ot.status === 'REJECTED'
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                              : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                          }`}>
                            {ot.status} ({ot.approved_minutes ?? ot.requested_minutes ?? 0}m)
                          </span>
                          {!isReadOnly && (
                            <button
                              type="button"
                              onClick={() =>
                                setOverrideModal({
                                  kind: 'OVERTIME',
                                  item: ot,
                                  form: {
                                    overtime_date: ot.overtime_date || '',
                                    status: ot.status || 'APPROVED',
                                    approved_minutes: ot.approved_minutes ?? ot.requested_minutes ?? 0,
                                    reason: ot.reason || '',
                                    manager_note: ot.manager_note || ''
                                  }
                                })
                              }
                              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-bold text-slate-200 cursor-pointer"
                            >
                              Edit
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Leave */}
              <div className="bg-[#161b24] border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
                <div className="px-5 py-3 bg-[#12161f] border-b border-slate-800 flex items-center justify-between gap-2">
                  <div className="flex items-center space-x-2">
                    <FileText className="w-4 h-4 text-sky-400" />
                    <h4 className="text-xs font-black text-white uppercase tracking-wider">
                      Izin / Sakit / Cuti ({staffData.leave.length})
                    </h4>
                  </div>
                  <span className="text-[10px] font-mono text-slate-400">{startDate} s/d {endDate}</span>
                </div>
                <div className="divide-y divide-slate-800/70 max-h-72 overflow-y-auto text-xs">
                  {staffData.leave.length === 0 ? (
                    <p className="p-6 text-center text-slate-500 font-bold">Tidak ada pengajuan izin/cuti.</p>
                  ) : (
                    staffData.leave.map((lr) => (
                      <div key={lr.id} className="p-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] font-black text-white">
                            {lr.start_date} • {lr.category || lr.type} ({lr.approved_days ?? lr.total_days ?? 1} hr)
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">{lr.reason}</div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                            lr.status === 'APPROVED'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : lr.status === 'REJECTED'
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                              : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                          }`}>
                            {lr.status}
                          </span>
                          {!isReadOnly && (
                            <button
                              type="button"
                              onClick={() =>
                                setOverrideModal({
                                  kind: 'LEAVE',
                                  item: lr,
                                  form: {
                                    start_date: lr.start_date || '',
                                    category: lr.category || lr.type || 'IZIN',
                                    status: lr.status || 'PENDING',
                                    total_days: lr.approved_days ?? lr.total_days ?? 1,
                                    reason: lr.reason || '',
                                    manager_notes: lr.manager_notes || ''
                                  }
                                })
                              }
                              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-bold text-slate-200 cursor-pointer"
                            >
                              Edit
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Section 3: Log Poin (Plus & Minus / Sanksi) */}
            <div className="bg-[#161b24] border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
              <div className="px-5 py-3 bg-[#12161f] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center space-x-2">
                  <Award className="w-4 h-4 text-amber-400" />
                  <h4 className="text-xs font-black text-white uppercase tracking-wider">
                    Log Poin Plus &amp; Sanksi / Minus ({staffData.points.length})
                  </h4>
                </div>
                <span className="text-[11px] font-mono font-bold text-slate-400">
                  Periode: {startDate} s/d {endDate} • Total Bersih: {staffData.totalPoints >= 0 ? `+${staffData.totalPoints}` : staffData.totalPoints}
                </span>
              </div>
              <div className="divide-y divide-slate-800/70 max-h-72 overflow-y-auto text-xs">
                {staffData.points.length === 0 ? (
                  <p className="p-6 text-center text-slate-500 font-bold">
                    Tidak ada catatan poin (+/-) pada rentang tanggal {startDate} s/d {endDate}.
                  </p>
                ) : (
                  staffData.points.map((pt) => {
                    const isPlus = pt.point_type === 'PLUS' || pt.type === 'PLUS';
                    const val = Math.abs(Number(pt.points || 0));
                    const ptDate = getWitaYmd(pt.created_at || pt.awarded_at || pt.date) || pt.date || '-';
                    return (
                      <div key={pt.id} className="p-3 flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[11px] font-black text-white">{ptDate}</span>
                            {pt.awarded_by_name && (
                              <span className="text-[10px] text-slate-400 font-semibold">
                                • oleh {pt.awarded_by_name}
                              </span>
                            )}
                            {pt.acknowledged_at && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[9px] font-bold">
                                Disetujui Staff
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5 break-words">{pt.reason || '-'}</div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-black border ${
                              isPlus
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            }`}
                          >
                            {isPlus ? `+${val} Poin` : `-${val} Poin`}
                          </span>
                          {!isReadOnly && (
                            <button
                              type="button"
                              onClick={() =>
                                setOverrideModal({
                                  kind: 'POINT',
                                  item: pt,
                                  form: {
                                    point_type: isPlus ? 'PLUS' : 'MINUS',
                                    points: val,
                                    reason: pt.reason || ''
                                  }
                                })
                              }
                              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-bold text-slate-200 cursor-pointer"
                            >
                              Edit
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )
      )}

      {editingShift && (
        <EditShiftModal
          shift={editingShift}
          adminAuth={adminAuth}
          onClose={() => setEditingShift(null)}
          onSuccess={() => {
            loadRangeData();
            if (onDataChanged) onDataChanged();
          }}
        />
      )}

      {manualShiftOpen && selectedStaff && (
        <ManualShiftModal
          staff={selectedStaff}
          staffList={staffList}
          initialDate={manualShiftDate || undefined}
          adminAuth={adminAuth}
          onClose={() => {
            setManualShiftOpen(false);
            setManualShiftDate('');
          }}
          onSuccess={() => {
            loadRangeData();
            if (onDataChanged) onDataChanged();
          }}
        />
      )}

      {/* Manager Override Modal for Overtime / Leave / Points */}
      {overrideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-fade-in">
          <div className="bg-white border border-[#E7E5DE] rounded-xl max-w-md w-full p-5 shadow-2xl space-y-4 text-[#18181B]">
            <div className="flex items-center justify-between border-b border-[#EFECE4] pb-3">
              <h3 className="text-sm font-bold text-[#18181B]">
                {overrideModal.kind === 'OVERTIME'
                  ? 'Override Log Lembur'
                  : overrideModal.kind === 'LEAVE'
                  ? 'Override Log Izin / Cuti'
                  : 'Override Log Poin'}
              </h3>
              <button
                type="button"
                onClick={() => setOverrideModal(null)}
                className="text-xs font-semibold text-[#71716A] hover:text-[#18181B] cursor-pointer"
              >
                Tutup
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const pin = getPin();
                if (!pin) {
                  showToast('PIN Manajer tidak ditemukan.', 'error');
                  return;
                }
                setOverrideSaving(true);
                try {
                  if (overrideModal.kind === 'OVERTIME') {
                    await overrideOvertimeLog(overrideModal.item.id, { ...overrideModal.form, pin });
                    showToast('Log lembur berhasil diubah.', 'success');
                  } else if (overrideModal.kind === 'POINT') {
                    await overridePointLog(overrideModal.item.id, { ...overrideModal.form, pin });
                    showToast('Catatan poin berhasil diubah.', 'success');
                  } else if (overrideModal.kind === 'LEAVE') {
                    await overrideLeaveRequest(overrideModal.item.id, {
                      ...overrideModal.form,
                      approved_days: overrideModal.form.total_days,
                      pin
                    });
                    showToast('Pengajuan izin/cuti berhasil diubah & disinkronkan ke Roster.', 'success');
                  }
                  setOverrideModal(null);
                  await loadRangeData();
                  if (onDataChanged) onDataChanged();
                } catch (err) {
                  showToast(err.message || 'Gagal menyimpan perubahan.', 'error');
                } finally {
                  setOverrideSaving(false);
                }
              }}
              className="space-y-3 text-xs"
            >
              {overrideModal.kind === 'OVERTIME' && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold mb-1">Tanggal</label>
                      <input
                        type="date"
                        value={overrideModal.form.overtime_date}
                        onChange={(e) =>
                          setOverrideModal((m) => ({ ...m, form: { ...m.form, overtime_date: e.target.value } }))
                        }
                        className="w-full px-2.5 py-2 border rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Status</label>
                      <select
                        value={overrideModal.form.status}
                        onChange={(e) =>
                          setOverrideModal((m) => ({ ...m, form: { ...m.form, status: e.target.value } }))
                        }
                        className="w-full px-2.5 py-2 border rounded"
                      >
                        <option value="APPROVED">APPROVED</option>
                        <option value="PARTIAL">PARTIAL</option>
                        <option value="PENDING">PENDING</option>
                        <option value="REJECTED">REJECTED</option>
                        <option value="CANCELLED_SILENT">CANCELLED_SILENT</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Durasi ACC (Menit)</label>
                    <input
                      type="number"
                      min="0"
                      value={overrideModal.form.approved_minutes}
                      onChange={(e) =>
                        setOverrideModal((m) => ({ ...m, form: { ...m.form, approved_minutes: e.target.value } }))
                      }
                      className="w-full px-2.5 py-2 border rounded"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Alasan / Catatan</label>
                    <textarea
                      rows={2}
                      value={overrideModal.form.reason}
                      onChange={(e) =>
                        setOverrideModal((m) => ({ ...m, form: { ...m.form, reason: e.target.value } }))
                      }
                      className="w-full px-2.5 py-2 border rounded"
                    />
                  </div>
                </>
              )}

              {overrideModal.kind === 'POINT' && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold mb-1">Tipe Poin</label>
                      <select
                        value={overrideModal.form.point_type}
                        onChange={(e) =>
                          setOverrideModal((m) => ({ ...m, form: { ...m.form, point_type: e.target.value } }))
                        }
                        className="w-full px-2.5 py-2 border rounded"
                      >
                        <option value="PLUS">PLUS (+)</option>
                        <option value="MINUS">MINUS (- / Sanksi)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Jumlah Poin</label>
                      <input
                        type="number"
                        min="1"
                        value={overrideModal.form.points}
                        onChange={(e) =>
                          setOverrideModal((m) => ({ ...m, form: { ...m.form, points: e.target.value } }))
                        }
                        className="w-full px-2.5 py-2 border rounded"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Alasan</label>
                    <textarea
                      rows={2}
                      value={overrideModal.form.reason}
                      onChange={(e) =>
                        setOverrideModal((m) => ({ ...m, form: { ...m.form, reason: e.target.value } }))
                      }
                      className="w-full px-2.5 py-2 border rounded"
                    />
                  </div>
                </>
              )}

              {overrideModal.kind === 'LEAVE' && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold mb-1">Tanggal Mulai</label>
                      <input
                        type="date"
                        value={overrideModal.form.start_date}
                        onChange={(e) =>
                          setOverrideModal((m) => ({ ...m, form: { ...m.form, start_date: e.target.value } }))
                        }
                        className="w-full px-2.5 py-2 border rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Kategori</label>
                      <select
                        value={overrideModal.form.category}
                        onChange={(e) =>
                          setOverrideModal((m) => ({ ...m, form: { ...m.form, category: e.target.value } }))
                        }
                        className="w-full px-2.5 py-2 border rounded"
                      >
                        <option value="IZIN">IZIN</option>
                        <option value="SAKIT">SAKIT</option>
                        <option value="CUTI">CUTI</option>
                        <option value="IZIN_PULANG_AWAL">IZIN_PULANG_AWAL</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold mb-1">Status</label>
                      <select
                        value={overrideModal.form.status}
                        onChange={(e) =>
                          setOverrideModal((m) => ({ ...m, form: { ...m.form, status: e.target.value } }))
                        }
                        className="w-full px-2.5 py-2 border rounded"
                      >
                        <option value="APPROVED">APPROVED</option>
                        <option value="PENDING">PENDING</option>
                        <option value="REJECTED">REJECTED</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Jumlah Hari</label>
                      <input
                        type="number"
                        min="1"
                        value={overrideModal.form.total_days}
                        onChange={(e) =>
                          setOverrideModal((m) => ({ ...m, form: { ...m.form, total_days: e.target.value } }))
                        }
                        className="w-full px-2.5 py-2 border rounded"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Alasan</label>
                    <textarea
                      rows={2}
                      value={overrideModal.form.reason}
                      onChange={(e) =>
                        setOverrideModal((m) => ({ ...m, form: { ...m.form, reason: e.target.value } }))
                      }
                      className="w-full px-2.5 py-2 border rounded"
                    />
                  </div>
                </>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setOverrideModal(null)}
                  className="px-3 py-2 rounded border border-[#E7E5DE] font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={overrideSaving}
                  className="px-4 py-2 rounded bg-[#18181B] text-white font-semibold cursor-pointer disabled:opacity-50"
                >
                  {overrideSaving ? 'Menyimpan...' : 'Simpan Override'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
