import React, { useState, useEffect, useCallback } from 'react';
import {
  Download,
  Copy,
  RefreshCw,
  X,
  ArrowUpRight,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  Info,
  Coffee,
  ShieldCheck
} from 'lucide-react';
import {
  getExecutiveAnalytics,
  createStaffPoint,
  saveStaffDayAdjustment
} from '../../utils/api';
import { showToast } from '../Common/Toast';

const SEV_BADGE = {
  CRITICAL: { bg: 'transparent', border: 'rgba(235, 118, 99, 0.6)', color: '#eb7663', label: 'KRITIS' },
  HIGH: { bg: 'transparent', border: 'rgba(235, 118, 99, 0.45)', color: '#eb7663', label: 'TINGGI' },
  MEDIUM: { bg: 'var(--rz-soft)', border: 'var(--rz-border)', color: 'var(--rz-brand)', label: 'SEDANG' },
  LOW: { bg: 'var(--rz-surface-muted)', border: 'var(--rz-border)', color: 'var(--rz-ink-muted)', label: 'RENDAH' },
  INFO: { bg: 'var(--rz-soft)', border: 'var(--rz-border)', color: 'var(--rz-brand)', label: 'CATATAN' }
};

export default function ExecutiveAnalyticsTab({
  globalVenue = 'ALL',
  adminAuth = null,
  onNavigate = null
}) {
  const [month, setMonth] = useState(() => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date());
    return today.slice(0, 7);
  });
  const [venue, setVenue] = useState(globalVenue || 'ALL');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const [drawer, setDrawer] = useState(null);
  const [ovAction, setOvAction] = useState('OPEN_MODULE');
  const [ovPoints, setOvPoints] = useState('5');
  const [ovDays, setOvDays] = useState('1');
  const [ovNote, setOvNote] = useState('');
  const [ovSaving, setOvSaving] = useState(false);

  useEffect(() => {
    setVenue(globalVenue || 'ALL');
  }, [globalVenue]);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getExecutiveAnalytics({ month, venue });
      setData(res);
    } catch (err) {
      showToast(err?.message || 'Gagal memuat analitik eksekutif.', 'error');
    } finally {
      setLoading(false);
    }
  }, [month, venue]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    const onMasterRefresh = () => loadAnalytics();
    window.addEventListener('app:master-refresh', onMasterRefresh);
    return () => window.removeEventListener('app:master-refresh', onMasterRefresh);
  }, [loadAnalytics]);

  useEffect(() => {
    if (!drawer) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setDrawer(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer]);

  const openDrawer = (payload) => {
    setDrawer(payload);
    setOvAction(payload.defaultAction || 'OPEN_MODULE');
    setOvPoints(String(payload.defaultPoints ?? 5));
    setOvDays('1');
    setOvNote('');
  };

  const handleSaveOverride = async (e) => {
    e.preventDefault();
    if (!drawer) return;
    if (ovAction === 'OPEN_MODULE') {
      if (onNavigate && drawer.targetTab) {
        onNavigate(drawer.targetTab);
        setDrawer(null);
      }
      return;
    }

    const note = ovNote.trim();
    if (!note) {
      showToast('Alasan override wajib diisi untuk Audit Log.', 'error');
      return;
    }
    const staffId = drawer.staff?.staffId || drawer.staff?.id || drawer.staff?.staff_id || drawer.staff?.uuid;
    if (!staffId) {
      if (onNavigate && drawer.targetTab) {
        onNavigate(drawer.targetTab);
        setDrawer(null);
      }
      return;
    }

    setOvSaving(true);
    try {
      const managerName = adminAuth?.reviewerName || adminAuth?.name || 'Operational Manager';
      if (ovAction === 'ADD_POINT' || ovAction === 'DEDUCT_POINT') {
        const raw = Math.abs(Number(ovPoints) || 0);
        if (raw <= 0) throw new Error('Jumlah poin harus lebih dari 0.');
        const pts = ovAction === 'DEDUCT_POINT' ? -raw : raw;
        await createStaffPoint({
          staffId,
          staffName: drawer.staff.name,
          points: pts,
          category: ovAction === 'ADD_POINT' ? 'BONUS' : 'VIOLATION',
          reason: `[Override Executive Audit] ${note}`,
          createdBy: managerName,
          pin: adminAuth?.pin
        });
        showToast(`Poin ${pts > 0 ? `+${pts}` : pts} untuk ${drawer.staff.name} berhasil dicatat.`, 'success');
      } else if (ovAction === 'ADJUST_DAY') {
        const days = Number(ovDays);
        if (!Number.isFinite(days) || days === 0) throw new Error('Koreksi hari harus berupa angka selain 0.');
        await saveStaffDayAdjustment({
          pin: adminAuth?.pin,
          staffId,
          staffName: drawer.staff.name,
          adjustmentDays: days,
          reason: `[Override Executive Audit] ${note}`
        });
        showToast(`Koreksi hari kerja (${days > 0 ? `+${days}` : days}) untuk ${drawer.staff.name} tersimpan.`, 'success');
      }
      setDrawer(null);
      await loadAnalytics();
    } catch (err) {
      showToast(err?.message || 'Gagal menyimpan override.', 'error');
    } finally {
      setOvSaving(false);
    }
  };

  const handleCopyWhatsApp = async () => {
    if (!data) return;
    const sc = data.dataScope || {};
    const ba = data.breakAudit || {};
    const ie = data.integrityExceptions || {};
    const lines = [
      `*LAPORAN AUDIT EKSEKUTIF — ${data.monthKey}*`,
      `Outlet: ${venue === 'ALL' ? 'Semua Outlet (JP Karaoke & LuckyCat)' : venue}`,
      `Cakupan: ${sc.curShiftCount ?? 0} shift (${sc.curActiveDays ?? 0} hari aktif) vs ${data.prevKey}: ${sc.prevShiftCount ?? 0} shift (${sc.prevActiveDays ?? 0} hari aktif${sc.isPartialPrevMonth ? ' — parsial' : ''})`,
      '',
      '*Ringkasan Temuan Utama:*',
      ...(data.executiveSummary || []).map((s) => `- ${s}`),
      '',
      '*Audit Istirahat (Sumber: break_logs):*',
      `- Kepatuhan Break: ${data.kpis?.breakPct != null ? `${data.kpis.breakPct}%` : 'N/A'} (${ba.overCount ?? 0}/${ba.completed ?? 0} break > batas)`,
      `- Total Kelebihan Waktu: +${ba.totalExcessMins ?? 0} mnt (rata-rata ${ba.avgDurMins ?? '-'} mnt)`,
      ...(ba.topBreakViolators || []).slice(0, 5).map((v, i) => `  ${i + 1}. ${v.name}: ${v.overCount}x (+${v.totalExcessMins}m, max ${v.maxDurMins}m)`),
      '',
      '*Perbandingan MoM (Normalisasi):*',
      ...(data.momComparison || []).map((m) => `- ${m.title}: ${m.prev} -> ${m.cur} (${m.deltaLabel})`),
      '',
      '*Integritas Data:*',
      `- Missing Checkout: ${ie.missingCheckoutCount ?? 0}x | Luar Geofence: ${ie.outsideGeofenceCount ?? 0}x | Face Mismatch: ${ie.faceMismatchCount ?? 0}x | GPS BTS: ${ie.gpsImpreciseCount ?? 0}x`,
      '',
      '*Perlu Evaluasi / Pembinaan:*',
      ...(data.topEvalCandidates || []).slice(0, 5).map((e, i) => `${i + 1}. ${e.name} (${e.division}) — ${e.lateCount}x Telat (${e.lateMins}m), ${e.breakOverCount ?? 0}x Over Break, ${e.alpa} Alpa`),
      '',
      '*Top Kandidat Bonus:*',
      ...(data.topBonusCandidates || []).slice(0, 3).map((b, i) => `${i + 1}. ${b.name} (${b.division}) — ${b.onTime}x On-Time, ${b.backup}x Backup`)
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      showToast('Ringkasan audit siap paste ke WhatsApp berhasil disalin.', 'success');
    } catch {
      showToast('Gagal menyalin ke clipboard.', 'error');
    }
  };

  const handleDownloadPng = async () => {
    if (!data) return;
    try {
      const c = document.createElement('canvas');
      c.width = 1480;
      c.height = 1040;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#0c1017';
      ctx.fillRect(0, 0, c.width, c.height);

      ctx.fillStyle = '#f1f5f9';
      ctx.font = 'bold 26px Figtree, Inter, system-ui, sans-serif';
      ctx.fillText(`EXECUTIVE AUDIT REPORT — ${data.monthKey}`, 40, 50);
      ctx.fillStyle = '#8b96a6';
      ctx.font = '600 13px Figtree, Inter, system-ui, sans-serif';
      const sc = data.dataScope || {};
      ctx.fillText(
        `Outlet: ${venue === 'ALL' ? 'Semua Outlet (JP Karaoke & LuckyCat)' : venue}   •   Basis: ${sc.curShiftCount ?? 0} shift (${sc.curActiveDays ?? 0} hr) vs ${data.prevKey}: ${sc.prevShiftCount ?? 0} shift (${sc.prevActiveDays ?? 0} hr${sc.isPartialPrevMonth ? ' parsial' : ''})`,
        40,
        76
      );

      const kpis = [
        ['KEHADIRAN ROSTER', `${data.kpis?.attendancePct ?? 0}%`, `${data.kpis?.totalReal ?? 0}/${data.kpis?.totalExpected ?? 0} hr`],
        ['ON-TIME MASUK', `${data.kpis?.onTimePct ?? 0}%`, `MoM ${(data.kpis?.onTimeDiff ?? 0) >= 0 ? '+' : ''}${data.kpis?.onTimeDiff ?? 0}%`],
        ['KEPATUHAN BREAK', data.kpis?.breakPct != null ? `${data.kpis.breakPct}%` : 'N/A', `${data.kpis?.breakOverCount ?? 0}/${data.kpis?.breakCompleted ?? 0} > batas`],
        ['MISSING CHECKOUT', `${data.kpis?.missingCheckoutCount ?? 0}x`, `${data.kpis?.missingOutPct ?? 0}% shift`],
        ['IZIN / ALPA', `${data.kpis?.totalLeaveDays ?? 0} / ${data.kpis?.totalAlpa ?? 0}`, 'Hari berjalan'],
        ['QR TOILET V2', `${data.kpis?.toiletCount ?? 0}x`, data.kpis?.toiletPassPct != null ? `${data.kpis.toiletPassPct}% pass` : '-']
      ];
      kpis.forEach((k, i) => {
        const x = 40 + i * 236;
        ctx.fillStyle = '#151c27';
        ctx.fillRect(x, 102, 224, 96);
        ctx.fillStyle = '#8b96a6';
        ctx.font = '600 10.5px monospace';
        ctx.fillText(k[0], x + 16, 130);
        ctx.fillStyle = i === 2 && (data.kpis?.breakPct ?? 100) < 85 ? '#eb7663' : '#7fa7d6';
        ctx.font = 'bold 26px Figtree, system-ui, sans-serif';
        ctx.fillText(k[1], x + 16, 164);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '500 11px monospace';
        ctx.fillText(k[2], x + 16, 185);
      });

      // MoM Table Box
      ctx.fillStyle = '#151c27';
      ctx.fillRect(40, 218, 700, 390);
      ctx.fillStyle = '#7fa7d6';
      ctx.font = 'bold 14px Figtree, system-ui, sans-serif';
      ctx.fillText(`PERBANDINGAN BULAN LALU (${data.prevKey}) VS ${data.monthKey}`, 60, 248);
      let y = 282;
      (data.momComparison || []).forEach((m) => {
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '600 12px Figtree, system-ui, sans-serif';
        ctx.fillText(m.title, 60, y);
        ctx.fillStyle = m.improved ? '#7fa7d6' : '#eb7663';
        ctx.font = '600 11.5px monospace';
        ctx.fillText(`${m.prev}  ->  ${m.cur} (${m.deltaLabel})`, 390, y);
        y += 34;
      });

      // Break Violations Box
      ctx.fillStyle = '#151c27';
      ctx.fillRect(760, 218, 680, 390);
      ctx.fillStyle = '#eb7663';
      ctx.font = 'bold 14px Figtree, system-ui, sans-serif';
      ctx.fillText(`TOP PELANGGAR BREAK (Total +${data.breakAudit?.totalExcessMins ?? 0} mnt)`, 780, 248);
      let by = 282;
      (data.breakAudit?.topBreakViolators || []).slice(0, 9).forEach((v, i) => {
        ctx.fillStyle = '#f1f5f9';
        ctx.font = '600 12px Figtree, system-ui, sans-serif';
        ctx.fillText(`#${i + 1} ${v.name} (${v.division})`, 780, by);
        ctx.fillStyle = '#eb7663';
        ctx.font = '600 11.5px monospace';
        ctx.fillText(`${v.overCount}/${v.totalBreaks}x  +${v.totalExcessMins}m  max ${v.maxDurMins}m`, 1120, by);
        by += 33;
      });

      // Integrity & Findings Box
      ctx.fillStyle = '#151c27';
      ctx.fillRect(40, 628, 1400, 370);
      ctx.fillStyle = '#f1f5f9';
      ctx.font = 'bold 14px Figtree, system-ui, sans-serif';
      ctx.fillText('RINGKASAN TEMUAN & PENGECEKAN INTEGRITAS AUDIT', 60, 658);
      let sy = 692;
      (data.auditFindings || []).slice(0, 6).forEach((f) => {
        ctx.fillStyle = f.severity === 'CRITICAL' || f.severity === 'HIGH' ? '#eb7663' : '#7fa7d6';
        ctx.font = 'bold 12px monospace';
        ctx.fillText(`[${f.severity}] ${f.title}`, 60, sy);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '500 11.5px Figtree, system-ui, sans-serif';
        ctx.fillText(f.detail.slice(0, 125), 80, sy + 18);
        sy += 46;
      });

      const a = document.createElement('a');
      a.download = `Executive_Audit_${data.monthKey}_${venue}.png`;
      a.href = c.toDataURL('image/png');
      a.click();
      showToast('Laporan PNG Audit berhasil diunduh.', 'success');
    } catch (err) {
      showToast('Gagal membuat PNG report: ' + err.message, 'error');
    }
  };

  const weeklyLate = Array.isArray(data?.weeklyLate) ? data.weeklyLate : [];
  const maxWeeklyCnt = Math.max(...weeklyLate.map((w) => Number(w.cnt) || 0), 1);
  const daysDist = Array.isArray(data?.daysDistribution) ? data.daysDistribution : [];
  const maxDowCnt = Math.max(...daysDist.map((d) => Number(d.n) || 0), 1);
  const topReasons = Array.isArray(data?.topReasons) ? data.topReasons : [];
  const topRisks = Array.isArray(data?.topRisks) ? data.topRisks : [];
  const topBonus = Array.isArray(data?.topBonusCandidates) ? data.topBonusCandidates : [];
  const momList = Array.isArray(data?.momComparison) ? data.momComparison : [];
  const findings = Array.isArray(data?.auditFindings) ? data.auditFindings : [];
  const divisions = Array.isArray(data?.divisions) ? data.divisions : [];
  const redFlags = Array.isArray(data?.redFlags) ? data.redFlags : [];
  const breakAudit = data?.breakAudit || {};
  const breakViolators = Array.isArray(breakAudit.topBreakViolators) ? breakAudit.topBreakViolators : [];
  const breakSamples = Array.isArray(breakAudit.breakLogSamples) ? breakAudit.breakLogSamples : [];
  const ie = data?.integrityExceptions || {};
  const sc = data?.dataScope || {};

  const kpiCards = data
    ? [
        {
          id: 'att',
          label: 'Kehadiran vs Roster',
          val: `${data.kpis?.attendancePct ?? 0}%`,
          foot: `${data.kpis?.totalReal ?? 0} / ${data.kpis?.totalExpected ?? 0} hari`,
          tag: `${data.kpis?.totalAlpa ?? 0} Alpa`,
          bad: (data.kpis?.totalAlpa ?? 0) > 0,
          targetTab: 'ROSTER',
          targetLabel: 'Buka Roster & Audit',
          evidence: {
            PeriodeAudit: `${sc.curStart || ''} s/d ${sc.auditEnd || ''}`,
            Realisasi: `${data.kpis?.totalReal ?? 0} hari`,
            JadwalExpected: `${data.kpis?.totalExpected ?? 0} hari`,
            TotalAlpa: `${data.kpis?.totalAlpa ?? 0} hari`
          }
        },
        {
          id: 'ontime',
          label: 'Ketepatan Waktu',
          val: `${data.kpis?.onTimePct ?? 0}%`,
          foot: `Di-ACC: ${data.kpis?.excusedLateCount ?? 0}x · Telat: ${data.kpis?.unexcusedLateCount ?? 0}x`,
          tag: `${(data.kpis?.onTimeDiff ?? 0) >= 0 ? '+' : ''}${data.kpis?.onTimeDiff ?? 0}%`,
          bad: (data.kpis?.onTimeDiff ?? 0) < 0,
          targetTab: 'AUDIT',
          targetLabel: 'Buka Review Keterlambatan',
          evidence: {
            OnTime: `${data.kpis?.onTimePct ?? 0}%`,
            PerubahanMoM: `${(data.kpis?.onTimeDiff ?? 0) >= 0 ? '+' : ''}${data.kpis?.onTimeDiff ?? 0}%`,
            TelatDiAccManager: `${data.kpis?.excusedLateCount ?? 0}x`,
            TelatUnexcused: `${data.kpis?.unexcusedLateCount ?? 0}x (${data.kpis?.lateMins ?? 0} mnt)`
          }
        },
        {
          id: 'break',
          label: 'Kepatuhan Break (Real)',
          val: data.kpis?.breakPct != null ? `${data.kpis.breakPct}%` : 'N/A',
          foot: `${breakAudit.overCount ?? 0}/${breakAudit.completed ?? 0} > batas (+${breakAudit.totalExcessMins ?? 0}m)`,
          tag: data.kpis?.breakDiff != null ? `${data.kpis.breakDiff >= 0 ? '+' : ''}${data.kpis.breakDiff}%` : 'break_logs',
          bad: (data.kpis?.breakPct ?? 100) < 85 || (data.kpis?.breakDiff ?? 0) < 0,
          targetTab: 'AUDIT',
          targetLabel: 'Buka Audit Kehadiran',
          evidence: {
            Sumber: 'Tabel Supabase break_logs',
            TotalBreakSelesai: `${breakAudit.completed ?? 0}x`,
            MelebihiBatas: `${breakAudit.overCount ?? 0}x`,
            TotalKelebihan: `+${breakAudit.totalExcessMins ?? 0} menit`,
            RataRataDurasi: `${breakAudit.avgDurMins ?? '-'} menit`
          }
        },
        {
          id: 'miss',
          label: 'Missing Checkout',
          val: `${data.kpis?.missingCheckoutCount ?? 0}x`,
          foot: `${data.kpis?.missingOutPct ?? 0}% dari ${sc.curShiftCount ?? 0} shift`,
          tag: 'Audit',
          bad: (data.kpis?.missingCheckoutCount ?? 0) > 0,
          targetTab: 'AUDIT',
          targetLabel: 'Cek Log Shift',
          evidence: {
            MissingCheckout: `${data.kpis?.missingCheckoutCount ?? 0}x`,
            Persentase: `${data.kpis?.missingOutPct ?? 0}%`,
            TotalShift: `${sc.curShiftCount ?? 0}`
          }
        },
        {
          id: 'leave',
          label: 'Izin / Cuti & Alpa',
          val: `${data.kpis?.totalLeaveDays ?? 0} / ${data.kpis?.totalAlpa ?? 0}`,
          foot: data.kpis?.scheduledFutureLeaveDays ? `+${data.kpis.scheduledFutureLeaveDays} hr terjadwal` : 'Hari berjalan',
          tag: 'Unpaid',
          bad: (data.kpis?.totalAlpa ?? 0) > 0,
          targetTab: 'LEAVE',
          targetLabel: 'Buka Izin & Cuti',
          evidence: {
            TotalIzinCuti: `${data.kpis?.totalLeaveDays ?? 0} hari`,
            TotalAlpa: `${data.kpis?.totalAlpa ?? 0} hari`,
            TerjadwalMendatang: `${data.kpis?.scheduledFutureLeaveDays ?? 0} hari`
          }
        },
        {
          id: 'toilet',
          label: 'Inspeksi QR Toilet',
          val: `${data.kpis?.toiletCount ?? 0}x`,
          foot: data.kpis?.toiletPassPct != null ? `${data.kpis.toiletPassPct}% lulus` : 'toilet_inspections_v2',
          tag: 'Cek',
          bad: false,
          targetTab: 'TOILET',
          targetLabel: 'Buka Inspeksi Toilet',
          evidence: {
            Sumber: 'app_settings.toilet_inspections_v2',
            TotalScan: `${data.kpis?.toiletCount ?? 0}x`,
            PassRate: data.kpis?.toiletPassPct != null ? `${data.kpis.toiletPassPct}%` : '-'
          }
        }
      ]
    : [];

  return (
    <div className="space-y-4">
      {/* Header & Filter Controls */}
      <div
        className="rounded-[22px] p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-3"
        style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
      >
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-[17px] sm:text-[18px] font-bold tracking-[-0.02em]" style={{ color: 'var(--rz-ink)' }}>
              Executive Audit Report
            </h2>
            <span
              className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded-full"
              style={{ background: 'var(--rz-soft)', color: 'var(--rz-brand)' }}
            >
              REAL DATA · BREAK_LOGS
            </span>
          </div>
          <p className="text-[12px] mt-0.5" style={{ color: 'var(--rz-ink-muted)' }}>
            Audit presisi dari tabel attendance_logs, break_logs, roster, izin, lembur, poin, dan inspeksi QR v2.
          </p>
        </div>

        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">
          <div
            className="inline-flex items-center p-1 rounded-xl gap-1"
            style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
          >
            {[
              { id: 'ALL', label: 'Semua Outlet' },
              { id: 'LuckyCat', label: 'LuckyCat' },
              { id: 'JP Karaoke', label: 'JP Karaoke' }
            ].map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setVenue(v.id)}
                className={`px-3 py-1.5 rounded-lg text-[11.5px] font-semibold cursor-pointer transition ${
                  venue === v.id ? 'rz-outline-primary' : ''
                }`}
                style={venue === v.id ? undefined : { color: 'var(--rz-ink-muted)' }}
              >
                {v.label}
              </button>
            ))}
          </div>

          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-xl px-3 py-2 text-[12px] font-semibold"
            style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
          />
          <button
            type="button"
            onClick={loadAnalytics}
            disabled={loading}
            className="px-3 py-2 rounded-xl text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition hover:opacity-90"
            style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} style={{ color: 'var(--rz-brand)' }} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleCopyWhatsApp}
            disabled={!data}
            className="px-3 py-2 rounded-xl text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition hover:opacity-90 disabled:opacity-50"
            style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
          >
            <Copy className="w-3.5 h-3.5" style={{ color: 'var(--rz-brand)' }} />
            <span>Salin WA</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPng}
            disabled={!data}
            className="rz-btn-primary px-3.5 py-2 rounded-xl text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Unduh PNG</span>
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div
          className="rounded-[22px] p-12 text-center text-xs"
          style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink-muted)' }}
        >
          Menjalankan audit penuh dari data live Supabase…
        </div>
      ) : data && (
        <>
          {/* Data Scope & Baseline Banner */}
          <div
            className="rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[11.5px]"
            style={{
              background: 'var(--rz-surface)',
              border: '1px solid var(--rz-border)',
              color: 'var(--rz-ink)'
            }}
          >
            <div className="flex items-start gap-2">
              <Info className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--rz-brand)' }} />
              <div style={{ color: 'var(--rz-ink-muted)' }}>
                <span className="font-semibold" style={{ color: 'var(--rz-ink)' }}>Cakupan Audit: </span>
                <span className="font-mono" style={{ color: 'var(--rz-ink)' }}>
                  {data.monthKey}: {sc.curShiftCount ?? 0} shift ({sc.curActiveDays ?? 0} hr)
                </span>
                <span> · Pembanding </span>
                <span className="font-mono" style={{ color: 'var(--rz-ink)' }}>
                  {data.prevKey}: {sc.prevShiftCount ?? 0} shift ({sc.prevActiveDays ?? 0} hr{sc.isPartialPrevMonth ? ' · parsial' : ''})
                </span>
                {sc.isPartialPrevMonth && (
                  <span> — perbandingan MoM dinormalisasi ke persentase &amp; rasio per 100 shift.</span>
                )}
              </div>
            </div>
            <span
              className="font-mono text-[10px] px-2 py-0.5 rounded-full shrink-0"
              style={{ background: 'var(--rz-soft)', color: 'var(--rz-brand)' }}
            >
              Akun test dikecualikan
            </span>
          </div>

          {/* 6 Auditor KPI Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            {kpiCards.map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => openDrawer({
                  type: 'DETAIL KPI AUDIT',
                  title: k.label,
                  sub: `${k.val} · ${k.foot}`,
                  evidence: k.evidence,
                  targetTab: k.targetTab,
                  targetLabel: k.targetLabel
                })}
                className="text-left p-4 rounded-[20px] flex flex-col justify-between gap-2.5 cursor-pointer transition hover:-translate-y-[1px]"
                style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
              >
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--rz-ink-muted)' }}>
                  {k.label}
                </div>
                <div
                  className="text-[22px] font-bold tracking-[-0.025em] tabular-nums leading-tight"
                  style={{ color: 'var(--rz-ink)' }}
                >
                  {k.val}
                </div>
                <div className="flex items-center justify-between gap-1.5 text-[10.5px]" style={{ color: 'var(--rz-ink-muted)' }}>
                  <span className="truncate">{k.foot}</span>
                  <span
                    className="font-mono text-[9.5px] font-semibold px-1.5 py-0.5 rounded-full shrink-0"
                    style={k.bad
                      ? { background: 'transparent', border: '1px solid rgba(235, 118, 99, 0.5)', color: '#eb7663' }
                      : { background: 'var(--rz-soft)', color: 'var(--rz-brand)' }}
                  >
                    {k.tag}
                  </span>
                </div>
              </button>
            ))}
          </div>

          {/* Prioritized Audit Findings */}
          <div
            className="rounded-[22px] p-4 sm:p-5 space-y-3"
            style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[14px] font-bold" style={{ color: 'var(--rz-ink)' }}>
                  Temuan Audit Utama &amp; Prioritas Tindak Lanjut
                </h3>
                <p className="text-[11.5px]" style={{ color: 'var(--rz-ink-muted)' }}>
                  Disusun berdasarkan tingkat risiko operasional &amp; dampak integritas data.
                </p>
              </div>
              <span className="font-mono text-[10px] font-semibold px-2.5 py-1 rounded-full" style={{ background: 'var(--rz-soft)', color: 'var(--rz-brand)' }}>
                {findings.length} Temuan
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {findings.map((f, idx) => {
                const sty = SEV_BADGE[f.severity] || SEV_BADGE.INFO;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => openDrawer({
                      type: `TEMUAN AUDIT · ${sty.label}`,
                      title: f.title,
                      sub: f.detail,
                      evidence: { Kategori: f.category, Tingkat: sty.label, Periode: data.monthKey },
                      targetTab: f.targetTab,
                      targetLabel: `Buka Modul ${f.targetTab}`
                    })}
                    className="text-left p-3.5 rounded-[14px] flex flex-col gap-1.5 cursor-pointer transition hover:opacity-90"
                    style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="font-mono text-[9.5px] font-bold px-2 py-0.5 rounded-full"
                        style={{ background: sty.bg, border: `1px solid ${sty.border}`, color: sty.color }}
                      >
                        {sty.label} · {f.category}
                      </span>
                      <span className="font-mono text-[10px]" style={{ color: 'var(--rz-ink-muted)' }}>Tindak ›</span>
                    </div>
                    <div className="text-[12.5px] font-semibold leading-snug" style={{ color: 'var(--rz-ink)' }}>
                      {f.title}
                    </div>
                    <div className="text-[11px] leading-relaxed" style={{ color: 'var(--rz-ink-muted)' }}>
                      {f.detail}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* FULL BREAK COMPLIANCE DEEP-DIVE */}
          <div
            className="rounded-[22px] p-4 sm:p-5 space-y-4"
            style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                  style={{ background: 'var(--rz-soft)', border: '1px solid var(--rz-border)', color: 'var(--rz-brand)' }}
                >
                  <Coffee className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-[14.5px] font-bold" style={{ color: 'var(--rz-ink)' }}>
                    Audit Kepatuhan Istirahat (Sumber Langsung: Tabel break_logs)
                  </h3>
                  <p className="text-[11.5px]" style={{ color: 'var(--rz-ink-muted)' }}>
                    Hanya menghitung shift yang benar-benar mengambil break — tidak dicampur dengan shift tanpa break / JP Karaoke.
                  </p>
                </div>
              </div>
              <span
                className="font-mono text-[11px] font-bold px-3 py-1 rounded-full"
                style={{
                  background: (breakAudit.compliancePct ?? 100) < 85 ? 'transparent' : 'var(--rz-soft)',
                  border: `1px solid ${(breakAudit.compliancePct ?? 100) < 85 ? 'rgba(235, 118, 99, 0.55)' : 'var(--rz-border)'}`,
                  color: (breakAudit.compliancePct ?? 100) < 85 ? '#eb7663' : 'var(--rz-brand)'
                }}
              >
                {breakAudit.compliancePct != null ? `${breakAudit.compliancePct}% Patuh` : 'Belum Ada Data'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-[11.5px]">
              {[
                { k: 'Break Selesai', v: `${breakAudit.completed ?? 0}x` },
                { k: 'Melebihi Batas', v: `${breakAudit.overCount ?? 0}x`, red: (breakAudit.overCount ?? 0) > 0 },
                { k: 'Total Kelebihan', v: `+${breakAudit.totalExcessMins ?? 0} mnt`, red: (breakAudit.totalExcessMins ?? 0) > 0 },
                { k: 'Rata-rata Durasi', v: breakAudit.avgDurMins != null ? `${breakAudit.avgDurMins} mnt` : '-' },
                { k: 'Belum Ditutup', v: `${breakAudit.open ?? 0}x`, red: (breakAudit.open ?? 0) > 0 },
                { k: 'Break di JP (SOP)', v: `${breakAudit.jpPolicyViolations ?? 0}x`, red: (breakAudit.jpPolicyViolations ?? 0) > 0 }
              ].map((t) => (
                <div
                  key={t.k}
                  className="rounded-xl px-3 py-2.5"
                  style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                >
                  <div className="font-mono text-[9.5px] uppercase" style={{ color: 'var(--rz-ink-muted)' }}>{t.k}</div>
                  <div className="font-mono text-[15px] font-bold mt-0.5 tabular-nums" style={{ color: t.red ? '#eb7663' : 'var(--rz-ink)' }}>
                    {t.v}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="font-mono text-[10.5px] font-bold uppercase tracking-[0.06em]" style={{ color: 'var(--rz-ink-muted)' }}>
                  Top Pelanggar Durasi Break ({breakViolators.length})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[12px]">
                    <thead>
                      <tr className="font-mono text-[10px] uppercase" style={{ color: 'var(--rz-ink-muted)', borderBottom: '1px solid var(--rz-border)' }}>
                        <th className="py-2 pr-2">Staf</th>
                        <th className="py-2 px-2 text-center">Over / Total</th>
                        <th className="py-2 px-2 text-right">Kelebihan</th>
                        <th className="py-2 pl-2 text-right">Max</th>
                      </tr>
                    </thead>
                    <tbody>
                      {breakViolators.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-5 text-center text-xs" style={{ color: 'var(--rz-ink-muted)' }}>
                            Tidak ada pelanggaran durasi break bulan ini.
                          </td>
                        </tr>
                      ) : breakViolators.map((v) => (
                        <tr
                          key={v.staffId || v.name}
                          onClick={() => openDrawer({
                            type: 'AUDIT PELANGGAR BREAK',
                            title: v.name,
                            sub: `${v.venue} · ${v.division}`,
                            staff: v,
                            defaultAction: 'DEDUCT_POINT',
                            defaultPoints: 2,
                            evidence: {
                              BreakMelebihiBatas: `${v.overCount} dari ${v.totalBreaks} break`,
                              TotalKelebihan: `+${v.totalExcessMins} menit`,
                              DurasiTerlama: `${v.maxDurMins} menit`,
                              RataRata: `${v.avgDurMins} menit`,
                              ContohTanggal: (v.dates || []).join(', ') || '-'
                            },
                            targetTab: 'STAFF',
                            targetLabel: 'Buka Staf 360'
                          })}
                          className="cursor-pointer hover:opacity-90"
                          style={{ borderBottom: '1px solid var(--rz-border)' }}
                        >
                          <td className="py-2 pr-2">
                            <div className="font-semibold" style={{ color: 'var(--rz-ink)' }}>{v.name}</div>
                            <div className="text-[10.5px]" style={{ color: 'var(--rz-ink-muted)' }}>{v.division}</div>
                          </td>
                          <td className="py-2 px-2 text-center font-mono" style={{ color: 'var(--rz-ink)' }}>
                            {v.overCount}/{v.totalBreaks}x
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-semibold" style={{ color: '#eb7663' }}>
                            +{v.totalExcessMins}m
                          </td>
                          <td className="py-2 pl-2 text-right font-mono" style={{ color: 'var(--rz-ink-muted)' }}>
                            {v.maxDurMins}m
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-2">
                <div className="font-mono text-[10.5px] font-bold uppercase tracking-[0.06em]" style={{ color: 'var(--rz-ink-muted)' }}>
                  Sampel Bukti Break Terlama (WITA)
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[12px]">
                    <thead>
                      <tr className="font-mono text-[10px] uppercase" style={{ color: 'var(--rz-ink-muted)', borderBottom: '1px solid var(--rz-border)' }}>
                        <th className="py-2 pr-2">Tanggal</th>
                        <th className="py-2 px-2">Staf</th>
                        <th className="py-2 px-2 text-center">Jam Break</th>
                        <th className="py-2 pl-2 text-right">Durasi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {breakSamples.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-5 text-center text-xs" style={{ color: 'var(--rz-ink-muted)' }}>
                            Tidak ada sampel pelanggaran break.
                          </td>
                        </tr>
                      ) : breakSamples.slice(0, 10).map((s, idx) => (
                        <tr key={`${s.staffId}-${s.date}-${idx}`} style={{ borderBottom: '1px solid var(--rz-border)' }}>
                          <td className="py-2 pr-2 font-mono text-[11px]" style={{ color: 'var(--rz-ink-muted)' }}>
                            {s.date.slice(5)}
                          </td>
                          <td className="py-2 px-2 font-semibold" style={{ color: 'var(--rz-ink)' }}>
                            {s.name}
                          </td>
                          <td className="py-2 px-2 text-center font-mono text-[11px]" style={{ color: 'var(--rz-ink-muted)' }}>
                            {s.startWita}–{s.endWita}
                          </td>
                          <td className="py-2 pl-2 text-right font-mono font-semibold" style={{ color: '#eb7663' }}>
                            {s.durMins}m (+{s.excessMins}m)
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>

          {/* FULL MoM COMPARISON TABLE */}
          <div
            className="rounded-[22px] p-4 sm:p-5 space-y-3"
            style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[14px] font-bold" style={{ color: 'var(--rz-ink)' }}>
                  Perbandingan Bulan Lalu ({data.prevKey}) vs Bulan Ini ({data.monthKey})
                </h3>
                <p className="text-[11.5px]" style={{ color: 'var(--rz-ink-muted)' }}>
                  Metrik berbasis persentase &amp; normalisasi per 100 shift agar perbandingan tetap objektif.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[12px]">
                <thead>
                  <tr className="font-mono text-[10px] uppercase tracking-[0.05em]" style={{ color: 'var(--rz-ink-muted)', borderBottom: '1px solid var(--rz-border)' }}>
                    <th className="py-2.5 pr-3">Indikator Audit</th>
                    <th className="py-2.5 px-3">{data.prevKey}</th>
                    <th className="py-2.5 px-3">{data.monthKey}</th>
                    <th className="py-2.5 px-3 text-center">Delta</th>
                    <th className="py-2.5 pl-3">Basis &amp; Catatan Auditor</th>
                  </tr>
                </thead>
                <tbody>
                  {momList.map((m, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid var(--rz-border)' }}>
                      <td className="py-2.5 pr-3 font-semibold" style={{ color: 'var(--rz-ink)' }}>{m.title}</td>
                      <td className="py-2.5 px-3 font-mono" style={{ color: 'var(--rz-ink-muted)' }}>{m.prev}</td>
                      <td className="py-2.5 px-3 font-mono font-semibold" style={{ color: 'var(--rz-ink)' }}>{m.cur}</td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className="font-mono text-[10.5px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1"
                          style={{
                            background: m.improved ? 'var(--rz-soft)' : 'transparent',
                            border: m.improved ? '1px solid transparent' : '1px solid rgba(235, 118, 99, 0.5)',
                            color: m.improved ? 'var(--rz-brand)' : '#eb7663'
                          }}
                        >
                          {m.improved ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                          {m.deltaLabel || '-'}
                        </span>
                      </td>
                      <td className="py-2.5 pl-3 text-[11px]" style={{ color: 'var(--rz-ink-muted)' }}>{m.basis || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* INTEGRITY EXCEPTIONS & WEEKLY TREND */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div
              className="lg:col-span-5 rounded-[22px] p-4 sm:p-5 space-y-3"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4" style={{ color: 'var(--rz-brand)' }} />
                <h3 className="text-[14px] font-bold" style={{ color: 'var(--rz-ink)' }}>
                  Pengecualian Integritas Presensi
                </h3>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11.5px]">
                {[
                  { k: 'Face Mismatch', v: ie.faceMismatchCount ?? 0, warn: true },
                  { k: 'Missing Checkout', v: ie.missingCheckoutCount ?? 0, warn: true },
                  { k: 'Luar Geofence 75m', v: ie.outsideGeofenceCount ?? 0, warn: true },
                  { k: 'GPS Perkiraan BTS', v: ie.gpsImpreciseCount ?? 0, warn: false },
                  { k: 'Pulang Awal Tanpa Izin', v: ie.earlyCheckoutUnapproved ?? 0, warn: true },
                  { k: 'Telat Di-ACC Manager', v: ie.excusedLateCount ?? 0, warn: false },
                  { k: 'Telat Partial ACC', v: ie.partialLateCount ?? 0, warn: false },
                  { k: 'Telat Unexcused', v: ie.unexcusedLateCount ?? 0, warn: true }
                ].map((it) => (
                  <div
                    key={it.k}
                    className="rounded-xl px-3 py-2.5 flex items-center justify-between"
                    style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                  >
                    <span className="truncate pr-2" style={{ color: 'var(--rz-ink-muted)' }}>{it.k}</span>
                    <span className="font-mono font-bold tabular-nums" style={{ color: it.warn && it.v > 0 ? '#eb7663' : 'var(--rz-ink)' }}>
                      {it.v}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div
              className="lg:col-span-7 rounded-[22px] p-4 sm:p-5 space-y-3"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-[14px] font-bold" style={{ color: 'var(--rz-ink)' }}>Tren Keterlambatan Mingguan</h3>
                  <p className="text-[11.5px]" style={{ color: 'var(--rz-ink-muted)' }}>4 minggu terakhir (telat unexcused + partial sisa menit).</p>
                </div>
                <span className="font-mono text-[10px] font-semibold px-2.5 py-1 rounded-full shrink-0" style={{ background: 'var(--rz-soft)', color: 'var(--rz-brand)' }}>
                  {data.wowBadge || 'Live'}
                </span>
              </div>
              <svg viewBox="0 0 540 175" className="w-full" style={{ overflow: 'visible' }}>
                {weeklyLate.map((w, i) => {
                  const cnt = Number(w.cnt) || 0;
                  const barW = 72;
                  const gap = 46;
                  const x = 44 + i * (barW + gap);
                  const h = Math.max(10, Math.round((cnt / maxWeeklyCnt) * 108));
                  return (
                    <g
                      key={w.label || i}
                      style={{ cursor: 'pointer' }}
                      onClick={() => openDrawer({
                        type: 'BREAKDOWN MINGGUAN',
                        title: w.label,
                        sub: `${cnt} kasus telat · ${w.mins || 0} mnt · ${w.breakOver || 0}x over break`,
                        evidence: { Rentang: w.range, JumlahTelat: `${cnt}x`, TotalMenit: `${w.mins || 0} mnt`, OverBreak: `${w.breakOver || 0}x` },
                        targetTab: 'AUDIT',
                        targetLabel: 'Buka Review Keterlambatan'
                      })}
                    >
                      <rect x={x} y={140 - h} width={barW} height={h} rx="10" fill="var(--rz-brand)" opacity={cnt === maxWeeklyCnt && cnt > 0 ? 0.95 : 0.65} />
                      <text x={x + barW / 2} y={132 - h} textAnchor="middle" fill="var(--rz-ink)" fontSize="11" fontFamily="JetBrains Mono, monospace" fontWeight="700">
                        {cnt}x
                      </text>
                      <text x={x + barW / 2} y="160" textAnchor="middle" fill="var(--rz-ink-muted)" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
                        {w.label}
                      </text>
                    </g>
                  );
                })}
                <line x1="20" y1="140" x2="520" y2="140" stroke="var(--rz-border)" />
              </svg>
            </div>
          </div>

          {/* DIVISIONS COMPLIANCE & DAY-OF-WEEK + REASONS */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div
              className="lg:col-span-7 rounded-[22px] p-4 sm:p-5 space-y-3"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <h3 className="text-[14px] font-bold" style={{ color: 'var(--rz-ink)' }}>
                Kepatuhan Per Divisi
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[12px]">
                  <thead>
                    <tr className="font-mono text-[10px] uppercase" style={{ color: 'var(--rz-ink-muted)', borderBottom: '1px solid var(--rz-border)' }}>
                      <th className="py-2 pr-2">Divisi</th>
                      <th className="py-2 px-2 text-center">Shift</th>
                      <th className="py-2 px-2 text-center">On-Time</th>
                      <th className="py-2 px-2 text-center">Over Break</th>
                      <th className="py-2 pl-2 text-center">Miss CO</th>
                    </tr>
                  </thead>
                  <tbody>
                    {divisions.map((dv) => (
                      <tr key={dv.div} style={{ borderBottom: '1px solid var(--rz-border)' }}>
                        <td className="py-2 pr-2 font-semibold" style={{ color: 'var(--rz-ink)' }}>
                          {dv.div}
                          <div className="text-[10px] font-normal" style={{ color: 'var(--rz-ink-muted)' }}>{dv.staffCount} staf · Terbaik: {dv.hero}</div>
                        </td>
                        <td className="py-2 px-2 text-center font-mono" style={{ color: 'var(--rz-ink-muted)' }}>{dv.totalShifts ?? '-'}</td>
                        <td className="py-2 px-2 text-center font-mono font-semibold" style={{ color: dv.pct >= 90 ? 'var(--rz-brand)' : '#eb7663' }}>{dv.pct}%</td>
                        <td className="py-2 px-2 text-center font-mono" style={{ color: (dv.breakOverCount ?? 0) > 0 ? '#eb7663' : 'var(--rz-ink-muted)' }}>
                          {dv.breakOverCount ?? 0}x {(dv.breakExcessMins ?? 0) > 0 ? `(+${dv.breakExcessMins}m)` : ''}
                        </td>
                        <td className="py-2 pl-2 text-center font-mono" style={{ color: (dv.missingCheckoutCount ?? 0) > 0 ? '#eb7663' : 'var(--rz-ink-muted)' }}>
                          {dv.missingCheckoutCount ?? 0}x
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div
              className="lg:col-span-5 rounded-[22px] p-4 sm:p-5 space-y-3"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <h3 className="text-[14px] font-bold" style={{ color: 'var(--rz-ink)' }}>
                Pola Hari Rawan &amp; Alasan Izin/Telat
              </h3>
              <div className="grid grid-cols-7 gap-1.5 text-center pt-1">
                {daysDist.map((item) => {
                  const pctH = Math.max(10, Math.round((Number(item.n) / maxDowCnt) * 48));
                  return (
                    <div key={item.d} className="flex flex-col items-center gap-1">
                      <span className="font-mono text-[10px]" style={{ color: 'var(--rz-ink-muted)' }}>{item.n}</span>
                      <div className="w-full h-12 rounded-md flex items-end overflow-hidden" style={{ background: 'var(--rz-surface-muted)' }}>
                        <div className="w-full rounded-md" style={{ height: `${pctH}px`, background: item.peak ? '#eb7663' : 'var(--rz-brand)' }} />
                      </div>
                      <span className="font-mono text-[10px] font-semibold" style={{ color: item.peak ? '#eb7663' : 'var(--rz-ink-muted)' }}>{item.d}</span>
                    </div>
                  );
                })}
              </div>
              <div className="space-y-1.5 pt-2">
                {topReasons.slice(0, 4).map((rs, idx) => (
                  <div key={idx} className="space-y-1">
                    <div className="flex items-center justify-between text-[11.5px]">
                      <span style={{ color: 'var(--rz-ink)' }}>{rs.label}</span>
                      <span className="font-mono text-[10.5px]" style={{ color: 'var(--rz-ink-muted)' }}>{rs.pct}% ({rs.cnt}x)</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--rz-soft)' }}>
                      <div className="h-full rounded-full" style={{ width: `${rs.pct}%`, background: 'var(--rz-brand)' }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* RED FLAGS */}
          {redFlags.length > 0 && (
            <div
              className="rounded-[22px] p-4 sm:p-5 space-y-2.5"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <h3 className="text-[14px] font-bold" style={{ color: 'var(--rz-ink)' }}>
                Sinyal Risiko Otomatis (Red Flags — {redFlags.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {redFlags.map((rf, i) => {
                  const sty = SEV_BADGE[rf.severity] || SEV_BADGE.MEDIUM;
                  return (
                    <span
                      key={i}
                      className="text-[11.5px] font-medium px-3 py-1.5 rounded-xl"
                      style={{ background: sty.bg, border: `1px solid ${sty.border}`, color: sty.color }}
                    >
                      {rf.title}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* EVALUATION & BONUS TABLES */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div
              className="rounded-[22px] p-4 sm:p-5 space-y-3"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-[14px] font-bold" style={{ color: 'var(--rz-ink)' }}>Perlu Tindak Lanjut &amp; Evaluasi</h3>
                  <p className="text-[11.5px]" style={{ color: 'var(--rz-ink-muted)' }}>Skor risiko gabungan: telat, alpha, over break, missing checkout, poin minus.</p>
                </div>
                <span className="font-mono text-[10px] font-semibold px-2.5 py-1 rounded-full shrink-0" style={{ border: '1px solid rgba(235, 118, 99, 0.55)', color: '#eb7663' }}>
                  {topRisks.length} Staf
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[12px]">
                  <thead>
                    <tr className="font-mono text-[10px] uppercase" style={{ color: 'var(--rz-ink-muted)', borderBottom: '1px solid var(--rz-border)' }}>
                      <th className="py-2 pr-2">Staf</th>
                      <th className="py-2 px-2">Rincian Temuan</th>
                      <th className="py-2 pl-2 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topRisks.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="py-6 text-center text-xs" style={{ color: 'var(--rz-ink-muted)' }}>
                          Tidak ada staf berisiko bulan ini.
                        </td>
                      </tr>
                    ) : topRisks.map((r, idx) => (
                      <tr
                        key={r.staffId || r.name || idx}
                        onClick={() => openDrawer({
                          type: 'OVERRIDE EVALUASI STAF',
                          title: r.name,
                          sub: `${r.division || '-'} · ${r.venue || venue}`,
                          staff: r,
                          defaultAction: 'DEDUCT_POINT',
                          defaultPoints: 2,
                          evidence: {
                            TelatUnexcused: `${r.lateCount ?? 0}x (${r.lateMins ?? 0} mnt)`,
                            OverBreak: `${r.breakOverCount ?? 0}x (+${r.breakExcessMins ?? 0} mnt)`,
                            MissingCheckout: `${r.missingCheckoutCount ?? 0}x`,
                            Alpha: `${r.alpa ?? 0} hari`,
                            SkorRisiko: String(r.riskScore ?? 0)
                          },
                          targetTab: 'STAFF',
                          targetLabel: 'Buka Staf 360'
                        })}
                        className="cursor-pointer transition hover:opacity-90"
                        style={{ borderBottom: '1px solid var(--rz-border)' }}
                      >
                        <td className="py-2.5 pr-2">
                          <div className="font-semibold" style={{ color: 'var(--rz-ink)' }}>{r.name}</div>
                          <div className="text-[10.5px]" style={{ color: 'var(--rz-ink-muted)' }}>{r.division || '-'}</div>
                        </td>
                        <td className="py-2.5 px-2 font-mono text-[11px]" style={{ color: 'var(--rz-ink-muted)' }}>
                          {r.lateCount ?? 0}x Telat · {r.breakOverCount ?? 0}x Break · {r.missingCheckoutCount ?? 0}x Miss CO · {r.alpa ?? 0} Alpa
                        </td>
                        <td className="py-2.5 pl-2 text-right">
                          <button type="button" className="px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer" style={{ background: 'transparent', border: '1px solid rgba(235, 118, 99, 0.55)', color: '#eb7663' }}>
                            Override
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div
              className="rounded-[22px] p-4 sm:p-5 space-y-3"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-[14px] font-bold" style={{ color: 'var(--rz-ink)' }}>Kandidat Bonus &amp; Apresiasi</h3>
                  <p className="text-[11.5px]" style={{ color: 'var(--rz-ink-muted)' }}>Klik baris untuk memberi bonus +poin langsung.</p>
                </div>
                <span className="font-mono text-[10px] font-semibold px-2.5 py-1 rounded-full shrink-0" style={{ background: 'var(--rz-soft)', color: 'var(--rz-brand)' }}>
                  Top {topBonus.length}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[12px]">
                  <thead>
                    <tr className="font-mono text-[10px] uppercase" style={{ color: 'var(--rz-ink-muted)', borderBottom: '1px solid var(--rz-border)' }}>
                      <th className="py-2 pr-2">Staf</th>
                      <th className="py-2 px-2">Performa</th>
                      <th className="py-2 pl-2 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topBonus.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="py-6 text-center text-xs" style={{ color: 'var(--rz-ink-muted)' }}>
                          Belum ada kandidat bonus bulan ini.
                        </td>
                      </tr>
                    ) : topBonus.map((b, idx) => (
                      <tr
                        key={b.staffId || b.name || idx}
                        onClick={() => openDrawer({
                          type: 'OVERRIDE BONUS DISIPLIN',
                          title: b.name,
                          sub: `${b.division || '-'} · ${b.venue || venue}`,
                          staff: b,
                          defaultAction: 'ADD_POINT',
                          defaultPoints: 5,
                          evidence: {
                            OnTime: `${b.onTime ?? 0}/${b.totalShifts ?? 0} shift`,
                            OverBreak: `${b.breakOverCount ?? 0}x`,
                            BackupOFF: `${b.backup ?? 0}x`,
                            Divisi: b.division || '-'
                          },
                          targetTab: 'POINT',
                          targetLabel: 'Buka Kelola Poin'
                        })}
                        className="cursor-pointer transition hover:opacity-90"
                        style={{ borderBottom: '1px solid var(--rz-border)' }}
                      >
                        <td className="py-2.5 pr-2">
                          <div className="font-semibold" style={{ color: 'var(--rz-ink)' }}>{b.name}</div>
                          <div className="text-[10.5px]" style={{ color: 'var(--rz-ink-muted)' }}>{b.division || '-'}</div>
                        </td>
                        <td className="py-2.5 px-2 font-mono text-[11px]" style={{ color: 'var(--rz-ink-muted)' }}>
                          {b.onTime ?? 0}x On-Time · {b.breakOverCount ?? 0}x Over Break · {b.backup ?? 0}x Backup
                        </td>
                        <td className="py-2.5 pl-2 text-right">
                          <button type="button" className="rz-outline-primary px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer">
                            +Bonus
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Override Drawer */}
      {drawer && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm"
          onClick={() => setDrawer(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveOverride}
            className="w-full max-w-[420px] h-full flex flex-col shadow-2xl"
            style={{ background: 'var(--rz-surface)', borderLeft: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
          >
            <div className="px-5 py-4 flex items-start justify-between gap-2" style={{ borderBottom: '1px solid var(--rz-border)' }}>
              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--rz-brand)' }}>
                  {drawer.type}
                </div>
                <h3 className="text-[17px] font-bold mt-0.5">{drawer.title}</h3>
                {drawer.sub && <p className="text-[12px] mt-0.5" style={{ color: 'var(--rz-ink-muted)' }}>{drawer.sub}</p>}
              </div>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 flex-1 overflow-y-auto space-y-4">
              <div
                className="p-3.5 rounded-2xl space-y-2 text-[12px]"
                style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
              >
                {Object.entries(drawer.evidence || {}).map(([k, v]) => (
                  <div key={k} className="flex items-start justify-between gap-3">
                    <span style={{ color: 'var(--rz-ink-muted)' }}>{k}</span>
                    <span className="font-semibold text-right">{v}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5">
                <label className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] block" style={{ color: 'var(--rz-ink-muted)' }}>
                  Tindakan Management Override
                </label>
                <select
                  value={ovAction}
                  onChange={(e) => setOvAction(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 text-[12.5px] font-semibold"
                  style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
                >
                  <option value="OPEN_MODULE">{drawer.targetLabel || 'Buka Modul Terkait'}</option>
                  {(drawer.staff?.staffId || drawer.staff?.id || drawer.staff?.staff_id || drawer.staff?.uuid) ? (
                    <>
                      <option value="ADD_POINT">Tambah Bonus Poin (+)</option>
                      <option value="DEDUCT_POINT">Catat Potongan Poin (-)</option>
                      <option value="ADJUST_DAY">Koreksi Hari Kerja (Payroll)</option>
                    </>
                  ) : null}
                </select>
              </div>

              {(ovAction === 'ADD_POINT' || ovAction === 'DEDUCT_POINT') && (
                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] block" style={{ color: 'var(--rz-ink-muted)' }}>
                    Jumlah Poin
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={ovPoints}
                    onChange={(e) => setOvPoints(e.target.value)}
                    className="w-full rounded-xl px-3 py-2.5 text-[13px] font-mono font-bold"
                    style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
                  />
                </div>
              )}

              {ovAction === 'ADJUST_DAY' && (
                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] block" style={{ color: 'var(--rz-ink-muted)' }}>
                    Koreksi Hari (contoh: 1 atau -1)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={ovDays}
                    onChange={(e) => setOvDays(e.target.value)}
                    className="w-full rounded-xl px-3 py-2.5 text-[13px] font-mono font-bold"
                    style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
                  />
                </div>
              )}

              {ovAction !== 'OPEN_MODULE' && (
                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] block" style={{ color: 'var(--rz-ink-muted)' }}>
                    Alasan Wajib (Audit Log Manager)
                  </label>
                  <textarea
                    rows={3}
                    value={ovNote}
                    onChange={(e) => setOvNote(e.target.value)}
                    placeholder="Jelaskan alasan override secara singkat & jelas..."
                    className="w-full rounded-xl px-3 py-2.5 text-[12.5px]"
                    style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
                  />
                </div>
              )}

              {drawer.targetTab && onNavigate && (
                <button
                  type="button"
                  onClick={() => {
                    onNavigate(drawer.targetTab);
                    setDrawer(null);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl flex items-center justify-between text-[12px] font-semibold cursor-pointer transition hover:opacity-90"
                  style={{ background: 'var(--rz-soft)', color: 'var(--rz-brand)', border: '1px solid var(--rz-border)' }}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>{drawer.targetLabel || 'Buka Modul Terkait'}</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="px-5 py-3.5 flex gap-2.5" style={{ borderTop: '1px solid var(--rz-border)', background: 'var(--rz-surface-muted)' }}>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                className="flex-1 py-2.5 rounded-xl text-[12px] font-semibold cursor-pointer"
                style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={ovSaving}
                className="rz-btn-primary flex-1 py-2.5 rounded-xl text-[12px] font-semibold cursor-pointer disabled:opacity-50"
              >
                {ovSaving ? 'Menyimpan…' : ovAction === 'OPEN_MODULE' ? 'Buka Modul' : 'Simpan Override'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
