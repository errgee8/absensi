import React, { useState, useEffect, Suspense } from 'react';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import KioskLoginScreen from './KioskLoginScreen';
import KioskPortalScreen from './KioskPortalScreen';
import KioskActionScreen from './KioskActionScreen';
import KioskCameraModal from './KioskCameraModal';
import StaffPortalLoader from '../Common/StaffPortalLoader';
import StaffPublicProfileModal from './StaffPublicProfileModal';
import ToiletScannerModal from '../ToiletChecklist/ToiletScannerModal';
import ToiletChecklistForm from '../ToiletChecklist/ToiletChecklistForm';
import StaffLeaveModal from './StaffLeaveModal';
import StaffAnnouncementModal from './StaffAnnouncementModal';
import MandatoryNotificationModal from './MandatoryNotificationModal';
import StaffPointNoticeModal from './StaffPointNoticeModal';
import StaffPointHistoryModal from './StaffPointHistoryModal';
import StaffAttendanceHistoryModal from './StaffAttendanceHistoryModal';
import FaceRegistrationModal from './FaceRegistrationModal';
import StaffReportModal from './StaffReportModal';
import StaffQuizModal from './StaffQuizModal';
import StaffDirectMessageModal from './StaffDirectMessageModal';
import StaffOvertimeModal from './StaffOvertimeModal';
import StaffRosterModal from './StaffRosterModal';
import StaffKudosModal from './StaffKudosModal';
import StaffSuggestionModal from './StaffSuggestionModal';
import ShiftClearedModal from './ShiftClearedModal';
const TeamMomentsView = lazyWithRetry(() => import('./TeamMomentsView'));
import { getNotificationPermission } from '../../utils/pushNotifications';
import { verifyStaffPin, getAnnouncements, acknowledgeAnnouncement, getLeaveRequests, getPoints, acknowledgeStaffPoint, subscribeRealtimeEvents, sendPresenceHeartbeat, getWeeklyQuiz, getStaffDirectMessages, markStaffDirectMessagesRead, getStaffOvertimeLogs, getPortalgramUnreadCount } from '../../utils/api';
import { getOperationalDateYMD } from '../../utils/time';
import { RESTROOM_LOCATIONS } from '../../utils/toiletService';
import { CheckCircle2 } from 'lucide-react';

export default function StaffView({
  venueSettings,
  onOpenViewOnly,
  onOpenAdminAuth,
  onOpenLeaderboard
}) {
  // Navigation step in Shared Kiosk: 'LOGIN' | 'PORTAL' | 'ATTENDANCE'
  const [step, setStep] = useState('LOGIN');
  const [rosterModalOpen, setRosterModalOpen] = useState(false);
  const [kudosModalOpen, setKudosModalOpen] = useState(false);
  const [kudosTargetStaff, setKudosTargetStaff] = useState(null);
  const [portalMode, setPortalMode] = useState('ABSENSI'); // 'ABSENSI' | 'MOMENTS'
  const [visitedProfileId, setVisitedProfileId] = useState(null);
  const [portalgramUnread, setPortalgramUnread] = useState(0);
  const [rosterModalInitialTab, setRosterModalInitialTab] = useState('MY');

  // Staff & PIN state
  const [pin, setPin] = useState('');
  const [loggedInStaff, setLoggedInStaff] = useState(null);
  const [activeShift, setActiveShift] = useState(null);

  // Loading & error state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Attendance Camera & Face Registration modal state
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [faceRegistrationModalOpen, setFaceRegistrationModalOpen] = useState(false);
  const [faceSuccessAlert, setFaceSuccessAlert] = useState(null);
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
  const [directMessages, setDirectMessages] = useState([]);
  const [directMessageModalOpen, setDirectMessageModalOpen] = useState(false);
  const [overtimeModalOpen, setOvertimeModalOpen] = useState(false);
  const [activeOvertime, setActiveOvertime] = useState(null);
  const [suggestionModalOpen, setSuggestionModalOpen] = useState(false);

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
    const interval = setInterval(sendBeat, 180000);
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
      const [annData, leaveData, pointsRes, dmRes, otRes] = await Promise.all([
        getAnnouncements({
          staffId: staff.id,
          staffUuid: staff.uuid || staff.id,
          staffLegacyCode: staff.legacy_code || '',
          staffName: staff.name || '',
          venue: staff.venue,
          activeOnly: true
        }),
        getLeaveRequests({ staffId: staff.id }),
        getPoints({ staffId: staff.id, staffUuid: staff.uuid || '', cycleKey: 'CURRENT' }).catch(() => null),
        getStaffDirectMessages({
          staffId: staff.id,
          staffUuid: staff.uuid || '',
          legacyCode: staff.legacy_code || ''
        }).catch(() => null),
        getStaffOvertimeLogs({
          staffId: staff.id,
          staffUuid: staff.uuid || '',
          legacyCode: staff.legacy_code || ''
        }).catch(() => null)
      ]);

      if (dmRes && Array.isArray(dmRes.messages)) {
        setDirectMessages(dmRes.messages);
        if (dmRes.messages.some((m) => !m.read_at)) {
          setDirectMessageModalOpen(true);
        }
      }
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
      if ((eventType === 'ANNOUNCEMENT_UPDATE' || eventType === 'ANNOUNCEMENT_READ' || eventType === 'LEAVE_UPDATE' || eventType === 'POINT_UPDATE' || eventType === 'DIRECT_MESSAGE_UPDATE' || eventType === 'OVERTIME_UPDATE') && loggedInStaff) {
        loadStaffNotifications(loggedInStaff);
      }
    });
    return () => unsubscribe();
  }, [loggedInStaff]);

  const handleAcknowledgePoint = async (pointId) => {
    if (!loggedInStaff) return;
    await acknowledgeStaffPoint(pointId, {
      staffId: loggedInStaff.id,
      staffUuid: loggedInStaff.uuid || '',
      staffName: loggedInStaff.name,
      agreedTerms: true
    });
    await loadStaffNotifications(loggedInStaff);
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
    }
    await loadStaffNotifications(loggedInStaff);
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
      const initialDms = Array.isArray(data.directMessages)
        ? data.directMessages
        : (Array.isArray(data.staff?.directMessages) ? data.staff.directMessages : []);
      setDirectMessages(initialDms);
      if (initialDms.some((m) => !m.read_at)) {
        setDirectMessageModalOpen(true);
      }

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

      // Load lightweight Portalgram unread badge count
      try {
        const sKey = data.staff?.id || data.staff?.uuid || '';
        const lastSeen = Number(window.localStorage?.getItem(`portalgram_last_seen_${sKey}`) || '0');
        getPortalgramUnreadCount({ staffId: sKey, sinceMs: lastSeen })
          .then((r) => setPortalgramUnread(Number(r?.unreadCount || 0)))
          .catch(() => {});
      } catch {}

      // Check if staff has NEVER registered official face biometrics (separated from profile photos)
      const hasAnyFaceRef = Boolean(
        data.staff?.face_biometrics_registered ||
        data.staff?.biometric_photo_url ||
        data.staff?.profile_photo_url ||
        (data.staff?.id && typeof window !== 'undefined' && window.localStorage?.getItem(`staff_face_registered_${data.staff.id}`) === 'true') ||
        (data.staff?.uuid && typeof window !== 'undefined' && window.localStorage?.getItem(`staff_face_registered_${data.staff.uuid}`) === 'true') ||
        (data.staff?.name && typeof window !== 'undefined' && window.localStorage?.getItem(`staff_face_registered_${data.staff.name.toLowerCase().trim()}`) === 'true')
      );
      if (!hasAnyFaceRef) {
        setFaceRegistrationModalOpen(true);
      }
    } catch (err) {
      setError(err.message || 'PIN tidak terdaftar. Periksa kembali PIN Anda.');
      setPin('');
    } finally {
      setLoading(false);
    }
  };

  const handleTriggerCamera = async (type, shift) => {
    // If staff hasn't registered official face biometrics yet, require face registration first!
    const hasBiometric = Boolean(
      loggedInStaff?.face_biometrics_registered ||
      loggedInStaff?.biometric_photo_url ||
      loggedInStaff?.profile_photo_url ||
      (loggedInStaff?.id && typeof window !== 'undefined' && window.localStorage?.getItem(`staff_face_registered_${loggedInStaff.id}`) === 'true') ||
      (loggedInStaff?.uuid && typeof window !== 'undefined' && window.localStorage?.getItem(`staff_face_registered_${loggedInStaff.uuid}`) === 'true') ||
      (loggedInStaff?.name && typeof window !== 'undefined' && window.localStorage?.getItem(`staff_face_registered_${loggedInStaff.name.toLowerCase().trim()}`) === 'true')
    );
    if (type === 'checkin' && !hasBiometric) {
      setFaceRegistrationModalOpen(true);
      return;
    }

    setCameraActionType(type);
    setConfirmedShift(shift || null);
    setCameraModalOpen(true);
  };

  const handleQuizCompleted = () => {
    setStaffQuizModalOpen(false);
  };

  const handleFaceRegistered = (newBiometricUrl, registeredStaff) => {
    const targetStaff = registeredStaff || loggedInStaff;
    try {
      if (targetStaff?.id) window.localStorage?.setItem(`staff_face_registered_${targetStaff.id}`, 'true');
      if (targetStaff?.uuid) window.localStorage?.setItem(`staff_face_registered_${targetStaff.uuid}`, 'true');
      if (targetStaff?.name) window.localStorage?.setItem(`staff_face_registered_${targetStaff.name.toLowerCase().trim()}`, 'true');
    } catch {}

    setLoggedInStaff((prev) => (prev ? {
      ...prev,
      face_biometrics_registered: true,
      biometric_photo_url: newBiometricUrl,
      profile_photo_url: prev.profile_photo_url || newBiometricUrl
    } : prev));
    setFaceRegistrationModalOpen(false);

    // Pendaftaran biometrik selesai: TIDAK langsung absensi!
    // Staf tetap di menu portal dan baru absen saat menekan tombol absen.
    setFaceSuccessAlert('✓ Pendaftaran Biometrik Wajah Berhasil! Wajah Anda telah terdaftar. Silakan tekan tombol Absen Masuk saat waktu shift Anda tiba.');
    setTimeout(() => {
      setFaceSuccessAlert(null);
    }, 8000);
  };

  // Reset to initial login screen for next staff
  const handleResetToLogin = () => {
    setCameraModalOpen(false);
    setFaceRegistrationModalOpen(false);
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
    setStaffPointTotal(0);
    setStaffPointCycleLabel('');
    setDirectMessages([]);
    setDirectMessageModalOpen(false);
    setOvertimeModalOpen(false);
    setActiveOvertime(null);
    setPointNoticeModalOpen(false);
    setPointHistoryModalOpen(false);
    setHasApprovedEarlyLeaveToday(false);
  };

  return (
    <div className={step === 'PORTAL' ? "w-full" : "w-full max-w-6xl mx-auto px-4 sm:px-6 py-4"}>
      {/* Toast Notification for Biometric Registration Success */}
      {faceSuccessAlert && (
        <div className="mb-3 max-w-md mx-auto bg-emerald-950/90 border border-emerald-500/50 text-emerald-200 p-3.5 rounded-2xl flex items-center justify-between shadow-lg animate-fade-in">
          <div className="flex items-center space-x-2.5 min-w-0">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span className="text-xs sm:text-sm font-bold leading-snug">{faceSuccessAlert}</span>
          </div>
          <button
            type="button"
            onClick={() => setFaceSuccessAlert(null)}
            className="text-xs font-bold text-emerald-400 hover:text-white ml-3 shrink-0 cursor-pointer p-1"
          >
            ✕
          </button>
        </div>
      )}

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
          <div className="sticky top-16 z-30 py-2.5 px-3 flex justify-center bg-[#080b12]/70 backdrop-blur-xl border-b border-white/[0.06]">
            <div className="inline-flex items-center p-1 rounded-full bg-[#101522]/90 border border-white/[0.09] shadow-lg">
              <button
                type="button"
                onClick={() => setPortalMode('ABSENSI')}
                className={`px-4 py-1.5 rounded-full text-xs font-extrabold transition-all cursor-pointer ${
                  portalMode === 'ABSENSI'
                    ? 'bg-gradient-to-r from-blue-600 to-indigo-500 text-white shadow-md shadow-blue-600/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                🏠 Portal Absensi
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
                className={`px-4 py-1.5 rounded-full text-xs font-extrabold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  portalMode === 'MOMENTS'
                    ? 'bg-gradient-to-r from-blue-600 to-indigo-500 text-white shadow-md shadow-blue-600/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <span>✨ Portalgram</span>
                {portalgramUnread > 0 && portalMode !== 'MOMENTS' && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full bg-rose-500/25 border border-rose-400/50 text-rose-200 text-[10px] font-black shadow-[0_0_10px_rgba(244,63,94,0.4)]">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse" />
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
          ) : (
            <KioskPortalScreen
          staff={loggedInStaff}
          activeShift={activeShift}
          hasApprovedEarlyLeaveToday={hasApprovedEarlyLeaveToday}
          onSelectAttendance={() => setStep('ATTENDANCE')}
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
          onOpenMonitoring={() => {
            if (onOpenViewOnly) {
              onOpenViewOnly({ ...loggedInStaff, pin });
            }
          }}
          onTriggerCamera={handleTriggerCamera}
          onOpenFaceRegistration={() => setFaceRegistrationModalOpen(true)}
          onLogout={handleResetToLogin}
          leaveUpdateCount={leaveUpdateCount}
          announcements={announcements}
          unreadAnnouncementsCount={unreadAnnouncementsCount}
          onOpenAnnouncements={() => {
            setAnnouncementInitialView('LIST');
            setAnnouncementModalOpen(true);
          }}
          pointTotal={staffPointTotal}
          pointCycleLabel={staffPointCycleLabel}
          pendingPointsCount={pendingPoints.length}
          onOpenPointHistory={() => setPointHistoryModalOpen(true)}
          onOpenPendingPoints={() => setPointNoticeModalOpen(true)}
          onOpenAttendanceHistory={(tab) => {
            setAttendanceHistoryInitialTab(tab || 'LATE');
            setAttendanceHistoryModalOpen(true);
          }}
          onProfilePhotoUpdated={(url) =>
            setLoggedInStaff((prev) => (prev ? { ...prev, profile_photo_url: url } : prev))
          }
          onMoodUpdated={(emoji) =>
            setLoggedInStaff((prev) => (prev ? { ...prev, mood_emoji: emoji } : prev))
          }
          onOpenStaffReportModal={() => setStaffReportModalOpen(true)}
          onOpenStaffQuizModal={() => setStaffQuizModalOpen(true)}
          directMessages={directMessages}
          onOpenDirectMessages={() => setDirectMessageModalOpen(true)}
          activeOvertime={activeOvertime}
          onOpenOvertimeModal={() => setOvertimeModalOpen(true)}
          onOpenKudosModal={() => {
            setKudosTargetStaff(null);
            setKudosModalOpen(true);
          }}
          onOpenSuggestionModal={() => setSuggestionModalOpen(true)}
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

      {/* Mandatory First-Time Face Biometrics Registration Modal */}
      {faceRegistrationModalOpen && loggedInStaff && (
        <FaceRegistrationModal
          staff={loggedInStaff}
          isOpen={faceRegistrationModalOpen}
          onClose={() => setFaceRegistrationModalOpen(false)}
          onFaceRegistered={handleFaceRegistered}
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
      <ToiletScannerModal
        isOpen={toiletScannerOpen}
        onClose={() => setToiletScannerOpen(false)}
        onLocationSelected={(location) => {
          setToiletScannerOpen(false);
          setSelectedToiletLocation(location);
          setToiletChecklistOpen(true);
        }}
      />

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
          onClose={() => setRosterModalOpen(false)}
          staff={loggedInStaff}
          initialTab={rosterModalInitialTab}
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
            const hasAnyFaceRef = Boolean(
              loggedInStaff?.face_biometrics_registered ||
              loggedInStaff?.biometric_photo_url ||
              loggedInStaff?.profile_photo_url ||
              (loggedInStaff?.id && typeof window !== 'undefined' && window.localStorage?.getItem(`staff_face_registered_${loggedInStaff.id}`) === 'true')
            );
            if (!hasAnyFaceRef) {
              setFaceRegistrationModalOpen(true);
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

      {/* Direct Message from Manager Modal (Auto-opens on login if unread) */}
      {directMessageModalOpen && loggedInStaff && (
        <StaffDirectMessageModal
          isOpen={directMessageModalOpen}
          messages={directMessages}
          onClose={() => setDirectMessageModalOpen(false)}
          onMarkAsRead={async (messageIds) => {
            try {
              const res = await markStaffDirectMessagesRead({
                staffId: loggedInStaff.id,
                staffUuid: loggedInStaff.uuid || '',
                legacyCode: loggedInStaff.legacy_code || '',
                messageIds
              });
              if (res && Array.isArray(res.messages)) {
                setDirectMessages(res.messages);
              } else {
                const nowIso = new Date().toISOString();
                setDirectMessages((prev) =>
                  prev.map((m) => (messageIds.includes(m.id) ? { ...m, read_at: nowIso } : m))
                );
              }
            } catch (err) {
              console.warn('markStaffDirectMessagesRead error:', err);
            }
          }}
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
    </div>
  );
}
