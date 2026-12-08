import React from 'react';

/**
 * Reusable luxury Staff Portal animated loader (uses /staff-portal-logo-light.png, 19KB cached).
 * Pure CSS GPU-composited animations for zero CPU/network overhead.
 */
export default function StaffPortalLoader({
  isStartup = false,
  label = 'Memuat...',
  progress = 100
}) {
  return (
    <div
      className={`${
        isStartup
          ? 'fixed inset-0 z-[100] bg-[#07090e] flex flex-col items-center justify-center px-6 select-none overflow-hidden'
          : 'flex flex-col items-center justify-center py-8 px-4 select-none'
      }`}
    >
      <style>{`
        @keyframes sp-halo-spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        @keyframes sp-logo-breathe {
          0%, 100% { transform: translateY(0px) scale(1); filter: drop-shadow(0 6px 20px rgba(59, 130, 246, 0.25)); }
          50% { transform: translateY(-3px) scale(1.03); filter: drop-shadow(0 10px 28px rgba(96, 165, 250, 0.42)); }
        }
        @keyframes sp-sheen {
          0% { transform: translateX(-140%) skewX(-20deg); opacity: 0; }
          35% { opacity: 0.45; }
          65% { opacity: 0; }
          100% { transform: translateX(240%) skewX(-20deg); opacity: 0; }
        }
        @keyframes sp-fade-up {
          0% { opacity: 0; transform: translateY(10px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        .sp-halo-ring { animation: sp-halo-spin 3.2s linear infinite; }
        .sp-logo-float { animation: sp-logo-breathe 2.6s ease-in-out infinite; }
        .sp-sheen-sweep { animation: sp-sheen 2.8s ease-in-out infinite; }
        .sp-fade-in { animation: sp-fade-up 0.6s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
      `}</style>

      {isStartup && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute w-[340px] h-[340px] rounded-full bg-blue-600/10 blur-[90px]"
        />
      )}

      {/* Animated Logo Medallion */}
      <div className="relative flex items-center justify-center mb-6">
        {/* Outer rotating hairline gradient ring */}
        <div
          className={`${
            isStartup ? 'w-32 h-32' : 'w-24 h-24'
          } rounded-full p-[1.5px] sp-halo-ring`}
          style={{
            background: 'conic-gradient(from 0deg, rgba(59,130,246,0.9), rgba(148,163,184,0.12) 45%, rgba(99,102,241,0.75) 75%, rgba(59,130,246,0.9))'
          }}
        >
          <div className="w-full h-full rounded-full bg-[#090c14]" />
        </div>

        {/* Inner floating Staff Portal logo + subtle sheen */}
        <div className="absolute inset-0 flex items-center justify-center overflow-hidden rounded-full">
          <img
            src="/staff-portal-logo-light.png"
            alt="Staff Portal"
            className={`${isStartup ? 'w-20 h-20' : 'w-14 h-14'} object-contain sp-logo-float`}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 w-10 bg-gradient-to-r from-transparent via-white/25 to-transparent sp-sheen-sweep"
          />
        </div>
      </div>

      {/* Typography */}
      {isStartup ? (
        <div className="text-center space-y-2 sp-fade-in max-w-sm">
          <h1 className="text-xl sm:text-2xl font-black tracking-tight bg-gradient-to-r from-white via-blue-100 to-slate-300 bg-clip-text text-transparent">
            Welcome to Staff Portal
          </h1>
          <p className="text-xs sm:text-sm font-medium tracking-[0.18em] uppercase text-blue-300/80">
            Work stuff made easy
          </p>

          {/* Minimalist Progress Line */}
          <div className="pt-5 flex flex-col items-center gap-2">
            <div className="w-44 h-[2px] bg-slate-800/90 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-blue-500 via-indigo-400 to-sky-300 transition-all duration-500 ease-out rounded-full"
                style={{ width: `${Math.max(15, Math.min(100, progress))}%` }}
              />
            </div>
            <span className="text-[11px] font-semibold text-slate-500 tracking-wide">
              {label}
            </span>
          </div>
        </div>
      ) : (
        <div className="text-center space-y-1">
          <span className="text-xs font-bold tracking-wide text-slate-300">
            {label}
          </span>
        </div>
      )}
    </div>
  );
}
