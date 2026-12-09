import React, { useState, useEffect, Suspense } from 'react';
import { lazyWithRetry } from './utils/lazyWithRetry';
import Navigation from './components/Navigation';
import StaffView from './components/StaffView/StaffView';
import AdminPinModal from './components/ManagerDashboard/AdminPinModal';
import StaffPublicProfileModal from './components/StaffView/StaffPublicProfileModal';
import ToastContainer, { showToast } from './components/Common/Toast';
import ErrorBoundary from './components/Common/ErrorBoundary';
import PetCompanionOverlay from './components/Common/PetCompanionOverlay';
import StaffPortalLoader from './components/Common/StaffPortalLoader';
import { getNetworkStatus, getStaffList, getSettings, getServerTime } from './utils/api';
import { Smartphone, Download } from 'lucide-react';

const ManagerDashboard = lazyWithRetry(() => import('./components/ManagerDashboard/ManagerDashboard'));
const LeaderboardModal = lazyWithRetry(() => import('./components/Leaderboard/LeaderboardModal'));

export default function App() {
  const [currentView, setView] = useState('staff'); // 'staff' | 'manager'
  const [staffList, setStaffList] = useState([]);
  const [networkStatus, setNetworkStatus] = useState(null);
  const [venueSettings, setVenueSettings] = useState(null);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isBooting, setIsBooting] = useState(true);
  const [bootProgress, setBootProgress] = useState(25);

  // Admin PIN Protection State
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false);
  const [adminAuth, setAdminAuth] = useState(null); // { role: 'MANAGER'|'VIEW_ONLY', canEdit: boolean, staffName?: string }

  // Staff Monthly Performance Leaderboard State
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [visitedStaffId, setVisitedStaffId] = useState(null);

  const loadAppData = async () => {
    try {
      const [staff, network, settings] = await Promise.all([
        getStaffList('ALL').catch(() => []),
        getNetworkStatus().catch(() => null),
        getSettings().catch(() => null)
      ]);
      setStaffList(staff);
      setNetworkStatus(network);
      setVenueSettings(settings);
    } catch (err) {
      console.error('Failed to load initial data:', err);
    }
  };

  useEffect(() => {
    let active = true;
    const minDelay = new Promise((r) => setTimeout(r, 1100));
    const maxCap = new Promise((r) => setTimeout(r, 2500));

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
    setAdminAuth(authData || { role: 'MANAGER', canEdit: true });
    setIsAdminAuthenticated(true);
    setAdminModalOpen(false);
    setView('manager');
  };

  const handleAdminLogout = () => {
    setAdminAuth(null);
    setIsAdminAuthenticated(false);
    setView('staff');
  };

  const handleOpenViewOnly = (staff) => {
    setAdminAuth({
      role: 'VIEW_ONLY',
      canEdit: false,
      staffName: staff?.name || 'Assistant Manager',
      pin: staff?.pin || ''
    });
    setIsAdminAuthenticated(true);
    setView('manager');
  };

  return (
    <div className="min-h-screen bg-[#080b12] bg-[radial-gradient(ellipse_at_top,_rgba(37,99,235,0.14)_0%,_rgba(15,23,42,0.45)_45%,_#07090e_100%)] text-slate-100 flex flex-col font-sans selection:bg-blue-600 selection:text-white">
      {isBooting && (
        <StaffPortalLoader
          isStartup
          progress={bootProgress}
          label={bootProgress < 100 ? 'Menyiapkan data & sinkronisasi waktu...' : 'Siap digunakan'}
        />
      )}
      <PetCompanionOverlay />
      {/* PWA Home Screen Banner - Sleek Dark Indigo Accent */}
      {!isInstalled && (
        <div className="no-print bg-[#131b2e] border-b border-blue-500/30 text-slate-200 px-4 py-2.5 flex items-center justify-between text-xs font-semibold shadow-md">
          <div className="flex items-center space-x-2">
            <Smartphone className="w-4 h-4 text-blue-400 shrink-0" />
            <span>Pasang Staff Portal PWA di HP staf untuk akses cepat 1-klik</span>
          </div>
          <button
            onClick={handleInstallPwa}
            className="px-3.5 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold active:scale-95 transition flex items-center space-x-1.5 shadow-sm shadow-blue-600/30 shrink-0 ml-2"
          >
            <Download className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Download PWA</span>
          </button>
        </div>
      )}

      {/* Navigation Header */}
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
              <div className="min-h-screen bg-[#0e121a] flex flex-col items-center justify-center">
                <StaffPortalLoader label="Memuat Dashboard Manager..." />
              </div>
            }>
              <ManagerDashboard
                venueSettings={venueSettings}
                refreshSettings={loadAppData}
                adminAuth={adminAuth}
                isReadOnly={adminAuth?.role === 'VIEW_ONLY' || !adminAuth?.canEdit}
                onOpenLeaderboard={() => setLeaderboardOpen(true)}
              />
            </Suspense>
          )}
        </ErrorBoundary>
      </main>

      {/* Footer Branding */}
      <footer className="no-print border-t-2 border-slate-200 py-4 text-center text-xs text-slate-900 bg-white font-black">
        <p>
          Staff Portal by Ryan Gerrit • Lucky Cat &amp; JP Executive Karaoke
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
            onVisitStaff={(staffItem) => setVisitedStaffId(staffItem.staff_id || staffItem.id || staffItem.uuid || staffItem.name)}
          />
        </Suspense>
      )}

      {/* Staff Public Profile Modal (from Leaderboard / General Visit) */}
      <StaffPublicProfileModal
        isOpen={Boolean(visitedStaffId)}
        staffId={visitedStaffId}
        visitorStaff={null}
        isManager={Boolean(adminAuth)}
        onClose={() => setVisitedStaffId(null)}
      />

      {/* Global Toast Notification System */}
      <ToastContainer />
    </div>
  );
}
