import React, { useState, useEffect, Suspense } from 'react';
import { lazyWithRetry } from './utils/lazyWithRetry';
import Navigation from './components/Navigation';
import StaffView from './components/StaffView/StaffView';
import AdminPinModal from './components/ManagerDashboard/AdminPinModal';
import ToastContainer, { showToast } from './components/Common/Toast';
const StaffPublicProfileModal = lazyWithRetry(() => import('./components/StaffView/StaffPublicProfileModal'));
import ErrorBoundary from './components/Common/ErrorBoundary';
import PortalWelcomeScreen, { ManagerModuleSkeleton } from './components/Common/PortalWelcomeScreen';
import { getNetworkStatus, getStaffList, getSettings, getServerTime, verifyAdminPin } from './utils/api';
import { Smartphone, Download } from 'lucide-react';

const ManagerDashboard = lazyWithRetry(() => import('./components/ManagerDashboard/ManagerDashboard'));
const LeaderboardModal = lazyWithRetry(() => import('./components/Leaderboard/LeaderboardModal'));

export default function App() {
  const [currentView, setView] = useState('staff'); // 'staff' | 'manager'
  const [networkStatus, setNetworkStatus] = useState(null);
  const [venueSettings, setVenueSettings] = useState(null);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isBooting, setIsBooting] = useState(true);
  const [bootProgress, setBootProgress] = useState(25);
  const [showPortalIntro, setShowPortalIntro] = useState(() => {
    try {
      return sessionStorage.getItem('sp_welcome_shown') !== '1';
    } catch {
      return true;
    }
  });

  // Admin PIN Protection State
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false);
  const [adminAuth, setAdminAuth] = useState(null); // { role: 'MANAGER'|'VIEW_ONLY', canEdit: boolean, staffName?: string }

  // Staff Monthly Performance Leaderboard State
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [visitedStaffId, setVisitedStaffId] = useState(null);
  const [masterSettings, setMasterSettings] = useState(() => {
    try {
      const raw = localStorage.getItem('master_settings_cache');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    const onSettingsUpdated = (e) => {
      if (e?.detail && typeof e.detail === 'object') {
        setMasterSettings(e.detail);
      }
      loadAppData();
    };
    window.addEventListener('app:master-settings-updated', onSettingsUpdated);
    return () => window.removeEventListener('app:master-settings-updated', onSettingsUpdated);
  }, []);

  const loadAppData = async () => {
    try {
      const [network, settings] = await Promise.all([
        getNetworkStatus().catch(() => null),
        getSettings().catch(() => null)
      ]);
      setNetworkStatus(network);
      setVenueSettings(settings);
    } catch (err) {
      console.error('Failed to load initial data:', err);
    }
  };

  useEffect(() => {
    let active = true;
    const minDelay = new Promise((r) => setTimeout(r, 250));
    const maxCap = new Promise((r) => setTimeout(r, 1500));

    const bootPromise = Promise.all([
      loadAppData().then(() => { if (active) setBootProgress((p) => Math.max(p, 80)); }),
      getServerTime().catch(() => {})
    ]);

    Promise.race([
      Promise.all([bootPromise, minDelay]),
      maxCap
    ]).finally(() => {
      if (!active) return;
      setBootProgress(100);
      setTimeout(() => {
        if (active) setIsBooting(false);
      }, 220);
    });

    // Periodic server-time sync every 5 minutes to continuously neutralize clock skew
    const timeSyncInterval = setInterval(() => {
      getServerTime();
    }, 5 * 60 * 1000);

    // Check if already running standalone PWA
    if (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true) {
      setIsInstalled(true);
    }

    const handleBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => {
      active = false;
      clearInterval(timeSyncInterval);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
    };
  }, []);

  const handleInstallPwa = async () => {
    if (!installPrompt) {
      showToast('iPhone/Safari: Tekan Bagikan (Share) lalu pilih "Add to Home Screen".\nAndroid: Tekan titik tiga di kanan atas lalu pilih "Install Aplikasi".', 'info', 6000);
      return;
    }
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === 'accepted') {
      setInstallPrompt(null);
      setIsInstalled(true);
    }
  };

  const handleAdminSuccess = (authData) => {
    const auth = authData || { role: 'MANAGER', canEdit: true };
    setAdminAuth(auth);
    setIsAdminAuthenticated(true);
    setAdminModalOpen(false);
    setView('manager');
    try {
      if (auth.pin) sessionStorage.setItem('manager_pin', auth.pin);
      sessionStorage.setItem('admin_auth', JSON.stringify(auth));
    } catch {}
  };

  const handleAdminLogout = () => {
    setAdminAuth(null);
    setIsAdminAuthenticated(false);
    setView('staff');
    try {
      sessionStorage.removeItem('manager_pin');
      sessionStorage.removeItem('admin_auth');
    } catch {}
  };

  const handleOpenViewOnly = (staff) => {
    const auth = {
      role: 'VIEW_ONLY',
      canEdit: false,
      staffName: staff?.name || 'Assistant Manager',
      pin: staff?.pin || ''
    };
    setAdminAuth(auth);
    setIsAdminAuthenticated(true);
    setView('manager');
    try {
      if (auth.pin) sessionStorage.setItem('manager_pin', auth.pin);
      sessionStorage.setItem('admin_auth', JSON.stringify(auth));
    } catch {}
  };

  useEffect(() => {
    let active = true;
    try {
      const raw = sessionStorage.getItem('admin_auth');
      if (!raw) return;
      const saved = JSON.parse(raw);
      const savedPin = saved?.pin || sessionStorage.getItem('manager_pin') || '';
      if (!savedPin) return;
      verifyAdminPin(savedPin)
        .then((authData) => {
          if (!active) return;
          const auth = { ...authData, pin: savedPin };
          setAdminAuth(auth);
          setIsAdminAuthenticated(true);
          try {
            sessionStorage.setItem('manager_pin', savedPin);
            sessionStorage.setItem('admin_auth', JSON.stringify(auth));
          } catch {}
        })
        .catch(() => {
          if (!active) return;
          try {
            sessionStorage.removeItem('manager_pin');
            sessionStorage.removeItem('admin_auth');
          } catch {}
        });
    } catch {}
    return () => {
      active = false;
    };
  }, []);

  return (
    <div
      className={`min-h-screen flex flex-col font-sans ${
        currentView === 'manager'
          ? 'bg-[#111312] text-[#eef2ef] selection:bg-[#2563eb] selection:text-white'
          : 'dark-gold-scope bg-[#121212] text-[#F6F5F2] selection:bg-[#D4AF37] selection:text-[#121212]'
      }`}
    >
      {showPortalIntro && (
        <PortalWelcomeScreen
          isReady={!isBooting}
          onComplete={() => {
            try { sessionStorage.setItem('sp_welcome_shown', '1'); } catch {}
            setShowPortalIntro(false);
          }}
        />
      )}
      {!isInstalled && currentView !== 'manager' && (
        <div className="no-print bg-[#171717] border-b border-[#292929] text-[#D7D3C9] px-4 py-2 flex items-center justify-between text-xs font-medium">
          <div className="flex items-center space-x-2">
            <Smartphone className="w-4 h-4 text-[#D4AF37] shrink-0" />
            <span>Pasang Staff Portal PWA di HP staf untuk akses cepat 1-klik</span>
          </div>
          <button
            onClick={handleInstallPwa}
            className="px-3.5 py-1 bg-[#D4AF37] hover:bg-[#DFBD4F] text-[#121212] rounded-xl text-xs font-bold active:scale-95 transition flex items-center space-x-1.5 shadow-xs shrink-0 ml-2 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 stroke-[2]" />
            <span>Download PWA</span>
          </button>
        </div>
      )}

      {/* Navigation Header (hidden inside Manager Dashboard which renders its own Reatoz topbar) */}
      {currentView !== 'manager' && (
        <Navigation
          currentView={currentView}
          setView={(v) => {
            if (v === 'manager' && !isAdminAuthenticated) {
              setAdminModalOpen(true);
            } else {
              setView(v);
            }
          }}
          networkStatus={networkStatus}
          adminAuth={adminAuth}
          onOpenAdminAuth={() => setAdminModalOpen(true)}
          onAdminLogout={handleAdminLogout}
        />
      )}

      {/* Main Content View */}
      <main className="flex-1">
        <ErrorBoundary>
          {currentView === 'staff' ? (
            <StaffView
              venueSettings={venueSettings}
              onOpenViewOnly={handleOpenViewOnly}
              onOpenAdminAuth={() => setAdminModalOpen(true)}
              onOpenLeaderboard={() => setLeaderboardOpen(true)}
            />
          ) : (
            <Suspense fallback={
              <ManagerModuleSkeleton fullScreen label="Memuat Dashboard Manager…" />
            }>
              <ManagerDashboard
                venueSettings={venueSettings}
                refreshSettings={loadAppData}
                adminAuth={adminAuth}
                isReadOnly={adminAuth?.role === 'VIEW_ONLY' || !adminAuth?.canEdit}
                onOpenLeaderboard={() => setLeaderboardOpen(true)}
                onBackToKiosk={() => setView('staff')}
                onAdminLogout={handleAdminLogout}
              />
            </Suspense>
          )}
        </ErrorBoundary>
      </main>

      {/* Footer Branding */}
      <footer className="no-print border-t border-[#292929] py-4 text-center text-xs text-[#A9A7A0] bg-[#171717] font-medium">
        <p>
          Staff Portal • <span className="text-[#D4AF37]">Made by : Ryan Gerrit</span> • For : Lucky Cat Billiard &amp; JPE Karaoke
        </p>
      </footer>

      {/* Admin Authentication PIN Modal */}
      <AdminPinModal
        isOpen={adminModalOpen}
        onClose={() => setAdminModalOpen(false)}
        onSuccess={handleAdminSuccess}
      />

      {/* Real-time Monthly Staff Leaderboard Modal */}
      {leaderboardOpen && (
        <Suspense fallback={null}>
          <LeaderboardModal
            isOpen={leaderboardOpen}
            onClose={() => setLeaderboardOpen(false)}
            isManager={currentView === 'manager'}
            onVisitStaff={(staffItem) => setVisitedStaffId(staffItem.staff_id || staffItem.id || staffItem.uuid || staffItem.name)}
          />
        </Suspense>
      )}

      {/* Staff Public Profile Modal (from Leaderboard / General Visit) */}
      {visitedStaffId && (
        <Suspense fallback={null}>
          <StaffPublicProfileModal
            isOpen={Boolean(visitedStaffId)}
            staffId={visitedStaffId}
            visitorStaff={null}
            isManager={Boolean(adminAuth)}
            onClose={() => setVisitedStaffId(null)}
          />
        </Suspense>
      )}

      {/* Global Toast Notification System */}
      <ToastContainer />
    </div>
  );
}
