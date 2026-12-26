import React, { useState, useEffect } from 'react';
import {
  Calendar,
  CheckCircle,
  AlertTriangle,
  X,
  Palmtree,
  HeartPulse,
  RefreshCw,
  Search,
  Check,
  Edit3,
  Eye,
  ShieldCheck,
  MessageSquare,
  Lock,
  User,
  Clock,
  Filter,
  Trash2,
  AlertCircle,
  LayoutGrid,
  FileText
} from 'lucide-react';
import { getLeaveRequests, reviewLeaveRequest, deleteLeaveRequest } from '../../utils/api';
import { formatWitaDateOnly, formatWitaDateTime } from '../../utils/time';
import ZoomableImage from '../Common/ZoomableImage';
import { readManagerCache, writeManagerCache } from '../../utils/managerLocalCache';

export default function LeaveManagementTab({ adminAuth, isReadOnly = false, onRefreshData }) {
  const cachedLeaves = readManagerCache('leave_requests');
  const [requests, setRequests] = useState(() => (Array.isArray(cachedLeaves) ? cachedLeaves : []));
  const [loading, setLoading] = useState(() => !Array.isArray(cachedLeaves));
  const [filterType, setFilterType] = useState('ALL'); // 'ALL' | 'CUTI' | 'IZIN'
  const [filterStatus, setFilterStatus] = useState('PENDING'); // 'PENDING' | 'APPROVED' | 'ADJUSTED' | 'REJECTED' | 'ALL'
  const [search, setSearch] = useState('');
  const [selectedPhoto, setSelectedPhoto] = useState(null);
  const [viewMode, setViewMode] = useState('CARDS'); // 'CARDS' | 'TABLE'

  // Review Action Modal State
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [targetRequest, setTargetRequest] = useState(null);
  const [reviewAction, setReviewAction] = useState('APPROVE'); // 'APPROVE' | 'ADJUST' | 'REJECT'
  const [approvedDays, setApprovedDays] = useState(1);
  const [approvedStart, setApprovedStart] = useState('');
  const [approvedEnd, setApprovedEnd] = useState('');
  const [managerNotes, setManagerNotes] = useState('');
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState(null);

  // Delete leave history modal state (Manager authority)
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deletePin, setDeletePin] = useState(adminAuth?.pin || '');
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteError, setDeleteError] = useState(null);

  const openDeleteModal = (req) => {
    setDeleteTarget(req);
    setDeleteReason('');
    setDeletePin(adminAuth?.pin || '');
    setDeleteError(null);
  };

  const handleDeleteRequest = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!deleteTarget || deleteSubmitting) return;
    const effectivePin = (deletePin || adminAuth?.pin || '').trim();
    if (!effectivePin) {
      setDeleteError('PIN Otorisasi Manajer wajib diisi.');
      return;
    }
    setDeleteSubmitting(true);
    setDeleteError(null);
    try {
      await deleteLeaveRequest(deleteTarget.id, effectivePin, deleteReason.trim() || 'Dihapus/dibatalkan oleh Manajer');
      setDeleteTarget(null);
      setDeleteReason('');
      await loadRequests();
      if (onRefreshData) onRefreshData();
    } catch (err) {
      setDeleteError(err.message || 'Gagal menghapus riwayat izin.');
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const loadRequests = async () => {
    const hasCache = Array.isArray(readManagerCache('leave_requests'));
    if (!hasCache) setLoading(true);
    try {
      const data = await getLeaveRequests();
      const next = Array.isArray(data?.requests) ? data.requests : Array.isArray(data) ? data : [];
      setRequests(next);
      writeManagerCache('leave_requests', next);
    } catch (e) {
      console.error('Failed to load leave requests:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRequests();
    const onMasterRefresh = () => loadRequests();
    window.addEventListener('app:master-refresh', onMasterRefresh);
    return () => window.removeEventListener('app:master-refresh', onMasterRefresh);
  }, []);

  const openReviewModal = (req, action) => {
    setTargetRequest(req);
    setReviewAction(action);
    setApprovedDays(req.requested_days || 1);
    setApprovedStart(req.start_date || '');
    setApprovedEnd(req.end_date || '');
    setManagerNotes('');
    setPin(adminAuth?.pin || '');
    setActionError(null);
    setReviewModalOpen(true);
  };

  const handleExecuteReview = async (e) => {
    e.preventDefault();
    if (!pin.trim()) {
      setActionError('Silakan masukkan PIN Manager / Assistant Manager untuk otorisasi.');
      return;
    }
    if ((reviewAction === 'ADJUST' || reviewAction === 'REJECT') && !managerNotes.trim()) {
      setActionError('Catatan penjelasan dari management wajib diisi saat menyesuaikan atau menolak.');
      return;
    }

    setSubmitting(true);
    setActionError(null);

    // Optimistic UI: Update state immediately so manager sees instant feedback
    const updatedStatus = reviewAction === 'APPROVE' ? 'APPROVED' : reviewAction === 'ADJUST' ? 'ADJUSTED' : 'REJECTED';
    setRequests((prev) =>
      prev.map((r) =>
        r.id === targetRequest.id
          ? { ...r, status: updatedStatus, manager_notes: managerNotes.trim() }
          : r
      )
    );
    setReviewModalOpen(false);

    try {
      await reviewLeaveRequest(targetRequest.id, {
        pin: pin.trim(),
        action: reviewAction,
        approvedDays: reviewAction === 'ADJUST' ? Number(approvedDays) : targetRequest.requested_days,
        approvedStartDate: reviewAction === 'ADJUST' ? approvedStart : targetRequest.start_date,
        approvedEndDate: reviewAction === 'ADJUST' ? approvedEnd : targetRequest.end_date,
        managerNotes: managerNotes.trim()
      });

      loadRequests();
      if (onRefreshData) onRefreshData();
    } catch (err) {
      setActionError(err.message || 'Gagal menyimpan review.');
      loadRequests();
    } finally {
      setSubmitting(false);
    }
  };

  const filteredRequests = requests.filter((r) => {
    if (filterType !== 'ALL' && r.type !== filterType) return false;
    if (filterStatus !== 'ALL' && r.status !== filterStatus) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        (r.staff_name && r.staff_name.toLowerCase().includes(q)) ||
        (r.staff_division && r.staff_division.toLowerCase().includes(q)) ||
        (r.staff_venue && r.staff_venue.toLowerCase().includes(q)) ||
        (r.reason && r.reason.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const pendingCount = requests.filter((r) => r.status === 'PENDING').length;
  const cutiPendingCount = requests.filter((r) => r.type === 'CUTI' && r.status === 'PENDING').length;
  const izinPendingCount = requests.filter((r) => r.type === 'IZIN' && r.status === 'PENDING').length;

  return (
    <div className="space-y-5 animate-fade-in text-slate-200">
      
      {/* Top Stats Cards */}
      <div
        className="px-4 py-3 rounded-2xl text-[12px] leading-relaxed"
        style={{ background: 'var(--rz-soft)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
      >
        <strong style={{ color: 'var(--rz-brand)' }}>Aturan Payroll (Unpaid Leave):</strong> Seluruh izin sakit, izin tidak masuk, maupun cuti — baik yang di-ACC maupun ditolak — tetap dihitung sebagai <strong>tidak masuk / Unpaid Leave</strong> dan tidak menambah total hari kerja (THP). Persetujuan ACC hanya mencatat alasan absen resmi (tanpa status Alpha).
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div
          className="p-4 sm:p-5 rounded-[22px] flex items-center justify-between gap-3"
          style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
        >
          <div>
            <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--rz-ink-muted)' }}>
              Total Menunggu Review
            </span>
            <div className="text-[24px] font-bold tracking-[-0.02em] tabular-nums mt-1" style={{ color: 'var(--rz-ink)' }}>
              {pendingCount} Pengajuan
            </div>
          </div>
          <div
            className="w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0"
            style={{ background: 'var(--rz-soft)', border: '1px solid var(--rz-border)', color: 'var(--rz-brand)' }}
          >
            <Clock className="w-4 h-4" />
          </div>
        </div>

        <div
          className="p-4 sm:p-5 rounded-[22px] flex items-center justify-between gap-3"
          style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
        >
          <div>
            <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--rz-ink-muted)' }}>
              Cuti Tahunan Pending
            </span>
            <div className="text-[24px] font-bold tracking-[-0.02em] tabular-nums mt-1" style={{ color: 'var(--rz-ink)' }}>
              {cutiPendingCount} Staf
            </div>
          </div>
          <div
            className="w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0"
            style={{ background: 'var(--rz-soft)', border: '1px solid var(--rz-border)', color: 'var(--rz-brand)' }}
          >
            <Palmtree className="w-4 h-4" />
          </div>
        </div>

        <div
          className="p-4 sm:p-5 rounded-[22px] flex items-center justify-between gap-3"
          style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
        >
          <div>
            <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--rz-ink-muted)' }}>
              Izin Sakit Pending
            </span>
            <div className="text-[24px] font-bold tracking-[-0.02em] tabular-nums mt-1" style={{ color: 'var(--rz-ink)' }}>
              {izinPendingCount} Surat
            </div>
          </div>
          <div
            className="w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0"
            style={{ background: 'var(--rz-soft)', border: '1px solid var(--rz-border)', color: 'var(--rz-brand)' }}
          >
            <FileText className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-4 shadow-md space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          
          {/* Search */}
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama staf, divisi, alasan..."
              className="w-full bg-[#12161f] border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs font-black text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500 transition"
            />
          </div>

          {/* Quick Filters */}
          <div className="flex flex-wrap items-center gap-2">
            
            {/* Type selector */}
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="bg-[#12161f] border border-slate-700 rounded-xl px-3 py-2 text-xs font-black text-slate-100 focus:outline-none focus:border-blue-500 transition"
            >
              <option value="ALL">Semua Jenis (Cuti &amp; Izin)</option>
              <option value="CUTI">Cuti Tahunan Saja</option>
              <option value="IZIN">Izin Sakit / Darurat</option>
            </select>

            {/* Status selector */}
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="bg-[#12161f] border border-slate-700 rounded-xl px-3 py-2 text-xs font-black text-slate-100 focus:outline-none focus:border-blue-500 transition"
            >
              <option value="PENDING">Menunggu Review Saja</option>
              <option value="APPROVED">Disetujui Penuh</option>
              <option value="ADJUSTED">Disesuaikan</option>
              <option value="REJECTED">Ditolak</option>
              <option value="ALL">Semua Status</option>
            </select>

            <div className="flex items-center bg-[#12161f] border border-slate-700 rounded-xl p-1 gap-1">
              <button
                type="button"
                onClick={() => setViewMode('TABLE')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                  viewMode === 'TABLE' ? 'rz-outline-primary' : 'text-slate-400 hover:text-white'
                }`}
              >
                Log Minimalis
              </button>
              <button
                type="button"
                onClick={() => setViewMode('CARDS')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer inline-flex items-center gap-1.5 ${
                  viewMode === 'CARDS' ? 'rz-outline-primary' : 'text-slate-400 hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Kartu</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Requests Card Grid or Minimalist Table */}
      {loading && requests.length === 0 ? (
        <div className="py-20 text-center text-slate-500 font-bold space-y-2">
          <RefreshCw className="w-8 h-8 animate-spin mx-auto text-blue-500" />
          <p>Memuat daftar permohonan cuti dan izin...</p>
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="p-12 text-center bg-[#161b24] border border-dashed border-slate-800 rounded-3xl text-slate-400 space-y-1">
          <CheckCircle className="w-8 h-8 mx-auto mb-2" style={{ color: 'var(--rz-brand)' }} />
          <p className="font-semibold text-slate-100 text-sm">Tidak ada pengajuan yang cocok dengan filter.</p>
          <p className="text-xs">Semua permohonan staf sudah di-review atau belum ada pengajuan baru.</p>
        </div>
      ) : viewMode === 'TABLE' ? (
        <div className="bg-[#161b24] border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#11151d] border-b border-slate-800 text-[10px] font-black uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-3">Tanggal</th>
                  <th className="py-3 px-3">Staff</th>
                  <th className="py-3 px-3">Jenis</th>
                  <th className="py-3 px-3 text-center">Durasi</th>
                  <th className="py-3 px-3">Alasan</th>
                  <th className="py-3 px-3 text-center">Status</th>
                  {!isReadOnly && <th className="py-3 px-3 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredRequests.map((req) => {
                  const isPending = req.status === 'PENDING';
                  const kindLabel =
                    req.type === 'CUTI'
                      ? 'Cuti'
                      : req.category === 'SAKIT'
                      ? 'Sakit'
                      : req.category === 'IZIN_PULANG_AWAL'
                      ? 'Pulang Awal'
                      : 'Izin';
                  const statusCls =
                    req.status === 'APPROVED'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : req.status === 'ADJUSTED'
                      ? 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                      : req.status === 'REJECTED'
                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/30';
                  return (
                    <tr key={req.id} className="hover:bg-[#1b2230]/60 transition">
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                        {req.start_date}{req.end_date && req.end_date !== req.start_date ? ` – ${req.end_date}` : ''}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-black text-white">{req.staff_name}</div>
                        <div className="text-[10px] text-slate-400">
                          {req.staff_venue} • {req.staff_division}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-200 whitespace-nowrap">
                        {kindLabel}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-200 whitespace-nowrap">
                        {req.category === 'IZIN_PULANG_AWAL' ? (req.departure_time || '-') : `${req.approved_days ?? req.total_days ?? 1} hr`}
                      </td>
                      <td className="py-2.5 px-3 max-w-xs truncate text-slate-300" title={req.reason}>
                        {req.reason || '-'}
                      </td>
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${statusCls}`}>
                          {req.status}
                        </span>
                      </td>
                      {!isReadOnly && (
                        <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
                          {isPending ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openReviewModal(req, 'APPROVE')}
                                className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black cursor-pointer"
                              >
                                ACC
                              </button>
                              <button
                                type="button"
                                onClick={() => openReviewModal(req, 'REJECT')}
                                className="px-2 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600/40 text-rose-300 border border-rose-500/30 text-[10px] font-black cursor-pointer"
                              >
                                Tolak
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openReviewModal(req, req.status === 'APPROVED' ? 'REJECT' : 'APPROVE')}
                              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-bold cursor-pointer"
                            >
                              Ubah
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredRequests.map((req) => {
            const isCuti = req.type === 'CUTI';
            const isPending = req.status === 'PENDING';
            const isApproved = req.status === 'APPROVED';
            const isAdjusted = req.status === 'ADJUSTED';
            const isRejected = req.status === 'REJECTED';

            const submittedAtRaw = req.created_at || req.submitted_at || req.requested_at || null;
            const typeLabel = isCuti
              ? 'Cuti Tahunan (12h/thn)'
              : req.category === 'IZIN_BIASA'
                ? 'Izin'
                : req.category === 'SAKIT'
                  ? 'Izin Sakit'
                  : req.category === 'IZIN_PULANG_AWAL'
                    ? 'Izin Pulang Awal'
                    : 'Izin Darurat';

            return (
              <div
                key={req.id}
                className="rounded-[22px] p-4 sm:p-5 flex flex-col justify-between gap-3.5 transition"
                style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="px-2.5 py-1 rounded-full font-mono text-[10px] font-semibold uppercase tracking-[0.05em] inline-flex items-center gap-1.5"
                      style={{ background: 'var(--rz-soft)', color: 'var(--rz-brand)', border: '1px solid var(--rz-border)' }}
                    >
                      {isCuti ? <Palmtree className="w-3 h-3" /> : req.category === 'SAKIT' ? <HeartPulse className="w-3 h-3" /> : <FileText className="w-3 h-3" />}
                      <span>{typeLabel}</span>
                    </span>

                    <span
                      className="px-2.5 py-1 rounded-full font-mono text-[10px] font-semibold uppercase tracking-[0.05em]"
                      style={isRejected
                        ? { background: 'transparent', border: '1px solid rgba(235, 118, 99, 0.55)', color: '#eb7663' }
                        : isPending
                          ? { background: 'transparent', border: '1px solid var(--rz-brand)', color: 'var(--rz-brand)' }
                          : { background: 'var(--rz-soft)', color: 'var(--rz-brand)' }}
                    >
                      {isPending
                        ? 'Menunggu Review'
                        : isApproved
                          ? 'Disetujui Penuh'
                          : isAdjusted
                            ? `Disesuaikan (${req.approved_days}h)`
                            : 'Ditolak'}
                    </span>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="flex items-center gap-2 shrink-0">
                      {req.photo_url ? (
                        <div className="flex flex-col items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedPhoto(req.photo_url)}
                            className="w-12 h-12 rounded-[14px] overflow-hidden group relative block cursor-pointer"
                            style={{ border: '1px solid var(--rz-border)' }}
                            title="Klik untuk perbesar selfie"
                          >
                            <img src={req.photo_url} alt="Selfie" className="w-full h-full object-cover" />
                            <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                              <Eye className="w-3.5 h-3.5 text-white" />
                            </div>
                          </button>
                          <span className="font-mono text-[9px] uppercase" style={{ color: 'var(--rz-ink-muted)' }}>Selfie</span>
                        </div>
                      ) : (
                        <div
                          className="w-12 h-12 rounded-[14px] flex items-center justify-center font-bold text-sm"
                          style={{ background: 'var(--rz-soft)', color: 'var(--rz-brand)', border: '1px solid var(--rz-border)' }}
                        >
                          {req.staff_name?.charAt(0)}
                        </div>
                      )}

                      {req.document_url && (
                        <div className="flex flex-col items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedPhoto(req.document_url)}
                            className="w-12 h-12 rounded-[14px] overflow-hidden group relative block cursor-pointer"
                            style={{ border: '1px solid var(--rz-brand)' }}
                            title="Klik untuk perbesar dokumen pendukung"
                          >
                            <img src={req.document_url} alt="Dokumen" className="w-full h-full object-cover" />
                            <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                              <Eye className="w-3.5 h-3.5 text-white" />
                            </div>
                          </button>
                          <span className="font-mono text-[9px] uppercase" style={{ color: 'var(--rz-brand)' }}>Dokumen</span>
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-w-0 space-y-1">
                      <h4 className="text-[15px] font-bold truncate" style={{ color: 'var(--rz-ink)' }}>
                        {req.staff_name}
                      </h4>
                      <p className="text-[11.5px]" style={{ color: 'var(--rz-ink-muted)' }}>
                        {req.staff_venue} · {req.staff_division}
                      </p>

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {req.category === 'IZIN_PULANG_AWAL' ? (
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold" style={{ color: 'var(--rz-brand)' }}>
                            <Clock className="w-3 h-3" />
                            <span>Pulang: {req.departure_time || '-'} WITA ({formatWitaDateOnly(req.start_date)})</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold" style={{ color: 'var(--rz-brand)' }}>
                            <Calendar className="w-3 h-3" />
                            <span>{formatWitaDateOnly(req.start_date)} s/d {formatWitaDateOnly(req.end_date)}</span>
                            <span style={{ color: 'var(--rz-ink-muted)' }}>({req.requested_days} Hari)</span>
                          </span>
                        )}
                      </div>

                      <div
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-mono text-[10.5px]"
                        style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink-muted)' }}
                      >
                        <Clock className="w-3 h-3 shrink-0" style={{ color: 'var(--rz-brand)' }} />
                        <span>
                          Diajukan: <strong style={{ color: 'var(--rz-ink)' }}>{submittedAtRaw ? formatWitaDateTime(submittedAtRaw) : '-'}</strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  <div
                    className="p-3.5 rounded-[14px] text-[12.5px]"
                    style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                  >
                    <span className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.06em] block mb-1" style={{ color: 'var(--rz-ink-muted)' }}>
                      Alasan Pengajuan
                    </span>
                    <p className="leading-relaxed" style={{ color: 'var(--rz-ink)' }}>
                      "{req.reason}"
                    </p>
                  </div>

                  {isAdjusted && (
                    <div
                      className="p-2.5 rounded-xl text-[11.5px]"
                      style={{ background: 'var(--rz-soft)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
                    >
                      <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--rz-brand)' }}>
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Disetujui {req.approved_days} Hari ({formatWitaDateOnly(req.approved_start_date || req.start_date)} s/d {formatWitaDateOnly(req.approved_end_date || req.end_date)})</span>
                      </div>
                    </div>
                  )}

                  {req.reviewed_by && (
                    <div
                      className="p-2.5 rounded-xl text-[11px] space-y-1"
                      style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink-muted)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span>Di-review: <strong style={{ color: 'var(--rz-ink)' }}>{req.reviewed_by}</strong></span>
                        <span className="font-mono text-[10px]">{formatWitaDateTime(req.reviewed_at)}</span>
                      </div>
                      {req.manager_notes && (
                        <div className="pt-1" style={{ borderTop: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}>
                          <span style={{ color: 'var(--rz-ink-muted)' }}>Catatan: </span>"{req.manager_notes}"
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-3 flex flex-wrap items-center justify-between gap-2" style={{ borderTop: '1px solid var(--rz-border)' }}>
                  <button
                    type="button"
                    onClick={() => openDeleteModal(req)}
                    className="px-3 py-1.5 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition"
                    style={{ background: 'transparent', border: '1px solid rgba(235, 118, 99, 0.5)', color: '#eb7663' }}
                    title="Hapus riwayat izin dari database"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus</span>
                  </button>

                  {!isReadOnly && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isPending ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openReviewModal(req, 'REJECT')}
                          className="px-3 py-1.5 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition"
                          style={{ background: 'transparent', border: '1px solid rgba(235, 118, 99, 0.55)', color: '#eb7663' }}
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Tolak</span>
                        </button>

                        {(isCuti || req.category === 'IZIN_BIASA') && (
                          <button
                            type="button"
                            onClick={() => openReviewModal(req, 'ADJUST')}
                            className="rz-outline-primary px-3 py-1.5 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Sesuaikan</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => openReviewModal(req, 'APPROVE')}
                          className="rz-btn-primary px-3.5 py-1.5 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>ACC Penuh</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openReviewModal(req, req.status === 'APPROVED' ? 'REJECT' : 'APPROVE')}
                        className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-xl text-[11px] font-black transition"
                      >
                        Ubah Keputusan Review
                      </button>
                    )}
                    </div>
                  )}
                </div>

              </div>
            );
          })}
        </div>
      )}

      {/* MODAL: REVIEW & AUTHORIZATION MODAL */}
      {!isReadOnly && reviewModalOpen && targetRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fade-in text-slate-900">
          <div className="bg-white border-2 border-slate-300 rounded-3xl max-w-md w-full overflow-hidden shadow-2xl animate-scale-up">
            
            {/* Header */}
            <div className={`p-4 text-white flex items-center justify-between ${
              reviewAction === 'APPROVE'
                ? 'bg-emerald-600'
                : reviewAction === 'ADJUST'
                ? 'bg-blue-600'
                : 'bg-rose-600'
            }`}>
              <div className="flex items-center space-x-2">
                <ShieldCheck className="w-5 h-5" />
                <h3 className="text-sm font-black uppercase tracking-tight">
                  {reviewAction === 'APPROVE'
                    ? 'Konfirmasi ACC Penuh'
                    : reviewAction === 'ADJUST'
                    ? 'Sesuaikan Jumlah Hari Cuti (ACC Parsial)'
                    : 'Konfirmasi Penolakan Pengajuan'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setReviewModalOpen(false)}
                className="p-1 rounded-lg bg-white/20 hover:bg-white/30 text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleExecuteReview} className="p-5 space-y-4 text-xs font-bold">
              
              {/* Target info preview */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-slate-950 font-black text-sm">{targetRequest.staff_name}</div>
                    <div className="text-slate-600 text-[11px]">
                      {targetRequest.type === 'CUTI'
                        ? 'Cuti Tahunan'
                        : targetRequest.category === 'IZIN_PULANG_AWAL'
                        ? 'Izin Pulang Lebih Awal'
                        : 'Izin Sakit'} •{' '}
                      {targetRequest.category === 'IZIN_PULANG_AWAL'
                        ? `${formatWitaDateOnly(targetRequest.start_date)} (Jam ${targetRequest.departure_time || '-'} WITA)`
                        : `${formatWitaDateOnly(targetRequest.start_date)} s/d ${formatWitaDateOnly(targetRequest.end_date)} (${targetRequest.requested_days} Hari)`}
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    {targetRequest.photo_url && (
                      <button
                        type="button"
                        onClick={() => setSelectedPhoto(targetRequest.photo_url)}
                        className="w-11 h-11 rounded-xl overflow-hidden border border-slate-300 shadow-sm relative group block"
                        title="Perbesar Selfie Pemohon"
                      >
                        <img src={targetRequest.photo_url} alt="Selfie" className="w-full h-full object-cover" />
                        <span className="absolute bottom-0 inset-x-0 bg-black/60 text-white text-[8px] font-black text-center">Selfie</span>
                      </button>
                    )}
                    {targetRequest.document_url && (
                      <button
                        type="button"
                        onClick={() => setSelectedPhoto(targetRequest.document_url)}
                        className="w-11 h-11 rounded-xl overflow-hidden border border-purple-400 shadow-sm relative group block"
                        title="Perbesar Dokumen Pendukung"
                      >
                        <img src={targetRequest.document_url} alt="Dokumen" className="w-full h-full object-cover" />
                        <span className="absolute bottom-0 inset-x-0 bg-purple-900/80 text-white text-[8px] font-black text-center">Dokumen</span>
                      </button>
                    )}
                  </div>
                </div>
                <div className="text-slate-800 text-[11px] pt-1.5 border-t border-slate-200">
                  Alasan: "{targetRequest.reason}"
                </div>
              </div>

              {/* Special notice for early departure approval */}
              {targetRequest.category === 'IZIN_PULANG_AWAL' && reviewAction === 'APPROVE' && (
                <div className="p-3 bg-emerald-50 border-2 border-emerald-300 rounded-2xl text-emerald-950 font-bold text-xs space-y-1">
                  <div className="flex items-center space-x-1.5 font-black text-emerald-900">
                    <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Otomatisasi Shift &amp; Leaderboard:</span>
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    Menyetujui permohonan ini akan otomatis menutup shift berjalan staf dengan catatan resmi <strong>"DIMAJUKAN RESMI DENGAN IZIN"</strong>, serta <strong>bebas dari penalti early checkout di leaderboard</strong>.
                  </p>
                </div>
              )}

              {actionError && (
                <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-rose-900 font-bold flex items-center space-x-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{actionError}</span>
                </div>
              )}

              {/* Adjustment Fields if Action == ADJUST */}
              {reviewAction === 'ADJUST' && (
                <div className="p-3 bg-blue-50 border-2 border-blue-200 rounded-2xl space-y-3">
                  <div className="text-blue-950 font-black">Atur Hari Cuti yang Di-ACC:</div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-slate-600 font-black mb-1">Mulai Tanggal:</label>
                      <input
                        type="date"
                        value={approvedStart}
                        onChange={(e) => setApprovedStart(e.target.value)}
                        required
                        className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-600 font-black mb-1">Hingga Tanggal:</label>
                      <input
                        type="date"
                        value={approvedEnd}
                        onChange={(e) => setApprovedEnd(e.target.value)}
                        required
                        className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-bold"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-600 font-black mb-1">Jumlah Hari yang Di-ACC:</label>
                    <input
                      type="number"
                      min={1}
                      max={targetRequest.requested_days}
                      value={approvedDays}
                      onChange={(e) => setApprovedDays(e.target.value)}
                      required
                      className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-bold"
                    />
                  </div>
                </div>
              )}

              {/* Manager Notes */}
              <div>
                <label className="block text-xs font-black text-slate-900 mb-1">
                  Catatan Management: {reviewAction !== 'APPROVE' && <span className="text-rose-600">*Wajib</span>}
                </label>
                <textarea
                  rows={2}
                  value={managerNotes}
                  onChange={(e) => setManagerNotes(e.target.value)}
                  placeholder={
                    reviewAction === 'APPROVE'
                      ? 'Catatan opsional (misal: Selamat berlibur, dll)...'
                      : reviewAction === 'ADJUST'
                      ? 'Alasan penyesuaian (misal: Kamis wajib masuk karena ada event)...'
                      : 'Alasan penolakan (misal: Personel shift sedang kurang)...'
                  }
                  required={reviewAction !== 'APPROVE'}
                  className="w-full bg-slate-50 border-2 border-slate-300 rounded-xl p-2.5 text-xs font-bold text-slate-950 focus:outline-none focus:border-blue-600 focus:bg-white"
                />
              </div>

              {/* PIN Otorisasi */}
              <div>
                <label className="block text-xs font-black text-slate-900 mb-1">
                  PIN Otorisasi (Manager / Assistant Manager):
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={8}
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder="Masukkan PIN Manager / Asst Manager..."
                    required
                    className="w-full bg-slate-50 border-2 border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-black text-slate-950 tracking-widest focus:outline-none focus:border-blue-600 focus:bg-white"
                  />
                </div>
                <p className="text-[10px] text-slate-500 font-bold mt-1">
                  Nama Anda akan otomatis tercatat di Log ACC sistem.
                </p>
              </div>

              {/* Buttons */}
              <div className="pt-2 flex items-center justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setReviewModalOpen(false)}
                  disabled={submitting}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-xl text-xs font-black text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting || !pin.trim()}
                  className={`px-5 py-2 rounded-xl text-xs font-black text-white shadow-sm flex items-center space-x-1.5 disabled:opacity-50 ${
                    reviewAction === 'APPROVE'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : reviewAction === 'ADJUST'
                      ? 'bg-blue-600 hover:bg-blue-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {submitting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Menyimpan...</span>
                    </>
                  ) : (
                    <span>Konfirmasi Keputusan</span>
                  )}
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* MODAL: DELETE LEAVE CONFIRMATION MODAL */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fade-in text-slate-900">
          <div className="bg-white rounded-3xl p-5 sm:p-6 w-full max-w-md shadow-2xl border border-rose-200">
            <div className="flex items-center space-x-3 mb-4">
              <div className="w-10 h-10 rounded-2xl bg-rose-100 flex items-center justify-center text-rose-600 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-950">Hapus Riwayat Izin</h3>
                <p className="text-xs text-slate-500 font-bold">
                  {deleteTarget.staff_name} • {deleteTarget.type} ({deleteTarget.requested_days || 1} Hari)
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 mb-4 leading-relaxed font-bold">
              Tindakan ini akan menghapus permanen pengajuan izin ini dari database riwayat staf. Perubahan akan dicatat dalam audit trail staf.
            </p>

            {deleteError && (
              <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-700 flex items-center space-x-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{deleteError}</span>
              </div>
            )}

            <form onSubmit={handleDeleteRequest} className="space-y-3">
              <div>
                <label className="block text-xs font-black text-slate-700 mb-1">
                  Alasan Penghapusan:
                </label>
                <input
                  type="text"
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  placeholder="Contoh: Dibatalkan staf / Salah input data"
                  className="w-full bg-slate-50 border-2 border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-950 focus:outline-none focus:border-rose-500 focus:bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-black text-slate-700 mb-1">
                  PIN Otorisasi Manajer:
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={8}
                    value={deletePin}
                    onChange={(e) => setDeletePin(e.target.value)}
                    placeholder="Masukkan PIN Manager..."
                    required
                    className="w-full bg-slate-50 border-2 border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs font-black text-slate-950 tracking-widest focus:outline-none focus:border-rose-500 focus:bg-white"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  disabled={deleteSubmitting}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-xl text-xs font-black text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={deleteSubmitting || !deletePin.trim()}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-sm flex items-center space-x-1.5 disabled:opacity-50"
                >
                  {deleteSubmitting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Menghapus...</span>
                    </>
                  ) : (
                    <span>Konfirmasi Hapus</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: PHOTO PROOF ZOOM MODAL */}
      {selectedPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-md animate-fade-in"
          onClick={() => setSelectedPhoto(null)}
        >
          <div className="max-w-xl w-full bg-slate-900 border border-slate-700 rounded-3xl overflow-hidden shadow-2xl relative" onClick={(e) => e.stopPropagation()}>
            <div className="p-3 border-b border-slate-800 flex items-center justify-between text-white">
              <span className="text-xs font-black">Bukti Foto / Surat Keterangan</span>
              <button
                type="button"
                onClick={() => setSelectedPhoto(null)}
                className="p-1 rounded-lg bg-slate-800 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-2 max-h-[80vh] flex items-center justify-center">
              <ZoomableImage src={selectedPhoto} alt="Bukti Foto" maxHeight="max-h-[75vh]" />
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
