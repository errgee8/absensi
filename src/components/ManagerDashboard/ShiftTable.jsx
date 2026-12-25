import React, { useState } from 'react';
import {
  Eye,
  AlertTriangle,
  CheckCircle,
  Clock,
  Coffee,
  MapPin,
  ShieldCheck,
  ShieldAlert,
  LogIn,
  LogOut,
  ChevronDown,
  ChevronUp,
  Award,
  Calendar,
  CalendarX,
  AlertCircle,
  Unlock,
  Check,
  FileText,
  Zap,
  Timer,
  Edit3
} from 'lucide-react';
import { formatWitaTimeOnly, formatWitaDateOnly, formatDuration } from '../../utils/time';
import { resolveShift } from '../../utils/shiftResolver';

export default function ShiftTable({
  shifts = [],
  schedules = [],
  onInspectPhoto,
  onReviewLate,
  onInspectStaff,
  onAuthorizeEarlyCheckout,
  onGiveOvertime,
  onEditShift,
  onVisitStaffProfile,
  overtimeSummaryByStaff = {},
  readersSet,
  hasActiveAnnouncement,
  density = 'compact'
}) {
  const [expandedRows, setExpandedRows] = useState({});

  const toggleRow = (shiftId) => {
    setExpandedRows((prev) => ({
      ...prev,
      [shiftId]: !prev[shiftId]
    }));
  };

  if (shifts.length === 0) {
    return (
      <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-12 text-center shadow-lg">
        <Clock className="w-10 h-10 text-slate-500 mx-auto mb-3" />
        <h3 className="text-base font-black text-slate-100">Tidak ada riwayat shift yang cocok dengan filter</h3>
        <p className="text-xs text-slate-400 font-bold mt-1">Coba ganti filter tanggal, shift, venue, atau divisi.</p>
      </div>
    );
  }

  // Detect actionable follow-ups for each staff/shift
  const getStaffActionItems = (shift) => {
    const actions = [];
    const flags = Array.isArray(shift?.flags) ? shift.flags : [];

    const isLateApproved = shift?.late_status === 'APPROVED' || flags.includes('FLAG_LATE_EXCUSED');
    const isLatePartial = shift?.late_status === 'PARTIAL_APPROVED' || flags.includes('FLAG_LATE_PARTIAL');
    const isLatePending = shift?.late_status === 'PENDING_REVIEW' || ((flags.some(f => String(f).includes('Late Check-In')) || flags.includes('FLAG_LATE_PARTIAL')) && !shift?.late_status);

    if (isLatePending) {
      actions.push({
        type: 'LATE_REVIEW',
        label: 'Review Telat',
        severity: 'warning',
        description: 'Alasan & foto bukti keterlambatan menunggu persetujuan (ACC/Tolak) oleh manajer.'
      });
    }

    if (shift.face_recog_status === 'MISMATCH') {
      actions.push({
        type: 'FACE_MISMATCH',
        label: 'Wajah Beda',
        severity: 'danger',
        description: 'Sistem mendeteksi foto selfie masuk tidak cocok dengan biometrik referensi.'
      });
    }

    if (shift.break_status === 'ON_BREAK' && flags.some(f => String(f).includes('Break Exceeded'))) {
      actions.push({
        type: 'OVERDUE_BREAK',
        label: 'Break > 1 Jam',
        severity: 'warning',
        description: 'Durasi istirahat staf telah melebihi batas toleransi 60 menit.'
      });
    }

    if (hasActiveAnnouncement && !readersSet?.has(String(shift.staff_id))) {
      actions.push({
        type: 'UNREAD_ANNOUNCEMENT',
        label: 'Belum Baca',
        severity: 'info',
        description: 'Staf belum membaca pengumuman resmi dari management.'
      });
    }

    return actions;
  };

  const renderFlagBadges = (flags = [], shift = null) => {
    const isLateApproved = shift?.late_status === 'APPROVED' || flags?.includes('FLAG_LATE_EXCUSED');
    const isLatePartial = shift?.late_status === 'PARTIAL_APPROVED' || flags?.includes('FLAG_LATE_PARTIAL');
    const isLatePending = shift?.late_status === 'PENDING_REVIEW' || ((flags?.some(f => String(f).includes('Late Check-In')) || flags?.includes('FLAG_LATE_PARTIAL')) && !shift?.late_status);
    const isLateRejected = shift?.late_status === 'REJECTED';

    const nonLateFlags = (flags || []).filter(f => {
      if (f === 'FLAG_FACE_MISMATCH') return false;
      if (isLateApproved && (f === 'FLAG_LATE_EXCUSED' || String(f).includes('Late Check-In'))) return false;
      if (isLatePartial && (f === 'FLAG_LATE_PARTIAL' || String(f).includes('Late Check-In'))) return false;
      if ((isLatePending || isLateRejected) && String(f).includes('Late Check-In')) return false;
      return true;
    });

    const breakMins = shift?.break_duration_minutes != null
      ? Number(shift.break_duration_minutes)
      : (shift?.break_start_time && shift?.break_end_time
        ? Math.max(0, Math.round((new Date(shift.break_end_time).getTime() - new Date(shift.break_start_time).getTime()) / 60000))
        : (shift?.break_status === 'ON_BREAK' && shift?.break_start_time
          ? Math.max(0, Math.round((Date.now() - new Date(shift.break_start_time).getTime()) / 60000))
          : 0));
    if (breakMins > 60 && !nonLateFlags.some((f) => String(f).toLowerCase().includes('break exceeded'))) {
      nonLateFlags.push('FLAG: Break Exceeded 1 Hour');
    }

    if (nonLateFlags.length === 0) {
      return (
        <span
          style={{ background: 'var(--rz-ok-bg)', color: 'var(--rz-ok-fg)' }}
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap"
        >
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'currentColor' }} />
          <span>Clean</span>
        </span>
      );
    }

    const flagLabels = {
      FLAG_FACE_MISMATCH: { text: 'Beda Wajah', style: { background: 'var(--rz-coral-bg)', color: 'var(--rz-coral-fg)' } },
      'FLAG: Late Check-In (>10m Grace)': { text: 'Telat', style: { background: 'var(--rz-coral-bg)', color: 'var(--rz-coral-fg)' } },
      FLAG_LATE_EXCUSED: { text: 'ACC Telat', style: { background: 'var(--rz-ok-bg)', color: 'var(--rz-ok-fg)' } },
      'FLAG: Unverified Network': { text: 'Unverified Net', style: { background: 'var(--rz-coral-bg)', color: 'var(--rz-coral-fg)' } },
      FLAG_UNVERIFIED_NETWORK: { text: 'Unverified Net', style: { background: 'var(--rz-coral-bg)', color: 'var(--rz-coral-fg)' } },
      'FLAG: Break Exceeded 1 Hour': { text: 'Break >1 Jam', style: { background: 'var(--rz-soft)', color: 'var(--rz-soft-fg)' } },
      'FLAG: Break Past Allowed Window': { text: 'Late Window', style: { background: 'var(--rz-soft)', color: 'var(--rz-soft-fg)' } },
      FLAG_MISSING_CHECKOUT: { text: 'Lupa Checkout', style: { background: 'var(--rz-coral-bg)', color: 'var(--rz-coral-fg)' } },
      FLAG_EARLY_CHECKOUT: { text: 'Early Checkout', style: { background: 'var(--rz-soft)', color: 'var(--rz-soft-fg)' } },
      FLAG_NETWORK_MISMATCH: { text: 'Net Mismatch', style: { background: 'var(--rz-soft)', color: 'var(--rz-soft-fg)' } },
      FLAG_OFF_NETWORK: { text: 'Off-Net', style: { background: 'var(--rz-coral-bg)', color: 'var(--rz-coral-fg)' } },
      FLAG_OUTSIDE_GEOFENCE: { text: 'Luar Area', style: { background: 'var(--rz-coral-bg)', color: 'var(--rz-coral-fg)' } },
      'FLAG_GPS_IMPRECISE (Perkiraan BTS)': { text: 'Sinyal BTS', style: { background: 'var(--rz-soft)', color: 'var(--rz-soft-fg)' } }
    };

    return (
      <div className="flex flex-wrap gap-1">
        {nonLateFlags.map((f, idx) => {
          const conf = flagLabels[f] || {
            text: f.replace('FLAG_', '').replace('FLAG: ', ''),
            style: { background: 'var(--rz-soft)', color: 'var(--rz-soft-fg)' }
          };
          return (
            <span
              key={idx}
              style={conf.style}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap"
            >
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'currentColor' }} />
              <span>{conf.text}</span>
            </span>
          );
        })}
      </div>
    );
  };

  const renderFaceRecogBadge = (shift) => {
    const status = shift.face_recog_status;
    const sim = shift.face_recog_similarity;

    if (status === 'MATCH') {
      return (
        <span
          style={{ background: 'var(--rz-ok-bg)', color: 'var(--rz-ok-fg)' }}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-semibold whitespace-nowrap"
          title={`Biometrik cocok: ${sim}% kemiripan`}
        >
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'currentColor' }} />
          <span>Lolos {sim != null ? `${sim}%` : '✓'}</span>
        </span>
      );
    }

    if (status === 'MISMATCH') {
      return (
        <span
          style={{ background: 'var(--rz-coral-bg)', color: 'var(--rz-coral-fg)' }}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-semibold whitespace-nowrap"
          title={`Wajah selfie tidak cocok (${sim != null ? `${sim}%` : 'Rendah'})`}
        >
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'currentColor' }} />
          <span>Beda {sim != null ? `${sim}%` : '✕'}</span>
        </span>
      );
    }

    if (status === 'NO_REFERENCE') {
      return (
        <span
          style={{ background: 'var(--rz-surface-muted)', color: 'var(--rz-ink-muted)' }}
          className="inline-flex items-center px-2 py-0.5 rounded-full text-[9.5px] font-semibold whitespace-nowrap"
          title="Staff belum mendaftarkan biometrik wajah resmi"
        >
          <span>No Ref</span>
        </span>
      );
    }

    return null;
  };

  const renderLateReviewBadge = (shift) => {
    const flags = Array.isArray(shift?.flags) ? shift.flags : [];
    const isLateApproved = shift?.late_status === 'APPROVED' || flags.includes('FLAG_LATE_EXCUSED');
    const isLatePartial = shift?.late_status === 'PARTIAL_APPROVED' || flags.includes('FLAG_LATE_PARTIAL');
    const isLatePending = shift?.late_status === 'PENDING_REVIEW' || ((flags.some(f => String(f).includes('Late Check-In')) || flags.includes('FLAG_LATE_PARTIAL')) && !shift?.late_status);
    const isLateRejected = shift?.late_status === 'REJECTED';
    const isLate = flags.some(f => String(f).includes('Late') || String(f).includes('LATE')) || shift.late_status;

    if (!isLate && !isLateApproved && !isLatePartial && !isLatePending && !isLateRejected) {
      return (
        <span
          style={{ background: 'var(--rz-soft)', color: 'var(--rz-soft-fg)' }}
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap"
        >
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'currentColor' }} />
          <span>Tepat</span>
        </span>
      );
    }

    if (isLateApproved) {
      return (
        <div className="flex flex-col items-start leading-tight">
          <button
            type="button"
            onClick={() => onReviewLate?.(shift)}
            className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md text-[9px] font-black border bg-emerald-500/15 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/25 transition cursor-pointer"
            title={shift?.late_reviewed_by ? `Di-ACC penuh oleh ${shift.late_reviewed_by}. Klik untuk lihat/ubah.` : 'Di-ACC penuh. Klik untuk detail.'}
          >
            <CheckCircle className="w-2.5 h-2.5 stroke-[2.5]" />
            <span>Di-ACC ✓</span>
          </button>
        </div>
      );
    }

    if (isLatePartial) {
      return (
        <div className="flex flex-col items-start leading-tight">
          <button
            type="button"
            onClick={() => onReviewLate?.(shift)}
            className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md text-[9px] font-black border bg-amber-500/15 text-amber-300 border-amber-500/40 hover:bg-amber-500/25 transition cursor-pointer"
            title={`ACC Sebagian: Ditoleransi ${shift?.late_excused_minutes || 0}m, sisa ${shift?.late_remaining_minutes || 0}m tetap telat. Klik untuk lihat/ubah.`}
          >
            <Zap className="w-2.5 h-2.5 stroke-[2.5] text-amber-400" />
            <span>ACC Sebagian (+{shift?.late_remaining_minutes != null ? shift.late_remaining_minutes : '?'}m)</span>
          </button>
        </div>
      );
    }

    if (isLatePending) {
      return (
        <button
          type="button"
          onClick={() => onReviewLate?.(shift)}
          className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md text-[9px] font-black border bg-amber-500 hover:bg-amber-400 text-slate-950 border-amber-400 transition cursor-pointer shadow-xs animate-pulse"
          title="Klik untuk melihat alasan & foto bukti telat, lalu ACC / Tolak"
        >
          <Clock className="w-2.5 h-2.5 stroke-[2.5]" />
          <span>Review ⏳</span>
        </button>
      );
    }

    if (isLateRejected) {
      return (
        <div className="flex flex-col items-start leading-tight">
          <button
            type="button"
            onClick={() => onReviewLate?.(shift)}
            className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md text-[9px] font-black border bg-rose-500/15 text-rose-300 border-rose-500/40 hover:bg-rose-500/25 transition cursor-pointer"
            title={shift?.late_reviewed_by ? `Ditolak oleh ${shift.late_reviewed_by}. Klik untuk lihat/ubah.` : 'Ditolak. Klik untuk detail.'}
          >
            <AlertTriangle className="w-2.5 h-2.5 stroke-[2.5]" />
            <span>Tolak ✕</span>
          </button>
        </div>
      );
    }

    return null;
  };

  const isCompact = density === 'compact';
  const cellPy = isCompact ? 'py-2' : 'py-2.5';

  return (
    <div
      style={{
        background: 'var(--rz-surface)',
        border: '1px solid var(--rz-border-subtle)',
        borderRadius: '22px',
        boxShadow: 'var(--rz-shadow-panel)'
      }}
      className="overflow-hidden"
    >
      <div className="overflow-x-auto lg:overflow-x-visible px-2 sm:px-3 pb-2">
        <table className="w-full text-left text-xs border-collapse table-auto" style={{ color: 'var(--rz-ink)' }}>
          <thead
            style={{
              borderBottom: '1px solid var(--rz-border)',
              color: 'var(--rz-ink-muted)',
              fontFamily: 'var(--rz-font-mono)'
            }}
            className="uppercase text-[10px] tracking-[0.06em] font-semibold"
          >
            <tr>
              <th className="py-3 px-1 w-7 text-center"></th>
              <th className="py-3 px-2 whitespace-nowrap">Tgl</th>
              <th className="py-3 px-2">Staff</th>
              <th className="py-3 px-2">Outlet &amp; Shift</th>
              <th className="py-3 px-2 whitespace-nowrap">Masuk <span style={{ opacity: 0.65 }}>(WITA)</span></th>
              <th className="py-3 px-2 whitespace-nowrap">Istirahat</th>
              <th className="py-3 px-2 whitespace-nowrap">Pulang <span style={{ opacity: 0.65 }}>(WITA)</span></th>
              <th className="py-3 px-2 whitespace-nowrap">Durasi</th>
              <th className="py-3 px-2">Review &amp; Anomali</th>
            </tr>
          </thead>

          <tbody>
            {shifts.map((shift) => {
              const hasFlags = Array.isArray(shift.flags) && shift.flags.length > 0;
              const shiftInfo = resolveShift(shift, schedules);
              const isActive = !shift.checkout_time || shift.status === 'IN_PROGRESS' || shift.status === 'ON_DUTY' || shift.status === 'ON_BREAK';
              const actionItems = getStaffActionItems(shift);
              const isExpanded = Boolean(expandedRows[shift.id]);

              return (
                <React.Fragment key={shift.id}>
                  <tr
                    style={{
                      borderBottom: '1px solid var(--rz-border-subtle)',
                      background: isExpanded
                        ? 'var(--rz-soft)'
                        : hasFlags
                        ? 'rgba(229, 122, 98, 0.06)'
                        : 'transparent'
                    }}
                    className="transition-colors"
                  >
                    {/* Expand/Collapse Button */}
                    <td className={`${cellPy} px-1 text-center`}>
                      <button
                        type="button"
                        onClick={() => toggleRow(shift.id)}
                        style={
                          isExpanded
                            ? { background: 'var(--rz-rail-brand-bg)', color: '#ffffff' }
                            : { background: 'var(--rz-surface-muted)', color: 'var(--rz-ink-muted)', border: '1px solid var(--rz-border-subtle)' }
                        }
                        className="p-1 rounded-lg transition cursor-pointer"
                        title={isExpanded ? 'Tutup Detail Kartu' : 'Buka Detail Kartu (Poin, Hari Kerja, Aksi)'}
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5 stroke-[2.5]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 stroke-[2.5]" />
                        )}
                      </button>
                    </td>

                    {/* Date */}
                    <td className={`${cellPy} px-2 font-mono font-semibold text-[11px] whitespace-nowrap leading-snug`} style={{ color: 'var(--rz-ink-muted)' }}>
                      {formatWitaDateOnly(shift.shift_date || shift.date || shift.checkin_time)}
                    </td>

                    <td className={`${cellPy} px-2`}>
                      <div className="flex items-center space-x-2.5">
                        {shift.staff_profile_photo_url ? (
                          <img
                            src={shift.staff_profile_photo_url}
                            alt={shift.staff_name}
                            loading="lazy"
                            decoding="async"
                            onClick={() => onVisitStaffProfile?.(shift.staff_id || shift.staff_uuid || shift.staff_name)}
                            style={{ border: '1px solid var(--rz-border)' }}
                            className="w-8 h-8 rounded-full object-cover shrink-0 cursor-pointer hover:scale-105 transition"
                            title="Klik untuk visit dashboard profil staf"
                          />
                        ) : (
                          <div
                            onClick={() => onVisitStaffProfile?.(shift.staff_id || shift.staff_uuid || shift.staff_name)}
                            style={{ background: 'var(--rz-soft)', color: 'var(--rz-soft-fg)' }}
                            className="w-8 h-8 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 cursor-pointer transition"
                            title="Klik untuk visit dashboard profil staf"
                          >
                            {shift.staff_name ? shift.staff_name.slice(0, 2).toUpperCase() : 'ST'}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center space-x-1 flex-wrap gap-y-0.5">
                            <span
                              onClick={() => onVisitStaffProfile?.(shift.staff_id || shift.staff_uuid || shift.staff_name)}
                              style={{ color: 'var(--rz-ink)' }}
                              className="font-bold text-[12.5px] truncate max-w-[120px] leading-snug cursor-pointer hover:underline transition"
                              title="Klik untuk visit dashboard profil staf"
                            >
                              {shift.staff_name}
                            </span>
                          </div>
                          
                          <div className="flex flex-wrap gap-1 mt-0.5">
                            {actionItems.map((action, aIdx) => (
                              <span
                                key={aIdx}
                                style={
                                  action.severity === 'danger'
                                    ? { background: 'var(--rz-coral-bg)', color: 'var(--rz-coral-fg)' }
                                    : { background: 'var(--rz-surface-muted)', color: 'var(--rz-ink-muted)', border: '1px solid var(--rz-border-subtle)' }
                                }
                                className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-semibold whitespace-nowrap"
                                title={action.description}
                              >
                                {action.label}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Outlet, Division & Shift */}
                    <td className={`${cellPy} px-2 leading-snug`}>
                      <div className="font-semibold text-[11.5px] whitespace-nowrap" style={{ color: 'var(--rz-ink)' }}>
                        {shift.staff_venue === 'JP Karaoke' ? 'JP' : 'LC'}
                        <span className="font-medium ml-1 truncate max-w-[90px] inline-block align-bottom" style={{ color: 'var(--rz-brand)' }} title={shift.staff_division || shift.staff_role}>
                          • {shift.staff_division || shift.staff_role}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                        <span
                          style={{ background: 'var(--rz-soft)', color: 'var(--rz-soft-fg)' }}
                          className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-semibold"
                        >
                          {shiftInfo.badgeLabel}
                        </span>
                        <span className="text-[9.5px] font-mono whitespace-nowrap" style={{ color: 'var(--rz-ink-muted)' }}>
                          {shiftInfo.timeRange}
                        </span>
                      </div>
                    </td>

                    {/* Masuk & Face Recog Status */}
                    <td className={`${cellPy} px-1.5 leading-snug`}>
                      <div className="flex items-center gap-1.5 min-w-0">
                        {shift.checkin_photo ? (
                          <button
                            type="button"
                            onClick={() => onInspectPhoto(shift, 'in')}
                            className="group relative w-7 h-7 rounded-lg overflow-hidden border border-slate-700 hover:border-emerald-500 transition shadow-xs bg-slate-900 shrink-0 cursor-pointer"
                            title="Lihat Foto Selfie Masuk"
                          >
                            <img
                              src={shift.checkin_photo}
                              alt="Check-in"
                              loading="lazy"
                              decoding="async"
                              onError={(e) => { e.currentTarget.style.display = 'none'; }}
                              className="w-7 h-7 object-cover group-hover:scale-110 transition duration-200"
                            />
                            <div className="absolute inset-0 bg-emerald-950/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                              <Eye className="w-3 h-3 text-white" />
                            </div>
                          </button>
                        ) : (
                          <div className="w-7 h-7 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-[9px] text-slate-500 font-mono shrink-0">
                            -
                          </div>
                        )}
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <span className="font-mono text-emerald-400 font-black text-[10.5px] whitespace-nowrap">
                            {String(formatWitaTimeOnly(shift.checkin_time) || '').replace(/\s*WITA$/i, '')}
                          </span>
                          {renderFaceRecogBadge(shift)}
                        </div>
                      </div>
                    </td>

                    {/* Istirahat */}
                    <td className={`${cellPy} px-1.5 leading-snug`}>
                      {shift.staff_division === 'Management' ? (
                        <span className="text-[9.5px] text-blue-400 font-bold whitespace-nowrap">Fleksibel</span>
                      ) : shift.staff_venue === 'JP Karaoke' ? (
                        <span className="text-[9.5px] text-slate-500 whitespace-nowrap">No Break</span>
                      ) : (
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-nowrap whitespace-nowrap">
                            {shift.break_status === 'ON_BREAK' ? (
                              <span className="px-1.5 py-0.5 rounded text-[8.5px] font-black bg-sky-500/15 text-sky-300 border border-sky-500/30 animate-pulse">
                                Break {String(formatWitaTimeOnly(shift.break_start_time) || '').replace(/\s*WITA$/i, '')}
                              </span>
                            ) : shift.break_duration_minutes != null || shift.break_end_time ? (
                              <div className="leading-tight">
                                <span className="font-mono text-sky-300 font-black text-[10px]">
                                  {shift.break_duration_minutes != null ? `${shift.break_duration_minutes}m` : 'Selesai'}
                                </span>
                                {shift.break_end_time && (
                                  <span className="text-[8.5px] font-mono text-slate-400 ml-1">
                                    ({String(formatWitaTimeOnly(shift.break_end_time) || '').replace(/\s*WITA$/i, '')})
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-[9px] text-slate-500">Belum</span>
                            )}
                            {(shift.break_start_photo || shift.break_end_photo) && (
                              <div className="flex items-center gap-0.5 shrink-0">
                                {shift.break_start_photo && (
                                  <button
                                    type="button"
                                    onClick={() => onInspectPhoto(shift, 'break_start')}
                                    className="w-5 h-5 rounded overflow-hidden border border-slate-700 hover:border-sky-500 bg-slate-900 cursor-pointer shrink-0"
                                    title="Foto Mulai Istirahat"
                                  >
                                    <img
                                      src={shift.break_start_photo}
                                      alt="Before"
                                      loading="lazy"
                                      decoding="async"
                                      className="w-5 h-5 object-cover"
                                      onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                    />
                                  </button>
                                )}
                                {shift.break_end_photo && (
                                  <button
                                    type="button"
                                    onClick={() => onInspectPhoto(shift, 'break_end')}
                                    className="w-5 h-5 rounded overflow-hidden border border-slate-700 hover:border-sky-500 bg-slate-900 cursor-pointer shrink-0"
                                    title="Foto Selesai Istirahat"
                                  >
                                    <img
                                      src={shift.break_end_photo}
                                      alt="After"
                                      loading="lazy"
                                      decoding="async"
                                      className="w-5 h-5 object-cover"
                                      onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                    />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                          {(shift.break_start_authorized_by || shift.break_end_authorized_by) && (
                            <div
                              style={{ color: 'var(--rz-brand)' }}
                              className="text-[9.5px] font-semibold leading-none whitespace-nowrap truncate max-w-[160px]"
                              title={`Mulai ACC: ${shift.break_start_authorized_by || '-'} | Selesai ACC: ${shift.break_end_authorized_by || '-'}`}
                            >
                              {shift.break_start_authorized_by && shift.break_end_authorized_by
                                ? shift.break_start_authorized_by === shift.break_end_authorized_by
                                  ? `ACC: ${shift.break_start_authorized_by}`
                                  : `ACC: ${shift.break_start_authorized_by} / ${shift.break_end_authorized_by}`
                                : `ACC: ${shift.break_start_authorized_by || shift.break_end_authorized_by}`}
                            </div>
                          )}
                        </div>
                      )}
                    </td>

                    {/* Pulang */}
                    <td className={`${cellPy} px-1.5 leading-snug`}>
                      <div className="flex items-center gap-1.5 min-w-0">
                        {shift.checkout_photo ? (
                          <button
                            type="button"
                            onClick={() => onInspectPhoto(shift, 'out')}
                            className="group relative w-7 h-7 rounded-lg overflow-hidden border border-slate-700 hover:border-indigo-500 transition shadow-xs bg-slate-900 shrink-0 cursor-pointer"
                            title="Lihat Foto Selfie Pulang"
                          >
                            <img
                              src={shift.checkout_photo}
                              alt="Checkout"
                              loading="lazy"
                              decoding="async"
                              onError={(e) => { e.currentTarget.style.display = 'none'; }}
                              className="w-7 h-7 object-cover group-hover:scale-110 transition duration-200"
                            />
                            <div className="absolute inset-0 bg-indigo-950/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                              <Eye className="w-3 h-3 text-white" />
                            </div>
                          </button>
                        ) : (
                          <div className="w-7 h-7 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-[9px] text-slate-500 font-mono shrink-0">
                            -
                          </div>
                        )}
                        <div className="min-w-0">
                          {shift.checkout_time ? (
                            <span className="text-indigo-300 font-mono font-black text-[10.5px] whitespace-nowrap">
                              {String(formatWitaTimeOnly(shift.checkout_time) || '').replace(/\s*WITA$/i, '')}
                            </span>
                          ) : shift.early_checkout_authorized ? (
                            <span className="inline-block px-1.5 py-0.5 rounded text-[8px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 whitespace-nowrap" title="Buka kunci checkout diizinkan oleh Manajer">
                              Diizinkan
                            </span>
                          ) : (
                            <span className="inline-block px-1.5 py-0.5 rounded text-[8px] font-black bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 whitespace-nowrap">
                              Aktif
                            </span>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Durasi Kerja & Jarak GPS */}
                    <td className={`${cellPy} px-1 leading-snug whitespace-nowrap`}>
                      <div className="font-mono text-slate-200 font-bold text-[10.5px]">
                        {isActive && (!shift.duration_minutes || shift.duration_minutes === 0)
                          ? 'Jalan'
                          : formatDuration(shift.duration_minutes)}
                      </div>
                      <div className="text-[9px] font-mono mt-0.5">
                        <span className={shift.checkin_distance > 150 ? 'text-rose-400 font-black' : 'text-slate-400'}>
                          {shift.checkin_distance != null ? `${shift.checkin_distance}m` : '-'}
                        </span>
                      </div>
                    </td>

                    {/* Late Review & Anomali (Combined cleanly) */}
                    <td className={`${cellPy} px-1.5`}>
                      <div className="flex flex-wrap gap-1 items-center">
                        {renderLateReviewBadge(shift)}
                        {renderFlagBadges(shift.flags, shift)}
                      </div>
                    </td>
                  </tr>

                  {/* EXPANDED ROW: Full Staff KPI Cards & Actions */}
                  {isExpanded && (
                    <tr className="bg-[#121620] border-y border-indigo-500/40 animate-fade-in">
                      <td colSpan={9} className="p-3 sm:p-4">
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between pb-1.5 border-b border-slate-800">
                            <div className="flex items-center space-x-2">
                              <span className="text-[11px] font-black uppercase text-indigo-300 tracking-wider">
                                Rekap Staff &amp; Panduan Tindakan:
                              </span>
                              <span className="text-[11px] font-bold text-white font-mono">
                                {shift.staff_name} ({shift.staff_id})
                              </span>
                            </div>
                            <span className="text-[9.5px] text-slate-400">
                              {shift.staff_venue} &bull; {shift.staff_division || shift.staff_role}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 text-xs">
                            {/* Card 1: Jumlah Point */}
                            <div
                              onClick={() => onInspectStaff?.(shift, 'POINTS')}
                              className="bg-[#181e2b] hover:bg-[#202738] p-3 rounded-xl border border-amber-500/30 hover:border-amber-400/70 shadow-md transition cursor-pointer group"
                              title="Klik untuk melihat riwayat lengkap & edit/hapus poin staf ini"
                            >
                              <div className="flex items-center justify-between text-slate-400 mb-0.5">
                                <span className="text-[9px] font-black uppercase tracking-wider group-hover:text-amber-300 transition">Jumlah Poin</span>
                                <Award className={`w-3.5 h-3.5 ${
                                  (shift.active_points_total || 0) > 0
                                    ? 'text-emerald-400'
                                    : (shift.active_points_total || 0) < 0
                                    ? 'text-rose-400'
                                    : 'text-amber-400'
                                }`} />
                              </div>
                              <div className="flex items-baseline space-x-1">
                                <span className={`text-xl font-black font-mono ${
                                  (shift.active_points_total || 0) > 0
                                    ? 'text-emerald-400'
                                    : (shift.active_points_total || 0) < 0
                                    ? 'text-rose-400'
                                    : 'text-slate-300'
                                }`}>
                                  {(shift.active_points_total || 0) > 0
                                    ? `+${shift.active_points_total}`
                                    : (shift.active_points_total || 0)}
                                </span>
                                <span className="text-[9px] text-slate-400 font-bold">Poin</span>
                              </div>
                              <p className="text-[9px] text-slate-400 mt-0.5 font-medium leading-tight group-hover:text-amber-200 transition">
                                Klik utk riwayat &amp; edit poin ➔
                              </p>
                            </div>

                            {/* Card 2: Hari Kerja */}
                            <div
                              onClick={() => onInspectStaff?.(shift, 'WORK_DAYS')}
                              className="bg-[#181e2b] hover:bg-[#202738] p-3 rounded-xl border border-blue-500/30 hover:border-blue-400/70 shadow-md transition cursor-pointer group"
                              title="Klik untuk melihat riwayat kehadiran & koreksi hari kerja staf"
                            >
                              <div className="flex items-center justify-between text-slate-400 mb-0.5">
                                <span className="text-[9px] font-black uppercase tracking-wider group-hover:text-blue-300 transition">Hari Kerja</span>
                                <Calendar className="w-3.5 h-3.5 text-blue-400" />
                              </div>
                              <div className="flex items-baseline space-x-1">
                                <span className="text-xl font-black font-mono text-blue-300">
                                  {shift.monthly_work_days ?? 0}
                                </span>
                                <span className="text-[9px] text-slate-400 font-bold">Hari Kehadiran</span>
                              </div>
                              <p className="text-[9px] text-slate-400 mt-0.5 font-medium leading-tight group-hover:text-blue-200 transition">
                                Klik utk rincian &amp; koreksi hari ➔
                              </p>
                            </div>

                            {/* Card 3: Total Keterlambatan */}
                            <div
                              onClick={() => onInspectStaff?.(shift, 'LATE')}
                              className="bg-[#181e2b] hover:bg-[#202738] p-3 rounded-xl border border-rose-500/30 hover:border-rose-400/70 shadow-md transition cursor-pointer group"
                              title="Klik untuk melihat riwayat keterlambatan & hapus status telat"
                            >
                              <div className="flex items-center justify-between text-slate-400 mb-0.5">
                                <span className="text-[9px] font-black uppercase tracking-wider group-hover:text-rose-300 transition">Total Telat</span>
                                <Clock className="w-3.5 h-3.5 text-rose-400" />
                              </div>
                              <div className="flex items-baseline space-x-1">
                                <span className={`text-xl font-black font-mono ${
                                  (shift.monthly_late_count || 0) > 0 ? 'text-rose-400' : 'text-emerald-400'
                                }`}>
                                  {shift.monthly_late_count || 0}
                                </span>
                                <span className="text-[9px] text-slate-400 font-bold">Kali Telat</span>
                              </div>
                              <p className="text-[9px] text-slate-400 mt-0.5 font-medium leading-tight group-hover:text-rose-200 transition">
                                Klik utk riwayat &amp; hapus telat ➔
                              </p>
                            </div>

                            {/* Card 4: Izin & Cuti */}
                            <div
                              onClick={() => onInspectStaff?.(shift, 'LEAVE')}
                              className="bg-[#181e2b] hover:bg-[#202738] p-3 rounded-xl border border-purple-500/30 hover:border-purple-400/70 shadow-md transition cursor-pointer group"
                              title="Klik untuk melihat riwayat izin / cuti & kelola pengajuan staf"
                            >
                              <div className="flex items-center justify-between text-slate-400 mb-0.5">
                                <span className="text-[9px] font-black uppercase tracking-wider group-hover:text-purple-300 transition">Izin &amp; Cuti</span>
                                <CalendarX className="w-3.5 h-3.5 text-purple-400" />
                              </div>
                              <div className="flex items-baseline space-x-1">
                                <span className={`text-xl font-black font-mono ${
                                  (shift.monthly_leave_days || 0) > 0 ? 'text-purple-300' : 'text-slate-300'
                                }`}>
                                  {shift.monthly_leave_days || 0}
                                </span>
                                <span className="text-[9px] text-slate-400 font-bold">Hari ({shift.monthly_leave_count || 0} Izin)</span>
                              </div>
                              <p className="text-[9px] text-slate-400 mt-0.5 font-medium leading-tight group-hover:text-purple-200 transition">
                                Klik utk riwayat &amp; hapus izin ➔
                              </p>
                            </div>

                            {/* Card 5: Riwayat Lembur */}
                            {(() => {
                              const otInfo =
                                overtimeSummaryByStaff[String(shift.staff_id || '').toUpperCase()] ||
                                overtimeSummaryByStaff[String(shift.staff_uuid || '').toUpperCase()] ||
                                overtimeSummaryByStaff[String(shift.staff_name || '').trim().toLowerCase()] ||
                                { approvedMinutes: 0, totalCount: 0 };
                              const otH = Math.floor((otInfo.approvedMinutes || 0) / 60);
                              const otM = (otInfo.approvedMinutes || 0) % 60;
                              const otLabel = otH > 0 ? (otM > 0 ? `${otH}j ${otM}m` : `${otH}j`) : `${otM}m`;
                              return (
                                <div
                                  onClick={() => onInspectStaff?.(shift, 'OVERTIME')}
                                  className="bg-[#181e2b] hover:bg-[#202738] p-3 rounded-xl border border-violet-500/30 hover:border-violet-400/70 shadow-md transition cursor-pointer group"
                                  title="Klik untuk melihat riwayat lembur (hari, tanggal, jam, ACC/tolak) & ubah keputusan"
                                >
                                  <div className="flex items-center justify-between text-slate-400 mb-0.5">
                                    <span className="text-[9px] font-black uppercase tracking-wider group-hover:text-violet-300 transition">Lembur</span>
                                    <Timer className="w-3.5 h-3.5 text-violet-400" />
                                  </div>
                                  <div className="flex items-baseline space-x-1">
                                    <span className={`text-xl font-black font-mono ${
                                      otInfo.approvedMinutes > 0 ? 'text-violet-300' : 'text-slate-300'
                                    }`}>
                                      {otInfo.approvedMinutes > 0 ? otLabel : '0m'}
                                    </span>
                                    <span className="text-[9px] text-slate-400 font-bold">({otInfo.totalCount || 0} Riwayat)</span>
                                  </div>
                                  <p className="text-[9px] text-slate-400 mt-0.5 font-medium leading-tight group-hover:text-violet-200 transition">
                                    Klik utk riwayat &amp; ubah ACC ➔
                                  </p>
                                </div>
                              );
                            })()}

                            {/* Card 5: Aksi yang Harus Diambil */}
                            <div className={`p-3 rounded-xl border shadow-md flex flex-col justify-between ${
                              actionItems.length > 0
                                ? 'bg-amber-950/30 border-amber-500/40'
                                : 'bg-emerald-950/20 border-emerald-500/30'
                            }`}>
                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <span className={`text-[9px] font-black uppercase tracking-wider ${
                                    actionItems.length > 0 ? 'text-amber-300' : 'text-emerald-300'
                                  }`}>
                                    Aksi Tindak Lanjut
                                  </span>
                                  <AlertCircle className={`w-3.5 h-3.5 ${
                                    actionItems.length > 0 ? 'text-amber-400' : 'text-emerald-400'
                                  }`} />
                                </div>

                                {actionItems.length > 0 ? (
                                  <div className="space-y-1 mb-1.5">
                                    {actionItems.map((act, i) => (
                                      <div key={i} className="text-[9px] text-slate-200 font-bold flex items-start space-x-1">
                                        <span className="text-amber-400">•</span>
                                        <span>{act.label}: <span className="font-normal text-slate-300">{act.description}</span></span>
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <p className="text-[10px] text-emerald-300 font-medium leading-tight mb-1.5">
                                    ✓ Tertib — Tidak ada tindakan yang diperlukan.
                                  </p>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-1 pt-1">
                                {actionItems.some(a => a.type === 'LATE_REVIEW') && (
                                  <button
                                    type="button"
                                    onClick={() => onReviewLate?.(shift)}
                                    className="px-2 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[9px] uppercase tracking-wider transition cursor-pointer flex items-center space-x-1"
                                  >
                                    <Clock className="w-2.5 h-2.5" />
                                    <span>Review Telat</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => onInspectPhoto?.(shift, shift.checkout_photo ? 'out' : 'in')}
                                  className={`px-2.5 py-1.5 rounded-lg font-black text-[9.5px] uppercase tracking-wider transition cursor-pointer shadow-xs flex items-center space-x-1.5 ${
                                    shift.face_recog_status === 'MISMATCH'
                                      ? 'bg-rose-600 hover:bg-rose-500 text-white'
                                      : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                                  }`}
                                  title="Buka audit lengkap shift, foto selfie, GPS, dan verifikasi biometrik"
                                >
                                  {shift.face_recog_status === 'MISMATCH' ? (
                                    <ShieldAlert className="w-3 h-3 text-white" />
                                  ) : (
                                    <FileText className="w-3 h-3 text-indigo-200" />
                                  )}
                                  <span>
                                    {shift.face_recog_status === 'MISMATCH'
                                      ? 'Audit & Cek Wajah ➔'
                                      : 'Audit Shift ➔'}
                                  </span>
                                </button>

                                {/* Otorisasi Checkout Awal jika shift masih berjalan */}
                                {!shift.checkout_time && (
                                  shift.early_checkout_authorized ? (
                                    <span
                                      className="px-2 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-black text-[9px] uppercase tracking-wider flex items-center space-x-1"
                                      title="Manajer telah mengotorisasi checkout awal untuk shift ini"
                                    >
                                      <Check className="w-2.5 h-2.5 text-emerald-400" />
                                      <span>Checkout Diizinkan</span>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => onAuthorizeEarlyCheckout?.(shift)}
                                      className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[9px] uppercase tracking-wider transition cursor-pointer flex items-center space-x-1 shadow-xs"
                                      title="Buka kunci agar staf dapat langsung absen pulang di portal staf meski belum jam pulang"
                                    >
                                      <Unlock className="w-2.5 h-2.5" />
                                      <span>Buka Kunci Checkout</span>
                                    </button>
                                  )
                                )}

                                <button
                                  type="button"
                                  onClick={() => onInspectStaff?.(shift, 'AUDIT')}
                                  className="px-2 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-black text-[9px] uppercase tracking-wider transition cursor-pointer shadow-xs flex items-center space-x-1"
                                  title="Lihat seluruh log riwayat dan audit trail staf"
                                >
                                  <Calendar className="w-2.5 h-2.5" />
                                  <span>Riwayat ➔</span>
                                </button>

                                {onGiveOvertime && (
                                  <button
                                    type="button"
                                    onClick={() => onGiveOvertime(shift)}
                                    className="px-2 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-black text-[9px] uppercase tracking-wider transition cursor-pointer shadow-xs flex items-center space-x-1"
                                    title="Beri tambahan jam lembur untuk staff pada shift ini (otomatis masuk gaji)"
                                  >
                                    <Zap className="w-2.5 h-2.5" />
                                    <span>Beri Lembur</span>
                                  </button>
                                )}

                                {onEditShift && (
                                  <button
                                    type="button"
                                    onClick={() => onEditShift(shift)}
                                    className="px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-black text-[9px] uppercase tracking-wider transition cursor-pointer shadow-xs flex items-center space-x-1"
                                    title="Edit jam masuk, jam pulang, atau jadwal shift (Penyesuaian Audit HOD)"
                                  >
                                    <Edit3 className="w-2.5 h-2.5" />
                                    <span>Edit Jam</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
