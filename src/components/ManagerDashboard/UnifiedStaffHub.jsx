import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Search,
  UserPlus,
  Eye,
  EyeOff,
  Star,
  X,
  KeyRound,
  Shield,
  IdCard,
  History,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Power,
  RefreshCw,
  Save,
  Pencil,
  Ban
} from 'lucide-react';
import {
  getAdminStaffList,
  getRosterCaptains,
  setRosterCaptainStatus,
  getManagerStaffBiodata,
  getPoints,
  createStaff,
  resetStaffPin,
  toggleStaffStatus,
  deleteStaff,
  updateStaffAssignmentApi,
  updateStaffNameApi,
  getAdminStaffBlocks,
  setStaffBlock,
  removeStaffBlock
} from '../../utils/api';
import { getOperationalDateYMD } from '../../utils/time';
import { getSignedPointValue } from '../../utils/pointsHelper';
import { isShiftUnexcusedLate } from '../../utils/staffMetrics';
import { subscribeDataMutated } from '../../utils/dataSync';
import { showToast } from '../Common/Toast';
import StaffAuditTab from './StaffAuditTab';

const VENUE_OPTIONS = ['LuckyCat', 'JP Karaoke'];
const DIVISION_OPTIONS = ['Server', 'Cashier', 'Bar', 'Kitchen', 'Cleaning Service', 'Storage Staff', 'Sound / Operator', 'Management'];

function isBiodataComplete(b) {
  return Boolean(b?.no_ktp && b?.nama_lengkap && b?.nomor_rekening && b?.foto_ktp_url && b?.alamat_sekarang && b?.telp_darurat);
}

export default function UnifiedStaffHub({
  shifts = [],
  schedules = [],
  adminAuth,
  globalVenue = 'ALL',
  isReadOnly = false,
  initialStaff = null,
  onInspectPhoto,
  onReviewLateModal,
  onGiveOvertime,
  onDataChanged
}) {
  const [staffList, setStaffList] = useState([]);
  const [captainIds, setCaptainIds] = useState([]);
  const [biodataMap, setBiodataMap] = useState({});
  const [pointsList, setPointsList] = useState([]);
  const [blocksMap, setBlocksMap] = useState({});
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [venueFilter, setVenueFilter] = useState(globalVenue || 'ALL');
  const [quickFilter, setQuickFilter] = useState('ALL');
  const [revealedPins, setRevealedPins] = useState({});

  const [drawerStaff, setDrawerStaff] = useState(null);
  const [drawerTab, setDrawerTab] = useState('JEJAK');
  const [busyId, setBusyId] = useState(null);

  const [editName, setEditName] = useState('');
  const [editVenue, setEditVenue] = useState('');
  const [editDivision, setEditDivision] = useState('');
  const [editRole, setEditRole] = useState('Staff');
  const [newPinInput, setNewPinInput] = useState('');
  const todayOpYmd = useMemo(() => getOperationalDateYMD(), []);
  const [blockStart, setBlockStart] = useState(() => getOperationalDateYMD());
  const [blockEnd, setBlockEnd] = useState(() => getOperationalDateYMD());
  const [blockReason, setBlockReason] = useState('');

  const [showAddModal, setShowAddModal] = useState(false);
  const [addForm, setAddForm] = useState({ name: '', venue: 'LuckyCat', division: 'Server', role: 'Staff', pin: '' });

  useEffect(() => {
    setVenueFilter(globalVenue || 'ALL');
  }, [globalVenue]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sList, caps, bio, pts, blk] = await Promise.all([
        getAdminStaffList().catch(() => []),
        getRosterCaptains().catch(() => []),
        getManagerStaffBiodata().catch(() => ({})),
        getPoints({ cycleKey: 'CURRENT' }).catch(() => ({ points: [] })),
        getAdminStaffBlocks().catch(() => ({}))
      ]);
      const cleanStaff = (Array.isArray(sList) ? sList : []).filter(
        (s) => String(s.name || '').trim().toLowerCase() !== 'testt' && String(s.pin || '').trim() !== '9399'
      );
      setStaffList(cleanStaff);
      setCaptainIds(Array.isArray(caps) ? caps.map(String) : []);
      setBiodataMap(bio && typeof bio === 'object' ? (bio.byStaffId || bio) : {});
      setPointsList(Array.isArray(pts?.points) ? pts.points : []);
      setBlocksMap(blk && typeof blk === 'object' ? blk : {});
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
    const unsub = subscribeDataMutated(['STAFF', 'POINTS', 'SHIFTS'], () => {
      loadAll();
    });
    return unsub;
  }, [loadAll]);

  useEffect(() => {
    if (initialStaff && staffList.length > 0) {
      const found = staffList.find(
        (s) =>
          String(s.id) === String(initialStaff.id) ||
          (initialStaff.uuid && String(s.uuid) === String(initialStaff.uuid)) ||
          (initialStaff.name && String(s.name).toLowerCase() === String(initialStaff.name).toLowerCase())
      );
      if (found) {
        openDrawer(found, 'JEJAK');
      }
    }
  }, [initialStaff, staffList]);

  const captainSet = useMemo(() => new Set(captainIds.map(String)), [captainIds]);

  const enrichedStaff = useMemo(() => {
    return staffList.map((st) => {
      const idStr = String(st.id);
      const uuidStr = st.uuid ? String(st.uuid) : '';
      const isCap = captainSet.has(idStr) || (uuidStr && captainSet.has(uuidStr)) || Boolean(st.is_captain);
      const bio = biodataMap[idStr] || (uuidStr ? biodataMap[uuidStr] : null) || null;
      const bioOk = isBiodataComplete(bio);

      const totalPoints = pointsList
        .filter(
          (p) =>
            String(p.staff_id) === idStr ||
            String(p.staff_uuid || '') === idStr ||
            (uuidStr && (String(p.staff_id) === uuidStr || String(p.staff_uuid || '') === uuidStr))
        )
        .reduce((acc, p) => acc + getSignedPointValue(p), 0);

      const todayShift = (shifts || []).find(
        (sh) =>
          String(sh.staff_id) === idStr ||
          (uuidStr && String(sh.staff_id) === uuidStr) ||
          String(sh.staff_name || '').trim().toLowerCase() === String(st.name || '').trim().toLowerCase()
      );

      const blockEntry = blocksMap[idStr] || (uuidStr ? blocksMap[uuidStr] : null) || null;
      const isBlockedToday = Boolean(
        blockEntry?.startDate &&
        blockEntry?.endDate &&
        blockEntry.startDate <= todayOpYmd &&
        todayOpYmd <= blockEntry.endDate
      );

      let statusLabel = 'Belum masuk';
      let statusTone = 'bg-slate-100 text-slate-600';
      if (!st.is_active) {
        statusLabel = 'Nonaktif';
        statusTone = 'bg-rose-50 text-rose-700';
      } else if (isBlockedToday) {
        statusLabel = 'Diblokir';
        statusTone = 'bg-rose-100 text-rose-800 border border-rose-300';
      } else if (todayShift) {
        const co = todayShift.checkout_time || todayShift.check_out_time;
        if (co) {
          statusLabel = 'Selesai';
          statusTone = 'bg-sky-50 text-sky-700';
        } else if (todayShift.break_status === 'ON_BREAK') {
          statusLabel = 'Istirahat';
          statusTone = 'bg-amber-50 text-amber-800';
        } else if (isShiftUnexcusedLate(todayShift)) {
          statusLabel = 'Telat';
          statusTone = 'bg-rose-50 text-rose-700';
        } else {
          statusLabel = 'On Duty';
          statusTone = 'bg-emerald-50 text-emerald-700';
        }
      }

      return {
        ...st,
        isCap,
        bio,
        bioOk,
        totalPoints: Math.round(totalPoints * 100) / 100,
        blockEntry,
        isBlockedToday,
        statusLabel,
        statusTone
      };
    });
  }, [staffList, captainSet, biodataMap, pointsList, shifts, blocksMap, todayOpYmd]);

  const counts = useMemo(() => {
    const active = enrichedStaff.filter((s) => s.is_active !== 0);
    return {
      all: active.length,
      captains: active.filter((s) => s.isCap).length,
      incompleteBio: active.filter((s) => !s.bioOk).length,
      inactive: enrichedStaff.filter((s) => s.is_active === 0).length
    };
  }, [enrichedStaff]);

  const filteredStaff = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedStaff
      .filter((st) => {
        if (quickFilter === 'INACTIVE') {
          if (st.is_active !== 0) return false;
        } else {
          if (st.is_active === 0) return false;
        }
        if (venueFilter !== 'ALL') {
          const sv = String(st.venue || '').replace(/\s+/g, '').toLowerCase();
          const fv = String(venueFilter).replace(/\s+/g, '').toLowerCase();
          if (sv !== fv) return false;
        }
        if (quickFilter === 'CAPTAIN' && !st.isCap) return false;
        if (quickFilter === 'INCOMPLETE_BIO' && st.bioOk) return false;
        if (q) {
          const hay = `${st.name} ${st.division} ${st.venue} ${st.id} ${st.role || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }, [enrichedStaff, search, venueFilter, quickFilter]);

  const openDrawer = (st, tab = 'JEJAK') => {
    setDrawerStaff(st);
    setDrawerTab(tab);
    setEditName(st.name || '');
    setEditVenue(st.venue || 'LuckyCat');
    setEditDivision(st.division || 'Server');
    setEditRole(st.role || 'Staff');
    setNewPinInput('');
    setBlockStart(st.blockEntry?.startDate || todayOpYmd);
    setBlockEnd(st.blockEntry?.endDate || todayOpYmd);
    setBlockReason(st.blockEntry?.reason || '');
  };

  const handleSaveName = async () => {
    if (!drawerStaff || isReadOnly) return;
    const clean = editName.trim();
    if (!clean || clean.length < 2) {
      showToast('Nama staf minimal 2 karakter.', 'error');
      return;
    }
    if (clean === (drawerStaff.name || '').trim()) {
      showToast('Nama tidak berubah.', 'info');
      return;
    }
    setBusyId('rename');
    try {
      const res = await updateStaffNameApi(drawerStaff.id, clean);
      const synced = Number(res?.updatedSnapshots || 0);
      showToast(`Nama "${drawerStaff.name}" diubah menjadi "${clean}"${synced > 0 ? ` (${synced} riwayat disinkronkan)` : ''}.`, 'success');
      await loadAll();
      setDrawerStaff((prev) => prev ? { ...prev, name: clean } : prev);
      if (onDataChanged) onDataChanged();
    } catch (err) {
      showToast(err.message || 'Gagal mengubah nama staf.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveBlock = async () => {
    if (!drawerStaff || isReadOnly) return;
    if (!blockStart || !blockEnd || blockEnd < blockStart) {
      showToast('Tanggal selesai tidak boleh lebih awal dari tanggal mulai.', 'error');
      return;
    }
    setBusyId('block');
    try {
      await setStaffBlock({
        staffId: drawerStaff.id,
        staffUuid: drawerStaff.uuid || null,
        staffName: drawerStaff.name,
        startDate: blockStart,
        endDate: blockEnd,
        reason: blockReason.trim()
      });
      showToast(`Absen masuk & keluar ${drawerStaff.name} diblokir ${blockStart} s/d ${blockEnd}.`, 'success');
      await loadAll();
      setDrawerStaff((prev) => prev ? {
        ...prev,
        blockEntry: { startDate: blockStart, endDate: blockEnd, reason: blockReason.trim() },
        isBlockedToday: blockStart <= todayOpYmd && todayOpYmd <= blockEnd
      } : prev);
      if (onDataChanged) onDataChanged();
    } catch (err) {
      showToast(err.message || 'Gagal memblokir staf', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveBlock = async () => {
    if (!drawerStaff || isReadOnly) return;
    setBusyId('unblock');
    try {
      await removeStaffBlock(drawerStaff.id);
      showToast(`Blokir absen ${drawerStaff.name} berhasil dibuka.`, 'success');
      await loadAll();
      setBlockReason('');
      setDrawerStaff((prev) => prev ? { ...prev, blockEntry: null, isBlockedToday: false } : prev);
      if (onDataChanged) onDataChanged();
    } catch (err) {
      showToast(err.message || 'Gagal membuka blokir staf', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleCaptain = async (st, e) => {
    if (e) e.stopPropagation();
    if (isReadOnly) return;
    setBusyId(`cap_${st.id}`);
    try {
      const next = !st.isCap;
      await setRosterCaptainStatus({ staffId: st.id, isCaptain: next });
      showToast(next ? `${st.name} dijadikan Captain Roster.` : `Hak Captain ${st.name} dicabut.`, 'success');
      await loadAll();
      if (onDataChanged) onDataChanged();
    } catch (err) {
      showToast(err.message || 'Gagal ubah status Captain', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveAssignment = async () => {
    if (!drawerStaff || isReadOnly) return;
    setBusyId('assign');
    try {
      await updateStaffAssignmentApi(drawerStaff.id, {
        venue: editVenue,
        division: editDivision,
        role: editRole
      });
      showToast(`Penempatan ${drawerStaff.name} diperbarui!`, 'success');
      await loadAll();
      setDrawerStaff((prev) => (prev ? { ...prev, venue: editVenue, division: editDivision, role: editRole } : null));
      if (onDataChanged) onDataChanged();
    } catch (err) {
      showToast(err.message || 'Gagal menyimpan penempatan', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetPin = async () => {
    if (!drawerStaff || isReadOnly || !newPinInput.trim()) return;
    setBusyId('pin');
    try {
      await resetStaffPin(drawerStaff.id, newPinInput.trim());
      showToast(`PIN ${drawerStaff.name} berhasil diubah!`, 'success');
      setNewPinInput('');
      await loadAll();
    } catch (err) {
      showToast(err.message || 'Gagal reset PIN', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = async () => {
    if (!drawerStaff || isReadOnly) return;
    setBusyId('active');
    try {
      const next = drawerStaff.is_active === 0 ? 1 : 0;
      await toggleStaffStatus(drawerStaff.id, next);
      showToast(next ? `${drawerStaff.name} diaktifkan.` : `${drawerStaff.name} dinonaktifkan.`, 'success');
      await loadAll();
      setDrawerStaff((prev) => (prev ? { ...prev, is_active: next } : null));
      if (onDataChanged) onDataChanged();
    } catch (err) {
      showToast(err.message || 'Gagal mengubah status', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteStaff = async () => {
    if (!drawerStaff || isReadOnly) return;
    if (!window.confirm(`Hapus permanen data staf ${drawerStaff.name}?`)) return;
    setBusyId('del');
    try {
      await deleteStaff(drawerStaff.id);
      showToast(`${drawerStaff.name} dihapus.`, 'success');
      setDrawerStaff(null);
      await loadAll();
      if (onDataChanged) onDataChanged();
    } catch (err) {
      showToast(err.message || 'Gagal menghapus staf', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateStaff = async (e) => {
    e.preventDefault();
    if (!addForm.name.trim()) return;
    setBusyId('create');
    try {
      await createStaff({
        name: addForm.name.trim(),
        venue: addForm.venue,
        division: addForm.division,
        role: addForm.role,
        pin: addForm.pin.trim() || undefined
      });
      showToast(`Staf baru ${addForm.name} berhasil ditambahkan!`, 'success');
      setShowAddModal(false);
      setAddForm({ name: '', venue: 'LuckyCat', division: 'Server', role: 'Staff', pin: '' });
      await loadAll();
      if (onDataChanged) onDataChanged();
    } catch (err) {
      showToast(err.message || 'Gagal menambah staf', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-3.5 animate-fade-in">
      <div className="bg-white border border-[#E7E5DE] rounded-2xl p-3.5 sm:p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="text-base sm:text-lg font-black text-[#18181B]">
              Manajemen Staf ({counts.all})
            </h2>
            <p className="text-[11px] text-[#71716A]">
              Klik baris staf untuk membuka Profil 360° (Jejak Tanggal, Data Diri, Akses &amp; PIN).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadAll}
              className="p-2 rounded-xl bg-[#FAF9F6] hover:bg-[#EFECE4] border border-[#E7E5DE] text-[#52524B] cursor-pointer"
              title="Muat ulang"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            {!isReadOnly && (
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="px-3.5 py-2 rounded-xl bg-[#18181B] hover:bg-[#27272A] text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Tambah Staf</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#F0EFE9]">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#71716A] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, divisi, ID..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] text-xs font-bold text-[#18181B]"
            />
          </div>

          <select
            value={venueFilter}
            onChange={(e) => setVenueFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] text-xs font-bold text-[#18181B]"
          >
            <option value="ALL">Semua Outlet</option>
            <option value="LuckyCat">LuckyCat</option>
            <option value="JP Karaoke">JP Karaoke</option>
          </select>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 flex-nowrap sm:flex-wrap" style={{ WebkitOverflowScrolling: 'touch' }}>
            {[
              { key: 'ALL', label: `Semua (${counts.all})` },
              { key: 'CAPTAIN', label: `Captain (${counts.captains})` },
              { key: 'INCOMPLETE_BIO', label: `Biodata Belum (${counts.incompleteBio})` },
              { key: 'INACTIVE', label: `Nonaktif (${counts.inactive})` }
            ].map((pill) => (
              <button
                key={pill.key}
                type="button"
                onClick={() => setQuickFilter(pill.key)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer whitespace-nowrap shrink-0 transition ${
                  quickFilter === pill.key
                    ? 'bg-[#18181B] text-white border-[#18181B]'
                    : 'bg-[#FAF9F6] text-[#52524B] border-[#E7E5DE] hover:border-[#18181B]/40'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#E7E5DE] rounded-2xl shadow-sm overflow-hidden">
        {loading && staffList.length === 0 ? (
          <div className="py-12 text-center text-xs font-bold text-[#71716A]">Memuat data staf...</div>
        ) : filteredStaff.length === 0 ? (
          <div className="py-12 text-center text-xs font-bold text-[#71716A]">Tidak ada staf yang cocok dengan filter.</div>
        ) : (
          <div className="overflow-x-auto" style={{ WebkitOverflowScrolling: 'touch' }}>
            <table className="w-full text-left border-collapse text-xs min-w-[680px]">
              <thead>
                <tr className="bg-[#FAF9F6] border-b border-[#E7E5DE] text-[10.5px] font-black uppercase tracking-wider text-[#71716A]">
                  <th className="py-2.5 px-4">Nama</th>
                  <th className="py-2.5 px-3">Outlet / Divisi</th>
                  <th className="py-2.5 px-3">PIN</th>
                  <th className="py-2.5 px-3">Captain</th>
                  <th className="py-2.5 px-3">Biodata</th>
                  <th className="py-2.5 px-3 text-right">Poin</th>
                  <th className="py-2.5 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EFE9]">
                {filteredStaff.map((st) => {
                  const isRevealed = Boolean(revealedPins[st.id]);
                  return (
                    <tr
                      key={st.id}
                      onClick={() => openDrawer(st, 'JEJAK')}
                      className="hover:bg-[#FAF9F6] cursor-pointer transition"
                    >
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full bg-[#18181B] text-amber-400 text-[11px] font-black flex items-center justify-center shrink-0">
                            {String(st.name || '?').slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <div className="font-black text-[#18181B]">{st.name}</div>
                            <div className="text-[10px] text-[#71716A] font-mono">ID: {st.id}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2">
                          <div>
                            <div className="font-bold text-[#18181B]">{st.division}</div>
                            <div className="text-[10.5px] text-[#71716A]">{st.venue}</div>
                          </div>
                          {!isReadOnly && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openDrawer(st, 'AKSES');
                              }}
                              className="p-1 rounded-lg hover:bg-[#EFECE4] text-[#71716A] hover:text-[#18181B] cursor-pointer"
                              title="Ubah Outlet / Divisi / PIN"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold text-[#18181B]">
                          <span>{isRevealed ? (st.pin || '—') : '••••'}</span>
                          <button
                            type="button"
                            onClick={() => setRevealedPins((prev) => ({ ...prev, [st.id]: !prev[st.id] }))}
                            className="p-1 rounded hover:bg-[#EFECE4] text-[#71716A] cursor-pointer"
                            title={isRevealed ? 'Sembunyikan PIN' : 'Lihat PIN'}
                          >
                            {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </td>
                      <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          disabled={isReadOnly || busyId === `cap_${st.id}`}
                          onClick={(e) => handleToggleCaptain(st, e)}
                          className={`px-2 py-1 rounded-lg text-[10.5px] font-black inline-flex items-center gap-1 border cursor-pointer transition disabled:opacity-50 ${
                            st.isCap
                              ? 'bg-amber-100 text-amber-900 border-amber-300'
                              : 'bg-white text-[#71716A] border-[#E7E5DE] hover:border-amber-300'
                          }`}
                        >
                          <Star className={`w-3 h-3 ${st.isCap ? 'fill-amber-500 text-amber-500' : ''}`} />
                          <span>{st.isCap ? 'Captain' : 'Staf'}</span>
                        </button>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-black inline-flex items-center gap-1 ${
                          st.bioOk ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                        }`}>
                          {st.bioOk ? <CheckCircle2 className="w-3 h-3" /> : <AlertCircle className="w-3 h-3" />}
                          <span>{st.bioOk ? 'Lengkap' : 'Belum'}</span>
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-black">
                        <span className={st.totalPoints > 0 ? 'text-emerald-700' : st.totalPoints < 0 ? 'text-rose-700' : 'text-[#71716A]'}>
                          {st.totalPoints > 0 ? `+${st.totalPoints}` : st.totalPoints}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-black ${st.statusTone}`}>
                          {st.statusLabel}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {drawerStaff && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end" onClick={() => setDrawerStaff(null)}>
          <div
            className="bg-[#FAF9F6] w-full max-w-4xl h-full flex flex-col shadow-2xl border-l border-[#E7E5DE] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3.5 bg-white border-b border-[#E7E5DE] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#18181B] text-amber-400 text-xs font-black flex items-center justify-center shrink-0">
                  {String(drawerStaff.name || '?').slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-sm sm:text-base font-black text-[#18181B] truncate">
                    Profil Staf 360° — {drawerStaff.name}
                  </div>
                  <div className="text-[11px] text-[#71716A] truncate">
                    {drawerStaff.venue} · {drawerStaff.division} · Poin: {drawerStaff.totalPoints > 0 ? `+${drawerStaff.totalPoints}` : drawerStaff.totalPoints}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerStaff(null)}
                className="p-2 rounded-xl hover:bg-[#EFECE4] text-[#52524B] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-4 sm:px-5 py-2 bg-white border-b border-[#F0EFE9] flex items-center gap-1.5 shrink-0 overflow-x-auto">
              {[
                { key: 'JEJAK', label: 'Jejak Tanggal', icon: History },
                { key: 'BIODATA', label: 'Data Diri', icon: IdCard },
                { key: 'AKSES', label: 'Akses & PIN', icon: Shield }
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setDrawerTab(t.key)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition ${
                      drawerTab === t.key
                        ? 'bg-[#18181B] text-white'
                        : 'bg-[#F4F3EE] text-[#52524B] hover:bg-[#E7E5DE]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 sm:p-5" style={{ WebkitOverflowScrolling: 'touch' }}>
              {drawerTab === 'JEJAK' && (
                <StaffAuditTab
                  schedules={schedules}
                  adminAuth={adminAuth}
                  isReadOnly={isReadOnly}
                  initialStaff={drawerStaff}
                  onInspectPhoto={onInspectPhoto}
                  onReviewLateModal={onReviewLateModal}
                  onGiveOvertime={onGiveOvertime}
                  onDataChanged={() => {
                    loadAll();
                    if (onDataChanged) onDataChanged();
                  }}
                />
              )}

              {drawerTab === 'BIODATA' && (
                <div className="bg-white border border-[#E7E5DE] rounded-2xl p-4 sm:p-5 space-y-4 text-xs">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-black text-[#18181B]">Biodata Karyawan</h4>
                    <span className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-black ${
                      drawerStaff.bioOk ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                    }`}>
                      {drawerStaff.bioOk ? 'Lengkap' : 'Belum Lengkap'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {[
                      ['Nama Lengkap (KTP)', drawerStaff.bio?.nama_lengkap],
                      ['No. KTP / NIK', drawerStaff.bio?.no_ktp],
                      ['No. WhatsApp Pribadi', drawerStaff.bio?.no_whatsapp],
                      ['No Wa Darurat', drawerStaff.bio?.telp_darurat || drawerStaff.bio?.kontak_darurat || drawerStaff.bio?.no_hp || drawerStaff.bio?.phone],
                      ['Hubungan dengan Kontak Darurat', drawerStaff.bio?.hubungan_darurat],
                      ['Bank & No. Rekening', drawerStaff.bio?.nomor_rekening ? `${drawerStaff.bio?.nama_bank || ''} ${drawerStaff.bio.nomor_rekening}${drawerStaff.bio?.nama_rekening ? ` a/n ${drawerStaff.bio.nama_rekening}` : ''}`.trim() : ''],
                      ['Alamat Saat Ini', drawerStaff.bio?.alamat_sekarang || drawerStaff.bio?.alamat],
                      ['Tanggal Bergabung', drawerStaff.bio?.tanggal_bergabung],
                      ['Outlet', drawerStaff.bio?.outlet || drawerStaff.venue]
                    ].map(([lbl, val]) => (
                      <div key={lbl} className="p-3 rounded-xl bg-[#FAF9F6] border border-[#E7E5DE]">
                        <div className="text-[10px] font-bold text-[#71716A] uppercase">{lbl}</div>
                        <div className="font-bold text-[#18181B] mt-0.5">{val || '—'}</div>
                      </div>
                    ))}
                  </div>
                  {drawerStaff.bio?.foto_ktp_url && (
                    <div>
                      <div className="text-[10.5px] font-bold text-[#71716A] mb-1.5">Foto KTP</div>
                      <img src={drawerStaff.bio.foto_ktp_url} alt="KTP" className="max-h-56 rounded-xl border border-[#E7E5DE]" />
                    </div>
                  )}
                </div>
              )}

              {drawerTab === 'AKSES' && (
                <div className="space-y-4">
                  <div className="bg-white border border-[#E7E5DE] rounded-2xl p-4 sm:p-5 space-y-3 text-xs">
                    <h4 className="text-sm font-black text-[#18181B]">Ubah Nama Staf</h4>
                    <p className="text-[11px] text-[#71716A]">
                      Nama baru otomatis disinkronkan ke seluruh riwayat (izin, poin, lembur, roster, audit log).
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') handleSaveName(); }}
                        maxLength={60}
                        disabled={isReadOnly || busyId === 'rename'}
                        className="flex-1 px-3 py-2 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B]"
                        placeholder="Masukkan nama baru staf"
                      />
                      {!isReadOnly && (
                        <button
                          type="button"
                          disabled={busyId === 'rename'}
                          onClick={handleSaveName}
                          className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Pencil className="w-3.5 h-3.5" /> {busyId === 'rename' ? 'Menyimpan...' : 'Simpan Nama'}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="bg-white border border-[#E7E5DE] rounded-2xl p-4 sm:p-5 space-y-3 text-xs">
                    <h4 className="text-sm font-black text-[#18181B]">Penempatan &amp; Divisi</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[10.5px] font-bold text-[#71716A] block mb-1">Outlet</label>
                        <select value={editVenue} onChange={(e) => setEditVenue(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B]">
                          {VENUE_OPTIONS.map((v) => <option key={v} value={v}>{v}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="text-[10.5px] font-bold text-[#71716A] block mb-1">Divisi</label>
                        <select value={editDivision} onChange={(e) => setEditDivision(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B]">
                          {DIVISION_OPTIONS.map((d) => <option key={d} value={d}>{d}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="text-[10.5px] font-bold text-[#71716A] block mb-1">Role</label>
                        <input type="text" value={editRole} onChange={(e) => setEditRole(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B]" />
                      </div>
                    </div>
                    {!isReadOnly && (
                      <button
                        type="button"
                        disabled={busyId === 'assign'}
                        onClick={handleSaveAssignment}
                        className="px-4 py-2 rounded-xl bg-[#18181B] text-white font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" /> Simpan Penempatan
                      </button>
                    )}
                  </div>

                  <div className="bg-white border border-[#E7E5DE] rounded-2xl p-4 sm:p-5 space-y-3 text-xs">
                    <h4 className="text-sm font-black text-[#18181B] flex items-center gap-1.5">
                      <KeyRound className="w-4 h-4 text-amber-600" /> Reset PIN
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        placeholder="PIN baru (mis. 4–6 digit)"
                        value={newPinInput}
                        onChange={(e) => setNewPinInput(e.target.value)}
                        className="flex-1 min-w-[160px] px-3 py-2 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-mono font-bold text-[#18181B]"
                      />
                      <button
                        type="button"
                        disabled={isReadOnly || busyId === 'pin' || !newPinInput.trim()}
                        onClick={handleResetPin}
                        className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black cursor-pointer disabled:opacity-50"
                      >
                        Simpan PIN
                      </button>
                    </div>
                  </div>

                  <div className="bg-white border border-rose-200 rounded-2xl p-4 sm:p-5 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-black text-rose-900 flex items-center gap-1.5">
                        <Ban className="w-4 h-4 text-rose-600" /> Blokir Absen Masuk &amp; Keluar
                      </h4>
                      {drawerStaff.isBlockedToday && drawerStaff.blockEntry && (
                        <span className="px-2 py-0.5 rounded-full bg-rose-100 border border-rose-300 text-rose-800 text-[10.5px] font-black">
                          Aktif: {drawerStaff.blockEntry.startDate} s/d {drawerStaff.blockEntry.endDate}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#52524B] leading-relaxed">
                      Staf tetap bisa login &amp; memakai fitur lain (izin, SOP, roster, laporan), tetapi <strong>tidak bisa absen masuk maupun keluar</strong> pada rentang tanggal ini.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[10.5px] font-bold text-[#71716A] block mb-1">Dari Tanggal</label>
                        <input
                          type="date"
                          value={blockStart}
                          onChange={(e) => {
                            const v = e.target.value;
                            setBlockStart(v);
                            if (blockEnd < v) setBlockEnd(v);
                          }}
                          className="w-full px-3 py-2 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B]"
                        />
                      </div>
                      <div>
                        <label className="text-[10.5px] font-bold text-[#71716A] block mb-1">Sampai Tanggal</label>
                        <input
                          type="date"
                          value={blockEnd}
                          min={blockStart}
                          onChange={(e) => setBlockEnd(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B]"
                        />
                      </div>
                    </div>
                    <input
                      type="text"
                      placeholder="Alasan blokir (opsional, mis. tidak dijadwalkan masuk hari ini)"
                      value={blockReason}
                      onChange={(e) => setBlockReason(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B]"
                    />
                    {!isReadOnly && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === 'block'}
                          onClick={handleSaveBlock}
                          className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          {drawerStaff.blockEntry ? 'Perbarui Blokir' : 'Blokir Absen'}
                        </button>
                        {drawerStaff.blockEntry && (
                          <button
                            type="button"
                            disabled={busyId === 'unblock'}
                            onClick={handleRemoveBlock}
                            className="px-4 py-2 rounded-xl bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-800 font-black cursor-pointer disabled:opacity-50"
                          >
                            Buka Blokir
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {!isReadOnly && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busyId === 'active'}
                        onClick={handleToggleActive}
                        className="px-4 py-2 rounded-xl bg-white border border-[#E7E5DE] hover:bg-[#FAF9F6] text-xs font-black text-[#18181B] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Power className="w-3.5 h-3.5" />
                        {drawerStaff.is_active === 0 ? 'Aktifkan Staf' : 'Nonaktifkan Staf'}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === 'del'}
                        onClick={handleDeleteStaff}
                        className="px-4 py-2 rounded-xl bg-rose-50 border border-rose-200 hover:bg-rose-100 text-xs font-black text-rose-700 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Hapus Staf
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setShowAddModal(false)}>
          <form
            onSubmit={handleCreateStaff}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl w-full max-w-md p-5 shadow-2xl border border-[#E7E5DE] space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#18181B]">Tambah Staf Baru</h3>
              <button type="button" onClick={() => setShowAddModal(false)} className="p-1 rounded-lg hover:bg-[#EFECE4] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="text-[10.5px] font-bold text-[#71716A] block mb-1">Nama</label>
              <input required type="text" value={addForm.name} onChange={(e) => setAddForm((f) => ({ ...f, name: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B]" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[10.5px] font-bold text-[#71716A] block mb-1">Outlet</label>
                <select value={addForm.venue} onChange={(e) => setAddForm((f) => ({ ...f, venue: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B]">
                  {VENUE_OPTIONS.map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[10.5px] font-bold text-[#71716A] block mb-1">Divisi</label>
                <select value={addForm.division} onChange={(e) => setAddForm((f) => ({ ...f, division: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B]">
                  {DIVISION_OPTIONS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="text-[10.5px] font-bold text-[#71716A] block mb-1">PIN Awal (opsional)</label>
              <input type="text" value={addForm.pin} onChange={(e) => setAddForm((f) => ({ ...f, pin: e.target.value }))} className="w-full px-3 py-2 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-mono font-bold text-[#18181B]" />
            </div>
            <button
              type="submit"
              disabled={busyId === 'create'}
              className="w-full py-2.5 rounded-xl bg-[#18181B] text-white font-black cursor-pointer disabled:opacity-50"
            >
              {busyId === 'create' ? 'Menyimpan...' : 'Simpan Staf Baru'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
