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

export default function ExecutiveAnalyticsTab() {
  const [month, setMonth] = useState(() => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date());
    return today.slice(0, 7);
  });
  const [venue, setVenue] = useState('ALL');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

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
      {/* Top Controls */}
      <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-blue-500/20 text-blue-300 border border-blue-500/30">
            🔒 KHUSUS OPERATIONAL MANAGER
          </span>
          <h2 className="text-base sm:text-lg font-black text-white mt-1">
            Executive Analytics &amp; Laporan Bulanan Manajemen
          </h2>
          <p className="text-xs text-slate-400">
            Data real-time untuk evaluasi tim, pola izin, dan bukti peningkatan kinerja ke Owner.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white"
          />
          <select
            value={venue}
            onChange={(e) => setVenue(e.target.value)}
            className="bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white"
          >
            <option value="ALL">Semua Outlet</option>
            <option value="LuckyCat">LuckyCat</option>
            <option value="JP Karaoke">JP Karaoke</option>
          </select>
          <button
            onClick={loadAnalytics}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            title="Refresh Analytics"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={handleCopyWhatsApp}
            disabled={!data}
            className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copy WA Owner</span>
          </button>
          <button
            onClick={handleDownloadPng}
            disabled={!data}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export PNG</span>
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-10 text-center text-xs text-slate-400">
          Menghitung analitik bulanan dari data live...
        </div>
      ) : data && (
        <>
          {/* Executive Summary Banner */}
          <div className="bg-gradient-to-r from-blue-950/70 via-[#161b24] to-emerald-950/50 border border-blue-500/30 rounded-3xl p-4 space-y-2">
            <div className="text-[11px] font-black uppercase tracking-wider text-blue-300">✨ Kesimpulan Otomatis Sistem</div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs font-bold text-slate-200">
              {(data.executiveSummary || []).map((s, idx) => (
                <div key={idx} className="bg-[#11151d]/80 border border-slate-800 rounded-2xl px-3 py-2">{s}</div>
              ))}
            </div>
          </div>

          {/* 4 KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-[#161b24] border border-emerald-500/30 rounded-2xl p-4">
              <div className="text-[10px] font-black text-slate-400 uppercase">Kehadiran (vs Roster)</div>
              <div className="text-2xl font-black text-emerald-400 mt-1">{data.kpis.attendancePct}%</div>
            </div>
            <div className="bg-[#161b24] border border-blue-500/30 rounded-2xl p-4">
              <div className="text-[10px] font-black text-slate-400 uppercase">Ketepatan Waktu</div>
              <div className="text-2xl font-black text-blue-400 mt-1">{data.kpis.onTimePct}%</div>
              <div className="text-[11px] text-slate-400 font-bold">{data.kpis.onTimeDiff >= 0 ? `+${data.kpis.onTimeDiff}%` : `${data.kpis.onTimeDiff}%`} vs {data.prevKey}</div>
            </div>
            <div className="bg-[#161b24] border border-amber-500/30 rounded-2xl p-4">
              <div className="text-[10px] font-black text-slate-400 uppercase">Total Izin &amp; Alpa</div>
              <div className="text-2xl font-black text-amber-400 mt-1">{data.kpis.totalLeaveDays} Hr</div>
              <div className="text-[11px] text-rose-300 font-bold">{data.kpis.totalAlpa} Alpa (Roster)</div>
            </div>
            <div className="bg-[#161b24] border border-teal-500/30 rounded-2xl p-4">
              <div className="text-[10px] font-black text-slate-400 uppercase">Inspeksi QR Toilet</div>
              <div className="text-2xl font-black text-teal-400 mt-1">{data.kpis.toiletCount}x</div>
            </div>
          </div>

          {/* Owner Proof Section: Week-over-Week & Month-over-Month */}
          <div className="bg-[#161b24] border border-emerald-500/30 rounded-3xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  📈 BUKTI PERBAIKAN UNTUK OWNER (IMPROVEMENT BY DATA)
                </span>
                <h3 className="text-sm sm:text-base font-black text-white mt-1">
                  Tren Keterlambatan Mingguan &amp; Perbandingan Bulan Lalu vs Bulan Ini
                </h3>
              </div>
              <span className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-black">{data.wowBadge}</span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-[#11151d] border border-slate-800 rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-white">⏱️ Tren Keterlambatan 4 Minggu Terakhir</span>
                  <span className="text-[10px] text-emerald-300 font-bold">Makin Rendah = Makin Baik</span>
                </div>
                <div className="h-44 flex items-end justify-between gap-3 pt-4 px-2">
                  {(data.weeklyLate || []).map((w, idx) => {
                    const h = Math.max(8, Math.round((w.cnt / maxLate) * 105));
                    return (
                      <div key={idx} className="flex-1 flex flex-col items-center justify-end gap-1">
                        <span className={`text-[11px] font-black ${w.best ? 'text-emerald-400' : 'text-slate-300'}`}>
                          {w.cnt}x ({w.mins}m)
                        </span>
                        <div
                          className={`w-full max-w-[46px] rounded-t-xl ${
                            w.best ? 'bg-gradient-to-t from-emerald-600 to-teal-400' : 'bg-rose-500/65'
                          }`}
                          style={{ height: `${h}px` }}
                        />
                        <span className={`text-[10px] font-black ${w.best ? 'text-emerald-300' : 'text-slate-400'}`}>{w.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                {(data.momComparison || []).map((m, i) => (
                  <div key={i} className="bg-[#11151d] border border-slate-800 rounded-2xl p-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-black text-white">{m.title}</div>
                      <div className="text-[11px] text-slate-400 font-bold mt-0.5">
                        Bulan Lalu ({data.prevKey}): <span className="text-slate-300">{m.prev}</span> ➔ Bulan Ini: <span className="text-emerald-300 font-black">{m.cur}</span>
                      </div>
                    </div>
                    <span className={`px-2.5 py-1 rounded-xl text-[10px] font-black shrink-0 ${
                      m.improved ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    }`}>
                      {m.improved ? 'Membaik' : 'Perlu Perhatian'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 2x2 Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Risk Staff */}
            <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-4 sm:p-5 space-y-3">
              <h3 className="text-sm font-black text-white">🚨 Staff Paling Kurang Mengikuti Peraturan</h3>
              {data.topRisks.length === 0 ? (
                <div className="text-xs text-emerald-300 py-4">🎉 Tidak ada pelanggaran/keterlambatan signifikan bulan ini!</div>
              ) : (
                <div className="space-y-2.5">
                  {data.topRisks.map((r, i) => (
                    <div key={r.staffId} className="bg-[#11151d] border border-slate-800 rounded-2xl p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-black text-white">#{i + 1} {r.name} ({r.division})</span>
                        <span className="font-mono font-black text-rose-400">Skor {r.riskScore}</span>
                      </div>
                      <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                        <div className="h-full bg-gradient-to-r from-amber-500 to-rose-500 rounded-full" style={{ width: `${Math.round((r.riskScore / maxRisk) * 100)}%` }} />
                      </div>
                      <div className="text-[10px] text-slate-400 font-bold">
                        {r.lateCount}x Telat ({r.lateMins} mnt) • {r.alpa}x Alpa • Poin Negatif: {r.negPts}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Day of Week */}
            <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-4 sm:p-5 space-y-3">
              <h3 className="text-sm font-black text-white">📅 Hari Paling Sering Izin &amp; Alpa</h3>
              <div className="h-48 flex items-end justify-between gap-2 pt-4 px-2">
                {(data.daysDistribution || []).map((x) => {
                  const h = Math.max(6, Math.round((x.n / maxDay) * 120));
                  return (
                    <div key={x.d} className="flex-1 flex flex-col items-center justify-end gap-1.5">
                      <span className={`text-xs font-black ${x.peak ? 'text-rose-400' : 'text-slate-300'}`}>{x.n}x</span>
                      <div
                        className={`w-full max-w-[38px] rounded-t-xl ${x.peak ? 'bg-gradient-to-t from-rose-600 to-amber-400' : 'bg-blue-600/70'}`}
                        style={{ height: `${h}px` }}
                      />
                      <span className={`text-[11px] font-black ${x.peak ? 'text-rose-300' : 'text-slate-400'}`}>{x.d}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Top Reasons */}
            <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-4 sm:p-5 space-y-3">
              <h3 className="text-sm font-black text-white">💬 Alasan Izin &amp; Telat Paling Sering</h3>
              {data.topReasons.length === 0 ? (
                <div className="text-xs text-slate-400 py-4">Belum ada catatan alasan izin/telat pada bulan ini.</div>
              ) : (
                <div className="space-y-2.5">
                  {data.topReasons.map((r) => (
                    <div key={r.label} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-200">{r.label}</span>
                        <span className="font-mono font-black text-white">{r.pct}% ({r.cnt}x)</span>
                      </div>
                      <div className="w-full h-2.5 bg-[#11151d] border border-slate-800 rounded-full overflow-hidden">
                        <div className="h-full bg-sky-400 rounded-full" style={{ width: `${r.pct}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Division Compliance */}
            <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-4 sm:p-5 space-y-3">
              <h3 className="text-sm font-black text-white">🏆 Kepatuhan per Divisi &amp; Staff Teladan</h3>
              <div className="space-y-2.5">
                {(data.divisions || []).map((dv) => (
                  <div key={dv.div} className="bg-[#11151d] border border-slate-800 rounded-2xl p-2.5 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-black text-white">{dv.div}</span>
                      <span className="font-mono font-black text-emerald-400">{dv.pct}% On-Time</span>
                    </div>
                    <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${dv.pct}%` }} />
                    </div>
                    <div className="text-[10px] text-emerald-300/90 font-bold">⭐ {dv.hero}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 3-Column Extra Insights: Bonus vs Evaluasi, Red Flags, Floor & Overtime */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Top 3 Bonus vs Eval */}
            <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-4 space-y-3">
              <h3 className="text-xs font-black uppercase text-emerald-300">🏆 Top 3 Kandidat Bonus</h3>
              <div className="space-y-1.5 text-xs">
                {(data.topBonusCandidates || []).map((b, i) => (
                  <div key={b.staffId} className="bg-[#11151d] border border-slate-800 rounded-xl p-2 flex justify-between">
                    <span className="font-black text-white">#{i + 1} {b.name}</span>
                    <span className="text-emerald-300 font-bold">{b.onTime}x On-Time • {b.backup}x Backup</span>
                  </div>
                ))}
              </div>
              <h3 className="text-xs font-black uppercase text-rose-300 pt-2">⚠️ Top 3 Kandidat Evaluasi</h3>
              <div className="space-y-1.5 text-xs">
                {(data.topEvalCandidates || []).length === 0 ? (
                  <div className="text-slate-400">Tidak ada kandidat evaluasi.</div>
                ) : data.topEvalCandidates.map((e, i) => (
                  <div key={e.staffId} className="bg-[#11151d] border border-slate-800 rounded-xl p-2 flex justify-between">
                    <span className="font-black text-white">#{i + 1} {e.name}</span>
                    <span className="text-rose-300 font-bold">{e.lateCount}x Telat • {e.alpa} Alpa</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Smart Red Flags */}
            <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-4 space-y-2.5">
              <h3 className="text-xs font-black uppercase text-amber-300">🔍 Smart Red-Flag Detector</h3>
              {(data.redFlags || []).length === 0 ? (
                <div className="text-xs text-slate-400">Tidak ada pola mencurigakan berulang bulan ini.</div>
              ) : (
                <div className="space-y-2">
                  {data.redFlags.map((rf, idx) => (
                    <div key={idx} className="bg-amber-950/25 border border-amber-500/30 rounded-xl p-2.5 text-xs text-amber-200 font-bold">
                      ⚠️ {rf.title}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Floor Stability & Overtime by Division */}
            <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-4 space-y-3">
              <h3 className="text-xs font-black uppercase text-blue-300">🏢 Kestabilan Lantai (Lt 1 vs Lt 3)</h3>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="bg-[#11151d] border border-slate-800 rounded-xl p-2.5">
                  <div className="text-slate-400 font-bold">Lantai 1</div>
                  <div className="text-white font-black mt-0.5">{data.floorStats?.lt1Sched ?? 0} Shift</div>
                  <div className="text-[10px] text-amber-300">{data.floorStats?.lt1Swap ?? 0}x Tukar Shift</div>
                </div>
                <div className="bg-[#11151d] border border-slate-800 rounded-xl p-2.5">
                  <div className="text-slate-400 font-bold">Lantai 3</div>
                  <div className="text-white font-black mt-0.5">{data.floorStats?.lt3Sched ?? 0} Shift</div>
                  <div className="text-[10px] text-amber-300">{data.floorStats?.lt3Swap ?? 0}x Tukar Shift</div>
                </div>
              </div>
              <h3 className="text-xs font-black uppercase text-violet-300 pt-1">⏱️ Jam Lembur per Divisi</h3>
              {(data.overtimeByDivision || []).length === 0 ? (
                <div className="text-xs text-slate-400">Belum ada lembur tercatat bulan ini.</div>
              ) : (
                <div className="space-y-1 text-xs">
                  {data.overtimeByDivision.map((ot) => (
                    <div key={ot.div} className="flex justify-between bg-[#11151d] px-3 py-1.5 rounded-xl border border-slate-800">
                      <span className="font-bold text-slate-200">{ot.div}</span>
                      <span className="font-mono font-black text-violet-300">{ot.hours} Jam</span>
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
