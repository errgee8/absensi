import React, { useEffect } from 'react';
import { X, ArrowRight } from 'lucide-react';

export function isChristmasGreetingActive(now = new Date()) {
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

const SNOW_PARTICLES = [
  { x: 24, r: 1.5, dur: '6.8s', delay: '0s', op: 0.7 },
  { x: 52, r: 1.1, dur: '8.4s', delay: '1.2s', op: 0.5 },
  { x: 86, r: 1.8, dur: '6.2s', delay: '0.5s', op: 0.8 },
  { x: 118, r: 1.0, dur: '9.1s', delay: '2.1s', op: 0.45 },
  { x: 154, r: 1.6, dur: '7.0s', delay: '1.6s', op: 0.72 },
  { x: 186, r: 1.2, dur: '8.0s', delay: '0.3s', op: 0.55 },
  { x: 218, r: 2.0, dur: '6.5s', delay: '2.8s', op: 0.82 },
  { x: 254, r: 1.1, dur: '8.8s', delay: '0.9s', op: 0.48 },
  { x: 288, r: 1.6, dur: '7.3s', delay: '1.9s', op: 0.7 },
  { x: 320, r: 1.3, dur: '7.9s', delay: '3.2s', op: 0.58 },
  { x: 344, r: 1.0, dur: '9.4s', delay: '0.7s', op: 0.42 },
  { x: 138, r: 1.4, dur: '7.6s', delay: '3.5s', op: 0.65 },
  { x: 204, r: 1.1, dur: '8.6s', delay: '2.4s', op: 0.5 },
  { x: 270, r: 1.5, dur: '6.9s', delay: '1.4s', op: 0.68 }
];

const TREE_GLINTS = [
  { x: 180, y: 112, r: 1.8, delay: '0s' },
  { x: 170, y: 130, r: 1.5, delay: '0.7s' },
  { x: 191, y: 134, r: 1.6, delay: '1.4s' },
  { x: 162, y: 152, r: 1.4, delay: '0.4s' },
  { x: 182, y: 158, r: 1.9, delay: '1.9s' },
  { x: 199, y: 156, r: 1.4, delay: '1.1s' },
  { x: 154, y: 174, r: 1.5, delay: '2.3s' },
  { x: 175, y: 178, r: 1.3, delay: '0.9s' },
  { x: 206, y: 176, r: 1.6, delay: '1.6s' }
];

export default function ChristmasGreetingModal({ isOpen, onClose }) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="christmas-greeting-title"
      onClick={onClose}
      className="sp-loader-root fixed inset-0 z-[120] flex items-center justify-center p-5 bg-[#06090f]/75 backdrop-blur-md"
    >
      <style>{`
        @keyframes spXmasEnter {
          0% { opacity: 0; transform: translateY(18px) scale(0.96); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes spXmasSnow {
          0% { transform: translateY(-14px) translateX(0); opacity: 0; }
          12% { opacity: 0.9; }
          50% { transform: translateY(108px) translateX(6px); opacity: 0.85; }
          88% { opacity: 0.7; }
          100% { transform: translateY(226px) translateX(-4px); opacity: 0; }
        }
        @keyframes spXmasTwinkle {
          0%, 100% { opacity: 0.35; transform: scale(0.85); }
          50% { opacity: 1; transform: scale(1.22); }
        }
        @keyframes spXmasAurora {
          0%, 100% { transform: translateX(-6%) scaleY(1); opacity: 0.55; }
          50% { transform: translateX(6%) scaleY(1.12); opacity: 0.85; }
        }
        @keyframes spXmasStarPulse {
          0%, 100% { opacity: 0.85; transform: scale(1); }
          50% { opacity: 1; transform: scale(1.14); }
        }
      `}</style>

      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          fontFamily: "'Figtree', system-ui, -apple-system, sans-serif",
          background: 'linear-gradient(180deg, #131c2b 0%, #101621 100%)',
          border: '1px solid rgba(147, 184, 224, 0.22)',
          boxShadow: '0 28px 70px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.04) inset',
          animation: 'spXmasEnter 0.45s cubic-bezier(0.16, 1, 0.3, 1) forwards'
        }}
        className="relative w-full max-w-[356px] rounded-[28px] overflow-hidden text-center"
      >
        <div className="relative h-[220px] w-full overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background: 'radial-gradient(120% 90% at 50% 8%, #28456c 0%, #182a45 48%, #0f1928 100%)'
            }}
          />

          <div
            aria-hidden="true"
            className="absolute -top-10 -left-16 -right-16 h-[150px] rounded-full blur-3xl pointer-events-none"
            style={{
              background: 'radial-gradient(ellipse at center, rgba(127, 167, 214, 0.36) 0%, rgba(79, 115, 158, 0.14) 48%, transparent 72%)',
              animation: 'spXmasAurora 9s ease-in-out infinite'
            }}
          />

          <div className="absolute top-3.5 left-4 z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold tracking-[0.06em] uppercase"
            style={{
              fontFamily: "'JetBrains Mono', ui-monospace, monospace",
              background: 'rgba(15, 23, 42, 0.42)',
              border: '1px solid rgba(186, 212, 240, 0.22)',
              color: '#cfe0f5',
              backdropFilter: 'blur(8px)'
            }}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#9ec5f0]" />
            <span>25 Dec · 2026</span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup ucapan Natal"
            className="absolute top-3.5 right-3.5 z-10 w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition hover:opacity-90 active:scale-95"
            style={{
              background: 'rgba(15, 23, 42, 0.42)',
              border: '1px solid rgba(186, 212, 240, 0.20)',
              color: '#dbeafe',
              backdropFilter: 'blur(8px)'
            }}
          >
            <X className="w-3.5 h-3.5" />
          </button>

          <svg
            viewBox="0 0 360 220"
            className="relative w-full h-full overflow-visible"
            preserveAspectRatio="xMidYMax slice"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="spXmasTreeMain" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#d7e6f7" />
                <stop offset="48%" stopColor="#6c91bc" />
                <stop offset="100%" stopColor="#264062" />
              </linearGradient>
              <linearGradient id="spXmasTreeSide" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#466991" stopOpacity="0.65" />
                <stop offset="100%" stopColor="#172840" stopOpacity="0.92" />
              </linearGradient>
              <linearGradient id="spXmasHillBack" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#243854" />
                <stop offset="100%" stopColor="#121d2e" />
              </linearGradient>
              <linearGradient id="spXmasHillFront" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#1b2a40" />
                <stop offset="100%" stopColor="#131c2b" />
              </linearGradient>
              <radialGradient id="spXmasStarGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
                <stop offset="35%" stopColor="#bdd7f5" stopOpacity="0.65" />
                <stop offset="100%" stopColor="#7fa7d6" stopOpacity="0" />
              </radialGradient>
            </defs>

            <path
              d="M -10 198 Q 95 154 205 182 Q 290 202 370 170 L 370 226 L -10 226 Z"
              fill="url(#spXmasHillBack)"
            />

            <polygon points="88,186 108,132 128,186" fill="url(#spXmasTreeSide)" opacity="0.58" />
            <polygon points="56,198 72,154 88,198" fill="url(#spXmasTreeSide)" opacity="0.42" />
            <polygon points="244,190 264,136 284,190" fill="url(#spXmasTreeSide)" opacity="0.58" />
            <polygon points="282,200 298,158 314,200" fill="url(#spXmasTreeSide)" opacity="0.40" />

            <line x1="180" y1="68" x2="180" y2="196" stroke="rgba(219, 234, 254, 0.14)" strokeWidth="1" />

            <g>
              <circle cx="180" cy="144" r="54" fill="rgba(147, 197, 253, 0.10)" />
              <polygon points="180,118 142,188 218,188" fill="url(#spXmasTreeMain)" opacity="0.90" />
              <polygon points="180,98 150,158 210,158" fill="url(#spXmasTreeMain)" opacity="0.95" />
              <polygon points="180,82 158,128 202,128" fill="url(#spXmasTreeMain)" />

              <path d="M161 124 Q180 132 199 124" fill="none" stroke="rgba(241,245,249,0.55)" strokeWidth="1.1" strokeLinecap="round" />
              <path d="M153 153 Q180 163 207 153" fill="none" stroke="rgba(241,245,249,0.48)" strokeWidth="1.1" strokeLinecap="round" />
              <path d="M145 182 Q180 192 215 182" fill="none" stroke="rgba(241,245,249,0.38)" strokeWidth="1.1" strokeLinecap="round" />
            </g>

            {TREE_GLINTS.map((g, i) => (
              <circle
                key={i}
                cx={g.x}
                cy={g.y}
                r={g.r}
                fill="#f0f7ff"
                style={{
                  transformOrigin: `${g.x}px ${g.y}px`,
                  animation: `spXmasTwinkle ${2.3 + (i % 3) * 0.6}s ease-in-out ${g.delay} infinite`
                }}
              />
            ))}

            <g
              style={{
                transformOrigin: '180px 70px',
                animation: 'spXmasStarPulse 3.2s ease-in-out infinite'
              }}
            >
              <circle cx="180" cy="70" r="22" fill="url(#spXmasStarGlow)" />
              <path
                d="M180 56 L183.2 66.8 L194 70 L183.2 73.2 L180 84 L176.8 73.2 L166 70 L176.8 66.8 Z"
                fill="#f8fbff"
              />
            </g>

            <path
              d="M -10 202 Q 112 180 180 196 Q 262 212 370 192 L 370 226 L -10 226 Z"
              fill="url(#spXmasHillFront)"
            />
            <path
              d="M -10 202 Q 112 180 180 196 Q 262 212 370 192"
              fill="none"
              stroke="rgba(186, 212, 240, 0.30)"
              strokeWidth="1.2"
            />

            {SNOW_PARTICLES.map((s, idx) => (
              <circle
                key={idx}
                cx={s.x}
                cy={0}
                r={s.r}
                fill="#eef5ff"
                opacity={s.op}
                style={{
                  animation: `spXmasSnow ${s.dur} linear ${s.delay} infinite`
                }}
              />
            ))}
          </svg>
        </div>

        <div className="px-6 pt-5 pb-6">
          <h2
            id="christmas-greeting-title"
            className="text-[26px] font-bold leading-[1.15] tracking-[-0.03em]"
            style={{ color: '#f1f5f9' }}
          >
            Merry Christmas{' '}
            <span style={{ color: '#8ab2e0' }}>2026!</span>
          </h2>

          <div className="flex items-center justify-center gap-2.5 my-4" aria-hidden="true">
            <span className="h-[1px] w-12" style={{ background: 'linear-gradient(90deg, transparent, rgba(127, 167, 214, 0.5))' }} />
            <span className="w-1.5 h-1.5 rotate-45" style={{ background: '#7fa7d6' }} />
            <span className="h-[1px] w-12" style={{ background: 'linear-gradient(270deg, transparent, rgba(127, 167, 214, 0.5))' }} />
          </div>

          <p className="text-[14.5px] leading-relaxed font-medium" style={{ color: '#cbd5e1' }}>
            May this Christmas bring us joy!
          </p>
          <p className="text-[13.5px] font-semibold mt-1 mb-6" style={{ color: '#8ab2e0' }}>
            Happy Working!
          </p>

          <button
            type="button"
            onClick={onClose}
            className="w-full py-3.5 px-5 rounded-[16px] font-semibold text-[14px] text-white inline-flex items-center justify-center gap-2 cursor-pointer transition-all hover:brightness-110 active:scale-[0.98]"
            style={{
              background: 'linear-gradient(135deg, #4f739e 0%, #2c4a70 100%)',
              border: '1px solid rgba(186, 212, 240, 0.24)',
              boxShadow: '0 10px 26px rgba(20, 40, 72, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.16)'
            }}
          >
            <span>Masuk ke Dashboard</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
