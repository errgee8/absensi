import React from 'react';

export default function StaffPortalLoader({
  isStartup = false,
  label = 'Memuat...',
  progress = 100
}) {
  return (
    <div
      className={`keep-rounded sp-loader-root ${
        isStartup
          ? 'fixed inset-0 z-[100] bg-[#121212] text-[#F6F5F2] flex flex-col items-center justify-center px-6 select-none overflow-hidden'
          : 'flex flex-col items-center justify-center py-8 px-4 select-none text-[#F6F5F2]'
      }`}
    >
      <style>{`
        @keyframes sp-loader-orbit {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        @keyframes sp-loader-breathe {
          0%, 100% { transform: scale(1); opacity: 0.92; }
          50% { transform: scale(1.04); opacity: 1; }
        }
        @keyframes sp-loader-fade {
          0% { opacity: 0; transform: translateY(8px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        .sp-loader-spin { animation: sp-loader-orbit 6s linear infinite; }
        .sp-loader-spin-rev { animation: sp-loader-orbit 10s linear infinite reverse; }
        .sp-loader-pulse { animation: sp-loader-breathe 2.6s ease-in-out infinite; }
        .sp-loader-in { animation: sp-loader-fade 0.55s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
      `}</style>

      {isStartup && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute w-[320px] h-[320px] rounded-full bg-[#D4AF37]/8 blur-[110px]"
        />
      )}

      <div className={`relative flex items-center justify-center ${isStartup ? 'w-32 h-32 mb-7' : 'w-20 h-20 mb-4'}`}>
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-full border border-[#D4AF37]/20"
        />
        <div
          aria-hidden="true"
          className="absolute inset-3 rounded-full border border-[#D4AF37]/30"
        />

        <div aria-hidden="true" className="absolute inset-0 sp-loader-spin">
          <span
            className="absolute rounded-full bg-[#D4AF37] shadow-[0_0_10px_rgba(212,175,55,0.85)]"
            style={{ width: isStartup ? 6 : 5, height: isStartup ? 6 : 5, top: -3, left: '50%', transform: 'translateX(-50%)' }}
          />
        </div>
        <div aria-hidden="true" className="absolute inset-3 sp-loader-spin-rev">
          <span
            className="absolute rounded-full bg-[#D4AF37]/70"
            style={{ width: isStartup ? 4 : 3, height: isStartup ? 4 : 3, bottom: -2, left: '50%', transform: 'translateX(-50%)' }}
          />
        </div>

        <svg
          aria-label="SP Staff Portal"
          viewBox="0 0 120 76"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={`${isStartup ? 'w-16 h-11' : 'w-11 h-8'} sp-loader-pulse`}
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
      </div>

      {isStartup ? (
        <div className="text-center space-y-1.5 sp-loader-in max-w-sm">
          <h1 className="text-[22px] sm:text-[24px] font-bold tracking-[-0.5px] text-[#F6F5F2]">
            Staff Portal
          </h1>
          <p className="text-[11px] font-medium text-[#D4AF37]">
            Made by : Ryan Gerrit
          </p>
          <p className="text-[10.5px] tracking-[0.08em] text-[#A9A7A0]">
            For : Lucky Cat Billiard &amp; JPE Karaoke
          </p>

          <div className="pt-6 flex flex-col items-center gap-2.5">
            <div className="w-48 h-[3px] bg-[#292929] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#D4AF37] transition-all duration-500 ease-out rounded-full"
                style={{ width: `${Math.max(12, Math.min(100, progress))}%` }}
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
