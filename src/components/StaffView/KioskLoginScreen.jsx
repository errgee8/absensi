import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Lock, Delete, AlertCircle, QrCode, Megaphone, BookOpen, X } from 'lucide-react';
import LiveWitaClock from '../Common/LiveWitaClock';
import '../../styles/portalTheme.css';

function getStoredTheme() {
  if (typeof window === 'undefined') return 'dark';
  return window.localStorage.getItem('rz_manager_theme') || 'dark';
}

function SpMonogram({ className = 'w-16 h-auto' }) {
  return (
    <svg viewBox="0 0 120 84" fill="none" className={className} aria-label="Staff Portal Logo">
      <rect x="61" y="21" width="10.5" height="18.5" rx="0.5" stroke="var(--sp-accent)" strokeWidth="2.2" />
      <rect x="61" y="50" width="10.5" height="17.5" rx="0.5" stroke="var(--sp-accent)" strokeWidth="2.2" />
      <path d="M52 44.5C50 40 44.5 38.5 38.5 37.5C29.5 36 22 33 22 23.5C22 13.5 30 7.5 44 7.5H77C92 7.5 101 15 101 26.5C101 38 92 45 77 45H66C60.5 45 57.5 47 54 51.5C49 58 43 62 33.5 62C25 62 18.5 58.5 14 54" stroke="var(--sp-accent)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M56 36.5C51.5 32.5 45.5 30.8 40 30C33.5 29 30 27 30 22.8C30 18.2 34 15.5 43.5 15.5H76.5C86 15.5 92.5 19.5 92.5 26.5C92.5 33.5 86 37 76.5 37H65C58 37 52.5 39.5 47.5 46C43 51.8 39 54 33.5 54C28 54 23 51.8 19.5 48.2" stroke="var(--sp-accent)" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M14 54L19.5 48.2" stroke="var(--sp-accent)" strokeWidth="2.3" strokeLinecap="round" />
    </svg>
  );
}

export default function KioskLoginScreen({
  pin,
  setPin,
  onLogin,
  onOpenAdminAuth,
  loading,
  error,
  directToiletLocation,
  publicAnnouncements = [],
  onOpenAnnouncement
}) {
  const theme = getStoredTheme();
  const [liveTime, setLiveTime] = useState(() => new Date());
  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [guideTab, setGuideTab] = useState('install');
  const [peeking, setPeeking] = useState({ idx: -1, digit: '', nonce: 0 });
  const [pressedKey, setPressedKey] = useState(null);
  const peekTimerRef = useRef(null);
  const pressTimerRef = useRef(null);

  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) setLiveTime(new Date());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    return () => {
      clearTimeout(peekTimerRef.current);
      clearTimeout(pressTimerRef.current);
    };
  }, []);

  const dateStr = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar',
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  }).format(liveTime);

  const spawnRipple = (btnEl, clientX, clientY) => {
    if (!btnEl) return;
    const rect = btnEl.getBoundingClientRect();
    const r = document.createElement('span');
    r.className = 'sp-key-ripple';
    r.style.left = `${clientX !== undefined ? clientX - rect.left : rect.width / 2}px`;
    r.style.top = `${clientY !== undefined ? clientY - rect.top : rect.height / 2}px`;
    btnEl.appendChild(r);
    setTimeout(() => r.remove(), 500);
  };

  const triggerKeyFeedback = useCallback((k) => {
    setPressedKey(k);
    clearTimeout(pressTimerRef.current);
    pressTimerRef.current = setTimeout(() => setPressedKey(null), 150);
  }, []);

  const handleDigitInput = useCallback((val, btnEl = null, ev = null) => {
    if (loading) return;
    triggerKeyFeedback(val);
    if (btnEl) spawnRipple(btnEl, ev?.clientX, ev?.clientY);
    if (pin.length >= 4) return;

    const idx = pin.length;
    const nextPin = pin + val;
    setPin(nextPin);
    setPeeking({ idx, digit: val, nonce: Date.now() });
    clearTimeout(peekTimerRef.current);
    peekTimerRef.current = setTimeout(() => {
      setPeeking((prev) => (prev.idx === idx ? { idx: -1, digit: '', nonce: prev.nonce } : prev));
    }, 220);

    if (nextPin.length === 4) {
      onLogin(nextPin);
    }
  }, [loading, pin, setPin, onLogin, triggerKeyFeedback]);

  const handleBackspace = useCallback((btnEl = null, ev = null) => {
    if (loading) return;
    triggerKeyFeedback('B');
    if (btnEl) spawnRipple(btnEl, ev?.clientX, ev?.clientY);
    setPeeking({ idx: -1, digit: '', nonce: Date.now() });
    setPin((prev) => prev.slice(0, -1));
  }, [loading, setPin, triggerKeyFeedback]);

  const handleClear = useCallback((btnEl = null, ev = null) => {
    if (loading) return;
    triggerKeyFeedback('C');
    if (btnEl) spawnRipple(btnEl, ev?.clientX, ev?.clientY);
    setPeeking({ idx: -1, digit: '', nonce: Date.now() });
    setPin('');
  }, [loading, setPin, triggerKeyFeedback]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (guideModalOpen) {
        if (e.key === 'Escape') setGuideModalOpen(false);
        return;
      }
      if (loading) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const isEditable = (el) => {
        if (!el || !el.tagName) return false;
        const tag = el.tagName.toUpperCase();
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
      };
      if (isEditable(e.target) || isEditable(document.activeElement)) return;
      if (document.querySelector('[aria-modal="true"], [role="dialog"]')) return;
      if (e.key >= '0' && e.key <= '9') {
        handleDigitInput(e.key);
      } else if (e.key === 'Backspace') {
        handleBackspace();
      } else if (e.key === 'Escape') {
        handleClear();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [loading, guideModalOpen, handleDigitInput, handleBackspace, handleClear]);

  const latestAnn = publicAnnouncements?.[0] || null;

  return (
    <div className="sp-nb relative min-h-[calc(100vh-3rem)] flex items-center justify-center px-5 sm:px-8 py-14 sm:py-10" data-theme={theme}>
      <div
        aria-hidden="true"
        className="sp-login-backdrop pointer-events-none fixed inset-0 z-0"
      />
      {onOpenAdminAuth && (
        <button
          type="button"
          onClick={onOpenAdminAuth}
          aria-label="Akses terkunci"
          title="Akses Manager"
          className="fixed top-4 right-4 z-30 w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer hover:scale-105 active:scale-95"
          style={{
            background: 'var(--sp-surface)',
            border: '1px solid var(--sp-border)',
            color: 'var(--sp-muted)'
          }}
        >
          <Lock className="w-4 h-4" />
        </button>
      )}

      <div className="w-full max-w-[1000px] grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center relative z-10">
        <section className="lg:col-span-7 flex flex-col items-center lg:items-start text-center lg:text-left gap-6">
          <div className="flex items-center gap-4">
            <SpMonogram className="w-[68px] h-auto shrink-0" />
            <div className="text-left">
              <h1 className="text-[28px] sm:text-[30px] font-extrabold tracking-[-0.03em] leading-[1.08]" style={{ color: 'var(--sp-ink)' }}>
                Staff Portal
              </h1>
              <p className="text-[13px] font-semibold mt-0.5" style={{ color: 'var(--sp-accent)' }}>
                Made by : Ryan Gerrit
              </p>
              <p className="text-[12.5px]" style={{ color: 'var(--sp-muted)' }}>
                For : Lucky Cat Billiard &amp; JPE Karaoke
              </p>
            </div>
          </div>

          <div>
            <div
              className="font-mono text-[42px] sm:text-[54px] font-semibold tracking-[-0.03em] leading-none tabular-nums flex items-baseline justify-center lg:justify-start"
              style={{ color: 'var(--sp-accent)' }}
            >
              <LiveWitaClock separator="." suffixClassName="text-[14px] font-medium tracking-[0.08em] ml-2 text-[var(--sp-muted)]" />
            </div>
            <p className="text-[15px] font-semibold mt-2" style={{ color: 'var(--sp-ink)' }}>
              {dateStr}
            </p>
          </div>

          <div className="w-full max-w-[490px] flex flex-col gap-3">
            {latestAnn && (
              <button
                type="button"
                onClick={() => onOpenAnnouncement && onOpenAnnouncement(latestAnn)}
                className="w-full flex items-center gap-3.5 p-4 rounded-[20px] text-left cursor-pointer transition-all hover:-translate-y-[1px] active:scale-[0.99]"
                style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
              >
                <div
                  className="w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0"
                  style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}
                >
                  <Megaphone className="w-5 h-5 stroke-[2]" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                    <span
                      className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] px-2 py-0.5 rounded-full"
                      style={latestAnn.urgency === 'URGENT'
                        ? { background: 'rgba(225,29,72,0.16)', color: '#fb7185' }
                        : { background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}
                    >
                      {latestAnn.urgency === 'URGENT' ? 'URGENT' : 'PENGUMUMAN'}
                    </span>
                    {publicAnnouncements.length > 1 && (
                      <span className="text-[11px]" style={{ color: 'var(--sp-muted)' }}>
                        +{publicAnnouncements.length - 1} lainnya
                      </span>
                    )}
                  </div>
                  <div className="text-[14px] font-semibold truncate" style={{ color: 'var(--sp-ink)' }}>
                    {latestAnn.title}
                  </div>
                </div>
                <span
                  className="px-3.5 py-1.5 rounded-full text-[12px] font-semibold shrink-0"
                  style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}
                >
                  Baca →
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setGuideTab('install');
                setGuideModalOpen(true);
              }}
              className="w-full flex items-center gap-3.5 p-4 rounded-[20px] text-left cursor-pointer transition-all hover:-translate-y-[1px] active:scale-[0.99]"
              style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
            >
              <div
                className="w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0"
                style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}
              >
                <BookOpen className="w-5 h-5 stroke-[2]" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[14px] font-semibold truncate" style={{ color: 'var(--sp-ink)' }}>
                  Panduan Penggunaan &amp; Install PWA
                </div>
                <div className="text-[12px] mt-0.5 truncate" style={{ color: 'var(--sp-muted)' }}>
                  Cara pasang aplikasi di HP &amp; aturan absen shift
                </div>
              </div>
              <span
                className="px-3.5 py-1.5 rounded-full text-[12px] font-semibold shrink-0"
                style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}
              >
                Buka →
              </span>
            </button>
          </div>
        </section>

        <section className="lg:col-span-5 flex justify-center lg:justify-end">
          <div
            className="w-full max-w-[388px] rounded-[28px] p-7 shadow-2xl flex flex-col items-center gap-4"
            style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
          >
            {directToiletLocation && (
              <div
                className="w-full p-3 rounded-[14px] flex items-center gap-3 text-xs"
                style={{ background: 'var(--sp-soft)', border: '1px solid rgba(127,167,214,0.3)' }}
              >
                <QrCode className="w-4 h-4 shrink-0" style={{ color: 'var(--sp-accent)' }} />
                <div className="min-w-0">
                  <div className="font-bold truncate" style={{ color: 'var(--sp-accent)' }}>
                    Checklist {directToiletLocation.name}
                  </div>
                  <div className="text-[11px] truncate" style={{ color: 'var(--sp-muted)' }}>
                    Ketik PIN untuk mengisi checklist otomatis
                  </div>
                </div>
              </div>
            )}

            <div className="text-center">
              <h2 className="text-[19px] font-bold tracking-[-0.02em]" style={{ color: 'var(--sp-ink)' }}>
                Masukkan PIN Anda
              </h2>
              <p className="text-[12px] mt-0.5" style={{ color: 'var(--sp-muted)' }}>
                Otomatis masuk setelah 4 digit
              </p>
            </div>

            <div className={`sp-pin-slots flex items-center justify-center gap-3 h-9 ${pin.length === 4 ? 'complete' : ''}`}>
              {[0, 1, 2, 3].map((idx) => {
                const isFilled = pin.length > idx;
                const isPeek = peeking.idx === idx;
                return (
                  <div
                    key={`${idx}-${isPeek ? peeking.nonce : 's'}`}
                    className={`sp-pin-slot ${isFilled ? 'filled' : ''} ${isPeek ? 'peeking pop' : ''}`}
                  >
                    {isPeek && <span className="sp-pin-ring" />}
                    {isPeek && <span className="sp-pin-peek">{peeking.digit}</span>}
                  </div>
                );
              })}
            </div>

            <div className="w-[160px] h-[2px] rounded-full overflow-hidden -mt-2" style={{ background: 'var(--sp-soft)' }}>
              <div
                className="h-full w-full transition-transform duration-200"
                style={{
                  background: 'var(--sp-accent)',
                  transformOrigin: 'left center',
                  transform: `scaleX(${pin.length / 4})`
                }}
              />
            </div>

            {error && (
              <div className="w-full rounded-[12px] p-3 text-xs flex items-center gap-2 bg-rose-500/15 border border-rose-500/35 text-rose-300 animate-shake">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span className="font-semibold">{error}</span>
              </div>
            )}

            <div className="w-full grid grid-cols-3 gap-2.5 pt-1">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
                <button
                  key={num}
                  type="button"
                  disabled={loading}
                  onClick={(e) => handleDigitInput(num, e.currentTarget, e)}
                  className={`sp-key-btn h-[54px] rounded-[16px] font-mono text-[18px] font-medium cursor-pointer select-none disabled:opacity-50 ${pressedKey === num ? 'pressed' : ''}`}
                  style={{ background: 'var(--sp-surface-muted)', border: '1px solid var(--sp-border)', color: 'var(--sp-ink)' }}
                >
                  {num}
                </button>
              ))}

              <button
                type="button"
                disabled={loading}
                onClick={(e) => handleClear(e.currentTarget, e)}
                className={`sp-key-btn h-[54px] rounded-[16px] text-[12.5px] font-medium cursor-pointer select-none disabled:opacity-50 ${pressedKey === 'C' ? 'pressed' : ''}`}
                style={{ background: 'transparent', border: '1px solid transparent', color: 'var(--sp-muted)' }}
              >
                Hapus
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={(e) => handleDigitInput('0', e.currentTarget, e)}
                className={`sp-key-btn h-[54px] rounded-[16px] font-mono text-[18px] font-medium cursor-pointer select-none disabled:opacity-50 ${pressedKey === '0' ? 'pressed' : ''}`}
                style={{ background: 'var(--sp-surface-muted)', border: '1px solid var(--sp-border)', color: 'var(--sp-ink)' }}
              >
                0
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={(e) => handleBackspace(e.currentTarget, e)}
                className={`sp-key-btn h-[54px] rounded-[16px] flex items-center justify-center cursor-pointer select-none disabled:opacity-50 ${pressedKey === 'B' ? 'pressed' : ''}`}
                style={{ background: 'transparent', border: '1px solid transparent', color: 'var(--sp-muted)' }}
                title="Hapus Satu Angka"
              >
                <Delete className="w-5 h-5 stroke-[1.8]" />
              </button>
            </div>

            <div className="font-mono text-[11px] pt-1" style={{ color: 'var(--sp-muted)' }}>
              {loading ? 'Memverifikasi PIN…' : `${pin.length} / 4 digit`}
            </div>
          </div>
        </section>
      </div>

      {loading && (
        <div
          className="sp-nb sp-loader-root fixed inset-0 z-50 flex flex-col items-center justify-center p-6"
          data-theme={theme}
          style={{ background: 'var(--sp-page)', border: 'none' }}
        >
          <div className="sp-portal-mesh" aria-hidden="true" />
          <div className="relative z-10 flex flex-col items-center" style={{ background: 'transparent', border: 'none' }}>
            <div className="relative w-[320px] max-w-[88vw] h-[160px] flex items-center justify-center mb-3">
              <svg className="sp-orbit-back" viewBox="0 0 320 160" fill="none" aria-hidden="true">
                <g transform="rotate(-11 160 80)">
                  <path d="M 18 80 A 142 44 0 0 1 302 80" stroke="var(--sp-orbit-back)" strokeWidth="1" />
                  <path className="sp-orbit-flow" d="M 18 80 A 142 44 0 0 1 302 80" stroke="var(--sp-accent)" strokeWidth="1.4" strokeLinecap="round" opacity="0.55" />
                </g>
              </svg>
              <div className="sp-logo-float-crisp">
                <svg viewBox="0 0 120 84" fill="none" className="w-[104px] h-auto overflow-visible" aria-label="Staff Portal Logo">
                  <defs>
                    <linearGradient id="spVerifyGrad" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="120" y2="84">
                      <stop offset="0%" stopColor={theme === 'light' ? '#1e3a5f' : '#7fa7d6'} />
                      <stop offset="50%" stopColor={theme === 'light' ? '#2563eb' : '#dbeafe'} />
                      <stop offset="100%" stopColor={theme === 'light' ? '#0f295e' : '#4f739e'} />
                      <animateTransform attributeName="gradientTransform" type="translate" values="-36 0; 36 0; -36 0" dur="3.6s" repeatCount="indefinite" />
                    </linearGradient>
                  </defs>
                  <rect x="61" y="21" width="10.5" height="18.5" rx="0.5" stroke="url(#spVerifyGrad)" strokeWidth="2.1" />
                  <rect x="61" y="50" width="10.5" height="17.5" rx="0.5" stroke="url(#spVerifyGrad)" strokeWidth="2.1" />
                  <path d="M52 44.5C50 40 44.5 38.5 38.5 37.5C29.5 36 22 33 22 23.5C22 13.5 30 7.5 44 7.5H77C92 7.5 101 15 101 26.5C101 38 92 45 77 45H66C60.5 45 57.5 47 54 51.5C49 58 43 62 33.5 62C25 62 18.5 58.5 14 54" stroke="url(#spVerifyGrad)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M56 36.5C51.5 32.5 45.5 30.8 40 30C33.5 29 30 27 30 22.8C30 18.2 34 15.5 43.5 15.5H76.5C86 15.5 92.5 19.5 92.5 26.5C92.5 33.5 86 37 76.5 37H65C58 37 52.5 39.5 47.5 46C43 51.8 39 54 33.5 54C28 54 23 51.8 19.5 48.2" stroke="url(#spVerifyGrad)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M14 54L19.5 48.2" stroke="url(#spVerifyGrad)" strokeWidth="2.2" strokeLinecap="round" />
                </svg>
              </div>
              <svg className="sp-orbit-front" viewBox="0 0 320 160" fill="none" aria-hidden="true">
                <g transform="rotate(-11 160 80)">
                  <path d="M 302 80 A 142 44 0 0 1 18 80" stroke="var(--sp-orbit-front)" strokeWidth="1" />
                  <path className="sp-orbit-flow" d="M 302 80 A 142 44 0 0 1 18 80" stroke="var(--sp-accent)" strokeWidth="1.5" strokeLinecap="round" opacity="0.72" />
                </g>
              </svg>
            </div>

            <div className="w-[210px] h-[2.5px] rounded-full overflow-hidden mb-3" style={{ background: 'var(--sp-soft)' }}>
              <div className="sp-verify-glide" />
            </div>

            <p className="font-mono text-[11.5px] flex items-center" style={{ color: 'var(--sp-muted)' }}>
              <span className="sp-portal-dot" />
              <span>Memverifikasi PIN…</span>
            </p>
          </div>
        </div>
      )}

      {guideModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Panduan Penggunaan dan Install PWA"
          onClick={() => setGuideModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[620px] max-h-[88vh] rounded-[26px] overflow-hidden shadow-2xl flex flex-col"
            style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)', color: 'var(--sp-ink)' }}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-4" style={{ borderBottom: '1px solid var(--sp-border)' }}>
              <div className="flex items-center gap-3">
                <div
                  className="w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0"
                  style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}
                >
                  <BookOpen className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-[16px] font-bold tracking-[-0.02em]">Panduan Penggunaan &amp; Install PWA</h3>
                  <p className="text-[12px]" style={{ color: 'var(--sp-muted)' }}>
                    Pasang di layar utama HP agar akses absen lebih cepat
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideModalOpen(false)}
                className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition hover:opacity-80"
                style={{ background: 'var(--sp-surface-muted)', border: '1px solid var(--sp-border)', color: 'var(--sp-muted)' }}
                aria-label="Tutup panduan"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2 px-5 pt-4">
              {[
                { id: 'install', label: 'Install di HP' },
                { id: 'rules', label: 'Aturan Absen' },
                { id: 'tips', label: 'Tips & Kendala' }
              ].map((t) => {
                const isAct = guideTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setGuideTab(t.id)}
                    className="px-4 py-1.5 rounded-full text-[12.5px] font-semibold cursor-pointer transition-colors"
                    style={isAct
                      ? { background: 'var(--sp-ink)', color: 'var(--sp-bg)', border: '1px solid var(--sp-ink)' }
                      : { background: 'var(--sp-surface-muted)', color: 'var(--sp-muted)', border: '1px solid var(--sp-border)' }}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="p-5 overflow-y-auto space-y-3">
              {guideTab === 'install' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-4 rounded-[18px] space-y-3" style={{ background: 'var(--sp-surface-muted)', border: '1px solid var(--sp-border)' }}>
                    <div className="flex items-center justify-between text-[13.5px] font-bold">
                      <span>Android</span>
                      <span className="font-mono text-[10px] px-2 py-0.5 rounded-full" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>Chrome</span>
                    </div>
                    {[
                      'Buka Staff Portal lewat Google Chrome.',
                      'Ketuk menu titik tiga (⋮) di kanan atas browser.',
                      'Pilih Tambahkan ke layar utama / Install aplikasi.',
                      'Buka ikon SP langsung dari layar utama HP.'
                    ].map((txt, i) => (
                      <div key={i} className="flex items-start gap-2.5 text-[12.5px] leading-relaxed">
                        <span className="w-5 h-5 rounded-full font-mono text-[11px] font-semibold flex items-center justify-center shrink-0 mt-0.5" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                          {i + 1}
                        </span>
                        <span>{txt}</span>
                      </div>
                    ))}
                  </div>

                  <div className="p-4 rounded-[18px] space-y-3" style={{ background: 'var(--sp-surface-muted)', border: '1px solid var(--sp-border)' }}>
                    <div className="flex items-center justify-between text-[13.5px] font-bold">
                      <span>iPhone</span>
                      <span className="font-mono text-[10px] px-2 py-0.5 rounded-full" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>Safari</span>
                    </div>
                    {[
                      'Wajib buka lewat Safari (bukan WhatsApp/IG).',
                      'Ketuk ikon Bagikan (Share) di bar bawah.',
                      'Gulir lalu pilih Add to Home Screen.',
                      'Ketuk Add — ikon aplikasi langsung terpasang.'
                    ].map((txt, i) => (
                      <div key={i} className="flex items-start gap-2.5 text-[12.5px] leading-relaxed">
                        <span className="w-5 h-5 rounded-full font-mono text-[11px] font-semibold flex items-center justify-center shrink-0 mt-0.5" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                          {i + 1}
                        </span>
                        <span>{txt}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {guideTab === 'rules' && (
                <div className="space-y-3">
                  {[
                    { num: '1', title: 'Check-In & Grace Period 10 Menit', desc: 'Toleransi keterlambatan dan pulang awal adalah 10 menit dari jadwal shift. Lewat dari itu tercatat untuk ditinjau Manager.' },
                    { num: '2', title: 'Aturan Istirahat (LuckyCat vs JP Karaoke)', desc: 'LuckyCat: wajib input kode izin break saat mulai & selesai istirahat. JP Karaoke: kebijakan tanpa break aktif selama shift.' },
                    { num: '3', title: 'Izin, Sakit & Tukar Shift', desc: 'Ajukan langsung dari dalam dashboard setelah login menggunakan 4-digit PIN. Lampirkan bukti/surat agar cepat di-ACC Captain/Manager.' }
                  ].map((item) => (
                    <div key={item.num} className="flex items-start gap-3 p-4 rounded-[18px]" style={{ background: 'var(--sp-surface-muted)', border: '1px solid var(--sp-border)' }}>
                      <span className="w-6 h-6 rounded-full font-mono text-[11px] font-semibold flex items-center justify-center shrink-0 mt-0.5" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                        {item.num}
                      </span>
                      <div>
                        <div className="text-[13.5px] font-bold mb-0.5">{item.title}</div>
                        <div className="text-[12.5px] leading-relaxed" style={{ color: 'var(--sp-muted)' }}>{item.desc}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {guideTab === 'tips' && (
                <div className="space-y-3">
                  {[
                    { num: '!', title: 'PIN Ditolak / Lupa PIN', desc: 'Pastikan mengetik 4 digit PIN pribadi dengan benar. Jika lupa atau akun belum aktif, hubungi Captain atau Operational Manager.' },
                    { num: '↻', title: 'Tampilan Lama Belum Berubah', desc: 'Tutup aplikasi sepenuhnya lalu buka kembali, atau tarik layar ke bawah untuk refresh agar versi terbaru otomatis termuat.' },
                    { num: '✓', title: 'Aktifkan Notifikasi & Izin Kamera/Lokasi', desc: 'Izinkan akses kamera, lokasi, dan notifikasi saat pertama kali check-in agar pengingat shift dan validasi absen berjalan lancar.' }
                  ].map((item) => (
                    <div key={item.title} className="flex items-start gap-3 p-4 rounded-[18px]" style={{ background: 'var(--sp-surface-muted)', border: '1px solid var(--sp-border)' }}>
                      <span className="w-6 h-6 rounded-full font-mono text-[11px] font-semibold flex items-center justify-center shrink-0 mt-0.5" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                        {item.num}
                      </span>
                      <div>
                        <div className="text-[13.5px] font-bold mb-0.5">{item.title}</div>
                        <div className="text-[12.5px] leading-relaxed" style={{ color: 'var(--sp-muted)' }}>{item.desc}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 px-5 py-3.5" style={{ borderTop: '1px solid var(--sp-border)', background: 'var(--sp-surface-muted)' }}>
              <span className="text-[12px]" style={{ color: 'var(--sp-muted)' }}>
                Notifikasi shift &amp; roster dikirim otomatis
              </span>
              <button
                type="button"
                onClick={() => setGuideModalOpen(false)}
                className="px-4 py-2 rounded-full text-[12.5px] font-semibold text-white cursor-pointer"
                style={{ background: 'linear-gradient(135deg, #4f739e 0%, #2c4a70 100%)' }}
              >
                Mengerti
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
