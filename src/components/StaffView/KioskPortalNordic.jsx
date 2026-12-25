import React, { useEffect, useMemo, useState } from 'react';
import {
  LogOut,
  Calendar,
  QrCode,
  Megaphone,
  ShieldAlert,
  FileText,
  Clock,
  Trophy,
  Star,
  MessageSquare,
  BookOpen,
  Award,
  ChevronRight,
  Sun,
  Moon,
  Map as MapIcon,
  KeyRound,
  Home,
  User
} from 'lucide-react';
import { getMyRoster, getBreakAuthCode, isLuckyCatServer } from '../../utils/api';
import { getOperationalDateYMD } from '../../utils/time';
import LiveWitaClock from '../Common/LiveWitaClock';
import '../../styles/portalTheme.css';

function getStoredStaffTheme() {
  if (typeof window === 'undefined') return 'dark';
  return window.localStorage.getItem('rz_staff_theme') || 'dark';
}

function getInitials(name = '') {
  return String(name)
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'SP';
}

function formatBreakElapsed(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function BreakCodeCard({ staffId }) {
  const [codeObj, setCodeObj] = useState(null);
  const [loading, setLoading] = useState(false);

  const loadCode = async () => {
    setLoading(true);
    try {
      const res = await getBreakAuthCode({ staffId });
      setCodeObj(res);
    } catch {
      setCodeObj(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={loadCode}
      className="w-full p-4 rounded-[20px] flex items-center justify-between gap-3 text-left cursor-pointer transition hover:opacity-95 active:scale-[0.99]"
      style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0"
          style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}
        >
          <KeyRound className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div className="text-[13.5px] font-semibold" style={{ color: 'var(--sp-ink)' }}>
            Kode Break (1x Pakai)
          </div>
          <div className="text-[11.5px] font-mono" style={{ color: 'var(--sp-muted)' }}>
            {loading ? 'Membuat kode…' : codeObj?.code ? `Kode aktif: ${codeObj.code}` : 'Ketuk untuk buat kode izin break'}
          </div>
        </div>
      </div>
      <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--sp-muted)' }} />
    </button>
  );
}

export default function KioskPortalNordic({
  staff,
  activeShift,
  hasApprovedEarlyLeaveToday,
  onSelectToilet,
  onOpenStaffLeaveModal,
  onOpenRosterModal,
  onOpenFloorPlan,
  onOpenShiftDetails,
  onOpenSopModal,
  myStation,
  onTriggerCamera,
  onLogout,
  leaveUpdateCount = 0,
  unreadAnnouncementsCount = 0,
  onOpenAnnouncements,
  pointTotal = 0,
  pendingPointsCount = 0,
  pendingPeerSwaps = [],
  onOpenPointHistory,
  onOpenPendingPoints,
  onOpenAttendanceHistory,
  onOpenStaffReportModal,
  onOpenStaffQuizModal,
  activeOvertime,
  onOpenOvertimeModal,
  onOpenKudosModal,
  onOpenSuggestionModal
}) {
  const [theme, setTheme] = useState(getStoredStaffTheme);
  const [activeTab, setActiveTab] = useState('HOME');
  const [todayRosterEntry, setTodayRosterEntry] = useState(null);
  const [now, setNow] = useState(() => new Date());

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try {
      window.localStorage.setItem('rz_staff_theme', next);
    } catch {}
  };

  useEffect(() => {
    if (!staff?.id) return;
    let alive = true;
    const todayYmd = getOperationalDateYMD();
    getMyRoster(staff.id)
      .then((res) => {
        if (!alive) return;
        const entry = (res?.entries || []).find((e) => e.date === todayYmd) || null;
        setTodayRosterEntry(entry ? { ...entry, date: todayYmd } : null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [staff?.id]);

  const breakStatus = activeShift?.break_status || 'NONE';
  const isOnBreak = Boolean(
    activeShift && (breakStatus === 'ON_BREAK' || (activeShift.break_start_at && !activeShift.break_end_at))
  );
  const hasTakenBreak = Boolean(
    activeShift && ((activeShift.break_count >= 1) || breakStatus === 'COMPLETED')
  );
  const isOnDuty = Boolean(
    activeShift && !activeShift.checkout_time && !activeShift.actual_checkout_at && !isOnBreak
  );

  useEffect(() => {
    const ms = isOnBreak ? 1000 : 30000;
    const id = setInterval(() => {
      if (!document.hidden) setNow(new Date());
    }, ms);
    return () => clearInterval(id);
  }, [isOnBreak]);

  const breakStartedRaw = activeShift?.break_start_time || activeShift?.break_start_at;
  const breakElapsedSec = useMemo(() => {
    if (!isOnBreak || !breakStartedRaw) return 0;
    return Math.max(0, Math.floor((now.getTime() - new Date(breakStartedRaw).getTime()) / 1000));
  }, [isOnBreak, breakStartedRaw, now]);

  const normVenue = String(staff?.venue || '').toLowerCase();
  const isLuckyCat = normVenue.includes('lucky');
  const isRosterOff = Boolean(
    todayRosterEntry?.isOff || String(todayRosterEntry?.label || '').toUpperCase() === 'OFF'
  );
  const rosterLeaveLabel =
    todayRosterEntry?.leaveType ||
    (['CUTI', 'IZIN', 'SAKIT', 'ALPHA'].includes(String(todayRosterEntry?.label || '').toUpperCase())
      ? String(todayRosterEntry.label).toUpperCase()
      : '');
  const shiftStartLabel = todayRosterEntry?.startTime || staff?.shift_start || '10:00';
  const shiftEndLabel = todayRosterEntry?.endTime || staff?.shift_end || '19:00';
  const shiftName = isRosterOff
    ? 'Hari Libur (OFF)'
    : rosterLeaveLabel
      ? `Status: ${rosterLeaveLabel}`
      : todayRosterEntry?.label || 'Shift Hari Ini';

  const shiftAllowsBreak = isLuckyCat || staff?.allows_break === 1 || activeShift?.allows_break === 1;
  const canStartBreak = isOnDuty && !hasTakenBreak && shiftAllowsBreak;
  const roleLower = String(staff?.role || staff?.division || '').toLowerCase();
  const showBreakCodeGen = Boolean(staff?.is_captain || roleLower.includes('captain') || roleLower.includes('manager') || roleLower.includes('hod'));

  const totalAlerts = pendingPointsCount + pendingPeerSwaps.length + unreadAnnouncementsCount + leaveUpdateCount;
  const handleNoticeClick = () => {
    if (pendingPointsCount > 0 && onOpenPendingPoints) onOpenPendingPoints();
    else if (pendingPeerSwaps.length > 0 && onOpenRosterModal) onOpenRosterModal('SWAP_INCOMING');
    else if (unreadAnnouncementsCount > 0 && onOpenAnnouncements) onOpenAnnouncements();
    else if (leaveUpdateCount > 0 && onOpenStaffLeaveModal) onOpenStaffLeaveModal();
  };

  const heroStatus = isOnBreak
    ? { label: `Istirahat · ${formatBreakElapsed(breakElapsedSec)}`, dot: '#fbbf24' }
    : isOnDuty
      ? { label: 'Sedang Bertugas', dot: '#6ea3ff' }
      : isRosterOff
        ? { label: 'Hari Libur', dot: '#94a3b8' }
        : rosterLeaveLabel
          ? { label: rosterLeaveLabel, dot: '#f3a194' }
          : { label: 'Siap Check-In', dot: '#8ce0ad' };

  const noticeSummaryParts = [];
  if (pendingPointsCount > 0) noticeSummaryParts.push(`${pendingPointsCount} poin`);
  if (pendingPeerSwaps.length > 0) noticeSummaryParts.push(`${pendingPeerSwaps.length} tukar shift`);
  if (unreadAnnouncementsCount > 0) noticeSummaryParts.push(`${unreadAnnouncementsCount} pengumuman`);
  if (leaveUpdateCount > 0) noticeSummaryParts.push(`${leaveUpdateCount} update izin`);

  const todayDisplay = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Makassar',
        weekday: 'short',
        day: 'numeric',
        month: 'short'
      }).format(now);
    } catch {
      return '';
    }
  }, [now]);

  const showFloorPlanTile = Boolean(onOpenFloorPlan && isLuckyCatServer(staff?.venue, staff?.division));

  return (
    <div
      className="sp-nb relative min-h-screen flex flex-col items-center"
      data-theme={theme}
      style={{ fontFamily: 'var(--sp-font-sans)', color: 'var(--sp-ink)' }}
    >
      <div
        aria-hidden="true"
        className="sp-login-backdrop pointer-events-none fixed inset-0 z-0"
      />

      <div className="relative z-10 w-full max-w-[440px] flex-1 flex flex-col px-4 pt-5 pb-28 gap-3.5">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {staff?.photo_url ? (
              <img
                src={staff.photo_url}
                alt={staff?.name || 'Staf'}
                className="w-11 h-11 rounded-[14px] object-cover shrink-0"
                style={{ border: '1px solid var(--sp-border)' }}
              />
            ) : (
              <div
                className="w-11 h-11 rounded-[14px] flex items-center justify-center font-bold text-sm text-white shrink-0"
                style={{ background: 'linear-gradient(135deg, #4f739e 0%, #243b5a 100%)' }}
              >
                {getInitials(staff?.name)}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-[16px] font-bold tracking-[-0.02em] truncate" style={{ color: 'var(--sp-ink)' }}>
                Halo, {staff?.name || 'Staf'}
              </div>
              <div className="text-[11.5px] truncate" style={{ color: 'var(--sp-muted)' }}>
                {staff?.division || staff?.role || 'Staff'} · {staff?.venue || '-'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className="font-mono text-[11px] font-semibold px-2.5 py-1.5 rounded-full tabular-nums"
              style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)', color: 'var(--sp-accent)' }}
            >
              <LiveWitaClock separator=":" hideSeconds suffixClassName="hidden" />
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Ganti tema"
              title="Ganti tema"
              className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition hover:opacity-85"
              style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)', color: 'var(--sp-muted)' }}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Keluar"
              title="Keluar"
              className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition hover:opacity-85"
              style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)', color: 'var(--sp-muted)' }}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {activeTab === 'HOME' && (
          <div className="flex flex-col gap-3.5">
            {totalAlerts > 0 && (
              <button
                type="button"
                onClick={handleNoticeClick}
                className="w-full flex items-center justify-between gap-2.5 px-3.5 py-3 rounded-[16px] text-left text-[12.5px] font-semibold cursor-pointer transition hover:opacity-95"
                style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)', color: 'var(--sp-ink)' }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="inline-flex items-center justify-center rounded-full font-mono text-[10.5px] font-bold text-white shrink-0"
                    style={{ minWidth: '20px', height: '20px', padding: '0 6px', background: '#2563eb' }}
                  >
                    {totalAlerts}
                  </span>
                  <span className="truncate">Perlu dicek: {noticeSummaryParts.join(' · ')}</span>
                </div>
                <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--sp-muted)' }} />
              </button>
            )}

            <section
              className="rounded-[26px] p-5 text-[#f1f5f9] flex flex-col gap-3.5"
              style={{
                background: 'linear-gradient(140deg, #274166 0%, #172438 100%)',
                border: '1px solid rgba(127, 167, 214, 0.28)',
                boxShadow: '0 14px 36px rgba(20, 40, 72, 0.28)'
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-slate-300/80">
                  Shift Hari Ini · {todayDisplay}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white/14 text-white">
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: heroStatus.dot }} />
                  <span>{heroStatus.label}</span>
                </span>
              </div>

              <div>
                <div className="text-[26px] font-bold tracking-[-0.03em] leading-tight">
                  {isRosterOff ? 'OFF' : `${shiftStartLabel} – ${shiftEndLabel}`}
                </div>
                <div className="text-[12.5px] text-slate-200/80 mt-1">
                  {shiftName} · {myStation?.label || (isLuckyCat ? 'Grace 10 mnt · Break tersedia' : 'Grace 10 mnt · JP No-Break')}
                  {hasApprovedEarlyLeaveToday ? ' · Pulang Awal di-ACC' : ''}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-0.5">
                {isOnBreak ? (
                  <button
                    type="button"
                    onClick={() => onTriggerCamera?.('BREAK_END')}
                    className="col-span-2 py-3 rounded-[15px] bg-white text-[#162e4d] text-[13px] font-bold cursor-pointer active:scale-[0.98] transition"
                  >
                    Selesai Istirahat
                  </button>
                ) : isOnDuty ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onTriggerCamera?.('OUT')}
                      className="py-3 rounded-[15px] bg-white text-[#162e4d] text-[13px] font-bold cursor-pointer active:scale-[0.98] transition"
                    >
                      Check-Out
                    </button>
                    {canStartBreak ? (
                      <button
                        type="button"
                        onClick={() => onTriggerCamera?.('BREAK_START')}
                        className="py-3 rounded-[15px] border border-white/25 bg-white/10 text-white text-[13px] font-semibold cursor-pointer active:scale-[0.98] transition"
                      >
                        Mulai Istirahat
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenShiftDetails?.()}
                        className="py-3 rounded-[15px] border border-white/25 bg-white/10 text-white text-[13px] font-semibold cursor-pointer active:scale-[0.98] transition"
                      >
                        Detail Shift
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onTriggerCamera?.('IN')}
                      className="py-3 rounded-[15px] bg-white text-[#162e4d] text-[13px] font-bold cursor-pointer active:scale-[0.98] transition"
                    >
                      Check-In
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenShiftDetails?.()}
                      className="py-3 rounded-[15px] border border-white/25 bg-white/10 text-white text-[13px] font-semibold cursor-pointer active:scale-[0.98] transition"
                    >
                      Detail Shift
                    </button>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={() => onOpenShiftDetails?.()}
                className="w-full pt-2.5 border-t border-white/12 flex items-center justify-between text-[11.5px] text-slate-200/80 cursor-pointer"
              >
                <span>Lihat detail &amp; aturan shift</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </section>

            <button
              type="button"
              onClick={() => (pendingPointsCount > 0 && onOpenPendingPoints ? onOpenPendingPoints() : onOpenPointHistory?.())}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-[20px] text-left cursor-pointer transition hover:opacity-95"
              style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
            >
              <div>
                <div className="text-[11.5px]" style={{ color: 'var(--sp-muted)' }}>Total Poin Aktif</div>
                <div
                  className="font-mono text-[20px] font-bold tabular-nums"
                  style={{ color: pointTotal < 0 ? '#f3a194' : '#8ce0ad' }}
                >
                  {pointTotal > 0 ? `+${pointTotal}` : pointTotal} Poin
                </div>
              </div>
              <span
                className="px-3 py-1.5 rounded-full text-[11.5px] font-semibold"
                style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}
              >
                {pendingPointsCount > 0 ? `${pendingPointsCount} Pending` : 'Riwayat'}
              </span>
            </button>

            <div className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em] px-1 pt-0.5" style={{ color: 'var(--sp-muted)' }}>
              Akses Cepat
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onOpenRosterModal?.(pendingPeerSwaps.length > 0 ? 'SWAP_INCOMING' : (staff?.is_captain ? 'CAPTAIN' : 'MY'))}
                className="p-4 rounded-[20px] text-left flex flex-col gap-2 cursor-pointer transition hover:-translate-y-[1px] active:scale-[0.98]"
                style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
              >
                <div className="flex items-center justify-between w-full">
                  <div className="w-9 h-9 rounded-[12px] flex items-center justify-center" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                    <Calendar className="w-4 h-4" />
                  </div>
                  {pendingPeerSwaps.length > 0 && (
                    <span className="inline-flex items-center justify-center rounded-full font-mono text-[10px] font-bold text-white" style={{ minWidth: '18px', height: '18px', padding: '0 5px', background: '#2563eb' }}>
                      {pendingPeerSwaps.length}
                    </span>
                  )}
                </div>
                <div className="text-[13.5px] font-bold" style={{ color: 'var(--sp-ink)' }}>Roster &amp; Swap</div>
                <div className="text-[11px] -mt-1.5" style={{ color: 'var(--sp-muted)' }}>Jadwal &amp; tukar shift</div>
              </button>

              {showFloorPlanTile ? (
                <button
                  type="button"
                  onClick={onOpenFloorPlan}
                  className="p-4 rounded-[20px] text-left flex flex-col gap-2 cursor-pointer transition hover:-translate-y-[1px] active:scale-[0.98]"
                  style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
                >
                  <div className="w-9 h-9 rounded-[12px] flex items-center justify-center" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                    <MapIcon className="w-4 h-4" />
                  </div>
                  <div className="text-[13.5px] font-bold" style={{ color: 'var(--sp-ink)' }}>Denah Floor</div>
                  <div className="text-[11px] -mt-1.5" style={{ color: 'var(--sp-muted)' }}>{myStation?.label || 'Posisi jaga hari ini'}</div>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSelectToilet}
                  className="p-4 rounded-[20px] text-left flex flex-col gap-2 cursor-pointer transition hover:-translate-y-[1px] active:scale-[0.98]"
                  style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
                >
                  <div className="w-9 h-9 rounded-[12px] flex items-center justify-center" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                    <QrCode className="w-4 h-4" />
                  </div>
                  <div className="text-[13.5px] font-bold" style={{ color: 'var(--sp-ink)' }}>Toilet QR</div>
                  <div className="text-[11px] -mt-1.5" style={{ color: 'var(--sp-muted)' }}>Scan &amp; cek kebersihan</div>
                </button>
              )}

              <button
                type="button"
                onClick={onOpenAnnouncements}
                className="p-4 rounded-[20px] text-left flex flex-col gap-2 cursor-pointer transition hover:-translate-y-[1px] active:scale-[0.98]"
                style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
              >
                <div className="flex items-center justify-between w-full">
                  <div className="w-9 h-9 rounded-[12px] flex items-center justify-center" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                    <Megaphone className="w-4 h-4" />
                  </div>
                  {unreadAnnouncementsCount > 0 && (
                    <span className="inline-flex items-center justify-center rounded-full font-mono text-[10px] font-bold text-white" style={{ minWidth: '18px', height: '18px', padding: '0 5px', background: '#2563eb' }}>
                      {unreadAnnouncementsCount}
                    </span>
                  )}
                </div>
                <div className="text-[13.5px] font-bold" style={{ color: 'var(--sp-ink)' }}>Pengumuman</div>
                <div className="text-[11px] -mt-1.5" style={{ color: 'var(--sp-muted)' }}>Info terbaru outlet</div>
              </button>

              <button
                type="button"
                onClick={onOpenStaffReportModal}
                className="p-4 rounded-[20px] text-left flex flex-col gap-2 cursor-pointer transition hover:-translate-y-[1px] active:scale-[0.98]"
                style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
              >
                <div className="w-9 h-9 rounded-[12px] flex items-center justify-center" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                  <ShieldAlert className="w-4 h-4" />
                </div>
                <div className="text-[13.5px] font-bold" style={{ color: 'var(--sp-ink)' }}>Aduan Rahasia</div>
                <div className="text-[11px] -mt-1.5" style={{ color: 'var(--sp-muted)' }}>Laporan ke manajemen</div>
              </button>
            </div>

            {showBreakCodeGen && <BreakCodeCard staffId={staff?.id} />}
          </div>
        )}

        {activeTab === 'ACTIVITY' && (
          <div className="flex flex-col gap-3.5">
            <div className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em] px-1" style={{ color: 'var(--sp-muted)' }}>
              Pengajuan &amp; Fitur
            </div>

            <div className="rounded-[22px] overflow-hidden" style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}>
              {[
                { label: 'Ajukan Izin, Cuti & Sakit', sub: 'Termasuk izin pulang awal', Icon: FileText, onClick: onOpenStaffLeaveModal, badge: leaveUpdateCount },
                { label: 'Lembur (Overtime)', sub: activeOvertime ? 'Ada sesi lembur aktif' : 'Catat & cek status lembur', Icon: Clock, onClick: onOpenOvertimeModal, badge: activeOvertime ? 1 : 0 },
                ...(onOpenStaffQuizModal && isLuckyCat ? [{ label: 'Kuis Mingguan', sub: 'Bonus poin · Khusus LuckyCat', Icon: Trophy, onClick: onOpenStaffQuizModal }] : []),
                ...(onOpenKudosModal ? [{ label: 'Beri Bintang Apresiasi', sub: 'Kirim kudos ke rekan kerja', Icon: Star, onClick: onOpenKudosModal }] : []),
                ...(onOpenSuggestionModal ? [{ label: 'Kirim Saran & Ide', sub: 'Masukan langsung ke manajemen', Icon: MessageSquare, onClick: onOpenSuggestionModal }] : [])
              ].map((row, idx) => (
                <button
                  key={row.label}
                  type="button"
                  onClick={row.onClick}
                  className="w-full px-4 py-3.5 flex items-center gap-3 text-left cursor-pointer transition hover:opacity-90"
                  style={idx > 0 ? { borderTop: '1px solid var(--sp-border)' } : undefined}
                >
                  <div className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                    <row.Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13.5px] font-semibold" style={{ color: 'var(--sp-ink)' }}>{row.label}</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--sp-muted)' }}>{row.sub}</div>
                  </div>
                  {row.badge > 0 && (
                    <span className="inline-flex items-center justify-center rounded-full font-mono text-[10px] font-bold text-white" style={{ minWidth: '18px', height: '18px', padding: '0 5px', background: '#2563eb' }}>
                      {row.badge}
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--sp-muted)' }} />
                </button>
              ))}
            </div>

            {showFloorPlanTile && (
              <button
                type="button"
                onClick={onSelectToilet}
                className="w-full px-4 py-3.5 rounded-[20px] flex items-center gap-3 text-left cursor-pointer"
                style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
              >
                <div className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                  <QrCode className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[13.5px] font-semibold" style={{ color: 'var(--sp-ink)' }}>Scan Toilet QR</div>
                  <div className="text-[11.5px]" style={{ color: 'var(--sp-muted)' }}>Ceklis kebersihan area</div>
                </div>
                <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--sp-muted)' }} />
              </button>
            )}
          </div>
        )}

        {activeTab === 'PROFILE' && (
          <div className="flex flex-col gap-3.5">
            <div className="p-5 rounded-[24px] flex items-center gap-3.5" style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}>
              {staff?.photo_url ? (
                <img
                  src={staff.photo_url}
                  alt={staff?.name || 'Staf'}
                  className="w-14 h-14 rounded-[18px] object-cover shrink-0"
                  style={{ border: '1px solid var(--sp-border)' }}
                />
              ) : (
                <div
                  className="w-14 h-14 rounded-[18px] flex items-center justify-center font-bold text-lg text-white shrink-0"
                  style={{ background: 'linear-gradient(135deg, #4f739e 0%, #243b5a 100%)' }}
                >
                  {getInitials(staff?.name)}
                </div>
              )}
              <div className="flex-1 min-w-0">
                <div className="text-[17px] font-bold truncate" style={{ color: 'var(--sp-ink)' }}>{staff?.name || 'Staf'}</div>
                <div className="text-[12px] truncate" style={{ color: 'var(--sp-muted)' }}>
                  {staff?.division || staff?.role || 'Staff'} · {staff?.venue || '-'}
                </div>
              </div>
              <span
                className="font-mono text-[10px] font-semibold px-2.5 py-1 rounded-full shrink-0"
                style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}
              >
                Preview
              </span>
            </div>

            <div className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em] px-1" style={{ color: 'var(--sp-muted)' }}>
              Informasi &amp; Aturan
            </div>

            <div className="rounded-[22px] overflow-hidden" style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}>
              {[
                ...(onOpenSopModal ? [{ label: 'SOP & Aturan Divisi', sub: 'Panduan kerja terbaru', Icon: BookOpen, onClick: onOpenSopModal }] : []),
                { label: 'Riwayat Kehadiran', sub: 'Absen, telat & alpa', Icon: Clock, onClick: () => onOpenAttendanceHistory?.('LATE') },
                { label: 'Riwayat Poin', sub: 'Bonus & sanggahan poin', Icon: Award, onClick: onOpenPointHistory }
              ].map((row, idx) => (
                <button
                  key={row.label}
                  type="button"
                  onClick={row.onClick}
                  className="w-full px-4 py-3.5 flex items-center gap-3 text-left cursor-pointer transition hover:opacity-90"
                  style={idx > 0 ? { borderTop: '1px solid var(--sp-border)' } : undefined}
                >
                  <div className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0" style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}>
                    <row.Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13.5px] font-semibold" style={{ color: 'var(--sp-ink)' }}>{row.label}</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--sp-muted)' }}>{row.sub}</div>
                  </div>
                  <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--sp-muted)' }} />
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onLogout}
              className="w-full px-4 py-3.5 rounded-[22px] flex items-center gap-3 text-left cursor-pointer transition hover:opacity-90"
              style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)', color: theme === 'light' ? '#c25548' : '#f3a194' }}
            >
              <div
                className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0"
                style={{ background: theme === 'light' ? '#fbeae7' : '#361e1a' }}
              >
                <LogOut className="w-4 h-4" />
              </div>
              <div className="flex-1 text-[13.5px] font-semibold">Keluar Akun</div>
              <ChevronRight className="w-4 h-4 shrink-0" />
            </button>
          </div>
        )}
      </div>

      <nav className="fixed left-1/2 -translate-x-1/2 bottom-4 z-30 w-[calc(100%-28px)] max-w-[412px]">
        <div
          className="p-1.5 rounded-full grid grid-cols-3 gap-1 shadow-2xl"
          style={{ background: 'var(--sp-surface)', border: '1px solid var(--sp-border)' }}
        >
          {[
            { id: 'HOME', label: 'Home', Icon: Home, dot: pendingPointsCount > 0 || pendingPeerSwaps.length > 0 },
            { id: 'ACTIVITY', label: 'Aktivitas', Icon: Clock, dot: Boolean(activeOvertime) || leaveUpdateCount > 0 },
            { id: 'PROFILE', label: 'Profil', Icon: User, dot: false }
          ].map((t) => {
            const isAct = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className="py-2.5 px-2 rounded-full text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                style={isAct
                  ? { background: 'var(--sp-ink)', color: 'var(--sp-bg)' }
                  : { background: 'transparent', color: 'var(--sp-muted)' }}
              >
                <t.Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
                {t.dot && !isAct && (
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: '#2563eb' }} />
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
