import React from 'react';

const DUST_PARTICLES = [
  { left: '16%', top: '78%', size: 2, dur: '6.5s', delay: '0s' },
  { left: '28%', top: '86%', size: 2.5, dur: '8s', delay: '1.1s' },
  { left: '42%', top: '82%', size: 1.5, dur: '7.2s', delay: '0.4s' },
  { left: '58%', top: '88%', size: 2, dur: '6.8s', delay: '1.8s' },
  { left: '72%', top: '76%', size: 2.5, dur: '8.4s', delay: '0.7s' },
  { left: '84%', top: '84%', size: 1.5, dur: '7.6s', delay: '2.2s' },
  { left: '22%', top: '62%', size: 1.5, dur: '9s', delay: '1.5s' },
  { left: '78%', top: '58%', size: 2, dur: '8.6s', delay: '0.2s' }
];

export default function StaffPortalLoader({
  isStartup = false,
  label = 'Memuat...',
  progress = 100
}) {
  return (
    <div
      className={`keep-rounded sp-loader-root ${
        isStartup
          ? 'fixed inset-0 z-[100] bg-[#0B0B0D] text-[#F6F5F2] flex flex-col items-center justify-center px-6 select-none overflow-hidden'
          : 'flex flex-col items-center justify-center py-8 px-4 select-none text-[#F6F5F2]'
      }`}
    >
      <style>{`
        @keyframes ag-orb-drift-a {
          0%, 100% { transform: translate(-18%, -14%) scale(1); opacity: 0.42; }
          50% { transform: translate(12%, 8%) scale(1.16); opacity: 0.62; }
        }
        @keyframes ag-orb-drift-b {
          0%, 100% { transform: translate(20%, 16%) scale(1.08); opacity: 0.30; }
          50% { transform: translate(-12%, -10%) scale(0.95); opacity: 0.50; }
        }
        @keyframes ag-stroke-draw {
          0% { stroke-dashoffset: 340; opacity: 0.25; }
          65% { stroke-dashoffset: 0; opacity: 1; }
          100% { stroke-dashoffset: 0; opacity: 1; }
        }
        @keyframes ag-logo-float {
          0%, 100% { transform: translateY(0px); filter: drop-shadow(0 0 18px rgba(212, 175, 55, 0.22)); }
          50% { transform: translateY(-6px); filter: drop-shadow(0 0 32px rgba(212, 175, 55, 0.42)); }
        }
        @keyframes ag-halo-breathe {
          0%, 100% { transform: scale(0.94); opacity: 0.35; }
          50% { transform: scale(1.08); opacity: 0.7; }
        }
        @keyframes ag-ring-rotate {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes ag-dust-rise {
          0% { transform: translateY(0px) scale(0.8); opacity: 0; }
          25% { opacity: 0.65; }
          75% { opacity: 0.35; }
          100% { transform: translateY(-130px) scale(1.1); opacity: 0; }
        }
        @keyframes ag-text-reveal {
          0% { opacity: 0; transform: translateY(14px); filter: blur(4px); }
          100% { opacity: 1; transform: translateY(0); filter: blur(0px); }
        }
        @keyframes ag-beam-glide {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(220%); }
        }
        .ag-orb-a { animation: ag-orb-drift-a 11s ease-in-out infinite; will-change: transform, opacity; }
        .ag-orb-b { animation: ag-orb-drift-b 14s ease-in-out infinite; will-change: transform, opacity; }
        .ag-draw { stroke-dasharray: 340; animation: ag-stroke-draw 1.6s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
        .ag-float { animation: ag-logo-float 3.8s ease-in-out infinite; will-change: transform; }
        .ag-halo { animation: ag-halo-breathe 3.8s ease-in-out infinite; will-change: transform, opacity; }
        .ag-spin { animation: ag-ring-rotate 10s linear infinite; will-change: transform; }
        .ag-spin-slow { animation: ag-ring-rotate 18s linear infinite reverse; will-change: transform; }
        .ag-reveal { animation: ag-text-reveal 0.85s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
        .ag-reveal-delay { opacity: 0; animation: ag-text-reveal 0.85s cubic-bezier(0.16, 1, 0.3, 1) 0.18s forwards; }
        .ag-reveal-delay-2 { opacity: 0; animation: ag-text-reveal 0.85s cubic-bezier(0.16, 1, 0.3, 1) 0.34s forwards; }
        .ag-beam { animation: ag-beam-glide 1.9s cubic-bezier(0.4, 0, 0.2, 1) infinite; }
      `}</style>

      {isStartup && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute w-[420px] h-[420px] rounded-full blur-[120px] ag-orb-a"
            style={{ background: 'radial-gradient(circle, rgba(212,175,55,0.28) 0%, rgba(212,175,55,0) 70%)' }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute w-[380px] h-[380px] rounded-full blur-[110px] ag-orb-b"
            style={{ background: 'radial-gradient(circle, rgba(232,201,106,0.18) 0%, rgba(56,56,64,0.14) 45%, rgba(11,11,13,0) 75%)' }}
          />
          {DUST_PARTICLES.map((p, i) => (
            <span
              key={i}
              aria-hidden="true"
              className="pointer-events-none absolute rounded-full bg-[#E8C96A]"
              style={{
                left: p.left,
                top: p.top,
                width: `${p.size}px`,
                height: `${p.size}px`,
                animation: `ag-dust-rise ${p.dur} ease-in-out ${p.delay} infinite`
              }}
            />
          ))}
        </>
      )}

      <div className={`relative flex items-center justify-center ${isStartup ? 'w-36 h-36 mb-8' : 'w-20 h-20 mb-4'}`}>
        <div
          aria-hidden="true"
          className="absolute inset-1 rounded-full ag-halo"
          style={{ background: 'radial-gradient(circle, rgba(212,175,55,0.16) 0%, rgba(212,175,55,0) 70%)' }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-full border border-[#D4AF37]/15"
        />
        <div
          aria-hidden="true"
          className="absolute inset-4 rounded-full border border-[#D4AF37]/20"
        />

        <div aria-hidden="true" className="absolute inset-0 ag-spin">
          <span
            className="absolute rounded-full bg-[#D4AF37] shadow-[0_0_12px_rgba(212,175,55,0.95)]"
            style={{ width: isStartup ? 6 : 4, height: isStartup ? 6 : 4, top: -3, left: '50%', transform: 'translateX(-50%)' }}
          />
        </div>
        <div aria-hidden="true" className="absolute inset-4 ag-spin-slow">
          <span
            className="absolute rounded-full bg-[#E8C96A]/75"
            style={{ width: isStartup ? 4 : 3, height: isStartup ? 4 : 3, bottom: -2, left: '50%', transform: 'translateX(-50%)' }}
          />
        </div>

        <svg
          aria-label="SP Staff Portal"
          viewBox="0 0 120 76"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={`${isStartup ? 'w-[76px] h-[48px]' : 'w-11 h-8'} relative z-10 ag-float`}
        >
          <rect className="ag-draw" x="61" y="21" width="10.5" height="18.5" rx="0.5" fill="none" stroke="#E8C96A" strokeWidth="2.4" />
          <rect className="ag-draw" x="61" y="50" width="10.5" height="17.5" rx="0.5" fill="none" stroke="#E8C96A" strokeWidth="2.4" />
          <path
            className="ag-draw"
            d="M52 44.5C50 40 44.5 38.5 38.5 37.5C29.5 36 22 33 22 23.5C22 13.5 30 7.5 44 7.5H77C92 7.5 101 15 101 26.5C101 38 92 45 77 45H66C60.5 45 57.5 47 54 51.5C49 58 43 62 33.5 62C25 62 18.5 58.5 14 54"
            stroke="#D4AF37"
            strokeWidth="2.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            className="ag-draw"
            d="M56 36.5C51.5 32.5 45.5 30.8 40 30C33.5 29 30 27 30 22.8C30 18.2 34 15.5 43.5 15.5H76.5C86 15.5 92.5 19.5 92.5 26.5C92.5 33.5 86 37 76.5 37H65C58 37 52.5 39.5 47.5 46C43 51.8 39 54 33.5 54C28 54 23 51.8 19.5 48.2"
            stroke="#D4AF37"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path className="ag-draw" d="M14 54L19.5 48.2" stroke="#D4AF37" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      </div>

      {isStartup ? (
        <div className="relative z-10 text-center space-y-1.5 max-w-sm">
          <h1 className="ag-reveal text-[24px] sm:text-[26px] font-semibold tracking-[-0.6px] text-[#F6F5F2]">
            Staff Portal
          </h1>
          <p className="ag-reveal-delay text-[11.5px] font-medium tracking-[0.06em] text-[#D4AF37]">
            Made by : Ryan Gerrit
          </p>
          <p className="ag-reveal-delay-2 text-[10.5px] tracking-[0.09em] text-[#9C9990]">
            For : Lucky Cat Billiard &amp; JPE Karaoke
          </p>

          <div className="ag-reveal-delay-2 pt-7 flex flex-col items-center gap-2.5">
            <div className="relative w-48 h-[2px] bg-[#242428] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#D4AF37]/85 transition-all duration-500 ease-out rounded-full"
                style={{ width: `${Math.max(10, Math.min(100, progress))}%` }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 w-20 bg-gradient-to-r from-transparent via-[#FFF3C4]/80 to-transparent ag-beam"
              />
            </div>
            <span className="text-[11px] font-medium text-[#8E8C84] tracking-wide">
              {label}
            </span>
          </div>
        </div>
      ) : (
        <div className="text-center">
          <span className="text-xs font-semibold tracking-wide text-[#D7D3C9]">
            {label}
          </span>
        </div>
      )}
    </div>
  );
}
