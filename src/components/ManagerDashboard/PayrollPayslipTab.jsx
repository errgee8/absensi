import React, { useState, useEffect, useMemo } from 'react';
import { Wallet, Send, Save, RefreshCw, Search, Trash2, CheckCircle2, Clock, AlertCircle, Lock, X, Calculator, Undo2 } from 'lucide-react';
import { getPayrollProfiles, savePayrollProfile, getPayrollPreview, savePayslip, publishAllPayslips, unpublishPayslip, deletePayslip, getStaffList } from '../../utils/api';
import { showToast } from '../Common/Toast';

function formatRp(n) {
  return `Rp ${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;
}

function getDefaultPeriod() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function getStaffKey(staff) {
  return String(staff?.legacy_code || staff?.id || staff?.uuid || '').trim();
}

export default function PayrollPayslipTab({ adminAuth, globalVenue = 'ALL' }) {
  const managerPin = adminAuth?.pin || sessionStorage.getItem('manager_pin') || '';
  const [periodKey, setPeriodKey] = useState(getDefaultPeriod);
  const [staffList, setStaffList] = useState([]);
  const [profiles, setProfiles] = useState({});
  const [previews, setPreviews] = useState([]);
  const [payrollConfig, setPayrollConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [savingKey, setSavingKey] = useState('');
  const [publishingAll, setPublishingAll] = useState(false);

  const [detailTarget, setDetailTarget] = useState(null);
  const [editingStaff, setEditingStaff] = useState(null);
  const [formState, setFormState] = useState({
    baseSalary: 0,
    allowance: 0,
    attendanceAllowance: 0,
    mealAllowance: 0,
    kasbon: 0,
    notes: ''
  });

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [st, profs, prevRes] = await Promise.all([
        getStaffList().catch(() => []),
        getPayrollProfiles(managerPin),
        getPayrollPreview(periodKey, managerPin)
      ]);
      const prevList = Array.isArray(prevRes) ? prevRes : (prevRes?.previews || []);
      if (prevRes?.config) setPayrollConfig(prevRes.config);
      const active = (Array.isArray(st) ? st : []).filter(
        (s) => s && s.is_active !== false && s.is_active !== 0 && String(s.name || '').toLowerCase() !== 'testt' && !String(s.division || '').toLowerCase().includes('view only')
      );
      setStaffList(active);
      setProfiles(profs || {});
      setPreviews(Array.isArray(prevList) ? prevList : []);
    } catch (e) {
      setError(e.message || 'Gagal memuat data gaji');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [periodKey]);

  const previewMap = useMemo(() => {
    const map = {};
    for (const ps of previews) {
      if (ps?.staffId) map[String(ps.staffId)] = ps;
      if (ps?.staffUuid) map[String(ps.staffUuid)] = ps;
    }
    return map;
  }, [previews]);

  const filteredStaff = useMemo(() => {
    const q = search.trim().toLowerCase();
    return staffList
      .filter((s) => {
        if (globalVenue && globalVenue !== 'ALL') {
          const v = String(s.venue || '').toLowerCase();
          if (globalVenue === 'JP' && !v.includes('jp')) return false;
          if (globalVenue === 'LC' && !v.includes('lucky')) return false;
        }
        if (!q) return true;
        return (
          String(s.name || '').toLowerCase().includes(q) ||
          String(s.division || '').toLowerCase().includes(q) ||
          String(s.legacy_code || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => String(a.venue || '').localeCompare(String(b.venue || '')) || String(a.division || '').localeCompare(String(b.division || '')) || String(a.name || '').localeCompare(String(b.name || '')));
  }, [staffList, search, globalVenue]);

  const stats = useMemo(() => {
    let configured = 0;
    let published = 0;
    let totalThp = 0;
    for (const s of filteredStaff) {
      const key = getStaffKey(s);
      const prof = profiles[key] || profiles[s.id] || null;
      if (Number(prof?.baseSalary) > 0) configured += 1;
      const ps = previewMap[key] || previewMap[s.id];
      if (ps?.status === 'PUBLISHED') published += 1;
      if (Number(prof?.baseSalary) > 0 && ps?.breakdown?.thp != null) totalThp += Number(ps.breakdown.thp);
    }
    return { total: filteredStaff.length, configured, published, totalThp };
  }, [filteredStaff, profiles, previewMap]);

  const openEditor = (staff) => {
    const key = getStaffKey(staff);
    const prof = profiles[key] || profiles[staff.id] || {};
    const ps = previewMap[key] || previewMap[staff.id] || null;
    setDetailTarget(null);
    setEditingStaff(staff);
    setFormState({
      baseSalary: Number(prof.baseSalary || 0),
      allowance: Number(prof.allowance || 0),
      attendanceAllowance: Number(prof.attendanceAllowance || 0),
      mealAllowance: Number(prof.mealAllowance || 0),
      kasbon: Number(ps?.breakdown?.kasbon || 0),
      notes: String(ps?.notes || prof.notes || '')
    });
  };

  const handleSaveProfile = async (alsoSaveSlip = null) => {
    if (!editingStaff) return;
    const key = getStaffKey(editingStaff);
    setSavingKey(key);
    try {
      await savePayrollProfile(
        key,
        {
          staffName: editingStaff.name,
          baseSalary: Number(formState.baseSalary) || 0,
          allowance: Number(formState.allowance) || 0,
          attendanceAllowance: Number(formState.attendanceAllowance) || 0,
          mealAllowance: Number(formState.mealAllowance) || 0,
          serviceCharge: 0,
          notes: formState.notes
        },
        managerPin
      );
      if (alsoSaveSlip) {
        await savePayslip(
          {
            staffId: key,
            periodKey,
            kasbon: Number(formState.kasbon) || 0,
            notes: formState.notes,
            status: alsoSaveSlip
          },
          managerPin
        );
      }
      showToast(
        alsoSaveSlip === 'PUBLISHED'
          ? `Slip gaji ${editingStaff.name} (${periodKey}) berhasil diterbitkan.`
          : alsoSaveSlip === 'DRAFT'
            ? `Draft slip gaji ${editingStaff.name} disimpan.`
            : `Data gaji ${editingStaff.name} disimpan.`,
        'success'
      );
      setEditingStaff(null);
      await loadAll();
    } catch (e) {
      showToast(e.message || 'Gagal menyimpan data gaji', 'error');
    } finally {
      setSavingKey('');
    }
  };

  const handlePublishAll = async () => {
    if (!window.confirm(`Terbitkan slip gaji massal periode ${periodKey} untuk semua staf aktif yang sudah punya Gaji Pokok?`)) return;
    setPublishingAll(true);
    try {
      const res = await publishAllPayslips({ periodKey }, managerPin);
      showToast(`Berhasil menerbitkan ${res.publishedCount} slip gaji periode ${periodKey}.`, 'success');
      await loadAll();
    } catch (e) {
      showToast(e.message || 'Gagal publish massal', 'error');
    } finally {
      setPublishingAll(false);
    }
  };

  const handleUnpublishPayslip = async (ps) => {
    const targetId = ps?.savedId || ps?.id;
    if (!ps?.isSaved || !targetId || !window.confirm(`Tarik kembali slip gaji ${ps.staffName} (${ps.periodKey}) agar tidak lagi tampil di dashboard staf?`)) return;
    try {
      await unpublishPayslip(targetId, managerPin);
      showToast(`Slip gaji ${ps.staffName} ditarik kembali ke status Draft.`, 'success');
      setDetailTarget(null);
      await loadAll();
    } catch (e) {
      showToast(e.message || 'Gagal menarik kembali slip gaji', 'error');
    }
  };

  const handleDeletePayslip = async (ps) => {
    const targetId = ps?.savedId || ps?.id;
    if (!ps?.isSaved || !targetId || !window.confirm(`Hapus slip tersimpan ${ps.staffName} (${ps.periodKey})?`)) return;
    try {
      await deletePayslip(targetId, managerPin);
      showToast(`Slip gaji ${ps.staffName} dihapus.`, 'success');
      await loadAll();
    } catch (e) {
      showToast(e.message || 'Gagal menghapus slip gaji', 'error');
    }
  };

  const detailSnap = detailTarget ? (previewMap[getStaffKey(detailTarget)] || previewMap[detailTarget.id] || null) : null;
  const db = detailSnap?.breakdown || {};
  const dm = detailSnap?.metrics || {};

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#242c38] bg-[#141922] p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Wallet className="w-5 h-5 text-[#7fa7d6]" />
              <h2 className="text-base sm:text-lg font-bold text-[#e6ecf5]">Slip Gaji &amp; Data Gaji Staf</h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border border-[#324052] bg-[#1a2230] text-[#9eb5d1]">
                <Lock className="w-3 h-3" /> Full Manager Only
              </span>
            </div>
            <p className="text-xs text-[#94a3b8]">
              Rumus: <span className="text-[#cbd5e1]">[min({payrollConfig?.maxPaidDays ?? 26}, Hari) − Izin ACC] × (Pokok ÷ {payrollConfig?.divisorDays ?? 26})</span> + Tunjangan + Kehadiran + Makan{payrollConfig?.includeOvertime !== false ? ` + Lembur (${formatRp(payrollConfig?.overtimeRatePerHour ?? 15000)}/jam)` : ''} − Telat − Kasbon. <span className="text-[#7fa7d6]">Atur di Pengaturan → Slip Gaji.</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={periodKey}
              onChange={(e) => setPeriodKey(e.target.value)}
              className="px-3 py-2 rounded-xl bg-[#0e1218] border border-[#2b3545] text-xs font-semibold text-[#e6ecf5]"
            />
            <button
              type="button"
              onClick={loadAll}
              disabled={loading}
              className="px-3 py-2 rounded-xl bg-[#1a2230] border border-[#2b3545] text-xs font-semibold text-[#cbd5e1] flex items-center gap-1.5 cursor-pointer hover:bg-[#232e42]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handlePublishAll}
              disabled={publishingAll || loading}
              className="px-3.5 py-2 rounded-xl bg-[#3b699e] hover:bg-[#4b7cb5] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{publishingAll ? 'Menerbitkan...' : 'Publish Massal'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            { label: 'Staf Aktif', value: stats.total },
            { label: 'Sudah Ada Gaji', value: `${stats.configured} / ${stats.total}` },
            { label: 'Slip Terbit', value: `${stats.published} / ${stats.total}` },
            { label: 'Total THP Estimasi', value: formatRp(stats.totalThp) }
          ].map((c) => (
            <div key={c.label} className="rounded-xl border border-[#242c38] bg-[#0f141c] p-3">
              <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#8292a8]">{c.label}</div>
              <div className="mt-1 text-sm sm:text-base font-bold text-[#e6ecf5] tabular-nums">{c.value}</div>
            </div>
          ))}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[#708198] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama staf, kode, atau divisi..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#0e1218] border border-[#2b3545] text-xs text-[#e6ecf5] placeholder-[#64748b]"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#eb7663]/40 bg-[#1c1618] p-3 text-xs text-[#f2a296] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="rounded-2xl border border-[#242c38] bg-[#141922] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0f141c] border-b border-[#242c38] text-[#8ea0b8] uppercase text-[10.5px] tracking-wide">
              <tr>
                <th className="py-3 px-3.5">Staf (klik untuk detail THP)</th>
                <th className="py-3 px-2.5 text-center">Hadir</th>
                <th className="py-3 px-2.5 text-right">Gaji Pokok</th>
                <th className="py-3 px-2.5 text-right">Tunj. + Hadir + Makan</th>
                <th className="py-3 px-2.5 text-center">Status Slip</th>
                <th className="py-3 px-2.5 text-right">THP</th>
                <th className="py-3 px-3.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1f2733]">
              {loading ? (
                <tr><td colSpan={7} className="py-10 text-center text-[#8292a8]">Menghitung live preview gaji...</td></tr>
              ) : filteredStaff.length === 0 ? (
                <tr><td colSpan={7} className="py-10 text-center text-[#8292a8]">Tidak ada staf yang cocok.</td></tr>
              ) : filteredStaff.map((s) => {
                const key = getStaffKey(s);
                const prof = profiles[key] || profiles[s.id] || {};
                const ps = previewMap[key] || previewMap[s.id] || null;
                const extraAllow = (Number(prof.allowance) || 0) + (Number(prof.attendanceAllowance) || 0) + (Number(prof.mealAllowance) || 0);
                const hasBase = Number(prof.baseSalary) > 0;
                return (
                  <tr key={key} className="hover:bg-[#19202c]">
                    <td className="py-2.5 px-3.5">
                      <button
                        type="button"
                        onClick={() => setDetailTarget(s)}
                        className="text-left group cursor-pointer"
                      >
                        <div className="font-semibold text-[#9ec4ed] group-hover:underline flex items-center gap-1.5">
                          <span>{s.name}</span>
                          <Calculator className="w-3 h-3 opacity-70" />
                        </div>
                        <div className="text-[10.5px] text-[#8292a8]">{s.venue} · {s.division || s.role} · {key}</div>
                      </button>
                    </td>
                    <td className="py-2.5 px-2.5 text-center tabular-nums text-[#cbd5e1]">
                      <div>{ps?.breakdown?.workDays ?? ps?.metrics?.effectiveWorkDays ?? 0} hr</div>
                      {(ps?.breakdown?.cappedDays || 0) > 0 && (
                        <div className="text-[9.5px] text-[#7fa7d6]">aktual {ps.breakdown.rawWorkDays} hr</div>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums text-[#cbd5e1]">
                      {hasBase ? formatRp(prof.baseSalary) : <span className="text-[#eb7663]">Belum diisi</span>}
                    </td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums text-[#94a3b8]">{formatRp(extraAllow)}</td>
                    <td className="py-2.5 px-2.5 text-center">
                      {ps?.status === 'PUBLISHED' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border border-[#3c638c] bg-[#17283b] text-[#9ec4ed]">
                          <CheckCircle2 className="w-3 h-3" /> Terbit
                        </span>
                      ) : ps?.status === 'DRAFT' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border border-[#3a4250] bg-[#1c212b] text-[#cbd5e1]">
                          <Clock className="w-3 h-3" /> Draft
                        </span>
                      ) : (
                        <span className="text-[10.5px] text-[#64748b]">Preview</span>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums font-bold text-[#e6ecf5]">
                      {hasBase && ps?.breakdown?.thp != null ? (
                        <button type="button" onClick={() => setDetailTarget(s)} className="hover:underline cursor-pointer">
                          {formatRp(ps.breakdown.thp)}
                        </button>
                      ) : '—'}
                    </td>
                    <td className="py-2.5 px-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditor(s)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#1e293b] hover:bg-[#2a3952] border border-[#334155] text-[11px] font-semibold text-[#e2e8f0] cursor-pointer"
                        >
                          Atur / Terbitkan
                        </button>
                        {ps?.status === 'PUBLISHED' && ps?.isSaved && (
                          <button
                            type="button"
                            onClick={() => handleUnpublishPayslip(ps)}
                            title="Tarik kembali (Unpublish) ke Draft"
                            className="px-2 py-1.5 rounded-lg border border-[#3c638c] bg-[#17283b] hover:bg-[#1f354f] text-[11px] font-semibold text-[#9ec4ed] flex items-center gap-1 cursor-pointer"
                          >
                            <Undo2 className="w-3 h-3" />
                            <span>Tarik</span>
                          </button>
                        )}
                        {ps?.isSaved && (
                          <button
                            type="button"
                            onClick={() => handleDeletePayslip(ps)}
                            title="Hapus slip tersimpan periode ini"
                            className="p-1.5 rounded-lg border border-[#334155] text-[#94a3b8] hover:text-[#eb7663] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {detailTarget && detailSnap && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[#2b3545] bg-[#141922] p-5 space-y-4 text-xs text-[#e6ecf5]">
            <div className="flex items-start justify-between gap-2 border-b border-[#242c38] pb-3">
              <div>
                <h3 className="text-base font-bold">Jejak Perhitungan Gaji — {detailTarget.name}</h3>
                <p className="text-[11px] text-[#8ea0b8]">
                  {detailTarget.venue} · {detailTarget.division || detailTarget.role} · Periode {periodKey} ({detailSnap.startDate} s/d {detailSnap.endDate})
                </p>
              </div>
              <button type="button" onClick={() => setDetailTarget(null)} className="p-1.5 rounded-lg hover:bg-[#1e2633] text-[#94a3b8] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl border border-[#242c38] bg-[#0f141c] p-3.5 space-y-2">
              <div className="flex justify-between text-[#cbd5e1]">
                <span>Gaji Pokok ({db.divisorDays || 26} hr)</span>
                <span className="tabular-nums">{formatRp(db.baseSalary)}</span>
              </div>
              <div className="flex justify-between text-[#94a3b8]">
                <span>+ Tunjangan</span>
                <span className="tabular-nums">{formatRp(db.allowance)}</span>
              </div>
              <div className="flex justify-between text-[#94a3b8]">
                <span>+ Uang Kehadiran ({db.divisorDays || 26} hr × {formatRp(db.dailyAttendanceRate || 15000)})</span>
                <span className="tabular-nums">{formatRp(db.attendanceAllowanceBase ?? db.attendanceAllowance)}</span>
              </div>
              {(db.mealAllowance || 0) > 0 && (
                <div className="flex justify-between text-[#94a3b8]">
                  <span>+ Uang Makan</span>
                  <span className="tabular-nums">{formatRp(db.mealAllowance)}</span>
                </div>
              )}
              <div className="pt-1.5 pb-1.5 border-y border-[#1f2733] flex justify-between font-bold text-[#e6ecf5]">
                <span>= Total Gaji (Expected)</span>
                <span className="tabular-nums">{formatRp(db.expectedTotalSalary ?? ((db.baseSalary || 0) + (db.allowance || 0) + (db.attendanceAllowanceBase ?? db.attendanceAllowance ?? 0) + (db.mealAllowance || 0)))}</span>
              </div>
              {(db.unpaidLeaveDeduction || 0) < 0 && (
                <div className="flex justify-between">
                  <span className="text-[#94a3b8]">
                    − Potongan Unpaid Leave (Pokok {db.unpaidLeaveDaysGap ?? 0} hr
                    {(db.attendanceLeaveDaysGap || 0) !== (db.unpaidLeaveDaysGap || 0) ? `, Hadir ${db.attendanceLeaveDaysGap} hr` : ''})
                  </span>
                  <span className="tabular-nums text-[#eb7663]">{formatRp(db.unpaidLeaveDeduction)}</span>
                </div>
              )}
              {(db.cappedDays || 0) > 0 && (
                <div className="text-[10.5px] text-[#7fa7d6]">
                  Catatan: {db.rawWorkDays} hr hadir dibatasi maks {db.maxPaidDays ?? 26} hr
                  {(db.approvedUnpaidLeaveDays || 0) > 0 ? ` − ${db.approvedUnpaidLeaveDays} hr Izin ACC = ${db.workDays} hr dibayar` : ` = ${db.workDays} hr dibayar`}
                </div>
              )}
              {(db.overtimeMinutes || 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#94a3b8]">+ Lembur ({db.overtimeHours} jam × {formatRp(db.overtimeRatePerHour || 15000)})</span>
                  <span className="tabular-nums text-[#9ec4ed]">{formatRp(db.overtimePay)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-[#94a3b8]">− Potongan Telat ({db.totalLateMinutes || 0} menit)</span>
                <span className="tabular-nums text-[#eb7663]">{formatRp(db.lateDeduction)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#94a3b8]">− Kasbon</span>
                <span className="tabular-nums text-[#eb7663]">{(db.kasbon || 0) > 0 ? `-${formatRp(db.kasbon)}` : 'Rp 0'}</span>
              </div>
              <div className="pt-2.5 mt-1 border-t border-[#242c38] flex justify-between items-center text-sm font-bold">
                <span>= Take Home Pay (THP)</span>
                <span className="text-[#9ec4ed] tabular-nums">{formatRp(db.thp)}</span>
              </div>
              <div className="flex justify-between text-[11px] pt-1 text-[#8292a8]">
                <span>Info Poin ({(db.totalPoints || 0) > 0 ? `+${db.totalPoints}` : (db.totalPoints || 0)} poin · di luar THP)</span>
                <span className={`tabular-nums ${(db.pointAdjustment || 0) < 0 ? 'text-[#eb7663]' : 'text-[#9ec4ed]'}`}>
                  {formatRp(db.pointAdjustment)}
                </span>
              </div>
            </div>

            {(dm.overtimeItems?.length > 0 || dm.lateItems?.length > 0 || dm.pointItems?.length > 0 || dm.unpaidLeaveItems?.length > 0 || dm.paidLeaveItems?.length > 0) && (
              <div className="space-y-3">
                {dm.overtimeItems?.length > 0 && (
                  <div className="rounded-xl border border-[#242c38] bg-[#0f141c] p-3 space-y-1.5">
                    <div className="font-semibold text-[#9ec4ed]">Rincian Lembur ({dm.overtimeHours} jam)</div>
                    {dm.overtimeItems.map((it, i) => (
                      <div key={i} className="flex justify-between gap-2 text-[11px] text-[#94a3b8]">
                        <span className="truncate">{it.date} · {it.reason || '-'} ({it.status})</span>
                        <span className="text-[#9ec4ed] tabular-nums shrink-0">{it.hours} jam</span>
                      </div>
                    ))}
                  </div>
                )}
                {dm.lateItems?.length > 0 && (
                  <div className="rounded-xl border border-[#242c38] bg-[#0f141c] p-3 space-y-1.5">
                    <div className="font-semibold text-[#cbd5e1]">Rincian Keterlambatan ({dm.lateItems.length}x)</div>
                    {dm.lateItems.map((it, i) => (
                      <div key={i} className="flex justify-between text-[11px] text-[#94a3b8]">
                        <span>{it.date}{it.reason ? ` · ${it.reason}` : ''}</span>
                        <span className="text-[#eb7663] tabular-nums">{it.minutes} mnt</span>
                      </div>
                    ))}
                  </div>
                )}
                {dm.pointItems?.length > 0 && (
                  <div className="rounded-xl border border-[#242c38] bg-[#0f141c] p-3 space-y-1.5">
                    <div className="font-semibold text-[#cbd5e1]">Rincian Poin ({dm.pointItems.length} entri)</div>
                    {dm.pointItems.map((it, i) => (
                      <div key={i} className="flex justify-between gap-2 text-[11px] text-[#94a3b8]">
                        <span className="truncate">{it.date} · {it.reason || '-'}</span>
                        <span className={`tabular-nums shrink-0 ${it.points < 0 ? 'text-[#eb7663]' : 'text-[#9ec4ed]'}`}>
                          {it.points > 0 ? `+${it.points}` : it.points}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {dm.paidLeaveItems?.length > 0 && (
                  <div className="rounded-xl border border-[#242c38] bg-[#0f141c] p-3 space-y-1.5">
                    <div className="font-semibold text-[#9ec4ed]">Cuti — Paid Leave ({dm.paidLeaveDays} hari)</div>
                    {dm.paidLeaveItems.map((it, i) => (
                      <div key={i} className="flex justify-between gap-2 text-[11px] text-[#94a3b8]">
                        <span>{it.startDate === it.endDate ? it.startDate : `${it.startDate} s/d ${it.endDate}`} · {it.kind} ({it.status})</span>
                        <span className="tabular-nums shrink-0 text-[#9ec4ed]">{it.days} hr</span>
                      </div>
                    ))}
                  </div>
                )}
                {dm.unpaidLeaveItems?.length > 0 && (
                  <div className="rounded-xl border border-[#242c38] bg-[#0f141c] p-3 space-y-1.5">
                    <div className="font-semibold text-[#cbd5e1]">Izin / Sakit — Unpaid Leave ({dm.unpaidLeaveDays} hari)</div>
                    {dm.unpaidLeaveItems.map((it, i) => (
                      <div key={i} className="space-y-0.5 text-[11px] text-[#94a3b8]">
                        <div className="flex justify-between gap-2">
                          <span>{it.startDate === it.endDate ? it.startDate : `${it.startDate} s/d ${it.endDate}`} · {it.kind} ({it.status})</span>
                          <span className="tabular-nums shrink-0 text-[#eb7663]">{it.days} hr</span>
                        </div>
                        {it.alphaDates?.length > 0 && (
                          <div className="text-[10px] text-[#eb7663] pl-2">ALPHA (tidak hadir): {it.alphaDates.join(', ')}</div>
                        )}
                        {it.workedDates?.length > 0 && (
                          <div className="text-[10px] text-[#9ec4ed] pl-2">Tetap masuk ≥9 jam (1 hr kerja): {it.workedDates.join(', ')}</div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[#242c38]">
              {detailSnap.status === 'PUBLISHED' && detailSnap.isSaved && (
                <button
                  type="button"
                  onClick={() => handleUnpublishPayslip(detailSnap)}
                  className="px-3.5 py-2 rounded-xl border border-[#3c638c] bg-[#17283b] text-xs font-semibold text-[#9ec4ed] flex items-center gap-1.5 cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" /> Tarik Slip
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-[#2b3545] text-xs font-semibold text-[#94a3b8] cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => openEditor(detailTarget)}
                className="px-3.5 py-2 rounded-xl bg-[#3b699e] hover:bg-[#4b7cb5] text-xs font-bold text-white cursor-pointer"
              >
                Atur / Terbitkan Slip
              </button>
            </div>
          </div>
        </div>
      )}

      {editingStaff && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-[#2b3545] bg-[#141922] p-5 space-y-4">
            <div>
              <h3 className="text-base font-bold text-[#e6ecf5]">Atur Gaji &amp; Slip — {editingStaff.name}</h3>
              <p className="text-xs text-[#8292a8]">{editingStaff.venue} · {editingStaff.division || editingStaff.role} · Periode {periodKey}</p>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              {[
                { key: 'baseSalary', label: 'Gaji Pokok (dibagi 26)' },
                { key: 'allowance', label: 'Tunjangan (utuh)' },
                { key: 'attendanceAllowance', label: 'Kehadiran (utuh)' },
                { key: 'mealAllowance', label: 'Uang Makan (utuh)' },
                { key: 'kasbon', label: `Kasbon Periode ${periodKey}` }
              ].map((f) => (
                <label key={f.key} className="space-y-1">
                  <span className="text-[#94a3b8] font-semibold">{f.label}</span>
                  <input
                    type="number"
                    min="0"
                    value={formState[f.key]}
                    onChange={(e) => setFormState((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-[#0e1218] border border-[#2b3545] text-[#e6ecf5] tabular-nums"
                  />
                </label>
              ))}
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-[#94a3b8] font-semibold">Catatan Slip (Opsional)</span>
              <textarea
                rows={2}
                value={formState.notes}
                onChange={(e) => setFormState((prev) => ({ ...prev, notes: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[#0e1218] border border-[#2b3545] text-[#e6ecf5]"
              />
            </label>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#242c38]">
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                className="px-3.5 py-2 rounded-xl border border-[#2b3545] text-xs font-semibold text-[#94a3b8] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={Boolean(savingKey)}
                onClick={() => handleSaveProfile(null)}
                className="px-3.5 py-2 rounded-xl bg-[#1e293b] border border-[#334155] text-xs font-semibold text-[#e2e8f0] flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> Simpan Profil
              </button>
              <button
                type="button"
                disabled={Boolean(savingKey)}
                onClick={() => handleSaveProfile('DRAFT')}
                className="px-3.5 py-2 rounded-xl bg-[#273244] border border-[#3a4a63] text-xs font-semibold text-[#e2e8f0] cursor-pointer"
              >
                Simpan Draft
              </button>
              <button
                type="button"
                disabled={Boolean(savingKey)}
                onClick={() => handleSaveProfile('PUBLISHED')}
                className="px-3.5 py-2 rounded-xl bg-[#3b699e] hover:bg-[#4b7cb5] text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" /> Terbitkan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
