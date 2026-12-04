import React from 'react';

const FLAKES = Array.from({ length: 48 }, (_, i) => ({
  id: i,
  left: ((i * 29 + (i % 5) * 7) % 100),
  size: i % 5 === 0 ? 6.5 : i % 3 === 0 ? 4.8 : 3,
  duration: 8 + (i % 8) * 1.8,
  delay: -((i * 1.35) % 16),
  opacity: i % 5 === 0 ? 0.72 : i % 2 === 0 ? 0.5 : 0.3,
  drift: ((i % 2 === 0 ? 1 : -1) * (14 + (i % 6) * 7)),
  glow: i % 5 === 0
}));

export default function SnowfallOverlay() {
  return (
    <div
      aria-hidden="true"
      className="no-print fixed inset-0 z-30 pointer-events-none overflow-hidden"
    >
      <style>{`
        @keyframes jplc-snowfall {
          0% {
            transform: translate3d(0, -14px, 0);
          }
          50% {
            transform: translate3d(var(--drift, 18px), 50vh, 0);
          }
          100% {
            transform: translate3d(0, 106vh, 0);
          }
        }
        .jplc-flake {
          position: absolute;
          top: -16px;
          border-radius: 9999px;
          background: radial-gradient(circle, rgba(255,255,255,0.98) 0%, rgba(226,232,240,0.6) 65%, transparent 100%);
          will-change: transform;
          animation: jplc-snowfall linear infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .jplc-flake {
            display: none;
          }
        }
      `}</style>

      {/* Falling Snowflakes */}
      {FLAKES.map((f) => (
        <span
          key={f.id}
          className="jplc-flake"
          style={{
            left: `${f.left}%`,
            width: `${f.size}px`,
            height: `${f.size}px`,
            opacity: f.opacity,
            boxShadow: f.glow ? '0 0 6px rgba(255,255,255,0.55)' : undefined,
            animationDuration: `${f.duration}s`,
            animationDelay: `${f.delay}s`,
            '--drift': `${f.drift}px`
          }}
        />
      ))}

      {/* Subtle Snowdrift Mounds (Tumpukan Salju) at Bottom Corners */}
      <svg
        viewBox="0 0 1440 90"
        preserveAspectRatio="none"
        className="absolute bottom-0 left-0 w-full h-10 sm:h-14 opacity-80"
      >
        <path
          d="M0,90 L0,52 C110,22 220,38 340,68 C440,86 580,88 740,86 C900,84 1030,66 1140,48 C1260,28 1360,36 1440,56 L1440,90 Z"
          fill="rgba(241, 245, 249, 0.14)"
        />
        <path
          d="M0,90 L0,68 C90,46 190,60 280,82 C360,90 1060,90 1170,76 C1280,58 1370,54 1440,70 L1440,90 Z"
          fill="rgba(255, 255, 255, 0.18)"
        />
      </svg>

      {/* Soft Snow Caps at Top Left & Top Right Spots */}
      <svg
        viewBox="0 0 320 48"
        preserveAspectRatio="none"
        className="absolute top-0 left-0 w-44 sm:w-64 h-7 opacity-75"
      >
        <path
          d="M0,0 L320,0 C285,12 245,8 210,16 C165,26 125,14 82,24 C45,32 18,22 0,34 Z"
          fill="rgba(248, 250, 252, 0.12)"
        />
      </svg>
      <svg
        viewBox="0 0 320 48"
        preserveAspectRatio="none"
        className="absolute top-0 right-0 w-44 sm:w-64 h-7 opacity-75 scale-x-[-1]"
      >
        <path
          d="M0,0 L320,0 C285,12 245,8 210,16 C165,26 125,14 82,24 C45,32 18,22 0,34 Z"
          fill="rgba(248, 250, 252, 0.12)"
        />
      </svg>
    </div>
  );
}
