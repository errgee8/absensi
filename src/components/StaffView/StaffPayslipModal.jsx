import React, { useState, useEffect } from 'react';
import { X, Wallet, Printer, FileText } from 'lucide-react';
import { getMyPayslips } from '../../utils/api';

function formatRp(n) {
  return `Rp ${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;
}

export default function StaffPayslipModal({ isOpen, onClose, staff, staffPin = '' }) {
  const [payslips, setPayslips] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(false);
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
                      <span className="text-[#8ea0b8]">Gaji Pokok ({m.effectiveWorkDays ?? b.workDays ?? 0} / {b.divisorDays ?? 26} hari)</span>
                      <span className="tabular-nums font-semibold">{formatRp(b.grossByWorkDays)}</span>
                    </div>
                    {Number(b.allowance) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-[#8ea0b8]">Tunjangan</span>
                        <span className="tabular-nums">{formatRp(b.allowance)}</span>
                      </div>
                    )}
                    {Number(b.attendanceAllowance) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-[#8ea0b8]">
                          Uang Kehadiran{b.attendedDays != null ? ` (${b.attendedDays} / ${b.divisorDays ?? 26} hr)` : ''}
                        </span>
                        <span className="tabular-nums">{formatRp(b.attendanceAllowance)}</span>
                      </div>
                    )}
                    {Number(b.mealAllowance) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-[#8ea0b8]">Uang Makan</span>
                        <span className="tabular-nums">{formatRp(b.mealAllowance)}</span>
                      </div>
                    )}
                    {Number(b.lateDeduction) !== 0 && (
                      <div className="flex justify-between">
                        <span className="text-[#8ea0b8]">Potongan Telat ({b.totalLateMinutes} mnt)</span>
                        <span className="tabular-nums text-[#eb7663]">{formatRp(b.lateDeduction)}</span>
                      </div>
                    )}
                    {Number(b.cutiDeduction) !== 0 && (
                      <div className="flex justify-between">
                        <span className="text-[#8ea0b8]">Potongan Cuti ({b.paidLeaveDays} hr × Rp 15.000)</span>
                        <span className="tabular-nums text-[#eb7663]">{formatRp(b.cutiDeduction)}</span>
                      </div>
                    )}
                    {Number(b.kasbon) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-[#8ea0b8]">Kasbon</span>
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

              <button
                type="button"
                onClick={() => window.print()}
                className="w-full py-2.5 rounded-xl bg-[#1e293b] hover:bg-[#2a3952] border border-[#334155] text-xs font-semibold text-[#e2e8f0] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Cetak Slip Gaji
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
