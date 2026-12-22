import React, { useState, useEffect } from 'react';
import { Lock, Delete, AlertCircle, Loader2, Trophy, Clock, QrCode, Megaphone, BookOpen, Smartphone, X, ShieldAlert, CheckCircle2, Coffee, FileText, Star, ChevronRight } from 'lucide-react';
import StaffPortalLoader from '../Common/StaffPortalLoader';

export default function KioskLoginScreen({
  pin,
  setPin,
  onLogin,
  onOpenAdminAuth,
  onOpenLeaderboard,
  loading,
  error,
  directToiletLocation,
  publicAnnouncements = [],
  onOpenAnnouncement
}) {
  const [liveTime, setLiveTime] = useState(() => new Date());
  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [guideTab, setGuideTab] = useState('guide'); // 'guide' | 'install'

  // Real-time live WITA clock ticking every second
  useEffect(() => {
    const timer = setInterval(() => {
      setLiveTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const timeStr = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(liveTime);

  const dateStr = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar',
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  }).format(liveTime);

  // Keyboard navigation for physical numpad / keyboard typing
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (loading || guideModalOpen) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target;
      const active = document.activeElement;
      const isEditable = (el) => {
        if (!el || !el.tagName) return false;
        const tag = el.tagName.toUpperCase();
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
      };
      if (isEditable(target) || isEditable(active)) return;
      if (document.querySelector('[aria-modal="true"], [role="dialog"]')) return;
      if (e.key >= '0' && e.key <= '9') {
        if (pin.length < 4) {
          const nextPin = pin + e.key;
          setPin(nextPin);
          if (nextPin.length === 4) {
            onLogin(nextPin);
          }
        }
      } else if (e.key === 'Backspace') {
        setPin((prev) => prev.slice(0, -1));
      } else if (e.key === 'Escape') {
        setPin('');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pin, loading, guideModalOpen, onLogin, setPin]);

  // Numpad click
  const handleNumClick = (val) => {
    if (loading) return;
    if (pin.length < 4) {
      const nextPin = pin + val;
      setPin(nextPin);
      // Auto submit immediately on 4 digits
      if (nextPin.length === 4) {
        onLogin(nextPin);
      }
    }
  };

  const handleBackspace = () => {
    if (loading) return;
    setPin((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    if (loading) return;
    setPin('');
  };

  return (
    <div className="relative max-w-5xl mx-auto px-4 pt-3 sm:pt-8 pb-10 text-[#F6F5F2] overflow-x-hidden">
      <style>{`
        @keyframes ag-login-orb-a {
          0%, 100% { transform: translate(-22%, -18%) scale(1); opacity: 0.45; }
          50% { transform: translate(14%, 10%) scale(1.18); opacity: 0.65; }
        }
        @keyframes ag-login-orb-b {
          0%, 100% { transform: translate(22%, 18%) scale(1.06); opacity: 0.28; }
          50% { transform: translate(-14%, -12%) scale(0.94); opacity: 0.48; }
        }
        @keyframes ag-login-dust {
          0% { transform: translateY(0px) scale(0.8); opacity: 0; }
          25% { opacity: 0.6; }
          75% { opacity: 0.3; }
          100% { transform: translateY(-140px) scale(1.1); opacity: 0; }
        }
        @keyframes ag-login-draw {
          0% { stroke-dashoffset: 340; opacity: 0.3; }
          100% { stroke-dashoffset: 0; opacity: 1; }
        }
        @keyframes ag-login-float {
          0%, 100% { transform: translateY(0px); filter: drop-shadow(0 0 12px rgba(212, 175, 55, 0.20)); }
          50% { transform: translateY(-3px); filter: drop-shadow(0 0 22px rgba(212, 175, 55, 0.38)); }
        }
        @keyframes ag-login-reveal {
          0% { opacity: 0; transform: translateY(16px); filter: blur(4px); }
          100% { opacity: 1; transform: translateY(0); filter: blur(0px); }
        }
        .ag-login-orb-a { animation: ag-login-orb-a 12s ease-in-out infinite; will-change: transform, opacity; }
        .ag-login-orb-b { animation: ag-login-orb-b 15s ease-in-out infinite; will-change: transform, opacity; }
        .ag-login-draw { stroke-dasharray: 340; animation: ag-login-draw 1.5s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
        .ag-login-float { animation: ag-login-float 4s ease-in-out infinite; will-change: transform; }
        .ag-login-in { animation: ag-login-reveal 0.8s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
        .ag-login-in-delay { opacity: 0; animation: ag-login-reveal 0.85s cubic-bezier(0.16, 1, 0.3, 1) 0.16s forwards; }
        body.jplc-lite-mode .ag-login-orb-a,
        body.jplc-lite-mode .ag-login-orb-b,
        body.jplc-lite-mode .ag-login-float,
        body.jplc-lite-mode .ag-login-dust { animation: none !important; }
      `}</style>

      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div
          className="absolute top-[6%] left-[4%] w-[520px] h-[520px] rounded-full blur-[120px] ag-login-orb-a"
          style={{ background: 'radial-gradient(circle, rgba(212,175,55,0.34) 0%, rgba(212,175,55,0.08) 42%, rgba(18,18,18,0) 72%)' }}
        />
        <div
          className="absolute bottom-[4%] right-[2%] w-[480px] h-[480px] rounded-full blur-[115px] ag-login-orb-b"
          style={{ background: 'radial-gradient(circle, rgba(232,201,106,0.24) 0%, rgba(90,90,104,0.16) 45%, rgba(18,18,18,0) 74%)' }}
        />
        {[
          { left: '10%', top: '82%', size: 3, dur: '6.5s', delay: '0s' },
          { left: '24%', top: '74%', size: 3.5, dur: '8.2s', delay: '1.1s' },
          { left: '42%', top: '88%', size: 2.5, dur: '7.1s', delay: '0.4s' },
          { left: '58%', top: '78%', size: 3, dur: '7.8s', delay: '1.9s' },
          { left: '74%', top: '86%', size: 3.5, dur: '8.5s', delay: '0.7s' },
          { left: '88%', top: '72%', size: 2.5, dur: '7.4s', delay: '1.5s' },
          { left: '16%', top: '52%', size: 2, dur: '9s', delay: '2.2s' },
          { left: '82%', top: '46%', size: 2.5, dur: '8.4s', delay: '0.2s' }
        ].map((p, i) => (
          <span
            key={i}
            className="ag-login-dust absolute rounded-full bg-[#E8C96A] shadow-[0_0_8px_rgba(232,201,106,0.85)]"
            style={{
              left: p.left,
              top: p.top,
              width: `${p.size}px`,
              height: `${p.size}px`,
              animation: `ag-login-dust ${p.dur} ease-in-out ${p.delay} infinite`
            }}
          />
        ))}
      </div>

      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-10 items-center min-h-[calc(100vh-8rem)]">
        {onOpenAdminAuth && (
          <button
            type="button"
            onClick={onOpenAdminAuth}
            aria-label="Akses terkunci"
            className="fixed top-4 right-4 z-30 w-9 h-9 rounded-full bg-[#1E1E1E]/80 hover:bg-[#292929] border border-[#292929] hover:border-[#D4AF37]/40 text-[#5C5A54] hover:text-[#D4AF37] flex items-center justify-center transition cursor-pointer backdrop-blur-sm"
          >
            <Lock className="w-3.5 h-3.5" />
          </button>
        )}
        <div className="lg:col-span-6 flex flex-col items-center lg:items-start text-center lg:text-left space-y-4 ag-login-in">
          <div className="flex items-center gap-3.5">
            <svg
              aria-label="SP Staff Portal"
              viewBox="0 0 120 76"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="w-14 h-9 sm:w-16 sm:h-11 shrink-0 ag-login-float"
            >
              <rect className="ag-login-draw" x="61" y="21" width="10.5" height="18.5" rx="0.5" fill="none" stroke="#E8C96A" strokeWidth="2.2" />
              <rect className="ag-login-draw" x="61" y="50" width="10.5" height="17.5" rx="0.5" fill="none" stroke="#E8C96A" strokeWidth="2.2" />
              <path
                className="ag-login-draw"
                d="M52 44.5C50 40 44.5 38.5 38.5 37.5C29.5 36 22 33 22 23.5C22 13.5 30 7.5 44 7.5H77C92 7.5 101 15 101 26.5C101 38 92 45 77 45H66C60.5 45 57.5 47 54 51.5C49 58 43 62 33.5 62C25 62 18.5 58.5 14 54"
                stroke="#D4AF37"
                strokeWidth="2.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                className="ag-login-draw"
                d="M56 36.5C51.5 32.5 45.5 30.8 40 30C33.5 29 30 27 30 22.8C30 18.2 34 15.5 43.5 15.5H76.5C86 15.5 92.5 19.5 92.5 26.5C92.5 33.5 86 37 76.5 37H65C58 37 52.5 39.5 47.5 46C43 51.8 39 54 33.5 54C28 54 23 51.8 19.5 48.2"
                stroke="#D4AF37"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path className="ag-login-draw" d="M14 54L19.5 48.2" stroke="#D4AF37" strokeWidth="2.4" strokeLinecap="round" />
            </svg>
            <div className="text-left space-y-0.5">
              <h1 className="text-[20px] sm:text-[22px] font-bold tracking-[-0.4px] text-[#F6F5F2] leading-tight">
                Staff Portal
              </h1>
              <p className="text-[11px] text-[#D4AF37] font-medium leading-tight">
                Made by : Ryan Gerrit
              </p>
              <p className="text-[10.5px] text-[#A9A7A0] leading-tight">
                For : Lucky Cat Billiard &amp; JPE Karaoke
              </p>
            </div>
          </div>

          <div className="py-1">
            <div className="font-mono text-4xl sm:text-5xl font-bold tracking-tight text-[#D4AF37] tabular-nums flex items-baseline justify-center lg:justify-start gap-2">
              <span>{timeStr}</span>
              <span className="text-sm sm:text-base font-semibold tracking-widest text-[#A9A7A0]">WITA</span>
            </div>
            <p className="text-xs sm:text-sm text-[#D7D3C9] font-medium mt-1">
              {dateStr}
            </p>
          </div>

          {publicAnnouncements && publicAnnouncements.length > 0 && (
            <button
              type="button"
              onClick={() => onOpenAnnouncement && onOpenAnnouncement(publicAnnouncements[0])}
              className="w-full max-w-md p-3.5 rounded-[16px] bg-[#1E1E1E] hover:bg-[#242424] border border-[#292929] hover:border-[#D4AF37]/40 transition-all active:scale-[0.99] flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-[10px] bg-[#30291A] text-[#D4AF37] flex items-center justify-center shrink-0">
                  <Megaphone className="w-4 h-4 stroke-[2]" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${
                      publicAnnouncements[0].urgency === 'URGENT'
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/35'
                        : 'bg-[#30291A] text-[#D4AF37]'
                    }`}>
                      {publicAnnouncements[0].urgency === 'URGENT' ? 'URGENT' : 'PENGUMUMAN'}
                    </span>
                    {publicAnnouncements.length > 1 && (
                      <span className="text-[10px] text-[#8E8C84] font-semibold">
                        +{publicAnnouncements.length - 1} lainnya
                      </span>
                    )}
                  </div>
                  <div className="text-xs sm:text-sm font-semibold text-[#F6F5F2] truncate mt-0.5">
                    {publicAnnouncements[0].title}
                  </div>
                </div>
              </div>
              <span className="px-3 py-1 rounded-[8px] bg-[#2C2922] text-[#D4AF37] text-[11px] font-semibold shrink-0">
                Baca →
              </span>
            </button>
          )}

          {onOpenLeaderboard && (
            <button
              type="button"
              onClick={onOpenLeaderboard}
              className="w-full max-w-md p-3.5 rounded-[16px] bg-[#1E1E1E] hover:bg-[#242424] border border-[#292929] hover:border-[#D4AF37]/40 transition-all active:scale-[0.99] flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-[10px] bg-[#30291A] text-[#D4AF37] flex items-center justify-center shrink-0">
                  <Trophy className="w-4 h-4 stroke-[2]" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs sm:text-sm font-semibold text-[#F6F5F2] block truncate">
                    Leaderboard Staf Terajin
                  </span>
                  <span className="text-[11px] text-[#A9A7A0] block">
                    Papan peringkat &amp; bonus bulanan
                  </span>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-[8px] bg-[#2C2922] text-[#D4AF37] text-[11px] font-semibold shrink-0">
                Live Top 5 →
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setGuideTab('guide');
              setGuideModalOpen(true);
            }}
            className="inline-flex items-center gap-2 text-xs font-medium text-[#A9A7A0] hover:text-[#D4AF37] transition cursor-pointer pt-1"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Panduan Penggunaan &amp; Install PWA</span>
            <ChevronRight className="w-3.5 h-3.5 opacity-70" />
          </button>
        </div>

        <div className="lg:col-span-6 flex justify-center lg:justify-end ag-login-in-delay">
          <div className="keep-rounded w-full max-w-[356px] sm:max-w-[384px] min-w-[280px] bg-[#1E1E1E]/90 backdrop-blur-md border border-[#292929] rounded-[24px] p-6 sm:p-7 shadow-2xl space-y-5 relative overflow-hidden">
            {directToiletLocation && (
              <div className="p-3 bg-[#30291A] border border-[#D4AF37]/35 rounded-[14px] flex items-center space-x-3 text-xs animate-fade-in">
                <div className="w-8 h-8 rounded-[10px] bg-[#D4AF37]/15 text-[#D4AF37] flex items-center justify-center shrink-0">
                  <QrCode className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[#D4AF37] font-bold">Checklist {directToiletLocation.name}</div>
                  <div className="text-[#D7D3C9] text-[11px] truncate">
                    Ketik PIN untuk mengisi checklist otomatis
                  </div>
                </div>
              </div>
            )}

            <div className="text-center space-y-3">
              <label className="text-[11px] font-semibold text-[#A9A7A0] uppercase tracking-[0.18em] block">
                Masukkan PIN Staf (4 Digit)
              </label>

              <div className="flex justify-center items-center space-x-4 py-1.5">
                {[0, 1, 2, 3].map((idx) => {
                  const isFilled = pin.length > idx;
                  return (
                    <div
                      key={idx}
                      className={`w-3.5 h-3.5 rounded-full transition-all duration-200 border ${
                        isFilled
                          ? 'bg-[#D4AF37] border-[#D4AF37] scale-125 shadow-[0_0_12px_rgba(212,175,55,0.65)]'
                          : 'bg-[#171717] border-[#3A3A3A]'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            {error && (
              <div className="bg-rose-500/15 border border-rose-500/40 rounded-[12px] p-3 text-rose-200 text-xs flex items-center space-x-2 animate-shake">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span className="font-semibold">{error}</span>
              </div>
            )}

            <div className="grid grid-cols-3 gap-3.5 justify-items-center pt-1">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
                <button
                  key={num}
                  type="button"
                  disabled={loading}
                  onClick={() => handleNumClick(String(num))}
                  className="w-16 h-16 sm:w-[4.4rem] sm:h-[4.4rem] rounded-full bg-[#171717] hover:bg-[#292929] border border-[#2F2F2F] hover:border-[#D4AF37]/50 text-2xl font-medium text-[#F6F5F2] tabular-nums transition-all duration-150 flex items-center justify-center active:scale-90 active:bg-[#D4AF37] active:text-[#121212] focus:outline-none cursor-pointer select-none"
                >
                  {num}
                </button>
              ))}

              <button
                type="button"
                disabled={loading}
                onClick={handleClear}
                className="w-16 h-16 sm:w-[4.4rem] sm:h-[4.4rem] rounded-full bg-[#171717] hover:bg-[#292929] border border-[#292929] text-[#A9A7A0] hover:text-[#F6F5F2] active:scale-90 transition-all duration-150 flex items-center justify-center text-[11px] font-semibold tracking-wider cursor-pointer select-none"
              >
                Hapus
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => handleNumClick('0')}
                className="w-16 h-16 sm:w-[4.4rem] sm:h-[4.4rem] rounded-full bg-[#171717] hover:bg-[#292929] border border-[#2F2F2F] hover:border-[#D4AF37]/50 text-2xl font-medium text-[#F6F5F2] tabular-nums transition-all duration-150 flex items-center justify-center active:scale-90 active:bg-[#D4AF37] active:text-[#121212] focus:outline-none cursor-pointer select-none"
              >
                0
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={handleBackspace}
                className="w-16 h-16 sm:w-[4.4rem] sm:h-[4.4rem] rounded-full bg-[#171717] hover:bg-[#292929] border border-[#292929] text-[#A9A7A0] hover:text-[#F6F5F2] active:scale-90 transition-all duration-150 flex items-center justify-center cursor-pointer select-none"
                title="Hapus Satu Angka"
              >
                <Delete className="w-5 h-5 stroke-[1.8]" />
              </button>
            </div>

            <p className="text-center text-[11px] text-[#8E8C84] font-medium pt-0.5">
              Otomatis masuk setelah 4 digit
            </p>
          </div>
        </div>
      </div>

      {loading && (
        <div className="sp-loader-root fixed inset-0 z-50 bg-[#121212]/90 backdrop-blur-md flex flex-col items-center justify-center p-6 pointer-events-auto">
          <StaffPortalLoader label="Memverifikasi PIN..." />
        </div>
      )}

      {/* Panduan Penggunaan & Download Aplikasi Modal */}
      {guideModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md animate-fade-in text-slate-100">
          <div className="bg-[#12161f] border-2 border-slate-700/80 rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl flex flex-col max-h-[90vh] animate-scale-up">
            
            {/* Header */}
            <div className="p-4 sm:p-5 bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 border-b border-slate-800 flex items-center justify-between shrink-0">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-2xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-blue-300 shadow-sm">
                  <BookOpen className="w-5 h-5 stroke-[2.5]" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white">Panduan Staff Portal</h3>
                  <p className="text-xs text-blue-300 font-bold">Lucky Cat Billiard &amp; JP Executive Karaoke</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideModalOpen(false)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white transition cursor-pointer"
              >
                <X className="w-5 h-5 stroke-[2.5]" />
              </button>
            </div>

            {/* Tab Switcher */}
            <div className="p-2.5 bg-[#0e121a] border-b border-slate-800 flex space-x-2 shrink-0">
              <button
                type="button"
                onClick={() => setGuideTab('guide')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-black transition flex items-center justify-center space-x-2 cursor-pointer ${
                  guideTab === 'guide'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'bg-[#161b24] text-slate-400 hover:text-white border border-slate-800'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Tata Cara &amp; Fitur</span>
              </button>
              <button
                type="button"
                onClick={() => setGuideTab('install')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-black transition flex items-center justify-center space-x-2 cursor-pointer ${
                  guideTab === 'install'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'bg-[#161b24] text-slate-400 hover:text-white border border-slate-800'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Cara Download di HP</span>
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs text-slate-300 leading-relaxed">
              
              {/* TAB 1: PANDUAN PENGGUNAAN */}
              {guideTab === 'guide' && (
                <div className="space-y-3.5 animate-fade-in">
                  
                  {/* Section 1: Login */}
                  <div className="p-3.5 rounded-2xl bg-[#161b24] border border-slate-800 space-y-1.5">
                    <div className="flex items-center space-x-2 text-blue-400 font-black text-xs">
                      <Lock className="w-4 h-4 shrink-0" />
                      <span>1. Login &amp; Keamanan PIN</span>
                    </div>
                    <p className="text-slate-300">
                      Masukkan <strong>4-Digit PIN pribadi</strong> yang diberikan Manajer. Jaga kerahasiaan PIN Anda dan dilarang membagikan PIN kepada siapa pun.
                    </p>
                  </div>

                  {/* Section 2: Absensi */}
                  <div className="p-3.5 rounded-2xl bg-[#161b24] border border-slate-800 space-y-1.5">
                    <div className="flex items-center space-x-2 text-emerald-400 font-black text-xs">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>2. Absensi Masuk &amp; Pulang (Check-In / Out)</span>
                    </div>
                    <ul className="space-y-1 text-slate-300 list-disc pl-4">
                      <li><strong>Foto Selfie Wajib</strong>: Foto langsung di outlet dengan pencahayaan cukup dan wajah terlihat jelas tanpa masker.</li>
                      <li><strong>GPS &amp; WiFi</strong>: Wajib mengaktifkan GPS dan terhubung ke jaringan outlet.</li>
                      <li><strong>Toleransi Keterlambatan (Grace Period 10 Menit)</strong>: Sistem memberikan toleransi 10 menit dari jam shift Anda. Jika lewat dari 10 menit, wajib mengisi form alasan telat dan foto bukti.</li>
                      <li><strong>Absen Pulang</strong>: Tombol check-out otomatis terbuka <strong>tepat pada jam pulang shift Anda berakhir</strong>. Jangan lupa check-out sebelum pulang.</li>
                    </ul>
                  </div>

                  {/* Section 3: Istirahat & Toilet */}
                  <div className="p-3.5 rounded-2xl bg-[#161b24] border border-slate-800 space-y-1.5">
                    <div className="flex items-center space-x-2 text-amber-400 font-black text-xs">
                      <Coffee className="w-4 h-4 shrink-0" />
                      <span>3. Istirahat &amp; Checklist Toilet (Per 2 Jam)</span>
                    </div>
                    <ul className="space-y-1 text-slate-300 list-disc pl-4">
                      <li><strong>Istirahat</strong>: Bagi shift yang memiliki jam istirahat, tekan tombol <em>Mulai Istirahat</em> saat keluar dan <em>Selesai Istirahat</em> saat kembali bertugas.</li>
                      <li><strong>Scan QR Toilet</strong>: Petugas kebersihan/staf bertugas wajib scan QR di masing-masing toilet <strong>tiap 2 jam sekali</strong> untuk verifikasi kebersihan berkala.</li>
                    </ul>
                  </div>

                  {/* Section 4: Pengajuan & Poin */}
                  <div className="p-3.5 rounded-2xl bg-[#161b24] border border-slate-800 space-y-1.5">
                    <div className="flex items-center space-x-2 text-rose-400 font-black text-xs">
                      <FileText className="w-4 h-4 shrink-0" />
                      <span>4. Pengajuan Izin/Cuti &amp; Sistem Poin</span>
                    </div>
                    <ul className="space-y-1 text-slate-300 list-disc pl-4">
                      <li><strong>Pengajuan</strong>: Izin, Cuti, Sakit (wajib surat dokter), dan Pulang Awal diajukan via tombol <em>Pengajuan</em> untuk ditinjau oleh Manajer.</li>
                      <li><strong>Siklus Poin (Cut-off Tgl 16)</strong>: Poin pelanggaran dan poin plus dihitung dari <strong>tanggal 16 s/d tanggal 15 bulan berikutnya</strong>, dan reset otomatis ke 0 setiap tanggal 16.</li>
                    </ul>
                  </div>

                  {/* Section 5: Peraturan Tegas */}
                  <div className="p-3.5 rounded-2xl bg-rose-950/40 border border-rose-500/40 space-y-1.5 text-rose-200">
                    <div className="flex items-center space-x-2 font-black text-xs text-rose-300">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      <span>5. Peraturan &amp; Sanksi Tegas</span>
                    </div>
                    <p className="text-[11px] leading-relaxed">
                      • <strong>Dilarang keras titip absen</strong> atau memalsukan lokasi/foto (dikenakan sanksi Surat Peringatan / SP).<br />
                      • Jika lupa check-out, sistem otomatis menutup sesi pada <strong>cut-off pukul 07:00 WITA</strong> dengan status pelanggaran lupa absen pulang.
                    </p>
                  </div>

                </div>
              )}

              {/* TAB 2: CARA DOWNLOAD PWA */}
              {guideTab === 'install' && (
                <div className="space-y-4 animate-fade-in">
                  
                  {/* Android Chrome */}
                  <div className="p-4 rounded-2xl bg-[#161b24] border border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-black text-xs text-emerald-400 flex items-center gap-1.5">
                        🤖 Pengguna Android (Google Chrome)
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-500/30">
                        Rekomendasi
                      </span>
                    </div>
                    <ol className="space-y-2 text-slate-300 list-decimal pl-4">
                      <li>Buka link Staff Portal menggunakan browser <strong>Google Chrome</strong>.</li>
                      <li>Di pojok kanan atas, tekan icon <strong>Titik Tiga ( ⋮ )</strong>.</li>
                      <li>Pilih menu <strong>"Instal Aplikasi"</strong> atau <strong>"Tambahkan ke Layar Utama" (Add to Home screen)</strong>.</li>
                      <li>Tekan <strong>"Instal" / "Tambah"</strong> pada kotak konfirmasi.</li>
                      <li>Icon aplikasi Staff Portal akan langsung muncul di menu utama HP Anda seperti aplikasi biasa.</li>
                    </ol>
                  </div>

                  {/* iPhone Safari */}
                  <div className="p-4 rounded-2xl bg-[#161b24] border border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-black text-xs text-blue-400 flex items-center gap-1.5">
                        🍎 Pengguna iPhone / iPad (Safari)
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-950 text-blue-300 border border-blue-500/30">
                        Wajib Safari
                      </span>
                    </div>
                    <ol className="space-y-2 text-slate-300 list-decimal pl-4">
                      <li>Buka link Staff Portal <strong>wajib menggunakan browser Safari</strong> (bukan dari Chrome atau browser dalam WhatsApp).</li>
                      <li>Di bagian bawah tengah layar, tekan tombol <strong>Share</strong> (icon kotak dengan panah ke atas <span className="font-mono">[↑]</span>).</li>
                      <li>Gulir ke bawah dan pilih menu <strong>"Add to Home Screen" (Tambahkan ke Layar Utama / icon ⊞)</strong>.</li>
                      <li>Di pojok kanan atas layar, tekan tombol <strong>"Add" (Tambah)</strong>.</li>
                      <li>Aplikasi siap dibuka langsung dari layar depan iPhone Anda.</li>
                    </ol>
                  </div>

                  {/* Izin Akses */}
                  <div className="p-3 rounded-2xl bg-amber-950/40 border border-amber-500/40 text-amber-200 text-[11px] leading-relaxed">
                    <strong>PENTING:</strong> Saat pertama kali membuka aplikasi, pastikan memilih <strong>"Izinkan"</strong> saat browser meminta izin <strong>Kamera</strong> dan <strong>Lokasi (GPS)</strong> agar absensi selfie dan scan QR berjalan lancar.
                  </div>

                </div>
              )}

            </div>

            {/* Footer */}
            <div className="p-3 bg-[#0e121a] border-t border-slate-800 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setGuideModalOpen(false)}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-xs transition cursor-pointer shadow-md shadow-blue-600/30"
              >
                Tutup Panduan
              </button>
            </div>

          </div>
        </div>
      )}
    </div>
  );
}
