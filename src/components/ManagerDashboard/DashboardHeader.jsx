import React, { useState, useRef, useEffect } from 'react';
import { Users, Clock, AlertTriangle, MapPin, Printer, Settings, FileSpreadsheet, RotateCcw, Shield, RefreshCw, ChevronDown, ChevronUp, Minimize2, Maximize2, MoreVertical, Trophy } from 'lucide-react';

export default function DashboardHeader({
  stats,
  onPrint,
  onExportCsv,
  isExporting = false,
  onOpenSettings,
  onOpenResetLeaderboard,
  onOpenRecovery,
  onOpenLeaderboard,
  isReadOnly = false,
  isStrictViewOnly = false,
  onRefresh,
  loading = false,
  isCardsCollapsed = false,
  onToggleCards,
  density = 'compact',
  onToggleDensity
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (moreRef.current && !moreRef.current.contains(e.target)) {
        setMoreOpen(false);
      }
    };
    if (moreOpen) document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [moreOpen]);
  const cards = [
    {
      label: "Today's Shifts",
      value: stats?.totalToday ?? 0,
      icon: Users,
      color: 'text-blue-400',
      border: 'border-slate-800',
      iconBg: 'bg-blue-950/80 text-blue-400 border border-blue-500/30'
    },
    {
      label: 'Currently On Shift',
      value: stats?.activeShifts ?? 0,
      icon: Clock,
      color: 'text-emerald-400',
      border: 'border-slate-800',
      iconBg: 'bg-emerald-950/80 text-emerald-400 border border-emerald-500/30'
    },
    {
      label: 'Flagged Anomalies',
      value: stats?.flaggedAnomalies ?? 0,
      icon: AlertTriangle,
      color: stats?.flaggedAnomalies > 0 ? 'text-amber-400' : 'text-slate-300',
      border: 'border-slate-800',
      iconBg: stats?.flaggedAnomalies > 0 ? 'bg-amber-950/80 text-amber-400 border border-amber-500/30' : 'bg-slate-800/80 text-slate-400 border border-slate-700/50'
    },
    {
      label: 'GPS Geofence Match',
      value: `${stats?.gpsComplianceRate ?? stats?.wifiComplianceRate ?? 100}%`,
      icon: MapPin,
      color: 'text-indigo-400',
      border: 'border-slate-800',
      iconBg: 'bg-indigo-950/80 text-indigo-400 border border-indigo-500/30'
    }
  ];

  return (
    <div className="mb-6 space-y-4">
      {/* Title & Actions Bar */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white flex items-center space-x-2">
            <span>Shift Audit &amp; Anomaly Intelligence</span>
          </h1>
          <p className="text-xs text-slate-400 font-medium mt-1">
            Real-time compliance monitoring, biometric selfie inspection &amp; automated flags
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Primary Action 1: Refresh */}
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className={`px-4 py-2 bg-white/[0.04] hover:bg-white/[0.09] text-slate-200 rounded-full border border-white/[0.1] text-xs font-semibold flex items-center space-x-2 transition shadow-sm active:scale-95 cursor-pointer ${
                loading ? 'opacity-80 cursor-wait' : ''
              }`}
              title="Segarkan data riwayat dan statistik dashboard"
            >
              <RefreshCw className={`w-3.5 h-3.5 stroke-[2] ${loading ? 'animate-spin text-blue-400' : 'text-slate-300'}`} />
              <span>Refresh</span>
            </button>
          )}

          {/* Primary Action 2: Export Excel */}
          <button
            type="button"
            onClick={onExportCsv}
            disabled={isExporting}
            className={`px-4 py-2 ${
              isExporting
                ? 'bg-emerald-800 opacity-80 cursor-wait'
                : 'bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400'
            } text-slate-950 rounded-full text-xs font-extrabold flex items-center space-x-2 transition shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_8px_20px_-6px_rgba(16,185,129,0.5)] active:scale-95 cursor-pointer`}
            title="Export Rekap Gaji Bulanan Excel (.xlsx) seluruh staff"
          >
            <FileSpreadsheet className={`w-3.5 h-3.5 stroke-[2.2] ${isExporting ? 'animate-pulse' : ''}`} />
            <span>{isExporting ? 'Menyiapkan...' : 'Export Excel'}</span>
          </button>

          {/* Consolidated Overflow Menu for Secondary Actions */}
          <div className="relative" ref={moreRef}>
            <button
              type="button"
              onClick={() => setMoreOpen((p) => !p)}
              className="px-3.5 py-2 bg-white/[0.04] hover:bg-white/[0.09] text-slate-200 rounded-full border border-white/[0.1] text-xs font-semibold flex items-center space-x-1.5 transition active:scale-95 cursor-pointer"
              title="Pengaturan tampilan, Print PDF, Recovery & Reset"
            >
              <MoreVertical className="w-3.5 h-3.5 text-slate-300" />
              <span>Opsi</span>
            </button>

            {moreOpen && (
              <div className="absolute right-0 mt-2 w-60 rounded-2xl bg-[#0e131f]/95 backdrop-blur-xl border border-white/[0.12] shadow-[0_20px_50px_rgba(0,0,0,0.75)] p-2 z-50 space-y-1 text-xs animate-fade-in">
                {onToggleDensity && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleDensity(density === 'compact' ? 'comfort' : 'compact');
                      setMoreOpen(false);
                    }}
                    className="w-full px-3 py-2 rounded-xl hover:bg-white/[0.06] text-slate-200 flex items-center justify-between transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      {density === 'compact' ? <Maximize2 className="w-3.5 h-3.5 text-indigo-400" /> : <Minimize2 className="w-3.5 h-3.5 text-indigo-400" />}
                      <span>Mode Tabel: {density === 'compact' ? 'Compact' : 'Comfort'}</span>
                    </span>
                    <span className="text-[10px] font-bold text-indigo-300">Ubah</span>
                  </button>
                )}

                {onToggleCards && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleCards();
                      setMoreOpen(false);
                    }}
                    className="w-full px-3 py-2 rounded-xl hover:bg-white/[0.06] text-slate-200 flex items-center gap-2 transition cursor-pointer"
                  >
                    {isCardsCollapsed ? <ChevronDown className="w-3.5 h-3.5 text-blue-400" /> : <ChevronUp className="w-3.5 h-3.5 text-slate-400" />}
                    <span>{isCardsCollapsed ? 'Tampilkan Ringkasan KPI' : 'Lipat Ringkasan KPI'}</span>
                  </button>
                )}

                {onOpenLeaderboard && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenLeaderboard();
                      setMoreOpen(false);
                    }}
                    className="w-full px-3 py-2 rounded-xl hover:bg-amber-500/10 text-amber-200 flex items-center gap-2 transition cursor-pointer"
                  >
                    <Trophy className="w-3.5 h-3.5 text-amber-400" />
                    <span>Leaderboard Bonus</span>
                  </button>
                )}

                {!isStrictViewOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      onPrint();
                      setMoreOpen(false);
                    }}
                    className="w-full px-3 py-2 rounded-xl hover:bg-white/[0.06] text-slate-200 flex items-center gap-2 transition cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 text-blue-400" />
                    <span>Print / Export PDF</span>
                  </button>
                )}

                {!isReadOnly && (
                  <>
                    <div className="my-1 border-t border-white/[0.08]" />
                    <button
                      type="button"
                      onClick={() => {
                        onOpenSettings();
                        setMoreOpen(false);
                      }}
                      className="w-full px-3 py-2 rounded-xl hover:bg-white/[0.06] text-slate-200 flex items-center gap-2 transition cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5 text-slate-300" />
                      <span>Pengaturan Venue &amp; Gatekeeper</span>
                    </button>

                    {onOpenRecovery && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenRecovery();
                          setMoreOpen(false);
                        }}
                        className="w-full px-3 py-2 rounded-xl hover:bg-blue-500/10 text-blue-300 flex items-center gap-2 transition cursor-pointer"
                      >
                        <Shield className="w-3.5 h-3.5 text-blue-400" />
                        <span>Recovery &amp; Health Switch</span>
                      </button>
                    )}

                    {onOpenResetLeaderboard && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenResetLeaderboard();
                          setMoreOpen(false);
                        }}
                        className="w-full px-3 py-2 rounded-xl hover:bg-rose-500/15 text-rose-300 flex items-center gap-2 transition cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-rose-400" />
                        <span>Master Reset / Wipe Data</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* KPI Summary Cards (Collapsible) */}
      {!isCardsCollapsed && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 animate-fade-in">
          {cards.map((card, idx) => {
            const Icon = card.icon;
            return (
              <div
                key={idx}
                className={`p-4 rounded-2xl bg-[#0f1422]/85 backdrop-blur-xl border border-white/[0.08] shadow-[0_10px_30px_-10px_rgba(0,0,0,0.65)] flex items-center justify-between`}
              >
                <div>
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                    {card.label}
                  </span>
                  <span className={`text-xl sm:text-2xl font-bold mt-0.5 block font-mono ${card.color}`}>
                    {card.value}
                  </span>
                </div>
                <div className={`w-10 h-10 rounded-xl ${card.iconBg} flex items-center justify-center shrink-0 shadow-xs`}>
                  <Icon className="w-5 h-5 stroke-[2]" />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
