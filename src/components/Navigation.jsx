import React, { useState, useEffect } from 'react';
import { Clock, Lock, LogOut, RefreshCw } from 'lucide-react';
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
    <header className="no-print sticky top-0 z-40 bg-[#171717]/95 backdrop-blur-md border-b border-[#292929]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          <div className="flex items-center space-x-3 min-w-0">
            <svg
              aria-label="SP Staff Portal"
              viewBox="0 0 120 76"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="w-11 h-7 sm:w-12 sm:h-8 shrink-0"
            >
              <rect x="61" y="21" width="10.5" height="18.5" rx="0.5" fill="none" stroke="#E8C96A" strokeWidth="2.4" />
              <rect x="61" y="50" width="10.5" height="17.5" rx="0.5" fill="none" stroke="#E8C96A" strokeWidth="2.4" />
              <path
                d="M52 44.5C50 40 44.5 38.5 38.5 37.5C29.5 36 22 33 22 23.5C22 13.5 30 7.5 44 7.5H77C92 7.5 101 15 101 26.5C101 38 92 45 77 45H66C60.5 45 57.5 47 54 51.5C49 58 43 62 33.5 62C25 62 18.5 58.5 14 54"
                stroke="#D4AF37"
                strokeWidth="2.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M56 36.5C51.5 32.5 45.5 30.8 40 30C33.5 29 30 27 30 22.8C30 18.2 34 15.5 43.5 15.5H76.5C86 15.5 92.5 19.5 92.5 26.5C92.5 33.5 86 37 76.5 37H65C58 37 52.5 39.5 47.5 46C43 51.8 39 54 33.5 54C28 54 23 51.8 19.5 48.2"
                stroke="#D4AF37"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path d="M14 54L19.5 48.2" stroke="#D4AF37" strokeWidth="2.6" strokeLinecap="round" />
            </svg>
            <div className="min-w-0">
              <div className="flex items-center space-x-2">
                <span className="font-bold text-base sm:text-lg tracking-tight text-[#F6F5F2] truncate">
                  Staff Portal
                </span>
                <span className="hidden sm:inline-block px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider bg-[#30291A] text-[#D4AF37] border border-[#D4AF37]/30 rounded-full">
                  Manager
                </span>
              </div>
              <p className="text-[11px] text-[#A9A7A0] hidden sm:block font-medium truncate">
                <span className="text-[#D4AF37]">Made by : Ryan Gerrit</span> · For : Lucky Cat Billiard &amp; JPE Karaoke
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 sm:space-x-3 shrink-0">
            {currentView === 'manager' && (
              <div className="flex items-center space-x-1.5 px-3 py-1.5 bg-[#1E1E1E] rounded-xl border border-[#292929] text-xs font-mono font-semibold text-[#D4AF37]">
                <Clock className="w-3.5 h-3.5 text-[#D4AF37] stroke-[2]" />
                <span>{timeStr || 'Memuat...'}</span>
              </div>
            )}

            {currentView !== 'manager' && (
              <button
                type="button"
                onClick={handleMasterRefresh}
                disabled={refreshing}
                className="flex items-center space-x-1.5 px-2.5 sm:px-3 py-1.5 text-[#D7D3C9] hover:text-[#F6F5F2] bg-[#1E1E1E] hover:bg-[#292929] rounded-xl border border-[#292929] transition active:scale-95 cursor-pointer disabled:opacity-60"
                title="Refresh Master (muat ulang aplikasi & data terbaru)"
                aria-label="Refresh Master"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#D4AF37] ${refreshing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline text-xs font-semibold">Refresh</span>
              </button>
            )}

            {currentView === 'manager' ? (
              <div className="flex items-center space-x-2">
                <button
                  onClick={() => setView('staff')}
                  className="px-3.5 py-1.5 rounded-xl bg-[#D4AF37] hover:bg-[#DFBD4F] text-xs font-bold text-[#121212] shadow-xs transition active:scale-95 cursor-pointer"
                >
                  Kembali ke Staff Kiosk
                </button>
                <button
                  onClick={onAdminLogout}
                  className="p-2 rounded-xl bg-[#2E1D1D] hover:bg-[#3d2525] text-[#FCA5A5] border border-[#4D2B2B] transition active:scale-95 cursor-pointer"
                  title="Kunci & Keluar Dashboard Manager"
                >
                  <LogOut className="w-4 h-4 stroke-[2]" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenAdminAuth}
                className="flex items-center justify-center w-9 h-9 rounded-full text-[#A9A7A0] hover:text-[#D4AF37] bg-[#1E1E1E] hover:bg-[#292929] border border-[#292929] hover:border-[#D4AF37]/40 transition active:scale-95 cursor-pointer"
                title="Akses Khusus Manager & Assistant Manager"
                aria-label="Akses Khusus Manager & Assistant Manager"
              >
                <Lock className="w-4 h-4 stroke-[2]" />
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
