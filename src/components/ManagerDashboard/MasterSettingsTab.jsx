import React, { useState, useEffect, useMemo } from 'react';
import TimeInput24 from '../Common/TimeInput24';
import { formatWitaDateTime24 } from '../../utils/time';
import {
  MapPin,
  Shield,
  Calendar,
  Clock,
  AlertTriangle,
  Users,
  Sparkles,
  Bell,
  Save,
  RotateCcw,
  RefreshCw,
  Check,
  Wallet
} from 'lucide-react';
import { getMasterSettings, saveMasterSettings, getAdminBreakAuthSettings, saveAdminBreakAuthSettings, getStaffList } from '../../utils/api';
import { showToast } from '../Common/Toast';

const CATEGORIES = [
  { id: 'GENERAL', label: 'Umum & Lokasi', icon: MapPin, desc: 'Identitas outlet, koordinat GPS, radius geofence, dan WiFi venue.' },
  { id: 'PERMISSIONS', label: 'Hak Akses', icon: Shield, desc: 'Atur wewenang Assistant Manager untuk melihat atau menyetujui data.' },
  { id: 'CUTOFF', label: 'Siklus Cut-Off', icon: Calendar, desc: 'Tanggal cut-off poin, leaderboard, payroll, dan jam reset harian.' },
  { id: 'ATTENDANCE', label: 'Absensi & Keamanan', icon: Clock, desc: 'Aturan selfie, kecocokan wajah, shift fleksibel, istirahat, dan arsip foto.' },
  { id: 'PENALTY', label: 'Denda & SC', icon: AlertTriangle, desc: 'Toleransi telat, potongan keterlambatan, potongan poin, dan kelayakan SC.' },
  { id: 'PAYROLL', label: 'Slip Gaji', icon: Wallet, desc: 'Pembagi hari kerja, batas maks hari dibayar, tarif lembur, dan aturan slip gaji.' },
  { id: 'ROSTER', label: 'Roster & Perizinan', icon: Users, desc: 'Alur persetujuan roster, tukar shift, cuti tahunan, dan lembur.' },
  { id: 'PORTAL', label: 'Portal & Gamifikasi', icon: Sparkles, desc: 'Aktif/nonaktifkan fitur Staff Portal, kuis, Portalgram, dan companion.' },
  { id: 'NOTIF_EXPORT', label: 'Notifikasi & Export', icon: Bell, desc: 'Pengaturan push notification dan format export Excel terpadu.' }
];

const PERMISSION_ITEMS = [
  { key: 'POINT', label: 'Poin Plus / Minus', desc: 'Izinkan memberi & mengedit poin staf.' },
  { key: 'LEAVE', label: 'Izin / Sakit / Cuti', desc: 'Izinkan review & ACC pengajuan izin atau cuti.' },
  { key: 'LATE_REVIEW', label: 'Review & ACC Telat', desc: 'Izinkan menyetujui atau menolak alasan telat.' },
  { key: 'OVERTIME', label: 'Lembur', desc: 'Izinkan ACC penuh, partial, atau tolak lembur.' },
  { key: 'ROSTER', label: 'ACC Pengajuan Roster', desc: 'Izinkan menerbitkan roster mingguan dari Captain.' },
  { key: 'SWAPS', label: 'ACC Tukar Shift', desc: 'Izinkan menyetujui permintaan tukar shift.' },
  { key: 'SHIFT_EDIT', label: 'Edit / Override Absensi', desc: 'Izinkan mengubah jam masuk/pulang staf secara manual.' },
  { key: 'REPORTS', label: 'Aduan, Ide & Bintang', desc: 'Izinkan meninjau aduan dan saran masuk.' },
  { key: 'TOILET', label: 'Kebersihan Toilet (QR)', desc: 'Izinkan memantau & mengelola QR toilet.' }
];

const EXCEL_EXPORT_KEYS = [
  'sheet_jp_karaoke',
  'sheet_luckycat',
  'sheet_roster_jp',
  'sheet_roster_lc',
  'sheet_biodata',
  'include_deductions',
  'include_points',
  'include_overtime',
  'include_leave',
  'include_sc_eligibility',
  'include_roster_expected_real',
  'include_bio_ktp',
  'include_bio_contact',
  'include_bio_bank'
];

const DEFAULT_EXCEL_EXPORT_CONFIG = {
  include_all: true,
  sheet_jp_karaoke: true,
  sheet_luckycat: true,
  sheet_roster_jp: true,
  sheet_roster_lc: true,
  sheet_biodata: true,
  include_deductions: true,
  include_points: true,
  include_overtime: true,
  include_leave: true,
  include_sc_eligibility: true,
  include_roster_expected_real: true,
  include_bio_ktp: true,
  include_bio_contact: true,
  include_bio_bank: true
};

function SettingRow({ title, description, children }) {
  return (
    <div className="py-3.5 border-b border-[#EFECE4] last:border-b-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="min-w-0 flex-1 pr-2">
        <div className="text-[13px] font-semibold text-[#18181B]">{title}</div>
        {description && <div className="text-[11.5px] text-[#71716A] mt-0.5 leading-snug">{description}</div>}
      </div>
      <div className="shrink-0 flex items-center gap-2">{children}</div>
    </div>
  );
}

function Toggle({ checked, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
        checked ? 'bg-[#18181B]' : 'bg-[#D6D3C9]'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
        }`}
      />
    </button>
  );
}

function NumberUnit({ value, onChange, unit, min = 0, max, step = 1, width = 'w-20' }) {
  return (
    <div className="inline-flex items-center border border-[#DFDDD4] bg-[#FAF9F6] rounded-md overflow-hidden">
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className={`${width} px-2.5 py-1.5 text-xs font-mono font-semibold text-[#18181B] bg-transparent focus:outline-none text-right`}
      />
      {unit && (
        <span className="px-2 py-1.5 text-[11px] font-medium text-[#71716A] border-l border-[#E7E5DE] bg-white">
          {unit}
        </span>
      )}
    </div>
  );
}

export default function MasterSettingsTab({ adminAuth }) {
  const [activeCat, setActiveCat] = useState('GENERAL');
  const [settings, setSettings] = useState(null);
  const [initialSnapshot, setInitialSnapshot] = useState('');
  const [subnetsText, setSubnetsText] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [breakAuthCfg, setBreakAuthCfg] = useState({
    enabled: true,
    requiredDivisions: ['Server', 'Bar', 'Cashier'],
    allowManagement: true,
    authorizerStaffIds: [],
    authorizerText: 'Team Management'
  });
  const [allStaffForBreak, setAllStaffForBreak] = useState([]);
  const [breakStaffSearch, setBreakStaffSearch] = useState('');
  const [savingBreakAuth, setSavingBreakAuth] = useState(false);
  const [initialBreakSnapshot, setInitialBreakSnapshot] = useState('');
  const [ovMonth, setOvMonth] = useState('2026-12');
  const [ovDays, setOvDays] = useState(27);

  const getEffectivePin = () =>
    adminAuth?.pin || sessionStorage.getItem('manager_pin') || '';

  const load = async () => {
    setLoading(true);
    try {
      const data = await getMasterSettings();
      setSettings(data);
      setSubnetsText(Array.isArray(data?.allowed_subnets) ? data.allowed_subnets.join('\n') : '');
      setInitialSnapshot(JSON.stringify(data));
      getAdminBreakAuthSettings(getEffectivePin())
        .then((res) => {
          if (res) {
            setBreakAuthCfg(res);
            setInitialBreakSnapshot(JSON.stringify({
              enabled: Boolean(res.enabled),
              requiredDivisions: res.requiredDivisions || [],
              allowManagement: res.allowManagement !== false,
              authorizerStaffIds: res.authorizerStaffIds || []
            }));
          }
        })
        .catch(() => {});
      getStaffList('ALL')
        .then((list) => {
          setAllStaffForBreak((Array.isArray(list) ? list : []).filter((s) => s.is_active !== false));
        })
        .catch(() => {});
      try {
        localStorage.setItem('master_settings_cache', JSON.stringify(data));
      } catch {}
    } catch (err) {
      showToast(err.message || 'Gagal memuat Master Settings', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const onMasterRefresh = () => load();
    window.addEventListener('app:master-refresh', onMasterRefresh);
    return () => window.removeEventListener('app:master-refresh', onMasterRefresh);
  }, []);

  const breakDirty = useMemo(() => {
    if (!initialBreakSnapshot) return false;
    return JSON.stringify({
      enabled: Boolean(breakAuthCfg.enabled),
      requiredDivisions: breakAuthCfg.requiredDivisions || [],
      allowManagement: breakAuthCfg.allowManagement !== false,
      authorizerStaffIds: breakAuthCfg.authorizerStaffIds || []
    }) !== initialBreakSnapshot;
  }, [breakAuthCfg, initialBreakSnapshot]);

  const isDirty = useMemo(() => {
    if (!settings || !initialSnapshot) return breakDirty;
    return breakDirty || JSON.stringify(settings) !== initialSnapshot;
  }, [settings, initialSnapshot, breakDirty]);

  const updateField = (key, value) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const togglePermission = (permKey) => {
    setSettings((prev) => ({
      ...prev,
      assistant_manager_permissions: {
        ...(prev?.assistant_manager_permissions || {}),
        [permKey]: !prev?.assistant_manager_permissions?.[permKey]
      }
    }));
  };

  const getExportCfg = () => ({
    ...DEFAULT_EXCEL_EXPORT_CONFIG,
    ...(settings?.excel_export_config || {})
  });

  const toggleAllExportItems = (checked) => {
    const next = { include_all: Boolean(checked) };
    EXCEL_EXPORT_KEYS.forEach((k) => {
      next[k] = Boolean(checked);
    });
    updateField('excel_export_config', next);
  };

  const toggleExportItem = (key) => {
    const cur = getExportCfg();
    const next = { ...cur, [key]: !cur[key] };
    next.include_all = EXCEL_EXPORT_KEYS.every((k) => Boolean(next[k]));
    updateField('excel_export_config', next);
  };

  const applyCaptainPerformancePreset = () => {
    updateField('excel_export_config', {
      include_all: false,
      sheet_jp_karaoke: true,
      sheet_luckycat: true,
      sheet_roster_jp: true,
      sheet_roster_lc: true,
      sheet_biodata: false,
      include_deductions: false,
      include_points: true,
      include_overtime: true,
      include_leave: true,
      include_sc_eligibility: false,
      include_roster_expected_real: true,
      include_bio_ktp: false,
      include_bio_contact: false,
      include_bio_bank: false
    });
    showToast('Preset Mode Performa Captain diterapkan — klik Simpan agar tersimpan permanen.', 'info');
  };

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) return showToast('GPS tidak didukung di browser ini.', 'warning');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setSettings((prev) => ({
          ...prev,
          venue_lat: Number(pos.coords.latitude.toFixed(6)),
          venue_lng: Number(pos.coords.longitude.toFixed(6))
        }));
        showToast('Koordinat GPS saat ini berhasil diisi.', 'success');
      },
      (err) => showToast('Gagal membaca GPS: ' + err.message, 'error'),
      { enableHighAccuracy: true }
    );
  };

  const handleReset = () => {
    if (!initialSnapshot) return;
    const parsed = JSON.parse(initialSnapshot);
    setSettings(parsed);
    setSubnetsText(Array.isArray(parsed?.allowed_subnets) ? parsed.allowed_subnets.join('\n') : '');
  };

  const handleSave = async () => {
    if (!settings) return;
    const pin = getEffectivePin();
    setSaving(true);
    try {
      const payload = {
        ...settings,
        allowed_subnets: subnetsText.split('\n').map((s) => s.trim()).filter(Boolean)
      };
      const res = await saveMasterSettings(payload, pin);
      if (breakDirty) {
        const savedBreak = await saveAdminBreakAuthSettings(pin, breakAuthCfg);
        setBreakAuthCfg(savedBreak);
        setInitialBreakSnapshot(JSON.stringify({
          enabled: Boolean(savedBreak.enabled),
          requiredDivisions: savedBreak.requiredDivisions || [],
          allowManagement: savedBreak.allowManagement !== false,
          authorizerStaffIds: savedBreak.authorizerStaffIds || []
        }));
      }
      const saved = res.settings || payload;
      setSettings(saved);
      setInitialSnapshot(JSON.stringify(saved));
      try {
        localStorage.setItem('master_settings_cache', JSON.stringify(saved));
      } catch {}
      window.dispatchEvent(new CustomEvent('app:master-settings-updated', { detail: saved }));
      window.dispatchEvent(new CustomEvent('app:master-refresh', { detail: { ts: Date.now() } }));
      showToast('Master Settings disimpan & langsung diterapkan ke sistem.', 'success');
    } catch (err) {
      showToast(err.message || 'Gagal menyimpan Master Settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !settings) {
    return (
      <div className="bg-white border border-[#E7E5DE] rounded-lg p-10 text-center text-sm text-[#71716A]">
        Memuat Master Settings...
      </div>
    );
  }

  const currentMeta = CATEGORIES.find((c) => c.id === activeCat) || CATEGORIES[0];

  return (
    <div className="space-y-4 animate-fade-in text-[#18181B]">
      {/* Clean 2-Column Linear/Notion Style Settings Shell */}
      <div className="bg-white border border-[#E7E5DE] rounded-lg overflow-hidden shadow-xs flex flex-col lg:flex-row min-h-[540px]">
        {/* Left Category Rail */}
        <aside className="lg:w-60 shrink-0 bg-[#FAF9F6] border-b lg:border-b-0 lg:border-r border-[#E7E5DE] p-3">
          <div className="px-2.5 pb-2.5 mb-1.5 border-b border-[#EFECE4] flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#18181B]">Master Settings</h3>
              <p className="text-[10.5px] text-[#71716A]">Kontrol terpusat aplikasi</p>
            </div>
            <button
              type="button"
              onClick={load}
              title="Muat ulang"
              className="p-1.5 rounded hover:bg-[#EFECE4] text-[#71716A] hover:text-[#18181B] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
          <nav className="flex lg:flex-col gap-0.5 overflow-x-auto pb-1 lg:pb-0">
            {CATEGORIES.map((cat) => {
              const Icon = cat.icon;
              const isActive = activeCat === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCat(cat.id)}
                  className={`flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs font-semibold whitespace-nowrap transition text-left cursor-pointer ${
                    isActive
                      ? 'bg-[#18181B] text-white'
                      : 'text-[#52524B] hover:bg-[#EFECE4]/70 hover:text-[#18181B]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{cat.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Right Form Pane */}
        <div className="flex-1 flex flex-col min-w-0">
          <div className="px-6 py-4 border-b border-[#EFECE4] flex items-center justify-between gap-3">
            <div>
              <h4 className="text-base font-bold text-[#18181B]">{currentMeta.label}</h4>
              <p className="text-xs text-[#71716A] mt-0.5">{currentMeta.desc}</p>
            </div>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className={`px-3.5 py-1.5 rounded-md text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 ${
                isDirty
                  ? 'bg-[#18181B] hover:bg-[#27272A] text-white shadow-xs'
                  : 'bg-[#FAF9F6] hover:bg-[#EFECE4] text-[#52524B] border border-[#E7E5DE]'
              }`}
            >
              {isDirty ? <Save className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
              <span>{saving ? 'Menyimpan...' : isDirty ? 'Simpan' : 'Tersimpan'}</span>
            </button>
          </div>

          <div className="px-6 py-2 flex-1">
            {activeCat === 'GENERAL' && (
              <div>
                <SettingRow title="Nama Outlet / Grup" description="Ditampilkan di header portal dan laporan Excel.">
                  <input
                    type="text"
                    value={settings.venue_name || ''}
                    onChange={(e) => updateField('venue_name', e.target.value)}
                    className="w-60 px-2.5 py-1.5 text-xs border border-[#DFDDD4] bg-[#FAF9F6] rounded-md font-medium"
                  />
                </SettingRow>
                <SettingRow title="Koordinat GPS Outlet" description="Titik pusat geofence untuk validasi check-in staf.">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="number"
                      step="0.000001"
                      value={settings.venue_lat ?? ''}
                      onChange={(e) => updateField('venue_lat', Number(e.target.value))}
                      className="w-28 px-2 py-1.5 text-xs font-mono border border-[#DFDDD4] bg-[#FAF9F6] rounded-md"
                      placeholder="Latitude"
                    />
                    <input
                      type="number"
                      step="0.000001"
                      value={settings.venue_lng ?? ''}
                      onChange={(e) => updateField('venue_lng', Number(e.target.value))}
                      className="w-28 px-2 py-1.5 text-xs font-mono border border-[#DFDDD4] bg-[#FAF9F6] rounded-md"
                      placeholder="Longitude"
                    />
                    <button
                      type="button"
                      onClick={handleUseCurrentGps}
                      className="px-2.5 py-1.5 text-[11px] font-semibold bg-[#FAF9F6] hover:bg-[#EFECE4] border border-[#DFDDD4] rounded-md cursor-pointer"
                    >
                      GPS Saya
                    </button>
                  </div>
                </SettingRow>
                <SettingRow title="Radius Geofence GPS" description="Jarak maksimal staf dari outlet saat check-in agar tidak terkena flag luar area.">
                  <NumberUnit value={settings.geofence_radius_meters ?? 150} onChange={(v) => updateField('geofence_radius_meters', v)} min={20} max={2000} unit="meter" />
                </SettingRow>
                <SettingRow title="Wajib Validasi WiFi Venue" description="Jika aktif, staf harus terhubung ke IP/subnet WiFi outlet.">
                  <Toggle checked={Boolean(settings.enforce_wifi_check)} onChange={(v) => updateField('enforce_wifi_check', v)} />
                </SettingRow>
                <SettingRow title="Daftar IP / Subnet WiFi" description="Satu subnet CIDR per baris (contoh: 192.168.1.0/24).">
                  <textarea
                    rows={3}
                    value={subnetsText}
                    onChange={(e) => {
                      setSubnetsText(e.target.value);
                      updateField('allowed_subnets', e.target.value.split('\n').map((s) => s.trim()).filter(Boolean));
                    }}
                    placeholder="192.168.1.0/24"
                    className="w-60 px-2.5 py-1.5 text-xs font-mono border border-[#DFDDD4] bg-[#FAF9F6] rounded-md"
                  />
                </SettingRow>
              </div>
            )}

            {activeCat === 'PERMISSIONS' && (
              <div>
                <SettingRow title="Mode Akses Assistant Manager" description="Tentukan tingkat wewenang default untuk akun Assistant Manager.">
                  <select
                    value={settings.assistant_manager_mode || 'PARTIAL_DECISION'}
                    onChange={(e) => updateField('assistant_manager_mode', e.target.value)}
                    className="px-3 py-1.5 text-xs font-semibold border border-[#DFDDD4] bg-[#FAF9F6] rounded-md"
                  >
                    <option value="VIEW_ONLY">View Only (Hanya Lihat)</option>
                    <option value="PARTIAL_DECISION">Partial Decision (Pilih Modul)</option>
                    <option value="CAN_EDIT">Can Edit (Edit Penuh)</option>
                  </select>
                </SettingRow>

                {settings.assistant_manager_mode === 'PARTIAL_DECISION' && (
                  <div className="pt-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#71716A] pb-1">
                      Izin Per Modul (Partial Decision)
                    </div>
                    {PERMISSION_ITEMS.map((perm) => (
                      <SettingRow key={perm.key} title={perm.label} description={perm.desc}>
                        <Toggle
                          checked={Boolean(settings.assistant_manager_permissions?.[perm.key])}
                          onChange={() => togglePermission(perm.key)}
                        />
                      </SettingRow>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeCat === 'CUTOFF' && (
              <div>
                <SettingRow title="Cut-Off Poin Bulanan" description="Rentang tanggal siklus poin staf (misal: 13 bulan ini s/d 13 bulan depan).">
                  <div className="flex items-center gap-1.5 text-xs">
                    <NumberUnit value={settings.point_cutoff_start_day ?? 13} onChange={(v) => updateField('point_cutoff_start_day', v)} min={1} max={31} width="w-14" />
                    <span className="text-[#71716A]">s/d</span>
                    <NumberUnit value={settings.point_cutoff_end_day ?? 13} onChange={(v) => updateField('point_cutoff_end_day', v)} min={1} max={31} width="w-14" />
                  </div>
                </SettingRow>
                <SettingRow title="Cut-Off Leaderboard" description="Periode perhitungan peringkat bulanan staf terajin.">
                  <div className="flex items-center gap-1.5">
                    <select
                      value={settings.leaderboard_reset_mode || 'MONTHLY_1ST'}
                      onChange={(e) => updateField('leaderboard_reset_mode', e.target.value)}
                      className="px-2.5 py-1.5 text-xs font-semibold border border-[#DFDDD4] bg-[#FAF9F6] rounded-md"
                    >
                      <option value="MONTHLY_1ST">Tgl 1 s/d Akhir Bulan</option>
                      <option value="CUSTOM_DAY">Custom Tanggal</option>
                    </select>
                    {settings.leaderboard_reset_mode === 'CUSTOM_DAY' && (
                      <NumberUnit value={settings.leaderboard_cutoff_day ?? 1} onChange={(v) => updateField('leaderboard_cutoff_day', v)} min={1} max={31} unit="tgl" width="w-14" />
                    )}
                  </div>
                </SettingRow>
                <SettingRow title="Cut-Off Absensi / Payroll" description="Rentang default untuk rekap absensi dan export payroll Excel.">
                  <div className="flex items-center gap-1.5">
                    <select
                      value={settings.payroll_cutoff_mode || 'MONTH_FULL'}
                      onChange={(e) => updateField('payroll_cutoff_mode', e.target.value)}
                      className="px-2.5 py-1.5 text-xs font-semibold border border-[#DFDDD4] bg-[#FAF9F6] rounded-md"
                    >
                      <option value="MONTH_FULL">Awal s/d Akhir Bulan</option>
                      <option value="CUSTOM_DAY">Custom Tanggal</option>
                    </select>
                    {settings.payroll_cutoff_mode === 'CUSTOM_DAY' && (
                      <>
                        <NumberUnit value={settings.payroll_cutoff_start_day ?? 1} onChange={(v) => updateField('payroll_cutoff_start_day', v)} min={1} max={31} width="w-12" />
                        <span className="text-[#71716A] text-xs">-</span>
                        <NumberUnit value={settings.payroll_cutoff_end_day ?? 31} onChange={(v) => updateField('payroll_cutoff_end_day', v)} min={1} max={31} width="w-12" />
                      </>
                    )}
                  </div>
                </SettingRow>
                <SettingRow title="Cut-Off Absensi Harian (WITA)" description="Jam penutupan otomatis shift yang lupa check-out & diberi flag missing checkout.">
                  <NumberUnit value={settings.daily_cutoff_hour ?? 6} onChange={(v) => updateField('daily_cutoff_hour', v)} min={0} max={12} unit=":00 AM" width="w-14" />
                </SettingRow>
                <SettingRow title="Durasi Missing Checkout" description="Durasi kerja yang tetap dihitung saat staf lupa checkout (standar 1 shift = 540 mnt).">
                  <NumberUnit value={settings.missing_checkout_minutes ?? 540} onChange={(v) => updateField('missing_checkout_minutes', v)} min={60} max={720} step={30} unit="menit" />
                </SettingRow>
                <SettingRow title="Reminder Absen Sebelum Shift" description="Kirim notifikasi pengingat otomatis sebelum jam masuk staf.">
                  <NumberUnit value={settings.roster_reminder_minutes_before ?? 30} onChange={(v) => updateField('roster_reminder_minutes_before', v)} min={5} max={120} unit="menit" width="w-16" />
                </SettingRow>
              </div>
            )}

            {activeCat === 'ATTENDANCE' && (
              <div>
                <SettingRow title="Wajib Selfie saat Check-In" description="Staf wajib mengambil foto wajah live ketika absen masuk.">
                  <Toggle checked={Boolean(settings.require_selfie_checkin)} onChange={(v) => updateField('require_selfie_checkin', v)} />
                </SettingRow>
                <SettingRow title="Minimal Kecocokan Wajah" description="Batas persentase biometrik wajah sebelum terkena flag Beda Wajah.">
                  <NumberUnit value={settings.min_face_match_percent ?? 50} onChange={(v) => updateField('min_face_match_percent', v)} min={10} max={95} unit="%" width="w-16" />
                </SettingRow>
                <SettingRow title="Toleransi Absen Pulang Awal" description="0 menit berarti tombol absen pulang baru terbuka tepat pada jam pulang shift.">
                  <NumberUnit value={settings.allow_checkout_early_minutes ?? 0} onChange={(v) => updateField('allow_checkout_early_minutes', v)} min={0} max={60} unit="menit" width="w-16" />
                </SettingRow>
                <SettingRow title="Durasi Shift Fleksibel (HOD)" description="Jumlah jam kerja minimum sebelum staf fleksibel dapat absen pulang.">
                  <NumberUnit value={settings.flexible_shift_hours ?? 9} onChange={(v) => updateField('flexible_shift_hours', v)} min={4} max={14} unit="jam" width="w-16" />
                </SettingRow>
                <SettingRow title="Batas Maksimal Istirahat" description="Durasi istirahat sebelum ditandai melebihi batas.">
                  <NumberUnit value={settings.break_max_duration_minutes ?? 60} onChange={(v) => updateField('break_max_duration_minutes', v)} min={15} max={180} unit="menit" width="w-16" />
                </SettingRow>
                <SettingRow title="Izinkan Pengajuan Pulang Awal" description="Tampilkan tombol izin pulang awal bagi staf yang sedang on-duty.">
                  <Toggle checked={Boolean(settings.allow_early_checkout_request)} onChange={(v) => updateField('allow_early_checkout_request', v)} />
                </SettingRow>
                <SettingRow title="Auto-Hapus Foto Absensi" description="Pembersihan otomatis foto lama untuk menghemat storage Supabase.">
                  <NumberUnit value={settings.auto_purge_attendance_photos_days ?? 60} onChange={(v) => updateField('auto_purge_attendance_photos_days', v)} min={14} max={365} unit="hari" width="w-16" />
                </SettingRow>

                {/* Break Dynamic PIN Authorizers */}
                <div className="mt-5 p-4 rounded-xl border border-[#E6E8EC] bg-[#FAFBFC] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-extrabold text-[#171B21]">
                        Otorisasi Istirahat (PIN Sekali Pakai)
                      </h4>
                      <p className="text-[11px] text-[#7A828E] mt-0.5">
                        Staf wajib meminta PIN 4 digit sekali pakai (hangus &amp; otomatis ganti baru setelah dipakai) saat Mulai &amp; Selesai Istirahat.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={savingBreakAuth}
                      onClick={async () => {
                        setSavingBreakAuth(true);
                        try {
                          const saved = await saveAdminBreakAuthSettings(getEffectivePin(), breakAuthCfg);
                          setBreakAuthCfg(saved);
                          setInitialBreakSnapshot(JSON.stringify({
                            enabled: Boolean(saved.enabled),
                            requiredDivisions: saved.requiredDivisions || [],
                            allowManagement: saved.allowManagement !== false,
                            authorizerStaffIds: saved.authorizerStaffIds || []
                          }));
                          showToast('Pengaturan PIN Istirahat disimpan!', 'success');
                        } catch (err) {
                          showToast(err.message || 'Gagal menyimpan pengaturan istirahat', 'error');
                        } finally {
                          setSavingBreakAuth(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#0E7C5B] hover:bg-[#0A5C44] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      {savingBreakAuth ? 'Menyimpan…' : 'Simpan Otorisasi Break'}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-4 pt-1">
                    <label className="flex items-center gap-2 text-xs font-semibold text-[#171B21] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(breakAuthCfg.enabled)}
                        onChange={(e) => setBreakAuthCfg((c) => ({ ...c, enabled: e.target.checked }))}
                      />
                      <span>Aktifkan Wajib PIN Dinamis Istirahat</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold text-[#171B21] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={breakAuthCfg.allowManagement !== false}
                        onChange={(e) => setBreakAuthCfg((c) => ({ ...c, allowManagement: e.target.checked }))}
                      />
                      <span>Izinkan Team Management Generate PIN</span>
                    </label>
                  </div>

                  <div>
                    <div className="text-[11px] font-bold text-[#3D434D] mb-1.5">Divisi Wajib PIN Istirahat (LuckyCat):</div>
                    <div className="flex flex-wrap gap-1.5">
                      {['Server', 'Bar', 'Cashier', 'Kitchen', 'Cleaning Service', 'Security'].map((div) => {
                        const active = (breakAuthCfg.requiredDivisions || []).includes(div);
                        return (
                          <button
                            key={div}
                            type="button"
                            onClick={() =>
                              setBreakAuthCfg((c) => {
                                const prev = c.requiredDivisions || [];
                                const next = active ? prev.filter((x) => x !== div) : [...prev, div];
                                return { ...c, requiredDivisions: next };
                              })
                            }
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer transition ${
                              active
                                ? 'bg-[#171B21] text-white border-[#171B21]'
                                : 'bg-white text-[#3D434D] border-[#E6E8EC]'
                            }`}
                          >
                            {div}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                      <span className="text-[11px] font-bold text-[#3D434D]">
                        Pilih Staf yang Dapat Memberikan PIN Break ({(breakAuthCfg.authorizerStaffIds || []).length} dipilih):
                      </span>
                      <input
                        value={breakStaffSearch}
                        onChange={(e) => setBreakStaffSearch(e.target.value)}
                        placeholder="Cari nama (mis. Manda, Santi, Roni)…"
                        className="px-2.5 py-1 text-xs border border-[#E6E8EC] rounded-lg bg-white w-56"
                      />
                    </div>
                    <div className="max-h-40 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-1.5 p-2 bg-white border border-[#E6E8EC] rounded-lg">
                      {allStaffForBreak
                        .filter((s) => !breakStaffSearch.trim() || String(s.name || '').toLowerCase().includes(breakStaffSearch.toLowerCase()))
                        .map((s) => {
                          const sid = String(s.legacy_code || s.id);
                          const checked = (breakAuthCfg.authorizerStaffIds || []).some(
                            (x) => String(x).toUpperCase() === sid.toUpperCase() || String(x).toUpperCase() === String(s.id).toUpperCase()
                          );
                          return (
                            <label key={s.id} className="flex items-center gap-1.5 text-xs py-1 px-1.5 rounded hover:bg-[#FAFBFC] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setBreakAuthCfg((c) => {
                                    const prev = c.authorizerStaffIds || [];
                                    const next = checked
                                      ? prev.filter((x) => String(x).toUpperCase() !== sid.toUpperCase() && String(x).toUpperCase() !== String(s.id).toUpperCase())
                                      : [...prev, sid];
                                    return { ...c, authorizerStaffIds: next };
                                  })
                                }
                              />
                              <span className="truncate font-semibold text-[#171B21]">{s.name}</span>
                              <span className="text-[10px] text-[#7A828E] truncate">({s.division})</span>
                            </label>
                          );
                        })}
                    </div>
                  </div>

                  <div className="text-[11px] text-[#0A5C44] bg-[#E7F4EF] border border-[#CBE7DB] rounded-lg px-3 py-2 font-semibold">
                    Info di HP Staf: &ldquo;Minta PIN istirahat ke {(() => {
                      const picked = allStaffForBreak
                        .filter((s) =>
                          (breakAuthCfg.authorizerStaffIds || []).some(
                            (x) => String(x).toUpperCase() === String(s.legacy_code || s.id).toUpperCase() || String(x).toUpperCase() === String(s.id).toUpperCase()
                          )
                        )
                        .map((s) => s.name);
                      if (breakAuthCfg.allowManagement !== false) picked.push('Team Management');
                      if (picked.length === 0) return 'Team Management';
                      if (picked.length === 1) return picked[0];
                      return `${picked.slice(0, -1).join(', ')}, atau ${picked[picked.length - 1]}`;
                    })()}&rdquo;
                  </div>
                </div>
              </div>
            )}

            {activeCat === 'PENALTY' && (
              <div>
                <SettingRow title="Toleransi Telat (Grace Period)" description="Keterlambatan di bawah batas ini tidak dianggap telat.">
                  <NumberUnit value={settings.late_grace_minutes ?? 10} onChange={(v) => updateField('late_grace_minutes', v)} min={0} max={60} unit="menit" width="w-16" />
                </SettingRow>
                <SettingRow title="Interval Kelipatan Denda Telat" description="Setiap kelipatan menit ini akan dikenakan potongan telat (jika tidak di-ACC).">
                  <NumberUnit value={settings.late_penalty_interval_minutes ?? 10} onChange={(v) => updateField('late_penalty_interval_minutes', v)} min={1} max={60} unit="menit" width="w-16" />
                </SettingRow>
                <SettingRow title="Nominal Potongan Telat" description="Potongan service charge per kelipatan keterlambatan.">
                  <NumberUnit value={settings.late_penalty_amount_rp ?? 50000} onChange={(v) => updateField('late_penalty_amount_rp', v)} min={0} step={5000} unit="Rp" width="w-24" />
                </SettingRow>
                <SettingRow title="Potongan per Poin Minus" description="Jika total poin staf negatif, setiap -1 poin memotong nominal ini.">
                  <NumberUnit value={settings.point_minus_deduction_rp ?? 5000} onChange={(v) => updateField('point_minus_deduction_rp', v)} min={0} step={1000} unit="Rp" width="w-24" />
                </SettingRow>
                <SettingRow title="Tambahan per Poin Plus" description="Jika total poin staf positif, setiap +1 poin menambah nominal ini (hanya dari Laporan Integritas, Ide, atau pemberian objektif Management).">
                  <NumberUnit value={settings.point_plus_bonus_rp ?? 10000} onChange={(v) => updateField('point_plus_bonus_rp', v)} min={0} step={1000} unit="Rp" width="w-24" />
                </SettingRow>
                <SettingRow title="Masa Kerja Minimum Berhak SC" description="Staf berlabel Berhak SC jika masa kerja strictly lebih dari jumlah bulan ini.">
                  <NumberUnit value={settings.sc_eligibility_months ?? 3} onChange={(v) => updateField('sc_eligibility_months', v)} min={0} max={24} unit="bulan" width="w-16" />
                </SettingRow>
              </div>
            )}

            {activeCat === 'PAYROLL' && (
              <div>
                <SettingRow title="Pembagi Hari Kerja" description="Dipakai untuk menghitung gaji harian pokok & uang kehadiran per hari (default: 26).">
                  <NumberUnit value={settings.payroll_divisor_days ?? 26} onChange={(v) => updateField('payroll_divisor_days', v)} min={1} max={31} unit="hari" width="w-16" />
                </SettingRow>
                <SettingRow title="Batasi Maksimal Hari Dibayar" description="Jika aktif, hari hadir + cuti di atas batas tidak melebihi gaji pokok/kehadiran penuh.">
                  <Toggle checked={settings.payroll_cap_paid_days_enabled !== false} onChange={(v) => updateField('payroll_cap_paid_days_enabled', v)} />
                </SettingRow>
                <SettingRow title="Maksimal Hari Dibayar / Bulan" description="Batas atas hari kerja dibayar ketika fitur batas aktif (default: 26 hari).">
                  <NumberUnit value={settings.payroll_max_paid_days ?? 26} onChange={(v) => updateField('payroll_max_paid_days', v)} min={1} max={31} unit="hari" width="w-16" />
                </SettingRow>
                <SettingRow
                  title="Override Hari Kerja per Bulan"
                  description="Mengatur pembagi gaji pokok, uang kehadiran, & batas maksimal hari dibayar khusus untuk bulan tertentu (mis. 2026-12 = 27 hari)."
                >
                  <div className="flex flex-col items-end gap-2 w-full sm:w-auto">
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <input
                        type="month"
                        value={ovMonth}
                        onChange={(e) => setOvMonth(e.target.value)}
                        className="px-2 py-1 rounded-lg bg-[#0e1218] border border-[#2b3545] text-xs font-semibold text-[#e6ecf5]"
                      />
                      <NumberUnit value={ovDays} onChange={(v) => setOvDays(v)} min={1} max={31} unit="hari" width="w-14" />
                      <button
                        type="button"
                        onClick={() => {
                          const pk = String(ovMonth || '').trim().slice(0, 7);
                          const d = Math.min(31, Math.max(1, Math.round(Number(ovDays) || 26)));
                          if (!/^\d{4}-\d{2}$/.test(pk)) return;
                          const prevMap = (settings.payroll_period_overrides && typeof settings.payroll_period_overrides === 'object')
                            ? settings.payroll_period_overrides
                            : {};
                          updateField('payroll_period_overrides', {
                            ...prevMap,
                            [pk]: { divisorDays: d, maxPaidDays: d }
                          });
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#3b699e] hover:bg-[#4b7cb5] text-white text-xs font-bold cursor-pointer"
                      >
                        Terapkan
                      </button>
                    </div>
                    {settings.payroll_period_overrides && Object.keys(settings.payroll_period_overrides).length > 0 && (
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {Object.entries(settings.payroll_period_overrides)
                          .sort(([a], [b]) => b.localeCompare(a))
                          .map(([pk, ov]) => (
                            <span
                              key={pk}
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-[#3c638c] bg-[#17283b] text-[#9ec4ed]"
                            >
                              {pk}: {ov?.divisorDays ?? ov?.maxPaidDays ?? 26} hr
                              <button
                                type="button"
                                onClick={() => {
                                  const nextMap = { ...(settings.payroll_period_overrides || {}) };
                                  delete nextMap[pk];
                                  updateField('payroll_period_overrides', nextMap);
                                }}
                                className="text-[#94a3b8] hover:text-[#eb7663] cursor-pointer leading-none"
                                title={`Hapus override ${pk}`}
                              >
                                ×
                              </button>
                            </span>
                          ))}
                      </div>
                    )}
                  </div>
                </SettingRow>
                <SettingRow title="Masukkan Lembur ke Slip Gaji" description="Menjumlahkan lembur berstatus APPROVED / PARTIAL ke dalam THP.">
                  <Toggle checked={settings.payroll_include_overtime !== false} onChange={(v) => updateField('payroll_include_overtime', v)} />
                </SettingRow>
                <SettingRow title="Tarif Lembur per Jam" description="Nominal upah lembur per 60 menit lembur yang disetujui (default: Rp 15.000 / jam).">
                  <NumberUnit value={settings.payroll_overtime_rate_per_hour ?? 15000} onChange={(v) => updateField('payroll_overtime_rate_per_hour', v)} min={0} step={1000} unit="Rp/jam" width="w-24" />
                </SettingRow>
                <SettingRow title="Interval Kelipatan Denda Telat" description="Sinkron dengan tab Denda & SC — setiap kelipatan menit ini dikenakan potongan.">
                  <NumberUnit value={settings.late_penalty_interval_minutes ?? 10} onChange={(v) => updateField('late_penalty_interval_minutes', v)} min={1} max={60} unit="menit" width="w-16" />
                </SettingRow>
                <SettingRow title="Nominal Potongan Telat" description="Sinkron dengan tab Denda & SC — nominal potongan per kelipatan telat.">
                  <NumberUnit value={settings.late_penalty_amount_rp ?? 50000} onChange={(v) => updateField('late_penalty_amount_rp', v)} min={0} step={5000} unit="Rp" width="w-24" />
                </SettingRow>
                <SettingRow title="Sertakan Poin ke Perhitungan THP" description="Biarkan NONAKTIF jika poin dipisahkan dari gaji & hanya ditampilkan sebagai evaluasi.">
                  <Toggle checked={Boolean(settings.payroll_include_points_in_thp)} onChange={(v) => updateField('payroll_include_points_in_thp', v)} />
                </SettingRow>
              </div>
            )}

            {activeCat === 'ROSTER' && (
              <div>
                <SettingRow title="Roster Wajib ACC Manager" description="Pengajuan roster mingguan Captain masuk antrean ACC sebelum terpublish.">
                  <Toggle checked={settings.roster_require_manager_approval !== false} onChange={(v) => updateField('roster_require_manager_approval', v)} />
                </SettingRow>
                <SettingRow title="Tukar Shift Wajib ACC Teman" description="Rekan yang diajak tukar wajib menekan Setuju Tukar lebih dulu.">
                  <Toggle checked={settings.swap_require_peer_approval !== false} onChange={(v) => updateField('swap_require_peer_approval', v)} />
                </SettingRow>
                <SettingRow title="Tukar Shift Wajib ACC Manager" description="Setelah disetujui teman, tukar shift masuk antrean ACC Management.">
                  <Toggle checked={Boolean(settings.swap_require_manager_approval)} onChange={(v) => updateField('swap_require_manager_approval', v)} />
                </SettingRow>
                <SettingRow title="Reminder Captain Belum Buat Roster" description="Kirim pengingat ke Captain jika jadwal minggu depan belum dibuat.">
                  <Toggle checked={settings.captain_roster_reminder_enabled !== false} onChange={(v) => updateField('captain_roster_reminder_enabled', v)} />
                </SettingRow>
                <SettingRow title="Validasi Piket Toilet Server LC" description="Peringatan jika ada shift Server LC tanpa petugas piket toilet.">
                  <Toggle checked={settings.enable_piket_toilet_validation !== false} onChange={(v) => updateField('enable_piket_toilet_validation', v)} />
                </SettingRow>
                <SettingRow title="Kuota Cuti Tahunan" description="Jumlah hari cuti tahunan per staf per tahun kalender.">
                  <NumberUnit value={settings.annual_leave_quota_days ?? 12} onChange={(v) => updateField('annual_leave_quota_days', v)} min={0} max={30} unit="hari" width="w-16" />
                </SettingRow>
                <SettingRow title="Minimal Pengajuan Cuti (H-)" description="Berapa hari sebelum tanggal cuti pengajuan wajib dikirim.">
                  <NumberUnit value={settings.annual_leave_min_notice_days ?? 14} onChange={(v) => updateField('annual_leave_min_notice_days', v)} min={0} max={60} unit="hari" width="w-16" />
                </SettingRow>
                <SettingRow title="Wajib Foto Bukti Lembur" description="Staf wajib melampirkan foto datang & pulang saat mengajukan lembur.">
                  <Toggle checked={settings.enable_overtime_photo_proof !== false} onChange={(v) => updateField('enable_overtime_photo_proof', v)} />
                </SettingRow>
                <SettingRow
                  title="Jadwal Split Shift (Cleaning Service)"
                  description="Jam masuk & pulang 2 sesi dalam 1 hari untuk opsi SPLIT Cleaning Service."
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <div className="flex items-center gap-1 bg-[#FAF9F6] border border-[#DFDDD4] rounded-md px-2 py-1">
                      <span className="text-[10.5px] font-bold text-[#71716A]">Sesi 1:</span>
                      <TimeInput24
                        value={settings.cs_split_session1_start || '10:00'}
                        onChange={(e) => updateField('cs_split_session1_start', e.target.value)}
                        allowEmpty={false}
                        className="font-mono font-semibold bg-transparent"
                      />
                      <span>–</span>
                      <TimeInput24
                        value={settings.cs_split_session1_end || '15:00'}
                        onChange={(e) => updateField('cs_split_session1_end', e.target.value)}
                        allowEmpty={false}
                        className="font-mono font-semibold bg-transparent"
                      />
                    </div>
                    <div className="flex items-center gap-1 bg-[#FAF9F6] border border-[#DFDDD4] rounded-md px-2 py-1">
                      <span className="text-[10.5px] font-bold text-[#71716A]">Sesi 2:</span>
                      <TimeInput24
                        value={settings.cs_split_session2_start || '22:00'}
                        onChange={(e) => updateField('cs_split_session2_start', e.target.value)}
                        allowEmpty={false}
                        className="font-mono font-semibold bg-transparent"
                      />
                      <span>–</span>
                      <TimeInput24
                        value={settings.cs_split_session2_end || '03:00'}
                        onChange={(e) => updateField('cs_split_session2_end', e.target.value)}
                        allowEmpty={false}
                        className="font-mono font-semibold bg-transparent"
                      />
                    </div>
                  </div>
                </SettingRow>
              </div>
            )}

            {activeCat === 'PORTAL' && (
              <div>
                <SettingRow title="Leaderboard Staf Terajin" description="Tampilkan kartu & modal leaderboard bulanan.">
                  <Toggle checked={settings.enable_leaderboard !== false} onChange={(v) => updateField('enable_leaderboard', v)} />
                </SettingRow>
                <SettingRow title="Zona Zombie Spotlight" description="Tampilkan sorotan wake-up call di bagian bawah leaderboard.">
                  <Toggle checked={settings.enable_zombie_spotlight !== false} onChange={(v) => updateField('enable_zombie_spotlight', v)} />
                </SettingRow>
                <SettingRow title="Kuis Mingguan" description="Tampilkan menu kuis mingguan di Staff Portal.">
                  <Toggle checked={settings.enable_weekly_quiz !== false} onChange={(v) => updateField('enable_weekly_quiz', v)} />
                </SettingRow>
                <SettingRow title="Kuis Mingguan Bersifat Wajib" description="Beri tanda wajib 1x per minggu bagi staf.">
                  <Toggle checked={settings.weekly_quiz_mandatory !== false} onChange={(v) => updateField('weekly_quiz_mandatory', v)} />
                </SettingRow>
                <SettingRow title="Portalgram (Social Feed)" description="Tampilkan tab Portalgram di Staff Portal.">
                  <Toggle checked={settings.enable_portalgram !== false} onChange={(v) => updateField('enable_portalgram', v)} />
                </SettingRow>
                <SettingRow title="Batas Foto Portalgram / Hari" description="Maksimal upload foto per staf per hari.">
                  <NumberUnit value={settings.portalgram_max_photos_per_day ?? 3} onChange={(v) => updateField('portalgram_max_photos_per_day', v)} min={1} max={20} unit="foto" width="w-16" />
                </SettingRow>
                <SettingRow title="Auto-Hapus Postingan Portalgram" description="Hapus otomatis postingan lama agar storage hemat.">
                  <NumberUnit value={settings.portalgram_retention_days ?? 15} onChange={(v) => updateField('portalgram_retention_days', v)} min={3} max={90} unit="hari" width="w-16" />
                </SettingRow>
                <SettingRow title="Bintang Apresiasi (Kudos)" description="Izinkan staf saling mengirim bintang apresiasi.">
                  <Toggle checked={settings.enable_kudos_stars !== false} onChange={(v) => updateField('enable_kudos_stars', v)} />
                </SettingRow>
                <SettingRow title="Saran, Masukan & Ide" description="Tampilkan menu kirim saran/ide ke inbox Manager.">
                  <Toggle checked={settings.enable_staff_suggestions !== false} onChange={(v) => updateField('enable_staff_suggestions', v)} />
                </SettingRow>
                <SettingRow title="Interval Cek Toilet (QR)" description="Batas waktu pengecekan toilet sebelum status menjadi Terlambat.">
                  <NumberUnit value={settings.toilet_check_interval_minutes ?? 120} onChange={(v) => updateField('toilet_check_interval_minutes', v)} min={30} max={360} step={15} unit="menit" width="w-16" />
                </SettingRow>
              </div>
            )}

            {activeCat === 'NOTIF_EXPORT' && (
              <div>
                <SettingRow title="Push Notif Pengingat Shift" description="Kirim notifikasi sebelum shift staf dimulai.">
                  <Toggle checked={settings.push_notify_shift_reminder !== false} onChange={(v) => updateField('push_notify_shift_reminder', v)} />
                </SettingRow>
                <SettingRow title="Push Notif Tukar Shift" description="Beri tahu teman & manager saat ada ajakan tukar shift.">
                  <Toggle checked={settings.push_notify_swap_request !== false} onChange={(v) => updateField('push_notify_swap_request', v)} />
                </SettingRow>
                <SettingRow title="Push Notif Update Izin & Cuti" description="Beri tahu staf saat pengajuan izin/cuti di-ACC atau ditolak.">
                  <Toggle checked={settings.push_notify_leave_update !== false} onChange={(v) => updateField('push_notify_leave_update', v)} />
                </SettingRow>
                <SettingRow title="Push Notif Update Poin" description="Beri tahu staf saat mendapat poin plus atau sanksi.">
                  <Toggle checked={settings.push_notify_point_update !== false} onChange={(v) => updateField('push_notify_point_update', v)} />
                </SettingRow>
                <SettingRow title="Batas Arsip Export Excel" description="Rentang hari maksimal yang dapat ditarik ke laporan Excel.">
                  <NumberUnit value={settings.export_retention_days ?? 45} onChange={(v) => updateField('export_retention_days', v)} min={7} max={180} unit="hari" width="w-16" />
                </SettingRow>
                <SettingRow title="Sertakan NON-AKTIF di Sheet Biodata" description="Tampilkan karyawan resign di bagian bawah dengan label NON-AKTIF.">
                  <Toggle checked={settings.excel_show_inactive_staff_biodata !== false} onChange={(v) => updateField('excel_show_inactive_staff_biodata', v)} />
                </SettingRow>
                <SettingRow title="Tampilkan Label Berhak SC di Excel" description="Beri flag Berhak SC bagi staf dengan masa kerja di atas batas bulan.">
                  <Toggle checked={settings.excel_include_berhak_sc !== false} onChange={(v) => updateField('excel_include_berhak_sc', v)} />
                </SettingRow>

                <div className="mt-4 pt-4 border-t border-[#EFECE4] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[13px] font-bold text-[#18181B]">Komponen Data Export Excel &amp; PDF</div>
                      <div className="text-[11.5px] text-[#71716A]">
                        Pilih bagian mana saja yang disertakan saat export. Pengaturan ini tersimpan permanen setelah Anda klik Simpan.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={applyCaptainPerformancePreset}
                      className="px-2.5 py-1.5 rounded-md bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-[11px] font-bold cursor-pointer transition"
                    >
                      Mode Performa Captain (Tanpa Data Pribadi &amp; Potongan)
                    </button>
                  </div>

                  {(() => {
                    const expCfg = getExportCfg();
                    const allChecked = Boolean(expCfg.include_all) || EXCEL_EXPORT_KEYS.every((k) => Boolean(expCfg[k]));
                    const rekapActive = Boolean(expCfg.sheet_jp_karaoke || expCfg.sheet_luckycat);
                    const rosterActive = Boolean(expCfg.sheet_roster_jp || expCfg.sheet_roster_lc);
                    const bioActive = Boolean(expCfg.sheet_biodata);

                    return (
                      <div className="space-y-3 pb-3">
                        <label className="flex items-center gap-3 p-3 rounded-lg border-2 border-[#18181B] bg-[#FAF9F6] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={allChecked}
                            onChange={(e) => toggleAllExportItems(e.target.checked)}
                            className="w-4 h-4 accent-[#18181B] cursor-pointer"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-black text-[#18181B]">ALL — Ekspor Semua Sheet &amp; Semua Kolom</div>
                            <div className="text-[11px] text-[#71716A]">1x centang untuk menyertakan seluruh sheet, potongan Rp, biodata pribadi, poin, lembur, izin, dan SC.</div>
                          </div>
                        </label>

                        {/* Group 1: Sheet Rekap Absensi & Gaji */}
                        <div className="rounded-lg border border-[#E7E5DE] bg-white p-3 space-y-2.5">
                          <div className="text-[11px] font-black uppercase tracking-wider text-[#18181B]">1. Sheet Rekap Absensi &amp; Performa</div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {[
                              { key: 'sheet_jp_karaoke', label: 'Sheet Rekap JP Karaoke' },
                              { key: 'sheet_luckycat', label: 'Sheet Rekap LuckyCat' }
                            ].map((sh) => (
                              <label key={sh.key} className="flex items-center gap-2 p-2 rounded-md border border-[#E7E5DE] bg-[#FAF9F6] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(expCfg[sh.key])}
                                  onChange={() => toggleExportItem(sh.key)}
                                  className="w-4 h-4 accent-[#18181B] cursor-pointer"
                                />
                                <span className="text-xs font-bold text-[#18181B]">{sh.label}</span>
                              </label>
                            ))}
                          </div>
                          <div className={`pl-3 border-l-2 border-[#E7E5DE] space-y-1.5 ${!rekapActive ? 'opacity-50' : ''}`}>
                            <div className="text-[10.5px] font-bold text-[#71716A]">
                              Kolom di dalam Sheet Rekap {!rekapActive && '(aktifkan minimal 1 Sheet Rekap di atas)'}:
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {[
                                { key: 'include_deductions', label: 'Kolom Potongan Gaji (Rp)' },
                                { key: 'include_points', label: 'Kolom Total Poin' },
                                { key: 'include_overtime', label: 'Kolom Lembur & Alasan' },
                                { key: 'include_leave', label: 'Kolom Izin / Sakit / Cuti' },
                                { key: 'include_sc_eligibility', label: 'Label Kelayakan SC (Berhak SC)' }
                              ].map((col) => (
                                <label key={col.key} className={`flex items-center gap-2 p-1.5 rounded border border-[#EFECE4] ${rekapActive ? 'cursor-pointer hover:bg-[#FAF9F6]' : 'cursor-not-allowed'}`}>
                                  <input
                                    type="checkbox"
                                    disabled={!rekapActive}
                                    checked={Boolean(expCfg[col.key])}
                                    onChange={() => toggleExportItem(col.key)}
                                    className="w-3.5 h-3.5 accent-[#18181B]"
                                  />
                                  <span className="text-[11px] font-semibold text-[#18181B]">{col.label}</span>
                                </label>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* Group 2: Sheet Roster Matrix */}
                        <div className="rounded-lg border border-[#E7E5DE] bg-white p-3 space-y-2.5">
                          <div className="text-[11px] font-black uppercase tracking-wider text-[#18181B]">2. Sheet Roster Matrix</div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {[
                              { key: 'sheet_roster_jp', label: 'Sheet Roster Matrix JP Karaoke' },
                              { key: 'sheet_roster_lc', label: 'Sheet Roster Matrix LuckyCat' }
                            ].map((sh) => (
                              <label key={sh.key} className="flex items-center gap-2 p-2 rounded-md border border-[#E7E5DE] bg-[#FAF9F6] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(expCfg[sh.key])}
                                  onChange={() => toggleExportItem(sh.key)}
                                  className="w-4 h-4 accent-[#18181B] cursor-pointer"
                                />
                                <span className="text-xs font-bold text-[#18181B]">{sh.label}</span>
                              </label>
                            ))}
                          </div>
                          <div className={`pl-3 border-l-2 border-[#E7E5DE] space-y-1.5 ${!rosterActive ? 'opacity-50' : ''}`}>
                            <div className="text-[10.5px] font-bold text-[#71716A]">
                              Bagian di dalam Sheet Roster {!rosterActive && '(aktifkan minimal 1 Sheet Roster di atas)'}:
                            </div>
                            <label className={`flex items-center gap-2 p-1.5 rounded border border-[#EFECE4] ${rosterActive ? 'cursor-pointer hover:bg-[#FAF9F6]' : 'cursor-not-allowed'}`}>
                              <input
                                type="checkbox"
                                disabled={!rosterActive}
                                checked={Boolean(expCfg.include_roster_expected_real)}
                                onChange={() => toggleExportItem('include_roster_expected_real')}
                                className="w-3.5 h-3.5 accent-[#18181B]"
                              />
                              <span className="text-[11px] font-semibold text-[#18181B]">Tabel Rincian Expected vs Real per Staf</span>
                            </label>
                          </div>
                        </div>

                        {/* Group 3: Sheet Data Detail Karyawan */}
                        <div className="rounded-lg border border-[#E7E5DE] bg-white p-3 space-y-2.5">
                          <div className="text-[11px] font-black uppercase tracking-wider text-[#18181B]">3. Sheet Data Detail Karyawan (Biodata)</div>
                          <label className="flex items-center gap-2 p-2 rounded-md border border-[#E7E5DE] bg-[#FAF9F6] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(expCfg.sheet_biodata)}
                              onChange={() => toggleExportItem('sheet_biodata')}
                              className="w-4 h-4 accent-[#18181B] cursor-pointer"
                            />
                            <span className="text-xs font-bold text-[#18181B]">Sertakan Sheet Data Detail Karyawan</span>
                          </label>
                          <div className={`pl-3 border-l-2 border-[#E7E5DE] space-y-1.5 ${!bioActive ? 'opacity-50' : ''}`}>
                            <div className="text-[10.5px] font-bold text-[#71716A]">
                              Kolom di dalam Sheet Biodata {!bioActive && '(aktifkan Sheet Data Detail di atas)'}:
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                              {[
                                { key: 'include_bio_ktp', label: 'NIK (KTP) & Foto KTP' },
                                { key: 'include_bio_contact', label: 'Alamat & No Wa Darurat' },
                                { key: 'include_bio_bank', label: 'Data Rekening Bank' }
                              ].map((col) => (
                                <label key={col.key} className={`flex items-center gap-2 p-1.5 rounded border border-[#EFECE4] ${bioActive ? 'cursor-pointer hover:bg-[#FAF9F6]' : 'cursor-not-allowed'}`}>
                                  <input
                                    type="checkbox"
                                    disabled={!bioActive}
                                    checked={Boolean(expCfg[col.key])}
                                    onChange={() => toggleExportItem(col.key)}
                                    className="w-3.5 h-3.5 accent-[#18181B]"
                                  />
                                  <span className="text-[11px] font-semibold text-[#18181B]">{col.label}</span>
                                </label>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}
          </div>

          {/* Sticky Footer / Unsaved Changes Bar */}
          <div className={`px-6 py-3 border-t flex items-center justify-between gap-3 text-xs ${
            isDirty ? 'bg-amber-50 border-amber-200' : 'bg-[#FAF9F6] border-[#EFECE4]'
          }`}>
            <span className={isDirty ? 'font-semibold text-amber-900' : 'text-[#71716A]'}>
              {isDirty
                ? 'Ada perubahan yang belum disimpan.'
                : settings.updated_at
                ? `Terakhir disimpan oleh ${settings.updated_by || 'Manager'} • ${formatWitaDateTime24(settings.updated_at)}`
                : 'Semua pengaturan tersinkronisasi.'}
            </span>
            <div className="flex items-center gap-2">
              {isDirty && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="px-3 py-1.5 rounded-md bg-white border border-[#DFDDD4] font-semibold text-[#52524B] hover:text-[#18181B] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="px-4 py-1.5 rounded-md bg-[#18181B] hover:bg-[#27272A] text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Menyimpan...' : 'Simpan & Terapkan'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
