import React, { useEffect, useRef, useState } from 'react';
import '../../styles/portalTheme.css';

function getStoredTheme() {
  if (typeof window === 'undefined') return 'dark';
  return window.localStorage.getItem('rz_manager_theme') || 'dark';
}

export function ManagerModuleSkeleton({ fullScreen = false, label = 'Memuat modul…' }) {
  const theme = getStoredTheme();
  return (
    <div
      className={`sp-nb ${fullScreen ? 'min-h-screen flex items-center justify-center p-6' : 'py-2'}`}
      data-theme={theme}
      style={fullScreen ? { background: 'var(--sp-bg)' } : undefined}
    >
      <div className={`w-full ${fullScreen ? 'max-w-5xl' : ''} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="sp-skel h-8 w-28 rounded-full" />
            <div className="sp-skel h-8 w-24 rounded-full" />
            <div className="sp-skel h-8 w-32 rounded-full" />
          </div>
          <div className="flex items-center gap-2 text-[11px] font-mono" style={{ color: 'var(--sp-muted)' }}>
            <span className="sp-portal-dot" />
            <span>{label}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-24 rounded-[20px] p-4 flex flex-col justify-between"
              style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
            >
              <div className="sp-skel h-3 w-20" />
              <div className="sp-skel h-6 w-28" />
            </div>
          ))}
        </div>

        <div
          className="rounded-[22px] p-4 space-y-3"
          style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
        >
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-11 rounded-[14px] px-3.5 flex items-center gap-3"
              style={{ background: 'var(--sp-surface-muted)', border: '1px solid var(--sp-border)' }}
            >
              <div className="sp-skel w-7 h-7 rounded-full shrink-0" />
              <div className="sp-skel h-3 w-40 max-w-[50%]" />
              <div className="sp-skel h-5 w-20 rounded-full ml-auto shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function PortalWelcomeScreen({ isReady = true, onComplete }) {
  const theme = getStoredTheme();
  const canvasRef = useRef(null);
  const warpTRef = useRef(0);
  const doneRef = useRef(false);
  const [pct, setPct] = useState(0);
  const [statusText, setStatusText] = useState('Menyiapkan data…');
  const [isWarping, setIsWarping] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return undefined;

    const streaks = Array.from({ length: 84 }, () => {
      const angle = Math.random() * Math.PI * 2;
      return {
        cos: Math.cos(angle),
        sin: Math.sin(angle),
        radius: 0.05 + Math.random() * 0.85,
        speed: 0.7 + Math.random() * 1.1
      };
    });

    let cw = 0;
    let ch = 0;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      cw = Math.max(1, window.innerWidth);
      ch = Math.max(1, window.innerHeight);
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const easeOutCubic = (x) => 1 - Math.pow(1 - x, 3);
    const waveStart = performance.now();
    let rafId = null;
    const isDark = theme !== 'light';

    const draw = (now) => {
      if (doneRef.current) return;
      const t = (now - waveStart) / 1000;
      const warpT = warpTRef.current;

      ctx.clearRect(0, 0, cw, ch);
      const cx = cw * 0.5;
      const cy = ch * 0.48;
      const maxDist = Math.hypot(cx, cy) * 1.1;

      const waveAlpha = Math.max(0, 1 - warpT * 2.2);
      if (waveAlpha > 0.02) {
        const spacingX = 36;
        const spacingY = 34;
        const cols = Math.ceil(cw / spacingX) + 1;
        const rows = Math.ceil(ch / spacingY) + 1;
        ctx.fillStyle = isDark ? 'rgba(130, 172, 224, 0.28)' : 'rgba(67, 105, 150, 0.22)';
        ctx.globalAlpha = waveAlpha;
        ctx.beginPath();
        for (let r = 0; r < rows; r++) {
          const baseY = r * spacingY;
          for (let c = 0; c < cols; c++) {
            const baseX = c * spacingX;
            const y = baseY + Math.sin(baseX * 0.011 + t * 1.15 + baseY * 0.004) * 12 + Math.cos(baseY * 0.014 - t * 0.85) * 7;
            const rad = 1.0 + (Math.sin(baseX * 0.012 + t * 1.15) + 1) * 0.55;
            ctx.moveTo(baseX + rad, y);
            ctx.arc(baseX, y, rad, 0, Math.PI * 2);
          }
        }
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      if (warpT > 0.01) {
        const p = easeOutCubic(warpT);
        const alpha = Math.min(1, warpT * 3.2) * (1 - Math.pow(warpT, 2.2)) * (isDark ? 0.72 : 0.48);
        if (alpha > 0.01) {
          ctx.strokeStyle = isDark ? `rgba(170, 210, 255, ${alpha.toFixed(3)})` : `rgba(43, 86, 148, ${alpha.toFixed(3)})`;
          ctx.lineCap = 'round';
          ctx.lineWidth = 1.5 + p * 0.8;
          ctx.beginPath();
          for (let i = 0; i < streaks.length; i++) {
            const s = streaks[i];
            const head = s.radius + p * s.speed * 1.15;
            const tail = Math.max(0.01, head - (0.04 + p * 0.24 * s.speed));
            ctx.moveTo(cx + s.cos * tail * maxDist, cy + s.sin * tail * maxDist);
            ctx.lineTo(cx + s.cos * head * maxDist, cy + s.sin * head * maxDist);
          }
          ctx.stroke();
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [theme]);

  useEffect(() => {
    const duration = 3000;
    const start = performance.now();
    let tickRaf = null;
    let warpRaf = null;
    let waitTimer = null;
    let endTimer = null;
    let startedWarp = false;

    const startWarp = () => {
      if (startedWarp) return;
      startedWarp = true;
      setIsWarping(true);
      const wStart = performance.now();
      const wDur = 920;
      const animateWarp = (wn) => {
        const w = Math.min(1, (wn - wStart) / wDur);
        warpTRef.current = w;
        if (w < 1) {
          warpRaf = requestAnimationFrame(animateWarp);
        } else {
          endTimer = setTimeout(() => {
            doneRef.current = true;
            onComplete?.();
          }, 160);
        }
      };
      warpRaf = requestAnimationFrame(animateWarp);
    };

    const tick = (now) => {
      const elapsed = Math.min(duration, now - start);
      const nextPct = Math.round((elapsed / duration) * 100);
      setPct(nextPct);
      if (nextPct < 38) setStatusText('Menyiapkan data…');
      else if (nextPct < 76) setStatusText('Menyinkronkan absensi & roster…');
      else if (nextPct < 99) setStatusText('Hampir siap…');
      else setStatusText('Ready');

      if (elapsed < duration) {
        tickRaf = requestAnimationFrame(tick);
      } else {
        waitTimer = setTimeout(startWarp, 180);
      }
    };

    tickRaf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(tickRaf);
      cancelAnimationFrame(warpRaf);
      clearTimeout(waitTimer);
      clearTimeout(endTimer);
    };
  }, [onComplete, isReady]);

  return (
    <div className="sp-nb" data-theme={theme}>
      <div className={`sp-portal-flash ${isWarping ? 'is-warping' : ''}`} aria-hidden="true" />
      <div className={`sp-portal-ring r1 ${isWarping ? 'is-warping' : ''}`} aria-hidden="true" />
      <div className={`sp-portal-ring r2 ${isWarping ? 'is-warping' : ''}`} aria-hidden="true" />
      <div className={`sp-portal-ring r3 ${isWarping ? 'is-warping' : ''}`} aria-hidden="true" />

      <section className={`sp-portal-entry sp-loader-root ${isWarping ? 'is-warping' : ''}`} aria-label="Welcome to Staff Portal">
        <div className="sp-portal-mesh" aria-hidden="true" />
        <canvas className="sp-portal-canvas" ref={canvasRef} aria-hidden="true" />

        <div className="sp-portal-stage">
          <svg className="sp-orbit-back" viewBox="0 0 440 220" fill="none" aria-hidden="true">
            <g transform="rotate(-11 220 110)">
              <path d="M 22 110 A 198 62 0 0 1 418 110" stroke="var(--sp-orbit-back)" strokeWidth="1" />
              <path className="sp-orbit-flow" d="M 22 110 A 198 62 0 0 1 418 110" stroke="var(--sp-accent)" strokeWidth="1.35" strokeLinecap="round" opacity="0.45" />
            </g>
            <g transform="rotate(14 220 110)">
              <path d="M 52 110 A 168 50 0 0 1 388 110" stroke="var(--sp-orbit-back)" strokeWidth="0.9" opacity="0.7" />
            </g>
          </svg>

          <div className="sp-logo-float">
            <svg viewBox="0 0 120 84" fill="none" className="w-[132px] h-auto overflow-visible" aria-label="Staff Portal Logo">
              <defs>
                <linearGradient id="spEntryGrad" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="120" y2="84">
                  <stop offset="0%" stopColor={theme === 'light' ? '#0f295e' : '#7fa7d6'} />
                  <stop offset="50%" stopColor={theme === 'light' ? '#1d4ed8' : '#dbeafe'} />
                  <stop offset="100%" stopColor={theme === 'light' ? '#0e1e42' : '#4f739e'} />
                  <animateTransform attributeName="gradientTransform" type="translate" values="-36 0; 36 0; -36 0" dur="5.5s" repeatCount="indefinite" />
                </linearGradient>
              </defs>
              <rect className="sp-logo-draw" x="61" y="21" width="10.5" height="18.5" rx="0.5" stroke="url(#spEntryGrad)" strokeWidth={theme === 'light' ? '2.6' : '2.1'} />
              <rect className="sp-logo-draw" x="61" y="50" width="10.5" height="17.5" rx="0.5" stroke="url(#spEntryGrad)" strokeWidth={theme === 'light' ? '2.6' : '2.1'} />
              <path className="sp-logo-draw" d="M52 44.5C50 40 44.5 38.5 38.5 37.5C29.5 36 22 33 22 23.5C22 13.5 30 7.5 44 7.5H77C92 7.5 101 15 101 26.5C101 38 92 45 77 45H66C60.5 45 57.5 47 54 51.5C49 58 43 62 33.5 62C25 62 18.5 58.5 14 54" stroke="url(#spEntryGrad)" strokeWidth={theme === 'light' ? '3.0' : '2.5'} strokeLinecap="round" strokeLinejoin="round" />
              <path className="sp-logo-draw" d="M56 36.5C51.5 32.5 45.5 30.8 40 30C33.5 29 30 27 30 22.8C30 18.2 34 15.5 43.5 15.5H76.5C86 15.5 92.5 19.5 92.5 26.5C92.5 33.5 86 37 76.5 37H65C58 37 52.5 39.5 47.5 46C43 51.8 39 54 33.5 54C28 54 23 51.8 19.5 48.2" stroke="url(#spEntryGrad)" strokeWidth={theme === 'light' ? '2.7' : '2.2'} strokeLinecap="round" strokeLinejoin="round" />
              <path className="sp-logo-draw" d="M14 54L19.5 48.2" stroke="url(#spEntryGrad)" strokeWidth={theme === 'light' ? '2.7' : '2.2'} strokeLinecap="round" />
            </svg>
          </div>

          <svg className="sp-orbit-front" viewBox="0 0 440 220" fill="none" aria-hidden="true">
            <g transform="rotate(-11 220 110)">
              <path d="M 418 110 A 198 62 0 0 1 22 110" stroke="var(--sp-orbit-front)" strokeWidth="1" />
              <path className="sp-orbit-flow" d="M 418 110 A 198 62 0 0 1 22 110" stroke="var(--sp-accent)" strokeWidth="1.5" strokeLinecap="round" opacity="0.65" />
            </g>
            <g transform="rotate(14 220 110)">
              <path d="M 388 110 A 168 50 0 0 1 52 110" stroke="var(--sp-orbit-front)" strokeWidth="0.9" opacity="0.6" />
              <path className="sp-orbit-flow-2" d="M 388 110 A 168 50 0 0 1 52 110" stroke="var(--sp-accent)" strokeWidth="1.25" strokeLinecap="round" opacity="0.5" />
            </g>
          </svg>
        </div>

        <h1 className="sp-portal-headline">Welcome to Staff Portal</h1>
        <p className="sp-portal-sub">JP Karaoke &amp; LuckyCat</p>

        <div className="sp-portal-progress">
          <div className="sp-portal-track">
            <div className="sp-portal-fill" />
          </div>
          <div className="sp-portal-status">
            <span>
              <span className="sp-portal-dot" />
              <span>{statusText}</span>
            </span>
            <span>{pct}%</span>
          </div>
        </div>
      </section>
    </div>
  );
}
