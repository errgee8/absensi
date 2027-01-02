import React, { useState, useEffect, useMemo, Suspense, useRef } from 'react';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import FilterBar from './FilterBar';
import ShiftTable from './ShiftTable';
import PhotoDetailModal from './PhotoDetailModal';
import LateReviewModal from './LateReviewModal';
import PrintableTimesheet from './PrintableTimesheet';
const UnifiedStaffHub = lazyWithRetry(() => import('./UnifiedStaffHub'));
const ManagerAuditLogsTab = lazyWithRetry(() => import('./ManagerAuditLogsTab'));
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
const StaffPublicProfileModal = lazyWithRetry(() => import('../StaffView/StaffPublicProfileModal'));
import { EditShiftModal, ManualShiftModal } from './ShiftEditModals';
const LatenessReviewTab = lazyWithRetry(() => import('./LatenessReviewTab'));
const StaffAuditTab = lazyWithRetry(() => import('./StaffAuditTab'));
const RosterAuditTab = lazyWithRetry(() => import('./RosterAuditTab'));
const ExecutiveAnalyticsTab = lazyWithRetry(() => import('./ExecutiveAnalyticsTab'));
const PayrollPayslipTab = lazyWithRetry(() => import('./PayrollPayslipTab'));
const MasterSettingsTab = lazyWithRetry(() => import('./MasterSettingsTab'));
const FloorPlanTab = lazyWithRetry(() => import('./FloorPlanTab'));
const LiveMapTab = lazyWithRetry(() => import('./LiveMapTab'));
const ManagerStaffDirectoryView = lazyWithRetry(() => import('./ManagerStaffDirectoryView'));
import ManagerCommandPalette from './ManagerCommandPalette';
import { ManagerModuleSkeleton } from '../Common/PortalWelcomeScreen';
import '../../styles/managerMockup.css';
import '../../styles/reatozTokens.css';
import { getShifts, getShiftSchedules, getStaffList, getLeaveRequests, getAnnouncements, getAnnouncementReaders, getPoints, getStaffDayAdjustments, subscribeRealtimeEvents, sendPresenceHeartbeat, authorizeEarlyCheckout, getManagerOvertimeLogs, createManagerOvertimeLog, getRosterSwaps, getPendingRosterApprovals, getFloorPlanPendingCount, getManagerAlertsSummary, getRosterAudit, getStaffReports, getAdminStaffSuggestions, getManagerStaffBiodata, getSettings, getMasterSettings, getRosterWeek, getAdminStaffList, getStaffAuditTrail, getBreakAuthCode, triggerShiftReminders, getPayrollProfiles, getPayslips, getFlexible9hSettings } from '../../utils/api';
import { getOperationalDateYMD, getOperationalYesterdayYMD, getWitaDateYMD, getAppNow, formatWitaDateTime, formatWitaTimeOnly, formatDuration } from '../../utils/time';
import { resolveShift, computeShiftLateMinutes, computeEffectiveLateMinutes } from '../../utils/shiftResolver';
import { readManagerCache, writeManagerCache, getManagerCacheStats } from '../../utils/managerLocalCache';
import { subscribeDataMutated } from '../../utils/dataSync';
import { showToast } from '../Common/Toast';
import { Users, Clock, Radio, Building2, Sparkles, Eye, ShieldAlert, Trophy, FileText, Megaphone, Activity, Award, Unlock, AlertCircle, Star, RefreshCw, Timer, FileSpreadsheet, X, Calendar, ArrowLeftRight, TrendingUp, ChevronDown, ChevronUp, Sliders, Menu, HardDriveDownload, Printer, Bell, MoreHorizontal, Map as MapIcon, MapPin, Sun, Moon, LogOut, Search, Wallet } from 'lucide-react';

const MANAGER_UI_STORAGE_KEY = 'manager_ui_state';

function readManagerUiState(isReadOnly, isStrictViewOnly) {
  const fallback = { activeTab: 'AUDIT', staffHubTab: 'DIRECTORY', rosterHubTab: 'ROSTER', auditHubTab: 'LOG', settingsHubTab: 'MASTER' };
  try {
    const raw = localStorage.getItem(MANAGER_UI_STORAGE_KEY);
    if (!raw) return fallback;
    const saved = JSON.parse(raw);
    const allowedTabs = ['STAFF', 'ROSTER', 'AUDIT', 'LEAVE', 'OVERTIME', 'POINT', 'REPORTS', 'TOILET', 'QUIZ', 'FLOOR_PLAN', 'LIVE_MAP', 'ANALYTICS', 'PAYROLL', 'SETTINGS'];
    let activeTab = allowedTabs.includes(saved.activeTab) ? saved.activeTab : 'AUDIT';
    if (isReadOnly && (activeTab === 'SETTINGS' || activeTab === 'ANALYTICS' || activeTab === 'PAYROLL')) activeTab = 'AUDIT';
    if (isStrictViewOnly && (activeTab === 'ANALYTICS' || activeTab === 'PAYROLL')) activeTab = 'AUDIT';
    let staffHubTab = ['DIRECTORY', 'JEJAK'].includes(saved.staffHubTab) ? saved.staffHubTab : 'DIRECTORY';
    if (!isReadOnly && saved.staffHubTab === 'MANAGE') staffHubTab = 'MANAGE';
    const rosterHubTab = ['SUMMARY', 'ROSTER', 'PENDING_APPROVALS', 'BRIEFING', 'AUDIT', 'SWAPS', 'SCHEDULES'].includes(saved.rosterHubTab) ? saved.rosterHubTab : 'ROSTER';
    const auditHubTab = saved.auditHubTab === 'LATE' ? 'LATE' : 'LOG';
    let settingsHubTab = ['MASTER', 'SCHEDULES', 'SYSTEM'].includes(saved.settingsHubTab) ? saved.settingsHubTab : 'MASTER';
    if (isStrictViewOnly && settingsHubTab === 'MASTER') settingsHubTab = 'SCHEDULES';
    return { activeTab, staffHubTab, rosterHubTab, auditHubTab, settingsHubTab };
  } catch {
    return fallback;
  }
}

export default function ManagerDashboard({ venueSettings, refreshSettings, adminAuth, isReadOnly = false, onOpenLeaderboard, onBackToKiosk, onAdminLogout }) {
  const isStrictViewOnly = Boolean(adminAuth?.strictViewOnly);
  const [persistedUi] = useState(() => readManagerUiState(isReadOnly, isStrictViewOnly));
  const [activeTab, setActiveTab] = useState(persistedUi.activeTab);
  const [staffHubTab, setStaffHubTab] = useState(persistedUi.staffHubTab);
  const [staffManageSubTab, setStaffManageSubTab] = useState('LIST');
  const [rosterHubTab, setRosterHubTab] = useState(persistedUi.rosterHubTab);
  const [auditHubTab, setAuditHubTab] = useState(persistedUi.auditHubTab);
  const [settingsHubTab, setSettingsHubTab] = useState(persistedUi.settingsHubTab);
  const [auditInitialStaff, setAuditInitialStaff] = useState(null);
  const [visitedTabs, setVisitedTabs] = useState(() => new Set(['AUDIT', persistedUi.activeTab]));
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
    const timer = setInterval(fetchCode, 60000);
    return () => {
      active = false;
      if (typeof unsub === 'function') unsub();
      clearInterval(timer);
    };
  }, [adminAuth?.pin]);
  const [pendingSwapsCount, setPendingSwapsCount] = useState(0);
  const [pendingRosterCount, setPendingRosterCount] = useState(0);
  const [pendingFloorPlanCount, setPendingFloorPlanCount] = useState(0);
  const [overdueBreaks, setOverdueBreaks] = useState([]);
  const [onDutyExpanded, setOnDutyExpanded] = useState(false);
  const [dutyDetailModal, setDutyDetailModal] = useState(null);
  const [seenOutsideMapIds, setSeenOutsideMapIds] = useState(() => {
    try {
      const raw = localStorage.getItem('live_map_seen_outside_ids_v1');
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr.map(String) : []);
    } catch {
      return new Set();
    }
  });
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

  const outsideTodayShiftIds = useMemo(() => {
    const activeGeoRadius = Number(venueSettings?.geofence_radius ?? 75);
    const opTodayStr = getOperationalDateYMD();
    return (Array.isArray(shifts) ? shifts : [])
      .filter((s) => {
        const d = String(s.date || s.shift_date || '').slice(0, 10);
        if (d !== opTodayStr) return false;
        const dist = s.checkin_distance != null ? Number(s.checkin_distance) : null;
        return dist != null && dist > activeGeoRadius;
      })
      .map((s) => String(s.supabase_id || s.id || `${s.staff_id}-${s.checkin_time || ''}`));
  }, [shifts, venueSettings?.geofence_radius]);

  const unseenOutsideGeofenceCount = useMemo(
    () => outsideTodayShiftIds.filter((id) => !seenOutsideMapIds.has(id)).length,
    [outsideTodayShiftIds, seenOutsideMapIds]
  );

  // Mark today's outside-geofence flags as seen once Manager opens Live Map
  useEffect(() => {
    if (activeTab !== 'LIVE_MAP' || outsideTodayShiftIds.length === 0) return;
    const hasNew = outsideTodayShiftIds.some((id) => !seenOutsideMapIds.has(id));
    if (!hasNew) return;
    const next = new Set(seenOutsideMapIds);
    outsideTodayShiftIds.forEach((id) => next.add(id));
    setSeenOutsideMapIds(next);
    try {
      localStorage.setItem('live_map_seen_outside_ids_v1', JSON.stringify(Array.from(next).slice(-300)));
    } catch {}
  }, [activeTab, outsideTodayShiftIds, seenOutsideMapIds]);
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
  const [commandOpen, setCommandOpen] = useState(false);
  useEffect(() => {
    const onShortcut = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, []);
  const [flyoutState, setFlyoutState] = useState(null);
  const flyoutTimerRef = React.useRef(null);
  const openRailFlyout = (groupKey, el) => {
    if (flyoutTimerRef.current) clearTimeout(flyoutTimerRef.current);
    const rect = el?.getBoundingClientRect?.();
    const top = rect ? Math.max(12, Math.min(rect.top - 8, window.innerHeight - 360)) : 24;
    const left = rect ? rect.right + 14 : 84;
    setFlyoutState({ groupKey, top, left });
  };
  const scheduleCloseRailFlyout = () => {
    if (flyoutTimerRef.current) clearTimeout(flyoutTimerRef.current);
    flyoutTimerRef.current = setTimeout(() => setFlyoutState(null), 130);
  };
  const cancelCloseRailFlyout = () => {
    if (flyoutTimerRef.current) clearTimeout(flyoutTimerRef.current);
  };
  const [rzTheme, setRzTheme] = useState(() => {
    try {
      const saved = localStorage.getItem('rz_manager_theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const toggleRzTheme = () => {
    setRzTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('rz_manager_theme', next); } catch {}
      return next;
    });
  };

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
        getManagerAlertsSummary().then((r) => { setPendingFloorPlanCount(Number(r?.pendingFloorPlanCount) || 0); setOverdueBreaks(Array.isArray(r?.overdueBreaks) ? r.overdueBreaks : []); }).catch(() => {});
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
        const clampedDate = specificDate < CLEAN_RESET_DATE ? CLEAN_RESET_DATE : specificDate;
        startDate = clampedDate;
        endDate = clampedDate;
      } else if (dateRange === 'TODAY') {
        startDate = currentOpToday;
        endDate = currentOpToday;
      } else if (dateRange === 'YESTERDAY') {
        const opYesterday = getOperationalYesterdayYMD(now);
        const clampedYest = opYesterday < CLEAN_RESET_DATE ? CLEAN_RESET_DATE : opYesterday;
        startDate = clampedYest;
        endDate = clampedYest;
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
      let cachedMasterForMangkir = null;
      try { cachedMasterForMangkir = JSON.parse(localStorage.getItem('master_settings_cache') || 'null'); } catch {}
      const mangkirGraceMinsRaw = Number(cachedMasterForMangkir?.mangkir_grace_minutes ?? venueSettings?.mangkir_grace_minutes ?? 30);
      const mangkirGraceMins = Number.isFinite(mangkirGraceMinsRaw) && mangkirGraceMinsRaw >= 0 ? mangkirGraceMinsRaw : 30;
      const isAlpaPastGrace = (dateYmd, startTimeStr) => {
        if (!dateYmd) return false;
        if (dateYmd < nowWitaParts.ymd) return true;
        if (dateYmd > nowWitaParts.ymd) return false;
        if (!startTimeStr || !/^\d{1,2}:\d{2}/.test(String(startTimeStr))) return false;
        const [hh, mm] = String(startTimeStr).split(':').map(Number);
        return nowWitaParts.mins >= (hh * 60 + mm + mangkirGraceMins);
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
    let lastRefreshAt = Date.now();
    const REFRESH_THROTTLE_MS = 120000;

    const refreshAllBadges = () => {
      try { loadPendingLeaveCount(); } catch {}
      try { loadPendingLateCount(); } catch {}
      try { loadPendingOvertimeCount(); } catch {}
      try { loadPendingPointsCount(); } catch {}
      try { loadPendingReportsAndSuggestionsCount(); } catch {}
      try { loadActiveAnnouncement(); } catch {}
    };

    const runLiveRefresh = () => {
      lastRefreshAt = Date.now();
      loadData();
      refreshAllBadges();
    };

    const triggerShiftRefresh = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (shiftDebounceTimer) clearTimeout(shiftDebounceTimer);
      shiftDebounceTimer = setTimeout(() => {
        runLiveRefresh();
      }, 1500);
    };

    const onFocusOrVisible = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (Date.now() - lastRefreshAt < REFRESH_THROTTLE_MS) return;
      runLiveRefresh();
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onFocusOrVisible);
    }

    const unsubscribe = subscribeRealtimeEvents((eventType) => {
      if (
        eventType === 'SHIFT_UPDATE' ||
        eventType === 'ROSTER_UPDATE' ||
        eventType === 'ROSTER_SWAP_UPDATE' ||
        eventType === 'FLOOR_PLAN_UPDATE' ||
        eventType === 'STAFF_UPDATE'
      ) {
        triggerShiftRefresh();
      } else if (eventType === 'LEAVE_UPDATE') {
        loadPendingLeaveCount();
        loadPendingLateCount();
      } else if (eventType === 'OVERTIME_UPDATE') {
        loadPendingOvertimeCount();
      } else if (eventType === 'ANNOUNCEMENT_UPDATE' || eventType === 'ANNOUNCEMENT_READ') {
        loadActiveAnnouncement();
      } else if (eventType === 'POINT_UPDATE' || eventType === 'POINTS_UPDATE') {
        loadPendingPointsCount();
      } else if (eventType === 'REPORT_SUBMITTED' || eventType === 'REPORT_UPDATED' || eventType === 'SUGGESTION_UPDATE') {
        loadPendingReportsAndSuggestionsCount();
      }
    });

    return () => {
      if (shiftDebounceTimer) clearTimeout(shiftDebounceTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onFocusOrVisible);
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
    const interval = setInterval(sendBeat, 180000);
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

      const isFullManagerExport = !isReadOnly && !isStrictViewOnly && adminAuth?.role === 'MANAGER';
      const mgrPinForExport = adminAuth?.pin || sessionStorage.getItem('manager_pin') || '';
      const [monthShifts, allStaffList, leaveResults, adjResults, overtimeData, rosterAudit, biodataMap, payrollProfiles, exportPayslips, exportPointsRes, flexSettings] = await Promise.all([
        getShifts({ startDate, endDate }),
        getAdminStaffList(mgrPinForExport).catch(() => getStaffList('ALL')),
        Promise.all(Array.from(yearKeys).map((yr) => getLeaveRequests({ year: yr }).catch(() => []))),
        Promise.all(monthKeys.map((ym) => getStaffDayAdjustments(ym).catch(() => ({ adjustments: [] })))),
        getManagerOvertimeLogs().catch(() => ({ logs: [] })),
        getRosterAudit({ startDate, endDate, venue: 'ALL', division: 'ALL' }).catch(() => null),
        getManagerStaffBiodata().catch(() => ({})),
        isFullManagerExport ? getPayrollProfiles(mgrPinForExport).catch(() => null) : Promise.resolve(null),
        isFullManagerExport ? getPayslips({ periodKey: startDate.slice(0, 7) }, mgrPinForExport).catch(() => []) : Promise.resolve([]),
        isFullManagerExport ? getPoints({ cycleKey: 'ALL' }).catch(() => ({ points: [] })) : Promise.resolve({ points: [] }),
        getFlexible9hSettings().catch(() => ({ eligibleStaffIds: [] }))
      ]);

      const allLeaveRequests = leaveResults.flat();
      const mergedAdjustments = adjResults.flatMap((r) => (Array.isArray(r) ? r : (r?.adjustments || [])));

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
        staffPointTotals: [],
        schedules: schedules || [],
        periodStart: startDate,
        periodEnd: endDate,
        exportTimestamp,
        rosterAudit,
        biodataMap: biodataMap || {},
        exportConfig,
        payrollProfiles,
        payslips: exportPayslips || [],
        pointsList: Array.isArray(exportPointsRes?.points) ? exportPointsRes.points : (Array.isArray(exportPointsRes) ? exportPointsRes : []),
        payrollConfig: masterSettings || cachedMaster || null,
        flexibleStaffIds: Array.isArray(flexSettings?.eligibleStaffIds) ? flexSettings.eligibleStaffIds : []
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

      const [monthShifts, allStaffList, leaveResults, adjResults, overtimeData, pointsData, rosterAuditData, flexSettings] = await Promise.all([
        getShifts({ startDate, endDate }),
        getStaffList('ALL'),
        Promise.all(Array.from(yearKeys).map((yr) => getLeaveRequests({ year: yr }).catch(() => []))),
        Promise.all(monthKeys.map((ym) => getStaffDayAdjustments(ym).catch(() => ({ adjustments: [] })))),
        getManagerOvertimeLogs().catch(() => ({ logs: [] })),
        getPoints({ cycleKey: 'ALL' }).catch(() => null),
        getRosterAudit({ startDate, endDate }).catch(() => null),
        getFlexible9hSettings().catch(() => ({ eligibleStaffIds: [] }))
      ]);

      const completedShifts = (monthShifts || []).filter(
        (sh) => (sh.status === 'COMPLETED' || (sh.checkout_time && sh.status !== 'IN_PROGRESS' && sh.status !== 'ON_DUTY')) && sh.checkin_time
      );

      const { exportAttendancePdfReport } = await import('../../utils/pdfExport');
      await exportAttendancePdfReport({
        shifts: completedShifts,
        allStaff: allStaffList || [],
        leaveRequests: leaveResults.flat() || [],
        dayAdjustments: adjResults.flatMap((r) => (Array.isArray(r) ? r : (r?.adjustments || []))),
        overtimeLogs: overtimeData?.logs || [],
        staffPointTotals: [],
        schedules: schedules || [],
        periodStart: startDate,
        periodEnd: endDate,
        exportTimestamp,
        venueFilter: venue || 'ALL',
        exportConfig,
        rosterAudit: rosterAuditData,
        payrollConfig: masterSettings || cachedMaster || null,
        flexibleStaffIds: Array.isArray(flexSettings?.eligibleStaffIds) ? flexSettings.eligibleStaffIds : []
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
    <div className="mc-root rz-manager min-h-screen px-3 sm:px-5 py-3 sm:py-5" data-rz-theme={rzTheme}>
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
                { id: 'AUDIT', icon: ShieldAlert, label: 'Audit & Telat', badge: pendingLateCount },
                { id: 'LIVE_MAP', icon: MapPin, label: 'Live Map', badge: unseenOutsideGeofenceCount },
                { id: 'STAFF', icon: Users, label: 'Staf' },
                { id: 'ROSTER', icon: Calendar, label: 'Roster & Shift', badge: pendingRosterCount + pendingSwapsCount }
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
                    ...(!isReadOnly && !isStrictViewOnly && adminAuth?.role === 'MANAGER' ? [{ id: 'PAYROLL', icon: Wallet, label: 'Slip Gaji' }] : []),
                    { id: 'SETTINGS', icon: Sliders, label: 'Pengaturan' }
                  ]
                }]
              : [])
          ];

          const allItems = tabGroups.flatMap((g) => g.items);
          const currentItem = allItems.find((t) => t.id === activeTab) || { label: 'Audit & Telat' };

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

          const railOnDutyCount = onDutyShifts.length;
          const railCompletedCount = completedTodayShifts.length;
          const railExpActive = Math.max(railOnDutyCount, Math.max(0, todayRosterExpected.length - railCompletedCount));
          const railFillPct = railExpActive > 0 ? Math.min(100, Math.round((railOnDutyCount / railExpActive) * 100)) : 0;
          const railWitaParts = new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Asia/Makassar',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
          }).format(new Date()).split(':');
          const railHH = railWitaParts[0] === '24' ? '00' : (railWitaParts[0] || '--');
          const railMM = railWitaParts[1] || '--';

          return (
            <div className="rz-app">
              <aside className="rz-rail-col" aria-label="Manager Navigation Rail">
                <div className="rz-rail">
                  <button
                    type="button"
                    onClick={() => setActiveTab('AUDIT')}
                    className="rz-rail-brand cursor-pointer"
                    title={`${managerName} — ${managerRole}`}
                  >
                    <img src="/sp-logo-gold.svg" alt="SP" className="w-5 h-3.5 object-contain brightness-0 invert" />
                  </button>
                  {tabGroups.map((grp) => {
                    const GroupIcon = grp.key === 'OPS' ? Sparkles : grp.key === 'SISTEM' ? Sliders : ShieldAlert;
                    const groupBadge = grp.items.reduce((sum, t) => sum + (Number(t.badge) || 0), 0);
                    const isGroupActive = grp.items.some((t) => t.id === activeTab);
                    const groupTitle = grp.label || 'Utama';
                    return (
                      <button
                        key={grp.key}
                        type="button"
                        onMouseEnter={(e) => openRailFlyout(grp.key, e.currentTarget)}
                        onMouseLeave={scheduleCloseRailFlyout}
                        onFocus={(e) => openRailFlyout(grp.key, e.currentTarget)}
                        onClick={() => {
                          if (grp.items[0]) setActiveTab(grp.items[0].id);
                        }}
                        className={`rz-rail-item ${isGroupActive ? 'active' : ''}`}
                        aria-label={groupTitle}
                      >
                        <GroupIcon />
                        {groupBadge > 0 && <span className="rz-rail-badge">{groupBadge}</span>}
                      </button>
                    );
                  })}
                </div>

                {flyoutState && (() => {
                  const activeGrp = tabGroups.find((g) => g.key === flyoutState.groupKey);
                  if (!activeGrp) return null;
                  return (
                    <div
                      className="rz-rail-flyout"
                      style={{ top: `${flyoutState.top}px`, left: `${flyoutState.left}px` }}
                      onMouseEnter={cancelCloseRailFlyout}
                      onMouseLeave={scheduleCloseRailFlyout}
                    >
                      <div className="rz-rail-flyout-title">
                        {activeGrp.label || 'Utama'}
                      </div>
                      <div className="flex flex-col gap-0.5">
                        {activeGrp.items.map((tab) => {
                          const Icon = tab.icon;
                          const isActive = activeTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => {
                                setActiveTab(tab.id);
                                setFlyoutState(null);
                              }}
                              className={`rz-rail-flyout-btn ${isActive ? 'active' : ''}`}
                            >
                              <Icon className="w-4 h-4 shrink-0" />
                              <span className="truncate">{tab.label}</span>
                              {tab.badge > 0 && (
                                <span className="rz-rail-flyout-badge">{tab.badge}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('AUDIT');
                    setAuditHubTab('LOG');
                    setOnDutyExpanded(true);
                  }}
                  className="rz-meter-rail cursor-pointer transition hover:opacity-90 active:scale-95"
                  title={`Live On Duty: ${railOnDutyCount} / ${railExpActive} aktif (${railCompletedCount} selesai, total roster ${todayRosterExpected.length}) — Klik untuk buka daftar On Duty`}
                  aria-label={`Live On Duty ${railOnDutyCount} dari ${railExpActive} aktif. Klik untuk lihat daftar.`}
                >
                  <div className="rz-meter-bar">
                    <div className="rz-meter-fill" style={{ height: `${railFillPct}%` }} />
                  </div>
                  <div>{railOnDutyCount}/{railExpActive}</div>
                </button>

                <div className="rz-clock-rail" title="Waktu Server WITA">
                  <div>{railHH}</div>
                  <div style={{ opacity: 0.72 }}>{railMM}</div>
                </div>
              </aside>

              {/* MOBILE DRAWER */}
              {mobileNavOpen && (
                <div className="fixed inset-0 z-50 lg:hidden flex">
                  <div className="fixed inset-0 bg-black/30" onClick={() => setMobileNavOpen(false)} />
                  <div className="relative z-10 w-64 max-w-[82vw] bg-white h-full flex flex-col border-r border-[#E6E8EC]">
                    <div className="mc-brand justify-between border-b border-[#EEF0F3]">
                      <div className="flex items-center gap-2.5">
                        <div className="mc-mark" style={{ background: '#30291A', borderColor: 'rgba(212,175,55,0.45)' }}>
                          <img src="/sp-logo-gold.svg" alt="SP" className="w-6 h-4 object-contain" />
                        </div>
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
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="mc-tt truncate">
                        {currentItem.label}
                      </div>
                      <span className="rz-mgr-tag shrink-0">MANAGER</span>
                    </div>
                    <div className="mc-td">
                      {getOperationalDateYMD()} · LuckyCat &amp; JP Karaoke
                    </div>
                  </div>
                  <div className="mc-top-right relative">
                    <button
                      type="button"
                      onClick={() => setCommandOpen(true)}
                      className="mc-chip cursor-pointer hover:opacity-90 transition inline-flex items-center gap-2"
                      title="Cari menu, fitur, atau tombol (Ctrl+K)"
                      aria-label="Cari fitur Manager Dashboard"
                    >
                      <Search className="w-3.5 h-3.5" style={{ color: 'var(--rz-brand)' }} />
                      <span className="hidden md:inline" style={{ color: 'var(--rz-ink-muted)' }}>Cari fitur…</span>
                      <span
                        className="hidden sm:inline px-1.5 py-0.5 rounded font-mono text-[10px]"
                        style={{ background: 'var(--rz-surface-muted)', color: 'var(--rz-ink-muted)' }}
                      >
                        Ctrl+K
                      </span>
                    </button>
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
                        className="mc-chip rz-break-pill cursor-pointer"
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
                      className="mc-iconbtn"
                      title={cachingAll ? `Cache ${cacheProgressText}` : `Cache All (${cacheSizeLabel})`}
                      aria-label="Simpan cache lokal"
                    >
                      <HardDriveDownload className={`w-4 h-4 ${cachingAll ? 'animate-pulse text-[#D4AF37]' : ''}`} />
                    </button>
                    {onOpenLeaderboard && (
                      <button
                        type="button"
                        onClick={onOpenLeaderboard}
                        className="mc-ghost"
                        title="Buka Leaderboard"
                      >
                        <Trophy className="w-3.5 h-3.5" />
                        <span className="hidden md:inline">Leaderboard</span>
                      </button>
                    )}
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
                    <button
                      type="button"
                      onClick={handleOpenExportModal}
                      disabled={isExporting}
                      className="rz-export-btn px-3 py-1.5 text-[12px] font-bold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer transition"
                      title="Export Excel"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">{isExporting ? 'Menyiapkan…' : 'Export Excel'}</span>
                    </button>
                    </div>
                    <button
                      type="button"
                      onClick={toggleRzTheme}
                      className="mc-iconbtn"
                      title={rzTheme === 'dark' ? 'Ganti ke Light Mode' : 'Ganti ke Dark Mode'}
                      aria-label="Ganti tema Manager Dashboard"
                    >
                      {rzTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                    </button>
                    {onBackToKiosk && (
                      <button
                        type="button"
                        onClick={onBackToKiosk}
                        className="mc-ghost hidden md:inline-flex"
                        title="Kembali ke Staff Kiosk"
                      >
                        Kembali ke Kiosk
                      </button>
                    )}
                    {onAdminLogout && (
                      <button
                        type="button"
                        onClick={onAdminLogout}
                        className="mc-iconbtn"
                        title="Keluar sesi Manager"
                        aria-label="Keluar sesi Manager"
                      >
                        <LogOut className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleGlobalRefresh}
                      className={`mc-iconbtn rz-refresh-btn ${loading ? 'is-syncing' : ''}`}
                      title={loading ? 'Menyinkronkan data…' : 'Sinkron data'}
                      aria-label={loading ? 'Menyinkronkan data' : 'Sinkron data'}
                    >
                      {loading && <span className="rz-refresh-orbit" aria-hidden="true" />}
                      <RefreshCw className="w-4 h-4 rz-refresh-icon" />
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
                  <Suspense fallback={<ManagerModuleSkeleton label="Memuat modul…" />}>
                  {/* Tab: STAFF hub (Direktori | Kelola Staf | Jejak & Audit) */}
                  {visitedTabs.has('STAFF') && (
                    <div className={activeTab === 'STAFF' ? 'block' : 'hidden'}>
                      <UnifiedStaffHub
                        shifts={shifts}
                        schedules={schedules}
                        adminAuth={adminAuth}
                        globalVenue={venue}
                        isReadOnly={isReadOnly || isStrictViewOnly}
                        initialStaff={auditInitialStaff}
                        onInspectPhoto={(shift, type) => setInspectData({ shift, type: type || 'in' })}
                        onReviewLateModal={(shift) => setLateReviewShift(shift)}
                        onGiveOvertime={(staffPayload) => handleOpenGiveOvertimeModal(staffPayload)}
                        onDataChanged={() => loadData()}
                      />
                    </div>
                  )}

        {/* Tab: AUDIT hub (Log Shift | Review Keterlambatan) */}
        {visitedTabs.has('AUDIT') && (
        <div className={activeTab === 'AUDIT' ? 'space-y-4 block' : 'hidden'}>
          <div className="rz-subtab-wrap">
            <button
              type="button"
              onClick={() => setAuditHubTab('LOG')}
              className={`rz-subtab whitespace-nowrap shrink-0 cursor-pointer ${auditHubTab === 'LOG' ? 'active' : ''}`}
            >
              Log Shift
            </button>
            <button
              type="button"
              onClick={() => setAuditHubTab('LATE')}
              className={`rz-subtab whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${auditHubTab === 'LATE' ? 'active' : ''}`}
            >
              Review Keterlambatan
              {pendingLateCount > 0 && <span className="mc-bdg">{pendingLateCount}</span>}
            </button>
            <button
              type="button"
              onClick={() => setAuditHubTab('LOGS')}
              className={`rz-subtab whitespace-nowrap shrink-0 cursor-pointer ${auditHubTab === 'LOGS' ? 'active' : ''}`}
            >
              Audit Log Manager
            </button>
          </div>
          {auditHubTab === 'LOG' && (
          <div className="space-y-6">

            {(() => {
              const jpExpTotal = todayRosterExpected.filter((e) => e.venue === 'JP Karaoke').length;
              const lcExpTotal = todayRosterExpected.filter((e) => e.venue !== 'JP Karaoke').length;
              const jpDoneCount = completedTodayShifts.filter((s) => s.staff_venue === 'JP Karaoke').length;
              const lcDoneCount = completedTodayShifts.filter((s) => s.staff_venue !== 'JP Karaoke').length;
              const jpRealTotal = jpOnDuty.length + jpDoneCount;
              const lcRealTotal = lcOnDuty.length + lcDoneCount;
              const lcOnBreakCount = lcOnDuty.filter((s) => s.break_status === 'ON_BREAK').length;
              const expActiveNow = Math.max(0, todayRosterExpected.length - completedTodayShifts.length);
              const firstMangkir = mangkirAlerts[0];

              return (
                <div className="space-y-3 animate-fade-in">
                  <section className="rz-bento-kpis">
                    <div className="rz-kpi-card rz-kpi-card--featured">
                      <div className="min-w-0">
                        <div className="rz-kpi-label">Live on duty</div>
                        <div className="rz-kpi-val">{onDutyShifts.length} online</div>
                        <div className="rz-kpi-note">
                          Exp: {expActiveNow} · Selesai: {completedTodayShifts.length} · Total: {todayRosterExpected.length}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setOnDutyExpanded((v) => !v)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer transition hover:opacity-90 shrink-0"
                        style={{ background: 'rgba(255,255,255,0.18)', color: '#ffffff' }}
                        title="Tampilkan / sembunyikan Rincian Expected vs Real"
                      >
                        <span>Rincian</span>
                        {onDutyExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                    </div>

                    <div className="rz-kpi-card">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="rz-kpi-circle">
                          <Building2 className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="rz-kpi-label">JP Karaoke</div>
                          <div className="rz-kpi-val">
                            {jpRealTotal}<span style={{ opacity: 0.45, fontSize: '1.05rem' }}>/{jpExpTotal}</span>
                          </div>
                          <div className="rz-kpi-note">
                            {jpOnDuty.length} aktif · {jpDoneCount} selesai
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="rz-kpi-card">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="rz-kpi-circle rz-kpi-circle--sand">
                          <Users className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="rz-kpi-label">LuckyCat</div>
                          <div className="rz-kpi-val">
                            {lcRealTotal}<span style={{ opacity: 0.45, fontSize: '1.05rem' }}>/{lcExpTotal}</span>
                          </div>
                          <div className="rz-kpi-note">
                            {lcOnDuty.length} aktif · {lcDoneCount} selesai{lcOnBreakCount > 0 ? ` · ${lcOnBreakCount} break` : ''}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className={`rz-kpi-card ${mangkirAlerts.length > 0 ? 'alert' : 'ok'}`}>
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`rz-kpi-circle ${mangkirAlerts.length > 0 ? 'rz-kpi-circle--coral' : 'rz-kpi-circle--ok'}`}>
                          <AlertCircle className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div
                            className="rz-kpi-label"
                            style={{ color: mangkirAlerts.length > 0 ? 'var(--rz-coral-fg)' : 'var(--rz-ok-fg)' }}
                          >
                            {mangkirAlerts.length > 0 ? `Flag mangkir (${mangkirAlerts.length})` : 'Flag mangkir'}
                          </div>
                          {firstMangkir ? (
                            <>
                              <div className="text-sm font-bold truncate" style={{ color: 'var(--rz-ink)' }}>
                                {firstMangkir.name}{' '}
                                <span className="font-mono text-[10px]" style={{ color: 'var(--rz-ink-muted)' }}>
                                  {firstMangkir.staffId}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleNavigateTab('ROSTER')}
                                className="mt-0.5 text-[11px] font-semibold cursor-pointer hover:underline inline-flex items-center gap-1"
                                style={{ color: 'var(--rz-brand-light)' }}
                              >
                                Buka Roster →
                              </button>
                            </>
                          ) : (
                            <>
                              <div className="text-sm font-bold" style={{ color: 'var(--rz-ok-fg)' }}>0 Mangkir</div>
                              <div className="rz-kpi-note">
                                {excusedMangkirAlerts.length > 0
                                  ? `${excusedMangkirAlerts.length} izin di-ACC`
                                  : 'Semua terkendali'}
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </section>

                  {mangkirAlerts.length > 1 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {mangkirAlerts.map((item) => (
                        <div
                          key={`${item.staffId}-${item.date}`}
                          className="rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2"
                          style={{ background: 'var(--rz-surface)', border: '1px solid rgba(229,122,98,0.28)' }}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold truncate" style={{ color: 'var(--rz-ink)' }}>
                              {item.name} <span className="text-[10px] font-mono" style={{ color: 'var(--rz-ink-muted)' }}>({item.staffId})</span>
                            </div>
                            <div className="text-[10px] truncate" style={{ color: 'var(--rz-coral-fg)' }}>
                              {item.venue} • {item.division} • {item.rosterLabel}
                            </div>
                          </div>
                          <span className="rz-badge rz-badge-late shrink-0">MANGKIR</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {excusedMangkirAlerts.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {excusedMangkirAlerts.map((item) => (
                        <div
                          key={`exc-${item.staffId}-${item.date}`}
                          className="rounded-2xl px-3.5 py-2.5 flex flex-col gap-0.5"
                          style={{ background: 'var(--rz-surface)', border: '1px solid rgba(63,185,80,0.25)' }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold truncate" style={{ color: 'var(--rz-ink)' }}>
                              {item.name} <span className="text-[10px] font-mono" style={{ color: 'var(--rz-ink-muted)' }}>({item.staffId})</span>
                            </span>
                            <span className="rz-badge rz-badge-ok shrink-0">{item.leaveType} ACC</span>
                          </div>
                          <div className="text-[10px] truncate" style={{ color: 'var(--rz-ink-muted)' }}>
                            {item.venue} • {item.division} • {item.rosterLabel}
                          </div>
                          <div className="text-[10.5px] font-semibold" style={{ color: 'var(--rz-ok-fg)' }}>
                            Mangkir -&gt; Izin acc by {item.reviewedBy} on {item.accDate} time : {item.accTime}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Expandable Rincian Divisi, Selesai Shift, & Piket Aktif (100% preserved) */}
            {onDutyExpanded && (
            <div className="bg-white border border-[#E7E5DE] rounded-2xl p-4 shadow-[0_1px_2px_rgba(20,20,19,0.04)] space-y-3 animate-fade-in">
              {(() => {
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

                const jpAllExp = todayRosterExpected.filter((e) => e.venue === 'JP Karaoke');
                const lcAllExp = todayRosterExpected.filter((e) => e.venue !== 'JP Karaoke');
                const jpAllReal = [...jpOnDuty, ...jpDone];
                const lcAllReal = [...lcOnDuty, ...lcDone];

                const getShiftBucketFromMeta = (shiftNum, label, startTime) => {
                  const lbl = String(label || '').toLowerCase();
                  if (lbl.includes('shift 1') || lbl.includes('pagi') || lbl.includes('morning')) return 'Shift 1';
                  if (lbl.includes('shift 2') || lbl.includes('shift 3') || lbl.includes('malam') || lbl.includes('night') || lbl.includes('closing')) return 'Shift 2';
                  const num = Number(shiftNum);
                  if (num === 1) return 'Shift 1';
                  if (num === 2 || num === 3) return 'Shift 2';
                  const st = String(startTime || '').trim();
                  if (/^\d{1,2}:\d{2}/.test(st)) {
                    const h = parseInt(st.split(':')[0], 10);
                    return h < 15 ? 'Shift 1' : 'Shift 2';
                  }
                  return null;
                };

                const getExpectedShiftBucket = (e) =>
                  getShiftBucketFromMeta(e.shiftNumber ?? e.shift_number, e.label || e.shiftName, e.startTime || e.scheduled_start);

                const getRealShiftBucket = (s) => {
                  const rInfo = getRosterInfo(s);
                  const resolved = resolveShift(s, schedules);
                  return getShiftBucketFromMeta(
                    rInfo.shiftNumber ?? s.shift_number ?? resolved?.shiftNumber,
                    rInfo.label || s.shift_name || resolved?.name,
                    rInfo.startTime || s.scheduled_start || resolved?.startTime
                  );
                };

                const getItemDivision = (item) =>
                  (item.staff_division || item.staff_department || item.staff_role || item.division || 'Lainnya').trim();

                const getStaffMatchKeys = (item) => {
                  const keys = [];
                  [item.staff_id, item.staffId, item.staff_uuid, item.staffUuid, item.legacy_code]
                    .filter(Boolean)
                    .forEach((v) => keys.push(String(v).toUpperCase()));
                  const nm = String(item.staff_name || item.name || '').trim().toLowerCase();
                  if (nm) keys.push(`NAME:${nm}`);
                  return keys;
                };

                const openDutyModal = (modalTitle, expList, realList) => {
                  const realKeySet = new Set();
                  realList.forEach((r) => getStaffMatchKeys(r).forEach((k) => realKeySet.add(k)));

                  const present = realList.map((r) => {
                    const isDone = r.status === 'COMPLETED' || (r.checkout_time && r.status !== 'IN_PROGRESS' && r.status !== 'ON_DUTY');
                    const fl = getFloorBucket(r);
                    return {
                      id: r.id || r.staff_id || r.staff_name,
                      name: r.staff_name || r.name || 'Staff',
                      division: getItemDivision(r),
                      floor: fl === 'Lt. 1' || fl === 'Lt. 3' ? fl : null,
                      checkinTime: r.checkin_time ? formatWitaTimeOnly(r.checkin_time) : '-',
                      statusLabel: isDone ? 'Selesai' : (r.break_status === 'ON_BREAK' ? 'Istirahat' : 'Bertugas')
                    };
                  });

                  const absent = expList
                    .filter((e) => !getStaffMatchKeys(e).some((k) => realKeySet.has(k)))
                    .map((e) => {
                      const fl = getExpectedFloorBucket(e);
                      return {
                        id: e.staffId || e.staffUuid || e.name,
                        name: e.name || e.staff_name || 'Staff',
                        division: getItemDivision(e),
                        floor: fl === 'Lt. 1' || fl === 'Lt. 3' ? fl : null,
                        shiftLabel: e.label || e.startTime || '-'
                      };
                    });

                  setDutyDetailModal({
                    title: modalTitle,
                    realCount: realList.length,
                    expCount: expList.length,
                    present,
                    absent
                  });
                };

                const renderRatioPill = (key, label, realCount, expCount, onClick = null) => {
                  const short = realCount < expCount;
                  return (
                    <button
                      type="button"
                      key={key}
                      onClick={onClick || undefined}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] transition cursor-pointer hover:opacity-85"
                      style={{
                        background: 'var(--rz-surface)',
                        border: short ? '1px solid rgba(235, 118, 99, 0.55)' : '1px solid var(--rz-border)',
                        color: 'var(--rz-ink-muted)'
                      }}
                    >
                      <span>{label}</span>
                      <strong className="font-mono tabular-nums" style={{ color: short ? '#eb7663' : 'var(--rz-brand)' }}>
                        {realCount}/{expCount}
                      </strong>
                    </button>
                  );
                };

                const renderExpectedVsRealCard = (title, expItems, realItems, activeCount, doneCount) => {
                  const expMap = Object.fromEntries(countByDivision(expItems));
                  const realMap = Object.fromEntries(countByDivision(realItems));
                  const allDivs = Array.from(new Set([...Object.keys(expMap), ...Object.keys(realMap)]));
                  const shortDivs = allDivs
                    .map((div) => ({ div, diff: (realMap[div] || 0) - (expMap[div] || 0) }))
                    .filter((x) => x.diff < 0);
                  const isShort = realItems.length < expItems.length;

                  const shiftGroups = ['Shift 1', 'Shift 2'].map((shiftName) => {
                    const sExp = expItems.filter((item) => getExpectedShiftBucket(item) === shiftName);
                    const sReal = realItems.filter((item) => getRealShiftBucket(item) === shiftName);
                    const sExpDiv = Object.fromEntries(countByDivision(sExp));
                    const sRealDiv = Object.fromEntries(countByDivision(sReal));
                    const sDivs = Array.from(new Set([...Object.keys(sExpDiv), ...Object.keys(sRealDiv)])).sort((a, b) => {
                      const totA = (sExpDiv[a] || 0) + (sRealDiv[a] || 0);
                      const totB = (sExpDiv[b] || 0) + (sRealDiv[b] || 0);
                      return totB - totA || a.localeCompare(b);
                    });

                    const divisions = sDivs.map((div) => {
                      const dExp = sExp.filter((item) => getItemDivision(item) === div);
                      const dReal = sReal.filter((item) => getItemDivision(item) === div);
                      const floorItems = ['Lt. 1', 'Lt. 3']
                        .map((floorName) => ({
                          floorName,
                          fExp: dExp.filter((item) => getExpectedFloorBucket(item) === floorName),
                          fReal: dReal.filter((item) => getFloorBucket(item) === floorName)
                        }))
                        .filter((f) => f.fExp.length > 0 || f.fReal.length > 0);
                      return { div, dExp, dReal, floorItems };
                    });

                    return { shiftName, sExp, sReal, divisions };
                  }).filter((g) => g.sExp.length > 0 || g.sReal.length > 0);

                  return (
                    <div
                      className="rounded-[20px] p-4 flex flex-col gap-3"
                      style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[14px] font-bold" style={{ color: 'var(--rz-ink)' }}>{title}</div>
                          <div className="text-[11px]" style={{ color: 'var(--rz-ink-muted)' }}>
                            {activeCount} aktif · {doneCount} selesai · Total {expItems.length} jadwal
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => openDutyModal(`${title} · Semua Shift`, expItems, realItems)}
                          className="font-mono text-[11.5px] font-bold px-2.5 py-1 rounded-full shrink-0 tabular-nums cursor-pointer hover:opacity-85 transition"
                          style={isShort
                            ? { border: '1px solid rgba(235, 118, 99, 0.55)', color: '#eb7663' }
                            : { background: 'var(--rz-soft)', color: 'var(--rz-brand)' }}
                        >
                          {realItems.length}/{expItems.length} Hadir
                        </button>
                      </div>

                      <div className="space-y-2">
                        <div
                          className="p-2.5 rounded-[12px] flex flex-wrap items-center gap-1.5"
                          style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                        >
                          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] mr-1" style={{ color: 'var(--rz-ink-muted)' }}>
                            Total Divisi
                          </span>
                          {allDivs.length === 0 ? (
                            <span className="text-[11px]" style={{ color: 'var(--rz-ink-muted)' }}>Tidak ada jadwal</span>
                          ) : allDivs.map((div) =>
                            renderRatioPill(
                              `tot-${div}`,
                              div,
                              realMap[div] || 0,
                              expMap[div] || 0,
                              () => openDutyModal(
                                `${title} · ${div}`,
                                expItems.filter((i) => getItemDivision(i) === div),
                                realItems.filter((i) => getItemDivision(i) === div)
                              )
                            )
                          )}
                        </div>

                        {shiftGroups.map((grp) => {
                          const sShort = grp.sReal.length < grp.sExp.length;
                          return (
                            <div
                              key={grp.shiftName}
                              className="p-3 rounded-[14px] space-y-2.5"
                              style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[10.5px] font-bold uppercase tracking-[0.06em]" style={{ color: 'var(--rz-ink)' }}>
                                  {grp.shiftName}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => openDutyModal(`${title} · ${grp.shiftName}`, grp.sExp, grp.sReal)}
                                  className="font-mono text-[11.5px] font-bold tabular-nums cursor-pointer hover:opacity-80"
                                  style={{ color: sShort ? '#eb7663' : 'var(--rz-brand)' }}
                                >
                                  {grp.sReal.length}/{grp.sExp.length} Hadir
                                </button>
                              </div>

                              <div className="flex flex-wrap items-start gap-2">
                                {grp.divisions.map((d) => (
                                  <div key={`${grp.shiftName}-${d.div}`} className="flex flex-col items-start gap-1">
                                    {renderRatioPill(
                                      `${grp.shiftName}-${d.div}`,
                                      d.div,
                                      d.dReal.length,
                                      d.dExp.length,
                                      () => openDutyModal(`${title} · ${grp.shiftName} · ${d.div}`, d.dExp, d.dReal)
                                    )}
                                    {d.floorItems.length > 0 && (
                                      <div className="flex flex-wrap gap-1 pl-1">
                                        {d.floorItems.map((fl) => {
                                          const fShort = fl.fReal.length < fl.fExp.length;
                                          return (
                                            <button
                                              type="button"
                                              key={`${grp.shiftName}-${d.div}-${fl.floorName}`}
                                              onClick={() => openDutyModal(`${title} · ${grp.shiftName} · ${d.div} (${fl.floorName})`, fl.fExp, fl.fReal)}
                                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] transition cursor-pointer hover:opacity-85"
                                              style={{
                                                background: 'var(--rz-surface)',
                                                border: fShort ? '1px solid rgba(235, 118, 99, 0.55)' : '1px dashed var(--rz-border)',
                                                color: 'var(--rz-ink-muted)'
                                              }}
                                            >
                                              <span>{fl.floorName}</span>
                                              <strong className="font-mono tabular-nums" style={{ color: fShort ? '#eb7663' : 'var(--rz-ink)' }}>
                                                {fl.fReal.length}/{fl.fExp.length}
                                              </strong>
                                            </button>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })}

                        {shortDivs.length > 0 && (
                          <div
                            className="px-3 py-2 rounded-xl flex flex-wrap items-center gap-1.5 text-[11px]"
                            style={{ border: '1px solid rgba(235, 118, 99, 0.45)', color: '#eb7663' }}
                          >
                            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">Belum Absen:</span>
                            {shortDivs.map((s) => (
                              <strong key={s.div} className="font-mono">{s.div} {s.diff}</strong>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                };

                return (
                  <div className="pt-3 space-y-3 animate-fade-in" style={{ borderTop: '1px solid var(--rz-border)' }}>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 items-stretch">
                      {renderExpectedVsRealCard('JP Karaoke', jpAllExp, jpAllReal, jpOnDuty.length, jpDone.length)}
                      {renderExpectedVsRealCard('LuckyCat Billiard', lcAllExp, lcAllReal, lcOnDuty.length, lcDone.length)}
                    </div>

                    {piketDutyList.length > 0 && (
                      <div
                        className="p-3.5 rounded-[18px] flex flex-col sm:flex-row sm:items-center gap-2.5"
                        style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
                      >
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] shrink-0" style={{ color: 'var(--rz-ink-muted)' }}>
                          Piket Aktif ({piketDutyList.length})
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {piketDutyList.map((pk) => (
                            <div
                              key={pk.id}
                              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-[11.5px]"
                              style={{ background: 'var(--rz-soft)', border: '1px solid var(--rz-border)' }}
                            >
                              <strong style={{ color: 'var(--rz-ink)' }}>{pk.name}</strong>
                              <span className="font-mono text-[10px]" style={{ color: 'var(--rz-ink-muted)' }}>{pk.venue}</span>
                              <span className="font-semibold" style={{ color: 'var(--rz-brand)' }}>{pk.piketText}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {completedTodayShifts.length > 0 && (
                      <div
                        className="p-3.5 rounded-[18px] space-y-2.5"
                        style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--rz-ink-muted)' }}>
                            Selesai Shift Hari Ini ({completedTodayShifts.length})
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded-full" style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}>
                              JP {jpDone.length}
                            </span>
                            <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded-full" style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}>
                              LuckyCat {lcDone.length}
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {completedTodayShifts.map((s, idx) => (
                            <span
                              key={s.id || s.staff_name || idx}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-medium"
                              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink-muted)' }}
                            >
                              {s.staff_name}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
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
              rightAction={
                !isReadOnly ? (
                  <button
                    type="button"
                    onClick={() => setManualShiftModalState({ staff: null })}
                    className="rz-btn-primary px-3.5 py-2 text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <span>+ Tambah Shift Manual</span>
                  </button>
                ) : null
              }
            />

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
                  {auditHubTab === 'LOGS' && (
            <ManagerAuditLogsTab
              isActive={activeTab === 'AUDIT' && auditHubTab === 'LOGS'}
              onNavigate={(tab, sub) => {
                setActiveTab(tab);
                if (tab === 'AUDIT' && sub) setAuditHubTab(sub);
              }}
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

        {visitedTabs.has('LIVE_MAP') && (
          <div className={activeTab === 'LIVE_MAP' ? 'block' : 'hidden'}>
            <LiveMapTab
              venueSettings={venueSettings}
              shiftsToday={shifts}
              isActive={activeTab === 'LIVE_MAP'}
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
            <ExecutiveAnalyticsTab globalVenue={venue} adminAuth={adminAuth} onNavigate={(tab) => setActiveTab(tab)} />
          </div>
        )}

        {/* Tab: FULL MANAGER / OWNER ONLY — SLIP GAJI & DATA GAJI */}
        {!isReadOnly && !isStrictViewOnly && adminAuth?.role === 'MANAGER' && visitedTabs.has('PAYROLL') && (
          <div className={activeTab === 'PAYROLL' ? 'block' : 'hidden'}>
            <PayrollPayslipTab adminAuth={adminAuth} globalVenue={venue} />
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
                { id: 'SWAPS', label: 'Tukar Shift Mendadak', badge: pendingSwapsCount },
                { id: 'SCHEDULES', label: 'Jadwal Shift (Tambah/Edit)' }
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
            {rosterHubTab === 'SCHEDULES' ? (
              <ShiftSchedulesTab globalVenue={venue} />
            ) : (
              <RosterAuditTab
                key={rosterHubTab}
                adminAuth={adminAuth}
                initialSubTab={rosterHubTab}
                hideSubNav
                globalVenue={venue}
                onPendingSwapsChange={setPendingSwapsCount}
                onPendingApprovalsChange={setPendingRosterCount}
              />
            )}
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
                Jadwal Shift (Tambah/Edit)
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

        <ManagerCommandPalette
          isOpen={commandOpen}
          onClose={() => setCommandOpen(false)}
          items={[
            {
              id: 'TAB_AUDIT_LOG',
              label: 'Audit & Telat — Log Shift',
              group: 'Utama',
              hint: 'Live on duty & absen',
              keywords: 'audit telat log shift absen on duty mangkir alpa hadir',
              icon: ShieldAlert,
              action: () => { setActiveTab('AUDIT'); setAuditHubTab('LOG'); }
            },
            {
              id: 'TAB_AUDIT_LATE',
              label: 'Review Keterlambatan (ACC Telat)',
              group: 'Utama',
              hint: `${pendingLateCount} menunggu`,
              keywords: 'review telat keterlambatan acc maafkan alasan terlambat',
              badge: pendingLateCount,
              icon: Clock,
              action: () => { setActiveTab('AUDIT'); setAuditHubTab('LATE'); }
            },
            {
              id: 'TAB_AUDIT_MANAGER',
              label: 'Audit Log Perubahan Manager / HOD',
              group: 'Utama',
              hint: 'Riwayat ACC & edit',
              keywords: 'audit log manager hod riwayat perubahan acc izin poin',
              icon: Activity,
              action: () => { setActiveTab('AUDIT'); setAuditHubTab('LOGS'); }
            },
            {
              id: 'TAB_STAFF',
              label: 'Staf & Profil 360°',
              group: 'Utama',
              hint: 'Data diri, KTP, PIN, jejak',
              keywords: 'staf staff karyawan 360 biodata ktp wa pin tambah kelola',
              icon: Users,
              action: () => setActiveTab('STAFF')
            },
            {
              id: 'TAB_ROSTER',
              label: 'Roster & Shift',
              group: 'Utama',
              hint: 'Jadwal, tukar shift, piket',
              keywords: 'roster shift jadwal tukar swap piket off cuti png',
              badge: pendingRosterCount + pendingSwapsCount,
              icon: Calendar,
              action: () => setActiveTab('ROSTER')
            },
            {
              id: 'TAB_LEAVE',
              label: 'Izin & Cuti',
              group: 'Operasional',
              hint: 'Sakit, izin, pulang awal',
              keywords: 'izin cuti sakit unpaid leave pulang awal acc',
              badge: pendingLeaveCount,
              icon: FileText,
              action: () => setActiveTab('LEAVE')
            },
            {
              id: 'TAB_OVERTIME',
              label: 'Lembur (Overtime)',
              group: 'Operasional',
              keywords: 'lembur overtime ot tambahan jam',
              badge: pendingOvertimeCount,
              icon: Timer,
              action: () => setActiveTab('OVERTIME')
            },
            {
              id: 'TAB_POINT',
              label: 'Poin & Sanksi',
              group: 'Operasional',
              keywords: 'poin point sanksi bonus sanggahan minus plus',
              badge: pendingPointsCount,
              icon: Award,
              action: () => setActiveTab('POINT')
            },
            {
              id: 'TAB_REPORTS',
              label: 'Aduan & Bintang (Saran & Kudos)',
              group: 'Operasional',
              keywords: 'aduan whistleblower laporan saran ide bintang kudos',
              badge: pendingReportsCount,
              icon: Star,
              action: () => setActiveTab('REPORTS')
            },
            {
              id: 'TAB_TOILET',
              label: 'Toilet QR & Kebersihan',
              group: 'Operasional',
              keywords: 'toilet qr inspeksi kebersihan generate sticker',
              icon: Sparkles,
              action: () => setActiveTab('TOILET')
            },
            {
              id: 'TAB_FLOOR_PLAN',
              label: 'Denah & Map Floor',
              group: 'Operasional',
              keywords: 'denah floor plan meja station map',
              badge: pendingFloorPlanCount,
              icon: MapIcon,
              action: () => setActiveTab('FLOOR_PLAN')
            },
            {
              id: 'TAB_LIVE_MAP',
              label: 'Live Map Geofence',
              group: 'Utama',
              keywords: 'live map gps geofence radius lokasi luar 75m',
              badge: unseenOutsideGeofenceCount,
              icon: MapPin,
              action: () => setActiveTab('LIVE_MAP')
            },
            {
              id: 'TAB_QUIZ',
              label: 'Kuis Mingguan & Leaderboard Kuis',
              group: 'Operasional',
              keywords: 'kuis quiz leaderboard nilai skor luckycat',
              icon: Trophy,
              action: () => setActiveTab('QUIZ')
            },
            ...(!isReadOnly && !isStrictViewOnly
              ? [{
                  id: 'TAB_ANALYTICS',
                  label: 'Executive Analytics',
                  group: 'Sistem',
                  keywords: 'analytics grafik statistik tren executive',
                  icon: TrendingUp,
                  action: () => setActiveTab('ANALYTICS')
                }]
              : []),
            ...(!isReadOnly
              ? [{
                  id: 'TAB_SETTINGS',
                  label: 'Pengaturan & Master Settings',
                  group: 'Sistem',
                  keywords: 'pengaturan settings master jam shift backup reset',
                  icon: Sliders,
                  action: () => setActiveTab('SETTINGS')
                }]
              : []),
            {
              id: 'ACTION_ANNOUNCEMENT',
              label: 'Pengumuman Staf',
              group: 'Aksi Cepat',
              keywords: 'pengumuman announcement broadcast push notif divisi',
              icon: Megaphone,
              action: () => { setAnnouncementInitialTab('LIST'); setAnnouncementsModalOpen(true); }
            },
            ...(onOpenLeaderboard
              ? [{
                  id: 'ACTION_LEADERBOARD',
                  label: 'Leaderboard Staf & Kebersihan Toilet',
                  group: 'Aksi Cepat',
                  hint: 'Ranking bulanan',
                  keywords: 'leaderboard ranking juara peringkat performa toilet bulanan',
                  icon: Trophy,
                  action: () => onOpenLeaderboard()
                }]
              : []),
            {
              id: 'ACTION_EXPORT',
              label: 'Export Excel / PDF Rekap',
              group: 'Aksi Cepat',
              keywords: 'export excel pdf download rekap gaji payroll',
              icon: FileSpreadsheet,
              action: () => handleOpenExportModal()
            },
            {
              id: 'ACTION_REFRESH',
              label: 'Refresh & Sinkron Data',
              group: 'Aksi Cepat',
              keywords: 'refresh sinkron sync reload data',
              icon: RefreshCw,
              action: () => handleGlobalRefresh()
            },
            {
              id: 'ACTION_THEME',
              label: rzTheme === 'dark' ? 'Ganti ke Light Mode' : 'Ganti ke Dark Mode',
              group: 'Aksi Cepat',
              keywords: 'tema theme light dark terang gelap mode',
              icon: rzTheme === 'dark' ? Sun : Moon,
              action: () => toggleRzTheme()
            },
            ...(onBackToKiosk
              ? [{
                  id: 'ACTION_KIOSK',
                  label: 'Kembali ke Staff Kiosk',
                  group: 'Aksi Cepat',
                  keywords: 'kembali kiosk staff portal home',
                  icon: Radio,
                  action: () => onBackToKiosk()
                }]
              : [])
          ]}
        />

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
        {visitedStaffId && (
          <Suspense fallback={null}>
            <StaffPublicProfileModal
              isOpen={Boolean(visitedStaffId)}
              staffId={visitedStaffId}
              isManager={true}
              onClose={() => setVisitedStaffId(null)}
            />
          </Suspense>
        )}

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

      {dutyDetailModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(10, 14, 22, 0.65)', backdropFilter: 'blur(4px)' }}
          onClick={() => setDutyDetailModal(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl p-4 space-y-3 shadow-2xl max-h-[82vh] flex flex-col"
            style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 pb-2" style={{ borderBottom: '1px solid var(--rz-border)' }}>
              <div>
                <h3 className="text-sm font-bold" style={{ color: 'var(--rz-ink)' }}>{dutyDetailModal.title}</h3>
                <p className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--rz-ink-muted)' }}>
                  {dutyDetailModal.realCount}/{dutyDetailModal.expCount} Hadir
                  {dutyDetailModal.absent.length > 0 ? ` · ${dutyDetailModal.absent.length} Belum Masuk` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDutyDetailModal(null)}
                className="p-1 rounded-lg cursor-pointer hover:opacity-75"
                style={{ color: 'var(--rz-ink-muted)' }}
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-3 pr-1">
              <div className="space-y-1.5">
                <div className="font-mono text-[10px] font-bold uppercase tracking-[0.06em]" style={{ color: 'var(--rz-brand)' }}>
                  Masuk / Bertugas ({dutyDetailModal.present.length})
                </div>
                {dutyDetailModal.present.length === 0 ? (
                  <p className="text-xs px-2.5 py-2 rounded-xl" style={{ background: 'var(--rz-surface-muted)', color: 'var(--rz-ink-muted)' }}>
                    Belum ada staf yang absen masuk.
                  </p>
                ) : dutyDetailModal.present.map((st, idx) => (
                  <div
                    key={`p-${st.id}-${idx}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs"
                    style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate" style={{ color: 'var(--rz-ink)' }}>{st.name}</div>
                      <div className="text-[10.5px]" style={{ color: 'var(--rz-ink-muted)' }}>
                        {st.division}{st.floor ? ` · ${st.floor}` : ''} · Masuk {st.checkinTime}
                      </div>
                    </div>
                    <span
                      className="text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0"
                      style={{ background: 'var(--rz-soft)', color: 'var(--rz-brand)' }}
                    >
                      {st.statusLabel}
                    </span>
                  </div>
                ))}
              </div>

              {dutyDetailModal.absent.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-[0.06em]" style={{ color: '#eb7663' }}>
                    Tidak Masuk / Ter-flag ({dutyDetailModal.absent.length})
                  </div>
                  {dutyDetailModal.absent.map((st, idx) => (
                    <div
                      key={`a-${st.id}-${idx}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs"
                      style={{ background: 'var(--rz-surface-muted)', border: '1px solid rgba(235, 118, 99, 0.5)' }}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate" style={{ color: '#eb7663' }}>{st.name}</div>
                        <div className="text-[10.5px]" style={{ color: 'var(--rz-ink-muted)' }}>
                          {st.division}{st.floor ? ` · ${st.floor}` : ''} · Jadwal {st.shiftLabel}
                        </div>
                      </div>
                      <span
                        className="text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0"
                        style={{ border: '1px solid rgba(235, 118, 99, 0.55)', color: '#eb7663' }}
                      >
                        Belum Masuk
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setDutyDetailModal(null)}
              className="w-full py-2 rounded-xl text-xs font-bold cursor-pointer"
              style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
            >
              Tutup
            </button>
          </div>
        </div>
      )}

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
