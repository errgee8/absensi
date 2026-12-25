import React, { useState, useEffect, useCallback } from 'react';
import {
  Download,
  Copy,
  RefreshCw,
  X,
  ArrowUpRight,
  ChevronRight
} from 'lucide-react';
import {
  getExecutiveAnalytics,
  createStaffPoint,
  saveStaffDayAdjustment
} from '../../utils/api';
import { showToast } from '../Common/Toast';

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
    const staffId = drawer.staff?.id || drawer.staff?.staff_id || drawer.staff?.uuid;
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
          reason: `[Override Executive Analysis] ${note}`,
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
          reason: `[Override Executive Analysis] ${note}`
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
    const lines = [
      `*LAPORAN BULANAN STAFF PORTAL (${data.monthKey})*`,
      `Outlet: ${venue === 'ALL' ? 'Semua Outlet (JP & LuckyCat)' : venue}`,
      '',
      '*Ringkasan Utama:*',
      ...(data.executiveSummary || []).map((s) => `- ${s}`),
      '',
      '*Tren Mingguan & Bulan Lalu vs Bulan Ini:*',
      `- ${data.wowBadge || '-'}`,
      ...(data.momComparison || []).map((m) => `- ${m.title}: ${m.prev} -> ${m.cur}`),
      '',
      '*Top 3 Kandidat Bonus:*',
      ...(data.topBonusCandidates || []).map((b, i) => `${i + 1}. ${b.name} (${b.division}) — ${b.onTime}x On-Time, ${b.backup}x Backup OFF`),
      '',
      '*Perlu Pembinaan / Evaluasi:*',
      ...(data.topEvalCandidates || []).map((e, i) => `${i + 1}. ${e.name} (${e.division}) — ${e.lateCount}x Telat (${e.lateMins}m), ${e.alpa}x Alpa`)
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      showToast('Ringkasan laporan siap paste ke WhatsApp Owner berhasil disalin.', 'success');
    } catch {
      showToast('Gagal menyalin ke clipboard.', 'error');
    }
  };

  const handleDownloadPng = async () => {
    if (!data) return;
    try {
      let logoImg = null;
      try {
        logoImg = await new Promise((resolve) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = '/staff-portal-logo-light.png';
        });
      } catch {}

      const c = document.createElement('canvas');
      c.width = 1400;
      c.height = 900;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#0c1017';
      ctx.fillRect(0, 0, 1400, 900);

      ctx.fillStyle = '#f1f5f9';
      ctx.font = 'bold 26px Figtree, Inter, system-ui, sans-serif';
      ctx.fillText(`EXECUTIVE ANALYSIS — ${data.monthKey}`, 40, 52);
      ctx.fillStyle = '#8b96a6';
      ctx.font = '600 14px Figtree, Inter, system-ui, sans-serif';
      ctx.fillText(`Outlet: ${venue === 'ALL' ? 'Semua Outlet (JP Karaoke & LuckyCat)' : venue}   •   ${data.wowBadge || ''}`, 40, 80);

      if (logoImg) {
        const lh = 44;
        const lw = Math.round(lh * (logoImg.width / Math.max(1, logoImg.height)));
        ctx.drawImage(logoImg, 1360 - lw, 28, lw, lh);
      }

      const kpis = [
        ['KEHADIRAN (VS ROSTER)', `${data.kpis?.attendancePct ?? 0}%`],
        ['KETEPATAN WAKTU', `${data.kpis?.onTimePct ?? 0}%`],
        ['IZIN / ALPA', `${data.kpis?.totalLeaveDays ?? 0} Hr (${data.kpis?.totalAlpa ?? 0} Alpa)`],
        ['INSPEKSI QR TOILET', `${data.kpis?.toiletCount ?? 0}x`]
      ];
      kpis.forEach((k, i) => {
        const x = 40 + i * 335;
        ctx.fillStyle = '#161c25';
        ctx.fillRect(x, 110, 315, 100);
        ctx.fillStyle = '#8b96a6';
        ctx.font = '600 12px monospace';
        ctx.fillText(k[0], x + 20, 140);
        ctx.fillStyle = '#7fa7d6';
        ctx.font = 'bold 30px Figtree, system-ui, sans-serif';
        ctx.fillText(k[1], x + 20, 185);
      });

      ctx.fillStyle = '#161c25';
      ctx.fillRect(40, 235, 650, 310);
      ctx.fillStyle = '#7fa7d6';
      ctx.font = 'bold 15px Figtree, system-ui, sans-serif';
      ctx.fillText('PERBANDINGAN BULAN LALU VS BULAN INI', 60, 270);
      let y = 305;
      (data.momComparison || []).forEach((m) => {
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '600 13px Figtree, system-ui, sans-serif';
        ctx.fillText(`• ${m.title}: ${m.prev}  ->  ${m.cur}`, 60, y);
        y += 32;
      });

      ctx.fillStyle = '#161c25';
      ctx.fillRect(710, 235, 650, 310);
      ctx.fillStyle = '#eb7663';
      ctx.font = 'bold 15px Figtree, system-ui, sans-serif';
      ctx.fillText('PERLU TINDAK LANJUT & EVALUASI', 730, 270);
      let ry = 305;
      (data.topRisks || []).slice(0, 4).forEach((r, i) => {
        ctx.fillStyle = '#f1f5f9';
        ctx.font = '600 13px Figtree, system-ui, sans-serif';
        ctx.fillText(`#${i + 1} ${r.name} (${r.division}) — ${r.lateCount}x Telat, ${r.alpa} Alpa`, 730, ry);
        ry += 28;
      });
      ry += 16;
      ctx.fillStyle = '#7fa7d6';
      ctx.font = 'bold 15px Figtree, system-ui, sans-serif';
      ctx.fillText('TOP 3 KANDIDAT BONUS', 730, ry);
      ry += 28;
      (data.topBonusCandidates || []).forEach((b, i) => {
        ctx.fillStyle = '#f1f5f9';
        ctx.font = '600 13px Figtree, system-ui, sans-serif';
        ctx.fillText(`#${i + 1} ${b.name} (${b.division}) — ${b.onTime}x On-Time, ${b.backup}x Backup`, 730, ry);
        ry += 26;
      });

      ctx.fillStyle = '#161c25';
      ctx.fillRect(40, 565, 1320, 295);
      ctx.fillStyle = '#f1f5f9';
      ctx.font = 'bold 15px Figtree, system-ui, sans-serif';
      ctx.fillText('RINGKASAN EKSEKUTIF & POLA IZIN', 60, 600);
      let sy = 635;
      (data.executiveSummary || []).forEach((line) => {
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '14px Figtree, system-ui, sans-serif';
        ctx.fillText(`• ${line}`, 60, sy);
        sy += 30;
      });

      const a = document.createElement('a');
      a.download = `Executive_Analytics_${data.monthKey}_${venue}.png`;
      a.href = c.toDataURL('image/png');
      a.click();
      showToast('Laporan PNG berhasil diunduh.', 'success');
    } catch (err) {
      showToast('Gagal membuat PNG report: ' + err.message, 'error');
    }
  };

  const weeklyLate = Array.isArray(data?.weeklyLate) ? data.weeklyLate : [];
  const maxWeeklyCnt = Math.max(...weeklyLate.map((w) => Number(w.cnt) || 0), 1);
  const topReasons = Array.isArray(data?.topReasons) ? data.topReasons : [];
  const topRisks = Array.isArray(data?.topRisks) ? data.topRisks : [];
  const topBonus = Array.isArray(data?.topBonusCandidates) ? data.topBonusCandidates : [];
  const momList = Array.isArray(data?.momComparison) ? data.momComparison : [];
  const summaryList = Array.isArray(data?.executiveSummary) ? data.executiveSummary : [];

  const kpiCards = data
    ? [
        {
          id: 'att',
          label: 'Kehadiran (vs Roster)',
          val: `${data.kpis?.attendancePct ?? 0}%`,
          foot: `Periode ${data.monthKey}`,
          tag: 'Audit ›',
          coral: false,
          targetTab: 'AUDIT',
          targetLabel: 'Buka Audit Kehadiran',
          evidence: {
            Periode: data.monthKey,
            Outlet: venue === 'ALL' ? 'Semua Outlet' : venue,
            Kehadiran: `${data.kpis?.attendancePct ?? 0}%`,
            TotalAlpa: `${data.kpis?.totalAlpa ?? 0} hari`
          }
        },
        {
          id: 'ontime',
          label: 'Ketepatan Waktu',
          val: `${data.kpis?.onTimePct ?? 0}%`,
          foot: `vs ${data.prevKey || 'bulan lalu'}`,
          tag: `${(data.kpis?.onTimeDiff ?? 0) >= 0 ? '+' : ''}${data.kpis?.onTimeDiff ?? 0}%`,
          coral: (data.kpis?.onTimeDiff ?? 0) < 0,
          targetTab: 'AUDIT',
          targetLabel: 'Buka Review Keterlambatan',
          evidence: {
            KetepatanWaktu: `${data.kpis?.onTimePct ?? 0}%`,
            PerubahanMoM: `${(data.kpis?.onTimeDiff ?? 0) >= 0 ? '+' : ''}${data.kpis?.onTimeDiff ?? 0}%`,
            Pembanding: data.prevKey || '-'
          }
        },
        {
          id: 'leave',
          label: 'Total Izin & Alpa',
          val: `${data.kpis?.totalLeaveDays ?? 0} Hr`,
          foot: `${data.kpis?.totalAlpa ?? 0} hari Alpa`,
          tag: 'Override ›',
          coral: (data.kpis?.totalAlpa ?? 0) > 0,
          targetTab: 'LEAVE',
          targetLabel: 'Buka Izin & Cuti',
          evidence: {
            TotalIzinCuti: `${data.kpis?.totalLeaveDays ?? 0} hari`,
            TotalAlpa: `${data.kpis?.totalAlpa ?? 0} hari`,
            AturanPayroll: 'Unpaid Leave (tidak tambah hari kerja)'
          }
        },
        {
          id: 'toilet',
          label: 'Inspeksi QR Toilet',
          val: `${data.kpis?.toiletCount ?? 0}x`,
          foot: 'Patroli bulan ini',
          tag: 'Cek ›',
          coral: false,
          targetTab: 'TOILET',
          targetLabel: 'Buka Inspeksi Toilet',
          evidence: {
            TotalScan: `${data.kpis?.toiletCount ?? 0}x`,
            Outlet: venue === 'ALL' ? 'Semua Outlet' : venue,
            Periode: data.monthKey
          }
        },
        {
          id: 'trend',
          label: 'Tren Mingguan',
          val: data.wowBadge || 'Stabil',
          foot: '4 minggu terakhir',
          tag: 'Detail ›',
          coral: false,
          targetTab: 'REPORTS',
          targetLabel: 'Buka Laporan Lengkap',
          evidence: {
            StatusTren: data.wowBadge || '-',
            Outlet: venue === 'ALL' ? 'Semua Outlet' : venue,
            Bulan: data.monthKey
          }
        }
      ]
    : [];

  return (
    <div className="space-y-4">
      <div
        className="rounded-[22px] p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-3"
        style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
      >
        <div>
          <h2 className="text-[17px] sm:text-[18px] font-bold tracking-[-0.02em]" style={{ color: 'var(--rz-ink)' }}>
            Executive Analysis
          </h2>
          <p className="text-[12px] mt-0.5" style={{ color: 'var(--rz-ink-muted)' }}>
            Semua angka, grafik, temuan, dan baris staf dapat diklik langsung untuk Management Override (tercatat di Audit Log).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
          Menghitung analitik eksekutif dari data live…
        </div>
      ) : data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
            {kpiCards.map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => openDrawer({
                  type: 'OVERRIDE KPI EKSEKUTIF',
                  title: k.label,
                  sub: `${k.val} · ${k.foot}`,
                  evidence: k.evidence,
                  targetTab: k.targetTab,
                  targetLabel: k.targetLabel
                })}
                className="text-left p-4 rounded-[20px] flex flex-col justify-between gap-3 cursor-pointer transition hover:-translate-y-[1px]"
                style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
              >
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--rz-ink-muted)' }}>
                  {k.label}
                </div>
                <div className="text-[22px] font-bold tracking-[-0.025em] tabular-nums leading-tight truncate" style={{ color: 'var(--rz-ink)' }}>
                  {k.val}
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--rz-ink-muted)' }}>
                  <span className="truncate">{k.foot}</span>
                  <span
                    className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0"
                    style={k.coral
                      ? { background: 'transparent', border: '1px solid rgba(235, 118, 99, 0.55)', color: '#eb7663' }
                      : { background: 'var(--rz-soft)', color: 'var(--rz-brand)' }}
                  >
                    {k.tag}
                  </span>
                </div>
              </button>
            ))}
          </div>

          <div
            className="rounded-[22px] p-4 sm:p-5 space-y-3"
            style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[14px] font-bold" style={{ color: 'var(--rz-ink)' }}>Sorotan Eksekutif &amp; Rekomendasi</h3>
                <p className="text-[11.5px]" style={{ color: 'var(--rz-ink-muted)' }}>Klik temuan untuk melihat konteks &amp; menuju modul override terkait.</p>
              </div>
              <span className="font-mono text-[10px] font-semibold px-2.5 py-1 rounded-full" style={{ background: 'var(--rz-soft)', color: 'var(--rz-brand)' }}>
                {summaryList.length} Temuan
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {summaryList.map((s, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => openDrawer({
                    type: `SOROTAN ${idx + 1}`,
                    title: 'Tindak Lanjut Temuan',
                    sub: s,
                    evidence: { Periode: data.monthKey, Outlet: venue === 'ALL' ? 'Semua Outlet' : venue },
                    targetTab: idx === 0 ? 'AUDIT' : idx === 1 ? 'LEAVE' : 'POINT',
                    targetLabel: idx === 0 ? 'Buka Audit Kehadiran' : idx === 1 ? 'Buka Izin & Cuti' : 'Buka Kelola Poin'
                  })}
                  className="text-left p-3.5 rounded-[14px] flex flex-col gap-1.5 cursor-pointer transition hover:opacity-90"
                  style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                >
                  <div className="flex items-center justify-between text-[10.5px] font-mono font-semibold" style={{ color: 'var(--rz-brand)' }}>
                    <span>PRIORITAS {idx + 1}</span>
                    <span>Override ›</span>
                  </div>
                  <div className="text-[12.5px] leading-relaxed font-medium" style={{ color: 'var(--rz-ink)' }}>
                    {s}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div
              className="lg:col-span-7 rounded-[22px] p-4 sm:p-5 space-y-3"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-[14px] font-bold" style={{ color: 'var(--rz-ink)' }}>Tren Keterlambatan Mingguan</h3>
                  <p className="text-[11.5px]" style={{ color: 'var(--rz-ink-muted)' }}>Klik batang minggu untuk membedah &amp; melakukan override.</p>
                </div>
                <span className="font-mono text-[10px] font-semibold px-2.5 py-1 rounded-full shrink-0" style={{ background: 'var(--rz-soft)', color: 'var(--rz-brand)' }}>
                  {data.wowBadge || 'Live'}
                </span>
              </div>
              <svg viewBox="0 0 540 185" className="w-full" style={{ overflow: 'visible' }}>
                {weeklyLate.map((w, i) => {
                  const cnt = Number(w.cnt) || 0;
                  const barW = 72;
                  const gap = 46;
                  const x = 44 + i * (barW + gap);
                  const h = Math.max(10, Math.round((cnt / maxWeeklyCnt) * 116));
                  return (
                    <g
                      key={w.label || i}
                      style={{ cursor: 'pointer' }}
                      onClick={() => openDrawer({
                        type: 'BREAKDOWN MINGGUAN',
                        title: w.label || `Minggu ${i + 1}`,
                        sub: `${cnt} kasus telat · ${w.mins || 0} total menit`,
                        evidence: { JumlahTelat: `${cnt}x`, TotalMenit: `${w.mins || 0} menit`, Bulan: data.monthKey },
                        targetTab: 'AUDIT',
                        targetLabel: 'Buka Review Keterlambatan'
                      })}
                    >
                      <rect
                        x={x}
                        y={148 - h}
                        width={barW}
                        height={h}
                        rx="10"
                        fill="var(--rz-brand)"
                        opacity={cnt === maxWeeklyCnt && cnt > 0 ? 0.95 : 0.65}
                      />
                      <text x={x + barW / 2} y={140 - h} textAnchor="middle" fill="var(--rz-ink)" fontSize="11" fontFamily="JetBrains Mono, monospace" fontWeight="700">
                        {cnt}x
                      </text>
                      <text x={x + barW / 2} y="168" textAnchor="middle" fill="var(--rz-ink-muted)" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
                        {w.label}
                      </text>
                    </g>
                  );
                })}
                <line x1="20" y1="148" x2="520" y2="148" stroke="var(--rz-border)" />
              </svg>
            </div>

            <div
              className="lg:col-span-5 rounded-[22px] p-4 sm:p-5 space-y-3"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <div>
                <h3 className="text-[14px] font-bold" style={{ color: 'var(--rz-ink)' }}>Perbandingan MoM &amp; Pola Izin</h3>
                <p className="text-[11.5px]" style={{ color: 'var(--rz-ink-muted)' }}>Klik baris untuk membuka audit / penyesuaian terkait.</p>
              </div>
              <div className="space-y-2">
                {momList.map((m, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => openDrawer({
                      type: 'PERBANDINGAN BULANAN',
                      title: m.title,
                      sub: `${m.prev} → ${m.cur}`,
                      evidence: { BulanLalu: m.prev, BulanIni: m.cur, Outlet: venue },
                      targetTab: 'AUDIT',
                      targetLabel: 'Buka Audit & Rekap'
                    })}
                    className="w-full px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-2 text-left text-[12px] cursor-pointer transition hover:opacity-90"
                    style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                  >
                    <span className="font-medium truncate" style={{ color: 'var(--rz-ink)' }}>{m.title}</span>
                    <span className="font-mono text-[11px] font-semibold shrink-0" style={{ color: 'var(--rz-brand)' }}>
                      {m.prev} → {m.cur}
                    </span>
                  </button>
                ))}
                {topReasons.slice(0, 3).map((rs, idx) => (
                  <button
                    key={`rs-${idx}`}
                    type="button"
                    onClick={() => openDrawer({
                      type: 'POLA ALASAN IZIN',
                      title: rs.label,
                      sub: `${rs.cnt}x pengajuan (${rs.pct}%)`,
                      evidence: { Alasan: rs.label, Frekuensi: `${rs.cnt}x`, Proporsi: `${rs.pct}%` },
                      targetTab: 'LEAVE',
                      targetLabel: 'Buka Izin & Cuti'
                    })}
                    className="w-full px-3.5 py-2.5 rounded-xl space-y-1.5 text-left cursor-pointer transition hover:opacity-90"
                    style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                  >
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="font-medium truncate" style={{ color: 'var(--rz-ink)' }}>{rs.label}</span>
                      <span className="font-mono text-[11px] font-semibold shrink-0" style={{ color: 'var(--rz-ink-muted)' }}>{rs.pct}% ({rs.cnt}x)</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--rz-soft)' }}>
                      <div className="h-full rounded-full" style={{ width: `${rs.pct}%`, background: 'var(--rz-brand)' }} />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div
              className="rounded-[22px] p-4 sm:p-5 space-y-3"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-[14px] font-bold" style={{ color: 'var(--rz-ink)' }}>Perlu Tindak Lanjut &amp; Evaluasi</h3>
                  <p className="text-[11.5px]" style={{ color: 'var(--rz-ink-muted)' }}>Klik baris untuk koreksi poin, hari kerja, atau buka audit staf.</p>
                </div>
                <span
                  className="font-mono text-[10px] font-semibold px-2.5 py-1 rounded-full shrink-0"
                  style={{ border: '1px solid rgba(235, 118, 99, 0.55)', color: '#eb7663' }}
                >
                  {topRisks.length} Staf
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <thead>
                    <tr className="font-mono text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--rz-ink-muted)', borderBottom: '1px solid var(--rz-border)' }}>
                      <th className="py-2 pr-2">Staf</th>
                      <th className="py-2 px-2">Temuan</th>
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
                        key={r.id || r.name || idx}
                        onClick={() => openDrawer({
                          type: 'OVERRIDE EVALUASI STAF',
                          title: r.name,
                          sub: `${r.division || '-'} · ${r.venue || venue}`,
                          staff: r,
                          defaultAction: 'DEDUCT_POINT',
                          defaultPoints: 2,
                          evidence: {
                            Telat: `${r.lateCount ?? 0}x (${r.lateMins ?? 0} mnt)`,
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
                          <div className="text-[11px]" style={{ color: 'var(--rz-ink-muted)' }}>{r.division || '-'}</div>
                        </td>
                        <td className="py-2.5 px-2 font-mono text-[11.5px]" style={{ color: 'var(--rz-ink-muted)' }}>
                          {r.lateCount ?? 0}x Telat ({r.lateMins ?? 0}m) · {r.alpa ?? 0} Alpa
                        </td>
                        <td className="py-2.5 pl-2 text-right">
                          <button
                            type="button"
                            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
                            style={{ background: 'transparent', border: '1px solid rgba(235, 118, 99, 0.55)', color: '#eb7663' }}
                          >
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
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <thead>
                    <tr className="font-mono text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--rz-ink-muted)', borderBottom: '1px solid var(--rz-border)' }}>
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
                        key={b.id || b.name || idx}
                        onClick={() => openDrawer({
                          type: 'OVERRIDE BONUS DISIPLIN',
                          title: b.name,
                          sub: `${b.division || '-'} · ${b.venue || venue}`,
                          staff: b,
                          defaultAction: 'ADD_POINT',
                          defaultPoints: 5,
                          evidence: {
                            OnTime: `${b.onTime ?? 0}x`,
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
                          <div className="text-[11px]" style={{ color: 'var(--rz-ink-muted)' }}>{b.division || '-'}</div>
                        </td>
                        <td className="py-2.5 px-2 font-mono text-[11.5px]" style={{ color: 'var(--rz-ink-muted)' }}>
                          {b.onTime ?? 0}x On-Time · {b.backup ?? 0}x Backup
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
                  {drawer.staff?.id || drawer.staff?.staff_id || drawer.staff?.uuid ? (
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
