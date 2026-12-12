import React, { useState, useEffect } from 'react';
import { ShieldCheck, Clock, Lock, LogOut, Eye, RefreshCw } from 'lucide-react';
import { formatWitaTimeOnly } from '../utils/time';
import { showToast } from './Common/Toast';

export default function Navigation({
  currentView,
  setView,
  networkStatus,
  adminAuth,
  onOpenAdminAuth,
  onAdminLogout
}) {
  const [timeStr, setTimeStr] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const handleMasterRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      // Silently check for service worker updates without forcing reload/logout
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistrations()
          .then((regs) => Promise.all(regs.map((r) => r.update().catch(() => {}))))
          .catch(() => {});
      }
      // Dispatch global in-place data refresh across all open views & tabs (keeps login session!)
      window.dispatchEvent(new CustomEvent('app:master-refresh', { detail: { ts: Date.now() } }));
      showToast('Data seluruh halaman sedang disegarkan...', 'success');
    } catch {}
    setTimeout(() => setRefreshing(false), 900);
  };

  useEffect(() => {
    const updateTime = () => {
      setTimeStr(formatWitaTimeOnly(new Date().toISOString()));
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <header className="no-print sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-[#E7E5DE] shadow-[0_1px_2px_rgba(20,20,19,0.04)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo & Venue Name */}
          <div className="flex items-center space-x-3">
            <img
              src="/staff-portal-logo.png"
              alt="Staff Portal by RyanGerrit"
              className="h-9 w-auto object-contain"
            />
            <div>
              <div className="flex items-center space-x-2">
                <span className="font-bold text-base sm:text-lg tracking-tight text-[#18181B]">
                  Staff Portal
                </span>
                <span className="hidden sm:inline-block px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider bg-[#F3F2ED] text-[#52524B] border border-[#E5E3DC] rounded-full">
                  PWA
                </span>
              </div>
              <p className="text-xs text-[#71716A] hidden sm:block font-medium">Lucky Cat &amp; JP Executive Karaoke</p>
            </div>
          </div>

          {/* Right Controls: Realtime Clock (Manager view only to keep Staff login clean) & Secure Access */}
          <div className="flex items-center space-x-2 sm:space-x-3">
            {currentView === 'manager' && (
              <div className="flex items-center space-x-1.5 px-3 py-1.5 bg-[#FAF9F6] rounded-xl border border-[#E7E5DE] text-xs font-mono font-semibold text-[#18181B]">
                <Clock className="w-3.5 h-3.5 text-[#71716A] stroke-[2]" />
                <span>{timeStr || 'Memuat...'}</span>
              </div>
            )}

            {/* Master Refresh Button (clears cache & reloads latest app/data) */}
            <button
              type="button"
              onClick={handleMasterRefresh}
              disabled={refreshing}
              className="flex items-center space-x-1.5 px-2.5 sm:px-3 py-1.5 text-[#3F3F3A] hover:text-[#18181B] bg-white hover:bg-[#FAF9F6] rounded-xl border border-[#E2E0D8] transition shadow-xs active:scale-95 cursor-pointer disabled:opacity-60"
              title="Refresh Master (muat ulang aplikasi & data terbaru)"
              aria-label="Refresh Master"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#52524B] ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline text-xs font-semibold">Refresh</span>
            </button>

            {/* In Manager View: Show Switcher to Return to Kiosk or Lock */}
            {currentView === 'manager' ? (
              <div className="flex items-center space-x-2">
                {adminAuth?.role === 'VIEW_ONLY' ? (
                  <span className="hidden sm:inline-flex items-center space-x-1 px-2.5 py-1 rounded-xl bg-[#FAF9F6] text-[#3F3F3A] border border-[#E7E5DE] text-xs font-semibold">
                    <Eye className="w-3.5 h-3.5 text-[#71716A]" />
                    <span>{adminAuth?.staffName || 'Assistant Manager'}</span>
                  </span>
                ) : (
                  <span className="hidden sm:inline-flex items-center space-x-1 px-2.5 py-1 rounded-xl bg-[#FAF9F6] text-[#18181B] border border-[#E7E5DE] text-xs font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Manager</span>
                  </span>
                )}
                <button
                  onClick={() => setView('staff')}
                  className="px-3.5 py-1.5 rounded-xl bg-[#18181B] hover:bg-[#27272A] text-xs font-semibold text-white shadow-xs transition active:scale-95 cursor-pointer"
                >
                  Kembali ke Staff Kiosk
                </button>
                <button
                  onClick={onAdminLogout}
                  className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition active:scale-95 cursor-pointer"
                  title="Kunci & Keluar Dashboard Manager"
                >
                  <LogOut className="w-4 h-4 stroke-[2]" />
                </button>
              </div>
            ) : (
              /* In Staff View: Visible lock trigger for manager and assistant manager */
              <button
                type="button"
                onClick={onOpenAdminAuth}
                className="flex items-center space-x-1.5 px-3.5 py-1.5 text-[#3F3F3A] hover:text-[#18181B] bg-white hover:bg-[#FAF9F6] rounded-xl border border-[#E2E0D8] transition shadow-xs active:scale-95 cursor-pointer"
                title="Akses Khusus Manager & Assistant Manager"
                aria-label="Akses Khusus Manager & Assistant Manager"
              >
                <Lock className="w-3.5 h-3.5 text-[#71716A] stroke-[2]" />
                <span className="text-xs font-semibold">Login Manager</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
