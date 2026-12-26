import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { ShieldCheck, RefreshCw, Search, Clock, ChevronRight } from 'lucide-react';
import { getManagerAuditLogs } from '../../utils/api';
import { formatWitaDateTime24 } from '../../utils/time';

const ACTION_BADGES = {
  POINT_EDIT: { label: 'Edit Poin', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  POINT_CREATE: { label: 'Tambah Poin', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
  POINT_DELETE: { label: 'Hapus Poin', cls: 'bg-rose-100 text-rose-900 border-rose-300' },
  FLOOR_PLAN_APPROVE: { label: 'ACC Denah', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
  FLOOR_PLAN_OVERRIDE: { label: 'Override Denah', cls: 'bg-sky-100 text-sky-900 border-sky-300' },
  FLOOR_PLAN_DEFAULT: { label: 'Preset/Default Denah', cls: 'bg-slate-100 text-slate-800 border-slate-300' },
  LEAVE_APPROVE: { label: 'ACC Izin/Cuti', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
  LEAVE_REJECT: { label: 'Tolak Izin/Cuti', cls: 'bg-rose-100 text-rose-900 border-rose-300' },
  LEAVE_EDIT: { label: 'Edit Izin/Cuti', cls: 'bg-sky-100 text-sky-900 border-sky-300' },
  ROSTER_EDIT: { label: 'Edit Roster', cls: 'bg-violet-100 text-violet-900 border-violet-300' },
  ROSTER_APPROVE: { label: 'ACC Roster', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
  STAFF_UPDATE: { label: 'Update Staf', cls: 'bg-slate-100 text-slate-800 border-slate-300' },
  STAFF_BLOCK: { label: 'Blokir Absen', cls: 'bg-rose-100 text-rose-900 border-rose-300' },
  STAFF_UNBLOCK: { label: 'Buka Blokir', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
  OVERTIME_REVIEW: { label: 'Review Lembur', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  LATE_REVIEW: { label: 'Review Telat', cls: 'bg-sky-100 text-sky-900 border-sky-300' },
  DAY_ADJUST: { label: 'Koreksi Hari', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  SWAP_REVIEW: { label: 'ACC Tukar Shift', cls: 'bg-violet-100 text-violet-900 border-violet-300' },
  SETTINGS_UPDATE: { label: 'Ubah Pengaturan', cls: 'bg-slate-100 text-slate-800 border-slate-300' },
  BREAK_AUTH_UPDATE: { label: 'PIN Break', cls: 'bg-sky-100 text-sky-900 border-sky-300' },
  STAFF_PIN_RESET: { label: 'Reset PIN', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  STAFF_STATUS_TOGGLE: { label: 'Status Akun', cls: 'bg-slate-100 text-slate-800 border-slate-300' },
  STAFF_DELETE: { label: 'Hapus Staf', cls: 'bg-rose-100 text-rose-900 border-rose-300' },
  BACKUP_RESTORE: { label: 'Restore Backup', cls: 'bg-rose-100 text-rose-900 border-rose-300' },
  PHOTO_PURGE: { label: 'Purge Foto', cls: 'bg-rose-100 text-rose-900 border-rose-300' },
  PAYROLL_UPDATE: { label: 'Update Gaji', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  PAYROLL_PUBLISH: { label: 'Publish Slip Gaji', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
  PAYROLL_PUBLISH_ALL: { label: 'Publish Massal Gaji', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' }
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveAuditDestination(action) {
  const a = String(action || '').toUpperCase();
  if (a.startsWith('POINT_')) return { tab: 'POINT', label: 'Kelola Poin' };
  if (a.startsWith('LEAVE_')) return { tab: 'LEAVE', label: 'Izin & Cuti' };
  if (a.startsWith('FLOOR_PLAN_')) return { tab: 'FLOOR_PLAN', label: 'Denah Floor' };
  if (a.startsWith('ROSTER_') || a === 'SWAP_REVIEW') return { tab: 'ROSTER', label: 'Roster & Swap' };
  if (a === 'LATE_REVIEW') return { tab: 'AUDIT', sub: 'LATE', label: 'Review Telat' };
  if (a === 'DAY_ADJUST') return { tab: 'AUDIT', sub: 'LOG', label: 'Audit Kehadiran' };
  if (a === 'OVERTIME_REVIEW') return { tab: 'OVERTIME', label: 'Lembur' };
  if (a.startsWith('STAFF_') || a.startsWith('PAYROLL_')) return { tab: 'STAFF', label: 'Staf & Payroll' };
  if (['SETTINGS_UPDATE', 'BREAK_AUTH_UPDATE', 'BACKUP_RESTORE', 'PHOTO_PURGE'].includes(a)) {
    return { tab: 'SETTINGS', label: 'Pengaturan' };
  }
  return null;
}

export default function ManagerAuditLogsTab({ isActive = true, onNavigate = null }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('ALL');

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const list = await getManagerAuditLogs(250);
      setLogs(Array.isArray(list) ? list : []);
    } catch {
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isActive) loadLogs();
  }, [isActive, loadLogs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const todayYmd = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Makassar',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
    const sevenDaysAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;

    return logs.filter((l) => {
      if (actionFilter !== 'ALL' && l.action !== actionFilter) return false;
      if (dateFilter === 'TODAY' && l.at) {
        const logYmd = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Makassar',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).format(new Date(l.at));
        if (logYmd !== todayYmd) return false;
      } else if (dateFilter === '7D' && l.at) {
        if (Date.parse(l.at) < sevenDaysAgoMs) return false;
      }
      if (q) {
        const hay = `${l.actor} ${l.target} ${l.detail} ${l.action}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, search, actionFilter, dateFilter]);

  return (
    <div className="space-y-3.5 animate-fade-in">
      <div className="bg-white border border-[#E7E5DE] rounded-2xl p-3.5 sm:p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#18181B] text-amber-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-[#18181B]">Audit Log Perubahan Manager / HOD</h3>
              <p className="text-[11px] text-[#71716A]">Catatan permanen siapa mengubah apa &amp; kapan (maks. 500 aktivitas terbaru).</p>
            </div>
          </div>
          <button
            type="button"
            onClick={loadLogs}
            className="px-3 py-1.5 rounded-xl bg-[#FAF9F6] hover:bg-[#EFECE4] border border-[#E7E5DE] text-xs font-bold text-[#52524B] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#71716A] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama manager, staf, atau detail..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] text-xs font-bold text-[#18181B]"
            />
          </div>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] text-xs font-bold text-[#18181B]"
          >
            <option value="ALL">Semua Aksi</option>
            <option value="POINT_CREATE">Tambah Poin</option>
            <option value="POINT_EDIT">Edit Poin</option>
            <option value="POINT_DELETE">Hapus Poin</option>
            <option value="LEAVE_APPROVE">ACC Izin/Cuti</option>
            <option value="LEAVE_REJECT">Tolak Izin/Cuti</option>
            <option value="LEAVE_EDIT">Edit Izin/Cuti</option>
            <option value="ROSTER_EDIT">Edit Roster</option>
            <option value="ROSTER_APPROVE">ACC Roster</option>
            <option value="OVERTIME_REVIEW">Review Lembur</option>
            <option value="LATE_REVIEW">Review Telat</option>
            <option value="STAFF_UPDATE">Update Staf</option>
            <option value="STAFF_BLOCK">Blokir Absen</option>
            <option value="STAFF_UNBLOCK">Buka Blokir</option>
            <option value="FLOOR_PLAN_APPROVE">ACC Denah</option>
            <option value="FLOOR_PLAN_OVERRIDE">Override Denah</option>
            <option value="FLOOR_PLAN_DEFAULT">Preset/Default Denah</option>
            <option value="DAY_ADJUST">Koreksi Hari Kerja</option>
            <option value="SWAP_REVIEW">ACC Tukar Shift</option>
            <option value="SETTINGS_UPDATE">Ubah Pengaturan</option>
            <option value="BREAK_AUTH_UPDATE">PIN Break</option>
            <option value="STAFF_PIN_RESET">Reset PIN Staf</option>
            <option value="STAFF_STATUS_TOGGLE">Status Akun Staf</option>
            <option value="STAFF_DELETE">Hapus Staf</option>
            <option value="BACKUP_RESTORE">Restore Backup</option>
            <option value="PHOTO_PURGE">Purge Foto</option>
            <option value="PAYROLL_UPDATE">Update Gaji</option>
            <option value="PAYROLL_PUBLISH">Publish Slip Gaji</option>
            <option value="PAYROLL_PUBLISH_ALL">Publish Massal Gaji</option>
          </select>
          <div className="flex items-center gap-1">
            {[
              { key: 'ALL', label: 'Semua' },
              { key: 'TODAY', label: 'Hari Ini' },
              { key: '7D', label: '7 Hari' }
            ].map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setDateFilter(opt.key)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border cursor-pointer transition ${
                  dateFilter === opt.key
                    ? 'bg-[#18181B] text-[#ebd17a] border-[#c9a23b]/60'
                    : 'bg-[#FAF9F6] text-[#52524B] border-[#E7E5DE]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#E7E5DE] rounded-2xl shadow-sm overflow-hidden">
        {loading && logs.length === 0 ? (
          <div className="py-12 text-center text-xs font-bold text-[#71716A]">Memuat audit log...</div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-xs font-bold text-[#71716A]">
            Belum ada catatan perubahan yang sesuai filter.
          </div>
        ) : (
          <div className="divide-y divide-[#F0EFE9]">
            {filtered.map((item) => {
              const badge = ACTION_BADGES[item.action] || { label: item.action, cls: 'bg-slate-100 text-slate-800 border-slate-300' };
              const timeText = item.at ? formatWitaDateTime24(item.at) : '—';
              const dest = resolveAuditDestination(item.action);
              const rawTarget = String(item.target || '').trim();
              const targetDisplay = UUID_RE.test(rawTarget) ? 'Shift Staf (Log Lama)' : (rawTarget || '-');
              const clickable = Boolean(dest && onNavigate);

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => clickable && onNavigate(dest.tab, dest.sub)}
                  disabled={!clickable}
                  className={`w-full text-left p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs transition ${
                    clickable ? 'hover:bg-[#FAF9F6] cursor-pointer' : ''
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-black ${badge.cls}`}>
                        {badge.label}
                      </span>
                      <span className="font-black text-[#18181B]">{item.actor}</span>
                      <span className="text-[#71716A]">→</span>
                      <span className="font-bold text-[#18181B] truncate">{targetDisplay}</span>
                    </div>
                    <div className="text-[#52524B] leading-snug">{item.detail}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {clickable && (
                      <span
                        className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold"
                        style={{ background: 'var(--rz-soft)', color: 'var(--rz-brand)' }}
                      >
                        <span>{dest.label}</span>
                        <ChevronRight className="w-3 h-3" />
                      </span>
                    )}
                    <div className="text-[10.5px] font-mono text-[#71716A] inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      <span>{timeText}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
