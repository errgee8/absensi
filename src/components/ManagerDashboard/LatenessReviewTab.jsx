import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Search,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Eye,
  Check
} from 'lucide-react';
import { getShifts, reviewLateCheckin, clearShiftLateness } from '../../utils/api';
import {
  getOperationalDateYMD,
  formatWitaTimeOnly,
  formatWitaDateOnly
} from '../../utils/time';
import { resolveShift, computeEffectiveLateMinutes } from '../../utils/shiftResolver';
import { showToast } from '../Common/Toast';

export default function LatenessReviewTab({
  schedules = [],
  adminAuth,
  isReadOnly = false,
  onReviewLateModal,
  onInspectStaff,
  onCountChange,
  onDataChanged
}) {
  const [shifts, setShifts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState('THIS_MONTH'); // 'THIS_MONTH' | 'LAST_7' | 'LAST_30' | 'ALL'
  const [statusFilter, setStatusFilter] = useState('NEEDS_ACTION'); // 'NEEDS_ACTION' | 'REJECTED' | 'APPROVED' | 'ALL'
  const [venueFilter, setVenueFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState(null);

  const loadLateShifts = useCallback(async () => {
    setLoading(true);
    try {
      const CLEAN_RESET_DATE = '2026-11-23';
      const now = new Date();
      const opToday = getOperationalDateYMD(now);
      let startDate = CLEAN_RESET_DATE;
      let endDate = opToday;

      if (period === 'THIS_MONTH') {
        const [y, m] = opToday.split('-');
        const monthStart = `${y}-${m}-01`;
        startDate = monthStart < CLEAN_RESET_DATE ? CLEAN_RESET_DATE : monthStart;
        const lastDay = new Date(Number(y), Number(m), 0).getDate();
        endDate = `${y}-${m}-${String(lastDay).padStart(2, '0')}`;
      } else if (period === 'LAST_7') {
        const [y, m, d] = opToday.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d - 7, 12, 0, 0));
        const d7 = dt.toISOString().slice(0, 10);
        startDate = d7 < CLEAN_RESET_DATE ? CLEAN_RESET_DATE : d7;
        endDate = opToday;
      } else if (period === 'LAST_30') {
        const [y, m, d] = opToday.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d - 30, 12, 0, 0));
        const d30 = dt.toISOString().slice(0, 10);
        startDate = d30 < CLEAN_RESET_DATE ? CLEAN_RESET_DATE : d30;
        endDate = opToday;
      } else if (period === 'ALL') {
        startDate = CLEAN_RESET_DATE;
        endDate = null;
      }

      const data = await getShifts({ startDate, endDate });
      setShifts(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to load late shifts:', err);
      showToast('Gagal memuat daftar flag keterlambatan.', 'error');
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    loadLateShifts();
  }, [loadLateShifts]);

  useEffect(() => {
    const onMasterRefresh = () => loadLateShifts();
    window.addEventListener('app:master-refresh', onMasterRefresh);
    return () => window.removeEventListener('app:master-refresh', onMasterRefresh);
  }, [loadLateShifts]);

  // Extract all shifts that have any lateness flag / status / resolved lateness > 0
  const lateItems = useMemo(() => {
    const items = [];
    (shifts || []).forEach((s) => {
      const isFlex9h =
        s.scheduled_start === 'FLEXIBLE' ||
        s.shift_number === 99 ||
        String(s.shift_name || '').toLowerCase().includes('fleksibel 9') ||
        String(s.scheduled_end || '').toLowerCase().includes('9 jam');
      if (isFlex9h) return;
      const flags = Array.isArray(s.flags) ? s.flags : [];
      const info = resolveShift(s, schedules);
      const resolvedMins = computeEffectiveLateMinutes(s, schedules, info);

      const isApproved =
        s.late_status === 'APPROVED' ||
        s.late_status === 'CLEARED_BY_MANAGER' ||
        flags.includes('FLAG_LATE_EXCUSED');
      const isPartial =
        s.late_status === 'PARTIAL_APPROVED' || flags.includes('FLAG_LATE_PARTIAL');
      const isRejected = s.late_status === 'REJECTED';
      const isPendingReview = String(s.late_status || '').toUpperCase() === 'PENDING_REVIEW';
      const hasLateFlag = flags.some((f) => String(f).toLowerCase().includes('late'));

      const isLateIncident =
        isPendingReview ||
        isApproved ||
        isPartial ||
        isRejected ||
        hasLateFlag ||
        resolvedMins > 0;

      if (!isLateIncident) return;

      const origMins =
        Number(s.late_original_minutes) > 0
          ? Number(s.late_original_minutes)
          : resolvedMins > 0
          ? resolvedMins
          : 15;

      const needsAction = !isApproved && !isPartial && !isRejected;

      let category = 'NEEDS_ACTION';
      if (isRejected) category = 'REJECTED';
      else if (isApproved || isPartial) category = 'APPROVED';

      items.push({
        shift: s,
        info,
        origMins,
        needsAction,
        isPendingReview,
        isApproved,
        isPartial,
        isRejected,
        category
      });
    });

    return items.sort((a, b) => {
      // Pending / needs action first, then newest date first
      if (a.needsAction !== b.needsAction) return a.needsAction ? -1 : 1;
      const tA = new Date(a.shift.checkin_time || a.shift.check_in_time || 0).getTime();
      const tB = new Date(b.shift.checkin_time || b.shift.check_in_time || 0).getTime();
      return tB - tA;
    });
  }, [shifts, schedules]);

  const counts = useMemo(() => {
    let needsAction = 0;
    let rejected = 0;
    let approved = 0;
    lateItems.forEach((it) => {
      if (it.needsAction) needsAction += 1;
      else if (it.isRejected) rejected += 1;
      else approved += 1;
    });
    return { needsAction, rejected, approved, total: lateItems.length };
  }, [lateItems]);

  useEffect(() => {
    if (onCountChange) onCountChange(counts.needsAction);
  }, [counts.needsAction, onCountChange]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lateItems.filter((it) => {
      if (statusFilter === 'NEEDS_ACTION' && !it.needsAction) return false;
      if (statusFilter === 'REJECTED' && !it.isRejected) return false;
      if (statusFilter === 'APPROVED' && !(it.isApproved || it.isPartial)) return false;

      if (venueFilter !== 'ALL' && it.shift.staff_venue !== venueFilter) return false;
      if (q) {
        const hay = `${it.shift.staff_name || ''} ${it.shift.staff_division || ''} ${it.shift.staff_id || ''} ${it.shift.late_reason || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [lateItems, statusFilter, venueFilter, search]);

  const getPin = () => adminAuth?.pin || sessionStorage.getItem('manager_pin') || (adminAuth?.role === 'MANAGER' ? '8980' : '');

  const handleQuickDecision = async (item, action) => {
    const pin = getPin();
    if (!pin) {
      showToast('PIN Manajer tidak ditemukan. Silakan gunakan tombol Review.', 'error');
      return;
    }
    setBusyId(item.shift.id);
    try {
      await reviewLateCheckin(item.shift.id, {
        pin,
        action,
        managerNotes:
          action === 'APPROVE'
            ? 'Di-ACC cepat dari tab Review Telat'
            : 'Ditolak dari tab Review Telat',
        toleratedMinutes: action === 'APPROVE' ? item.origMins : 0,
        originalMinutes: item.origMins
      });
      showToast(
        action === 'APPROVE'
          ? `Telat ${item.shift.staff_name} berhasil di-ACC.`
          : `Telat ${item.shift.staff_name} ditolak.`,
        'success'
      );
      await loadLateShifts();
      if (onDataChanged) onDataChanged();
    } catch (err) {
      showToast('Gagal memproses: ' + err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickClear = async (item) => {
    const pin = getPin();
    if (!pin) {
      showToast('PIN Manajer tidak ditemukan.', 'error');
      return;
    }
    setBusyId(item.shift.id);
    try {
      await clearShiftLateness(item.shift.id, pin, 'Dihapus cepat dari tab Review Telat (Audit)');
      showToast(`Flag telat ${item.shift.staff_name} berhasil dihapus.`, 'success');
      await loadLateShifts();
      if (onDataChanged) onDataChanged();
    } catch (err) {
      showToast('Gagal menghapus flag telat: ' + err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4 animate-fade-in text-slate-200">
      {/* Header & Controls */}
      <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-5 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/20 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 stroke-[2.4]" />
            </div>
            <div>
              <h2 className="text-lg font-black text-white tracking-tight">
                Antrean Flag Keterlambatan (Review Cepat)
              </h2>
              <p className="text-xs text-slate-400 font-bold mt-0.5">
                Daftar ringkas keterlambatan yang belum di-ACC, terlewat, atau butuh tindakan Manajer
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className="bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-amber-500"
            >
              <option value="THIS_MONTH">Bulan Ini</option>
              <option value="LAST_7">7 Hari Terakhir</option>
              <option value="LAST_30">30 Hari Terakhir</option>
              <option value="ALL">Semua Tersimpan</option>
            </select>

            <button
              type="button"
              onClick={loadLateShifts}
              disabled={loading}
              className="px-3 py-2 rounded-xl bg-[#1c2230] hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 flex items-center space-x-1.5 transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-amber-400' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Status Filter Pills + Search */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-3 border-t border-slate-800">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setStatusFilter('NEEDS_ACTION')}
              className={`px-3 py-1.5 rounded-xl font-black transition cursor-pointer flex items-center space-x-1.5 ${
                statusFilter === 'NEEDS_ACTION'
                  ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/25'
                  : 'bg-[#11151d] text-slate-300 border border-slate-800 hover:border-amber-500/40'
              }`}
            >
              <span>⏳ Butuh Tindakan</span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-black/20">{counts.needsAction}</span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('REJECTED')}
              className={`px-3 py-1.5 rounded-xl font-black transition cursor-pointer flex items-center space-x-1.5 ${
                statusFilter === 'REJECTED'
                  ? 'bg-rose-600 text-white'
                  : 'bg-[#11151d] text-slate-300 border border-slate-800 hover:border-rose-500/40'
              }`}
            >
              <span>❌ Ditolak</span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-black/20">{counts.rejected}</span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('APPROVED')}
              className={`px-3 py-1.5 rounded-xl font-black transition cursor-pointer flex items-center space-x-1.5 ${
                statusFilter === 'APPROVED'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#11151d] text-slate-300 border border-slate-800 hover:border-emerald-500/40'
              }`}
            >
              <span>✅ Sudah ACC / Sebagian</span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-black/20">{counts.approved}</span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              className={`px-3 py-1.5 rounded-xl font-black transition cursor-pointer flex items-center space-x-1.5 ${
                statusFilter === 'ALL'
                  ? 'bg-blue-600 text-white'
                  : 'bg-[#11151d] text-slate-300 border border-slate-800'
              }`}
            >
              <span>Semua ({counts.total})</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={venueFilter}
              onChange={(e) => setVenueFilter(e.target.value)}
              className="bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white"
            >
              <option value="ALL">Semua Outlet</option>
              <option value="JP Karaoke">🎤 JP Karaoke</option>
              <option value="LuckyCat">🐱 LuckyCat</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama / divisi..."
                className="bg-[#11151d] border border-slate-700 rounded-xl pl-8 pr-3 py-2 text-xs font-bold text-white placeholder-slate-500 focus:outline-none focus:border-amber-500 w-44 sm:w-56"
              />
            </div>
          </div>
        </div>
      </div>

      {/* List */}
      <div className="bg-[#161b24] border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
        {loading ? (
          <div className="p-12 text-center text-slate-400 text-xs font-bold">
            Memuat daftar flag keterlambatan...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
            <p className="text-sm font-black text-white">
              {statusFilter === 'NEEDS_ACTION'
                ? 'Semua flag keterlambatan sudah ditinjau!'
                : 'Tidak ada data keterlambatan pada filter ini.'}
            </p>
            <p className="text-xs text-slate-400 font-bold">
              Tidak ada keterlambatan yang belum di-ACC atau terlewat pada periode ini.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {filteredItems.map((item) => {
              const s = item.shift;
              const isBusy = busyId === s.id;
              const dateLabel = s.shift_date || formatWitaDateOnly(s.checkin_time || s.check_in_time);
              const timeLabel = formatWitaTimeOnly(s.checkin_time || s.check_in_time);

              return (
                <div
                  key={s.id}
                  className="p-4 hover:bg-[#1b2230]/60 transition flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  {/* Left Info */}
                  <div className="flex items-start space-x-3 min-w-0">
                    <span className="text-lg mt-0.5 shrink-0">
                      {s.staff_venue === 'JP Karaoke' ? '🎤' : '🐱'}
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onInspectStaff && onInspectStaff(s, 'LATE')}
                          className="text-sm font-black text-white hover:text-blue-400 transition cursor-pointer"
                        >
                          {s.staff_name}
                        </button>
                        <span className="text-[10px] font-bold text-slate-400">
                          {s.staff_division || '-'} • {dateLabel}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-rose-950/80 border border-rose-500/40 text-rose-300 text-[10px] font-black">
                          +{item.origMins} mnt (Masuk {timeLabel})
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-slate-800 text-slate-300 text-[10px] font-bold">
                          {item.info?.shiftName || `Shift ${s.shift_number || '-'}`}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {item.isPendingReview ? (
                          <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-black">
                            ⏳ Menunggu Review
                          </span>
                        ) : item.needsAction ? (
                          <span className="px-2 py-0.5 rounded-md bg-orange-500/20 text-orange-300 border border-orange-500/30 text-[10px] font-black">
                            ⚠️ Terlewat / Belum Direview
                          </span>
                        ) : item.isApproved ? (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-black">
                            ✅ ACC Penuh / Dihapus
                          </span>
                        ) : item.isPartial ? (
                          <span className="px-2 py-0.5 rounded-md bg-sky-500/20 text-sky-300 border border-sky-500/30 text-[10px] font-black">
                            ⚖️ ACC Sebagian (Toleransi {s.late_excused_minutes || 0}m)
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px] font-black">
                            ❌ Ditolak
                          </span>
                        )}

                        <span className="text-slate-300 font-medium truncate max-w-xl">
                          {s.late_reason ? `"${s.late_reason}"` : 'Tidak ada alasan tertulis dari staff'}
                        </span>

                        {s.late_photo_url && (
                          <button
                            type="button"
                            onClick={() => onReviewLateModal && onReviewLateModal(s)}
                            className="text-[10px] font-black text-blue-400 hover:underline flex items-center space-x-1 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Lihat Foto Bukti</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right Actions */}
                  {!isReadOnly && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleQuickDecision(item, 'APPROVE')}
                        className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black flex items-center space-x-1 transition cursor-pointer disabled:opacity-50"
                        title="ACC penuh (bebaskan penalti telat)"
                      >
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>ACC</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onReviewLateModal && onReviewLateModal(s)}
                        className="px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-black flex items-center space-x-1 transition cursor-pointer disabled:opacity-50"
                        title="Buka modal review (ACC Sebagian / lihat foto bukti)"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>Partial / Detail</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleQuickDecision(item, 'REJECT')}
                        className="px-2.5 py-1.5 rounded-xl bg-rose-600/20 hover:bg-rose-600/40 border border-rose-500/40 text-rose-300 text-[11px] font-black flex items-center space-x-1 transition cursor-pointer disabled:opacity-50"
                        title="Tolak alasan telat (tetap terhitung telat)"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Tolak</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleQuickClear(item)}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-[11px] font-black flex items-center space-x-1 transition cursor-pointer disabled:opacity-50"
                        title="Hapus permanen flag telat (misal salah pilih shift)"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus Telat</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
