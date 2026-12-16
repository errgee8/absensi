import React, { useState, useEffect } from 'react';
import {
  Building2,
  Sparkles,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  User,
  Camera,
  ShieldCheck,
  Eye,
  X,
  BellRing,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Image as ImageIcon,
  QrCode,
  Download,
  Printer
} from 'lucide-react';
import QRCode from 'qrcode';
import { getToiletLocations, getRecentToiletInspections } from '../../utils/toiletService';
import ZoomableImage from '../Common/ZoomableImage';
import { showToast } from '../Common/Toast';

export default function ToiletInspectionTab({ isReadOnly = false }) {
  const getUniqueInspectionPhotos = (ins) => {
    if (!ins) return [];
    const urls = new Set();
    if (ins.photo_url) urls.add(ins.photo_url);
    (ins.task_results || []).forEach((t) => {
      if (t?.photo_url) urls.add(t.photo_url);
    });
    return Array.from(urls);
  };
  const [locations, setLocations] = useState([]);
  const [inspections, setInspections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedInspection, setSelectedInspection] = useState(null);
  const [selectedTaskIndex, setSelectedTaskIndex] = useState(0);
  const [fullscreenPhoto, setFullscreenPhoto] = useState(null);
  const [currentTime, setCurrentTime] = useState(Date.now());
  const [qrModalData, setQrModalData] = useState(null);

  const handleGenerateQr = async (loc) => {
    const token = loc?.qr_token || loc?.id || '';
    if (!token) return;
    const qrPayloadUrl = `${window.location.origin}/?toilet=${encodeURIComponent(token)}`;
    try {
      const qrDataUrl = await QRCode.toDataURL(qrPayloadUrl, {
        width: 520,
        margin: 2,
        errorCorrectionLevel: 'H',
        color: { dark: '#0f172a', light: '#ffffff' }
      });

      // Compose a clean labeled sticker PNG on canvas so download/print includes venue & toilet name
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 800;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Top header bar
        ctx.fillStyle = loc.gender === 'female' ? '#be185d' : '#1d4ed8';
        ctx.fillRect(0, 0, canvas.width, 120);

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.font = 'bold 24px sans-serif';
        ctx.fillText(String(loc.building || 'LUCKYCAT / JP').toUpperCase(), canvas.width / 2, 48);
        ctx.font = 'bold 34px sans-serif';
        ctx.fillText(String(loc.name || 'TOILET').toUpperCase(), canvas.width / 2, 92);

        // Floor subtitle
        ctx.fillStyle = '#334155';
        ctx.font = 'bold 22px sans-serif';
        ctx.fillText(`INSPEKSI TOILET • ${String(loc.floor || '').toUpperCase()}`, canvas.width / 2, 162);

        // Draw QR image
        const img = new Image();
        await new Promise((resolve) => {
          img.onload = resolve;
          img.onerror = resolve;
          img.src = qrDataUrl;
        });
        ctx.drawImage(img, 80, 190, 480, 480);

        // Token footer
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 26px monospace';
        ctx.fillText(token, canvas.width / 2, 720);

        ctx.fillStyle = '#64748b';
        ctx.font = '18px sans-serif';
        ctx.fillText('Scan QR ini melalui Aplikasi Absensi (Menu Cek Restroom)', canvas.width / 2, 762);

        setQrModalData({
          loc,
          token,
          stickerUrl: canvas.toDataURL('image/png')
        });
      } else {
        setQrModalData({ loc, token, stickerUrl: qrDataUrl });
      }
    } catch (err) {
      console.error('Failed to generate QR:', err);
    }
  };

  const handleDownloadQr = () => {
    if (!qrModalData?.stickerUrl) return;
    const a = document.createElement('a');
    a.href = qrModalData.stickerUrl;
    a.download = `QR_${qrModalData.token || 'TOILET'}.png`;
    a.click();
  };

  const handlePrintQr = () => {
    if (!qrModalData?.stickerUrl) return;
    const w = window.open('', '_blank', 'width=600,height=800');
    if (!w) return;
    w.document.write(`
      <html>
        <head><title>Print QR - ${qrModalData.loc?.name || ''}</title></head>
        <body style="margin:0;display:flex;justify-content:center;align-items:center;min-height:100vh;background:#fff;">
          <img src="${qrModalData.stickerUrl}" style="max-width:460px;width:100%;height:auto;border:2px solid #cbd5e1;border-radius:16px;" onload="window.print();" />
        </body>
      </html>
    `);
    w.document.close();
  };
  const [targetIntervalMinutes, setTargetIntervalMinutes] = useState(() => {
    try {
      const saved = localStorage.getItem('toilet_target_interval_minutes');
      return saved ? Number(saved) : 120; // Standar inspeksi toilet default: tiap 120 menit (2 jam)
    } catch (_) {
      return 120;
    }
  });

  const handleIntervalChange = (val) => {
    const num = Number(val);
    setTargetIntervalMinutes(num);
    try {
      localStorage.setItem('toilet_target_interval_minutes', String(num));
    } catch (_) {}
  };

  const handleOpenInspection = (ins, initialTaskIdx = 0) => {
    setSelectedInspection(ins);
    setSelectedTaskIndex(initialTaskIdx);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [locs, feeds] = await Promise.all([
        getToiletLocations(),
        getRecentToiletInspections(25)
      ]);
      setLocations(locs);
      setInspections(feeds);
      setCurrentTime(Date.now());
    } catch (err) {
      console.error('Failed to load toilet inspection data:', err);
      showToast(err?.message || 'Gagal memuat data inspeksi toilet. Klik Muat Ulang untuk mencoba lagi.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // Live ticker every 30 seconds to update overdue timer automatically
    const timer = setInterval(() => {
      setCurrentTime(Date.now());
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  const formatTimeAgo = (dateStr) => {
    if (!dateStr) return 'Belum pernah diinspeksi';
    const diffMs = currentTime - new Date(dateStr).getTime();
    const diffMins = Math.floor(diffMs / (1000 * 60));
    if (diffMins < 1) return 'Baru saja';
    if (diffMins < 60) return `${diffMins} menit lalu`;
    const diffHours = Math.floor(diffMins / 60);
    const remMins = diffMins % 60;
    if (diffHours < 24) {
      return remMins > 0 ? `${diffHours} jam ${remMins} mnt lalu` : `${diffHours} jam lalu`;
    }
    return new Date(dateStr).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  };

  // Helper to determine exact overdue status and formatted duration
  const getLocationStatus = (loc) => {
    if (!loc.last_inspected_at) {
      return {
        statusType: 'NEVER',
        badgeLabel: 'Belum Diperiksa',
        badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
        dotClass: 'bg-slate-500',
        cardClass: 'bg-slate-50 border-2 border-slate-300',
        isOverdue: false,
        overdueFormatted: null,
        elapsedFormatted: '-'
      };
    }

    const lastTime = new Date(loc.last_inspected_at).getTime();
    const elapsedMs = Math.max(0, currentTime - lastTime);
    const elapsedMinutes = Math.floor(elapsedMs / 60000);

    // Format waktu sejak cek terakhir: hh.mm
    const elapsedH = Math.floor(elapsedMinutes / 60);
    const elapsedM = elapsedMinutes % 60;
    const elapsedFormatted = `${String(elapsedH).padStart(2, '0')}.${String(elapsedM).padStart(2, '0')}`;

    const hasIssue = loc.last_status === 'issue' || loc.last_status === 'needs_attention' || loc.last_status === 'fail';

    // Cek apakah terlambat melampaui batas target interval (default 60 menit)
    const isOverdue = elapsedMinutes > targetIntervalMinutes;
    const overdueMinutes = Math.max(0, elapsedMinutes - targetIntervalMinutes);
    const overdueH = Math.floor(overdueMinutes / 60);
    const overdueM = overdueMinutes % 60;
    const overdueFormatted = `${String(overdueH).padStart(2, '0')}.${String(overdueM).padStart(2, '0')}`;
    const overdueReadable = overdueH > 0 ? `${overdueH} jam ${overdueM} mnt` : `${overdueM} mnt`;

    if (hasIssue) {
      return {
        statusType: 'ISSUE',
        badgeLabel: '⚠️ Ada Catatan / Kotor',
        badgeClass: 'bg-amber-100 text-amber-950 border-amber-400',
        dotClass: 'bg-amber-600 animate-pulse',
        cardClass: 'bg-amber-50/40 border-2 border-amber-400 shadow-sm',
        isOverdue,
        overdueMinutes,
        overdueFormatted,
        elapsedFormatted
      };
    }

    if (isOverdue) {
      const isSevere = overdueMinutes >= 60; // Sudah lewat 1 jam lebih dari jadwal
      return {
        statusType: isSevere ? 'OVERDUE_CRITICAL' : 'OVERDUE_WARNING',
        badgeLabel: `⚠️ Terlambat ${overdueMinutes} mnt`,
        badgeClass: isSevere
          ? 'bg-rose-100 text-rose-950 border-rose-400'
          : 'bg-amber-100 text-amber-950 border-amber-400',
        dotClass: isSevere ? 'bg-rose-600 animate-ping' : 'bg-amber-600 animate-pulse',
        cardClass: isSevere
          ? 'bg-rose-50/50 border-2 border-rose-400 shadow-md shadow-rose-500/10'
          : 'bg-amber-50/30 border-2 border-amber-300 shadow-sm',
        isOverdue: true,
        overdueMinutes,
        overdueFormatted,
        overdueReadable,
        elapsedFormatted
      };
    }

    // Tepat Waktu (On-Schedule)
    const remainingMins = targetIntervalMinutes - elapsedMinutes;
    const remainingH = Math.floor(remainingMins / 60);
    const remainingM = remainingMins % 60;
    const remainingFormatted = `${String(remainingH).padStart(2, '0')}.${String(remainingM).padStart(2, '0')}`;

    return {
      statusType: 'CLEAN',
      badgeLabel: '✓ Bersih / OK',
      badgeClass: 'bg-emerald-100 text-emerald-950 border-emerald-300',
      dotClass: 'bg-emerald-600',
      cardClass: 'bg-white border-2 border-emerald-300 shadow-sm',
      isOverdue: false,
      overdueFormatted: null,
      elapsedFormatted,
      remainingMinutes: remainingMins,
      remainingFormatted
    };
  };

  // Hitung jumlah toilet tepat waktu vs terlambat, lalu urutkan per outlet (JP -> LC)
  const getOutletKey = (loc) => {
    const b = `${loc.building || ''} ${loc.name || ''} ${loc.qr_token || ''}`.toUpperCase();
    if (b.includes('JPE') || b.includes('JP')) return 'JP';
    if (b.includes('LUCKY') || b.includes('LC')) return 'LC';
    return 'OTHER';
  };

  const locationStatuses = [...locations]
    .sort((a, b) => {
      const order = { JP: 0, LC: 1, OTHER: 2 };
      const diff = order[getOutletKey(a)] - order[getOutletKey(b)];
      if (diff !== 0) return diff;
      return String(a.name || '').localeCompare(String(b.name || ''));
    })
    .map((loc) => ({
      loc,
      outlet: getOutletKey(loc),
      status: getLocationStatus(loc)
    }));
  const totalOverdue = locationStatuses.filter((item) => item.status.isOverdue).length;
  const totalClean = locationStatuses.filter((item) => item.status.statusType === 'CLEAN').length;

  const outletGroups = [
    { key: 'JP', label: 'JP Executive Karaoke', items: locationStatuses.filter((i) => i.outlet === 'JP') },
    { key: 'LC', label: 'LuckyCat Billiard', items: locationStatuses.filter((i) => i.outlet === 'LC') },
    { key: 'OTHER', label: 'Area Lainnya', items: locationStatuses.filter((i) => i.outlet === 'OTHER') }
  ].filter((g) => g.items.length > 0);

  return (
    <div className="space-y-6 animate-fade-in text-slate-200">
      {/* Top Header */}
      <div className="bg-[#161b24] p-5 rounded-3xl border border-slate-800 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-500/15 text-blue-300 border border-blue-500/30">
              Live Toilet QR Integration
            </span>
            {totalOverdue > 0 && (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-500/15 text-rose-300 border border-rose-500/30 flex items-center space-x-1 animate-pulse">
                <BellRing className="w-3 h-3 text-rose-400" />
                <span>{totalOverdue} Toilet Terlambat Di-check</span>
              </span>
            )}
          </div>
          <h3 className="text-xl font-black text-slate-100 mt-1">
            Monitoring Kebersihan Toilet (Restroom Hygiene)
          </h3>
          <p className="text-xs text-slate-400 font-bold mt-0.5">
            Laporan checklist kebersihan berkala dari staf LuckyCat Billiard &amp; JP Executive Karaoke
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Target Interval Selector */}
          <div className="flex items-center space-x-1.5 bg-[#12161f] border border-slate-700 px-3 py-1.5 rounded-xl text-xs font-black text-slate-200">
            <Clock className="w-4 h-4 text-blue-400 stroke-[2.5]" />
            <span className="text-[11px] text-slate-400 font-bold hidden sm:inline">Jadwal Cek:</span>
            <select
              value={targetIntervalMinutes}
              onChange={(e) => handleIntervalChange(e.target.value)}
              className="bg-transparent font-black text-slate-100 focus:outline-none cursor-pointer"
            >
              <option value={30} className="bg-[#161b24]">Tiap 30 Menit</option>
              <option value={45} className="bg-[#161b24]">Tiap 45 Menit</option>
              <option value={60} className="bg-[#161b24]">Tiap 1 Jam</option>
              <option value={90} className="bg-[#161b24]">Tiap 1.5 Jam</option>
              <option value={120} className="bg-[#161b24]">Tiap 2 Jam (Standar Default)</option>
              <option value={180} className="bg-[#161b24]">Tiap 3 Jam</option>
            </select>
          </div>

          <button
            onClick={loadData}
            disabled={loading}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-black rounded-xl text-xs flex items-center space-x-1.5 shadow-lg shadow-blue-600/30 transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 stroke-[2.5] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Data</span>
          </button>
        </div>
      </div>

      {/* Restroom Status List - Minimalis & Diurutkan per Outlet (JP / LC) */}
      <div className="space-y-4">
        {outletGroups.map((group) => (
          <div
            key={group.key}
            className="bg-white border border-[#E7E5DE] rounded-2xl overflow-hidden shadow-sm"
          >
            <div className="px-4 py-2.5 bg-[#FAF9F6] border-b border-[#E7E5DE] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-[#18181B] text-white text-[10px] font-bold tracking-wider">
                  {group.key}
                </span>
                <span className="text-xs font-bold text-[#18181B]">{group.label}</span>
              </div>
              <span className="text-[11px] font-semibold text-[#6B6B64]">
                {group.items.length} Toilet
              </span>
            </div>

            <div className="divide-y divide-[#EFECE4]">
              {group.items.map(({ loc, status }) => (
                <div
                  key={loc.id}
                  className={`px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 transition ${
                    status.isOverdue ? 'bg-rose-50/40' : 'bg-white hover:bg-[#FAF9F6]'
                  }`}
                >
                  {/* Kiri: Nama Toilet, Gender & Lokasi */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-[#18181B]">{loc.name}</span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#F4F2EC] text-[#52524B] border border-[#E7E5DE]">
                        {loc.gender === 'male' ? 'Pria' : 'Wanita'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold border ${status.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${status.dotClass}`} />
                        <span>{status.badgeLabel}</span>
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#6B6B64]">
                      <span>{loc.building} • {loc.floor}</span>
                      {loc.qr_token && (
                        <span className="font-mono text-[10px] text-[#71716A]">
                          Token: {loc.qr_token}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Tengah: Detail Terakhir Dicek, Petugas, & Status Jadwal */}
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
                    <div>
                      <div className="text-[10px] text-[#71716A] font-medium">Terakhir dicek</div>
                      <div className="font-bold text-[#18181B]">
                        {formatTimeAgo(loc.last_inspected_at)}
                        {loc.last_inspected_by && (
                          <span className="font-semibold text-[#1D4ED8] ml-1.5">
                            • {loc.last_inspected_by}
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      {status.isOverdue ? (
                        <div className="px-2.5 py-1 rounded-lg bg-rose-100 border border-rose-300 text-rose-900 text-[11px] font-bold">
                          Terlambat {status.overdueMinutes} mnt ({status.overdueReadable}) • batas {targetIntervalMinutes} mnt
                        </div>
                      ) : status.statusType === 'CLEAN' ? (
                        <div className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold">
                          Cek berikutnya: {status.remainingMinutes} mnt
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {/* Kanan: Tombol Generate QR */}
                  {!isReadOnly && (
                    <div className="shrink-0">
                      <button
                        type="button"
                        onClick={() => handleGenerateQr(loc)}
                        className="px-3 py-1.5 rounded-xl bg-[#18181B] hover:bg-[#27272A] text-white text-xs font-bold inline-flex items-center gap-1.5 transition shadow-sm cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>Generate QR</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Live Inspection Feed */}
      <div className="bg-[#161b24] rounded-3xl border border-slate-800 shadow-md p-5">
        <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-800">
          <div>
            <h4 className="font-black text-slate-100 text-base">Riwayat Checklist Terbaru</h4>
            <p className="text-xs text-slate-400 font-bold">Log inspeksi dan foto bukti kebersihan toilet yang di-submit staf</p>
          </div>
          <span className="text-xs font-black text-slate-300 bg-[#12161f] px-3 py-1 rounded-xl border border-slate-700">
            Total {inspections.length} Laporan
          </span>
        </div>

        {inspections.length === 0 ? (
          <div className="p-8 text-center text-slate-400 text-xs bg-[#12161f] rounded-2xl font-bold">
            Belum ada data checklist toilet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-200 border-collapse">
              <thead className="bg-[#12161f] text-slate-300 text-[10px] uppercase font-black tracking-wider border-b border-slate-800">
                <tr>
                  <th className="py-3 px-3">Waktu</th>
                  <th className="py-3 px-3">Lokasi Toilet</th>
                  <th className="py-3 px-3">Petugas</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Checklist Item</th>
                  <th className="py-3 px-2">Foto Bukti</th>
                  <th className="py-3 px-2 text-right">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 font-bold">
                {inspections.map((ins) => {
                  const passCount = (ins.task_results || []).filter((t) => t.status === 'pass').length;
                  const totalCount = (ins.task_results || []).length;
                  const isAllPass = ins.overall_status === 'pass';

                  return (
                    <tr key={ins.id} className="hover:bg-blue-50/40 transition">
                      <td className="py-3 px-3 font-mono text-xs text-slate-950 font-bold whitespace-nowrap">
                        {new Date(ins.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WITA
                        <div className="text-[10px] text-slate-600">
                          {new Date(ins.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}
                        </div>
                      </td>

                      <td className="py-3 px-3 font-black text-slate-950">
                        {ins.qr_token || ins.location_id}
                      </td>

                      <td className="py-3 px-3">
                        <span className="font-black text-blue-900 bg-blue-100 px-2.5 py-1 rounded-lg border border-blue-300">
                          {ins.staff_name || 'Staf'}
                        </span>
                      </td>

                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                            isAllPass
                              ? 'bg-emerald-100 text-emerald-950 border-emerald-300'
                              : 'bg-amber-100 text-amber-950 border-amber-300'
                          }`}
                        >
                          <span>{isAllPass ? '✓ Bersih / Lolos' : '⚠️ Perlu Perhatian'}</span>
                        </span>
                      </td>

                      <td className="py-3 px-3 text-xs">
                        <span className="font-black text-slate-950">{passCount}/{totalCount} OK</span>
                      </td>

                      <td className="py-3 px-2">
                        {ins.photo_url || ins.task_results?.some((t) => t.photo_url) ? (
                          <button
                            type="button"
                            onClick={() => handleOpenInspection(ins, 0)}
                            className="relative w-14 h-11 rounded-xl overflow-hidden border-2 border-slate-300 hover:border-blue-600 transition shadow-sm group inline-block"
                            title="Klik untuk melihat semua foto checklist toilet"
                          >
                            <img
                              src={ins.task_results?.find((t) => t.photo_url)?.photo_url || ins.photo_url}
                              alt="Toilet inspection"
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover group-hover:scale-105 transition"
                            />
                            <div className="absolute inset-0 bg-blue-950/30 group-hover:bg-transparent flex items-center justify-center">
                              <Eye className="w-3.5 h-3.5 text-white stroke-[2.5]" />
                            </div>
                            <span className="absolute bottom-0.5 right-0.5 bg-blue-950/90 text-white text-[9px] font-black px-1 rounded shadow">
                              {getUniqueInspectionPhotos(ins).length || 1} 📷
                            </span>
                          </button>
                        ) : (
                          <span className="text-slate-400 text-xs font-bold">Tidak ada foto</span>
                        )}
                      </td>

                      <td className="py-3 px-2 text-right">
                        <button
                          type="button"
                          onClick={() => handleOpenInspection(ins, 0)}
                          className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-black border border-blue-200 transition shadow-sm"
                        >
                          Lihat ({getUniqueInspectionPhotos(ins).length} Foto)
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Inspection Detail Modal */}
      {selectedInspection && (() => {
        const tasks = selectedInspection.task_results || [];
        const uniquePhotos = getUniqueInspectionPhotos(selectedInspection);
        const hasMultipleDistinctPhotos = uniquePhotos.length > 1;
        const activeTask = tasks[selectedTaskIndex] || tasks[0] || null;
        const activePhoto = activeTask?.photo_url || selectedInspection.photo_url;
        const totalPhotos = uniquePhotos.length;
        const isPass = activeTask?.status === 'pass';

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-fade-in text-slate-200">
            <div className="bg-[#161b24] rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl border border-slate-800 max-h-[92vh] flex flex-col">
              {/* Modal Header */}
              <div className="p-4 sm:p-5 bg-gradient-to-r from-blue-900 via-indigo-900 to-[#12161f] border-b border-slate-800 text-white flex items-center justify-between shadow-md">
                <div>
                  <div className="flex items-center space-x-2">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-white/20 text-white border border-white/30">
                      Checklist {selectedInspection.qr_token}
                    </span>
                    <span className="text-[11px] font-black text-blue-100">
                      {totalPhotos} Foto Tersedia
                    </span>
                  </div>
                  <h3 className="font-black text-lg text-white mt-1">
                    Detail Checklist Toilet: {selectedInspection.qr_token}
                  </h3>
                  <p className="text-xs text-blue-100 font-bold mt-0.5">
                    Petugas: <strong className="text-white underline">{selectedInspection.staff_name}</strong> •{' '}
                    {new Date(selectedInspection.created_at).toLocaleDateString('id-ID', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric'
                    })}{' '}
                    pkl{' '}
                    {new Date(selectedInspection.created_at).toLocaleTimeString('id-ID', {
                      hour: '2-digit',
                      minute: '2-digit'
                    })}{' '}
                    WITA
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedInspection(null)}
                  className="p-2 rounded-2xl bg-white/20 hover:bg-white/30 text-white transition shrink-0"
                >
                  <X className="w-5 h-5 stroke-[2.5]" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-4 sm:p-5 space-y-4 overflow-y-auto text-xs">
                {/* Active Photo Evidence Viewer */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex items-center space-x-2">
                      <span className="px-2.5 py-1 rounded-xl bg-blue-600 text-white text-xs font-black shadow-sm">
                        {hasMultipleDistinctPhotos ? `Foto ${selectedTaskIndex + 1} dari ${tasks.length}` : 'Foto Bukti Toilet'}
                      </span>
                      <h4 className="text-sm font-black text-slate-100">
                        {hasMultipleDistinctPhotos ? (activeTask?.taskTitle || activeTask?.taskId || 'Foto Bukti Toilet') : 'Bukti Inspeksi Keseluruhan'}
                      </h4>
                    </div>

                    <div className="flex items-center space-x-2">
                      <span
                        className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                          isPass
                            ? 'bg-emerald-100 text-emerald-950 border-emerald-300'
                            : 'bg-amber-100 text-amber-950 border-amber-400'
                        }`}
                      >
                        {isPass ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                        )}
                        <span>{isPass ? 'Kondisi: Bersih / OK' : 'Kondisi: Perlu Perhatian'}</span>
                      </span>

                      {activePhoto && (
                        <button
                          type="button"
                          onClick={() => setFullscreenPhoto(activePhoto)}
                          className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-black border border-slate-300 flex items-center space-x-1 transition"
                          title="Perbesar Layar Penuh"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Perbesar</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Photo Frame with Navigation Chevrons */}
                  <div className="relative aspect-video bg-slate-950 rounded-2xl overflow-hidden border-2 border-slate-300 shadow-md group">
                    {activePhoto ? (
                      <>
                        <ZoomableImage
                          src={activePhoto}
                          alt={activeTask?.taskTitle || 'Toilet inspection'}
                          maxHeight="max-h-full"
                          className="w-full h-full"
                        />

                        {/* Prev Button */}
                        {selectedTaskIndex > 0 && (
                          <button
                            type="button"
                            onClick={() => setSelectedTaskIndex((prev) => Math.max(0, prev - 1))}
                            className="absolute left-2.5 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-slate-950/70 hover:bg-blue-600 text-white shadow-lg backdrop-blur-sm transition"
                            title="Foto Sebelumnya"
                          >
                            <ChevronLeft className="w-5 h-5 stroke-[2.5]" />
                          </button>
                        )}

                        {/* Next Button */}
                        {selectedTaskIndex < tasks.length - 1 && (
                          <button
                            type="button"
                            onClick={() => setSelectedTaskIndex((prev) => Math.min(tasks.length - 1, prev + 1))}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-slate-950/70 hover:bg-blue-600 text-white shadow-lg backdrop-blur-sm transition"
                            title="Foto Berikutnya"
                          >
                            <ChevronRight className="w-5 h-5 stroke-[2.5]" />
                          </button>
                        )}

                        {/* Bottom Overlay Label */}
                        <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-slate-950/90 via-slate-950/60 to-transparent p-3 text-white flex items-center justify-between text-xs">
                          <span className="font-black drop-shadow">
                            📍 {activeTask?.taskTitle || activeTask?.taskId}
                          </span>
                          <span className="text-[10px] font-mono font-bold text-slate-300 drop-shadow">
                            {selectedTaskIndex + 1} / {tasks.length}
                          </span>
                        </div>
                      </>
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 space-y-2">
                        <ImageIcon className="w-10 h-10 text-slate-500 stroke-[1.5]" />
                        <span className="font-bold text-xs">Tidak ada foto spesifik untuk tugas ini.</span>
                      </div>
                    )}
                  </div>

                  {/* Horizontal Thumbnail Slider / Quick Switcher (Only when tasks have distinct photos) */}
                  {hasMultipleDistinctPhotos && tasks.length > 0 && (
                    <div className="flex items-center space-x-2 overflow-x-auto py-2.5 mt-1 no-scrollbar">
                      {tasks.map((t, idx) => {
                        const isCurrent = idx === selectedTaskIndex;
                        const hasThumb = Boolean(t.photo_url || selectedInspection.photo_url);
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setSelectedTaskIndex(idx)}
                            className={`shrink-0 w-16 h-12 rounded-xl overflow-hidden border-2 transition relative ${
                              isCurrent
                                ? 'border-blue-600 ring-2 ring-blue-500 scale-105 shadow-md shadow-blue-500/30'
                                : 'border-slate-300 opacity-70 hover:opacity-100 hover:border-slate-400'
                            }`}
                            title={`Tugas ${idx + 1}: ${t.taskTitle || t.taskId}`}
                          >
                            {hasThumb ? (
                              <img
                                src={t.photo_url || selectedInspection.photo_url}
                                alt={t.taskTitle}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full bg-slate-200 flex items-center justify-center text-[10px] font-black text-slate-700">
                                #{idx + 1}
                              </div>
                            )}
                            <span
                              className={`absolute bottom-0.5 right-0.5 px-1 rounded text-[8px] font-black ${
                                t.status === 'pass'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-amber-600 text-white'
                              }`}
                            >
                              {idx + 1}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 10 Checklist Tasks Grid - Interactive Buttons */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="font-black text-slate-950 text-xs uppercase tracking-wider block">
                      Daftar 10 Poin Checklist (Klik Setiap Tugas untuk Ganti Foto):
                    </label>
                    <span className="text-[11px] font-black text-blue-700">
                      Pilih tugas di bawah ↓
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {tasks.map((t, idx) => {
                      const isTaskPass = t.status === 'pass';
                      const isCurrent = idx === selectedTaskIndex;
                      const thumb = t.photo_url || selectedInspection.photo_url;

                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setSelectedTaskIndex(idx)}
                          className={`p-2.5 rounded-2xl border-2 transition-all text-left flex items-center justify-between group touch-press select-none ${
                            isCurrent
                              ? 'bg-blue-50 border-blue-600 ring-2 ring-blue-500 shadow-md shadow-blue-600/20 scale-[1.01]'
                              : isTaskPass
                              ? 'bg-white border-emerald-300 hover:bg-emerald-50/60 shadow-sm'
                              : 'bg-white border-amber-400 hover:bg-amber-50/60 shadow-sm'
                          }`}
                        >
                          <div className="flex items-center space-x-2.5 min-w-0">
                            {/* Thumbnail or Icon */}
                            {thumb ? (
                              <div className="w-9 h-9 rounded-xl overflow-hidden border border-slate-300 shrink-0 relative bg-slate-900">
                                <img
                                  src={thumb}
                                  alt={t.taskTitle}
                                  className="w-full h-full object-cover"
                                />
                                {isCurrent && (
                                  <div className="absolute inset-0 bg-blue-600/40 flex items-center justify-center">
                                    <Eye className="w-3 h-3 text-white stroke-[3]" />
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div
                                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 font-black text-xs ${
                                  isTaskPass ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {idx + 1}
                              </div>
                            )}

                            <div className="min-w-0">
                              <span className={`text-xs block truncate ${isCurrent ? 'font-black text-blue-950' : 'font-extrabold text-slate-950'}`}>
                                {idx + 1}. {t.taskTitle || t.taskId}
                              </span>
                              <span className="text-[10px] text-slate-500 font-bold flex items-center space-x-1">
                                {isCurrent ? (
                                  <span className="text-blue-700 font-black flex items-center space-x-1">
                                    <Eye className="w-3 h-3" />
                                    <span>Sedang Ditampilkan</span>
                                  </span>
                                ) : (
                                  <span>Klik untuk lihat foto</span>
                                )}
                              </span>
                            </div>
                          </div>

                          <div className="shrink-0 ml-2">
                            <span
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase ${
                                isTaskPass
                                  ? 'bg-emerald-100 text-emerald-950 border border-emerald-300'
                                  : 'bg-amber-100 text-amber-950 border border-amber-400'
                              }`}
                            >
                              {isTaskPass ? '✓ OK' : '⚠️ Cek'}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Inspection Notes */}
                {selectedInspection.notes && (
                  <div className="p-3.5 bg-slate-50 rounded-2xl border-2 border-slate-200">
                    <span className="font-black text-slate-950 block mb-1">Catatan Tambahan Petugas:</span>
                    <p className="text-slate-800 font-bold">{selectedInspection.notes}</p>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="p-4 bg-slate-50 border-t-2 border-slate-200 flex items-center justify-between">
                <span className="text-xs text-slate-600 font-bold">
                  {hasMultipleDistinctPhotos
                    ? `Menampilkan foto ${selectedTaskIndex + 1} dari ${tasks.length} item checklist`
                    : `Menampilkan 1 foto bukti • ${tasks.length} poin checklist`}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedInspection(null)}
                  className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-black text-xs shadow-md shadow-blue-600/30 transition"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Fullscreen Photo Lightbox Modal */}
      {fullscreenPhoto && (
        <div
          onClick={() => setFullscreenPhoto(null)}
          className="fixed inset-0 z-60 bg-slate-950/95 flex flex-col items-center justify-center p-4 backdrop-blur-md animate-fade-in"
        >
          <div className="relative max-w-4xl w-full max-h-[90vh] flex flex-col items-center">
            <button
              type="button"
              onClick={() => setFullscreenPhoto(null)}
              className="absolute -top-12 right-0 p-2 rounded-2xl bg-white/20 hover:bg-white/30 text-white transition flex items-center space-x-1"
            >
              <X className="w-5 h-5 stroke-[2.5]" />
              <span className="text-xs font-black">Tutup</span>
            </button>
            <ZoomableImage
              src={fullscreenPhoto}
              alt="Toilet Evidence Fullscreen"
              maxHeight="max-h-[85vh]"
              className="rounded-2xl border border-white/20 shadow-2xl"
            />
          </div>
        </div>
      )}

      {/* Generate QR Code Sticker Modal */}
      {qrModalData && (
        <div
          onClick={() => setQrModalData(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#161b24] border border-slate-700 rounded-3xl max-w-sm w-full p-5 shadow-2xl space-y-4 text-center"
          >
            <div className="flex items-center justify-between">
              <div className="text-left">
                <h4 className="text-sm font-black text-white">{qrModalData.loc?.name}</h4>
                <p className="text-[11px] text-slate-400 font-bold">
                  {qrModalData.loc?.building} • {qrModalData.loc?.floor}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQrModalData(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-white rounded-2xl p-3 border border-slate-300 shadow-inner">
              <img
                src={qrModalData.stickerUrl}
                alt={`QR ${qrModalData.token}`}
                className="w-full h-auto rounded-xl"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleDownloadQr}
                className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download PNG</span>
              </button>
              <button
                type="button"
                onClick={handlePrintQr}
                className="flex-1 py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Print Stiker</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
