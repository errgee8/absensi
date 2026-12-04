import React from 'react';

const FLAKES = Array.from({ length: 24 }, (_, i) => ({
  id: i,
  left: ((i * 41 + 7) % 100),
  size: 2.5 + (i % 4) * 1.1,
  duration: 11 + (i % 7) * 2.2,
  delay: -((i * 1.7) % 14),
  opacity: 0.25 + (i % 4) * 0.14,
  drift: ((i % 2 === 0 ? 1 : -1) * (12 + (i % 5) * 6))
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
            transform: translate3d(0, -10px, 0);
          }
          50% {
            transform: translate3d(var(--drift, 16px), 50vh, 0);
          }
          100% {
            transform: translate3d(0, 105vh, 0);
          }
        }
        .jplc-flake {
          position: absolute;
          top: -12px;
          border-radius: 9999px;
          background: radial-gradient(circle, rgba(255,255,255,0.95) 0%, rgba(226,232,240,0.5) 70%, transparent 100%);
          will-change: transform;
          animation: jplc-snowfall linear infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .jplc-flake {
            display: none;
          }
        }
      `}</style>
      {FLAKES.map((f) => (
        <span
          key={f.id}
          className="jplc-flake"
          style={{
            left: `${f.left}%`,
            width: `${f.size}px`,
            height: `${f.size}px`,
            opacity: f.opacity,
            animationDuration: `${f.duration}s`,
            animationDelay: `${f.delay}s`,
            '--drift': `${f.drift}px`
          }}
        />
      ))}
    </div>
  );
}
