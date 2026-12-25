import React, { useState, useEffect, Suspense } from 'react';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import KioskLoginScreen from './KioskLoginScreen';
import KioskPortalFigmaV2, { isTestThemeStaff } from './KioskPortalFigmaV2';
import KioskPortalNordic from './KioskPortalNordic';
import KioskActionScreen from './KioskActionScreen';
import KioskCameraModal from './KioskCameraModal';
import StaffPortalLoader from '../Common/StaffPortalLoader';
const StaffPublicProfileModal = lazyWithRetry(() => import('./StaffPublicProfileModal'));
const ToiletScannerModal = lazyWithRetry(() => import('../ToiletChecklist/ToiletScannerModal'));
const ToiletChecklistForm = lazyWithRetry(() => import('../ToiletChecklist/ToiletChecklistForm'));
const StaffLeaveModal = lazyWithRetry(() => import('./StaffLeaveModal'));
const StaffAnnouncementModal = lazyWithRetry(() => import('./StaffAnnouncementModal'));
const MandatoryNotificationModal = lazyWithRetry(() => import('./MandatoryNotificationModal'));
const StaffPointNoticeModal = lazyWithRetry(() => import('./StaffPointNoticeModal'));
const StaffPointHistoryModal = lazyWithRetry(() => import('./StaffPointHistoryModal'));
const StaffAttendanceHistoryModal = lazyWithRetry(() => import('./StaffAttendanceHistoryModal'));
const StaffReportModal = lazyWithRetry(() => import('./StaffReportModal'));
const StaffQuizModal = lazyWithRetry(() => import('./StaffQuizModal'));
const StaffOvertimeModal = lazyWithRetry(() => import('./StaffOvertimeModal'));
const StaffRosterModal = lazyWithRetry(() => import('./StaffRosterModal'));
const StaffFloorPlanModal = lazyWithRetry(() => import('./StaffFloorPlanModal'));
const StaffShiftDetailsModal = lazyWithRetry(() => import('./StaffShiftDetailsModal'));
const StaffSopModal = lazyWithRetry(() => import('./StaffSopModal'));
const StaffKudosModal = lazyWithRetry(() => import('./StaffKudosModal'));
const StaffSuggestionModal = lazyWithRetry(() => import('./StaffSuggestionModal'));
const ShiftClearedModal = lazyWithRetry(() => import('./ShiftClearedModal'));
const TeamMomentsView = lazyWithRetry(() => import('./TeamMomentsView'));
const ChristmasGreetingModal = lazyWithRetry(() => import('../Common/ChristmasGreetingModal'));

function isChristmasGreetingActive(now = new Date()) {
  try {
    const ymd = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Makassar',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(now);
    return ymd === '2026-12-25' || ymd === '2026-12-26';
  } catch {
    return false;
  }
}
import { getNotificationPermission } from '../../utils/pushNotifications';
import { verifyStaffPin, getAnnouncements, acknowledgeAnnouncement, getLeaveRequests, getPoints, acknowledgeStaffPoint, subscribeRealtimeEvents, sendPresenceHeartbeat, getWeeklyQuiz, getStaffOvertimeLogs, getPortalgramUnreadCount, getMyFloorPlanStation, getRosterSwaps, isLuckyCatServer } from '../../utils/api';
import { getOperationalDateYMD } from '../../utils/time';
import { RESTROOM_LOCATIONS } from '../../utils/toiletService';
import { CheckCircle2 } from 'lucide-react';
import { showToast } from '../Common/Toast';

export default function StaffView({
  venueSettings,
  onOpenViewOnly,
  onOpenAdminAuth,
  onOpenLeaderboard
}) {
  // Navigation step in Shared Kiosk: 'LOGIN' | 'PORTAL' | 'ATTENDANCE'
  const [step, setStep] = useState('LOGIN');
  const [rosterModalOpen, setRosterModalOpen] = useState(false);
  const [floorPlanModalOpen, setFloorPlanModalOpen] = useState(false);
  const [shiftDetailsOpen, setShiftDetailsOpen] = useState(false);
  const [sopModalOpen, setSopModalOpen] = useState(false);
  const [myStation, setMyStation] = useState(null);
  const [kudosModalOpen, setKudosModalOpen] = useState(false);
  const [kudosTargetStaff, setKudosTargetStaff] = useState(null);
  const [portalMode, setPortalMode] = useState('ABSENSI'); // 'ABSENSI' | 'MOMENTS'
  const [visitedProfileId, setVisitedProfileId] = useState(null);
  const [portalgramUnread, setPortalgramUnread] = useState(0);
  const [rosterModalInitialTab, setRosterModalInitialTab] = useState('MY');
  const [showChristmasModal, setShowChristmasModal] = useState(false);

  // Staff & PIN state
  const [pin, setPin] = useState('');
  const [loggedInStaff, setLoggedInStaff] = useState(null);
  const [activeShift, setActiveShift] = useState(null);

  // Loading & error state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Attendance Camera modal state
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraActionType, setCameraActionType] = useState('checkin');
  const [confirmedShift, setConfirmedShift] = useState(null);
  const [shiftClearedData, setShiftClearedData] = useState(null);
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [leaveModalInitialCategory, setLeaveModalInitialCategory] = useState(null);

  // Notifications & Announcements state
  const [announcements, setAnnouncements] = useState([]);
  const [unreadAnnouncementsCount, setUnreadAnnouncementsCount] = useState(0);
  const [announcementModalOpen, setAnnouncementModalOpen] = useState(false);
  const [announcementInitialView, setAnnouncementInitialView] = useState('AUTO'); // 'AUTO' | 'LIST' | 'DETAIL'
  const [publicAnnouncements, setPublicAnnouncements] = useState([]);
  const [publicAnnouncementModalOpen, setPublicAnnouncementModalOpen] = useState(false);
  const [selectedPublicAnnouncement, setSelectedPublicAnnouncement] = useState(null);
  const [showNotificationPrompt, setShowNotificationPrompt] = useState(false);
  const [leaveUpdateCount, setLeaveUpdateCount] = useState(0);

  // Violation Points state
  const [pendingPoints, setPendingPoints] = useState([]);
  const [incomingPendingSwaps, setIncomingPendingSwaps] = useState([]);
  const [staffPointTotal, setStaffPointTotal] = useState(0);
  const [staffPointCycleLabel, setStaffPointCycleLabel] = useState('');
  const [pointNoticeModalOpen, setPointNoticeModalOpen] = useState(false);
  const [pointHistoryModalOpen, setPointHistoryModalOpen] = useState(false);
  const [attendanceHistoryModalOpen, setAttendanceHistoryModalOpen] = useState(false);
  const [attendanceHistoryInitialTab, setAttendanceHistoryInitialTab] = useState('LATE');

  // Whistleblower (Lapor) & Product Knowledge Quiz State
  const [staffReportModalOpen, setStaffReportModalOpen] = useState(false);
  const [staffQuizModalOpen, setStaffQuizModalOpen] = useState(false);
  const [reportSuccessAlert, setReportSuccessAlert] = useState(null);
  const [overtimeModalOpen, setOvertimeModalOpen] = useState(false);
  const [activeOvertime, setActiveOvertime] = useState(null);
  const [suggestionModalOpen, setSuggestionModalOpen] = useState(false);
  const [blockWarningModal, setBlockWarningModal] = useState(null);

  // Live Presence Heartbeat for active logged-in staff (direct WebSocket via Supabase Presence)
  useEffect(() => {
    if (!loggedInStaff) return;
    const sendBeat = () => {
      if (document.hidden) return; // Don't wake up network if tab is in background
      sendPresenceHeartbeat({
        id: loggedInStaff.id,
        name: loggedInStaff.name,
        role: loggedInStaff.role,
        venue: loggedInStaff.venue,
        type: 'STAFF'
      }).catch(() => {});
    };
    sendBeat();
    // 3-minute keepalive instead of 30s aggressive polling
    const interval = setInterval(sendBeat, 45000);
    return () => clearInterval(interval);
  }, [loggedInStaff]);

  // Toilet QR Scanner & Checklist state
  const [toiletScannerOpen, setToiletScannerOpen] = useState(false);
  const [toiletChecklistOpen, setToiletChecklistOpen] = useState(false);
  const [selectedToiletLocation, setSelectedToiletLocation] = useState(null);
  const [toiletSuccessAlert, setToiletSuccessAlert] = useState(null);
  const [directToiletLocation, setDirectToiletLocation] = useState(null);

  // Auto-detect direct scan QR token from URL parameters
  useEffect(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      let token = urlParams.get('toilet') || urlParams.get('scan') || urlParams.get('qr');
      if (!token && window.location.pathname.includes('/inspect/')) {
        token = window.location.pathname.split('/inspect/')[1].split('/')[0];
      }
      if (token) {
        const clean = token.trim().toUpperCase();
        const matched = RESTROOM_LOCATIONS.find(
          (l) => l.qr_token.toUpperCase() === clean || l.id.toUpperCase() === clean
        );
        if (matched) {
          setDirectToiletLocation(matched);
        }
      }
    } catch (e) {
      console.warn('URL token parse note:', e);
    }
  }, []);

  const [hasApprovedEarlyLeaveToday, setHasApprovedEarlyLeaveToday] = useState(false);

  // Load Staff Notifications (Leave updates, active announcements, and violation points)
  const loadStaffNotifications = async (staff) => {
    if (!staff?.id) return;
    try {
      const [annData, leaveData, pointsRes, otRes, swapsList] = await Promise.all([
        getAnnouncements({
          staffId: staff.id,
          staffUuid: staff.uuid || staff.id,
          staffLegacyCode: staff.legacy_code || '',
          staffName: staff.name || '',
          venue: staff.venue,
          division: staff.division || '',
          activeOnly: true
        }),
        getLeaveRequests({ staffId: staff.id }),
        getPoints({ staffId: staff.id, staffUuid: staff.uuid || '', cycleKey: 'CURRENT' }).catch(() => null),
        getStaffOvertimeLogs({
          staffId: staff.id,
          staffUuid: staff.uuid || '',
          legacyCode: staff.legacy_code || ''
        }).catch(() => null),
        getRosterSwaps().catch(() => [])
      ]);

      const myKeys = new Set(
        [staff.id, staff.uuid, staff.legacy_code]
          .filter(Boolean)
          .map((v) => String(v).trim())
      );
      const myNameLow = String(staff.name || '').trim().toLowerCase();
      const pendingSwapsForMe = (Array.isArray(swapsList) ? swapsList : []).filter((sw) => {
        if (sw?.status !== 'PENDING_PEER') return false;
        const tId = String(sw.targetStaffId || sw.target_staff_id || '').trim();
        const tUuid = String(sw.targetStaffUuid || sw.target_staff_uuid || '').trim();
        const tName = String(sw.targetStaffName || sw.target_staff_name || '').trim().toLowerCase();
        return (tId && myKeys.has(tId)) || (tUuid && myKeys.has(tUuid)) || (myNameLow && tName === myNameLow);
      });
      setIncomingPendingSwaps(pendingSwapsForMe);

      if (otRes) {
        setActiveOvertime(otRes.activeOvertime || null);
      }

      const annList = Array.isArray(annData) ? annData : (annData?.announcements || []);
      setAnnouncements(annList);
      const unreadAnns = annList.filter(a => !a.isRead);
      setUnreadAnnouncementsCount(unreadAnns.length);

      // Update violation points & pending mandatory acknowledgments
      if (pointsRes) {
        const nextPending = Array.isArray(pointsRes.pendingForStaff) ? pointsRes.pendingForStaff : [];
        setPendingPoints(nextPending);
        if (nextPending.length === 0) {
          setPointNoticeModalOpen(false);
        }
        setStaffPointTotal(Number(pointsRes.currentCycleTotalForStaff || 0));
        setStaffPointCycleLabel(pointsRes.currentCycle?.label || '');
      }

      // If there is any unread announcement, auto-open pop-up modal so staff sees it immediately!
      if (unreadAnns.length > 0) {
        setAnnouncementInitialView(unreadAnns.some(a => a.urgency === 'URGENT') ? 'DETAIL' : 'LIST');
        setAnnouncementModalOpen(true);
      }

      // Calculate leave updates
      const lastViewed = localStorage.getItem('last_viewed_leave_' + staff.id);
      const newUpdates = (leaveData || []).filter(r => {
        if (r.status === 'PENDING') return false;
        if (!lastViewed) return true;
        return new Date(r.updated_at || r.created_at) > new Date(lastViewed);
      });
      setLeaveUpdateCount(newUpdates.length);

      const todayOpYmd = getOperationalDateYMD();
      if (isLuckyCatServer(staff.venue, staff.division)) {
        getMyFloorPlanStation({ staffId: staff.id, staffName: staff.name, date: todayOpYmd })
          .then((res) => setMyStation(res?.primary || null))
          .catch(() => {});
      } else {
        setMyStation(null);
      }
      const earlyApproved = (leaveData || []).some(r => {
        if (r.status !== 'APPROVED') return false;
        const kind = r.leave_type || r.category || '';
        if (kind !== 'IZIN_PULANG_AWAL') return false;
        const startYmd = (r.start_date || '').slice(0, 10);
        const endYmd = (r.end_date || startYmd).slice(0, 10);
        if (!startYmd) return true;
        return startYmd <= todayOpYmd && todayOpYmd <= endYmd;
      });
      setHasApprovedEarlyLeaveToday(earlyApproved);
    } catch (e) {
      console.warn('Failed to load staff notifications:', e);
    }
  };

  // Load public announcements for kiosk login screen banner
  const loadPublicAnnouncements = async () => {
    try {
      const data = await getAnnouncements({ activeOnly: true });
      const list = Array.isArray(data) ? data : (data?.announcements || []);
      setPublicAnnouncements(list);
    } catch (e) {
      console.warn('Failed to load public announcements:', e);
    }
  };

  useEffect(() => {
    loadPublicAnnouncements();
  }, []);

  useEffect(() => {
    const useFigmaDark = step === 'LOGIN' || step === 'PORTAL';
    document.body.classList.toggle('figma-dark-portal', useFigmaDark);
    return () => {
      document.body.classList.remove('figma-dark-portal');
    };
  }, [step, portalMode, loggedInStaff]);

  useEffect(() => {
    if (loggedInStaff) {
      loadStaffNotifications(loggedInStaff);
    }
  }, [loggedInStaff]);

  // Realtime subscription for announcements, leave requests, and points
  useEffect(() => {
    const unsubscribe = subscribeRealtimeEvents((eventType) => {
      if (eventType === 'ANNOUNCEMENT_UPDATE') {
        loadPublicAnnouncements();
      }
      if (eventType === 'ROSTER_SWAP_UPDATE' && loggedInStaff?.id) {
        loadStaffNotifications(loggedInStaff);
      }
      if ((eventType === 'ANNOUNCEMENT_UPDATE' || eventType === 'ANNOUNCEMENT_READ' || eventType === 'LEAVE_UPDATE' || eventType === 'POINT_UPDATE' || eventType === 'DIRECT_MESSAGE_UPDATE' || eventType === 'OVERTIME_UPDATE') && loggedInStaff) {
        loadStaffNotifications(loggedInStaff);
      }
    });
    return () => unsubscribe();
  }, [loggedInStaff]);

  const handleAcknowledgePoint = async (pointId) => {
    if (!loggedInStaff) return;
    try {
      await acknowledgeStaffPoint(pointId, {
        staffId: loggedInStaff.id,
        staffUuid: loggedInStaff.uuid || '',
        staffName: loggedInStaff.name,
        agreedTerms: true
      });
    } catch (e) {
      showToast(e?.message || 'Gagal mencatat persetujuan poin. Silakan coba lagi.', 'error');
    }
    try {
      await loadStaffNotifications(loggedInStaff);
    } catch {}
  };

  const handleAcknowledgeAnnouncement = async (announcementId) => {
    if (!loggedInStaff) return;
    setAnnouncements((prev) =>
      (prev || []).map((a) =>
        String(a.id) === String(announcementId) ? { ...a, isRead: true, readAt: new Date().toISOString() } : a
      )
    );
    setUnreadAnnouncementsCount((prev) => Math.max(0, prev - 1));

    try {
      await acknowledgeAnnouncement(announcementId, {
        staffId: loggedInStaff.legacy_code || loggedInStaff.id,
        staffUuid: loggedInStaff.uuid || loggedInStaff.id,
        staffName: loggedInStaff.name,
        venue: loggedInStaff.venue,
        division: loggedInStaff.division
      });
    } catch (e) {
      console.warn('acknowledgeAnnouncement error:', e);
      showToast(e?.message || 'Gagal mencatat konfirmasi pengumuman. Silakan coba lagi.', 'error');
    }
    try {
      await loadStaffNotifications(loggedInStaff);
    } catch {}
  };

  // Handle PIN submission on Screen 1
  const handleLogin = async (overridePin) => {
    const pinToVerify = (overridePin || pin).trim();
    if (!pinToVerify || pinToVerify.length < 4) return;
    setLoading(true);
    setError(null);

    try {
      const data = await verifyStaffPin({
        pin: pinToVerify
      });

      setLoggedInStaff(data.staff);
      setActiveShift(data.activeShift);
      if (data.staff?.activeBlock?.message) {
        setBlockWarningModal(data.staff.activeBlock);
      } else {
        setBlockWarningModal(null);
      }
      try {
        sessionStorage.setItem('staff_pin', pinToVerify);
      } catch {}

      // Check Mandatory Notification Permission
      const perm = getNotificationPermission();
      if (perm !== 'unsupported' && perm !== 'granted') {
        setShowNotificationPrompt(true);
        // Do not proceed to PORTAL yet, wait for mandatory permission!
        return;
      }

      // If staff arrived via a direct QR scan link, open that restroom checklist immediately!
      if (directToiletLocation) {
        setSelectedToiletLocation(directToiletLocation);
        setToiletChecklistOpen(true);
      }
      setStep('PORTAL');

      if (isChristmasGreetingActive()) {
        try {
          const staffKey = String(data.staff?.id || data.staff?.uuid || data.staff?.legacy_code || 'staff');
          const seenKey = `xmas_2026_seen_${staffKey}`;
          if (sessionStorage.getItem(seenKey) !== '1') {
            setShowChristmasModal(true);
          }
        } catch {}
      }

      // Load lightweight Portalgram unread badge count
      try {
        const sKey = data.staff?.id || data.staff?.uuid || '';
        const lastSeen = Number(window.localStorage?.getItem(`portalgram_last_seen_${sKey}`) || '0');
        getPortalgramUnreadCount({ staffId: sKey, sinceMs: lastSeen })
          .then((r) => setPortalgramUnread(Number(r?.unreadCount || 0)))
          .catch(() => {});
      } catch {}

    } catch (err) {
      setError(err.message || 'PIN tidak terdaftar. Periksa kembali PIN Anda.');
      setPin('');
      try {
        sessionStorage.removeItem('staff_pin');
      } catch {}
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let storedPin = '';
    try {
      storedPin = sessionStorage.getItem('staff_pin') || '';
    } catch {}
    if (storedPin && storedPin.length >= 4) {
      handleLogin(storedPin);
    }
  }, []);

  const handleTriggerCamera = async (type, shift) => {
    setCameraActionType(type);
    setConfirmedShift(shift || null);
    setCameraModalOpen(true);
  };

  const handleQuizCompleted = () => {
    setStaffQuizModalOpen(false);
  };

  // Reset to initial login screen for next staff
  const handleResetToLogin = () => {
    try {
      sessionStorage.removeItem('staff_pin');
    } catch {}
    setCameraModalOpen(false);
    setToiletScannerOpen(false);
    setToiletChecklistOpen(false);
    setSelectedToiletLocation(null);
    setShowNotificationPrompt(false);
    setAnnouncementInitialView('AUTO');
    setStep('LOGIN');
    setPortalMode('ABSENSI');
    setKudosTargetStaff(null);
    setVisitedProfileId(null);
    setLoggedInStaff(null);
    setPin('');
    setActiveShift(null);
    setError(null);
    setConfirmedShift(null);
    setToiletSuccessAlert(null);
    setPendingPoints([]);
    setIncomingPendingSwaps([]);
    setStaffPointTotal(0);
    setStaffPointCycleLabel('');
    setOvertimeModalOpen(false);
    setActiveOvertime(null);
    setPointNoticeModalOpen(false);
    setPointHistoryModalOpen(false);
    setHasApprovedEarlyLeaveToday(false);
  };

  return (
    <div className={step === 'PORTAL' ? "w-full" : "w-full max-w-6xl mx-auto px-4 sm:px-6 py-4"}>
      {/* Toast Notification for Toilet Submission Success */}
      {toiletSuccessAlert && (
        <div className="mb-3 max-w-md mx-auto bg-emerald-950/90 border border-emerald-500/50 text-emerald-200 p-3.5 rounded-2xl flex items-center justify-between shadow-md animate-fade-in">
          <div className="flex items-center space-x-2.5 min-w-0">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span className="text-xs sm:text-sm font-bold leading-snug">{toiletSuccessAlert}</span>
          </div>
          <button
            onClick={() => setToiletSuccessAlert(null)}
            className="text-xs font-bold text-emerald-400 hover:text-white ml-3 shrink-0 cursor-pointer p-1"
          >
            ✕
          </button>
        </div>
      )}

      {/* STEP 1: LOGIN */}
      {step === 'LOGIN' && (
        <KioskLoginScreen
          pin={pin}
          setPin={(val) => {
            setPin(val);
            if (error) setError(null);
          }}
          onLogin={handleLogin}
          onOpenAdminAuth={onOpenAdminAuth}
          onOpenLeaderboard={onOpenLeaderboard}
          loading={loading}
          error={error}
          directToiletLocation={directToiletLocation}
          publicAnnouncements={publicAnnouncements}
          onOpenAnnouncement={(ann) => {
            setSelectedPublicAnnouncement(ann);
            setPublicAnnouncementModalOpen(true);
          }}
        />
      )}

      {/* STEP 2: ONE-GATE PORTAL (Isolated Tabs: Portal Absensi | Team Moments Social Feed) */}
      {step === 'PORTAL' && loggedInStaff && (
        <div className="w-full">
          {/* Isolated Top Segmented Switcher */}
          <div className="sp-mode-bar sticky top-0 z-30 py-2.5 px-3 flex justify-center bg-[#121212]/95 backdrop-blur-md border-b border-[#292929]">
            <div className="sp-mode-pill inline-flex items-center p-1 rounded-full bg-[#1E1E1E] border border-[#292929]">
              <button
                type="button"
                onClick={() => setPortalMode('ABSENSI')}
                className={`sp-mode-btn px-4 py-1.5 rounded-full text-xs transition-all cursor-pointer ${
                  portalMode === 'ABSENSI'
                    ? 'is-active bg-[#D4AF37] text-[#121212] font-bold shadow-sm'
                    : 'text-[#A9A7A0] hover:text-[#F6F5F2] font-semibold'
                }`}
              >
                Portal Absensi
              </button>
              <button
                type="button"
                onClick={() => {
                  setPortalMode('MOMENTS');
                  setPortalgramUnread(0);
                  try {
                    const sKey = loggedInStaff?.id || loggedInStaff?.uuid || '';
                    if (sKey) window.localStorage?.setItem(`portalgram_last_seen_${sKey}`, String(Date.now()));
                  } catch {}
                }}
                className={`sp-mode-btn px-4 py-1.5 rounded-full text-xs transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  portalMode === 'MOMENTS'
                    ? 'is-active bg-[#D4AF37] text-[#121212] font-bold shadow-sm'
                    : 'text-[#A9A7A0] hover:text-[#F6F5F2] font-semibold'
                }`}
              >
                <span>Portalgram</span>
                {portalgramUnread > 0 && portalMode !== 'MOMENTS' && (
                  <span className="sp-mode-badge inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-semibold">
                    <span>{portalgramUnread}</span>
                  </span>
                )}
              </button>
            </div>
          </div>

          {portalMode === 'MOMENTS' ? (
            <Suspense fallback={<StaffPortalLoader label="Memuat Portalgram..." />}>
              <TeamMomentsView
                staff={loggedInStaff}
                onGiveStar={(target) => {
                  setKudosTargetStaff(target);
                  setKudosModalOpen(true);
                }}
                onVisitProfile={(id) => setVisitedProfileId(id)}
              />
            </Suspense>
          ) : String(loggedInStaff?.name || '').trim().toLowerCase() === 'testt' ? (
            <KioskPortalNordic
              staff={loggedInStaff}
              activeShift={activeShift}
              hasApprovedEarlyLeaveToday={hasApprovedEarlyLeaveToday}
              onSelectToilet={() => setToiletScannerOpen(true)}
              onOpenLeaderboard={onOpenLeaderboard}
              onOpenStaffLeaveModal={() => {
                setLeaveModalInitialCategory(null);
                setLeaveModalOpen(true);
              }}
              onOpenRosterModal={(initTab = 'MY') => {
                setRosterModalInitialTab(initTab);
                setRosterModalOpen(true);
              }}
              onOpenFloorPlan={() => setFloorPlanModalOpen(true)}
              onOpenShiftDetails={() => setShiftDetailsOpen(true)}
              onOpenSopModal={() => setSopModalOpen(true)}
              myStation={myStation}
              onTriggerCamera={handleTriggerCamera}
              onLogout={handleResetToLogin}
              leaveUpdateCount={leaveUpdateCount}
              announcements={announcements}
              unreadAnnouncementsCount={unreadAnnouncementsCount}
              onOpenAnnouncements={() => {
                setAnnouncementInitialView('LIST');
                setAnnouncementModalOpen(true);
              }}
              pointTotal={staffPointTotal}
              pendingPointsCount={pendingPoints.length}
              pendingPeerSwaps={incomingPendingSwaps}
              onOpenPointHistory={() => setPointHistoryModalOpen(true)}
              onOpenPendingPoints={() => setPointNoticeModalOpen(true)}
              onOpenAttendanceHistory={(tab) => {
                setAttendanceHistoryInitialTab(tab || 'LATE');
                setAttendanceHistoryModalOpen(true);
              }}
              onOpenStaffReportModal={() => setStaffReportModalOpen(true)}
              onOpenStaffQuizModal={() => setStaffQuizModalOpen(true)}
              activeOvertime={activeOvertime}
              onOpenOvertimeModal={() => setOvertimeModalOpen(true)}
              onOpenKudosModal={() => {
                setKudosTargetStaff(null);
                setKudosModalOpen(true);
              }}
              onOpenSuggestionModal={() => setSuggestionModalOpen(true)}
            />
          ) : (
            <KioskPortalFigmaV2
              staff={loggedInStaff}
              activeShift={activeShift}
              hasApprovedEarlyLeaveToday={hasApprovedEarlyLeaveToday}
              onSelectToilet={() => setToiletScannerOpen(true)}
              onOpenLeaderboard={onOpenLeaderboard}
              onOpenStaffLeaveModal={() => {
                setLeaveModalInitialCategory(null);
                setLeaveModalOpen(true);
              }}
              onOpenRosterModal={(initTab = 'MY') => {
                setRosterModalInitialTab(initTab);
                setRosterModalOpen(true);
              }}
              onOpenFloorPlan={() => setFloorPlanModalOpen(true)}
              onOpenShiftDetails={() => setShiftDetailsOpen(true)}
              onOpenSopModal={() => setSopModalOpen(true)}
              myStation={myStation}
              onTriggerCamera={handleTriggerCamera}
              onLogout={handleResetToLogin}
              leaveUpdateCount={leaveUpdateCount}
              announcements={announcements}
              unreadAnnouncementsCount={unreadAnnouncementsCount}
              onOpenAnnouncements={() => {
                setAnnouncementInitialView('LIST');
                setAnnouncementModalOpen(true);
              }}
              pointTotal={staffPointTotal}
              pendingPointsCount={pendingPoints.length}
              pendingPeerSwaps={incomingPendingSwaps}
              onOpenPointHistory={() => setPointHistoryModalOpen(true)}
              onOpenPendingPoints={() => setPointNoticeModalOpen(true)}
              onOpenAttendanceHistory={(tab) => {
                setAttendanceHistoryInitialTab(tab || 'LATE');
                setAttendanceHistoryModalOpen(true);
              }}
              onOpenStaffReportModal={() => setStaffReportModalOpen(true)}
              onOpenStaffQuizModal={() => setStaffQuizModalOpen(true)}
              activeOvertime={activeOvertime}
              onOpenOvertimeModal={() => setOvertimeModalOpen(true)}
              onOpenKudosModal={() => {
                setKudosTargetStaff(null);
                setKudosModalOpen(true);
              }}
              onOpenSuggestionModal={() => setSuggestionModalOpen(true)}
              onProfilePhotoUpdated={(url) =>
                setLoggedInStaff((prev) => (prev ? { ...prev, profile_photo_url: url } : prev))
              }
            />
          )}
        </div>
      )}

      {/* STEP 3: ATTENDANCE ACTIONS (Check-In / Break / Check-Out) */}
      {step === 'ATTENDANCE' && loggedInStaff && (
        <KioskActionScreen
          staff={loggedInStaff}
          activeShift={activeShift}
          hasApprovedEarlyLeave={hasApprovedEarlyLeaveToday}
          onTriggerCamera={handleTriggerCamera}
          onOpenEarlyDeparture={() => {
            setLeaveModalInitialCategory('IZIN_PULANG_AWAL');
            setLeaveModalOpen(true);
          }}
          onLogout={handleResetToLogin}
          onBackToPortal={() => setStep('PORTAL')}
        />
      )}

      {/* Attendance Camera Modal (Selfie + Watermark + Geofence) */}
      {cameraModalOpen && loggedInStaff && (
        <KioskCameraModal
          staff={loggedInStaff}
          activeShift={activeShift}
          actionType={cameraActionType}
          confirmedShift={confirmedShift}
          venueSettings={venueSettings}
          onCompleteAndAutoLogout={handleResetToLogin}
          onCheckoutCompleted={(completedShift) => {
            setCameraModalOpen(false);
            setShiftClearedData(completedShift);
          }}
          onClose={() => setCameraModalOpen(false)}
        />
      )}

      <Suspense fallback={null}>
      {/* Shift Cleared Confetti Celebration Modal */}
      {shiftClearedData && (
        <ShiftClearedModal
          shift={shiftClearedData}
          streak={shiftClearedData.streak || loggedInStaff?.streak || 0}
          durationMinutes={shiftClearedData.duration_minutes || 0}
          onClose={() => {
            setShiftClearedData(null);
            handleResetToLogin();
          }}
        />
      )}

      {/* Toilet QR Scanner Modal */}
      {toiletScannerOpen && (
        <Suspense fallback={null}>
          <ToiletScannerModal
            isOpen={toiletScannerOpen}
            onClose={() => setToiletScannerOpen(false)}
            onLocationSelected={(location) => {
              setToiletScannerOpen(false);
              setSelectedToiletLocation(location);
              setToiletChecklistOpen(true);
            }}
          />
        </Suspense>
      )}

      {/* Toilet Hygiene Checklist Form */}
      {toiletChecklistOpen && selectedToiletLocation && loggedInStaff && (
        <ToiletChecklistForm
          location={selectedToiletLocation}
          staff={loggedInStaff}
          onClose={() => {
            setToiletChecklistOpen(false);
            setSelectedToiletLocation(null);
          }}
          onSuccess={() => {
            setToiletChecklistOpen(false);
            setSelectedToiletLocation(null);
            setToiletSuccessAlert(`Checklist kebersihan toilet ${selectedToiletLocation.name} berhasil disimpan!`);
            setTimeout(() => {
              setToiletSuccessAlert(null);
            }, 6000);
          }}
        />
      )}

      {/* Staff Personal Leave & Permission Requests Modal (Locked per Staff) */}
      {leaveModalOpen && loggedInStaff && (
        <StaffLeaveModal
          isOpen={leaveModalOpen}
          onClose={() => setLeaveModalOpen(false)}
          staff={loggedInStaff}
          activeShift={activeShift}
          initialCategory={leaveModalInitialCategory}
          onRefreshShifts={() => handleLogin(pin)}
          onMarkViewed={() => setLeaveUpdateCount(0)}
        />
      )}

      {/* Staff Roster & Captain Mobile Roster Modal */}
      {rosterModalOpen && loggedInStaff && (
        <StaffRosterModal
          isOpen={rosterModalOpen}
          onClose={() => {
            setRosterModalOpen(false);
            if (loggedInStaff?.id) loadStaffNotifications(loggedInStaff);
          }}
          staff={loggedInStaff}
          initialTab={rosterModalInitialTab}
        />
      )}

      {floorPlanModalOpen && loggedInStaff && (
        <StaffFloorPlanModal
          isOpen={floorPlanModalOpen}
          onClose={() => setFloorPlanModalOpen(false)}
          staff={loggedInStaff}
          isCaptain={Boolean(loggedInStaff.is_captain)}
          initialFloor={myStation?.floor || (String(loggedInStaff.location || '').includes('1') ? 'lt1' : 'lt3')}
          initialShift={myStation?.shift || 'night'}
        />
      )}

      {shiftDetailsOpen && loggedInStaff && (
        <StaffShiftDetailsModal
          isOpen={shiftDetailsOpen}
          onClose={() => setShiftDetailsOpen(false)}
          staff={loggedInStaff}
        />
      )}

      {sopModalOpen && loggedInStaff && (
        <StaffSopModal
          isOpen={sopModalOpen}
          onClose={() => setSopModalOpen(false)}
          staff={loggedInStaff}
        />
      )}

      {/* Mandatory Push Notification Permission Modal */}
      {showNotificationPrompt && loggedInStaff && (
        <MandatoryNotificationModal
          staff={loggedInStaff}
          onSuccess={() => {
            setShowNotificationPrompt(false);
            if (directToiletLocation) {
              setSelectedToiletLocation(directToiletLocation);
              setToiletChecklistOpen(true);
            }
            setStep('PORTAL');

      if (isChristmasGreetingActive()) {
        try {
          const staffKey = String(data.staff?.id || data.staff?.uuid || data.staff?.legacy_code || 'staff');
          const seenKey = `xmas_2026_seen_${staffKey}`;
          if (sessionStorage.getItem(seenKey) !== '1') {
            setShowChristmasModal(true);
          }
        } catch {}
      }
          }}
          onLogout={handleResetToLogin}
        />
      )}

      {/* Official Management Announcement Modal */}
      {announcementModalOpen && loggedInStaff && (
        <StaffAnnouncementModal
          isOpen={announcementModalOpen}
          onClose={() => setAnnouncementModalOpen(false)}
          announcements={announcements}
          staff={loggedInStaff}
          initialView={announcementInitialView}
          onAcknowledge={handleAcknowledgeAnnouncement}
        />
      )}

      {/* Public Announcement Modal for Login Screen */}
      {publicAnnouncementModalOpen && (
        <StaffAnnouncementModal
          isOpen={publicAnnouncementModalOpen}
          onClose={() => setPublicAnnouncementModalOpen(false)}
          announcements={
            selectedPublicAnnouncement
              ? [selectedPublicAnnouncement, ...publicAnnouncements.filter((a) => a.id !== selectedPublicAnnouncement.id)]
              : publicAnnouncements
          }
          staff={null}
          initialView={selectedPublicAnnouncement ? 'DETAIL' : 'LIST'}
          isPublicView={true}
        />
      )}

      {/* Staff Attendance Block Warning Modal */}
      {blockWarningModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="bg-white border-2 border-rose-300 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 text-center">
            <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-600 mx-auto flex items-center justify-center text-2xl font-black">
              !
            </div>
            <h3 className="text-lg font-black text-rose-900">Akses Absen Diblokir</h3>
            <p className="text-xs sm:text-sm text-[#3F3F3A] font-semibold leading-relaxed bg-rose-50 border border-rose-200 rounded-2xl p-4 text-left">
              {blockWarningModal.message}
            </p>
            <button
              type="button"
              onClick={() => setBlockWarningModal(null)}
              className="w-full py-3 rounded-xl bg-[#18181B] hover:bg-[#27272A] text-white text-xs sm:text-sm font-black cursor-pointer transition"
            >
              Mengerti, Lanjutkan ke Portal
            </button>
          </div>
        </div>
      )}

      {/* Violation Point Detail & Acknowledge Modal (Opened when staff clicks notification badge) */}
      {step === 'PORTAL' && loggedInStaff && pointNoticeModalOpen && pendingPoints.length > 0 && (
        <StaffPointNoticeModal
          isOpen={pointNoticeModalOpen}
          onClose={() => setPointNoticeModalOpen(false)}
          pendingPoints={pendingPoints}
          staff={loggedInStaff}
          onAcknowledge={handleAcknowledgePoint}
        />
      )}

      {/* Staff Personal Point History Modal */}
      {pointHistoryModalOpen && loggedInStaff && (
        <StaffPointHistoryModal
          isOpen={pointHistoryModalOpen}
          onClose={() => setPointHistoryModalOpen(false)}
          staff={loggedInStaff}
          onOpenNoticeModal={() => setPointNoticeModalOpen(true)}
        />
      )}

      {/* Staff Personal Attendance & Absence History Modal */}
      {attendanceHistoryModalOpen && loggedInStaff && (
        <StaffAttendanceHistoryModal
          isOpen={attendanceHistoryModalOpen}
          onClose={() => setAttendanceHistoryModalOpen(false)}
          staff={loggedInStaff}
          initialTab={attendanceHistoryInitialTab}
        />
      )}

      {/* Staff Whistleblower Report Modal (LAPOR) */}
      {staffReportModalOpen && loggedInStaff && (
        <StaffReportModal
          staff={loggedInStaff}
          isOpen={staffReportModalOpen}
          onClose={() => setStaffReportModalOpen(false)}
          onSuccess={() => {
            setReportSuccessAlert('Laporan rahasia berhasil terkirim langsung ke manajer.');
            setTimeout(() => setReportSuccessAlert(null), 6000);
          }}
        />
      )}

      {/* Mandatory Weekly Product Knowledge Quiz Modal */}
      {staffQuizModalOpen && loggedInStaff && (
        <StaffQuizModal
          staff={loggedInStaff}
          isOpen={staffQuizModalOpen}
          onClose={() => setStaffQuizModalOpen(false)}
          onQuizCompleted={handleQuizCompleted}
        />
      )}

      {/* Staff Overtime (Lembur) Modal */}
      {overtimeModalOpen && loggedInStaff && (
        <StaffOvertimeModal
          isOpen={overtimeModalOpen}
          onClose={() => setOvertimeModalOpen(false)}
          staff={loggedInStaff}
          onOvertimeUpdated={(nextActive) => setActiveOvertime(nextActive)}
        />
      )}

      {/* Peer Kudos / Bintang Apresiasi Modal */}
      {kudosModalOpen && loggedInStaff && (
        <StaffKudosModal
          staff={loggedInStaff}
          targetStaff={kudosTargetStaff}
          onClose={() => {
            setKudosModalOpen(false);
            setKudosTargetStaff(null);
          }}
        />
      )}

      {/* Staff Suggestions & Ideas Modal */}
      {suggestionModalOpen && loggedInStaff && (
        <StaffSuggestionModal
          isOpen={suggestionModalOpen}
          onClose={() => setSuggestionModalOpen(false)}
          staff={loggedInStaff}
        />
      )}

      {/* Colleague Public Profile Modal from Team Moments */}
      {visitedProfileId && (
        <StaffPublicProfileModal
          isOpen={Boolean(visitedProfileId)}
          staffId={visitedProfileId}
          visitorStaff={loggedInStaff}
          onClose={() => setVisitedProfileId(null)}
          onGiveStar={(target) => {
            setVisitedProfileId(null);
            setKudosTargetStaff(target);
            setKudosModalOpen(true);
          }}
        />
      )}

      {showChristmasModal && loggedInStaff && (
        <ChristmasGreetingModal
          isOpen={showChristmasModal}
          onClose={() => {
            try {
              const staffKey = String(loggedInStaff?.id || loggedInStaff?.uuid || loggedInStaff?.legacy_code || 'staff');
              sessionStorage.setItem(`xmas_2026_seen_${staffKey}`, '1');
            } catch {}
            setShowChristmasModal(false);
          }}
        />
      )}
      </Suspense>
    </div>
  );
}
