import React, { useState, useEffect } from 'react';
import { X, Wallet, Printer, FileText, Download } from 'lucide-react';
import { getMyPayslips } from '../../utils/api';
import { showToast } from '../Common/Toast';

function formatRp(n) {
  return `Rp ${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;
}

async function exportPayslipToGallery(slip) {
  const b = slip?.breakdown || {};
  const div = b.divisorDays ?? 26;
  const attendBase = b.attendanceAllowanceBase ?? b.attendanceAllowance ?? 0;
  const expectedTotal = b.expectedTotalSalary ?? ((b.baseSalary || 0) + (b.allowance || 0) + attendBase + (b.mealAllowance || 0));
  const ulDed = Number(b.unpaidLeaveDeduction || 0);

  const rows = [
    [`Gaji Pokok (${div} hr)`, formatRp(b.baseSalary), '#e6ecf5']
  ];
  if (Number(b.allowance) > 0) rows.push(['+ Tunjangan', formatRp(b.allowance), '#cbd5e1']);
  if (Number(attendBase) > 0) rows.push([`+ Uang Kehadiran (${div} hr)`, formatRp(attendBase), '#cbd5e1']);
  if (Number(b.mealAllowance) > 0) rows.push(['+ Uang Makan', formatRp(b.mealAllowance), '#cbd5e1']);
  rows.push(['= Total Gaji (Expected)', formatRp(expectedTotal), '#9ec4ed']);
  if (ulDed < 0) {
    const ulGap = b.unpaidLeaveDaysGap ?? 0;
    const attGap = b.attendanceLeaveDaysGap ?? ulGap;
    const ulLabel = attGap !== ulGap
      ? `− Unpaid Leave (Pokok ${ulGap} hr, Hadir ${attGap} hr)`
      : `− Unpaid Leave (${ulGap} hr)`;
    rows.push([ulLabel, formatRp(ulDed), '#eb7663']);
  }
  if (Number(b.overtimePay) > 0) rows.push([`+ Lembur (${b.overtimeHours || 0} jam)`, formatRp(b.overtimePay), '#9ec4ed']);
  if (Number(b.lateDeduction) !== 0) rows.push([`− Potongan Telat (${b.totalLateMinutes || 0} mnt)`, formatRp(b.lateDeduction), '#eb7663']);
  if (Number(b.kasbon) > 0) rows.push(['− Kasbon', `-${formatRp(b.kasbon)}`, '#eb7663']);

  const width = 900;
  const lineH = 52;
  const height = 340 + rows.length * lineH + (slip?.notes ? 60 : 0) + (Number(b.totalPoints || 0) !== 0 ? 44 : 0);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#0f141c';
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = '#2b3545';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, width - 48, height - 48);

  ctx.fillStyle = '#7fa7d6';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('SLIP GAJI KARYAWAN', 56, 78);

  ctx.fillStyle = '#e6ecf5';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText(String(slip?.staffName || 'Staf'), 56, 126);

  ctx.fillStyle = '#8ea0b8';
  ctx.font = '20px system-ui, sans-serif';
  ctx.fillText(`${slip?.venue || ''} · ${slip?.division || ''} · Periode ${slip?.periodKey || ''}`, 56, 160);

  ctx.strokeStyle = '#242c38';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(56, 186);
  ctx.lineTo(width - 56, 186);
  ctx.stroke();

  let y = 232;
  ctx.font = '22px system-ui, sans-serif';
  for (const [label, value, color] of rows) {
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';
    ctx.fillText(label, 56, y);
    ctx.fillStyle = color;
    ctx.textAlign = 'right';
    ctx.fillText(value, width - 56, y);
    y += lineH;
  }

  ctx.strokeStyle = '#242c38';
  ctx.beginPath();
  ctx.moveTo(56, y - 16);
  ctx.lineTo(width - 56, y - 16);
  ctx.stroke();

  y += 28;
  ctx.fillStyle = '#cbd5e1';
  ctx.textAlign = 'left';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText('Total Diterima (THP)', 56, y);
  ctx.fillStyle = '#9ec4ed';
  ctx.textAlign = 'right';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText(formatRp(b.thp), width - 56, y);

  if (Number(b.totalPoints || 0) !== 0) {
    y += 42;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#8292a8';
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillText('Info Poin (tidak mempengaruhi THP)', 56, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = Number(b.totalPoints) < 0 ? '#eb7663' : '#9ec4ed';
    ctx.fillText(`${b.totalPoints > 0 ? `+${b.totalPoints}` : b.totalPoints} poin (${formatRp(b.pointAdjustment)})`, width - 56, y);
  }

  if (slip?.notes) {
    y += 46;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillText(`Catatan: ${String(slip.notes).slice(0, 72)}`, 56, y);
  }

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Gagal membuat gambar slip gaji.');
  const safeName = String(slip?.staffName || 'staf').replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `Slip_Gaji_${safeName}_${slip?.periodKey || 'periode'}.png`;
  const file = new File([blob], filename, { type: 'image/png' });

  if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
    await navigator.share({ files: [file], title: filename });
    return 'shared';
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return 'downloaded';
}

export default function StaffPayslipModal({ isOpen, onClose, staff, staffPin = '' }) {
  const [payslips, setPayslips] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [savingImage, setSavingImage] = useState(false);
  const [error, setError] = useState('');

  const effectivePin = String(staffPin || staff?.pin || '').trim();

  useEffect(() => {
    if (!isOpen || !effectivePin) return;
    let active = true;
    setLoading(true);
    setError('');
    getMyPayslips(effectivePin)
      .then((list) => {
        if (!active) return;
        const arr = Array.isArray(list) ? list : [];
        setPayslips(arr);
        setSelectedId(arr[0]?.id || null);
      })
      .catch((e) => {
        if (active) setError(e.message || 'Gagal memuat slip gaji');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, effectivePin]);

  if (!isOpen) return null;

  const activeSlip = payslips.find((p) => p.id === selectedId) || payslips[0] || null;
  const b = activeSlip?.breakdown || {};
  const m = activeSlip?.metrics || {};

  const handleSaveToGallery = async () => {
    if (!activeSlip || savingImage) return;
    setSavingImage(true);
    try {
      const mode = await exportPayslipToGallery(activeSlip);
      showToast(
        mode === 'shared'
          ? 'Pilih "Simpan Gambar" untuk menyimpan ke galeri.'
          : 'Gambar slip gaji berhasil diunduh.',
        'success'
      );
    } catch (e) {
      if (e?.name !== 'AbortError') {
        showToast(e.message || 'Gagal menyimpan gambar slip gaji', 'error');
      }
    } finally {
      setSavingImage(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl border border-[#2b3545] bg-[#141922] text-[#e6ecf5] shadow-2xl">
        <div className="sticky top-0 flex items-center justify-between px-5 py-4 border-b border-[#242c38] bg-[#141922]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#1a2433] border border-[#2e3c52] flex items-center justify-center text-[#7fa7d6]">
              <Wallet className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold">Slip Gaji Saya</h3>
              <p className="text-[11px] text-[#8ea0b8]">{staff?.name || 'Staf'}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-[#1e2633] text-[#94a3b8] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {loading ? (
            <div className="py-12 text-center text-xs text-[#8ea0b8]">Memuat slip gaji...</div>
          ) : error ? (
            <div className="rounded-2xl border border-[#eb7663]/40 bg-[#1c1618] p-4 text-xs text-[#f2a296] text-center">{error}</div>
          ) : payslips.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <FileText className="w-8 h-8 mx-auto text-[#475569]" />
              <div className="text-sm font-semibold text-[#cbd5e1]">Belum ada slip gaji yang diterbitkan</div>
              <p className="text-xs text-[#8292a8]">Slip gaji akan muncul di sini setelah Manager menerbitkannya.</p>
            </div>
          ) : (
            <>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {payslips.map((ps) => (
                  <button
                    key={ps.id}
                    type="button"
                    onClick={() => setSelectedId(ps.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer shrink-0 ${
                      activeSlip?.id === ps.id
                        ? 'bg-[#3b699e] border-[#4f7eb3] text-white'
                        : 'bg-[#0f141c] border-[#242c38] text-[#94a3b8]'
                    }`}
                  >
                    {ps.periodKey}
                  </button>
                ))}
              </div>

              {activeSlip && (
                <div className="rounded-2xl border border-[#242c38] bg-[#0f141c] p-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between pb-2.5 border-b border-[#1f2733]">
                    <div>
                      <div className="font-bold text-sm">{activeSlip.staffName}</div>
                      <div className="text-[11px] text-[#8292a8]">{activeSlip.venue} · {activeSlip.division}</div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold border border-[#3c638c] bg-[#17283b] text-[#9ec4ed]">
                      {activeSlip.periodKey}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-[#8ea0b8]">Gaji Pokok ({b.divisorDays ?? 26} hr)</span>
                      <span className="tabular-nums">{formatRp(b.baseSalary)}</span>
                    </div>
                    {Number(b.allowance) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-[#8ea0b8]">+ Tunjangan</span>
                        <span className="tabular-nums">{formatRp(b.allowance)}</span>
                      </div>
                    )}
                    {Number(b.attendanceAllowanceBase ?? b.attendanceAllowance) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-[#8ea0b8]">+ Uang Kehadiran ({b.divisorDays ?? 26} hr)</span>
                        <span className="tabular-nums">{formatRp(b.attendanceAllowanceBase ?? b.attendanceAllowance)}</span>
                      </div>
                    )}
                    {Number(b.mealAllowance) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-[#8ea0b8]">+ Uang Makan</span>
                        <span className="tabular-nums">{formatRp(b.mealAllowance)}</span>
                      </div>
                    )}
                    <div className="py-1.5 my-1 border-y border-[#1f2733] flex justify-between font-bold text-[#e6ecf5]">
                      <span>= Total Gaji (Expected)</span>
                      <span className="tabular-nums">
                        {formatRp(b.expectedTotalSalary ?? ((b.baseSalary || 0) + (b.allowance || 0) + (b.attendanceAllowanceBase ?? b.attendanceAllowance ?? 0) + (b.mealAllowance || 0)))}
                      </span>
                    </div>
                    {Number(b.unpaidLeaveDeduction || 0) < 0 && (
                      <div className="flex justify-between">
                        <span className="text-[#8ea0b8]">
                          − Potongan Unpaid Leave (Pokok {b.unpaidLeaveDaysGap ?? 0} hr
                          {(b.attendanceLeaveDaysGap || 0) !== (b.unpaidLeaveDaysGap || 0) ? `, Hadir ${b.attendanceLeaveDaysGap} hr` : ''})
                        </span>
                        <span className="tabular-nums text-[#eb7663]">{formatRp(b.unpaidLeaveDeduction)}</span>
                      </div>
                    )}
                    {Number(b.overtimePay) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-[#8ea0b8]">+ Lembur ({b.overtimeHours || 0} jam)</span>
                        <span className="tabular-nums text-[#9ec4ed]">{formatRp(b.overtimePay)}</span>
                      </div>
                    )}
                    {Number(b.lateDeduction) !== 0 && (
                      <div className="flex justify-between">
                        <span className="text-[#8ea0b8]">− Potongan Telat ({b.totalLateMinutes} mnt)</span>
                        <span className="tabular-nums text-[#eb7663]">{formatRp(b.lateDeduction)}</span>
                      </div>
                    )}
                    {Number(b.kasbon) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-[#8ea0b8]">− Kasbon</span>
                        <span className="tabular-nums text-[#eb7663]">-{formatRp(b.kasbon)}</span>
                      </div>
                    )}
                  </div>

                  <div className="pt-2.5 border-t border-[#242c38] flex items-center justify-between">
                    <span className="font-bold text-[#cbd5e1]">Total Diterima (THP)</span>
                    <span className="text-base font-bold text-[#e6ecf5] tabular-nums">{formatRp(b.thp)}</span>
                  </div>
                  {Number(b.totalPoints || 0) !== 0 && (
                    <div className="flex justify-between text-[11px] text-[#8292a8]">
                      <span>Info Poin (tidak mempengaruhi THP)</span>
                      <span className={`tabular-nums ${(b.totalPoints || 0) < 0 ? 'text-[#eb7663]' : 'text-[#9ec4ed]'}`}>
                        {b.totalPoints > 0 ? `+${b.totalPoints}` : b.totalPoints} poin ({formatRp(b.pointAdjustment)})
                      </span>
                    </div>
                  )}

                  {activeSlip.notes && (
                    <div className="pt-2 border-t border-[#1f2733] text-[11px] text-[#94a3b8]">
                      Catatan: {activeSlip.notes}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={savingImage || !activeSlip}
                  onClick={handleSaveToGallery}
                  className="w-full py-2.5 rounded-xl bg-[#3b699e] hover:bg-[#4b7cb5] text-xs font-bold text-white flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{savingImage ? 'Menyimpan...' : 'Simpan ke Galeri'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="w-full py-2.5 rounded-xl bg-[#1e293b] hover:bg-[#2a3952] border border-[#334155] text-xs font-semibold text-[#e2e8f0] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Cetak
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
