import React, { useState, useEffect } from 'react';
import {
  Trophy,
  Crown,
  Medal,
  Award,
  Sparkles,
  Clock,
  Calendar,
  CheckCircle,
  AlertCircle,
  X,
  RefreshCw,
  ChevronRight,
  TrendingUp,
  Camera,
  Flame,
  Info,
  Building2,
  Columns,
  Eye,
  Coffee
} from 'lucide-react';
import { getStreakTier, isVipStaff } from '../../utils/streakFrames';
import StreakAvatar from '../Common/StreakAvatar';

// Reusable Elegant Framed Avatar Component with Fantasy Streak Frames
function StaffAvatarFrame(props) {
  return <StreakAvatar {...props} />;
}

// Side-by-Side Column Component for either Attendance or Toilet Leaderboard
function LeaderboardColumn({
  title,
  subtitle,
  icon: HeaderIcon,
  themeColor = 'amber', // 'amber' | 'blue'
  list = [],
  type = 'attendance', // 'attendance' | 'toilet'
  onVisitStaff = null
}) {
  const isAttendance = type === 'attendance';
  const activeParticipants = isAttendance ? list.filter(item => item.total_days > 0) : list;

  const top1 = activeParticipants[0];
  const top2 = activeParticipants[1];
  const top3 = activeParticipants[2];
  const restList = activeParticipants.slice(3, 5); // Rank 4 & 5

  // Distinct rich luxury gradient backgrounds (different from Zombie zone)
  const columnBg = isAttendance
    ? 'bg-gradient-to-br from-indigo-950/85 via-slate-950/95 to-amber-950/70 border-2 border-amber-400/50 shadow-2xl shadow-amber-500/10'
    : 'bg-gradient-to-br from-cyan-950/85 via-slate-950/95 to-emerald-950/70 border-2 border-cyan-400/50 shadow-2xl shadow-cyan-500/10';

  const themeGradient = isAttendance
    ? 'from-amber-400 via-yellow-300 to-amber-500'
    : 'from-cyan-400 via-sky-300 to-emerald-400';

  const headerBorder = isAttendance ? 'border-amber-500/30' : 'border-cyan-500/30';

  const ambientGlow = isAttendance
    ? 'from-amber-500/20 via-yellow-500/10 to-transparent'
    : 'from-cyan-500/20 via-emerald-500/10 to-transparent';

  const podiumBg = isAttendance
    ? 'bg-gradient-to-b from-slate-950/90 via-indigo-950/40 to-slate-950/90 border-amber-500/30'
    : 'bg-gradient-to-b from-slate-950/90 via-cyan-950/40 to-slate-950/90 border-cyan-500/30';

  return (
    <div className={`${columnBg} rounded-3xl p-4 sm:p-5 flex flex-col justify-between shadow-2xl relative overflow-hidden backdrop-blur-md transition-all duration-200 hover:border-opacity-80`}>
      
      {/* Top ambient column glow */}
      <div
        className={`absolute top-0 right-0 w-64 h-36 bg-gradient-to-b ${ambientGlow} blur-3xl pointer-events-none`}
      />

      <div>
        {/* Column Header */}
        <div className={`flex items-center justify-between pb-3.5 mb-4 border-b ${headerBorder}`}>
          <div className="flex items-center space-x-2.5">
            <div
              className={`w-10 h-10 rounded-2xl bg-gradient-to-br ${themeGradient} flex items-center justify-center text-slate-950 shadow-md shrink-0`}
            >
              <HeaderIcon className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-white tracking-tight flex items-center space-x-1.5">
                <span>{title}</span>
              </h3>
              <p className="text-[11px] text-slate-400 font-bold">{subtitle}</p>
            </div>
          </div>

          <span
            className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
              isAttendance
                ? 'bg-amber-400/15 text-amber-300 border-amber-400/40 shadow-sm'
                : 'bg-cyan-400/15 text-cyan-300 border-cyan-400/40 shadow-sm'
            }`}
          >
            Top 5
          </span>
        </div>

        {activeParticipants.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs font-bold space-y-1">
            <p className="text-white text-sm font-black">Belum Ada Riwayat Tercatat</p>
            <p className="text-slate-400">Peringkat akan terisi otomatis saat staf mulai melakukan absensi / inspeksi.</p>
          </div>
        ) : (
          <>
            {/* MINI PODIUM (Top 3) */}
            <div className={`${podiumBg} border rounded-2xl p-3 sm:p-4 mb-4 shadow-inner`}>
              <div className="grid grid-cols-3 gap-2 items-end pt-3">
                
                {/* #2 SILVER (Kiri) */}
                {top2 ? (
                  <div
                    onClick={() => onVisitStaff?.(top2)}
                    className="flex flex-col items-center text-center cursor-pointer hover:opacity-90 active:scale-95 transition"
                    title="Klik untuk visit dashboard profil staf"
                  >
                    <StaffAvatarFrame
                      photo={top2.photo_url}
                      name={top2.name}
                      rank={2}
                      streak={top2.streak || 0}
                      size="lg"
                    />
                    <h4 className="text-xs font-black text-white truncate max-w-full mt-3.5 sm:mt-4">
                      {top2.name}
                    </h4>
                    <span className="text-[9px] text-slate-400 font-bold truncate max-w-full">
                      {top2.role}
                    </span>
                    <div className="mt-1.5 w-full py-1.5 px-1 bg-slate-950/80 rounded-xl border border-slate-800 text-[10px]">
                      <span className="block font-mono font-black text-slate-200">
                        {top2.score} Pts
                      </span>
                      <span className="text-slate-400 text-[8px] sm:text-[9px] block">
                        {isAttendance
                          ? `${top2.total_days}h • Tlt ${top2.total_late_minutes}m`
                          : `${top2.ontime_count || 0}/${top2.total_inspections}x Tepat (${top2.ontime_rate || 0}%)`}
                      </span>
                    </div>
                  </div>
                ) : <div />}

                {/* #1 GOLD (Tengah - Elevated) */}
                {top1 ? (
                  <div
                    onClick={() => onVisitStaff?.(top1)}
                    className="flex flex-col items-center text-center -translate-y-2 cursor-pointer hover:opacity-90 active:scale-95 transition"
                    title="Klik untuk visit dashboard profil staf"
                  >
                    <StaffAvatarFrame
                      photo={top1.photo_url}
                      name={top1.name}
                      rank={1}
                      streak={top1.streak || 0}
                      size="xl"
                    />
                    <h4 className="text-xs sm:text-sm font-black text-amber-200 truncate max-w-full mt-4 sm:mt-5">
                      {top1.name}
                    </h4>
                    <span className="text-[9px] text-amber-300/80 font-bold truncate max-w-full">
                      {top1.role} • {top1.venue}
                    </span>
                    <div className="mt-1.5 w-full py-2 px-1 bg-gradient-to-b from-amber-500/20 to-slate-950 rounded-xl border-2 border-amber-400/60 shadow-md text-[10px]">
                      <span className="block font-mono font-black text-amber-300 text-xs sm:text-sm">
                        {top1.score} POIN
                      </span>
                      <span className="text-slate-300 text-[9px] font-bold block mt-0.5">
                        {isAttendance
                          ? `${top1.total_days}/26 Hari • Tlt ${top1.total_late_minutes}m ${top1.late_seconds_remainder}s`
                          : `${top1.ontime_count || 0}/${top1.total_inspections}x Tepat Waktu (${top1.ontime_rate || 0}%)`}
                      </span>
                      {!isAttendance && top1.late_count > 0 && (
                        <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded-full bg-rose-500/20 text-rose-300 text-[8px] font-black">
                          ⚠️ {top1.late_count}x Telat
                        </span>
                      )}
                      {isAttendance && top1.streak > 0 && (
                        <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-300 text-[8px] font-black border border-amber-400/30">
                          🔥 {top1.streak} Hari Streak
                        </span>
                      )}
                      {isAttendance && top1.early_bird_30m_count > 0 && (
                        <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded-full bg-amber-400/20 text-amber-200 text-[8px] font-black">
                          ⚡ Awal: {top1.early_bird_30m_count}x
                        </span>
                      )}
                    </div>
                  </div>
                ) : <div />}

                {/* #3 BRONZE (Kanan) */}
                {top3 ? (
                  <div
                    onClick={() => onVisitStaff?.(top3)}
                    className="flex flex-col items-center text-center cursor-pointer hover:opacity-90 active:scale-95 transition"
                    title="Klik untuk visit dashboard profil staf"
                  >
                    <StaffAvatarFrame
                      photo={top3.photo_url}
                      name={top3.name}
                      rank={3}
                      streak={top3.streak || 0}
                      size="lg"
                    />
                    <h4 className="text-xs font-black text-white truncate max-w-full mt-3.5 sm:mt-4">
                      {top3.name}
                    </h4>
                    <span className="text-[9px] text-slate-400 font-bold truncate max-w-full">
                      {top3.role}
                    </span>
                    <div className="mt-1.5 w-full py-1.5 px-1 bg-slate-950/80 rounded-xl border border-slate-800 text-[10px]">
                      <span className="block font-mono font-black text-slate-200">
                        {top3.score} Pts
                      </span>
                      <span className="text-slate-400 text-[8px] sm:text-[9px] block">
                        {isAttendance
                          ? `${top3.total_days}h • Tlt ${top3.total_late_minutes}m`
                          : `${top3.ontime_count || 0}/${top3.total_inspections}x Tepat (${top3.ontime_rate || 0}%)`}
                      </span>
                    </div>
                  </div>
                ) : <div />}

              </div>
            </div>

            {/* RANK 4 & 5 CARDS */}
            <div className="space-y-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block px-1">
                Kandidat Posisi #4 &amp; #5:
              </span>

              {restList.map((item) => (
                <div
                  key={item.staff_id || item.name}
                  onClick={() => onVisitStaff?.(item)}
                  className="p-2.5 rounded-2xl bg-slate-900/80 border border-slate-800 hover:border-slate-700 transition flex items-center justify-between gap-2.5 shadow-sm cursor-pointer hover:bg-slate-800/80 active:scale-[0.99]"
                  title="Klik untuk visit dashboard profil staf"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <StaffAvatarFrame
                      photo={item.photo_url}
                      name={item.name}
                      rank={item.rank}
                      streak={item.streak || 0}
                      size="sm"
                    />

                    <div className="min-w-0">
                      <div className="flex items-center space-x-1.5">
                        <h5 className="text-xs font-black text-white truncate">
                          {item.name}
                        </h5>
                        <span className="text-[9px] text-slate-400 font-bold hidden sm:inline">
                          • {item.role}
                        </span>
                      </div>

                      {isAttendance ? (
                        <div className="flex flex-wrap items-center gap-1 mt-0.5 text-[9px] font-bold">
                          <span className="px-1.5 py-0.2 rounded bg-blue-950 text-blue-300 border border-blue-900/60 font-mono">
                            📅 {item.total_days}/26h
                          </span>
                          {item.streak > 0 && (
                            <span className="px-1.5 py-0.2 rounded bg-amber-950 text-amber-300 border border-amber-500/40 font-mono">
                              🔥 {item.streak}d
                            </span>
                          )}
                          <span
                            className={`px-1.5 py-0.2 rounded border font-mono ${
                              item.total_late_seconds === 0
                                ? 'bg-emerald-950 text-emerald-300 border-emerald-900/60'
                                : 'bg-rose-950 text-rose-300 border-rose-900/60'
                            }`}
                          >
                            ⏱️ {item.total_late_seconds === 0 ? 'Tepat Waktu' : `Telat ${item.total_late_minutes}m`}
                          </span>
                          {item.early_bird_30m_count > 0 && (
                            <span className="px-1.5 py-0.2 rounded bg-amber-950 text-amber-300 border border-amber-900/60 font-mono">
                              ⚡ Awal {item.early_bird_30m_count}x
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1 mt-0.5 text-[9px] font-bold">
                          <span className="px-1.5 py-0.2 rounded bg-cyan-950 text-cyan-300 border border-cyan-900/60 font-mono">
                            ⏱️ {item.ontime_count || 0}/{item.total_inspections}x Tepat ({item.ontime_rate || 0}%)
                          </span>
                          {item.late_count > 0 && (
                            <span className="px-1.5 py-0.2 rounded bg-rose-950 text-rose-300 border border-rose-900/60 font-mono">
                              ⚠️ {item.late_count}x Telat
                            </span>
                          )}
                          <span className="px-1.5 py-0.2 rounded bg-emerald-950 text-emerald-300 border border-emerald-900/60 font-mono">
                            ✓ {item.pass_rate}% Bersih
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="text-sm font-black font-mono text-amber-300 block">
                      {item.score}
                    </span>
                    <span className="text-[9px] text-slate-400 uppercase font-black">
                      Poin
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Rules Mini Footer */}
      <div className="mt-3.5 pt-2.5 border-t border-slate-800/80 text-[10px] text-slate-400 flex items-center justify-between font-bold">
        <span>{isAttendance ? 'Target: 26 Hari Kerja Maksimal' : '10 Poin Tiap Checklist Sukses'}</span>
        <span className="text-amber-300/80">{isAttendance ? 'Presisi Detik & Menit' : 'Wajib Lampirkan Foto'}</span>
      </div>
    </div>
  );
}

// Special 1-Person Spotlight: Zona Butuh Semangat / Wake-Up Call Zone
function NeedsImprovementSpotlight({ staff }) {
  const [imgError, setImgError] = useState(false);
  if (!staff) return null;

  return (
    <div className="rounded-3xl border-2 border-dashed border-amber-400/80 bg-gradient-to-r from-purple-950/70 via-slate-950/90 to-rose-950/60 p-4 sm:p-5 relative overflow-hidden shadow-2xl">
      
      {/* Playful background ambient glow */}
      <div className="absolute top-0 right-10 w-52 h-28 bg-purple-600/20 blur-2xl pointer-events-none" />

      <div className="flex flex-col md:flex-row items-center justify-between gap-4 relative z-10">
        
        {/* Left: Funny Avatar Frame with Zombie/Sleepy Effect */}
        <div className="flex items-center space-x-4">
          <div className="relative inline-block shrink-0 anim-zombie">
            
            {/* Funny Floating Zombie / Sleepy Badges */}
            <div className="absolute -top-3 -left-2 z-20 bg-slate-950/95 border-2 border-amber-400 rounded-full px-2 py-0.5 text-xs shadow-lg font-black flex items-center space-x-1">
              <span>🧟‍♂️</span>
              <span className="text-[9px] text-amber-300 tracking-wider">ZOMBIE</span>
            </div>
            
            <div className="absolute -bottom-2 -right-2 z-20 bg-purple-900 border-2 border-purple-400 rounded-full px-2 py-0.5 text-xs shadow-lg font-black">
              <span>💤 😭</span>
            </div>

            {/* Quirky Wobbly Avatar Frame */}
            <div className="w-18 h-18 sm:w-20 sm:h-20 rounded-2xl ring-4 ring-purple-500/70 border-2 border-dashed border-amber-400 overflow-hidden relative bg-slate-950 shadow-2xl flex items-center justify-center">
              {staff.photo_url && !imgError ? (
                <img
                  src={staff.photo_url}
                  alt={staff.name}
                  loading="lazy"
                  decoding="async"
                  onError={() => setImgError(true)}
                  className="w-full h-full object-cover filter contrast-110"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center font-black text-2xl text-purple-300 bg-slate-900">
                  {staff.name?.charAt(0)}
                </div>
              )}
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-500/25 text-rose-300 border border-rose-500/40 flex items-center space-x-1 shadow-sm">
                <span>☕ ZONA BUTUH NGOPI (WAKE-UP CALL)</span>
              </span>
              <span className="text-xs text-slate-400 font-bold">
                {staff.venue} • {staff.division}
              </span>
            </div>
            
            <h4 className="text-base sm:text-lg font-black text-white mt-1">
              {staff.name} <span className="text-xs text-slate-400 font-bold">({staff.role})</span>
            </h4>
            
            <p className="text-xs text-amber-300/90 font-bold mt-0.5">
              "Waduh bro, asupan kopi lagi defisit nih! Santai, anggap aja alarm biar gak mager lagi. Gass besok dateng 15 menit lebih awal biar langsung cabut dari goa zombie! 🔥☕"
            </p>
          </div>
        </div>

        {/* Right: Metrics Chips & Motivational Callout */}
        <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-3 w-full md:w-auto">
          <div className="grid grid-cols-3 gap-2 w-full sm:w-auto text-center">
            
            <div className="bg-slate-950/80 p-2 sm:p-2.5 rounded-xl border border-slate-800">
              <span className="text-[9px] text-slate-400 block uppercase font-black">Hari Kerja</span>
              <span className="font-mono font-black text-rose-400 text-xs sm:text-sm">
                {staff.total_days} / 26h
              </span>
            </div>

            <div className="bg-slate-950/80 p-2 sm:p-2.5 rounded-xl border border-slate-800">
              <span className="text-[9px] text-slate-400 block uppercase font-black">Total Telat</span>
              <span className="font-mono font-black text-rose-400 text-xs sm:text-sm">
                {staff.total_late_minutes}m
              </span>
            </div>

            <div className="bg-slate-950/80 p-2 sm:p-2.5 rounded-xl border border-slate-800">
              <span className="text-[9px] text-slate-400 block uppercase font-black">Pulang Awal</span>
              <span className="font-mono font-black text-rose-400 text-xs sm:text-sm">
                {staff.early_checkout_count}x
              </span>
            </div>

          </div>
        </div>

      </div>

      {/* Motivational Bottom Bar - Gaul & Semangat */}
      <div className="mt-3.5 pt-2.5 border-t border-purple-500/30 text-[11px] text-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-1 font-bold">
        <span className="text-purple-300/90 flex items-center space-x-1.5">
          <span>🎯</span>
          <span>Bukan buat nge-roast kok! Misi minggu ini: Gaspol dateng awal &amp; sikat checklist toilet biar naik ke panggung juara!</span>
        </span>
        <span className="text-amber-300 font-black">Target: Cabut dari Goa Zombie! 🏃💨</span>
      </div>
    </div>
  );
}

// Monthly Leader Congratulation Showcase Banner (Top #1 for Every Category)
function LeaderCongratulationBanner({ monthName, attendanceLeader, toiletLeader, onVisitStaff }) {
  if (!attendanceLeader && !toiletLeader) return null;

  const categories = [
    attendanceLeader && {
      key: 'attendance',
      categoryLabel: '1. Kedisiplinan Absensi',
      leader: attendanceLeader,
      metricText: `${attendanceLeader.score} Poin • ${attendanceLeader.total_days} Hari Kerja`,
      cardClass: 'bg-gradient-to-br from-amber-500/20 via-slate-900/90 to-yellow-500/10 border-amber-400/60',
      badgeClass: 'bg-amber-400 text-slate-950',
      accentText: 'text-amber-300'
    },
    toiletLeader && {
      key: 'toilet',
      categoryLabel: '2. Inspeksi Toilet QR',
      leader: toiletLeader,
      metricText: `${toiletLeader.score} Poin • ${toiletLeader.total_inspections || toiletLeader.inspection_count || 0} Inspeksi`,
      cardClass: 'bg-gradient-to-br from-cyan-500/20 via-slate-900/90 to-emerald-500/10 border-cyan-400/60',
      badgeClass: 'bg-cyan-400 text-slate-950',
      accentText: 'text-cyan-300'
    }
  ].filter(Boolean);

  return (
    <div className="rounded-3xl border-2 border-amber-400/70 bg-gradient-to-r from-amber-950/60 via-slate-950/95 to-cyan-950/60 p-4 sm:p-5 shadow-2xl relative overflow-hidden">
      <div className="absolute -top-10 left-1/2 -translate-x-1/2 w-96 h-24 bg-amber-400/20 blur-3xl pointer-events-none" />

      <div className="text-center mb-4 relative z-10">
        <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-300 text-[10px] font-black uppercase tracking-widest mb-1.5">
          <Crown className="w-3.5 h-3.5" />
          <span>Hall of Fame • Juara #1 Setiap Kategori</span>
        </div>
        <h3 className="text-base sm:text-xl font-black tracking-tight bg-gradient-to-r from-amber-200 via-yellow-100 to-cyan-200 bg-clip-text text-transparent">
          🎉 Congratulation for {monthName || 'This Month'} Leader 🏆
        </h3>
      </div>

      <div className={`grid grid-cols-1 ${categories.length > 1 ? 'md:grid-cols-2' : ''} gap-3 sm:gap-4 relative z-10`}>
        {categories.map((cat) => {
          const st = cat.leader;
          return (
            <div
              key={cat.key}
              onClick={() => onVisitStaff?.(st)}
              className={`${cat.cardClass} border-2 rounded-2xl p-3.5 sm:p-4 flex items-center space-x-3.5 cursor-pointer hover:scale-[1.01] transition shadow-lg`}
            >
              <div className="relative shrink-0">
                <div className={`absolute -top-2 -left-2 z-20 px-2 py-0.5 rounded-full text-[10px] font-black shadow-md flex items-center space-x-1 ${cat.badgeClass}`}>
                  <Crown className="w-3 h-3" />
                  <span>#1</span>
                </div>
                <StaffAvatarFrame
                  photo={st.photo_url}
                  name={st.name}
                  streak={st.streak_count || 0}
                  size="lg"
                  isVip={isVipStaff({ name: st.name })}
                />
              </div>

              <div className="min-w-0 flex-1">
                <span className={`text-[10px] font-black uppercase tracking-wider ${cat.accentText} block`}>
                  {cat.categoryLabel}
                </span>
                <h4 className="text-base sm:text-lg font-black text-white truncate mt-0.5">
                  {st.name}
                </h4>
                <p className="text-[11px] text-slate-300 font-bold truncate">
                  {st.venue} • {st.division || st.role}
                </p>
                <div className="mt-1.5 inline-flex items-center px-2.5 py-0.5 rounded-lg bg-slate-950/80 border border-white/10 text-[11px] font-black text-white">
                  {cat.metricText}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const MONTH_NAMES_SHORT = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

function getRecentMonthsOptions(count = 4) {
  const now = new Date();
  const witaStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(now);
  const [y, m] = witaStr.split('-').map(Number);
  const opts = [];
  for (let i = 0; i < count; i++) {
    const dt = new Date(Date.UTC(y, m - 1 - i, 15));
    const yy = dt.getUTCFullYear();
    const mm = dt.getUTCMonth() + 1;
    const key = `${yy}-${String(mm).padStart(2, '0')}`;
    const label = `${MONTH_NAMES_SHORT[mm - 1]} ${yy}${i === 0 ? ' (Bulan Ini)' : i === 1 ? ' (Bulan Lalu)' : ''}`;
    opts.push({ key, label });
  }
  return opts;
}

export default function LeaderboardModal({ isOpen, onClose, onVisitStaff = null }) {
  if (!isOpen) return null;

  const monthOptions = React.useMemo(() => getRecentMonthsOptions(4), []);
  const currentMonthKey = monthOptions[0]?.key || '';
  const prevMonthKey = monthOptions[1]?.key || '';

  const [selectedMonth, setSelectedMonth] = useState(currentMonthKey);
  const [data, setData] = useState(null);
  const [prevMonthData, setPrevMonthData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchLeaderboard = async (targetMonth = selectedMonth) => {
    try {
      setLoading(true);
      setError(null);
      const qs = targetMonth ? `?month=${encodeURIComponent(targetMonth)}` : '';
      const promises = [fetch(`/api/leaderboard${qs}`, { cache: 'no-store' })];
      // Also fetch previous completed month for the Hall of Fame banner when viewing ongoing current month
      const shouldFetchPrev = targetMonth === currentMonthKey && prevMonthKey;
      if (shouldFetchPrev) {
        promises.push(fetch(`/api/leaderboard?month=${encodeURIComponent(prevMonthKey)}`, { cache: 'no-store' }));
      }

      const [res, prevRes] = await Promise.all(promises);
      if (!res.ok) throw new Error('Gagal mengambil data peringkat.');
      const json = await res.json();
      setData(json);

      if (shouldFetchPrev && prevRes?.ok) {
        const prevJson = await prevRes.json();
        setPrevMonthData(prevJson);
      } else if (!shouldFetchPrev) {
        setPrevMonthData(null);
      }
    } catch (err) {
      console.error('Error fetching leaderboard:', err);
      setError(err.message || 'Terjadi kesalahan saat memuat leaderboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLeaderboard(selectedMonth);
  }, [selectedMonth]);

  const period = data?.period;
  const attendanceList = data?.attendance || [];
  const toiletList = data?.toilet || [];
  const needsImprovementStaff = data?.needsImprovement;
  const isCurrentMonth = selectedMonth === currentMonthKey;

  // Hall of Fame Congratulation Banner: always celebrate the last completed month (e.g. November) when viewing ongoing month
  const bannerSource = isCurrentMonth && prevMonthData ? prevMonthData : data;
  const bannerMonthName = isCurrentMonth
    ? (prevMonthData?.period?.monthName || monthOptions[1]?.label?.replace(' (Bulan Lalu)', '') || 'Bulan Lalu')
    : (period?.monthName || monthOptions.find((o) => o.key === selectedMonth)?.label);
  const attendanceLeader = (bannerSource?.attendance || []).filter((item) => item.total_days > 0)[0] || null;
  const toiletLeader = (bannerSource?.toilet || [])[0] || null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/85 backdrop-blur-md animate-fade-in overflow-y-auto">
      
      {/* Festive & Zombie CSS Keyframe Styles */}
      <style>{`
        @keyframes festive-float {
          0% { transform: translateY(0px) rotate(0deg); opacity: 0.8; }
          50% { transform: translateY(-12px) rotate(15deg); opacity: 1; }
          100% { transform: translateY(0px) rotate(0deg); opacity: 0.8; }
        }
        @keyframes festive-shimmer {
          0% { opacity: 0.3; transform: scale(0.95); }
          50% { opacity: 0.9; transform: scale(1.05); }
          100% { opacity: 0.3; transform: scale(0.95); }
        }
        @keyframes zombie-wobble {
          0% { transform: rotate(0deg); }
          25% { transform: rotate(-3deg); }
          50% { transform: rotate(3deg); }
          75% { transform: rotate(-2deg); }
          100% { transform: rotate(0deg); }
        }
        .anim-float { animation: festive-float 3s ease-in-out infinite; }
        .anim-float-delay { animation: festive-float 3.5s ease-in-out 1.2s infinite; }
        .anim-shimmer { animation: festive-shimmer 2.5s ease-in-out infinite; }
        .anim-zombie { animation: zombie-wobble 4s ease-in-out infinite; }
      `}</style>

      <div className="bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 border-2 border-amber-400/50 rounded-3xl max-w-5xl w-full overflow-hidden shadow-2xl shadow-amber-500/15 flex flex-col max-h-[94vh] text-white relative">
        
        {/* Festive Ambient Background Accents */}
        <div className="absolute top-0 left-1/4 w-80 h-32 bg-amber-500/15 blur-3xl pointer-events-none anim-shimmer" />
        <div className="absolute top-0 right-1/4 w-80 h-32 bg-cyan-500/15 blur-3xl pointer-events-none anim-shimmer" />

        {/* Modal Top Header - Festive Gold & Obsidian */}
        <div className="p-4 sm:p-5 border-b border-amber-500/25 bg-slate-950/95 relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          
          <div className="flex items-center space-x-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-400 via-yellow-300 to-amber-600 flex items-center justify-center text-slate-950 shadow-lg shadow-amber-500/30 shrink-0 anim-float">
              <Trophy className="w-7 h-7 stroke-[2.5]" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base sm:text-lg font-black tracking-tight bg-gradient-to-r from-amber-300 via-yellow-200 to-amber-400 bg-clip-text text-transparent flex items-center space-x-1.5">
                  <span>LEADERBOARD STAF TERAJIN</span>
                  <span className="anim-float-delay">✨</span>
                </span>
                <span className={`px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider border flex items-center space-x-1 ${
                  isCurrentMonth
                    ? 'bg-amber-400/15 text-amber-300 border-amber-400/30'
                    : 'bg-cyan-400/15 text-cyan-300 border-cyan-400/30'
                }`}>
                  {isCurrentMonth && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />}
                  <span>{isCurrentMonth ? 'Real-Time MTD' : `Arsip ${period?.monthName || selectedMonth}`}</span>
                </span>
              </div>
              <p className="text-xs text-slate-400 font-bold mt-0.5">
                Penentuan Bonus Prestasi Bulanan: <strong className="text-white">{period?.monthName || 'Bulan Berjalan'} (1 - {period?.endDate?.split('-')[2] || '30'})</strong>
              </p>
            </div>
          </div>

          {/* Action buttons + Month Selector */}
          <div className="flex flex-wrap items-center gap-2 self-end sm:self-auto">
            {prevMonthKey && (
              <button
                type="button"
                onClick={() => setSelectedMonth(isCurrentMonth ? prevMonthKey : currentMonthKey)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-black border transition cursor-pointer ${
                  !isCurrentMonth
                    ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-md'
                    : 'bg-slate-800/90 hover:bg-slate-700 text-amber-300 border-amber-500/30'
                }`}
                title="Lihat leaderboard bulan sebelumnya / kembali ke bulan ini"
              >
                {isCurrentMonth ? '📅 Bulan Sebelumnya' : '📅 Kembali ke Bulan Ini'}
              </button>
            )}

            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="bg-slate-800/90 border border-amber-500/30 rounded-xl px-2.5 py-1.5 text-[11px] font-black text-white focus:outline-none focus:border-amber-400 cursor-pointer"
              title="Pilih Bulan Leaderboard"
            >
              {monthOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              onClick={() => fetchLeaderboard(selectedMonth)}
              disabled={loading}
              className="p-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-amber-300 border border-amber-500/30 transition shadow-sm disabled:opacity-50"
              title="Perbarui Data"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition shadow-sm"
              title="Tutup"
            >
              <X className="w-5 h-5 stroke-[2.5]" />
            </button>
          </div>
        </div>

        {/* Modal Scrollable Body: 2 Columns Side by Side + Zombie Spotlight */}
        <div className="p-3 sm:p-5 overflow-y-auto space-y-5 custom-scrollbar">

          {loading && !data && (
            <div className="py-24 text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-amber-400 animate-spin mx-auto" />
              <p className="text-sm font-bold text-slate-300">
                Menghitung skor poin, akurasi menit/detik, dan foto selfie absensi staf...
              </p>
            </div>
          )}

          {error && (
            <div className="p-4 bg-rose-950/40 border-2 border-rose-500/50 rounded-2xl text-rose-300 text-xs flex items-center space-x-2.5">
              <AlertCircle className="w-5 h-5 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {!loading && data && (
            <>
              {/* CONGRATULATION FOR MONTH LEADER BANNER */}
              <LeaderCongratulationBanner
                monthName={bannerMonthName}
                attendanceLeader={attendanceLeader}
                toiletLeader={toiletLeader}
                onVisitStaff={onVisitStaff}
              />

              {/* SIDE BY SIDE 2-COLUMN GRID */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
                
                {/* COLUMN 1: KEDISIPLINAN ABSENSI (TOP 5) */}
                <LeaderboardColumn
                  title="1. Kedisiplinan Absensi"
                  subtitle="Paling sedikit telat & hari kerja terbanyak (maks 26h)"
                  icon={Clock}
                  themeColor="amber"
                  list={attendanceList}
                  type="attendance"
                  onVisitStaff={onVisitStaff}
                />

                {/* COLUMN 2: INSPEKSI TOILET (TOP 5) */}
                <LeaderboardColumn
                  title="2. Inspeksi Toilet QR"
                  subtitle="Paling rajin merawat kebersihan toilet harian"
                  icon={Sparkles}
                  themeColor="blue"
                  list={toiletList}
                  type="toilet"
                  onVisitStaff={onVisitStaff}
                />

              </div>

              {/* SPECIAL 1-PERSON SPOTLIGHT: ZONA BUTUH NGOPI / WAKE-UP CALL ZONE */}
              {needsImprovementStaff && (
                <NeedsImprovementSpotlight staff={needsImprovementStaff} />
              )}

              {/* Informative Fair Play Footer Banner */}
              <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-blue-950/70 via-slate-950/90 to-amber-950/60 border border-amber-400/40 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-slate-300 font-bold shadow-md">
                <div className="flex items-center space-x-2 text-amber-300 font-black">
                  <Info className="w-4 h-4 shrink-0" />
                  <span>Kriteria Penilaian Bonus:</span>
                </div>
                <div className="text-[11px] text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
                  <span>📅 Kehadiran Maks 26 Hari</span>
                  <span>⏱️ Akurasi Hitungan Menit &amp; Detik</span>
                  <span>⚡ Poin Tambahan Datang 30m Awal</span>
                  <span>📸 Bukti Foto Terverifikasi</span>
                </div>
              </div>
            </>
          )}

        </div>

        {/* Modal Bottom Close Button */}
        <div className="p-3 bg-slate-950 border-t border-slate-800 text-center">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-3 rounded-2xl bg-gradient-to-r from-slate-800 to-slate-700 hover:from-slate-700 hover:to-slate-600 text-white font-black text-xs uppercase tracking-wider transition border border-slate-600 shadow-md"
          >
            Tutup Leaderboard
          </button>
        </div>

      </div>
    </div>
  );
}
