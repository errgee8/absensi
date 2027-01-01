import React, { useState, useEffect, useMemo } from 'react';
import { Wallet, Send, Save, RefreshCw, Search, Trash2, CheckCircle2, Clock, AlertCircle, Lock } from 'lucide-react';
import { getPayrollProfiles, savePayrollProfile, getPayslips, savePayslip, publishAllPayslips, deletePayslip, getStaffList } from '../../utils/api';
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
  const [payslips, setPayslips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [savingKey, setSavingKey] = useState('');
  const [publishingAll, setPublishingAll] = useState(false);

  const [editingStaff, setEditingStaff] = useState(null);
  const [formState, setFormState] = useState({
    baseSalary: 0,
    allowance: 0,
    attendanceAllowance: 0,
    mealAllowance: 0,
    serviceCharge: 0,
    kasbon: 0,
    notes: ''
  });

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [st, profs, slips] = await Promise.all([
        getStaffList().catch(() => []),
        getPayrollProfiles(managerPin),
        getPayslips({ periodKey }, managerPin)
      ]);
      const active = (Array.isArray(st) ? st : []).filter(
        (s) => s && s.is_active !== false && s.is_active !== 0 && String(s.name || '').toLowerCase() !== 'testt' && !String(s.division || '').toLowerCase().includes('view only')
      );
      setStaffList(active);
      setProfiles(profs || {});
      setPayslips(Array.isArray(slips) ? slips : []);
    } catch (e) {
      setError(e.message || 'Gagal memuat data gaji');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [periodKey]);

  const payslipMap = useMemo(() => {
    const map = {};
    for (const ps of payslips) {
      if (ps?.staffId) map[String(ps.staffId)] = ps;
      if (ps?.staffUuid) map[String(ps.staffUuid)] = ps;
    }
    return map;
  }, [payslips]);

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
      const ps = payslipMap[key] || payslipMap[s.id];
      if (ps?.status === 'PUBLISHED') published += 1;
      if (ps?.breakdown?.thp) totalThp += Number(ps.breakdown.thp);
    }
    return { total: filteredStaff.length, configured, published, totalThp };
  }, [filteredStaff, profiles, payslipMap]);

  const openEditor = (staff) => {
    const key = getStaffKey(staff);
    const prof = profiles[key] || profiles[staff.id] || {};
    const ps = payslipMap[key] || payslipMap[staff.id] || null;
    setEditingStaff(staff);
    setFormState({
      baseSalary: Number(prof.baseSalary || 0),
      allowance: Number(prof.allowance || 0),
      attendanceAllowance: Number(prof.attendanceAllowance || 0),
      mealAllowance: Number(prof.mealAllowance || 0),
      serviceCharge: Number(prof.serviceCharge || 0),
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
          serviceCharge: Number(formState.serviceCharge) || 0,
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

  const handleDeletePayslip = async (ps) => {
    if (!ps?.id || !window.confirm(`Hapus slip gaji ${ps.staffName} (${ps.periodKey})?`)) return;
    try {
      await deletePayslip(ps.id, managerPin);
      showToast(`Slip gaji ${ps.staffName} dihapus.`, 'success');
      await loadAll();
    } catch (e) {
      showToast(e.message || 'Gagal menghapus slip gaji', 'error');
    }
  };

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
              Rumus: <span className="text-[#cbd5e1]">(Gaji Pokok ÷ 26 × Hari Kerja)</span> + Tunjangan + Kehadiran + Uang Makan + SC + Poin − Telat − Kasbon.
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
            { label: 'Total THP Terhitung', value: formatRp(stats.totalThp) }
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
                <th className="py-3 px-3.5">Staf</th>
                <th className="py-3 px-2.5 text-right">Gaji Pokok</th>
                <th className="py-3 px-2.5 text-right">Tunjangan + Hadir + Makan</th>
                <th className="py-3 px-2.5 text-right">SC Default</th>
                <th className="py-3 px-2.5 text-center">Status Slip</th>
                <th className="py-3 px-2.5 text-right">THP</th>
                <th className="py-3 px-3.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1f2733]">
              {loading ? (
                <tr><td colSpan={7} className="py-10 text-center text-[#8292a8]">Memuat data gaji...</td></tr>
              ) : filteredStaff.length === 0 ? (
                <tr><td colSpan={7} className="py-10 text-center text-[#8292a8]">Tidak ada staf yang cocok.</td></tr>
              ) : filteredStaff.map((s) => {
                const key = getStaffKey(s);
                const prof = profiles[key] || profiles[s.id] || {};
                const ps = payslipMap[key] || payslipMap[s.id] || null;
                const extraAllow = (Number(prof.allowance) || 0) + (Number(prof.attendanceAllowance) || 0) + (Number(prof.mealAllowance) || 0);
                return (
                  <tr key={key} className="hover:bg-[#19202c]">
                    <td className="py-2.5 px-3.5">
                      <div className="font-semibold text-[#e6ecf5]">{s.name}</div>
                      <div className="text-[10.5px] text-[#8292a8]">{s.venue} · {s.division || s.role} · {key}</div>
                    </td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums text-[#cbd5e1]">
                      {Number(prof.baseSalary) > 0 ? formatRp(prof.baseSalary) : <span className="text-[#eb7663]">Belum diisi</span>}
                    </td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums text-[#94a3b8]">{formatRp(extraAllow)}</td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums text-[#94a3b8]">{formatRp(prof.serviceCharge || 0)}</td>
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
                        <span className="text-[10.5px] text-[#64748b]">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums font-bold text-[#e6ecf5]">
                      {ps?.breakdown?.thp != null ? formatRp(ps.breakdown.thp) : '—'}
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
                        {ps && (
                          <button
                            type="button"
                            onClick={() => handleDeletePayslip(ps)}
                            title="Hapus slip periode ini"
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
                { key: 'serviceCharge', label: 'Bonus Service Charge (utuh)' },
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
