import React, { useState, useEffect } from 'react';
import {
  UserPlus,
  Key,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Search,
  Eye,
  EyeOff,
  RefreshCw,
  Sparkles,
  UserCheck,
  Building2,
  Trash2,
  Calendar,
  Award,
  Clock,
  AlertCircle,
  FileText,
  Plus,
  Minus,
  History,
  Info,
  Check,
  X,
  Edit3,
  Lock,
  ChevronRight,
  Zap,
  Download
} from 'lucide-react';
import {
  getAdminStaffList,
  createStaff,
  resetStaffPin,
  toggleStaffStatus,
  deleteStaff,
  getFlexible9hSettings,
  getRosterCaptains,
  setRosterCaptainStatus,
  setStaffRosterDivisionApi,
  updateStaffAssignmentApi,
  updateStaffNameApi,
  getManagerStaffBiodata
} from '../../utils/api';
import { showToast } from '../Common/Toast';
import { formatWitaDateTime, formatWitaDateOnly, formatWitaTimeOnly, formatDuration } from '../../utils/time';

export default function StaffManagementTab({ onStaffUpdated, adminAuth, globalVenue = 'ALL', onOpenStaffTrail, controlledSubTab = null }) {
  const [staffRoster, setStaffRoster] = useState([]);
  const [internalSubTab, setInternalSubTab] = useState('LIST');
  const staffSubTab = controlledSubTab || internalSubTab;
  const setStaffSubTab = setInternalSubTab;
  const [captainIds, setCaptainIds] = useState([]);
  const [biodataMap, setBiodataMap] = useState({});
  const [savingCaptainId, setSavingCaptainId] = useState(null);
  const [savingDivId, setSavingDivId] = useState(null);
  const [editingNameId, setEditingNameId] = useState(null);
  const [editingNameValue, setEditingNameValue] = useState('');
  const [savingNameId, setSavingNameId] = useState(null);
  const ROSTER_DIV_OPTIONS = ['Cashier', 'Server', 'Bar', 'Kitchen', 'Cleaning Service', 'Storage Staff', 'Sound / Operator', 'Management'];
  const VENUE_OPTIONS = ['LuckyCat', 'JP Karaoke'];
  const DIVISION_OPTIONS = ['Server', 'Cashier', 'Bar', 'Kitchen', 'Cleaning Service', 'Storage Staff', 'Sound / Operator', 'Management'];
  const ROLE_OPTIONS = ['Server', 'Cashier', 'Bar', 'Kitchen', 'Cleaning Service', 'Storage Staff', 'Sound / Operator', 'Assistant Manager', 'HOD / Fleksibel 9 Jam', 'Management', 'Viewer (View Only)'];

  const handleStartRename = (staff) => {
    setEditingNameId(staff.id);
    setEditingNameValue(staff.name || '');
  };

  const handleSaveRename = async (staff) => {
    const clean = editingNameValue.trim();
    if (!clean || clean.length < 2) {
      showToast('Nama staf minimal 2 karakter.', 'error');
      return;
    }
    if (clean === (staff.name || '').trim()) {
      setEditingNameId(null);
      return;
    }
    if (savingNameId) return;
    setSavingNameId(staff.id);
    try {
      const res = await updateStaffNameApi(staff.id, clean);
      setStaffRoster((prev) =>
        prev.map((s) => (s.id === staff.id ? { ...s, name: clean } : s))
      );
      setEditingNameId(null);
      if (onStaffUpdated) onStaffUpdated();
      const syncedCount = Number(res?.updatedSnapshots || 0);
      showToast(`Nama "${staff.name}" diubah menjadi "${clean}"${syncedCount > 0 ? ` (${syncedCount} riwayat disinkronkan)` : ''}.`, 'success');
    } catch (err) {
      showToast(err.message || 'Gagal mengubah nama staf.', 'error');
    } finally {
      setSavingNameId(null);
    }
  };

  const handleUpdateStaffAssignment = async (staff, patch) => {
    setSavingDivId(staff.id);
    try {
      await updateStaffAssignmentApi(staff.id, patch);
      setStaffRoster((prev) =>
        prev.map((s) => (s.id === staff.id ? { ...s, ...patch, ...(patch.division ? { roster_division: patch.division } : {}) } : s))
      );
      if (onStaffUpdated) onStaffUpdated();
      showToast(`Data ${staff.name} berhasil diperbarui.`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSavingDivId(null);
    }
  };

  const handleAssignRosterDivision = async (staff, nextDiv) => {
    setSavingDivId(staff.id);
    try {
      await setStaffRosterDivisionApi(staff.id, nextDiv);
      setStaffRoster((prev) =>
        prev.map((s) => (s.id === staff.id ? { ...s, roster_division: nextDiv } : s))
      );
      showToast(`Divisi Roster ${staff.name} diubah ke "${nextDiv}".`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSavingDivId(null);
    }
  };
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [venueFilter, setVenueFilter] = useState(globalVenue || 'ALL');

  useEffect(() => {
    setVenueFilter(globalVenue || 'ALL');
  }, [globalVenue]);

  // Add staff modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [newVenue, setNewVenue] = useState('LuckyCat');
  const [selectedRoleOption, setSelectedRoleOption] = useState('Server');
  const [newName, setNewName] = useState('');
  const [newPin, setNewPin] = useState('');
  const [newRosterDivision, setNewRosterDivision] = useState('Server');
  const [newStatus, setNewStatus] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Reset PIN modal state
  const [pinModalStaff, setPinModalStaff] = useState(null);
  const [resetPinValue, setResetPinValue] = useState('');
  const [pinSubmitting, setPinSubmitting] = useState(false);

  const [showPins, setShowPins] = useState({});
  const [flexibleStaffIds, setFlexibleStaffIds] = useState([]);

  // Division & Role templates mapping
  const templatesByVenue = {
    'LuckyCat': [
      {
        role: 'Server',
        division: 'Server',
        label: 'Server (2 Shift: 10:00-19:00 & 18:30-03:30)',
        description: 'Shift 1: 10:00-19:00 | Shift 2: 18:30-03:30 (Istirahat 1 Jam)',
        start_time: '10:00',
        end_time: '19:00',
        standard_hours: 9
      },
      {
        role: 'Cashier',
        division: 'Cashier',
        label: 'Cashier (2 Shift: 10:00-19:00 & 18:30-03:30)',
        description: 'Shift 1: 10:00-19:00 | Shift 2: 18:30-03:30 (Istirahat 1 Jam)',
        start_time: '10:00',
        end_time: '19:00',
        standard_hours: 9
      },
      {
        role: 'Bar',
        division: 'Bar',
        label: 'Bar (3 Shift: Shift 1, Middle, Shift 3)',
        description: 'Shift 1: 10:00-19:00 | Middle: 14:00-23:00 | Shift 3: 18:30-03:30 (Istirahat 1 Jam)',
        start_time: '10:00',
        end_time: '19:00',
        standard_hours: 9
      },
      {
        role: 'Kitchen',
        division: 'Kitchen',
        label: 'Kitchen (4 Shift: Pagi, Mid 1, Mid 2, Malam)',
        description: 'Shift 1: 09:00-19:00 | Mid 1: 12:00-22:00 | Mid 2: 14:00-00:00 | Shift 2: 18:00-03:00 (Istirahat 1 Jam)',
        start_time: '09:00',
        end_time: '19:00',
        standard_hours: 9
      },
      {
        role: 'Assistant Manager',
        division: 'Management',
        label: 'Assistant Manager (Management)',
        description: 'Shift Fleksibel (Tanpa jam shift kaku, checkout bebas, tanpa batas istirahat)',
        start_time: '00:00',
        end_time: '23:59',
        standard_hours: 8
      },
      {
        role: 'HOD / Fleksibel 9 Jam',
        division: 'Management',
        label: 'HOD (Shift Fleksibel 9 Jam - Masuk Bebas)',
        description: 'Bebas masuk jam berapapun tanpa jam masuk dan jam pulang pasti, target kerja 9 jam.',
        start_time: 'FLEXIBLE',
        end_time: 'FLEXIBLE',
        standard_hours: 9
      },
      {
        role: 'Management',
        division: 'Management',
        label: 'Management (General)',
        description: 'Shift Fleksibel (Full Bebas & Tanpa Anomali Jam Masuk/Pulang)',
        start_time: '00:00',
        end_time: '23:59',
        standard_hours: 8
      },
      {
        role: 'Viewer (View Only)',
        division: 'View Only',
        label: 'Viewer (View Only - Akses Lihat Saja)',
        description: 'Bisa melihat semua laporan & data dashboard Manager tanpa bisa edit, ACC/tolak, hapus, export Excel, atau masuk pengaturan staff/divisi.',
        start_time: '00:00',
        end_time: '23:59',
        standard_hours: 8
      }
    ],
    'JP Karaoke': [
      {
        role: 'Cashier',
        division: 'Cashier',
        label: 'Cashier (2 Shift)',
        description: 'Shift 1: 13:30 - 22:00 | Shift 2: 18:30 - 03:00 (Tanpa Istirahat)',
        start_time: '13:30',
        end_time: '22:00',
        standard_hours: 8.5
      },
      {
        role: 'Server',
        division: 'Server',
        label: 'Server (2 Shift)',
        description: 'Shift 1: 13:30 - 22:00 | Shift 2: 18:30 - 03:00 (Tanpa Istirahat)',
        start_time: '13:30',
        end_time: '22:00',
        standard_hours: 8.5
      },
      {
        role: 'Cleaning Service',
        division: 'Cleaning Service',
        label: 'Cleaning Service (2 Shift)',
        description: 'Shift 1: 10:00 - 19:00 | Shift 2: 18:30 - 03:00 (Tanpa Istirahat)',
        start_time: '10:00',
        end_time: '19:00',
        standard_hours: 8.5
      },
      {
        role: 'Storage Staff',
        division: 'Storage Staff',
        label: 'Storage Staff (3 Shift: Pagi, Mid, Malam)',
        description: 'Shift 1: 10:00-19:00 | Shift 2: 13:00-22:00 | Shift 3: 18:30-03:30',
        start_time: '10:00',
        end_time: '19:00',
        standard_hours: 9
      },
      {
        role: 'Assistant Manager',
        division: 'Management',
        label: 'Assistant Manager (Management)',
        description: 'Shift Fleksibel (Tanpa jam shift kaku, checkout bebas, tanpa batas istirahat)',
        start_time: '00:00',
        end_time: '23:59',
        standard_hours: 8
      },
      {
        role: 'HOD / Fleksibel 9 Jam',
        division: 'Management',
        label: 'HOD (Shift Fleksibel 9 Jam - Masuk Bebas)',
        description: 'Bebas masuk jam berapapun tanpa jam masuk dan jam pulang pasti, target kerja 9 jam.',
        start_time: 'FLEXIBLE',
        end_time: 'FLEXIBLE',
        standard_hours: 9
      },
      {
        role: 'Management',
        division: 'Management',
        label: 'Management (General)',
        description: 'Shift Fleksibel (Full Bebas & Tanpa Anomali Jam Masuk/Pulang)',
        start_time: '00:00',
        end_time: '23:59',
        standard_hours: 8
      },
      {
        role: 'Viewer (View Only)',
        division: 'View Only',
        label: 'Viewer (View Only - Akses Lihat Saja)',
        description: 'Bisa melihat semua laporan & data dashboard Manager tanpa bisa edit, ACC/tolak, hapus, export Excel, atau masuk pengaturan staff/divisi.',
        start_time: '00:00',
        end_time: '23:59',
        standard_hours: 8
      }
    ]
  };

  const currentTemplateOptions = templatesByVenue[newVenue] || [];
  const currentTemplate = currentTemplateOptions.find((t) => t.role === selectedRoleOption) || currentTemplateOptions[0];

  const loadRoster = async () => {
    setLoading(true);
    try {
      const [data, flex, caps, bioMap] = await Promise.all([
        getAdminStaffList(),
        getFlexible9hSettings().catch(() => null),
        getRosterCaptains().catch(() => []),
        getManagerStaffBiodata().catch(() => ({}))
      ]);
      setStaffRoster(data);
      setCaptainIds(Array.isArray(caps) ? caps : []);
      setBiodataMap(bioMap && typeof bioMap === 'object' ? bioMap : {});
      if (flex?.eligibleStaffIds) {
        setFlexibleStaffIds(flex.eligibleStaffIds);
      }
    } catch (err) {
      console.error('Failed to load admin roster:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRoster();
    const onMasterRefresh = () => loadRoster();
    window.addEventListener('app:master-refresh', onMasterRefresh);
    return () => window.removeEventListener('app:master-refresh', onMasterRefresh);
  }, []);

  const handleOpenAddModal = () => {
    const randomPin = Math.floor(1000 + Math.random() * 9000).toString();
    setNewPin(randomPin);
    setNewName('');
    setSelectedRoleOption('Server');
    setNewVenue('LuckyCat');
    setModalOpen(true);
  };

  const handleGeneratePin = () => {
    const randomPin = Math.floor(1000 + Math.random() * 9000).toString();
    setNewPin(randomPin);
  };

  const handleVenueChange = (venue) => {
    setNewVenue(venue);
    const opts = templatesByVenue[venue] || [];
    if (opts.length > 0) {
      setSelectedRoleOption(opts[0].role);
    }
  };

  const handleCreateStaff = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setSubmitting(true);

    try {
      const activeTemplate = currentTemplateOptions.find((t) => t.role === selectedRoleOption) || currentTemplateOptions[0];

      await createStaff({
        name: newName.trim(),
        venue: newVenue,
        division: activeTemplate.division,
        role: activeTemplate.role,
        department: activeTemplate.division,
        pin: newPin || Math.floor(1000 + Math.random() * 9000).toString(),
        is_active: newStatus ? 1 : 0,
        shift_start: activeTemplate.start_time,
        shift_end: activeTemplate.end_time,
        standard_hours: activeTemplate.standard_hours,
        roster_division: newRosterDivision || activeTemplate.role || activeTemplate.division
      });

      setModalOpen(false);
      setNewName('');
      setNewPin('');
      await loadRoster();
      if (onStaffUpdated) onStaffUpdated();
      showToast('Karyawan baru berhasil ditambahkan.', 'success');
    } catch (err) {
      showToast('Error creating staff: ' + err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (staff) => {
    const nextStatus = staff.is_active === 1 ? 0 : 1;
    try {
      await toggleStaffStatus(staff.id, nextStatus);
      await loadRoster();
      if (onStaffUpdated) onStaffUpdated();
      showToast(`Status staf ${staff.name} berhasil diubah.`, 'success');
    } catch (err) {
      showToast('Error toggling status: ' + err.message, 'error');
    }
  };

  const handleDeleteStaff = async (staff) => {
    if (!window.confirm(`Yakin ingin menghapus karyawan "${staff.name}" (${staff.id})? Tindakan ini tidak dapat dibatalkan.`)) {
      return;
    }
    try {
      await deleteStaff(staff.id);
      await loadRoster();
      if (onStaffUpdated) onStaffUpdated();
      showToast('Staff berhasil dihapus.', 'success');
    } catch (err) {
      showToast('Gagal menghapus staff: ' + err.message, 'error');
    }
  };

  const handleSaveResetPin = async (e) => {
    e.preventDefault();
    if (!pinModalStaff || resetPinValue.length < 4) return;
    setPinSubmitting(true);

    try {
      await resetStaffPin(pinModalStaff.id, resetPinValue);
      setPinModalStaff(null);
      setResetPinValue('');
      await loadRoster();
      if (onStaffUpdated) onStaffUpdated();
      showToast('PIN berhasil diperbarui.', 'success');
    } catch (err) {
      showToast('Error resetting PIN: ' + err.message, 'error');
    } finally {
      setPinSubmitting(false);
    }
  };

  const activeRoster = staffRoster.filter(
    (staff) => (staff.is_active === 1 || staff.is_active === true) && staff.status !== 'INACTIVE'
  );

  const filteredStaff = activeRoster.filter((staff) => {
    const matchesSearch =
      staff.name.toLowerCase().includes(search.toLowerCase()) ||
      staff.role.toLowerCase().includes(search.toLowerCase()) ||
      staff.id.toLowerCase().includes(search.toLowerCase()) ||
      (staff.division && staff.division.toLowerCase().includes(search.toLowerCase()));

    const matchesVenue = venueFilter === 'ALL' || staff.venue === venueFilter;
    return matchesSearch && matchesVenue;
  });

  return (
    <div className="space-y-6 animate-fade-in text-slate-200">
      {/* Top Banner Card */}
      <div className="bg-[#161b24] rounded-3xl p-5 border border-slate-800 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-500/15 text-blue-300 border border-blue-500/30">
              Staff &amp; PIN Management
            </span>
          </div>
          <h3 className="text-xl font-black text-slate-100 mt-1">
            Pengaturan Karyawan &amp; Hak Akses PIN
          </h3>
          <p className="text-xs text-slate-400 mt-0.5 font-bold">
            Manajemen staf terpusat JP Karaoke &amp; LuckyCat Billiard. Data tersimpan permanen di cloud.
          </p>
        </div>

        <button
          onClick={handleOpenAddModal}
          className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-black rounded-xl text-xs flex items-center justify-center space-x-1.5 shadow-lg shadow-blue-600/30 transition shrink-0 cursor-pointer"
        >
          <UserPlus className="w-4 h-4 stroke-[2.5]" />
          <span>+ Tambah Karyawan Baru</span>
        </button>
      </div>

      {!controlledSubTab && (
      <div className="flex flex-wrap items-center gap-2 bg-[#161b24] p-1.5 rounded-2xl border border-slate-800 w-fit">
        <button
          onClick={() => setStaffSubTab('LIST')}
          className={`px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
            staffSubTab === 'LIST'
              ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/80'
          }`}
        >
          Daftar Staff &amp; PIN
        </button>
        <button
          onClick={() => setStaffSubTab('CAPTAINS')}
          className={`px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-2 ${
            staffSubTab === 'CAPTAINS'
              ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/80'
          }`}
        >
          <span>Hak Captain Roster</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
            staffSubTab === 'CAPTAINS' ? 'bg-white text-blue-700' : 'bg-amber-500/20 text-amber-300'
          }`}>
            {captainIds.length}
          </span>
        </button>
        <button
          onClick={() => setStaffSubTab('BIODATA')}
          className={`px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-2 ${
            staffSubTab === 'BIODATA'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/80'
          }`}
        >
          <span>Rangkuman Data Diri</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
            staffSubTab === 'BIODATA' ? 'bg-white text-emerald-700' : 'bg-emerald-500/20 text-emerald-300'
          }`}>
            {activeRoster.filter((s) => {
              const b = biodataMap[String(s.id)] || (s.uuid ? biodataMap[String(s.uuid)] : null);
              return Boolean(b?.no_ktp && b?.nama_lengkap && b?.nomor_rekening && b?.foto_ktp_url);
            }).length}/{activeRoster.length}
          </span>
        </button>
      </div>
      )}

      {/* Filter and Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-1 items-center space-x-2 max-w-md">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, role, atau ID staff..."
              className="w-full bg-[#12161f] border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-100 font-bold placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="text-xs text-slate-400 font-bold flex items-center space-x-2">
          <span>Total: <strong className="text-slate-100 font-black">{filteredStaff.length}</strong> staff</span>
          <span>•</span>
          <span className="text-emerald-400 font-black">
            {filteredStaff.filter((s) => s.is_active === 1).length} aktif
          </span>
          <button
            type="button"
            onClick={async () => {
              try {
                const biodataMap = await getManagerStaffBiodata();
                const { exportStaffBiodataExcel } = await import('../../utils/excelExport');
                await exportStaffBiodataExcel({ staffList: staffRoster, biodataMap, venueFilter });
                showToast('Data detail karyawan berhasil diexport ke Excel!', 'success');
              } catch (err) {
                showToast(err.message || 'Gagal export Excel', 'error');
              }
            }}
            className="px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border border-emerald-500/40 text-[11px] font-black flex items-center gap-1.5 transition ml-2 cursor-pointer"
            title="Export Data Diri, KTP, Rekening & Kontak Darurat Karyawan ke Excel"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Detail Excel</span>
          </button>
        </div>
      </div>

      {/* CAPTAIN PERMISSIONS TAB */}
      {staffSubTab === 'CAPTAINS' ? (
        <div className="bg-[#161b24] border border-slate-800 rounded-2xl overflow-hidden shadow-md">
          <div className="p-4 border-b border-slate-800 bg-[#12161f] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-black text-white">Pengaturan Hak Akses Captain Roster</h4>
              <p className="text-xs text-slate-400 mt-0.5">
                Staff yang diberi hak <strong>Captain</strong> akan memiliki menu <strong>Atur Roster Divisi</strong> di Staff Portal HP mereka.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="bg-[#12161f] text-slate-300 uppercase text-[10px] tracking-wider font-black border-b border-slate-800">
                <tr>
                  <th className="py-3 px-4">Nama Staff</th>
                  <th className="py-3 px-4">Outlet &amp; Divisi</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4 text-right">Hak Akses Captain Roster</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {filteredStaff.filter((s) => s.is_active === 1).map((staff) => {
                  const isCap = captainIds.includes(String(staff.id)) || (staff.uuid && captainIds.includes(String(staff.uuid))) || Boolean(staff.is_captain);
                  return (
                    <tr key={staff.id} className="hover:bg-[#1b2230]/40">
                    <td className="py-3 px-4 font-black text-white">{staff.name}</td>
                    <td className="py-3 px-4 text-slate-300">
                      <div className="font-bold text-slate-200">{staff.venue} • {staff.division}</div>
                    </td>
                      <td className="py-3 px-4 text-slate-400">{staff.role}</td>
                      <td className="py-3 px-4 text-right">
                        <button
                          disabled={savingCaptainId === staff.id}
                          onClick={async () => {
                            setSavingCaptainId(staff.id);
                            try {
                              const nextState = !isCap;
                              const res = await setRosterCaptainStatus({ staffId: staff.id, isCaptain: nextState });
                              setCaptainIds(res.captains || []);
                              showToast(
                                nextState
                                  ? `${staff.name} sekarang aktif sebagai Captain Roster!`
                                  : `Hak Captain Roster ${staff.name} dicabut.`,
                                'success'
                              );
                            } catch (err) {
                              showToast(err.message, 'error');
                            } finally {
                              setSavingCaptainId(null);
                            }
                          }}
                          className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition cursor-pointer ${
                            isCap
                              ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow'
                              : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700'
                          }`}
                        >
                          {isCap ? 'Captain Aktif (Klik Cabut)' : '+ Jadikan Captain Roster'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : staffSubTab === 'BIODATA' ? (
        <div className="bg-[#161b24] border border-slate-800 rounded-2xl overflow-hidden shadow-md">
          <div className="p-4 border-b border-slate-800 bg-[#12161f] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-black text-white">Rangkuman Data Diri, KTP &amp; Rekening Karyawan</h4>
              <p className="text-xs text-slate-400 mt-0.5">
                Rekap lengkap data pribadi yang diisi staff. Gunakan tombol <strong>Export Detail Excel</strong> di atas untuk mengunduh file `.xlsx`.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="bg-[#12161f] text-slate-300 uppercase text-[10px] tracking-wider font-black border-b border-slate-800">
                <tr>
                  <th className="py-3 px-3">Nama Staff</th>
                  <th className="py-3 px-3">Outlet &amp; Tgl Gabung</th>
                  <th className="py-3 px-3">No. KTP &amp; Nama KTP</th>
                  <th className="py-3 px-3">Alamat Sekarang</th>
                  <th className="py-3 px-3">WA &amp; No Wa Darurat</th>
                  <th className="py-3 px-3">Rekening Aktif</th>
                  <th className="py-3 px-3 text-center">Foto KTP</th>
                  <th className="py-3 px-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredStaff.map((st) => {
                  const bio = biodataMap[String(st.id)] || (st.uuid ? biodataMap[String(st.uuid)] : null) || {};
                  const isComplete = Boolean(bio.no_ktp && bio.nama_lengkap && bio.nomor_rekening && bio.foto_ktp_url);
                  return (
                    <tr key={`bio-${st.id}`} className="hover:bg-[#1c2330]/40">
                      <td className="py-2.5 px-3">
                        <div className="font-black text-white">{st.name}</div>
                        <div className="text-[10px] text-slate-400">{st.division}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-blue-300">{bio.outlet || st.venue || '-'}</div>
                        <div className="text-[10px] font-mono text-slate-400">{bio.tanggal_bergabung || '-'}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-mono font-bold text-white">{bio.no_ktp || '-'}</div>
                        <div className="text-[10px] text-slate-300">{bio.nama_lengkap || '-'}</div>
                      </td>
                      <td className="py-2.5 px-3 max-w-[200px]">
                        <div className="text-[11px] text-slate-300 line-clamp-2">{bio.alamat_sekarang || '-'}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold">
                        <div className="text-emerald-300 text-[11px]">WA: {bio.no_whatsapp || '-'}</div>
                        <div className="text-amber-300 text-[10px]">
                          Darurat: {bio.telp_darurat || '-'}{bio.hubungan_darurat ? ` (${bio.hubungan_darurat})` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-emerald-300">
                          {bio.nama_bank ? `${bio.nama_bank} • ` : ''}{bio.nomor_rekening || '-'}
                        </div>
                        <div className="text-[10px] text-slate-300">{bio.nama_rekening || '-'}</div>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {bio.foto_ktp_url ? (
                          <a
                            href={bio.foto_ktp_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-block px-2.5 py-1 rounded-lg bg-blue-600/20 border border-blue-500/40 text-blue-300 text-[10px] font-black hover:bg-blue-600/35"
                          >
                            Lihat KTP
                          </a>
                        ) : (
                          <span className="text-[10px] text-slate-500">-</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                          isComplete
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                        }`}>
                          {isComplete ? 'Lengkap' : 'Belum'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
      /* Roster Table */
      <div className="bg-[#161b24] border border-slate-800 rounded-2xl overflow-hidden shadow-md">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-[#12161f] text-slate-300 uppercase text-[10px] tracking-wider font-black border-b border-slate-800">
              <tr>
                <th className="py-3.5 px-3">Staff ID</th>
                <th className="py-3.5 px-3">Outlet &amp; Divisi</th>
                <th className="py-3.5 px-3">Nama Lengkap</th>
                <th className="py-3.5 px-3">Posisi (Role)</th>
                <th className="py-3.5 px-3">PIN Staf</th>
                <th className="py-3.5 px-3">Status</th>
                <th className="py-3.5 px-3">Shift Jam Kerja</th>
                <th className="py-3.5 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 font-medium">
              {filteredStaff.map((staff) => {
                const isActive = staff.is_active === 1;
                const pinRevealed = showPins[staff.id];

                return (
                  <tr
                    key={staff.id}
                    className={`hover:bg-slate-800/40 transition-colors ${
                      !isActive ? 'bg-rose-500/5 opacity-75' : ''
                    }`}
                  >
                    <td className="py-3 px-3 font-mono font-bold text-slate-400">{staff.id}</td>

                    <td className="py-3 px-3 space-y-1 min-w-[165px]">
                      <select
                        disabled={savingDivId === staff.id}
                        value={staff.venue || 'LuckyCat'}
                        onChange={(e) => handleUpdateStaffAssignment(staff, { venue: e.target.value })}
                        className="block w-full min-w-[150px] bg-[#12161f] border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-black text-slate-100 cursor-pointer"
                        title="Ubah Outlet Staff"
                      >
                        {VENUE_OPTIONS.map((v) => (
                          <option key={v} value={v}>{v === 'JP Karaoke' ? 'JP Karaoke' : 'LuckyCat'}</option>
                        ))}
                      </select>
                      <select
                        disabled={savingDivId === staff.id}
                        value={staff.division || ''}
                        onChange={(e) => handleUpdateStaffAssignment(staff, { division: e.target.value })}
                        className="block w-full min-w-[150px] bg-[#12161f] border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-bold text-blue-300 cursor-pointer"
                        title="Ubah Divisi Utama Staff (otomatis terhubung ke Roster)"
                      >
                        {Array.from(new Set([...DIVISION_OPTIONS, staff.division].filter(Boolean))).map((d) => (
                          <option key={d} value={d}>Divisi: {d}</option>
                        ))}
                      </select>
                    </td>

                    <td className="py-3 px-3 font-black text-slate-100 text-sm min-w-[170px]">
                      {editingNameId === staff.id ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            autoFocus
                            value={editingNameValue}
                            disabled={savingNameId === staff.id}
                            onChange={(e) => setEditingNameValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveRename(staff);
                              if (e.key === 'Escape') setEditingNameId(null);
                            }}
                            className="w-full min-w-[110px] bg-[#12161f] border border-blue-500 rounded-lg px-2 py-1 text-xs font-bold text-slate-100 focus:outline-none"
                            maxLength={60}
                          />
                          <button
                            type="button"
                            disabled={savingNameId === staff.id}
                            onClick={() => handleSaveRename(staff)}
                            className="p-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white cursor-pointer disabled:opacity-50"
                            title="Simpan Nama"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={savingNameId === staff.id}
                            onClick={() => setEditingNameId(null)}
                            className="p-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 cursor-pointer"
                            title="Batal"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 group">
                          <span>{staff.name}</span>
                          <button
                            type="button"
                            onClick={() => handleStartRename(staff)}
                            className="p-1 rounded-md text-slate-400 hover:text-blue-400 hover:bg-slate-800 transition cursor-pointer opacity-70 group-hover:opacity-100"
                            title="Ubah Nama Staf (sinkron ke seluruh riwayat)"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 min-w-[155px]">
                      <select
                        disabled={savingDivId === staff.id}
                        value={staff.role || ''}
                        onChange={(e) => handleUpdateStaffAssignment(staff, { role: e.target.value })}
                        className="block w-full min-w-[140px] bg-[#12161f] border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-200 cursor-pointer"
                        title="Ubah Posisi (Role) Staff"
                      >
                        {Array.from(new Set([...ROLE_OPTIONS, staff.role].filter(Boolean))).map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                    </td>

                    {/* Assigned PIN */}
                    <td className="py-3 px-3">
                      <div className="inline-flex items-center space-x-1.5 bg-[#12161f] px-2.5 py-1 rounded-xl border border-slate-700 font-mono">
                        <Key className="w-3.5 h-3.5 text-blue-400 stroke-[2.5]" />
                        <span className="font-black text-slate-100 tracking-wider">
                          {pinRevealed ? staff.pin : '••••'}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setShowPins((prev) => ({ ...prev, [staff.id]: !prev[staff.id] }))
                          }
                          className="text-slate-400 hover:text-slate-100 ml-1"
                          title={pinRevealed ? 'Sembunyikan' : 'Lihat PIN'}
                        >
                          {pinRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </td>

                    {/* Status Badge */}
                    <td className="py-3 px-3">
                      <span
                        className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                          isActive
                            ? 'bg-emerald-100 text-emerald-950 border-emerald-300'
                            : 'bg-rose-100 text-rose-950 border-rose-300'
                        }`}
                      >
                        {isActive ? (
                          <>
                            <CheckCircle2 className="w-3 h-3 stroke-[3]" />
                            <span>Aktif</span>
                          </>
                        ) : (
                          <>
                            <XCircle className="w-3 h-3 stroke-[3]" />
                            <span>Suspended</span>
                          </>
                        )}
                      </span>
                    </td>

                    {/* Shift Pattern */}
                    <td className="py-3 px-3 text-[11px] font-mono">
                      {(staff.shift_start === 'FLEXIBLE' || flexibleStaffIds.includes(staff.id) || (staff.uuid && flexibleStaffIds.includes(staff.uuid))) ? (
                        <span className="text-purple-300 bg-purple-500/20 border border-purple-400/40 px-2 py-0.5 rounded-md font-bold text-[10.5px] inline-flex items-center gap-1 shadow-xs">
                          <Zap className="w-3 h-3 text-amber-400 fill-amber-400" />
                          <span>Fleksibel 9 Jam</span>
                        </span>
                      ) : (
                        <span className="text-blue-950 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md font-bold">
                          Auto-Detect Shift
                        </span>
                      )}
                    </td>

                    {/* Actions */}
                    <td className="py-3 px-3 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        onClick={() => onOpenStaffTrail && onOpenStaffTrail(staff)}
                        className="px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-black shadow-md shadow-blue-600/30 transition inline-flex items-center space-x-1"
                        title="Lihat Detail, Riwayat & Sesuaikan Hari Kerja"
                      >
                        <History className="w-3 h-3" />
                        <span>Detail & Koreksi</span>
                      </button>

                      <button
                        onClick={() => {
                          setPinModalStaff(staff);
                          setResetPinValue('');
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-black border border-slate-300 transition"
                      >
                        Reset PIN
                      </button>

                      <button
                        onClick={() => handleToggleStatus(staff)}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black border transition ${
                          isActive
                            ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300'
                            : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border-emerald-300'
                        }`}
                      >
                        {isActive ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>

                      <button
                        onClick={() => handleDeleteStaff(staff)}
                        className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-black border border-rose-300 transition inline-flex items-center space-x-1"
                        title="Hapus Karyawan"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Hapus</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* Modal: Add New Staff (Simplified Template-based) */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in text-slate-200">
          <div className="bg-[#161b24] border border-slate-800 rounded-3xl max-w-md w-full overflow-hidden shadow-2xl">
            <form onSubmit={handleCreateStaff}>
              <div className="p-4 sm:p-5 border-b border-slate-800 bg-[#12161f] flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <div className="w-8 h-8 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-400 flex items-center justify-center">
                    <UserPlus className="w-4 h-4 stroke-[2.5]" />
                  </div>
                  <h3 className="text-base font-black text-slate-100">Tambah Karyawan Baru</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs">
                {/* Outlet Venue Selection */}
                <div>
                  <label className="text-slate-300 font-black block mb-1">Outlet / Lokasi</label>
                  <select
                    value={newVenue}
                    onChange={(e) => handleVenueChange(e.target.value)}
                    className="w-full bg-[#12161f] border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-bold focus:outline-none focus:border-blue-500 cursor-pointer"
                  >
                    <option value="LuckyCat">LuckyCat (LC)</option>
                    <option value="JP Karaoke">JP Karaoke</option>
                  </select>
                </div>

                {/* Division & Role Selection */}
                <div>
                  <label className="text-slate-300 font-black block mb-1">Divisi &amp; Posisi Kerja</label>
                  <select
                    value={selectedRoleOption}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedRoleOption(val);
                      const lower = val.toLowerCase();
                      if (lower.includes('cashier')) setNewRosterDivision('Cashier');
                      else if (lower.includes('bar')) setNewRosterDivision('Bar');
                      else if (lower.includes('server')) setNewRosterDivision('Server');
                      else if (lower.includes('cook') || lower.includes('kitchen') || lower.includes('helper')) setNewRosterDivision('Kitchen');
                      else if (lower.includes('clean')) setNewRosterDivision('Cleaning Service');
                      else if (lower.includes('storage')) setNewRosterDivision('Storage Staff');
                      else if (lower.includes('sound') || lower.includes('operator')) setNewRosterDivision('Sound / Operator');
                      else setNewRosterDivision('Management');
                    }}
                    className="w-full bg-[#12161f] border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-bold focus:outline-none focus:border-blue-500 cursor-pointer"
                  >
                    {currentTemplateOptions.map((opt) => (
                      <option key={opt.role} value={opt.role}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Name */}
                <div>
                  <label className="text-slate-300 font-black block mb-1">Nama Karyawan</label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Contoh: Iwan"
                    className="w-full bg-[#12161f] border border-slate-700 rounded-xl px-3 py-2.5 text-slate-100 placeholder:text-slate-500 text-sm font-black focus:outline-none focus:border-blue-500"
                  />
                </div>

                {/* Template Shift Info Card (Auto Inherited) */}
                {currentTemplate && (
                  <div className="p-3.5 bg-[#1c2230] border border-blue-500/30 rounded-2xl space-y-1.5">
                    <div className="flex items-center space-x-1.5 text-blue-300 font-black text-xs">
                      <Sparkles className="w-3.5 h-3.5 text-blue-400 stroke-[2.5]" />
                      <span>Template Jam Kerja Terikat:</span>
                    </div>
                    <div className="text-xs font-mono text-slate-200 font-black">
                      {currentTemplate.description}
                    </div>
                    <div className="text-[11px] text-slate-400 font-bold">
                      ✓ Jam shift terikat otomatis sesuai template divisi. Anda tidak perlu memasukkan jam manual.
                    </div>
                  </div>
                )}

                {/* Divisi Roster (Untuk Captain Roster) */}
                <div>
                  <label className="text-slate-300 font-black block mb-1">Divisi Roster (Pembagian Captain)</label>
                  <select
                    value={newRosterDivision}
                    onChange={(e) => setNewRosterDivision(e.target.value)}
                    className="w-full bg-[#12161f] border border-slate-700 rounded-xl px-3 py-2 text-blue-300 font-bold focus:outline-none focus:border-blue-500 cursor-pointer"
                  >
                    {ROSTER_DIV_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                  <p className="text-[10px] text-slate-400 mt-1">
                    Otomatis masuk ke daftar jadwal Captain divisi ini (misal: Cashier → Captain Cashier).
                  </p>
                </div>

                {/* PIN */}
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="text-slate-300 font-black">PIN Karyawan (4-Digit)</label>
                    <button
                      type="button"
                      onClick={handleGeneratePin}
                      className="text-xs text-blue-400 hover:text-blue-300 flex items-center space-x-1 font-bold cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Acak Ulang PIN</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    maxLength={6}
                    required
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value)}
                    placeholder="Contoh: 4829"
                    className="w-full bg-[#12161f] border border-slate-700 rounded-xl px-3 py-2 text-blue-400 font-mono text-lg font-black tracking-widest focus:outline-none focus:border-blue-500 text-center"
                  />
                </div>

                {/* Initial Status */}
                <div className="p-3 bg-[#1c2230] rounded-xl border border-slate-800 flex items-center justify-between">
                  <div>
                    <span className="font-black text-slate-100 block">Status Karyawan</span>
                    <span className="text-[11px] text-slate-400 font-bold">
                      {newStatus ? 'Aktif (Karyawan langsung bisa login via PIN)' : 'Nonaktif / Suspended'}
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={newStatus}
                    onChange={(e) => setNewStatus(e.target.checked)}
                    className="w-5 h-5 accent-blue-600 rounded cursor-pointer"
                  />
                </div>
              </div>

              <div className="p-4 border-t border-slate-800 bg-[#12161f] flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 bg-[#1c2230] hover:bg-[#252d3d] text-slate-300 rounded-xl text-xs font-black transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white font-black rounded-xl text-xs shadow-lg shadow-blue-600/30 transition cursor-pointer"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan & Daftarkan Staff'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Reset Staff PIN */}
      {pinModalStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in text-slate-200">
          <div className="bg-[#161b24] border border-slate-800 rounded-3xl max-w-sm w-full overflow-hidden shadow-2xl">
            <form onSubmit={handleSaveResetPin}>
              <div className="p-4 border-b border-slate-800 bg-[#12161f] flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <div className="w-8 h-8 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-400 flex items-center justify-center">
                    <Key className="w-4 h-4 stroke-[2.5]" />
                  </div>
                  <h3 className="text-sm font-black text-slate-100">Reset PIN Staff</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPinModalStaff(null)}
                  className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="p-5 space-y-3 text-xs">
                <p className="text-slate-300 font-bold">
                  Masukkan 4 digit PIN baru untuk <strong className="text-white">{pinModalStaff.name}</strong> ({pinModalStaff.id}):
                </p>

                <div>
                  <input
                    type="password"
                    maxLength={6}
                    required
                    value={resetPinValue}
                    onChange={(e) => setResetPinValue(e.target.value)}
                    placeholder="••••"
                    className="w-full bg-[#12161f] border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono text-xl font-black text-center tracking-widest focus:outline-none focus:border-blue-500"
                    autoFocus
                  />
                </div>
              </div>

              <div className="p-4 border-t border-slate-800 bg-[#12161f] flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setPinModalStaff(null)}
                  className="px-4 py-2 bg-[#1c2230] hover:bg-[#252d3d] text-slate-300 rounded-xl text-xs font-black transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={pinSubmitting || resetPinValue.length < 4}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-black shadow-lg shadow-blue-600/30 transition disabled:opacity-50 cursor-pointer"
                >
                  {pinSubmitting ? 'Menyimpan...' : 'Perbarui PIN'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Reset Staff PIN */}
      {pinModalStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in text-slate-200">
          <div className="bg-[#161b24] border border-slate-800 rounded-3xl max-w-sm w-full overflow-hidden shadow-2xl">
            <form onSubmit={handleSaveResetPin}>
              <div className="p-4 border-b border-slate-800 bg-[#12161f] flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <div className="w-8 h-8 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-400 flex items-center justify-center">
                    <Key className="w-4 h-4 stroke-[2.5]" />
                  </div>
                  <h3 className="text-sm font-black text-slate-100">Reset PIN Staff</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPinModalStaff(null)}
                  className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="p-5 space-y-3 text-xs">
                <p className="text-slate-300 font-bold">
                  Masukkan 4 digit PIN baru untuk <strong className="text-white">{pinModalStaff.name}</strong> ({pinModalStaff.id}):
                </p>

                <div>
                  <input
                    type="password"
                    maxLength={6}
                    required
                    value={resetPinValue}
                    onChange={(e) => setResetPinValue(e.target.value)}
                    placeholder="••••"
                    className="w-full bg-[#12161f] border border-slate-700 rounded-xl px-3 py-2 text-slate-100 font-mono text-xl font-black text-center tracking-widest focus:outline-none focus:border-blue-500"
                    autoFocus
                  />
                </div>
              </div>

              <div className="p-4 border-t border-slate-800 bg-[#12161f] flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setPinModalStaff(null)}
                  className="px-4 py-2 bg-[#1c2230] hover:bg-[#252d3d] text-slate-300 rounded-xl text-xs font-black transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={pinSubmitting || resetPinValue.length < 4}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-black shadow-lg shadow-blue-600/30 transition disabled:opacity-50 cursor-pointer"
                >
                  {pinSubmitting ? 'Menyimpan...' : 'Perbarui PIN'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}


    </div>
  );
}
