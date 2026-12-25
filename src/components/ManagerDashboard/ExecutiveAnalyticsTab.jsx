import React, { useState, useEffect } from 'react';
import {
  TrendingUp,
  Download,
  Copy,
  RefreshCw,
  AlertTriangle,
  Award,
  ShieldAlert,
  Building2,
  Clock
} from 'lucide-react';
import { getExecutiveAnalytics } from '../../utils/api';
import { showToast } from '../Common/Toast';

export default function ExecutiveAnalyticsTab({ globalVenue = 'ALL' }) {
  const [month, setMonth] = useState(() => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date());
    return today.slice(0, 7);
  });
  const [venue, setVenue] = useState(globalVenue || 'ALL');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setVenue(globalVenue || 'ALL');
  }, [globalVenue]);

  const loadAnalytics = async () => {
    setLoading(true);
    try {
      const res = await getExecutiveAnalytics({ month, venue });
      setData(res);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, [month, venue]);

  useEffect(() => {
    const onMasterRefresh = () => loadAnalytics();
    window.addEventListener('app:master-refresh', onMasterRefresh);
    return () => window.removeEventListener('app:master-refresh', onMasterRefresh);
  }, [month, venue]);

  const handleCopyWhatsApp = async () => {
    if (!data) return;
    const lines = [
      `📊 *LAPORAN BULANAN STAFF PORTAL (${data.monthKey})*`,
      `Outlet: ${venue === 'ALL' ? 'Semua Outlet (JP & LuckyCat)' : venue}`,
      ``,
      `✨ *Ringkasan Utama:*`,
      ...(data.executiveSummary || []).map((s) => `• ${s}`),
      ``,
      `📈 *Tren Mingguan & Bulan Lalu vs Bulan Ini:*`,
      `• ${data.wowBadge}`,
      ...(data.momComparison || []).map((m) => `• ${m.title}: ${m.prev} ➔ ${m.cur}`),
      ``,
      `🏆 *Top 3 Kandidat Bonus:*`,
      ...(data.topBonusCandidates || []).map((b, i) => `${i + 1}. ${b.name} (${b.division}) — ${b.onTime}x On-Time, ${b.backup}x Backup OFF`),
      ``,
      `⚠️ *Perlu Pembinaan / Evaluasi:*`,
      ...(data.topEvalCandidates || []).map((e, i) => `${i + 1}. ${e.name} (${e.division}) — ${e.lateCount}x Telat (${e.lateMins}m), ${e.alpa}x Alpa`)
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      showToast('Ringkasan laporan siap paste ke WhatsApp Owner berhasil disalin!', 'success');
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
      ctx.fillStyle = '#0f131a';
      ctx.fillRect(0, 0, 1400, 900);

      // Header
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 26px Inter, system-ui, sans-serif';
      ctx.fillText(`EXECUTIVE ANALYTICS REPORT — ${data.monthKey}`, 40, 52);
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 14px Inter, system-ui, sans-serif';
      ctx.fillText(`Outlet: ${venue === 'ALL' ? 'Semua Outlet (JP Karaoke & LuckyCat)' : venue}   •   ${data.wowBadge}`, 40, 80);

      if (logoImg) {
        const lh = 46;
        const lw = Math.round(lh * (logoImg.width / Math.max(1, logoImg.height)));
        ctx.drawImage(logoImg, 1360 - lw, 28, lw, lh);
      }

      // 4 KPIs
      const kpis = [
        ['KEHADIRAN (VS ROSTER)', `${data.kpis?.attendancePct ?? 0}%`, '#34d399'],
        ['KETEPATAN WAKTU', `${data.kpis?.onTimePct ?? 0}%`, '#60a5fa'],
        ['IZIN / ALPA', `${data.kpis?.totalLeaveDays ?? 0} Hr (${data.kpis?.totalAlpa ?? 0} Alpa)`, '#fbbf24'],
        ['INSPEKSI QR TOILET', `${data.kpis?.toiletCount ?? 0}x`, '#2dd4bf']
      ];
      kpis.forEach((k, i) => {
        const x = 40 + i * 335;
        ctx.fillStyle = '#161b24';
        ctx.fillRect(x, 110, 315, 100);
        ctx.fillStyle = '#94a3b8';
        ctx.font = 'bold 12px Inter, system-ui, sans-serif';
        ctx.fillText(k[0], x + 20, 140);
        ctx.fillStyle = k[2];
        ctx.font = 'bold 30px Inter, system-ui, sans-serif';
        ctx.fillText(k[1], x + 20, 185);
      });

      // Left Panel: Week-over-Week & MoM Improvement
      ctx.fillStyle = '#161b24';
      ctx.fillRect(40, 235, 650, 310);
      ctx.fillStyle = '#34d399';
      ctx.font = 'bold 16px Inter, system-ui, sans-serif';
      ctx.fillText('BUKTI PERBAIKAN (WEEK-OVER-WEEK & MONTH-OVER-MONTH)', 60, 270);
      let y = 305;
      (data.momComparison || []).forEach((m) => {
        ctx.fillStyle = '#cbd5e1';
        ctx.font = 'bold 13px Inter, system-ui, sans-serif';
        ctx.fillText(`• ${m.title}: ${m.prev}  ➔  ${m.cur}`, 60, y);
        y += 32;
      });
      y += 10;
      ctx.fillStyle = '#93c5fd';
      ctx.font = 'bold 14px Inter, system-ui, sans-serif';
      ctx.fillText('Tren Telat 4 Minggu:', 60, y);
      y += 28;
      (data.weeklyLate || []).forEach((w, idx) => {
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '13px Inter, system-ui, sans-serif';
        ctx.fillText(`${w.label}: ${w.cnt}x (${w.mins} mnt)`, 60 + idx * 155, y);
      });

      // Right Panel: Top Risks & Top Bonus
      ctx.fillStyle = '#161b24';
      ctx.fillRect(710, 235, 650, 310);
      ctx.fillStyle = '#fb7185';
      ctx.font = 'bold 16px Inter, system-ui, sans-serif';
      ctx.fillText('TOP STAFF PERLU PEMBINAAN', 730, 270);
      let ry = 305;
      (data.topRisks || []).slice(0, 4).forEach((r, i) => {
        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 13px Inter, system-ui, sans-serif';
        ctx.fillText(`#${i + 1} ${r.name} (${r.division}) — ${r.lateCount}x Telat, ${r.alpa} Alpa`, 730, ry);
        ry += 28;
      });
      ry += 16;
      ctx.fillStyle = '#34d399';
      ctx.font = 'bold 16px Inter, system-ui, sans-serif';
      ctx.fillText('TOP 3 KANDIDAT BONUS', 730, ry);
      ry += 28;
      (data.topBonusCandidates || []).forEach((b, i) => {
        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 13px Inter, system-ui, sans-serif';
        ctx.fillText(`#${i + 1} ${b.name} (${b.division}) — ${b.onTime}x On-Time, ${b.backup}x Backup`, 730, ry);
        ry += 26;
      });

      // Bottom Panel: Summary & Top Reasons
      ctx.fillStyle = '#161b24';
      ctx.fillRect(40, 565, 1320, 295);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px Inter, system-ui, sans-serif';
      ctx.fillText('RINGKASAN EKSEKUTIF & POLA IZIN', 60, 600);
      let sy = 635;
      (data.executiveSummary || []).forEach((line) => {
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '14px Inter, system-ui, sans-serif';
        ctx.fillText(`• ${line}`, 60, sy);
        sy += 30;
      });
      sy += 12;
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 14px Inter, system-ui, sans-serif';
      ctx.fillText('Alasan Izin/Telat Terbanyak:', 60, sy);
      sy += 26;
      (data.topReasons || []).slice(0, 4).forEach((rs, idx) => {
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '13px Inter, system-ui, sans-serif';
        ctx.fillText(`${rs.label}: ${rs.pct}% (${rs.cnt}x)`, 60 + idx * 320, sy);
      });

      const a = document.createElement('a');
      a.download = `Executive_Analytics_${data.monthKey}_${venue}.png`;
      a.href = c.toDataURL('image/png');
      a.click();
      showToast('Infographic Report PNG berhasil didownload!', 'success');
    } catch (err) {
      showToast('Gagal membuat PNG report: ' + err.message, 'error');
    }
  };

  const maxRisk = Math.max(...(data?.topRisks || []).map((r) => r.riskScore), 1);
  const maxDay = Math.max(...(data?.daysDistribution || []).map((d) => d.n), 1);
  const maxLate = Math.max(...(data?.weeklyLate || []).map((w) => w.cnt), 1);

  return (
    <div className="space-y-4">
      <div
        className="rounded-3xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
        style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
      >
        <div>
          <span
            className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider"
            style={{ background: 'var(--rz-soft)', color: 'var(--rz-soft-fg)' }}
          >
            Khusus Operational Manager
          </span>
          <h2 className="text-base sm:text-lg font-bold mt-1.5" style={{ color: 'var(--rz-ink)' }}>
            Executive Analytics &amp; Laporan Bulanan
          </h2>
          <p className="text-xs" style={{ color: 'var(--rz-ink-muted)' }}>
            Data real-time untuk evaluasi tim, pola izin, dan ringkasan kinerja ke Owner.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-full px-3.5 py-2 text-xs font-semibold"
            style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
          />
          <button
            onClick={handleCopyWhatsApp}
            disabled={!data}
            className="px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition hover:opacity-90 disabled:opacity-50"
            style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
          >
            <Copy className="w-3.5 h-3.5" style={{ color: 'var(--rz-brand)' }} />
            <span>Copy WA Owner</span>
          </button>
          <button
            onClick={handleDownloadPng}
            disabled={!data}
            className="rz-btn-primary px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export PNG</span>
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div
          className="rounded-3xl p-10 text-center text-xs"
          style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink-muted)' }}
        >
          Menghitung analitik bulanan dari data live…
        </div>
      ) : data && (
        <>
          <div
            className="rounded-3xl p-4 space-y-2.5"
            style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
          >
            <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--rz-brand)' }}>
              Ringkasan Otomatis
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs font-medium" style={{ color: 'var(--rz-ink)' }}>
              {(data.executiveSummary || []).map((s, idx) => (
                <div
                  key={idx}
                  className="rounded-2xl px-3.5 py-2.5 leading-relaxed"
                  style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                >
                  {s}
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl p-4" style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}>
              <div className="text-[11px] font-semibold" style={{ color: 'var(--rz-ink-muted)' }}>Kehadiran (vs Roster)</div>
              <div className="text-2xl font-bold tabular-nums mt-1" style={{ color: 'var(--rz-ok-fg)' }}>{data.kpis.attendancePct}%</div>
            </div>
            <div className="rounded-2xl p-4" style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}>
              <div className="text-[11px] font-semibold" style={{ color: 'var(--rz-ink-muted)' }}>Ketepatan Waktu</div>
              <div className="text-2xl font-bold tabular-nums mt-1" style={{ color: 'var(--rz-brand)' }}>{data.kpis.onTimePct}%</div>
              <div className="text-[11px] tabular-nums mt-0.5" style={{ color: 'var(--rz-ink-muted)' }}>
                {data.kpis.onTimeDiff >= 0 ? `+${data.kpis.onTimeDiff}%` : `${data.kpis.onTimeDiff}%`} vs {data.prevKey}
              </div>
            </div>
            <div className="rounded-2xl p-4" style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}>
              <div className="text-[11px] font-semibold" style={{ color: 'var(--rz-ink-muted)' }}>Total Izin &amp; Alpa</div>
              <div className="text-2xl font-bold tabular-nums mt-1" style={{ color: 'var(--rz-ink)' }}>{data.kpis.totalLeaveDays} Hr</div>
              <div className="text-[11px] tabular-nums mt-0.5" style={{ color: 'var(--rz-coral-fg)' }}>{data.kpis.totalAlpa} Alpa (Roster)</div>
            </div>
            <div className="rounded-2xl p-4" style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}>
              <div className="text-[11px] font-semibold" style={{ color: 'var(--rz-ink-muted)' }}>Inspeksi QR Toilet</div>
              <div className="text-2xl font-bold tabular-nums mt-1" style={{ color: 'var(--rz-brand)' }}>{data.kpis.toiletCount}x</div>
            </div>
          </div>

          <div
            className="rounded-3xl p-4 sm:p-5 space-y-4"
            style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--rz-brand)' }}>
                  Perbandingan Mingguan &amp; Bulanan
                </div>
                <h3 className="text-sm sm:text-base font-bold mt-0.5" style={{ color: 'var(--rz-ink)' }}>
                  Tren Keterlambatan 4 Minggu &amp; Bulan Lalu vs Bulan Ini
                </h3>
              </div>
              <span
                className="px-3 py-1 rounded-full text-xs font-semibold"
                style={{ background: 'var(--rz-ok-bg)', color: 'var(--rz-ok-fg)' }}
              >
                {data.wowBadge}
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div
                className="rounded-2xl p-4 space-y-2"
                style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold flex items-center gap-1.5" style={{ color: 'var(--rz-ink)' }}>
                    <Clock className="w-3.5 h-3.5" style={{ color: 'var(--rz-brand)' }} />
                    Tren Keterlambatan 4 Minggu
                  </span>
                  <span className="text-[10.5px]" style={{ color: 'var(--rz-ink-muted)' }}>Makin rendah makin baik</span>
                </div>
                <div className="h-44 flex items-end justify-between gap-3 pt-4 px-2">
                  {(data.weeklyLate || []).map((w, idx) => {
                    const h = Math.max(8, Math.round((w.cnt / maxLate) * 105));
                    return (
                      <div key={idx} className="flex-1 flex flex-col items-center justify-end gap-1">
                        <span
                          className="text-[11px] font-semibold tabular-nums"
                          style={{ color: w.best ? 'var(--rz-ok-fg)' : 'var(--rz-ink-muted)' }}
                        >
                          {w.cnt}x ({w.mins}m)
                        </span>
                        <div
                          className="w-full max-w-[44px] rounded-t-lg transition-all"
                          style={{
                            height: `${h}px`,
                            background: w.best ? 'var(--rz-ok-fg)' : 'var(--rz-brand)',
                            opacity: w.best ? 0.9 : 0.72
                          }}
                        />
                        <span className="text-[10.5px] font-medium" style={{ color: w.best ? 'var(--rz-ok-fg)' : 'var(--rz-ink-muted)' }}>
                          {w.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                {(data.momComparison || []).map((m, i) => (
                  <div
                    key={i}
                    className="rounded-2xl p-3 flex items-center justify-between gap-2"
                    style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                  >
                    <div>
                      <div className="text-xs font-semibold" style={{ color: 'var(--rz-ink)' }}>{m.title}</div>
                      <div className="text-[11px] mt-0.5 tabular-nums" style={{ color: 'var(--rz-ink-muted)' }}>
                        {data.prevKey}: {m.prev} → <strong style={{ color: 'var(--rz-ink)' }}>{m.cur}</strong>
                      </div>
                    </div>
                    <span
                      className="px-2.5 py-1 rounded-full text-[10.5px] font-semibold shrink-0"
                      style={m.improved
                        ? { background: 'var(--rz-ok-bg)', color: 'var(--rz-ok-fg)' }
                        : { background: 'var(--rz-soft)', color: 'var(--rz-soft-fg)' }}
                    >
                      {m.improved ? 'Membaik' : 'Perlu Cek'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div
              className="rounded-3xl p-4 sm:p-5 space-y-3"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <h3 className="text-sm font-bold flex items-center gap-2" style={{ color: 'var(--rz-ink)' }}>
                <ShieldAlert className="w-4 h-4" style={{ color: 'var(--rz-coral-fg)' }} />
                Staff Perlu Perhatian Disiplin
              </h3>
              {data.topRisks.length === 0 ? (
                <div className="text-xs py-4" style={{ color: 'var(--rz-ok-fg)' }}>
                  Tidak ada pelanggaran atau keterlambatan signifikan bulan ini.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {data.topRisks.map((r, i) => (
                    <div
                      key={r.staffId}
                      className="rounded-2xl p-3 space-y-1.5"
                      style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold" style={{ color: 'var(--rz-ink)' }}>#{i + 1} {r.name} ({r.division})</span>
                        <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--rz-coral-fg)' }}>
                          Skor {r.riskScore}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--rz-surface)' }}>
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${Math.round((r.riskScore / maxRisk) * 100)}%`, background: 'var(--rz-coral-fg)' }}
                        />
                      </div>
                      <div className="text-[11px] tabular-nums" style={{ color: 'var(--rz-ink-muted)' }}>
                        {r.lateCount}x Telat ({r.lateMins} mnt) · {r.alpa}x Alpa · Poin Negatif: {r.negPts}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div
              className="rounded-3xl p-4 sm:p-5 space-y-3"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <h3 className="text-sm font-bold flex items-center gap-2" style={{ color: 'var(--rz-ink)' }}>
                <TrendingUp className="w-4 h-4" style={{ color: 'var(--rz-brand)' }} />
                Hari Paling Sering Izin &amp; Alpa
              </h3>
              <div className="h-48 flex items-end justify-between gap-2 pt-4 px-2">
                {(data.daysDistribution || []).map((x) => {
                  const h = Math.max(6, Math.round((x.n / maxDay) * 124));
                  return (
                    <div key={x.d} className="flex-1 flex flex-col items-center justify-end gap-1.5">
                      <span
                        className="text-xs font-semibold tabular-nums"
                        style={{ color: x.peak ? 'var(--rz-coral-fg)' : 'var(--rz-ink-muted)' }}
                      >
                        {x.n}x
                      </span>
                      <div
                        className="w-full max-w-[36px] rounded-t-lg transition-all"
                        style={{
                          height: `${h}px`,
                          background: x.peak ? 'var(--rz-coral-fg)' : 'var(--rz-brand)',
                          opacity: x.peak ? 0.92 : 0.65
                        }}
                      />
                      <span
                        className="text-[11px] font-medium"
                        style={{ color: x.peak ? 'var(--rz-coral-fg)' : 'var(--rz-ink-muted)' }}
                      >
                        {x.d}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div
              className="rounded-3xl p-4 sm:p-5 space-y-3"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <h3 className="text-sm font-bold" style={{ color: 'var(--rz-ink)' }}>
                Alasan Izin &amp; Telat Paling Sering
              </h3>
              {data.topReasons.length === 0 ? (
                <div className="text-xs py-4" style={{ color: 'var(--rz-ink-muted)' }}>
                  Belum ada catatan alasan izin/telat pada bulan ini.
                </div>
              ) : (
                <div className="space-y-3">
                  {data.topReasons.map((r) => (
                    <div key={r.label} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium" style={{ color: 'var(--rz-ink)' }}>{r.label}</span>
                        <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--rz-ink-muted)' }}>
                          {r.pct}% ({r.cnt}x)
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--rz-surface-muted)' }}>
                        <div className="h-full rounded-full" style={{ width: `${r.pct}%`, background: 'var(--rz-brand)' }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div
              className="rounded-3xl p-4 sm:p-5 space-y-3"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <h3 className="text-sm font-bold flex items-center gap-2" style={{ color: 'var(--rz-ink)' }}>
                <Award className="w-4 h-4" style={{ color: 'var(--rz-brand)' }} />
                Kepatuhan per Divisi &amp; Staff Teladan
              </h3>
              <div className="space-y-2.5">
                {(data.divisions || []).map((dv) => (
                  <div
                    key={dv.div}
                    className="rounded-2xl p-3 space-y-1.5"
                    style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold" style={{ color: 'var(--rz-ink)' }}>{dv.div}</span>
                      <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--rz-ok-fg)' }}>
                        {dv.pct}% On-Time
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--rz-surface)' }}>
                      <div className="h-full rounded-full" style={{ width: `${dv.pct}%`, background: 'var(--rz-ok-fg)' }} />
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--rz-ink-muted)' }}>
                      Teladan: {dv.hero}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div
              className="rounded-3xl p-4 space-y-3"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <h3 className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--rz-ok-fg)' }}>
                Top 3 Kandidat Bonus
              </h3>
              <div className="space-y-1.5 text-xs">
                {(data.topBonusCandidates || []).map((b, i) => (
                  <div
                    key={b.staffId}
                    className="rounded-xl px-3 py-2 flex justify-between gap-2"
                    style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                  >
                    <span className="font-semibold truncate" style={{ color: 'var(--rz-ink)' }}>#{i + 1} {b.name}</span>
                    <span className="tabular-nums shrink-0" style={{ color: 'var(--rz-ok-fg)' }}>
                      {b.onTime}x On-Time · {b.backup}x Backup
                    </span>
                  </div>
                ))}
              </div>

              <h3 className="text-[11px] font-bold uppercase tracking-wider pt-2" style={{ color: 'var(--rz-coral-fg)' }}>
                Top 3 Kandidat Evaluasi
              </h3>
              <div className="space-y-1.5 text-xs">
                {(data.topEvalCandidates || []).length === 0 ? (
                  <div style={{ color: 'var(--rz-ink-muted)' }}>Tidak ada kandidat evaluasi.</div>
                ) : data.topEvalCandidates.map((e, i) => (
                  <div
                    key={e.staffId}
                    className="rounded-xl px-3 py-2 flex justify-between gap-2"
                    style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                  >
                    <span className="font-semibold truncate" style={{ color: 'var(--rz-ink)' }}>#{i + 1} {e.name}</span>
                    <span className="tabular-nums shrink-0" style={{ color: 'var(--rz-coral-fg)' }}>
                      {e.lateCount}x Telat · {e.alpa} Alpa
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div
              className="rounded-3xl p-4 space-y-2.5"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <h3 className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--rz-brand)' }}>
                <AlertTriangle className="w-3.5 h-3.5" />
                Smart Red-Flag Detector
              </h3>
              {(data.redFlags || []).length === 0 ? (
                <div className="text-xs" style={{ color: 'var(--rz-ink-muted)' }}>
                  Tidak ada pola berulang yang perlu ditinjau bulan ini.
                </div>
              ) : (
                <div className="space-y-2">
                  {data.redFlags.map((rf, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl px-3 py-2.5 text-xs font-medium flex items-start gap-2.5"
                      style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
                    >
                      <span className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: 'var(--rz-coral-fg)' }} />
                      <span>{rf.title}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div
              className="rounded-3xl p-4 space-y-3"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <h3 className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--rz-brand)' }}>
                <Building2 className="w-3.5 h-3.5" />
                Kestabilan Lantai (Lt 1 vs Lt 3)
              </h3>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl p-3" style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}>
                  <div className="font-medium" style={{ color: 'var(--rz-ink-muted)' }}>Lantai 1</div>
                  <div className="font-bold text-sm tabular-nums mt-0.5" style={{ color: 'var(--rz-ink)' }}>{data.floorStats?.lt1Sched ?? 0} Shift</div>
                  <div className="text-[11px] tabular-nums" style={{ color: 'var(--rz-brand)' }}>{data.floorStats?.lt1Swap ?? 0}x Tukar Shift</div>
                </div>
                <div className="rounded-xl p-3" style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}>
                  <div className="font-medium" style={{ color: 'var(--rz-ink-muted)' }}>Lantai 3</div>
                  <div className="font-bold text-sm tabular-nums mt-0.5" style={{ color: 'var(--rz-ink)' }}>{data.floorStats?.lt3Sched ?? 0} Shift</div>
                  <div className="text-[11px] tabular-nums" style={{ color: 'var(--rz-brand)' }}>{data.floorStats?.lt3Swap ?? 0}x Tukar Shift</div>
                </div>
              </div>

              <h3 className="text-[11px] font-bold uppercase tracking-wider pt-1" style={{ color: 'var(--rz-ink-muted)' }}>
                Jam Lembur per Divisi
              </h3>
              {(data.overtimeByDivision || []).length === 0 ? (
                <div className="text-xs" style={{ color: 'var(--rz-ink-muted)' }}>Belum ada lembur tercatat bulan ini.</div>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {data.overtimeByDivision.map((ot) => (
                    <div
                      key={ot.div}
                      className="flex justify-between px-3 py-2 rounded-xl"
                      style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                    >
                      <span className="font-medium" style={{ color: 'var(--rz-ink)' }}>{ot.div}</span>
                      <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--rz-brand)' }}>{ot.hours} Jam</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
