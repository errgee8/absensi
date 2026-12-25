import React, { useEffect } from 'react';
import { X } from 'lucide-react';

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

const SNOWFLAKES = [
  { cx: 48, r: 1.8, dur: '4.6s', delay: '0s', op: 0.85 },
  { cx: 66, r: 1.3, dur: '5.4s', delay: '0.7s', op: 0.7 },
  { cx: 88, r: 2.0, dur: '4.9s', delay: '1.3s', op: 0.9 },
  { cx: 112, r: 1.4, dur: '5.8s', delay: '0.4s', op: 0.75 },
  { cx: 132, r: 1.9, dur: '4.4s', delay: '1.8s', op: 0.8 },
  { cx: 150, r: 1.2, dur: '5.2s', delay: '0.9s', op: 0.65 },
  { cx: 76, r: 1.1, dur: '6.1s', delay: '2.1s', op: 0.6 },
  { cx: 122, r: 1.2, dur: '5.5s', delay: '2.6s', op: 0.65 },
  { cx: 100, r: 1.6, dur: '4.8s', delay: '3.0s', op: 0.8 }
];

const FAIRY_LIGHTS = [
  { x: 26, y: 20, delay: '0s' },
  { x: 64, y: 31, delay: '0.6s' },
  { x: 108, y: 28, delay: '1.2s' },
  { x: 152, y: 18, delay: '0.3s' },
  { x: 196, y: 22, delay: '1.5s' },
  { x: 238, y: 30, delay: '0.9s' },
  { x: 282, y: 20, delay: '0.4s' }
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
      className="fixed inset-0 z-[120] flex items-center justify-center p-5 bg-black/75 backdrop-blur-md animate-fade-in"
    >
      <style>{`
        @keyframes xmasSnowFall {
          0% { transform: translateY(-10px); opacity: 0; }
          15% { opacity: 0.9; }
          85% { opacity: 0.85; }
          100% { transform: translateY(108px); opacity: 0; }
        }
        @keyframes xmasTwinkle {
          0%, 100% { opacity: 0.45; transform: scale(0.92); }
          50% { opacity: 1; transform: scale(1.15); }
        }
        @keyframes xmasFloatCard {
          0% { opacity: 0; transform: translateY(16px) scale(0.96); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>

      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          animation: 'xmasFloatCard 0.4s cubic-bezier(0.16, 1, 0.3, 1) forwards',
          boxShadow: '0 0 0 1px rgba(201,162,59,0.55), 0 0 42px rgba(212,175,55,0.18), 0 24px 60px rgba(0,0,0,0.75)'
        }}
        className="relative w-full max-w-[332px] rounded-[28px] overflow-hidden bg-gradient-to-b from-[#1a1916] via-[#151513] to-[#11110f] px-6 pt-12 pb-6 text-center"
      >
        <div
          className="pointer-events-none absolute -top-6 left-0 right-0 h-20"
          aria-hidden="true"
        >
          <svg viewBox="0 0 310 80" className="w-full h-full overflow-visible">
            <defs>
              <linearGradient id="xmasBauble" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#f5dfa0" />
                <stop offset="55%" stopColor="#cfa33d" />
                <stop offset="100%" stopColor="#7a5b18" />
              </linearGradient>
              <radialGradient id="xmasFairyGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#fff4c4" stopOpacity="1" />
                <stop offset="45%" stopColor="#f2c95c" stopOpacity="0.6" />
                <stop offset="100%" stopColor="#f2c95c" stopOpacity="0" />
              </radialGradient>
            </defs>

            <path
              d="M -6 18 Q 52 44 108 26 Q 155 12 204 28 Q 258 44 316 18"
              fill="none"
              stroke="#2f4d3b"
              strokeWidth="4.5"
              strokeLinecap="round"
            />
            <path
              d="M -6 18 Q 52 44 108 26 Q 155 12 204 28 Q 258 44 316 18"
              fill="none"
              stroke="#4d7057"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeDasharray="3 5"
            />

            {[
              [14, 24, -22], [32, 30, 18], [50, 34, -14], [72, 33, 20],
              [92, 29, -18], [116, 23, 16], [138, 19, -20], [160, 19, 14],
              [184, 24, -16], [208, 30, 18], [232, 35, -14], [254, 34, 20],
              [276, 29, -20], [296, 22, 16]
            ].map(([cx, cy, rot], idx) => (
              <ellipse
                key={idx}
                cx={cx}
                cy={cy}
                rx="6.5"
                ry="2.6"
                transform={`rotate(${rot} ${cx} ${cy})`}
                fill={idx % 2 === 0 ? '#395d46' : '#537a60'}
                opacity="0.92"
              />
            ))}

            {[
              [34, 46], [156, 35], [274, 46]
            ].map(([bx, by], idx) => (
              <g key={idx}>
                <line x1={bx} y1={by - 15} x2={bx} y2={by - 6} stroke="#c9a23b" strokeWidth="1" opacity="0.85" />
                <rect x={bx - 2.2} y={by - 7.5} width="4.4" height="2.4" rx="0.8" fill="#d4af37" />
                <circle cx={bx} cy={by} r="6.5" fill="url(#xmasBauble)" />
                <circle cx={bx - 2} cy={by - 2} r="1.6" fill="#fff8dc" opacity="0.55" />
              </g>
            ))}

            {FAIRY_LIGHTS.map((l, idx) => (
              <g
                key={idx}
                style={{
                  transformOrigin: `${l.x}px ${l.y}px`,
                  animation: `xmasTwinkle 2.4s ease-in-out ${l.delay} infinite`
                }}
              >
                <circle cx={l.x} cy={l.y} r="6.5" fill="url(#xmasFairyGlow)" />
                <circle cx={l.x} cy={l.y} r="1.7" fill="#fff9e2" />
              </g>
            ))}
          </svg>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup ucapan Natal"
          className="absolute top-3.5 right-3.5 z-10 w-8 h-8 rounded-full flex items-center justify-center text-[#c9c3b5] hover:text-[#f5dfa0] hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="relative mx-auto mt-1 mb-4 w-[186px] h-[186px] flex items-center justify-center">
          <div
            className="pointer-events-none absolute inset-3 rounded-full"
            style={{
              background: 'radial-gradient(circle, rgba(232,197,90,0.22) 0%, rgba(212,175,55,0.06) 52%, transparent 74%)'
            }}
            aria-hidden="true"
          />

          <svg viewBox="0 0 200 200" className="relative w-full h-full overflow-visible" aria-hidden="true">
            <defs>
              <clipPath id="xmasGlobeClip">
                <circle cx="100" cy="92" r="68" />
              </clipPath>
              <radialGradient id="xmasGlobeBg" cx="50%" cy="42%" r="65%">
                <stop offset="0%" stopColor="#353124" stopOpacity="0.92" />
                <stop offset="68%" stopColor="#1b1a16" stopOpacity="0.96" />
                <stop offset="100%" stopColor="#11100e" stopOpacity="0.98" />
              </radialGradient>
              <linearGradient id="xmasPedestal" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#352a18" />
                <stop offset="28%" stopColor="#6c5630" />
                <stop offset="52%" stopColor="#8c703e" />
                <stop offset="76%" stopColor="#594525" />
                <stop offset="100%" stopColor="#2c2213" />
              </linearGradient>
              <linearGradient id="xmasSnow" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f5f3ec" />
                <stop offset="100%" stopColor="#c7c2b4" />
              </linearGradient>
              <linearGradient id="xmasTreeGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4c825c" />
                <stop offset="55%" stopColor="#2f5c3f" />
                <stop offset="100%" stopColor="#1d3c28" />
              </linearGradient>
              <linearGradient id="xmasStarGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#fff4be" />
                <stop offset="100%" stopColor="#d4a63a" />
              </linearGradient>
            </defs>

            <path
              d="M28 46 L30 51 L35 53 L30 55 L28 60 L26 55 L21 53 L26 51 Z"
              fill="#e6c365"
              opacity="0.7"
              style={{ transformOrigin: '28px 53px', animation: 'xmasTwinkle 3.1s ease-in-out 0.2s infinite' }}
            />
            <path
              d="M174 58 L176 64 L182 66 L176 68 L174 74 L172 68 L166 66 L172 64 Z"
              fill="#f1d783"
              opacity="0.8"
              style={{ transformOrigin: '174px 66px', animation: 'xmasTwinkle 2.8s ease-in-out 1s infinite' }}
            />
            <circle cx="164" cy="36" r="1.4" fill="#e6c365" opacity="0.65" />
            <circle cx="36" cy="116" r="1.3" fill="#e6c365" opacity="0.45" />
            <circle cx="169" cy="122" r="1.5" fill="#e6c365" opacity="0.5" />

            <ellipse cx="100" cy="182" rx="46" ry="6" fill="rgba(0,0,0,0.55)" />

            <circle cx="100" cy="92" r="68" fill="url(#xmasGlobeBg)" />

            <g clipPath="url(#xmasGlobeClip)">
              <circle cx="100" cy="82" r="46" fill="rgba(232,197,90,0.08)" />

              <ellipse cx="100" cy="151" rx="64" ry="20" fill="url(#xmasSnow)" />
              <ellipse cx="82" cy="144" rx="28" ry="8" fill="#faf8f2" opacity="0.75" />

              <rect x="95" y="128" width="10" height="14" rx="1.5" fill="#5e3e22" />

              <polygon points="100,82 66,130 134,130" fill="url(#xmasTreeGrad)" />
              <polygon points="100,66 72,108 128,108" fill="url(#xmasTreeGrad)" />
              <polygon points="100,52 79,86 121,86" fill="url(#xmasTreeGrad)" />

              <path d="M84 78 Q100 84 116 78" fill="none" stroke="#e9cb6d" strokeWidth="1.2" opacity="0.75" />
              <path d="M77 100 Q100 109 123 100" fill="none" stroke="#e9cb6d" strokeWidth="1.3" opacity="0.75" />
              <path d="M72 121 Q100 131 128 121" fill="none" stroke="#e9cb6d" strokeWidth="1.3" opacity="0.7" />

              {[
                [93, 75], [108, 79], [86, 97], [101, 102], [115, 96],
                [80, 118], [94, 123], [110, 121], [122, 116]
              ].map(([lx, ly], i) => (
                <circle
                  key={i}
                  cx={lx}
                  cy={ly}
                  r={i % 3 === 0 ? 2.2 : 1.7}
                  fill={i % 2 === 0 ? '#fff2b5' : '#e8bd4c'}
                  style={{
                    transformOrigin: `${lx}px ${ly}px`,
                    animation: `xmasTwinkle ${2.1 + (i % 3) * 0.5}s ease-in-out ${(i * 0.35).toFixed(2)}s infinite`
                  }}
                />
              ))}

              <polygon
                points="100,38 102.9,44.4 109.9,45.2 104.7,49.9 106.1,56.8 100,53.3 93.9,56.8 95.3,49.9 90.1,45.2 97.1,44.4"
                fill="url(#xmasStarGrad)"
              />

              {SNOWFLAKES.map((s, idx) => (
                <circle
                  key={idx}
                  cx={s.cx}
                  cy={32}
                  r={s.r}
                  fill="#faf7ee"
                  opacity={s.op}
                  style={{
                    animation: `xmasSnowFall ${s.dur} linear ${s.delay} infinite`
                  }}
                />
              ))}
            </g>

            <circle cx="100" cy="92" r="68" fill="none" stroke="rgba(235,215,160,0.45)" strokeWidth="1.5" />
            <path
              d="M52 68 A56 56 0 0 1 88 34"
              fill="none"
              stroke="rgba(255,250,235,0.42)"
              strokeWidth="4.2"
              strokeLinecap="round"
            />
            <path
              d="M148 112 A56 56 0 0 1 130 134"
              fill="none"
              stroke="rgba(240,210,120,0.2)"
              strokeWidth="2.4"
              strokeLinecap="round"
            />

            <rect x="61" y="151" width="78" height="8" rx="4" fill="url(#xmasPedestal)" stroke="rgba(230,195,101,0.35)" strokeWidth="0.7" />
            <path d="M56 172 L64 157 L136 157 L144 172 Q100 181 56 172 Z" fill="url(#xmasPedestal)" />
            <rect x="52" y="170" width="96" height="8" rx="4" fill="url(#xmasPedestal)" stroke="rgba(230,195,101,0.3)" strokeWidth="0.7" />
            <path d="M62 170 Q100 176 138 170" fill="none" stroke="rgba(255,235,175,0.28)" strokeWidth="0.9" />
          </svg>
        </div>

        <h2
          id="christmas-greeting-title"
          className="text-[26px] leading-tight font-bold tracking-tight text-[#ebd17a]"
          style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}
        >
          Merry Christmas 2026!
        </h2>

        <div className="flex items-center justify-center gap-2.5 my-3.5" aria-hidden="true">
          <span className="h-[1px] w-14 bg-gradient-to-r from-transparent to-[#c9a23b]/70" />
          <span className="w-1.5 h-1.5 rotate-45 bg-[#e6c365]" />
          <span className="h-[1px] w-14 bg-gradient-to-l from-transparent to-[#c9a23b]/70" />
        </div>

        <p className="text-[14.5px] leading-relaxed font-medium text-[#f4f1ea]">
          May this Christmas bring us joy!
        </p>
        <p className="text-[14px] font-semibold text-[#e6c365] mt-1 mb-6">
          Happy Working!
        </p>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-3.5 rounded-full font-bold text-[14px] text-[#151512] tracking-wide cursor-pointer transition-transform active:scale-[0.98]"
          style={{
            background: 'linear-gradient(180deg, #ecd072 0%, #c89a2c 100%)',
            boxShadow: '0 6px 20px rgba(212,175,55,0.25), inset 0 1px 0 rgba(255,255,255,0.35)'
          }}
        >
          Masuk ke Dashboard
        </button>
      </div>
    </div>
  );
}
