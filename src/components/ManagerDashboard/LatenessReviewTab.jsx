import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Clock,
  CheckCircle2,
  XCircle,
  Search,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Eye,
  Check,
  AlertCircle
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
  onDataChanged,
  globalVenue = 'ALL'
}) {
  const [shifts, setShifts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState('THIS_MONTH');
  const [statusFilter, setStatusFilter] = useState('NEEDS_ACTION');
  const [venueFilter, setVenueFilter] = useState(globalVenue || 'ALL');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    setVenueFilter(globalVenue || 'ALL');
  }, [globalVenue]);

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
      if (a.needsAction !== b.needsAction) return a.needsAction ? -1 : 1;
      const tA = new Date(a.shift.checkin_time || a.shift.check_in_time || 0).getTime();
      const tB = new Date(b.shift.checkin_time || b.shift.check_in_time || 0).getTime();
      return tB - tA;
    });
  }, [shifts, schedules]);

  const counts = useMemo(() => {
    let needsAction = 0;
    let needsMins = 0;
    let rejected = 0;
    let approved = 0;
    lateItems.forEach((it) => {
      if (it.needsAction) {
        needsAction += 1;
        needsMins += it.origMins;
      } else if (it.isRejected) {
        rejected += 1;
      } else {
        approved += 1;
      }
    });
    return { needsAction, needsMins, rejected, approved, total: lateItems.length };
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

  const getPin = () => adminAuth?.pin || sessionStorage.getItem('manager_pin') || '';

  const handleQuickDecision = async (item, action) => {
    const pin = getPin();
    if (!pin) {
      showToast('PIN Manajer tidak ditemukan. Silakan gunakan tombol Detail / Partial.', 'error');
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
    const ok = window.confirm(`Hapus permanen flag telat ${item.shift.staff_name}?`);
    if (!ok) return;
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
    <div className="space-y-4 animate-fade-in">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          {
            label: 'Butuh Tindakan',
            val: `${counts.needsAction} Kasus`,
            sub: counts.needsMins > 0 ? `Total ${counts.needsMins} menit menunggu` : 'Tidak ada antrean',
            Icon: AlertCircle
          },
          {
            label: 'Sudah ACC / Sebagian',
            val: `${counts.approved} Kasus`,
            sub: 'Diberi toleransi / dibebaskan',
            Icon: CheckCircle2
          },
          {
            label: 'Ditolak',
            val: `${counts.rejected} Kasus`,
            sub: 'Tetap terhitung keterlambatan',
            Icon: XCircle
          }
        ].map((k) => (
          <div
            key={k.label}
            className="p-4 rounded-[20px] flex items-center justify-between gap-3"
            style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
          >
            <div className="min-w-0">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--rz-ink-muted)' }}>
                {k.label}
              </div>
              <div className="text-[22px] font-bold tracking-[-0.02em] tabular-nums mt-0.5" style={{ color: 'var(--rz-ink)' }}>
                {k.val}
              </div>
              <div className="text-[11px] truncate" style={{ color: 'var(--rz-ink-muted)' }}>
                {k.sub}
              </div>
            </div>
            <div
              className="w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0"
              style={{ background: 'var(--rz-soft)', border: '1px solid var(--rz-border)', color: 'var(--rz-brand)' }}
            >
              <k.Icon className="w-4 h-4" />
            </div>
          </div>
        ))}
      </div>

      <div
        className="rounded-[22px] p-3.5 sm:p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3"
        style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'NEEDS_ACTION', label: 'Butuh Tindakan', count: counts.needsAction },
            { id: 'REJECTED', label: 'Ditolak', count: counts.rejected },
            { id: 'APPROVED', label: 'ACC / Sebagian', count: counts.approved },
            { id: 'ALL', label: 'Semua', count: counts.total }
          ].map((f) => {
            const active = statusFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1.5 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition ${
                  active ? 'rz-outline-primary' : ''
                }`}
                style={active
                  ? undefined
                  : { background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink-muted)' }}
              >
                <span>{f.label}</span>
                <span className="font-mono text-[10px] opacity-80">{f.count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--rz-ink-muted)' }} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, divisi, alasan…"
              className="pl-8 pr-3 py-2 rounded-xl text-[12px] w-full sm:w-52 focus:outline-none"
              style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
            />
          </div>
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="px-3 py-2 rounded-xl text-[12px] font-semibold focus:outline-none"
            style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
          >
            <option value="THIS_MONTH">Bulan Ini</option>
            <option value="LAST_7">7 Hari</option>
            <option value="LAST_30">30 Hari</option>
            <option value="ALL">Semua</option>
          </select>
          <button
            type="button"
            onClick={loadLateShifts}
            disabled={loading}
            title="Refresh daftar"
            className="p-2 rounded-xl cursor-pointer transition hover:opacity-85 disabled:opacity-50"
            style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-brand)' }}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="space-y-2.5">
        {loading ? (
          <div
            className="rounded-[22px] p-12 text-center text-xs"
            style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink-muted)' }}
          >
            Memuat antrean flag keterlambatan…
          </div>
        ) : filteredItems.length === 0 ? (
          <div
            className="rounded-[22px] p-12 text-center space-y-2"
            style={{ background: 'var(--rz-surface)', border: '1px dashed var(--rz-border)' }}
          >
            <CheckCircle2 className="w-8 h-8 mx-auto" style={{ color: 'var(--rz-brand)' }} />
            <p className="text-sm font-semibold" style={{ color: 'var(--rz-ink)' }}>
              {statusFilter === 'NEEDS_ACTION'
                ? 'Semua flag keterlambatan sudah ditinjau.'
                : 'Tidak ada data keterlambatan pada filter ini.'}
            </p>
            <p className="text-xs" style={{ color: 'var(--rz-ink-muted)' }}>
              Tidak ada keterlambatan yang belum di-ACC pada periode ini.
            </p>
          </div>
        ) : (
          filteredItems.map((item) => {
            const s = item.shift;
            const isBusy = busyId === s.id;
            const dateLabel = s.shift_date || formatWitaDateOnly(s.checkin_time || s.check_in_time);
            const timeLabel = formatWitaTimeOnly(s.checkin_time || s.check_in_time);
            const schedLabel = item.info?.scheduledStart || s.scheduled_start || '';

            const statusBadge = item.isPendingReview
              ? { text: 'Menunggu Review', coral: false }
              : item.needsAction
                ? { text: 'Belum Direview', coral: true }
                : item.isApproved
                  ? { text: 'ACC Penuh', coral: false }
                  : item.isPartial
                    ? { text: `ACC Sebagian (${s.late_excused_minutes || 0}m)`, coral: false }
                    : { text: 'Ditolak', coral: true };

            return (
              <div
                key={s.id}
                className="rounded-[18px] p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 transition"
                style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <span
                    className="w-9 h-9 rounded-[11px] flex items-center justify-center font-mono text-[11px] font-bold shrink-0 mt-0.5"
                    style={{ background: 'var(--rz-soft)', color: 'var(--rz-brand)', border: '1px solid var(--rz-border)' }}
                  >
                    {s.staff_venue === 'JP Karaoke' ? 'JP' : 'LC'}
                  </span>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <button
                        type="button"
                        onClick={() => onInspectStaff && onInspectStaff(s, 'LATE')}
                        className="text-[14px] font-bold hover:underline cursor-pointer"
                        style={{ color: 'var(--rz-ink)' }}
                      >
                        {s.staff_name}
                      </button>
                      <span className="text-[11.5px]" style={{ color: 'var(--rz-ink-muted)' }}>
                        {s.staff_division || '-'} · {dateLabel}
                      </span>
                      <span
                        className="font-mono text-[10.5px] font-semibold px-2 py-0.5 rounded-md"
                        style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink-muted)' }}
                      >
                        {item.info?.shiftName || `Shift ${s.shift_number || '-'}`}
                      </span>
                      <span
                        className="font-mono text-[10.5px] font-bold px-2 py-0.5 rounded-full tabular-nums"
                        style={{ border: '1px solid rgba(235, 118, 99, 0.5)', color: '#eb7663' }}
                      >
                        +{item.origMins} mnt
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px]">
                      <span
                        className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded-full"
                        style={statusBadge.coral
                          ? { border: '1px solid rgba(235, 118, 99, 0.45)', color: '#eb7663' }
                          : { background: 'var(--rz-soft)', color: 'var(--rz-brand)' }}
                      >
                        {statusBadge.text}
                      </span>

                      <span className="inline-flex items-center gap-1 font-mono text-[11px]" style={{ color: 'var(--rz-ink-muted)' }}>
                        <Clock className="w-3 h-3" />
                        <span>{schedLabel ? `${schedLabel} → ` : 'Masuk '}{timeLabel}</span>
                      </span>

                      <span className="truncate max-w-md" style={{ color: s.late_reason ? 'var(--rz-ink)' : 'var(--rz-ink-muted)' }}>
                        {s.late_reason ? `"${s.late_reason}"` : 'Tanpa alasan tertulis'}
                      </span>

                      {s.late_photo_url && (
                        <button
                          type="button"
                          onClick={() => onReviewLateModal && onReviewLateModal(s)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer hover:underline"
                          style={{ color: 'var(--rz-brand)' }}
                        >
                          <Eye className="w-3 h-3" />
                          <span>Bukti Foto</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {!isReadOnly && (
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleQuickDecision(item, 'APPROVE')}
                      className="rz-btn-primary px-3 py-1.5 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      title="ACC penuh (bebaskan penalti telat)"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>ACC</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onReviewLateModal && onReviewLateModal(s)}
                      className="rz-outline-primary px-3 py-1.5 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      title="Buka modal review (ACC Sebagian / lihat bukti foto)"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>Partial / Detail</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleQuickDecision(item, 'REJECT')}
                      className="px-3 py-1.5 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition disabled:opacity-50"
                      style={{ background: 'transparent', border: '1px solid rgba(235, 118, 99, 0.55)', color: '#eb7663' }}
                      title="Tolak alasan telat (tetap terhitung telat)"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Tolak</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleQuickClear(item)}
                      className="p-2 rounded-xl cursor-pointer transition hover:opacity-85 disabled:opacity-50"
                      style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink-muted)' }}
                      title="Hapus permanen flag telat (mis. salah pilih shift)"
                      aria-label="Hapus Telat"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
