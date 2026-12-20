import React, { useState, useEffect, Suspense, useRef } from 'react';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import FilterBar from './FilterBar';
import ShiftTable from './ShiftTable';
import PhotoDetailModal from './PhotoDetailModal';
import LateReviewModal from './LateReviewModal';
import PrintableTimesheet from './PrintableTimesheet';
const StaffManagementTab = lazyWithRetry(() => import('./StaffManagementTab'));
const ShiftSchedulesTab = lazyWithRetry(() => import('./ShiftSchedulesTab'));
const ToiletInspectionTab = lazyWithRetry(() => import('./ToiletInspectionTab'));
const LeaveManagementTab = lazyWithRetry(() => import('./LeaveManagementTab'));
import AnnouncementManagementModal from './AnnouncementManagementModal';
import WipeLeaderboardModal from '../Leaderboard/WipeLeaderboardModal';
import SystemRecoveryModal from './SystemRecoveryModal';
const MonitoringAuditTab = lazyWithRetry(() => import('./MonitoringAuditTab'));
const PointManagementTab = lazyWithRetry(() => import('./PointManagementTab'));
const StaffReportsTab = lazyWithRetry(() => import('./StaffReportsTab'));
const QuizLeaderboardTab = lazyWithRetry(() => import('./QuizLeaderboardTab'));
const OvertimeManagementTab = lazyWithRetry(() => import('./OvertimeManagementTab'));
import StaffPublicProfileModal from '../StaffView/StaffPublicProfileModal';
import HodAuditSummaryTable from './HodAuditSummaryTable';
import { EditShiftModal, ManualShiftModal } from './ShiftEditModals';
const LatenessReviewTab = lazyWithRetry(() => import('./LatenessReviewTab'));
const StaffAuditTab = lazyWithRetry(() => import('./StaffAuditTab'));
const RosterAuditTab = lazyWithRetry(() => import('./RosterAuditTab'));
const ExecutiveAnalyticsTab = lazyWithRetry(() => import('./ExecutiveAnalyticsTab'));
const MasterSettingsTab = lazyWithRetry(() => import('./MasterSettingsTab'));
const FloorPlanTab = lazyWithRetry(() => import('./FloorPlanTab'));
import ManagerOverviewView from './ManagerOverviewView';
const ManagerStaffDirectoryView = lazyWithRetry(() => import('./ManagerStaffDirectoryView'));
import '../../styles/managerMockup.css';
import { getShifts, getShiftSchedules, getStaffList, getLeaveRequests, getAnnouncements, getAnnouncementReaders, getPoints, getStaffDayAdjustments, subscribeRealtimeEvents, sendPresenceHeartbeat, authorizeEarlyCheckout, getManagerOvertimeLogs, createManagerOvertimeLog, getRosterSwaps, getPendingRosterApprovals, getFloorPlanPendingCount, getRosterAudit, getStaffReports, getAdminStaffSuggestions, getManagerStaffBiodata, getSettings, getMasterSettings, getRosterWeek, getAdminStaffList, getStaffAuditTrail, getBreakAuthCode, triggerShiftReminders } from '../../utils/api';
import { getOperationalDateYMD, getOperationalYesterdayYMD, getWitaDateYMD, getAppNow, formatWitaDateTime, formatWitaTimeOnly, formatDuration } from '../../utils/time';
import { resolveShift, computeShiftLateMinutes, computeEffectiveLateMinutes } from '../../utils/shiftResolver';
import { readManagerCache, writeManagerCache, getManagerCacheStats } from '../../utils/managerLocalCache';
import { subscribeDataMutated } from '../../utils/dataSync';
import { showToast } from '../Common/Toast';
import { LayoutDashboard, Users, Clock, Radio, Building2, Sparkles, Eye, ShieldAlert, Trophy, FileText, Megaphone, Activity, Award, Unlock, AlertCircle, Star, RefreshCw, Timer, FileSpreadsheet, X, Calendar, ArrowLeftRight, TrendingUp, ChevronDown, ChevronUp, Sliders, Menu, HardDriveDownload, Printer, Bell, MoreHorizontal, Map as MapIcon } from 'lucide-react';

const MANAGER_UI_STORAGE_KEY = 'manager_ui_state';

function readManagerUiState(isReadOnly, isStrictViewOnly) {
  const fallback = { activeTab: 'OVERVIEW', staffHubTab: 'DIRECTORY', rosterHubTab: 'ROSTER', auditHubTab: 'LOG', settingsHubTab: 'MASTER' };
  try {
    const raw = localStorage.getItem(MANAGER_UI_STORAGE_KEY);
    if (!raw) return fallback;
    const saved = JSON.parse(raw);
    const allowedTabs = ['OVERVIEW', 'STAFF', 'ROSTER', 'AUDIT', 'LEAVE', 'OVERTIME', 'POINT', 'REPORTS', 'TOILET', 'QUIZ', 'FLOOR_PLAN', 'ANALYTICS', 'SETTINGS'];
    let activeTab = allowedTabs.includes(saved.activeTab) ? saved.activeTab : 'OVERVIEW';
    if (isReadOnly && (activeTab === 'SETTINGS' || activeTab === 'ANALYTICS')) activeTab = 'OVERVIEW';
    if (isStrictViewOnly && activeTab === 'ANALYTICS') activeTab = 'OVERVIEW';
    let staffHubTab = ['DIRECTORY', 'JEJAK'].includes(saved.staffHubTab) ? saved.staffHubTab : 'DIRECTORY';
    if (!isReadOnly && saved.staffHubTab === 'MANAGE') staffHubTab = 'MANAGE';
    const rosterHubTab = ['SUMMARY', 'ROSTER', 'PENDING_APPROVALS', 'BRIEFING', 'AUDIT', 'SWAPS'].includes(saved.rosterHubTab) ? saved.rosterHubTab : 'ROSTER';
    const auditHubTab = saved.auditHubTab === 'LATE' ? 'LATE' : 'LOG';
    let settingsHubTab = ['MASTER', 'SCHEDULES', 'SYSTEM'].includes(saved.settingsHubTab) ? saved.settingsHubTab : 'MASTER';
    if (isStrictViewOnly && settingsHubTab === 'MASTER') settingsHubTab = 'SCHEDULES';
    return { activeTab, staffHubTab, rosterHubTab, auditHubTab, settingsHubTab };
  } catch {
    return fallback;
  }
}

export default function ManagerDashboard({ venueSettings, refreshSettings, adminAuth, isReadOnly = false, onOpenLeaderboard }) {
  const isStrictViewOnly = Boolean(adminAuth?.strictViewOnly);
  const [persistedUi] = useState(() => readManagerUiState(isReadOnly, isStrictViewOnly));
  const [activeTab, setActiveTab] = useState(persistedUi.activeTab);
  const [staffHubTab, setStaffHubTab] = useState(persistedUi.staffHubTab);
  const [staffManageSubTab, setStaffManageSubTab] = useState('LIST');
  const [rosterHubTab, setRosterHubTab] = useState(persistedUi.rosterHubTab);
  const [auditHubTab, setAuditHubTab] = useState(persistedUi.auditHubTab);
  const [settingsHubTab, setSettingsHubTab] = useState(persistedUi.settingsHubTab);
  const [auditInitialStaff, setAuditInitialStaff] = useState(null);
  const [visitedTabs, setVisitedTabs] = useState(() => new Set(['OVERVIEW', persistedUi.activeTab]));
  const loadDataSeqRef = useRef(0);
  const loadDataRef = useRef(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const [directoryStaffList, setDirectoryStaffList] = useState([]);
  const [cachingAll, setCachingAll] = useState(false);
  const [cacheProgressText, setCacheProgressText] = useState('');
  const [cacheSizeLabel, setCacheSizeLabel] = useState(() => getManagerCacheStats().label);
  const [mgrBreakCode, setMgrBreakCode] = useState(null);

  useEffect(() => {
    let active = true;
    const fetchCode = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      getBreakAuthCode({ role: 'manager', pin: adminAuth?.pin })
        .then((res) => {
          if (active && res?.authorized) setMgrBreakCode(res);
        })
        .catch(() => {});
    };
    fetchCode();
    const unsub = subscribeRealtimeEvents((ev) => {
      if (ev === 'SHIFT_UPDATE') fetchCode();
    });
    const timer = setInterval(fetchCode, 30000);
    return () => {
      active = false;
      if (typeof unsub === 'function') unsub();
      clearInterval(timer);
    };
  }, [adminAuth?.pin]);
  const [pendingSwapsCount, setPendingSwapsCount] = useState(0);
  const [pendingRosterCount, setPendingRosterCount] = useState(0);
  const [pendingFloorPlanCount, setPendingFloorPlanCount] = useState(0);
  const [onDutyExpanded, setOnDutyExpanded] = useState(false);
  const [todayRosterMap, setTodayRosterMap] = useState({});
  const [todayRosterExpected, setTodayRosterExpected] = useState([]);
  const [approvedLeaveTodayKeys, setApprovedLeaveTodayKeys] = useState(() => new Set());

  useEffect(() => {
    setVisitedTabs((prev) => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });
  }, [activeTab]);

  useEffect(() => {
    try {
      localStorage.setItem(MANAGER_UI_STORAGE_KEY, JSON.stringify({ activeTab, staffHubTab, rosterHubTab, auditHubTab, settingsHubTab }));
    } catch {}
  }, [activeTab, staffHubTab, rosterHubTab, auditHubTab, settingsHubTab]);

  const [shifts, setShifts] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [pendingLeaveCount, setPendingLeaveCount] = useState(0);
  const [pendingPointsCount, setPendingPointsCount] = useState(0);
  const [pendingOvertimeCount, setPendingOvertimeCount] = useState(0);
  const [pendingLateCount, setPendingLateCount] = useState(0);
  const [pendingReportsCount, setPendingReportsCount] = useState(0);
  const [mangkirAlerts, setMangkirAlerts] = useState([]);
  const [excusedMangkirAlerts, setExcusedMangkirAlerts] = useState([]);
  const [overtimeSummaryByStaff, setOvertimeSummaryByStaff] = useState({});
  const [auditViewMode, setAuditViewMode] = useState('SHIFT_LOGS'); // 'SHIFT_LOGS' | 'HOD_SUMMARY'
  const [editingShift, setEditingShift] = useState(null);
  const [manualShiftModalState, setManualShiftModalState] = useState(null);
  const [hodAuditData, setHodAuditData] = useState({
    staffList: [],
    leaveRequests: [],
    overtimeLogs: [],
    pointTotals: [],
    dayAdjustments: [],
    startDate: '',
    endDate: ''
  });

  // Filters - Default to TODAY's operational shift cycle (07:00 AM cutoff)
  const [dateRange, setDateRange] = useState('TODAY');
  const [specificDate, setSpecificDate] = useState('');
  const [shiftFilter, setShiftFilter] = useState('ALL');
  const [venue, setVenue] = useState('ALL');
  const [department, setDepartment] = useState('ALL');
  const [flagFilter, setFlagFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  // Modals
  const [inspectData, setInspectData] = useState(null);
  const [wipeModalOpen, setWipeModalOpen] = useState(false);
  const [announcementsModalOpen, setAnnouncementsModalOpen] = useState(false);
  const [announcementInitialTab, setAnnouncementInitialTab] = useState('LIST');
  const [activeAnnouncement, setActiveAnnouncement] = useState(null);
  const [announcementCompliance, setAnnouncementCompliance] = useState(null);
  const [recoveryModalOpen, setRecoveryModalOpen] = useState(false);
  const [lateReviewShift, setLateReviewShift] = useState(null);
  const [visitedStaffId, setVisitedStaffId] = useState(null);

  // Early checkout authorization modal state
  const [earlyCheckoutShift, setEarlyCheckoutShift] = useState(null);
  const [earlyPin, setEarlyPin] = useState(adminAuth?.pin || '');
  const [earlyReason, setEarlyReason] = useState('Diizinkan pulang lebih awal oleh Manajer');
  const [earlySubmitting, setEarlySubmitting] = useState(false);
  const [earlyError, setEarlyError] = useState(null);

  // Grant Overtime ("Memberi Lembur") modal state from ShiftTable
  const [giveOvertimeShift, setGiveOvertimeShift] = useState(null);
  const [giveOvertimeMins, setGiveOvertimeMins] = useState(60);
  const [giveOvertimeReason, setGiveOvertimeReason] = useState('');
  const [giveOvertimeSaving, setGiveOvertimeSaving] = useState(false);

  // Export Excel Date Range Picker modal state (clamped to 60-day app storage retention)
  const EXPORT_RETENTION_DAYS = 60;
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportStartDate, setExportStartDate] = useState('');
  const [exportEndDate, setExportEndDate] = useState('');

  useEffect(() => {
    if (adminAuth?.pin) setEarlyPin(adminAuth.pin);
  }, [adminAuth]);

  const handleOpenEarlyCheckoutModal = (shift) => {
    setEarlyCheckoutShift(shift);
    setEarlyReason('Diizinkan pulang lebih awal oleh Manajer');
    setEarlyPin(adminAuth?.pin || '');
    setEarlyError(null);
  };

  const handleConfirmEarlyCheckout = async (e) => {
    e.preventDefault();
    if (!earlyCheckoutShift || earlySubmitting) return;
    const effectivePin = (earlyPin || adminAuth?.pin || '').trim();
    if (!effectivePin) {
      setEarlyError('PIN Otorisasi Manajer wajib diisi.');
      return;
    }
    setEarlySubmitting(true);
    setEarlyError(null);
    try {
      await authorizeEarlyCheckout(earlyCheckoutShift.id, effectivePin, earlyReason.trim());
      showToast(`Tombol check-out berhasil dibuka untuk ${earlyCheckoutShift.staff_name}!`, 'success');
      setEarlyCheckoutShift(null);
      await loadData();
    } catch (err) {
      setEarlyError(err.message || 'Gagal memberikan otorisasi check-out.');
    } finally {
      setEarlySubmitting(false);
    }
  };

  const departments = [
    'Server',
    'Cashier',
    'Bar',
    'Cleaning Service',
    'Storage Staff',
    'Kitchen',
    'Management'
  ];

  const loadActiveAnnouncement = async () => {
    try {
      const raw = await getAnnouncements({ activeOnly: true });
      const list = Array.isArray(raw) ? raw : (raw?.announcements || []);
      if (Array.isArray(list) && list.length > 0) {
        const top = list[0];
        setActiveAnnouncement(top);
        try {
          const report = await getAnnouncementReaders(top.id);
          setAnnouncementCompliance({
            readCount: report.read_count,
            totalStaff: report.total_active_staff,
            percentage: report.percentage,
            readersSet: new Set(report.readers.map(r => String(r.staff_id)))
          });
        } catch {}
      } else {
        setActiveAnnouncement(null);
        setAnnouncementCompliance(null);
      }
    } catch (e) {
      console.warn('Failed to load active announcement:', e);
    }
  };

  const loadPendingLateCount = async (activeSchedules) => {
    try {
      const CLEAN_RESET_DATE = '2026-11-23';
      const opToday = getOperationalDateYMD(new Date());
      const [y, m] = opToday.split('-');
      const monthStart = `${y}-${m}-01`;
      const startDate = monthStart < CLEAN_RESET_DATE ? CLEAN_RESET_DATE : monthStart;
      const lastDay = new Date(Number(y), Number(m), 0).getDate();
      const endDate = `${y}-${m}-${String(lastDay).padStart(2, '0')}`;
      const [rows, scheds] = await Promise.all([
        getShifts({ startDate, endDate }),
        Array.isArray(activeSchedules) && activeSchedules.length > 0 ? Promise.resolve(activeSchedules) : getShiftSchedules().catch(() => [])
      ]);
      const count = (Array.isArray(rows) ? rows : []).filter((s) => {
        if (!s.checkin_time && !s.check_in_time) return false;
        const isFlex9h = s.scheduled_start === 'FLEXIBLE' || s.shift_number === 99 || String(s.shift_name || '').toLowerCase().includes('fleksibel 9') || String(s.scheduled_end || '').toLowerCase().includes('9 jam');
        if (isFlex9h) return false;
        const flags = Array.isArray(s.flags) ? s.flags : [];
        const isApproved = s.late_status === 'APPROVED' || s.late_status === 'CLEARED_BY_MANAGER' || flags.includes('FLAG_LATE_EXCUSED');
        const isPartial = s.late_status === 'PARTIAL_APPROVED' || flags.includes('FLAG_LATE_PARTIAL');
        const isRejected = s.late_status === 'REJECTED';
        if (isApproved || isPartial || isRejected) return false;
        const isPendingReview = String(s.late_status || '').toUpperCase() === 'PENDING_REVIEW';
        const hasLateFlag = flags.some((f) => String(f).toLowerCase().includes('late'));
        const info = resolveShift(s, scheds || []);
        const resolvedMins = computeEffectiveLateMinutes(s, scheds || [], info);
        return isPendingReview || hasLateFlag || resolvedMins > 0;
      }).length;
      setPendingLateCount(count);
    } catch (e) {
      console.warn('Failed to load pending late count:', e);
    }
  };

  const loadPendingLeaveCount = async () => {
    try {
      const data = await getLeaveRequests({ status: 'PENDING' });
      if (Array.isArray(data)) {
        setPendingLeaveCount(data.length);
      }
    } catch (e) {
      console.warn('Failed to load pending leave requests:', e);
    }
  };

  const loadPendingPointsCount = async () => {
    try {
      const data = await getPoints({ cycleKey: 'CURRENT', status: 'PENDING' });
      if (Array.isArray(data?.points)) {
        setPendingPointsCount(data.points.length);
      }
    } catch (e) {
      console.warn('Failed to load pending points count:', e);
    }
  };

  const loadSchedules = async () => {
    try {
      const data = await getShiftSchedules();
      if (Array.isArray(data)) setSchedules(data);
    } catch (e) {
      console.warn('Failed to load schedules in dashboard:', e);
    }
  };

  const loadPendingReportsAndSuggestionsCount = async () => {
    try {
      const [reportsList, suggestionsList] = await Promise.all([
        getStaffReports(adminAuth?.pin || sessionStorage.getItem('manager_pin') || '').catch(() => []),
        getAdminStaffSuggestions().catch(() => [])
      ]);
      const pendingReports = (Array.isArray(reportsList) ? reportsList : []).filter(
        (r) => !r.status || r.status === 'PENDING'
      ).length;
      const newSuggestions = (Array.isArray(suggestionsList) ? suggestionsList : []).filter(
        (s) => !s.status || s.status === 'BARU'
      ).length;
      setPendingReportsCount(pendingReports + newSuggestions);
    } catch (e) {
      console.warn('Failed to load pending reports/suggestions count:', e);
    }
  };

  useEffect(() => {
    loadSchedules(); loadPendingLateCount();
    loadPendingLeaveCount();
    loadPendingPointsCount();
    loadPendingReportsAndSuggestionsCount();
    loadActiveAnnouncement();
    getRosterSwaps()
      .then((list) => {
        const pending = (Array.isArray(list) ? list : []).filter(
          (sw) =>
            sw.status === 'PENDING_MANAGER' ||
            sw.status === 'PENDING_PEER' ||
            sw.status === 'PENDING_CAPTAIN' ||
            sw.status === 'PENDING'
        ).length;
        setPendingSwapsCount(pending);
      })
      .catch(() => {});
    getPendingRosterApprovals()
      .then((list) => {
        setPendingRosterCount(Array.isArray(list) ? list.length : 0);
        getFloorPlanPendingCount().then((r) => setPendingFloorPlanCount(Number(r?.pendingCount) || 0)).catch(() => {});
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let timer = null;
    const unsub = subscribeDataMutated(['ALL'], () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        try { loadData(); } catch {}
        getFloorPlanPendingCount().then((r) => setPendingFloorPlanCount(Number(r?.pendingCount) || 0)).catch(() => {});
      }, 450);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsub();
    };
  }, []);

  // Listen to global Master Refresh button (refreshes all data in-place without logout/reload)
  useEffect(() => {
    const onMasterRefresh = () => {
      loadDataRef.current?.();
      loadSchedules(); loadPendingLateCount();
      loadPendingLeaveCount(); loadPendingLateCount();
      loadPendingPointsCount();
      loadPendingOvertimeCount();
      loadPendingReportsAndSuggestionsCount();
      loadActiveAnnouncement();
      getRosterSwaps()
        .then((list) => {
          const pending = (Array.isArray(list) ? list : []).filter(
            (sw) =>
              sw.status === 'PENDING_MANAGER' ||
              sw.status === 'PENDING_PEER' ||
              sw.status === 'PENDING_CAPTAIN' ||
              sw.status === 'PENDING'
          ).length;
          setPendingSwapsCount(pending);
        })
        .catch(() => {});
      getPendingRosterApprovals()
        .then((list) => {
        setPendingRosterCount(Array.isArray(list) ? list.length : 0);
        getFloorPlanPendingCount().then((r) => setPendingFloorPlanCount(Number(r?.pendingCount) || 0)).catch(() => {});
      })
        .catch(() => {});
    };
    window.addEventListener('app:master-refresh', onMasterRefresh);
    return () => window.removeEventListener('app:master-refresh', onMasterRefresh);
  }, []);

  const loadData = async () => {
    const seq = ++loadDataSeqRef.current;
    setLoading(true);
    try {
      const now = new Date();
      const currentOpToday = getOperationalDateYMD(now);
      let startDate = null;
      let endDate = null;

      const CLEAN_RESET_DATE = '2026-11-23';
      if (dateRange === 'CUSTOM' && specificDate) {
        startDate = specificDate;
        endDate = specificDate;
      } else if (dateRange === 'TODAY') {
        startDate = currentOpToday;
        endDate = currentOpToday;
      } else if (dateRange === 'YESTERDAY') {
        const opYesterday = getOperationalYesterdayYMD(now);
        startDate = opYesterday;
        endDate = opYesterday;
      } else if (dateRange === 'LAST_7_DAYS') {
        const [y, m, d] = currentOpToday.split('-').map(Number);
        const past7 = new Date(Date.UTC(y, m - 1, d - 7, 12, 0, 0));
        const past7Str = `${past7.getUTCFullYear()}-${String(past7.getUTCMonth() + 1).padStart(2, '0')}-${String(past7.getUTCDate()).padStart(2, '0')}`;
        startDate = past7Str < CLEAN_RESET_DATE ? CLEAN_RESET_DATE : past7Str;
        endDate = currentOpToday;
      } else if (dateRange === 'THIS_MONTH') {
        const [year, month] = currentOpToday.split('-');
        const mStart = `${year}-${month}-01`;
        startDate = mStart < CLEAN_RESET_DATE ? CLEAN_RESET_DATE : mStart;
        const lastDay = new Date(Number(year), Number(month), 0).getDate();
        endDate = `${year}-${month}-${String(lastDay).padStart(2, '0')}`;
      } else if (dateRange === 'SINCE_RESET' || dateRange === 'ALL') {
        startDate = CLEAN_RESET_DATE;
        endDate = currentOpToday;
      }

      const currentMonthKey = currentOpToday.slice(0, 7);
      const adjMonthKeys = [];
      if (startDate && endDate) {
        let cur = new Date(`${startDate}T12:00:00Z`);
        const endCur = new Date(`${endDate}T12:00:00Z`);
        while (cur <= endCur) {
          const ym = `${cur.getUTCFullYear()}-${String(cur.getUTCMonth() + 1).padStart(2, '0')}`;
          if (!adjMonthKeys.includes(ym)) adjMonthKeys.push(ym);
          cur.setUTCDate(cur.getUTCDate() + 15);
        }
        const endYm = endDate.slice(0, 7);
        if (!adjMonthKeys.includes(endYm)) adjMonthKeys.push(endYm);
      } else {
        adjMonthKeys.push(currentMonthKey);
      }

      const [shiftsData, staffListData, leaveData, otRes, ptData, auditTodayRes, adjResults] = await Promise.all([
        getShifts({
          startDate,
          endDate,
          venue,
          department,
          flagFilter,
          search
        }),
        getStaffList('ALL').catch(() => []),
        getLeaveRequests({}).catch(() => []),
        getManagerOvertimeLogs().catch(() => ({ logs: [] })),
        getPoints({ cycleKey: 'ALL' }).catch(() => ({ staffTotals: [] })),
        getRosterAudit({ startDate: currentOpToday, endDate: currentOpToday, venue: venue || 'ALL' }).catch(() => null),
        Promise.all(adjMonthKeys.map((ym) => getStaffDayAdjustments(ym).catch(() => ({ adjustments: [] }))))
      ]);
      if (seq !== loadDataSeqRef.current) return;
      setDirectoryStaffList(Array.isArray(staffListData) ? staffListData : []);

      const nowWitaParts = (() => {
        const parts = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Makassar',
          year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', hour12: false
        }).formatToParts(now);
        const m = {};
        for (const p of parts) m[p.type] = p.value;
        const h = Number(m.hour === '24' ? 0 : m.hour);
        return { ymd: `${m.year}-${m.month}-${m.day}`, mins: h * 60 + Number(m.minute) };
      })();
      const isAlpaPastGrace = (dateYmd, startTimeStr) => {
        if (!dateYmd) return false;
        if (dateYmd < nowWitaParts.ymd) return true;
        if (dateYmd > nowWitaParts.ymd) return false;
        if (!startTimeStr || !/^\d{1,2}:\d{2}/.test(String(startTimeStr))) return false;
        const [hh, mm] = String(startTimeStr).split(':').map(Number);
        return nowWitaParts.mins >= (hh * 60 + mm + 30);
      };
      const rawLeave = Array.isArray(leaveData) ? leaveData : [];
      const cleanLeave = rawLeave.filter((lr) => {
        const d = String(lr.start_date || lr.date || lr.created_at || '').slice(0, 10);
        return !d || d >= CLEAN_RESET_DATE;
      });

      const formatAccWita = (isoStr) => {
        if (!isoStr) return { dateStr: '-', timeStr: '-' };
        try {
          const dt = new Date(isoStr);
          if (Number.isNaN(dt.getTime())) return { dateStr: '-', timeStr: '-' };
          const parts = new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Asia/Makassar',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
          }).formatToParts(dt);
          const mp = {};
          for (const p of parts) mp[p.type] = p.value;
          return {
            dateStr: `${mp.day}/${mp.month}/${mp.year}`,
            timeStr: `${mp.hour === '24' ? '00' : mp.hour}:${mp.minute}`
          };
        } catch {
          return { dateStr: '-', timeStr: '-' };
        }
      };

      const findApprovedLeaveForStaffDate = (row, dateYmd) => {
        const staffNameLower = String(row.name || '').trim().toLowerCase();
        const rowIds = new Set([row.staffId, row.staffUuid, row.legacyCode].filter(Boolean).map(String));
        return cleanLeave.find((lv) => {
          const stUpper = String(lv.status || '').toUpperCase();
          if (stUpper !== 'APPROVED' && stUpper !== 'ADJUSTED') return false;
          const typeUpper = String(lv.type || lv.category || 'IZIN').toUpperCase();
          if (typeUpper === 'PULANG_AWAL' || typeUpper === 'TELAT') return false;
          const sDate = String(lv.approved_start_date || lv.start_date || lv.date || '').slice(0, 10);
          const eDate = String(lv.approved_end_date || lv.end_date || sDate).slice(0, 10);
          if (!sDate || dateYmd < sDate || dateYmd > eDate) return false;
          const lvIds = [lv.staff_id, lv.staff_uuid, lv.staff_legacy_code].filter(Boolean).map(String);
          if (lvIds.some((id) => rowIds.has(id))) return true;
          return staffNameLower && String(lv.staff_name || '').trim().toLowerCase() === staffNameLower;
        }) || null;
      };

      const detectedMangkir = [];
      const detectedExcused = [];
      for (const row of auditTodayRes?.rows || []) {
        for (const f of row.findings || []) {
          if (f.type === 'IZIN' && f.date === currentOpToday) {
            const matchedLv = findApprovedLeaveForStaffDate(row, f.date);
            const acc = formatAccWita(f.reviewedAt || matchedLv?.reviewed_at || matchedLv?.updated_at);
            detectedExcused.push({
              staffId: row.staffId,
              name: row.name,
              venue: row.venue,
              division: row.division,
              date: f.date,
              rosterLabel: f.rosterLabel,
              leaveType: f.actualLabel || matchedLv?.type || 'IZIN',
              reviewedBy: f.reviewedBy || matchedLv?.reviewed_by || 'Operational Manager',
              accDate: acc.dateStr,
              accTime: acc.timeStr
            });
            continue;
          }
          if (f.type !== 'ALPA') continue;
          const dm = row.dailyMatrix?.[f.date];
          if (isAlpaPastGrace(f.date, dm?.startTime)) {
            const matchedLv = findApprovedLeaveForStaffDate(row, f.date);
            if (matchedLv) {
              const acc = formatAccWita(matchedLv.reviewed_at || matchedLv.updated_at);
              detectedExcused.push({
                staffId: row.staffId,
                name: row.name,
                venue: row.venue,
                division: row.division,
                date: f.date,
                rosterLabel: f.rosterLabel,
                leaveType: matchedLv.type || 'IZIN',
                reviewedBy: matchedLv.reviewed_by || 'Operational Manager',
                accDate: acc.dateStr,
                accTime: acc.timeStr
              });
            } else {
              detectedMangkir.push({
                staffId: row.staffId,
                name: row.name,
                venue: row.venue,
                division: row.division,
                date: f.date,
                rosterLabel: f.rosterLabel,
                startTime: dm?.startTime || ''
              });
            }
          }
        }
      }
      setMangkirAlerts(detectedMangkir);
      setExcusedMangkirAlerts(detectedExcused);
      const rMap = {};
      const expectedList = [];
      for (const r of auditTodayRes?.rows || []) {
        const cell = r.dailyMatrix?.[currentOpToday];
        if (!cell) continue;
        const info = {
          floor: cell.floor || '',
          note: cell.note || '',
          label: cell.label || '',
          status: cell.status || '',
          startTime: cell.startTime || '',
          endTime: cell.endTime || '',
          venue: r.venue || '',
          division: r.division || '',
          name: r.name || ''
        };
        if (r.staffId) rMap[String(r.staffId).toUpperCase()] = info;
        if (r.staffUuid) rMap[String(r.staffUuid).toUpperCase()] = info;
        if (r.legacyCode) rMap[String(r.legacyCode).toUpperCase()] = info;
        if (r.name) rMap[String(r.name).trim().toLowerCase()] = info;
        if (cell.status && !['OFF', 'IZIN', 'NONE'].includes(cell.status)) {
          expectedList.push({
            staffId: r.staffId,
            staffUuid: r.staffUuid,
            name: r.name || '',
            venue: r.venue || '',
            division: r.division || '',
            floor: cell.floor || '',
            label: cell.label || '',
            note: cell.note || '',
            startTime: cell.startTime || ''
          });
        }
      }
      setTodayRosterMap(rMap);
      setTodayRosterExpected(expectedList);
      const leaveKeys = new Set();
      for (const lv of cleanLeave) {
        const stUpper = String(lv.status || '').toUpperCase();
        if (stUpper !== 'APPROVED' && stUpper !== 'ADJUSTED') continue;
        const typeUpper = String(lv.type || lv.category || 'IZIN').toUpperCase();
        if (typeUpper === 'PULANG_AWAL' || typeUpper === 'IZIN_PULANG_AWAL' || typeUpper === 'TELAT') continue;
        const sDate = String(lv.approved_start_date || lv.start_date || lv.date || '').slice(0, 10);
        const eDate = String(lv.approved_end_date || lv.end_date || sDate).slice(0, 10);
        if (!sDate || currentOpToday < sDate || currentOpToday > eDate) continue;
        if (lv.staff_id) leaveKeys.add(String(lv.staff_id).toUpperCase());
        if (lv.staff_uuid) leaveKeys.add(String(lv.staff_uuid).toUpperCase());
        if (lv.staff_legacy_code) leaveKeys.add(String(lv.staff_legacy_code).toUpperCase());
        if (lv.staff_name) leaveKeys.add(String(lv.staff_name).trim().toLowerCase());
      }
      for (const ex of detectedExcused) {
        if (ex.staffId) leaveKeys.add(String(ex.staffId).toUpperCase());
        if (ex.name) leaveKeys.add(String(ex.name).trim().toLowerCase());
      }
      setApprovedLeaveTodayKeys(leaveKeys);
      const rawOt = otRes?.logs || [];
      const cleanOt = rawOt.filter((ot) => {
        const d = String(ot.overtime_date || '').slice(0, 10);
        return !d || d >= CLEAN_RESET_DATE;
      });
      const cleanAdj = (adjResults || []).flatMap((r) => (Array.isArray(r) ? r : (r?.adjustments || [])));

      setShifts(shiftsData || []);
      setHodAuditData({
        staffList: Array.isArray(staffListData) ? staffListData : (staffListData?.staff || []),
        leaveRequests: cleanLeave,
        overtimeLogs: cleanOt,
        pointTotals: ptData?.staffTotals || [],
        dayAdjustments: cleanAdj,
        startDate: startDate || CLEAN_RESET_DATE,
        endDate: endDate || currentOpToday
      });
    } catch (err) {
      console.error('Failed to load dashboard data:', err);
      if (seq === loadDataSeqRef.current) {
        showToast(err?.message || 'Gagal memuat data dashboard. Periksa koneksi lalu coba lagi.', 'error');
      }
    } finally {
      if (seq === loadDataSeqRef.current) {
        setLoading(false);
      }
    }
  };

  loadDataRef.current = loadData;

  useEffect(() => {
    loadData();
  }, [dateRange, specificDate, venue, department, flagFilter, search]);

  const loadPendingOvertimeCount = async () => {
    try {
      const res = await getManagerOvertimeLogs();
      const allOt = res?.logs || [];
      const pending = allOt.filter((l) => {
        const st = String(l.status || '').toUpperCase();
        return st === 'PENDING' || st === 'PENDING_REVIEW' || st === 'WAITING_APPROVAL';
      }).length;
      setPendingOvertimeCount(pending);

      const map = {};
      const addKey = (k, mins, isApproved) => {
        if (!k) return;
        if (!map[k]) map[k] = { approvedMinutes: 0, totalCount: 0 };
        map[k].totalCount += 1;
        if (isApproved) map[k].approvedMinutes += mins;
      };
      allOt.forEach((ot) => {
        const isApproved = ot.status === 'APPROVED' || ot.status === 'PARTIAL';
        const mins = Number(ot.approved_minutes || 0);
        if (ot.staff_id) addKey(String(ot.staff_id).toUpperCase(), mins, isApproved);
        if (ot.staff_uuid) addKey(String(ot.staff_uuid).toUpperCase(), mins, isApproved);
        if (ot.staff_name) addKey(String(ot.staff_name).trim().toLowerCase(), mins, isApproved);
      });
      setOvertimeSummaryByStaff(map);
    } catch {}
  };

  useEffect(() => {
    loadPendingOvertimeCount();
  }, []);

  useEffect(() => {
    let shiftDebounceTimer = null;
    let pendingShiftRefresh = false;

    const triggerShiftRefresh = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        pendingShiftRefresh = true;
        return;
      }
      if (shiftDebounceTimer) clearTimeout(shiftDebounceTimer);
      shiftDebounceTimer = setTimeout(() => {
        loadData();
        loadPendingLeaveCount(); loadPendingLateCount();
      }, 1500);
    };

    const onVisChange = () => {
      if (typeof document !== 'undefined' && !document.hidden && pendingShiftRefresh) {
        pendingShiftRefresh = false;
        loadData();
        loadPendingLeaveCount(); loadPendingLateCount();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisChange);
    }

    const unsubscribe = subscribeRealtimeEvents((eventType) => {
      if (eventType === 'SHIFT_UPDATE') {
        triggerShiftRefresh();
      } else if (eventType === 'LEAVE_UPDATE') {
        loadPendingLeaveCount(); loadPendingLateCount();
      } else if (eventType === 'OVERTIME_UPDATE') {
        loadPendingOvertimeCount();
      } else if (eventType === 'ANNOUNCEMENT_UPDATE' || eventType === 'ANNOUNCEMENT_READ') {
        loadActiveAnnouncement();
      } else if (eventType === 'POINT_UPDATE') {
        loadPendingPointsCount();
      } else if (eventType === 'REPORT_SUBMITTED' || eventType === 'REPORT_UPDATED' || eventType === 'SUGGESTION_UPDATE') {
        loadPendingReportsAndSuggestionsCount();
      }
    });

    return () => {
      if (shiftDebounceTimer) clearTimeout(shiftDebounceTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisChange);
      }
      unsubscribe();
    };
  }, []);

  // Presence Heartbeat for Management / Assistant Manager Session
  useEffect(() => {
    if (!adminAuth) return;
    const isAsstMgr = adminAuth.role === 'VIEW_ONLY' || isReadOnly;
    const sendBeat = () => {
      if (document.hidden) return; // Don't track if tab is hidden
      sendPresenceHeartbeat({
        id: isAsstMgr ? 'asst_manager' : 'op_manager',
        name: isAsstMgr ? (adminAuth.staffName || 'Sherly') : 'Operational Manager',
        role: isAsstMgr ? 'Assistant Manager' : 'Operational Manager',
        venue: 'Management',
        type: isAsstMgr ? 'ASSISTANT_MANAGER' : 'MANAGER'
      }).catch(() => {});
    };
    sendBeat();
    // 3-minute keepalive instead of 30s aggressive polling
    const interval = setInterval(sendBeat, 45000);
    return () => clearInterval(interval);
  }, [adminAuth, isReadOnly]);

  const displayedShifts = React.useMemo(() => {
    if (shiftFilter === 'ALL') return shifts;
    return shifts.filter((s) => {
      const info = resolveShift(s, schedules);
      if (shiftFilter === 'FLEX') {
        return info.shiftNumber === null || info.shiftName.toLowerCase().includes('fleksibel');
      }
      return String(info.shiftNumber) === String(shiftFilter);
    });
  }, [shifts, shiftFilter, schedules]);

  // Live Floor Staff (Sedang Bertugas Detik Ini, kecualikan yang sedang izin/sakit/cuti ACC hari ini)
  const onDutyShifts = React.useMemo(() => {
    return shifts.filter((s) => {
      const isOpen = !s.checkout_time || s.status === 'IN_PROGRESS' || s.status === 'ON_DUTY' || s.status === 'ON_BREAK';
      if (!isOpen) return false;
      const keys = [
        s.staff_id ? String(s.staff_id).toUpperCase() : '',
        s.staff_uuid ? String(s.staff_uuid).toUpperCase() : '',
        s.staff_name ? String(s.staff_name).trim().toLowerCase() : ''
      ].filter(Boolean);
      if (keys.some((k) => approvedLeaveTodayKeys.has(k))) return false;
      return true;
    });
  }, [shifts, approvedLeaveTodayKeys]);

  const jpOnDuty = React.useMemo(() => onDutyShifts.filter((s) => s.staff_venue === 'JP Karaoke'), [onDutyShifts]);
  const lcOnDuty = React.useMemo(() => onDutyShifts.filter((s) => s.staff_venue !== 'JP Karaoke'), [onDutyShifts]);
  const completedTodayShifts = React.useMemo(
    () =>
      shifts.filter(
        (s) => Boolean(s.checkout_time) && s.status !== 'IN_PROGRESS' && s.status !== 'ON_DUTY' && s.status !== 'ON_BREAK'
      ),
    [shifts]
  );

  const getExportDateBounds = () => {
    const CLEAN_RESET_DATE = '2026-11-23';
    const nowApp = getAppNow();
    const todayYmd = getOperationalDateYMD(nowApp);
    const [y, m, d] = todayYmd.split('-').map(Number);
    const minDt = new Date(Date.UTC(y, m - 1, d - EXPORT_RETENTION_DAYS, 12, 0, 0));
    const rawMinYmd = `${minDt.getUTCFullYear()}-${String(minDt.getUTCMonth() + 1).padStart(2, '0')}-${String(minDt.getUTCDate()).padStart(2, '0')}`;
    const minYmd = rawMinYmd < CLEAN_RESET_DATE ? CLEAN_RESET_DATE : rawMinYmd;
    const monthStart = `${String(y)}-${String(m).padStart(2, '0')}-01`;
    const defaultStart = monthStart < minYmd ? minYmd : monthStart;
    return { todayYmd, minYmd, defaultStart };
  };

  const handleOpenExportModal = () => {
    const { todayYmd, defaultStart } = getExportDateBounds();
    setExportStartDate(defaultStart);
    setExportEndDate(todayYmd);
    setExportModalOpen(true);
  };

  const handleExportCsv = async (customStart, customEnd) => {
    const { todayYmd, minYmd, defaultStart } = getExportDateBounds();
    const startDate = customStart || defaultStart;
    const endDate = customEnd || todayYmd;

    if (startDate < minYmd) {
      showToast(`Rentang data maksimal ${EXPORT_RETENTION_DAYS} hari terakhir (sejak ${minYmd}) sesuai kapasitas penyimpanan aplikasi.`, 'error');
      return;
    }
    if (startDate > endDate || endDate > todayYmd) {
      showToast('Rentang tanggal tidak valid.', 'error');
      return;
    }

    setExportModalOpen(false);
    setIsExporting(true);
    try {
      const nowApp = getAppNow();
      const exportTimestamp = formatWitaDateTime(nowApp.toISOString());

      // Determine all months & years covered by [startDate..endDate]
      const monthKeys = [];
      const yearKeys = new Set();
      let cursor = new Date(`${startDate}T12:00:00Z`);
      const endCursor = new Date(`${endDate}T12:00:00Z`);
      while (cursor <= endCursor) {
        const ym = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`;
        if (!monthKeys.includes(ym)) monthKeys.push(ym);
        yearKeys.add(String(cursor.getUTCFullYear()));
        cursor.setUTCDate(cursor.getUTCDate() + 15);
      }
      const endYm = endDate.slice(0, 7);
      if (!monthKeys.includes(endYm)) monthKeys.push(endYm);
      yearKeys.add(endDate.slice(0, 4));

      const [monthShifts, allStaffList, leaveResults, adjResults, overtimeData, pointsData, rosterAudit, biodataMap] = await Promise.all([
        getShifts({ startDate, endDate }),
        getStaffList('ALL'),
        Promise.all(Array.from(yearKeys).map((yr) => getLeaveRequests({ year: yr }).catch(() => []))),
        Promise.all(monthKeys.map((ym) => getStaffDayAdjustments(ym).catch(() => ({ adjustments: [] })))),
        getManagerOvertimeLogs().catch(() => ({ logs: [] })),
        getPoints({ cycleKey: 'ALL' }).catch(() => null),
        getRosterAudit({ startDate, endDate, venue: 'ALL', division: 'ALL' }).catch(() => null),
        getManagerStaffBiodata().catch(() => ({}))
      ]);

      const allLeaveRequests = leaveResults.flat();
      const mergedAdjustments = adjResults.flatMap((r) => r?.adjustments || []);

      // Strictly filter completed shifts only (strictly exclude ON_DUTY / IN_PROGRESS)
      const completedShifts = (monthShifts || []).filter(
        (s) =>
          (s.status === 'COMPLETED' || (s.checkout_time && s.status !== 'IN_PROGRESS' && s.status !== 'ON_DUTY')) &&
          s.checkin_time
      );

      let cachedMaster = null;
      try { cachedMaster = JSON.parse(localStorage.getItem('master_settings_cache') || 'null'); } catch {}
      const masterSettings = await getMasterSettings().catch(() => cachedMaster);
      const exportConfig = masterSettings?.excel_export_config || cachedMaster?.excel_export_config || null;
      if (masterSettings) { try { localStorage.setItem('master_settings_cache', JSON.stringify(masterSettings)); } catch {} }
      const { exportMonthlyPayrollReport } = await import('../../utils/excelExport');
      await exportMonthlyPayrollReport({
        shifts: completedShifts,
        allStaff: allStaffList || [],
        leaveRequests: allLeaveRequests || [],
        dayAdjustments: mergedAdjustments,
        overtimeLogs: overtimeData?.logs || [],
        staffPointTotals: pointsData?.staffTotals || [],
        schedules: schedules || [],
        periodStart: startDate,
        periodEnd: endDate,
        exportTimestamp,
        rosterAudit,
        biodataMap: biodataMap || {}, exportConfig
      });
    } catch (err) {
      console.error('Failed to export Excel payroll recap:', err);
      showToast('Gagal mengekspor Rekap Gaji Excel: ' + (err.message || 'Terjadi kesalahan sistem'), 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleOpenGiveOvertimeModal = (shift) => {
    setGiveOvertimeShift(shift);
    setGiveOvertimeMins(60);
    setGiveOvertimeReason('Datang lebih awal / tambahan jam operasional');
  };

  const handleSubmitGiveOvertime = async (e) => {
    e.preventDefault();
    if (!giveOvertimeShift) return;
    const mins = Math.round(Number(giveOvertimeMins));
    if (!Number.isFinite(mins) || mins < 15 || mins > 720) {
      showToast('Durasi lembur harus antara 15 hingga 720 menit.', 'error');
      return;
    }
    if (!giveOvertimeReason.trim()) {
      showToast('Alasan pemberian lembur wajib diisi.', 'error');
      return;
    }
    setGiveOvertimeSaving(true);
    try {
      const checkinHm = giveOvertimeShift.checkin_time
        ? formatWitaTimeOnly(giveOvertimeShift.checkin_time).slice(0, 5)
        : '09:00';
      const shiftDate = giveOvertimeShift.date || getOperationalDateYMD(giveOvertimeShift.checkin_time);
      await createManagerOvertimeLog({
        staffId: giveOvertimeShift.staff_id || giveOvertimeShift.staff_uuid || giveOvertimeShift.staff_name,
        overtimeDate: shiftDate,
        startTime: /^\d{2}:\d{2}$/.test(checkinHm) ? checkinHm : '09:00',
        durationMinutes: mins,
        reason: giveOvertimeReason.trim(),
        approvedMinutes: mins,
        managerNote: `Diberikan langsung oleh Manager (+${mins} menit)`,
        reviewedBy: adminAuth?.staffName || adminAuth?.role || 'Management'
      });
      showToast(`Berhasil memberi lembur +${mins} menit untuk ${giveOvertimeShift.staff_name}!`, 'success');
      setGiveOvertimeShift(null);
      loadPendingOvertimeCount();
    } catch (err) {
      showToast(err.message || 'Gagal memberi lembur', 'error');
    } finally {
      setGiveOvertimeSaving(false);
    }
  };

  const handleExportPdf = async (customStart = exportStartDate, customEnd = exportEndDate) => {
    const { todayYmd, minYmd, defaultStart } = getExportDateBounds();
    const startDate = customStart || defaultStart;
    const endDate = customEnd || todayYmd;

    if (startDate < minYmd) {
      showToast(`Rentang data maksimal ${EXPORT_RETENTION_DAYS} hari terakhir (sejak ${minYmd}) sesuai kapasitas penyimpanan aplikasi.`, 'error');
      return;
    }
    if (startDate > endDate || endDate > todayYmd) {
      showToast('Rentang tanggal tidak valid.', 'error');
      return;
    }

    setExportModalOpen(false);
    setIsExporting(true);
    try {
      const nowApp = getAppNow();
      const exportTimestamp = formatWitaDateTime(nowApp.toISOString());
      let cachedMaster = null;
      try { cachedMaster = JSON.parse(localStorage.getItem('master_settings_cache') || 'null'); } catch {}
      const masterSettings = await getMasterSettings().catch(() => cachedMaster);
      const exportConfig = masterSettings?.excel_export_config || cachedMaster?.excel_export_config || null;

      const monthKeys = [];
      const yearKeys = new Set();
      let cursor = new Date(`${startDate}T12:00:00Z`);
      const endCursor = new Date(`${endDate}T12:00:00Z`);
      while (cursor <= endCursor) {
        const ym = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`;
        if (!monthKeys.includes(ym)) monthKeys.push(ym);
        yearKeys.add(String(cursor.getUTCFullYear()));
        cursor.setUTCDate(cursor.getUTCDate() + 15);
      }
      const endYm = endDate.slice(0, 7);
      if (!monthKeys.includes(endYm)) monthKeys.push(endYm);
      yearKeys.add(endDate.slice(0, 4));

      const [monthShifts, allStaffList, leaveResults, adjResults, overtimeData, pointsData] = await Promise.all([
        getShifts({ startDate, endDate }),
        getStaffList('ALL'),
        Promise.all(Array.from(yearKeys).map((yr) => getLeaveRequests({ year: yr }).catch(() => []))),
        Promise.all(monthKeys.map((ym) => getStaffDayAdjustments(ym).catch(() => ({ adjustments: [] })))),
        getManagerOvertimeLogs().catch(() => ({ logs: [] })),
        getPoints({ cycleKey: 'ALL' }).catch(() => null)
      ]);

      const completedShifts = (monthShifts || []).filter(
        (sh) => (sh.status === 'COMPLETED' || (sh.checkout_time && sh.status !== 'IN_PROGRESS' && sh.status !== 'ON_DUTY')) && sh.checkin_time
      );

      const { exportAttendancePdfReport } = await import('../../utils/pdfExport');
      await exportAttendancePdfReport({
        shifts: completedShifts,
        allStaff: allStaffList || [],
        leaveRequests: leaveResults.flat() || [],
        dayAdjustments: adjResults.flatMap((r) => r?.adjustments || []),
        overtimeLogs: overtimeData?.logs || [],
        staffPointTotals: pointsData?.staffTotals || [],
        schedules: schedules || [],
        periodStart: startDate,
        periodEnd: endDate,
        exportTimestamp,
        venueFilter: venue || 'ALL',
        exportConfig
      });
      showToast(`PDF Rekap (${startDate} s/d ${endDate}) berhasil diunduh.`, 'success');
    } catch (err) {
      console.error('Failed to export PDF recap:', err);
      showToast('Gagal mengekspor PDF: ' + (err.message || 'Terjadi kesalahan sistem'), 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  // Auto-redirect if in read-only mode and somehow on edit-only hubs
  useEffect(() => {
    if (isReadOnly && activeTab === 'SETTINGS') {
      setActiveTab('AUDIT');
    }
    if (isReadOnly && activeTab === 'STAFF' && staffHubTab === 'MANAGE') {
      setStaffHubTab('DIRECTORY');
    }
  }, [isReadOnly, activeTab, staffHubTab]);

  const handleOpenStaffTrail = (staffObj) => {
    if (!staffObj) return;
    setAuditInitialStaff({ ...staffObj, _openAt: Date.now() });
    setStaffHubTab('JEJAK');
    setActiveTab('STAFF');
    setMobileNavOpen(false);
  };

  const handleNavigateTab = (tabId) => {
    switch (tabId) {
      case 'STAFF_DIRECTORY':
        setStaffHubTab('DIRECTORY');
        setActiveTab('STAFF');
        break;
      case 'STAFF':
        setStaffHubTab('MANAGE');
        setActiveTab('STAFF');
        break;
      case 'STAFF_TRAIL':
      case 'STAFF_AUDIT':
        setStaffHubTab('JEJAK');
        setActiveTab('STAFF');
        break;
      case 'ROSTER_SUMMARY':
        setRosterHubTab('SUMMARY');
        setActiveTab('ROSTER');
        break;
      case 'SWAPS':
        setRosterHubTab('SWAPS');
        setActiveTab('ROSTER');
        break;
      case 'LATE_REVIEW':
        setAuditHubTab('LATE');
        setActiveTab('AUDIT');
        break;
      case 'SCHEDULES':
        setSettingsHubTab('SCHEDULES');
        setActiveTab('SETTINGS');
        break;
      case 'MASTER_SETTINGS':
        setSettingsHubTab('MASTER');
        setActiveTab('SETTINGS');
        break;
      case 'MONITORING':
        setSettingsHubTab('SYSTEM');
        setActiveTab('SETTINGS');
        break;
      case 'AUDIT':
        setAuditHubTab('LOG');
        setActiveTab('AUDIT');
        break;
      default:
        setActiveTab(tabId);
        break;
    }
    setMobileNavOpen(false);
  };

  const handleGlobalRefresh = () => {
    window.dispatchEvent(new CustomEvent('app:master-refresh', { detail: { ts: Date.now() } }));
  };

  useEffect(() => {
    setCacheSizeLabel(getManagerCacheStats().label);
  }, [activeTab]);

  const handleCacheAllManagerData = async () => {
    if (cachingAll) return;
    setCachingAll(true);
    setCacheProgressText('Mengunduh…');
    try {
      const todayYmd = getOperationalDateYMD();
      const currentMonth = todayYmd.slice(0, 7);
      const d14 = new Date(`${todayYmd}T12:00:00Z`);
      d14.setUTCDate(d14.getUTCDate() - 13);
      const start14 = d14.toISOString().slice(0, 10);

      const dt = new Date(`${todayYmd}T12:00:00Z`);
      const dow = dt.getUTCDay();
      dt.setUTCDate(dt.getUTCDate() + (dow === 0 ? -6 : 1 - dow));
      const weekStart = dt.toISOString().slice(0, 10);

      const [stList, ptsRes, settingsRes, monthShifts, leavesRes, adjRes, rosterRes, adminStaff, pendingRoster, otRes] = await Promise.all([
        getStaffList('ALL').catch(() => []),
        getPoints().catch(() => ({ points: [] })),
        getSettings().catch(() => ({})),
        getShifts({ startDate: `${currentMonth}-01`, endDate: todayYmd, venue: 'ALL' }).catch(() => []),
        getLeaveRequests().catch(() => []),
        getStaffDayAdjustments(currentMonth).catch(() => []),
        getRosterWeek(weekStart).catch(() => null),
        getAdminStaffList().catch(() => []),
        getPendingRosterApprovals().catch(() => []),
        getManagerOvertimeLogs().catch(() => ({ logs: [] }))
      ]);

      const cleanStaff = (Array.isArray(stList) ? stList : []).filter((s) => s.is_active !== false);
      const ptsArr = Array.isArray(ptsRes?.points) ? ptsRes.points : Array.isArray(ptsRes) ? ptsRes : [];
      const shArr = Array.isArray(monthShifts) ? monthShifts : [];
      const leavesArr = Array.isArray(leavesRes?.requests) ? leavesRes.requests : Array.isArray(leavesRes) ? leavesRes : [];
      const adjArr = Array.isArray(adjRes?.adjustments) ? adjRes.adjustments : Array.isArray(adjRes) ? adjRes : [];
      const otArr = Array.isArray(otRes?.logs) ? otRes.logs : [];

      writeManagerCache('overview_14d_ALL', shArr.filter((s) => (s.date || s.shift_date || '') >= start14));
      writeManagerCache('staff_dir_ALL', {
        staffList: cleanStaff,
        pointsList: ptsArr,
        streaksMap: settingsRes?.staff_streaks || {},
        profilesMap: settingsRes?.staff_profiles || {},
        monthShifts: shArr
      });
      writeManagerCache('leave_requests', leavesArr);
      writeManagerCache('overtime_logs', otArr);

      if (rosterRes) {
        writeManagerCache(`roster_week_${weekStart}`, {
          dates: rosterRes.dates || [],
          entriesByStaff: rosterRes.entriesByStaff || {},
          schedules: rosterRes.schedules || [],
          swaps: rosterRes.swaps || [],
          approvals: rosterRes.approvals || {},
          pendingArr: Array.isArray(pendingRoster) ? pendingRoster : [],
          activeStaff: (Array.isArray(adminStaff) ? adminStaff : []).filter((s) => s.is_active)
        });
      }

      let done = 0;
      for (let i = 0; i < cleanStaff.length; i += 4) {
        const batch = cleanStaff.slice(i, i + 4);
        await Promise.all(
          batch.map(async (s) => {
            const idStr = String(s.id);
            const uuidStr = s.uuid ? String(s.uuid) : '';
            const trail = await getStaffAuditTrail(s.id).catch(() => []);
            const trailList = Array.isArray(trail?.logs)
              ? trail.logs
              : Array.isArray(trail?.auditLogs)
              ? trail.auditLogs
              : Array.isArray(trail)
              ? trail
              : [];
            const myShifts = shArr.filter((x) => String(x.staff_id) === idStr || (uuidStr && String(x.staff_id) === uuidStr));
            const myPts = ptsArr.filter(
              (p) =>
                String(p.staff_id) === idStr ||
                String(p.staff_uuid || '') === idStr ||
                (uuidStr && (String(p.staff_id) === uuidStr || String(p.staff_uuid || '') === uuidStr))
            );
            const myLeaves = leavesArr.filter(
              (l) =>
                (String(l.staff_id) === idStr || (uuidStr && String(l.staff_id) === uuidStr)) &&
                String(l.status || '').toUpperCase() === 'PENDING'
            );
            const myAdj = adjArr.find((a) => String(a.staff_id) === idStr || (uuidStr && String(a.staff_id) === uuidStr));
            writeManagerCache(`staff_trail_${s.id}_${currentMonth}`, {
              historyShifts: myShifts,
              auditLogs: trailList,
              staffPoints: myPts,
              pendingLeaves: myLeaves,
              dayAdjustment: Number(myAdj?.adjustment_days) || 0
            });
            done += 1;
            setCacheProgressText(`${done}/${cleanStaff.length}`);
          })
        );
      }

      const statsAfter = getManagerCacheStats();
      setCacheSizeLabel(statsAfter.label);
      showToast(`Seluruh cache Manager (${statsAfter.label}, ${cleanStaff.length} staf & Roster) tersimpan lokal!`, 'success');
    } catch (e) {
      showToast(e.message || 'Gagal cache semua data', 'error');
    } finally {
      setCachingAll(false);
      setCacheProgressText('');
    }
  };

  return (
    <div className="mc-root min-h-screen px-3 sm:px-6 py-4 sm:py-6">
      <div className="no-print max-w-[1280px] mx-auto space-y-4">
        {/* View Only Mode Notification Banner */}
        {isReadOnly && (
          <div className="bg-white border border-[#E6E8EC] text-[#171B21] p-3.5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center space-x-3">
              <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                <Eye className="w-5 h-5 stroke-[2]" />
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <span className="text-sm font-bold text-[#171B21]">
                    {isStrictViewOnly ? 'Mode View Only (Divisi View Only)' : 'Mode Pengawas (Assistant Manager)'}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-[#F4F5F7] text-[#3D434D] border border-[#E6E8EC]">
                    Read Only
                  </span>
                </div>
                <p className="text-xs text-[#7A828E] font-medium mt-0.5">
                  Login: <span className="font-semibold text-[#171B21]">{adminAuth?.staffName || 'Assistant Manager'}</span> •{' '}
                  {isStrictViewOnly
                    ? 'Akses khusus melihat laporan dan Export Excel.'
                    : 'Khusus monitoring laporan absensi, perizinan, dan poin.'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Mockup Shell: 236px Sidebar + Main Column */}
        {(() => {
          const tabGroups = [
            {
              key: 'UTAMA',
              label: '',
              items: [
                { id: 'OVERVIEW', icon: LayoutDashboard, label: 'Ringkasan' },
                { id: 'STAFF', icon: Users, label: 'Staf' },
                { id: 'ROSTER', icon: Calendar, label: 'Roster & Shift', badge: pendingRosterCount + pendingSwapsCount },
                { id: 'AUDIT', icon: ShieldAlert, label: 'Audit & Telat', badge: pendingLateCount }
              ]
            },
            {
              key: 'OPS',
              label: 'Operasional',
              items: [
                { id: 'LEAVE', icon: FileText, label: 'Izin & Cuti', badge: pendingLeaveCount },
                { id: 'OVERTIME', icon: Timer, label: 'Lembur', badge: pendingOvertimeCount },
                { id: 'POINT', icon: Award, label: 'Poin & Sanksi', badge: pendingPointsCount },
                { id: 'REPORTS', icon: Star, label: 'Aduan & Bintang', badge: pendingReportsCount },
                { id: 'TOILET', icon: Sparkles, label: 'Toilet QR' },
                { id: 'FLOOR_PLAN', icon: MapIcon, label: 'Denah & Map Floor', badge: pendingFloorPlanCount },
                { id: 'QUIZ', icon: Trophy, label: 'Kuis' }
              ]
            },
            ...(!isReadOnly
              ? [{
                  key: 'SISTEM',
                  label: 'Sistem',
                  items: [
                    ...(!isStrictViewOnly ? [{ id: 'ANALYTICS', icon: TrendingUp, label: 'Executive Analytics' }] : []),
                    { id: 'SETTINGS', icon: Sliders, label: 'Pengaturan' }
                  ]
                }]
              : [])
          ];

          const allItems = tabGroups.flatMap((g) => g.items);
          const currentItem = allItems.find((t) => t.id === activeTab) || { label: 'Ringkasan Operasional' };

          const renderNavList = (onSelectExtra) => (
            <nav className="mc-nav">
              {tabGroups.map((grp) => (
                <React.Fragment key={grp.key}>
                  {grp.label && <div className="mc-nav-sec">{grp.label}</div>}
                  {grp.items.map((tab) => {
                    const Icon = tab.icon;
                    const isActive = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(tab.id);
                          if (onSelectExtra) onSelectExtra();
                        }}
                        className={`mc-nav-btn ${isActive ? 'on' : ''}`}
                      >
                        <Icon className="w-[17px] h-[17px] shrink-0" style={{ color: isActive ? '#fff' : '#7A828E' }} />
                        <span className="truncate">{tab.label}</span>
                        {tab.badge > 0 && <span className="mc-bdg">{tab.badge}</span>}
                      </button>
                    );
                  })}
                </React.Fragment>
              ))}
            </nav>
          );

          const managerName = adminAuth?.staffName || 'Ryan Gerrit';
          const managerRole = isReadOnly ? 'Assistant Manager' : 'Operational Manager';
          const managerInitials = managerName
            .split(/\s+/)
            .slice(0, 2)
            .map((p) => p[0]?.toUpperCase() || '')
            .join('') || 'MG';

          return (
            <div className="mc-shell">
              {/* LEFT SIDEBAR (Desktop) */}
              <aside className="mc-side">
                <div className="mc-brand">
                  <div className="mc-mark">JP</div>
                  <div>
                    <div className="mc-t">Manager Console</div>
                    <div className="mc-s">LuckyCat · JP Karaoke</div>
                  </div>
                </div>
                {renderNavList()}
                <div className="mc-side-foot">
                  <div className="mc-user">
                    <div className="mc-ava">{managerInitials}</div>
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-bold leading-tight truncate">{managerName}</div>
                      <div className="text-[10.5px] text-[#7A828E] truncate">{managerRole}</div>
                    </div>
                  </div>
                </div>
              </aside>

              {/* MOBILE DRAWER */}
              {mobileNavOpen && (
                <div className="fixed inset-0 z-50 lg:hidden flex">
                  <div className="fixed inset-0 bg-black/30" onClick={() => setMobileNavOpen(false)} />
                  <div className="relative z-10 w-64 max-w-[82vw] bg-white h-full flex flex-col border-r border-[#E6E8EC]">
                    <div className="mc-brand justify-between border-b border-[#EEF0F3]">
                      <div className="flex items-center gap-2.5">
                        <div className="mc-mark">JP</div>
                        <div>
                          <div className="mc-t">Manager Console</div>
                          <div className="mc-s">LuckyCat · JP Karaoke</div>
                        </div>
                      </div>
                      <button type="button" onClick={() => setMobileNavOpen(false)} className="mc-iconbtn">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    {renderNavList(() => setMobileNavOpen(false))}
                  </div>
                </div>
              )}

              {/* MAIN COLUMN */}
              <div className="mc-main">
                <header className="mc-top">
                  <div className="min-w-0">
                    <div className="mc-tt truncate">
                      {activeTab === 'OVERVIEW' ? 'Ringkasan Operasional' : currentItem.label}
                    </div>
                    <div className="mc-td">
                      {getOperationalDateYMD()} · LuckyCat &amp; JP Karaoke
                    </div>
                  </div>
                  <div className="mc-top-right relative">
                    <span className="mc-chip hidden sm:inline-flex">
                      <span className="dotg" />
                      Live · {shifts.filter((s) => !(s.checkout_time || s.check_out_time)).length} bertugas
                    </span>
                    {mgrBreakCode?.code && (
                      <button
                        type="button"
                        onClick={() =>
                          getBreakAuthCode({ role: 'manager', pin: adminAuth?.pin })
                            .then((res) => res?.authorized && setMgrBreakCode(res))
                            .catch(() => {})
                        }
                        className="mc-chip cursor-pointer"
                        style={{ background: '#E7F4EF', borderColor: '#CBE7DB', color: '#0A5C44' }}
                        title="PIN 1x pakai untuk otorisasi istirahat (otomatis ganti baru setelah dipakai, klik untuk refresh)"
                      >
                        PIN Break (1x): <strong className="mc-num text-xs">{mgrBreakCode.code}</strong>
                      </button>
                    )}
                    <select
                      value={venue}
                      onChange={(e) => setVenue(e.target.value)}
                      className="px-2.5 py-1.5 rounded-[10px] border border-[#E6E8EC] bg-white text-[12.5px] font-semibold text-[#3D434D] cursor-pointer"
                    >
                      <option value="ALL">Semua Venue</option>
                      <option value="LuckyCat">LuckyCat</option>
                      <option value="JP Karaoke">JP Karaoke</option>
                    </select>
                    <div className="hidden sm:contents">
                    <button
                      type="button"
                      onClick={handleCacheAllManagerData}
                      disabled={cachingAll}
                      className="mc-ghost acc"
                      title="Simpan seluruh data Manager (Ringkasan, Semua Staf, Jejak, Roster) ke cache lokal perangkat ini"
                    >
                      <HardDriveDownload className={`w-3.5 h-3.5 ${cachingAll ? 'animate-pulse' : ''}`} />
                      <span>
                        {cachingAll ? `Cache ${cacheProgressText}` : `Cache All (${cacheSizeLabel})`}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenExportModal}
                      disabled={isExporting}
                      className="mc-ghost"
                      title="Export Excel"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">{isExporting ? 'Menyiapkan…' : 'Export Excel'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAnnouncementInitialTab('LIST');
                        setAnnouncementsModalOpen(true);
                      }}
                      className="mc-ghost"
                      title="Pengumuman"
                    >
                      <Megaphone className="w-3.5 h-3.5" />
                      <span className="hidden md:inline">Pengumuman</span>
                    </button>
                    </div>
                    <button
                      type="button"
                      onClick={handleGlobalRefresh}
                      className="mc-iconbtn"
                      title="Sinkron data"
                    >
                      <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                    </button>
                    <div className="relative sm:hidden">
                      <button
                        type="button"
                        onClick={() => setMobileActionsOpen((v) => !v)}
                        className="mc-iconbtn"
                        title="Aksi lainnya"
                        aria-label="Aksi lainnya"
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                      {mobileActionsOpen && (
                        <>
                          <button type="button" aria-hidden="true" tabIndex={-1} className="fixed inset-0 z-40 cursor-default" onClick={() => setMobileActionsOpen(false)} />
                          <div className="absolute right-0 top-full mt-2 z-50 w-60 rounded-2xl border border-[#E6E8EC] bg-white p-2 shadow-xl space-y-1">
                            <button
                              type="button"
                              onClick={() => { setMobileActionsOpen(false); handleCacheAllManagerData(); }}
                              disabled={cachingAll}
                              className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold text-[#0A5C44] hover:bg-[#E7F4EF] cursor-pointer disabled:opacity-60"
                            >
                              <HardDriveDownload className="w-4 h-4 shrink-0" />
                              <span>{cachingAll ? `Cache ${cacheProgressText}` : `Cache All (${cacheSizeLabel})`}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => { setMobileActionsOpen(false); handleOpenExportModal(); }}
                              disabled={isExporting}
                              className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold text-[#3D434D] hover:bg-[#F4F5F7] cursor-pointer disabled:opacity-60"
                            >
                              <FileSpreadsheet className="w-4 h-4 shrink-0" />
                              <span>{isExporting ? 'Menyiapkan…' : 'Export Excel'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => { setMobileActionsOpen(false); setAnnouncementInitialTab('LIST'); setAnnouncementsModalOpen(true); }}
                              className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold text-[#3D434D] hover:bg-[#F4F5F7] cursor-pointer"
                            >
                              <Megaphone className="w-4 h-4 shrink-0" />
                              <span>Pengumuman</span>
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </header>

                {/* Mobile horizontal pill bar (< 1080px) */}
                <div className="lg:hidden px-3 py-2 bg-white border-b border-[#E6E8EC] flex gap-1.5 overflow-x-auto no-scrollbar">
                  {allItems.map((tab) => {
                    const isAct = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`mc-fchip shrink-0 ${isAct ? 'on' : ''}`}
                      >
                        {tab.label}
                        {tab.badge > 0 ? ` (${tab.badge})` : ''}
                      </button>
                    );
                  })}
                </div>

                <div className="mc-content space-y-6">
                  <Suspense fallback={<div className="p-8 text-center text-xs text-[#7A828E]">Memuat modul…</div>}>
                  {/* Tab 0: OVERVIEW (Ringkasan Operasional - kept mounted for 0ms switching) */}
                  {visitedTabs.has('OVERVIEW') && (
                    <div className={activeTab === 'OVERVIEW' ? 'block' : 'hidden'}>
                      <ManagerOverviewView
                        shifts={shifts}
                        allStaffList={directoryStaffList}
                        mangkirAlerts={mangkirAlerts}
                        approvedLeaveTodayKeys={approvedLeaveTodayKeys}
                        pendingLateCount={pendingLateCount}
                        pendingLeaveCount={pendingLeaveCount}
                        pendingOvertimeCount={pendingOvertimeCount}
                        pendingPointsCount={pendingPointsCount}
                        pendingSwapsCount={pendingSwapsCount}
                        venue={venue}
                        onOpenStaffTrail={handleOpenStaffTrail}
                        onEditShift={(s) => setEditingShift(s)}
                        onNavigateTab={handleNavigateTab}
                      />
                    </div>
                  )}

                  {/* Tab: STAFF hub (Direktori | Kelola Staf | Jejak & Audit) */}
                  {visitedTabs.has('STAFF') && (
                    <div className={activeTab === 'STAFF' ? 'space-y-4 block' : 'hidden'}>
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 flex-nowrap sm:flex-wrap">
                        <button
                          type="button"
                          onClick={() => setStaffHubTab('DIRECTORY')}
                          className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${staffHubTab === 'DIRECTORY' ? 'bg-[#18181B] text-white shadow-md' : 'bg-white border border-[#E6E8EC] text-[#3D434D] hover:border-[#18181B]/50'}`}
                        >
                          Direktori Staf
                        </button>
                        {!isReadOnly && (
                          <>
                            <button type="button" onClick={() => { setStaffHubTab('MANAGE'); setStaffManageSubTab('LIST'); }} className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer whitespace-nowrap shrink-0 ${staffHubTab === 'MANAGE' && staffManageSubTab === 'LIST' ? 'bg-[#18181B] text-white shadow-md' : 'bg-white border border-[#E6E8EC] text-[#3D434D] hover:border-[#18181B]/50'}`}>Daftar &amp; PIN</button>
                            <button type="button" onClick={() => { setStaffHubTab('MANAGE'); setStaffManageSubTab('CAPTAINS'); }} className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer whitespace-nowrap shrink-0 ${staffHubTab === 'MANAGE' && staffManageSubTab === 'CAPTAINS' ? 'bg-[#18181B] text-white shadow-md' : 'bg-white border border-[#E6E8EC] text-[#3D434D] hover:border-[#18181B]/50'}`}>Hak Captain</button>
                            <button type="button" onClick={() => { setStaffHubTab('MANAGE'); setStaffManageSubTab('BIODATA'); }} className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer whitespace-nowrap shrink-0 ${staffHubTab === 'MANAGE' && staffManageSubTab === 'BIODATA' ? 'bg-[#18181B] text-white shadow-md' : 'bg-white border border-[#E6E8EC] text-[#3D434D] hover:border-[#18181B]/50'}`}>Data Diri</button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setStaffHubTab('JEJAK')}
                          className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${staffHubTab === 'JEJAK' ? 'bg-[#18181B] text-white shadow-md' : 'bg-white border border-[#E6E8EC] text-[#3D434D] hover:border-[#18181B]/50'}`}
                        >
                          Jejak & Audit Staf
                        </button>
                      </div>
                      {staffHubTab === 'DIRECTORY' && (
                        <ManagerStaffDirectoryView
                          shifts={shifts}
                          venue={venue}
                          isReadOnly={isReadOnly || isStrictViewOnly}
                          onOpenStaffTrail={handleOpenStaffTrail}
                          onNavigateTab={handleNavigateTab}
                        />
                      )}
                      {!isReadOnly && staffHubTab === 'MANAGE' && (
                        <StaffManagementTab
                          adminAuth={adminAuth}
                          globalVenue={venue}
                          controlledSubTab={staffManageSubTab}
                          onOpenStaffTrail={handleOpenStaffTrail}
                          onStaffUpdated={() => {
                            loadData();
                            refreshSettings();
                          }}
                        />
                      )}
                      {staffHubTab === 'JEJAK' && (
                        <StaffAuditTab
                          schedules={schedules}
                          adminAuth={adminAuth}
                          isReadOnly={isReadOnly || isStrictViewOnly}
                          initialStaff={auditInitialStaff}
                          onInspectPhoto={(shift, type) => setInspectData({ shift, type: type || 'in' })}
                          onReviewLateModal={(shift) => setLateReviewShift(shift)}
                          onGiveOvertime={(staffPayload) => handleOpenGiveOvertimeModal(staffPayload)}
                          onDataChanged={() => loadData()}
                        />
                      )}
                    </div>
                  )}

        {/* Tab: AUDIT hub (Log Shift | Review Keterlambatan) */}
        {visitedTabs.has('AUDIT') && (
        <div className={activeTab === 'AUDIT' ? 'space-y-4 block' : 'hidden'}>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAuditHubTab('LOG')}
              className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${auditHubTab === 'LOG' ? 'bg-[#18181B] text-white shadow-md' : 'bg-white border border-[#E6E8EC] text-[#3D434D] hover:border-[#18181B]/50'}`}
            >
              Log Shift
            </button>
            <button
              type="button"
              onClick={() => setAuditHubTab('LATE')}
              className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-1.5 ${auditHubTab === 'LATE' ? 'bg-[#18181B] text-white shadow-md' : 'bg-white border border-[#E6E8EC] text-[#3D434D] hover:border-[#18181B]/50'}`}
            >
              Review Keterlambatan
              {pendingLateCount > 0 && <span className="mc-bdg">{pendingLateCount}</span>}
            </button>
          </div>
          {auditHubTab === 'LOG' && (
          <div className="space-y-6">

            {/* Live On-Duty Floor Intelligence Banner */}
            <div className="bg-white border border-[#E7E5DE] rounded-2xl p-4 shadow-[0_1px_2px_rgba(20,20,19,0.04)] space-y-3 animate-fade-in">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center text-emerald-700 relative shrink-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 absolute -top-1 -right-1 animate-ping" />
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 absolute -top-1 -right-1" />
                    <Users className="w-5 h-5 stroke-[2]" />
                  </div>
                  <div>
                    <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                      <span className="text-xs font-bold text-[#18181B] uppercase tracking-wide">
                        Sedang Bertugas di Lantai (Live On Duty)
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                        Real: {onDutyShifts.length} On Duty
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                        Exp On Duty: {Math.max(0, todayRosterExpected.length - completedTodayShifts.length)} (Total Roster {getOperationalDateYMD()}: {todayRosterExpected.length})
                      </span>
                      {completedTodayShifts.length > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800">
                          Selesai Shift: {completedTodayShifts.length}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#71716A] font-medium mt-0.5">
                      Perbandingan jadwal Roster (Expected) vs staf aktif di lantai (Real) — selesai shift dipisah
                    </p>
                  </div>
                </div>

                {/* Outlet Breakdown Badges + Expand Dropdown Toggle */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="px-3 py-1.5 rounded-xl bg-[#FAF9F6] border border-[#E7E5DE] flex items-center space-x-2">
                    <span className="text-xs font-semibold text-[#3F3F3A]">JP Karaoke:</span>
                    <span className="font-mono text-xs font-bold text-[#18181B] bg-white px-2 py-0.5 rounded border border-[#E7E5DE]">
                      {jpOnDuty.length}/{todayRosterExpected.filter((e) => e.venue === 'JP Karaoke').length} Orang
                    </span>
                  </div>

                  <div className="px-3 py-1.5 rounded-xl bg-[#FAF9F6] border border-[#E7E5DE] flex items-center space-x-2">
                    <span className="text-xs font-semibold text-[#3F3F3A]">LuckyCat:</span>
                    <span className="font-mono text-xs font-bold text-[#18181B] bg-white px-2 py-0.5 rounded border border-[#E7E5DE]">
                      {lcOnDuty.length}/{todayRosterExpected.filter((e) => e.venue !== 'JP Karaoke').length} Orang
                    </span>
                    {lcOnDuty.some((s) => s.break_status === 'ON_BREAK') && (
                      <span className="text-[10px] font-semibold text-sky-800 bg-sky-100 px-1.5 py-0.5 rounded">
                        ({lcOnDuty.filter((s) => s.break_status === 'ON_BREAK').length} istirahat)
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setOnDutyExpanded((v) => !v)}
                    className="px-3 py-1.5 rounded-xl bg-[#FAF9F6] hover:bg-[#EFECE4] border border-[#E7E5DE] text-xs font-semibold text-[#18181B] inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <span>Rincian Divisi</span>
                    {onDutyExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5 text-[#52524B]" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-[#52524B]" />
                    )}
                  </button>
                </div>
              </div>

              {onDutyExpanded && (() => {
                const getRosterInfo = (s) =>
                  todayRosterMap[String(s.staff_id || '').toUpperCase()] ||
                  todayRosterMap[String(s.staff_uuid || '').toUpperCase()] ||
                  todayRosterMap[String(s.staff_name || '').trim().toLowerCase()] ||
                  {};

                const getFloorBucket = (s) => {
                  const rInfo = getRosterInfo(s);
                  const resolved = resolveShift(s, schedules);
                  const rawFloor = [
                    rInfo.floor,
                    rInfo.label,
                    rInfo.note,
                    s.floor,
                    s.shift_name,
                    typeof s.notes === 'string' ? s.notes : JSON.stringify(s.notes || ''),
                    resolved?.name,
                    resolved?.floor
                  ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();

                  if (/(lt\.?\s*1|lantai\s*1|\blt1\b)/.test(rawFloor)) return 'Lt. 1';
                  if (/(lt\.?\s*3|lantai\s*3|\blt3\b)/.test(rawFloor)) return 'Lt. 3';
                  return 'Umum / Non-Lantai';
                };

                const getExpectedFloorBucket = (e) => {
                  const rawFloor = [e.floor, e.label, e.note].filter(Boolean).join(' ').toLowerCase();
                  if (/(lt\.?\s*1|lantai\s*1|\blt1\b)/.test(rawFloor)) return 'Lt. 1';
                  if (/(lt\.?\s*3|lantai\s*3|\blt3\b)/.test(rawFloor)) return 'Lt. 3';
                  return 'Umum / Non-Lantai';
                };

                const countByDivision = (list) => {
                  const map = {};
                  list.forEach((s) => {
                    const div = (s.staff_division || s.staff_department || s.staff_role || s.division || 'Lainnya').trim();
                    map[div] = (map[div] || 0) + 1;
                  });
                  return Object.entries(map).sort((a, b) => b[1] - a[1]);
                };

                const completedKeySet = new Set();
                completedTodayShifts.forEach((s) => {
                  if (s.staff_id) completedKeySet.add(String(s.staff_id).toUpperCase());
                  if (s.staff_uuid) completedKeySet.add(String(s.staff_uuid).toUpperCase());
                  if (s.staff_name) completedKeySet.add(String(s.staff_name).trim().toLowerCase());
                });
                const isExpectedStillActive = (e) => {
                  if (e.staffId && completedKeySet.has(String(e.staffId).toUpperCase())) return false;
                  if (e.staffUuid && completedKeySet.has(String(e.staffUuid).toUpperCase())) return false;
                  if (e.name && completedKeySet.has(String(e.name).trim().toLowerCase())) return false;
                  return true;
                };

                const jpExpected = todayRosterExpected.filter((e) => e.venue === 'JP Karaoke' && isExpectedStillActive(e));
                const lcExpected = todayRosterExpected.filter((e) => e.venue !== 'JP Karaoke' && isExpectedStillActive(e));
                const lcLt1 = lcOnDuty.filter((s) => getFloorBucket(s) === 'Lt. 1');
                const lcLt3 = lcOnDuty.filter((s) => getFloorBucket(s) === 'Lt. 3');
                const lcOther = lcOnDuty.filter((s) => getFloorBucket(s) === 'Umum / Non-Lantai');
                const lcLt1Exp = lcExpected.filter((e) => getExpectedFloorBucket(e) === 'Lt. 1');
                const lcLt3Exp = lcExpected.filter((e) => getExpectedFloorBucket(e) === 'Lt. 3');
                const lcOtherExp = lcExpected.filter((e) => getExpectedFloorBucket(e) === 'Umum / Non-Lantai');

                const jpDone = completedTodayShifts.filter((s) => s.staff_venue === 'JP Karaoke');
                const lcDone = completedTodayShifts.filter((s) => s.staff_venue !== 'JP Karaoke');

                const piketDutyList = onDutyShifts
                  .map((s) => {
                    const rInfo = getRosterInfo(s);
                    const noteText = String(rInfo.note || '').trim();
                    const lblText = String(rInfo.label || '').trim();
                    const isPiket = noteText.toLowerCase().includes('piket') || lblText.toLowerCase().includes('piket');
                    if (!isPiket) return null;
                    return {
                      id: s.id || s.staff_id,
                      name: s.staff_name,
                      venue: s.staff_venue === 'JP Karaoke' ? 'JP' : 'LC',
                      division: s.staff_division || s.staff_role || '',
                      floor: getFloorBucket(s),
                      piketText: noteText || lblText
                    };
                  })
                  .filter(Boolean);

                const renderInlineDivs = (realList, expList, accentCls) => {
                  const realMap = Object.fromEntries(countByDivision(realList));
                  const expMap = Object.fromEntries(countByDivision(expList || []));
                  const allDivs = Array.from(new Set([...Object.keys(realMap), ...Object.keys(expMap)]));
                  if (allDivs.length === 0) return <span className="text-[#71716A]">-</span>;
                  return allDivs.map((div, idx) => (
                    <span key={div} className="text-xs text-[#18181B] font-medium">
                      {idx > 0 && <span className="text-[#D4D1C7] mx-1.5">•</span>}
                      {div}{' '}
                      <strong className={`font-mono ${accentCls}`}>
                        {realMap[div] || 0}/{expMap[div] || 0}
                      </strong>
                    </span>
                  ));
                };

                return (
                  <div className="pt-3 border-t border-[#EFECE4] space-y-2.5 animate-fade-in">
                    {/* Compact 2-Column Outlet & Floor Table (Real On-Duty / Expected Roster) */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      {/* JP Executive Karaoke */}
                      <div className="rounded-lg border border-[#E7E5DE] bg-[#FAF9F6] overflow-hidden">
                        <div className="px-3 py-2 bg-white border-b border-[#E7E5DE] flex items-center justify-between">
                          <span className="text-xs font-bold text-[#18181B]">JP Executive Karaoke (On Duty / Exp)</span>
                          <span className="text-xs font-mono font-bold text-blue-700">{jpOnDuty.length}/{jpExpected.length} Orang</span>
                        </div>
                        <div className="px-3 py-2.5 flex flex-wrap items-center gap-y-1">
                          {renderInlineDivs(jpOnDuty, jpExpected, 'text-blue-700')}
                        </div>
                      </div>

                      {/* LuckyCat Billiard: Lt. 1, Lt. 3, Umum */}
                      <div className="rounded-lg border border-[#E7E5DE] bg-[#FAF9F6] overflow-hidden">
                        <div className="px-3 py-2 bg-white border-b border-[#E7E5DE] flex items-center justify-between">
                          <span className="text-xs font-bold text-[#18181B]">LuckyCat Billiard (On Duty / Exp)</span>
                          <span className="text-xs font-mono font-bold text-emerald-700">{lcOnDuty.length}/{lcExpected.length} Orang</span>
                        </div>
                        <div className="divide-y divide-[#EFECE4] text-xs">
                          <div className="px-3 py-1.5 flex items-center justify-between gap-3">
                            <span className="font-bold text-purple-800 shrink-0 w-28">
                              Lt. 1 <span className="font-mono">({lcLt1.length}/{lcLt1Exp.length})</span>
                            </span>
                            <div className="flex flex-wrap justify-end">{renderInlineDivs(lcLt1, lcLt1Exp, 'text-purple-700')}</div>
                          </div>
                          <div className="px-3 py-1.5 flex items-center justify-between gap-3">
                            <span className="font-bold text-sky-800 shrink-0 w-28">
                              Lt. 3 <span className="font-mono">({lcLt3.length}/{lcLt3Exp.length})</span>
                            </span>
                            <div className="flex flex-wrap justify-end">{renderInlineDivs(lcLt3, lcLt3Exp, 'text-sky-700')}</div>
                          </div>
                          {(lcOther.length > 0 || lcOtherExp.length > 0) && (
                            <div className="px-3 py-1.5 flex items-center justify-between gap-3">
                              <span className="font-bold text-[#52524B] shrink-0 w-28">
                                Bar/Kit/Umum <span className="font-mono">({lcOther.length}/{lcOtherExp.length})</span>
                              </span>
                              <div className="flex flex-wrap justify-end">{renderInlineDivs(lcOther, lcOtherExp, 'text-[#18181B]')}</div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Separate Completed Shifts Today (Not mixed with On Duty) */}
                    {completedTodayShifts.length > 0 && (
                      <div className="px-3 py-2 rounded-lg bg-[#FAFBFC] border border-[#E6E8EC] flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#3D434D]">
                            Selesai Shift Hari Ini ({completedTodayShifts.length}):
                          </span>
                          <span className="text-[#3D434D]">
                            JP <strong className="font-mono text-[#171B21]">{jpDone.length}</strong>
                            <span className="mx-1.5 text-[#D4D1C7]">•</span>
                            LuckyCat <strong className="font-mono text-[#171B21]">{lcDone.length}</strong>
                          </span>
                        </div>
                        <span className="text-[11px] text-[#7A828E]">
                          {completedTodayShifts.map((s) => s.staff_name).join(', ')}
                        </span>
                      </div>
                    )}

                    {/* Compact Piket Strip */}
                    {piketDutyList.length > 0 && (
                      <div className="px-3 py-2 rounded-lg bg-amber-50/70 border border-amber-200 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-amber-900 shrink-0">
                          Piket Aktif ({piketDutyList.length}):
                        </span>
                        {piketDutyList.map((pk, idx) => (
                          <span key={pk.id} className="text-[#18181B]">
                            {idx > 0 && <span className="text-amber-300 mr-3">|</span>}
                            <strong>{pk.name}</strong>{' '}
                            <span className="text-[#6B6B64]">({pk.venue})</span>{' '}
                            <span className="font-semibold text-amber-800">{pk.piketText}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {(mangkirAlerts.length > 0 || excusedMangkirAlerts.length > 0) && (
              <div className="bg-rose-50/70 border border-rose-200 rounded-2xl p-4 shadow-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className={`px-2.5 py-1 rounded-xl text-white text-[11px] font-bold tracking-wide ${mangkirAlerts.length > 0 ? 'bg-rose-600' : 'bg-emerald-600'}`}>
                      {mangkirAlerts.length > 0 ? `FLAG MANGKIR / ALPA (${mangkirAlerts.length})` : 'TIDAK ADA MANGKIR TANPA IZIN'}
                    </span>
                    <span className="text-xs font-medium text-[#52524B]">
                      {mangkirAlerts.length > 0
                        ? 'Staff terjadwal masuk hari ini tetapi belum check-in dan tidak ada izin disetujui'
                        : 'Seluruh ketidakhadiran terjadwal hari ini sudah memiliki izin yang di-ACC'}
                    </span>
                  </div>
                <button
                  type="button"
                  onClick={() => handleNavigateTab('ROSTER')}
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#FAF9F6] border border-[#E7E5DE] text-[#18181B] text-[11px] font-semibold transition cursor-pointer"
                >
                    Buka Roster &amp; Auto-Audit →
                  </button>
                </div>
                {mangkirAlerts.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {mangkirAlerts.map((item) => (
                      <div
                        key={`${item.staffId}-${item.date}`}
                        className="bg-white border border-rose-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#18181B] truncate">
                            {item.name} <span className="text-[10px] font-mono text-[#71716A]">({item.staffId})</span>
                          </div>
                          <div className="text-[10px] text-rose-700 font-medium truncate">
                            {item.venue} • {item.division} • {item.rosterLabel}
                          </div>
                        </div>
                        <span className="shrink-0 px-2 py-0.5 rounded-lg bg-rose-100 text-rose-800 text-[10px] font-bold">
                          MANGKIR
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {excusedMangkirAlerts.length > 0 && (
                  <div className="pt-2 border-t border-rose-200/70 space-y-1.5">
                    <div className="text-[10.5px] font-semibold uppercase tracking-wider text-emerald-800">
                      Terjadwal Belum Check-In Tetapi Sudah Izin / ACC ({excusedMangkirAlerts.length})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {excusedMangkirAlerts.map((item) => (
                        <div
                          key={`exc-${item.staffId}-${item.date}`}
                          className="bg-white border border-emerald-200 rounded-xl px-3 py-2 flex flex-col gap-0.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#18181B] truncate">
                              {item.name} <span className="text-[10px] font-mono text-[#71716A]">({item.staffId})</span>
                            </span>
                            <span className="shrink-0 px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                              {item.leaveType} ACC
                            </span>
                          </div>
                          <div className="text-[10px] text-[#71716A] font-medium truncate">
                            {item.venue} • {item.division} • {item.rosterLabel}
                          </div>
                          <div className="text-[10.5px] text-emerald-700 font-semibold">
                            Mangkir -&gt; Izin acc by {item.reviewedBy} on {item.accDate} time : {item.accTime}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <FilterBar
              dateRange={dateRange}
              setDateRange={setDateRange}
              specificDate={specificDate}
              setSpecificDate={setSpecificDate}
              shiftFilter={shiftFilter}
              setShiftFilter={setShiftFilter}
              venue={venue}
              setVenue={setVenue}
              department={department}
              setDepartment={setDepartment}
              flagFilter={flagFilter}
              setFlagFilter={setFlagFilter}
              search={search}
              setSearch={setSearch}
              departments={departments}
              loading={loading}
              onRefresh={loadData}
              totalResults={displayedShifts.length}
            />

            {/* Audit View Switcher: Log Shift Harian vs Rekap Audit HOD (Per Staff) */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-[#161b24] border border-slate-800 rounded-2xl p-2.5 shadow-sm">
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={() => {
                    setAuditViewMode('HOD_SUMMARY');
                    if (dateRange === 'TODAY' || dateRange === 'YESTERDAY') {
                      setSpecificDate('');
                      setDateRange('SINCE_RESET');
                    }
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black transition flex items-center space-x-1.5 cursor-pointer ${
                    auditViewMode === 'HOD_SUMMARY'
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-600/25'
                      : 'bg-[#12161f] text-slate-300 hover:text-white border border-slate-800'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Rekap Audit HOD (Per Staff)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAuditViewMode('COMPACT_LOG')}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black transition flex items-center space-x-1.5 cursor-pointer ${
                    auditViewMode === 'COMPACT_LOG'
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-600/25'
                      : 'bg-[#12161f] text-slate-300 hover:text-white border border-slate-800'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Log Absen Minimalis ({displayedShifts.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAuditViewMode('SHIFT_LOGS')}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black transition flex items-center space-x-1.5 cursor-pointer ${
                    auditViewMode === 'SHIFT_LOGS'
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-600/25'
                      : 'bg-[#12161f] text-slate-300 hover:text-white border border-slate-800'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Kartu Shift Detail</span>
                </button>
              </div>

              <div className="flex items-center space-x-2">
                {auditViewMode === 'HOD_SUMMARY' && dateRange !== 'SINCE_RESET' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSpecificDate('');
                      setDateRange('SINCE_RESET');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-[11px] font-black transition cursor-pointer"
                  >
                    Tampilkan Sejak Reset (23 Nov - Hari Ini)
                  </button>
                )}
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => setManualShiftModalState({ staff: null })}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-md shadow-emerald-600/25 transition flex items-center space-x-1.5 cursor-pointer"
                  >
                    <span>+ Tambah Shift Manual</span>
                  </button>
                )}
              </div>
            </div>

            {auditViewMode === 'HOD_SUMMARY' ? (
              <HodAuditSummaryTable
                staffList={hodAuditData.staffList}
                shifts={displayedShifts}
                leaveRequests={hodAuditData.leaveRequests}
                overtimeLogs={hodAuditData.overtimeLogs}
                staffPointTotals={hodAuditData.pointTotals}
                dayAdjustments={hodAuditData.dayAdjustments}
                schedules={schedules}
                startDate={hodAuditData.startDate}
                endDate={hodAuditData.endDate}
                venue={venue}
                department={department}
                search={search}
                isReadOnly={isReadOnly}
                onInspectStaff={(staffObj) => handleOpenStaffTrail(staffObj)}
                onAddManualShift={(staffObj) => setManualShiftModalState({ staff: staffObj })}
                onGiveOvertime={(staffObj) =>
                  handleOpenGiveOvertimeModal({
                    staff_id: staffObj.id,
                    staff_uuid: staffObj.uuid,
                    staff_name: staffObj.name,
                    staff_venue: staffObj.venue,
                    staff_division: staffObj.division
                  })
                }
              />
            ) : auditViewMode === 'COMPACT_LOG' ? (
              <div className="bg-[#161b24] border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#11151d] border-b border-slate-800 text-[10px] font-black uppercase tracking-wider text-slate-400">
                        <th className="py-3 px-3">Tanggal</th>
                        <th className="py-3 px-3">Staff</th>
                        <th className="py-3 px-3">Shift</th>
                        <th className="py-3 px-3 text-center">Masuk</th>
                        <th className="py-3 px-3 text-center">Pulang</th>
                        <th className="py-3 px-3 text-center">Durasi</th>
                        <th className="py-3 px-3 text-center">Status / Telat</th>
                        <th className="py-3 px-3 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {displayedShifts.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-12 text-center text-slate-400 font-bold">
                            Tidak ada data absensi pada filter ini.
                          </td>
                        </tr>
                      ) : (
                        displayedShifts.map((s) => {
                          const sInfo = resolveShift(s, schedules);
                          const lateM = computeShiftLateMinutes(s, schedules, sInfo);
                          const isOut = Boolean(s.checkout_time);
                          const isLateExcused = s.late_status === 'APPROVED' || s.late_status === 'CLEARED_BY_MANAGER';
                          return (
                            <tr key={s.id} className="hover:bg-[#1b2230]/60 transition">
                              <td className="py-2.5 px-3 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                                {s.shift_date || s.date || '-'}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <div className="font-black text-white">{s.staff_name}</div>
                                <div className="text-[10px] text-slate-400">
                                  {s.staff_venue} • {s.staff_division}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-[11px] font-bold text-slate-300 whitespace-nowrap">
                                {sInfo?.shiftName || '-'}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono text-[11px] text-emerald-300 whitespace-nowrap">
                                {s.checkin_time ? formatWitaTimeOnly(s.checkin_time) : '-'}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono text-[11px] text-sky-300 whitespace-nowrap">
                                {isOut ? formatWitaTimeOnly(s.checkout_time) : 'Aktif'}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono text-[11px] text-slate-300 whitespace-nowrap">
                                {s.duration_minutes ? formatDuration(s.duration_minutes) : '-'}
                              </td>
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                {lateM > 0 && !isLateExcused ? (
                                  <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30 text-[10px] font-black">
                                    Telat {lateM}m
                                  </span>
                                ) : isOut ? (
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-black">
                                    Selesai
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30 text-[10px] font-black">
                                    On Duty
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenStaffTrail({
                                      id: s.staff_id,
                                      uuid: s.staff_uuid,
                                      name: s.staff_name,
                                      venue: s.staff_venue,
                                      role: s.staff_role,
                                      division: s.staff_division,
                                      photo_url: s.staff_profile_photo_url
                                    })
                                  }
                                  className="px-2 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white text-[10px] font-black cursor-pointer transition"
                                >
                                  Detail
                                </button>
                                {!isReadOnly && (
                                  <button
                                    type="button"
                                    onClick={() => setEditingShift(s)}
                                    className="px-2 py-1 rounded-lg bg-amber-600/20 hover:bg-amber-600 text-amber-300 hover:text-white text-[10px] font-black cursor-pointer transition"
                                  >
                                    Edit
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <ShiftTable
                shifts={displayedShifts}
                schedules={schedules}
                readersSet={announcementCompliance?.readersSet}
                hasActiveAnnouncement={Boolean(activeAnnouncement)}
                onInspectPhoto={(shift, type) => setInspectData({ shift, type })}
                onReviewLate={isStrictViewOnly ? undefined : (shift) => setLateReviewShift(shift)}
                onAuthorizeEarlyCheckout={isStrictViewOnly ? undefined : handleOpenEarlyCheckoutModal}
                onGiveOvertime={isStrictViewOnly ? undefined : handleOpenGiveOvertimeModal}
                onEditShift={!isReadOnly ? (shift) => setEditingShift(shift) : undefined}
                overtimeSummaryByStaff={overtimeSummaryByStaff}
                onVisitStaffProfile={(staffId) => setVisitedStaffId(staffId)}
                onInspectStaff={(shift) =>
                  handleOpenStaffTrail({
                    id: shift.staff_id,
                    uuid: shift.staff_uuid,
                    name: shift.staff_name,
                    venue: shift.staff_venue,
                    role: shift.staff_role,
                    division: shift.staff_division,
                    photo_url: shift.staff_profile_photo_url
                  })
                }
              />
            )}
          </div>
          )}
          {auditHubTab === 'LATE' && (
            <LatenessReviewTab
              schedules={schedules}
              adminAuth={adminAuth}
              isReadOnly={isReadOnly}
              globalVenue={venue}
              onReviewLateModal={(shift) => setLateReviewShift(shift)}
              onInspectStaff={(shift) =>
                handleOpenStaffTrail({
                  id: shift.staff_id,
                  uuid: shift.staff_uuid,
                  name: shift.staff_name,
                  venue: shift.staff_venue,
                  role: shift.staff_role,
                  division: shift.staff_division,
                  photo_url: shift.staff_profile_photo_url
                })
              }
              onCountChange={setPendingLateCount}
              onDataChanged={() => loadData()}
            />
          )}
        </div>
        )}

        {/* Tab 2: TOILET (Preserved in DOM for instant 0ms switching) */}
        {visitedTabs.has('FLOOR_PLAN') && (
          <div className={activeTab === 'FLOOR_PLAN' ? 'block' : 'hidden'}>
            <FloorPlanTab
              adminAuth={adminAuth}
              staffList={directoryStaffList}
              isReadOnly={isStrictViewOnly}
              isActive={activeTab === 'FLOOR_PLAN'}
              onPendingChange={setPendingFloorPlanCount}
            />
          </div>
        )}

        {visitedTabs.has('TOILET') && (
          <div className={activeTab === 'TOILET' ? 'block' : 'hidden'}>
            <ToiletInspectionTab isReadOnly={isStrictViewOnly} />
          </div>
        )}

        {/* Tab 3: LEAVE (Preserved in DOM for instant 0ms switching) */}
        {visitedTabs.has('LEAVE') && (
          <div className={activeTab === 'LEAVE' ? 'block' : 'hidden'}>
            <LeaveManagementTab
              adminAuth={adminAuth}
              isReadOnly={isStrictViewOnly}
              onRefreshData={() => {
                loadData();
                loadPendingLeaveCount(); loadPendingLateCount();
              }}
            />
          </div>
        )}

        {/* Tab 4: POINT (Preserved in DOM for instant 0ms switching) */}
        {visitedTabs.has('POINT') && (
          <div className={activeTab === 'POINT' ? 'block' : 'hidden'}>
            <PointManagementTab
              adminAuth={adminAuth}
              isReadOnly={isStrictViewOnly}
              globalVenue={venue}
              canDeletePoints={!isReadOnly && !isStrictViewOnly}
              onPointsUpdated={loadPendingPointsCount}
            />
          </div>
        )}

        {/* Tab 5: REPORTS (Preserved in DOM for instant 0ms switching) */}
        {visitedTabs.has('REPORTS') && (
          <div className={activeTab === 'REPORTS' ? 'block' : 'hidden'}>
            <StaffReportsTab adminAuth={adminAuth} isReadOnly={isStrictViewOnly} globalVenue={venue} onCountsChanged={loadPendingReportsAndSuggestionsCount} />
          </div>
        )}

        {/* Tab 6: QUIZ (Preserved in DOM for instant 0ms switching) */}
        {visitedTabs.has('QUIZ') && (
          <div className={activeTab === 'QUIZ' ? 'space-y-4 block' : 'hidden'}>
            {onOpenLeaderboard && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => onOpenLeaderboard()}
                  className="px-3.5 py-2 rounded-xl bg-white border border-[#E6E8EC] text-[#3D434D] text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:border-[#18181B]/50 transition"
                >
                  <Trophy className="w-3.5 h-3.5 text-amber-500" />
                  <span>Leaderboard Bonus</span>
                </button>
              </div>
            )}
            <QuizLeaderboardTab adminAuth={adminAuth} globalVenue={venue} />
          </div>
        )}

        {/* Tab 1a-analytics: MANAGER-ONLY EXECUTIVE ANALYTICS */}
        {!isReadOnly && !isStrictViewOnly && visitedTabs.has('ANALYTICS') && (
          <div className={activeTab === 'ANALYTICS' ? 'block' : 'hidden'}>
            <ExecutiveAnalyticsTab globalVenue={venue} />
          </div>
        )}

        {/* Tab: ROSTER hub (Rangkuman | Edit Matriks | ACC | Briefing | Auto-Audit | Tukar Shift) */}
        {visitedTabs.has('ROSTER') && (
          <div className={activeTab === 'ROSTER' ? 'space-y-4 block' : 'hidden'}>
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'SUMMARY', label: 'Rangkuman Divisi' },
                { id: 'ROSTER', label: 'Edit Matriks Roster' },
                { id: 'PENDING_APPROVALS', label: 'ACC Pengajuan Roster', badge: pendingRosterCount },
                { id: 'BRIEFING', label: 'Ringkasan Shift Harian' },
                { id: 'AUDIT', label: 'Auto-Audit (Expected vs Real)' },
                { id: 'SWAPS', label: 'Tukar Shift Mendadak', badge: pendingSwapsCount }
              ].map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setRosterHubTab(sub.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-1.5 ${rosterHubTab === sub.id ? 'bg-[#18181B] text-white shadow-md' : 'bg-white border border-[#E6E8EC] text-[#3D434D] hover:border-[#18181B]/50'}`}
                >
                  {sub.label}
                  {sub.badge > 0 && <span className="mc-bdg">{sub.badge}</span>}
                </button>
              ))}
              <span className="flex-1" />
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await triggerShiftReminders();
                    showToast(`Pengecekan reminder selesai (${res.nowWita} WITA). Terkirim: ${res.sentCount} notif.`, 'success');
                  } catch (err) {
                    showToast(err.message, 'error');
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-white border border-[#E6E8EC] text-[#3D434D] text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:border-[#18181B]/50 transition"
                title="Jalankan pengecekan push notification shift start sekarang"
              >
                <Bell className="w-3.5 h-3.5 text-amber-500" />
                <span>Cek Push Reminder</span>
              </button>
            </div>
            <RosterAuditTab
              key={rosterHubTab}
              adminAuth={adminAuth}
              initialSubTab={rosterHubTab}
              hideSubNav
              globalVenue={venue}
              onPendingSwapsChange={setPendingSwapsCount}
              onPendingApprovalsChange={setPendingRosterCount}
            />
          </div>
        )}

        {/* Tab: SETTINGS hub (Pengaturan | Divisi & Jam Kerja | Sistem & Pemantauan) */}
        {!isReadOnly && visitedTabs.has('SETTINGS') && (
          <div className={activeTab === 'SETTINGS' ? 'space-y-4 block' : 'hidden'}>
            <div className="flex flex-wrap items-center gap-2">
              {!isStrictViewOnly && (
                <button
                  type="button"
                  onClick={() => setSettingsHubTab('MASTER')}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${settingsHubTab === 'MASTER' ? 'bg-[#18181B] text-white shadow-md' : 'bg-white border border-[#E6E8EC] text-[#3D434D] hover:border-[#18181B]/50'}`}
                >
                  Pengaturan Umum
                </button>
              )}
              <button
                type="button"
                onClick={() => setSettingsHubTab('SCHEDULES')}
                className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${settingsHubTab === 'SCHEDULES' ? 'bg-[#18181B] text-white shadow-md' : 'bg-white border border-[#E6E8EC] text-[#3D434D] hover:border-[#18181B]/50'}`}
              >
                Divisi & Jam Kerja
              </button>
              <button
                type="button"
                onClick={() => setSettingsHubTab('SYSTEM')}
                className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${settingsHubTab === 'SYSTEM' ? 'bg-[#18181B] text-white shadow-md' : 'bg-white border border-[#E6E8EC] text-[#3D434D] hover:border-[#18181B]/50'}`}
              >
                Sistem & Pemantauan
              </button>
            </div>
            {!isStrictViewOnly && settingsHubTab === 'MASTER' && (
              <MasterSettingsTab adminAuth={adminAuth} />
            )}
            {settingsHubTab === 'SCHEDULES' && (
              <ShiftSchedulesTab globalVenue={venue} />
            )}
            {settingsHubTab === 'SYSTEM' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRecoveryModalOpen(true)}
                    className="px-3.5 py-2 rounded-xl bg-[#18181B] hover:bg-[#27272A] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>Recovery & Health Switch</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWipeModalOpen(true)}
                    className="px-3.5 py-2 rounded-xl bg-white border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:bg-rose-50 transition"
                  >
                    <AlertCircle className="w-3.5 h-3.5" />
                    <span>Reset Leaderboard / Wipe Data</span>
                  </button>
                </div>
                <MonitoringAuditTab adminAuth={adminAuth} isReadOnly={isStrictViewOnly || isReadOnly} globalVenue={venue} />
              </div>
            )}
          </div>
        )}

        {/* Tab 11: OVERTIME (Persetujuan & Log Khusus Lembur) */}
        {visitedTabs.has('OVERTIME') && (
          <div className={activeTab === 'OVERTIME' ? 'block' : 'hidden'}>
            <OvertimeManagementTab
              adminAuth={adminAuth}
              isReadOnly={isStrictViewOnly}
              globalVenue={venue}
              onOvertimeChanged={(pendingCount) => setPendingOvertimeCount(pendingCount)}
            />
          </div>
        )}
                  </Suspense>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Modal: High-Res Photo & Break Inspection */}
        {inspectData && (
          <PhotoDetailModal
            shift={inspectData.shift}
            type={inspectData.type}
            adminAuth={adminAuth}
            isReadOnly={isReadOnly || isStrictViewOnly}
            onShiftUpdated={() => {
              loadData();
              loadPendingLeaveCount(); loadPendingLateCount();
            }}
            onClose={() => setInspectData(null)}
          />
        )}

        {/* Modal: 1-Click Late Check-In Review */}
        {lateReviewShift && (
          <LateReviewModal
            shift={lateReviewShift}
            schedules={schedules}
            adminAuth={adminAuth}
            onClose={() => setLateReviewShift(null)}
            onShiftUpdated={() => {
              loadData();
              loadPendingLeaveCount(); loadPendingLateCount();
            }}
          />
        )}

        {/* Modal: Reset Leaderboard & Trial Data (Only for Full Manager) */}
        {!isReadOnly && wipeModalOpen && (
          <WipeLeaderboardModal
            isOpen={wipeModalOpen}
            onClose={() => setWipeModalOpen(false)}
            onSuccess={() => {
              loadData();
            }}
          />
        )}

        {/* Modal: Management Announcements & Read Receipts */}
        {announcementsModalOpen && (
          <AnnouncementManagementModal
            isOpen={announcementsModalOpen}
            onClose={() => setAnnouncementsModalOpen(false)}
            adminAuth={adminAuth}
            isReadOnly={isReadOnly}
            initialTab={announcementInitialTab}
            onAnnouncementChanged={() => {
              loadActiveAnnouncement();
            }}
          />
        )}

        {/* Modal: Disaster Recovery, Backups & Fault Switch */}
        {!isReadOnly && recoveryModalOpen && (
          <SystemRecoveryModal
            isOpen={recoveryModalOpen}
            onClose={() => setRecoveryModalOpen(false)}
            adminAuth={adminAuth}
            venueSettings={venueSettings}
          />
        )}

        {/* Modal: Quick Early Check-Out Authorization */}
        {earlyCheckoutShift && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-fade-in text-slate-200">
            <div className="bg-[#161b24] border border-emerald-500/40 rounded-3xl max-w-md w-full overflow-hidden shadow-2xl p-5 space-y-4">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shrink-0">
                  <Unlock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white">Buka Kunci Absen Pulang</h3>
                  <p className="text-xs text-emerald-400 font-bold">Otorisasi Pulang Lebih Awal (Manajer)</p>
                </div>
              </div>

              <div className="p-3 bg-[#12161f] border border-slate-800 rounded-2xl space-y-1">
                <span className="text-[10px] text-slate-400 font-bold uppercase block">KARYAWAN:</span>
                <p className="text-sm font-black text-white">{earlyCheckoutShift.staff_name} ({earlyCheckoutShift.staff_id})</p>
                <p className="text-xs text-slate-400 font-bold">{earlyCheckoutShift.staff_venue} &bull; Jadwal Pulang: {earlyCheckoutShift.scheduled_end || '22:00'} WITA</p>
              </div>

              <p className="text-xs text-slate-300 font-bold leading-relaxed">
                Tombol Absen Pulang di portal staf akan langsung terbuka tanpa harus menunggu jam shift berakhir. Staf dapat langsung mengambil foto selfie pulang.
              </p>

              {earlyError && (
                <div className="p-2.5 bg-rose-950/60 border border-rose-500/50 rounded-xl text-xs text-rose-300 font-bold flex items-center space-x-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{earlyError}</span>
                </div>
              )}

              <form onSubmit={handleConfirmEarlyCheckout} className="space-y-3 pt-1">
                <div>
                  <label className="block text-[11px] font-black text-slate-300 mb-1">
                    Alasan Pulang Lebih Awal:
                  </label>
                  <input
                    type="text"
                    value={earlyReason}
                    onChange={(e) => setEarlyReason(e.target.value)}
                    placeholder="Contoh: Izin mendesak / Sakit / Diberikan pulang awal"
                    className="w-full bg-[#12161f] border border-slate-700 rounded-xl px-3 py-2 text-slate-100 text-xs focus:outline-none focus:border-emerald-500 font-medium"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-black text-slate-300 mb-1">
                    PIN Otorisasi Manajer:
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={earlyPin}
                    onChange={(e) => setEarlyPin(e.target.value)}
                    placeholder="Masukkan PIN Manager..."
                    required
                    className="w-full bg-[#12161f] border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono tracking-widest text-sm focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="flex justify-end space-x-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEarlyCheckoutShift(null)}
                    disabled={earlySubmitting}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={earlySubmitting || !earlyPin.trim()}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black shadow-lg shadow-emerald-600/30 transition disabled:opacity-50 flex items-center space-x-1.5 cursor-pointer"
                  >
                    {earlySubmitting ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Memproses...</span>
                      </>
                    ) : (
                      <span>Buka Kunci Sekarang</span>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
        {/* Staff Public Profile Modal (Manager Visit View) */}
        <StaffPublicProfileModal
          isOpen={Boolean(visitedStaffId)}
          staffId={visitedStaffId}
          isManager={true}
          onClose={() => setVisitedStaffId(null)}
        />

        {/* Grant Overtime ("Memberi Lembur") Modal */}
        {giveOvertimeShift && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
            <form
              onSubmit={handleSubmitGiveOvertime}
              className="bg-[#161b24] border border-violet-500/40 rounded-3xl max-w-md w-full p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-violet-500/20 border border-violet-400/40 text-violet-300 flex items-center justify-center">
                    <Timer className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-white">Beri Tambahan Lembur</h3>
                    <p className="text-[11px] text-slate-400 font-bold">
                      {giveOvertimeShift.staff_name} • {giveOvertimeShift.date || '-'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setGiveOvertimeShift(null)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-3 bg-[#12161f] border border-slate-800 rounded-xl text-xs text-slate-300 flex items-center justify-between">
                <span>Jam Masuk Tercatat:</span>
                <strong className="text-emerald-400 font-mono">
                  {giveOvertimeShift.checkin_time ? formatWitaTimeOnly(giveOvertimeShift.checkin_time) : '-'}
                </strong>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  Pilih Tambahan Durasi Lembur (Otomatis ACC ke Gaji):
                </label>
                <div className="grid grid-cols-5 gap-1.5 mb-2">
                  {[
                    { label: '+30m', mins: 30 },
                    { label: '+1 Jam', mins: 60 },
                    { label: '+1,5 Jam', mins: 90 },
                    { label: '+2 Jam', mins: 120 },
                    { label: '+3 Jam', mins: 180 }
                  ].map((preset) => (
                    <button
                      key={preset.mins}
                      type="button"
                      onClick={() => setGiveOvertimeMins(preset.mins)}
                      className={`py-2 rounded-xl text-[11px] font-black border transition cursor-pointer ${
                        Number(giveOvertimeMins) === preset.mins
                          ? 'bg-violet-600 border-violet-400 text-white shadow-md'
                          : 'bg-[#12161f] border-slate-700 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={15}
                  max={720}
                  value={giveOvertimeMins}
                  onChange={(e) => setGiveOvertimeMins(e.target.value)}
                  className="w-full px-3 py-2 bg-[#12161f] border border-slate-700 rounded-xl text-xs font-mono font-bold text-white focus:outline-none focus:border-violet-500"
                  placeholder="Atau ketik jumlah menit..."
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Alasan Pemberian Lembur *</label>
                <textarea
                  rows={2}
                  value={giveOvertimeReason}
                  onChange={(e) => setGiveOvertimeReason(e.target.value)}
                  required
                  placeholder="Contoh: Datang jam 09:00 lebih awal sebelum buka jam 10:00"
                  className="w-full px-3 py-2 bg-[#12161f] border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-violet-500"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setGiveOvertimeShift(null)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={giveOvertimeSaving}
                  className="flex-1 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-black shadow-lg shadow-violet-600/30 cursor-pointer"
                >
                  {giveOvertimeSaving ? 'Menyimpan...' : `Simpan (+${giveOvertimeMins} mnt)`}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Export Excel Date Range Picker Modal (Clamped to 60-Day App Storage) */}
        {exportModalOpen && (() => {
          const { todayYmd, minYmd } = getExportDateBounds();
          const setPresetDays = (days) => {
            const [y, m, d] = todayYmd.split('-').map(Number);
            const dt = new Date(Date.UTC(y, m - 1, d - (days - 1), 12, 0, 0));
            const sYmd = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
            setExportStartDate(sYmd < minYmd ? minYmd : sYmd);
            setExportEndDate(todayYmd);
          };
          const setThisMonth = () => {
            const [y, m] = todayYmd.split('-');
            const mStart = `${y}-${m}-01`;
            setExportStartDate(mStart < minYmd ? minYmd : mStart);
            setExportEndDate(todayYmd);
          };
          return (
            <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
              <div className="bg-[#161b24] border border-emerald-500/40 rounded-3xl max-w-md w-full p-5 shadow-2xl space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 flex items-center justify-center">
                      <FileSpreadsheet className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-white">Export Rekap Gaji Excel</h3>
                      <p className="text-[11px] text-slate-400 font-bold">Pilih rentang tanggal laporan</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExportModalOpen(false)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 flex items-start gap-2">
                  <Calendar className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Sesuai kapasitas penyimpanan aplikasi (<strong>maksimal {EXPORT_RETENTION_DAYS} hari terakhir</strong>), data tersedia dari <strong>{minYmd}</strong> s/d <strong>{todayYmd}</strong>.
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={setThisMonth}
                    className="py-1.5 px-2 rounded-lg bg-[#FAFBFC] hover:bg-[#E7F4EF] border border-[#E6E8EC] hover:border-[#0E7C5B] text-[11px] font-bold text-[#171B21] cursor-pointer transition"
                  >
                    Bulan Ini
                  </button>
                  <button
                    type="button"
                    onClick={() => setPresetDays(7)}
                    className="py-1.5 px-2 rounded-lg bg-[#FAFBFC] hover:bg-[#E7F4EF] border border-[#E6E8EC] hover:border-[#0E7C5B] text-[11px] font-bold text-[#171B21] cursor-pointer transition"
                  >
                    7 Hari Terakhir
                  </button>
                  <button
                    type="button"
                    onClick={() => setPresetDays(30)}
                    className="py-1.5 px-2 rounded-lg bg-[#FAFBFC] hover:bg-[#E7F4EF] border border-[#E6E8EC] hover:border-[#0E7C5B] text-[11px] font-bold text-[#171B21] cursor-pointer transition"
                  >
                    30 Hari Terakhir
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#3D434D] mb-1">Dari Tanggal</label>
                    <input
                      type="date"
                      value={exportStartDate}
                      min={minYmd}
                      max={exportEndDate || todayYmd}
                      onChange={(e) => setExportStartDate(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-[#E6E8EC] rounded-xl text-xs text-[#171B21] focus:outline-none focus:border-[#0E7C5B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#3D434D] mb-1">Sampai Tanggal</label>
                    <input
                      type="date"
                      value={exportEndDate}
                      min={exportStartDate || minYmd}
                      max={todayYmd}
                      onChange={(e) => setExportEndDate(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-[#E6E8EC] rounded-xl text-xs text-[#171B21] focus:outline-none focus:border-[#0E7C5B]"
                    />
                  </div>
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setExportModalOpen(false)}
                    className="flex-1 py-2.5 rounded-xl bg-[#F4F5F7] hover:bg-[#E6E8EC] text-[#3D434D] text-xs font-bold cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportPdf(exportStartDate, exportEndDate)} disabled={isExporting}
                    className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black shadow-lg shadow-rose-600/20 flex items-center justify-center gap-1.5 cursor-pointer transition disabled:opacity-50"
                    title="Langsung download file PDF rekap periode ini"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Download PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportCsv(exportStartDate, exportEndDate)}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-1.5 cursor-pointer transition disabled:opacity-50"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>Download Excel</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Modal: High-Res Photo & Break Inspection */}
      </div>

      {/* Printable Timesheet Layout (Active only on Print) */}
      <PrintableTimesheet
        shifts={displayedShifts}
        venueName={venueSettings?.venue_name || 'JP Karaoke & LuckyCat Outlets'}
      />

      {editingShift && (
        <EditShiftModal
          shift={editingShift}
          adminAuth={adminAuth}
          onClose={() => setEditingShift(null)}
          onSuccess={() => {
            loadData();
          }}
        />
      )}

      {manualShiftModalState && (
        <ManualShiftModal
          staff={manualShiftModalState.staff}
          staffList={hodAuditData.staffList}
          adminAuth={adminAuth}
          onClose={() => setManualShiftModalState(null)}
          onSuccess={() => {
            loadData();
          }}
        />
      )}
    </div>
  );
}
