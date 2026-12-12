import React, { useState, useEffect } from 'react';
import { Sliders, Shield, Calendar, Clock, AlertTriangle, Sparkles, Save, RefreshCw } from 'lucide-react';
import { getMasterSettings, saveMasterSettings } from '../../utils/api';
import { showToast } from '../Common/Toast';

const PERMISSION_ITEMS = [
  { key: 'POINT', label: 'Poin Plus / Minus' },
  { key: 'LEAVE', label: 'Izin / Sakit / Cuti' },
  { key: 'LATE_REVIEW', label: 'Review & ACC Telat' },
  { key: 'OVERTIME', label: 'Lembur' },
  { key: 'ROSTER', label: 'ACC Pengajuan Roster' },
  { key: 'SWAPS', label: 'ACC Tukar Shift' },
  { key: 'SHIFT_EDIT', label: 'Edit / Override Absensi' },
  { key: 'REPORTS', label: 'Aduan, Ide & Bintang' },
  { key: 'TOILET', label: 'Kebersihan Toilet (QR)' }
];

export default function MasterSettingsTab({ adminAuth }) {
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await getMasterSettings();
      setSettings(data);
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

  const handleSave = async (e) => {
    e.preventDefault();
    if (!settings) return;
    const pin = adminAuth?.pin || sessionStorage.getItem('manager_pin') || (adminAuth?.role === 'MANAGER' ? '8980' : '');
    setSaving(true);
    try {
      const res = await saveMasterSettings(settings, pin);
      setSettings(res.settings || settings);
      showToast('Master Settings berhasil disimpan & disinkronkan!', 'success');
    } catch (err) {
      showToast(err.message || 'Gagal menyimpan Master Settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !settings) {
    return (
      <div className="bg-white border border-[#E7E5DE] rounded-xl p-8 text-center text-sm text-[#71716A]">
        Memuat Master Settings...
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-4 animate-fade-in text-[#18181B]">
      {/* Header */}
      <div className="bg-white border border-[#E7E5DE] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#18181B] text-white flex items-center justify-center shrink-0">
            <Sliders className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#18181B]">Master Settings</h3>
            <p className="text-xs text-[#71716A]">
              Pengaturan terpusat untuk hak akses, cut-off, denda, dan aturan operasional
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="px-3 py-2 rounded-lg bg-[#FAF9F6] hover:bg-[#EFECE4] border border-[#E7E5DE] text-xs font-semibold text-[#18181B] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-[#18181B] hover:bg-[#27272A] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
          </button>
        </div>
      </div>

      {/* 1. Hak Akses Assistant Manager */}
      <div className="bg-white border border-[#E7E5DE] rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#18181B] border-b border-[#EFECE4] pb-2">
          <Shield className="w-4 h-4 text-blue-700" />
          <span>Hak Akses Assistant Manager</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {[
            { id: 'VIEW_ONLY', title: 'View Only', desc: 'Hanya melihat laporan & export' },
            { id: 'PARTIAL_DECISION', title: 'Partial Decision', desc: 'Pilih modul yang boleh di-ACC/edit' },
            { id: 'CAN_EDIT', title: 'Can Edit', desc: 'Akses edit penuh (kecuali pengaturan sistem)' }
          ].map((opt) => {
            const active = settings.assistant_manager_mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => updateField('assistant_manager_mode', opt.id)}
                className={`p-3 rounded-lg border text-left transition cursor-pointer ${
                  active
                    ? 'bg-[#18181B] text-white border-[#18181B]'
                    : 'bg-[#FAF9F6] text-[#18181B] border-[#E7E5DE] hover:border-[#18181B]/40'
                }`}
              >
                <div className="text-xs font-bold">{opt.title}</div>
                <div className={`text-[11px] mt-0.5 ${active ? 'text-slate-200' : 'text-[#71716A]'}`}>
                  {opt.desc}
                </div>
              </button>
            );
          })}
        </div>

        {settings.assistant_manager_mode === 'PARTIAL_DECISION' && (
          <div className="pt-2">
            <div className="text-[11px] font-semibold text-[#52524B] mb-2">
              Pilih modul yang boleh di-ACC / diedit oleh Assistant Manager:
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {PERMISSION_ITEMS.map((perm) => {
                const checked = Boolean(settings.assistant_manager_permissions?.[perm.key]);
                return (
                  <label
                    key={perm.key}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                      checked
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                        : 'bg-[#FAF9F6] border-[#E7E5DE] text-[#52524B]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => togglePermission(perm.key)}
                      className="accent-emerald-600 w-3.5 h-3.5"
                    />
                    <span>{perm.label}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 2. Siklus Cut-Off */}
      <div className="bg-white border border-[#E7E5DE] rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#18181B] border-b border-[#EFECE4] pb-2">
          <Calendar className="w-4 h-4 text-emerald-700" />
          <span>Siklus Cut-Off (Poin, Leaderboard, Payroll, Harian)</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-2">
            <label className="font-bold text-[#18181B] block">Cut-Off Poin (Bulanan)</label>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[#71716A]">Tgl</span>
              <input
                type="number"
                min="1"
                max="31"
                value={settings.point_cutoff_start_day}
                onChange={(e) => updateField('point_cutoff_start_day', Number(e.target.value))}
                className="w-16 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold"
              />
              <span className="text-[11px] text-[#71716A]">s/d Tgl</span>
              <input
                type="number"
                min="1"
                max="31"
                value={settings.point_cutoff_end_day}
                onChange={(e) => updateField('point_cutoff_end_day', Number(e.target.value))}
                className="w-16 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold"
              />
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-2">
            <label className="font-bold text-[#18181B] block">Cut-Off Leaderboard</label>
            <select
              value={settings.leaderboard_reset_mode}
              onChange={(e) => updateField('leaderboard_reset_mode', e.target.value)}
              className="w-full px-2 py-1.5 rounded border border-[#E2E0D8] bg-white font-semibold"
            >
              <option value="MONTHLY_1ST">Tanggal 1 s/d Akhir Bulan</option>
              <option value="CUSTOM_DAY">Custom Tanggal</option>
            </select>
            {settings.leaderboard_reset_mode === 'CUSTOM_DAY' && (
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-[#71716A]">Mulai Tgl:</span>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={settings.leaderboard_cutoff_day}
                  onChange={(e) => updateField('leaderboard_cutoff_day', Number(e.target.value))}
                  className="w-16 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold"
                />
              </div>
            )}
          </div>

          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-2">
            <label className="font-bold text-[#18181B] block">Cut-Off Absensi / Payroll</label>
            <select
              value={settings.payroll_cutoff_mode}
              onChange={(e) => updateField('payroll_cutoff_mode', e.target.value)}
              className="w-full px-2 py-1.5 rounded border border-[#E2E0D8] bg-white font-semibold"
            >
              <option value="MONTH_FULL">Awal s/d Akhir Bulan</option>
              <option value="CUSTOM_DAY">Custom Tanggal</option>
            </select>
            {settings.payroll_cutoff_mode === 'CUSTOM_DAY' && (
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={settings.payroll_cutoff_start_day}
                  onChange={(e) => updateField('payroll_cutoff_start_day', Number(e.target.value))}
                  className="w-14 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold"
                />
                <span className="text-[11px] text-[#71716A]">s/d</span>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={settings.payroll_cutoff_end_day}
                  onChange={(e) => updateField('payroll_cutoff_end_day', Number(e.target.value))}
                  className="w-14 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold"
                />
              </div>
            )}
          </div>

          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold text-[#18181B] block">Cut-Off Absensi Harian (WITA)</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="0"
                max="12"
                value={settings.daily_cutoff_hour}
                onChange={(e) => updateField('daily_cutoff_hour', Number(e.target.value))}
                className="w-16 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold"
              />
              <span className="text-[11px] text-[#71716A]">:00 Pagi (Auto Missing Checkout)</span>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold text-[#18181B] block">Durasi Missing Checkout</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="60"
                max="720"
                step="30"
                value={settings.missing_checkout_minutes}
                onChange={(e) => updateField('missing_checkout_minutes', Number(e.target.value))}
                className="w-20 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold"
              />
              <span className="text-[11px] text-[#71716A]">
                menit ({(Number(settings.missing_checkout_minutes || 540) / 60).toFixed(1)} jam)
              </span>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold text-[#18181B] block">Reminder Absen Sebelum Shift</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="5"
                max="120"
                value={settings.roster_reminder_minutes_before}
                onChange={(e) => updateField('roster_reminder_minutes_before', Number(e.target.value))}
                className="w-16 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold"
              />
              <span className="text-[11px] text-[#71716A]">menit sebelum shift</span>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Kebijakan Telat, Poin & Service Charge */}
      <div className="bg-white border border-[#E7E5DE] rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#18181B] border-b border-[#EFECE4] pb-2">
          <AlertTriangle className="w-4 h-4 text-amber-700" />
          <span>Kebijakan Telat, Poin &amp; Service Charge</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold text-[#18181B] block">Toleransi Telat (Grace Period)</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="0"
                max="60"
                value={settings.late_grace_minutes}
                onChange={(e) => updateField('late_grace_minutes', Number(e.target.value))}
                className="w-20 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold"
              />
              <span className="text-[11px] text-[#71716A]">menit</span>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold text-[#18181B] block">Kelipatan Denda Telat</label>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[#71716A]">Rp</span>
              <input
                type="number"
                min="0"
                step="5000"
                value={settings.late_penalty_amount_rp}
                onChange={(e) => updateField('late_penalty_amount_rp', Number(e.target.value))}
                className="w-24 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold"
              />
              <span className="text-[11px] text-[#71716A]">/ {settings.late_penalty_interval_minutes} mnt</span>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold text-[#18181B] block">Potongan Poin Minus</label>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[#71716A]">Rp</span>
              <input
                type="number"
                min="0"
                step="1000"
                value={settings.point_minus_deduction_rp}
                onChange={(e) => updateField('point_minus_deduction_rp', Number(e.target.value))}
                className="w-24 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold"
              />
              <span className="text-[11px] text-[#71716A]">per poin minus</span>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold text-[#18181B] block">Masa Kerja Minimum Berhak SC</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="0"
                max="24"
                value={settings.sc_eligibility_months}
                onChange={(e) => updateField('sc_eligibility_months', Number(e.target.value))}
                className="w-16 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold"
              />
              <span className="text-[11px] text-[#71716A]">bulan (lebih dari)</span>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Toilet QR & Portalgram */}
      <div className="bg-white border border-[#E7E5DE] rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#18181B] border-b border-[#EFECE4] pb-2">
          <Sparkles className="w-4 h-4 text-purple-700" />
          <span>Toilet QR, Portalgram &amp; Operasional</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold text-[#18181B] block">Interval Cek Toilet (QR)</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="30"
                max="360"
                step="15"
                value={settings.toilet_check_interval_minutes}
                onChange={(e) => updateField('toilet_check_interval_minutes', Number(e.target.value))}
                className="w-20 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold"
              />
              <span className="text-[11px] text-[#71716A]">menit</span>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold text-[#18181B] block">Batas Foto Portalgram / Hari</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="1"
                max="20"
                value={settings.portalgram_max_photos_per_day}
                onChange={(e) => updateField('portalgram_max_photos_per_day', Number(e.target.value))}
                className="w-16 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold"
              />
              <span className="text-[11px] text-[#71716A]">foto / staff / hari</span>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold text-[#18181B] block">Auto-Hapus Portalgram</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="3"
                max="90"
                value={settings.portalgram_retention_days}
                onChange={(e) => updateField('portalgram_retention_days', Number(e.target.value))}
                className="w-16 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold"
              />
              <span className="text-[11px] text-[#71716A]">hari</span>
            </div>
          </div>

          <label className="flex items-center gap-2 p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(settings.require_selfie_checkin)}
              onChange={(e) => updateField('require_selfie_checkin', e.target.checked)}
              className="accent-[#18181B] w-4 h-4"
            />
            <span className="font-semibold">Wajib Selfie saat Absen Masuk</span>
          </label>

          <label className="flex items-center gap-2 p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(settings.allow_early_checkout_request)}
              onChange={(e) => updateField('allow_early_checkout_request', e.target.checked)}
              className="accent-[#18181B] w-4 h-4"
            />
            <span className="font-semibold">Izinkan Pengajuan Pulang Awal</span>
          </label>
        </div>
      </div>

      {/* 5. Geofence, Keamanan, Shift & Istirahat */}
      <div className="bg-white border border-[#E7E5DE] rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#18181B] border-b border-[#EFECE4] pb-2">
          <Clock className="w-4 h-4 text-sky-700" />
          <span>Absensi, Geofence, Biometrik &amp; Istirahat</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold block">Radius Geofence GPS</label>
            <div className="flex items-center gap-2">
              <input type="number" min="20" max="2000" value={settings.geofence_radius_meters ?? 150} onChange={(e) => updateField('geofence_radius_meters', Number(e.target.value))} className="w-20 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold" />
              <span className="text-[11px] text-[#71716A]">meter</span>
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold block">Minimal Kecocokan Wajah</label>
            <div className="flex items-center gap-2">
              <input type="number" min="10" max="95" value={settings.min_face_match_percent ?? 50} onChange={(e) => updateField('min_face_match_percent', Number(e.target.value))} className="w-20 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold" />
              <span className="text-[11px] text-[#71716A]">%</span>
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold block">Toleransi Absen Pulang Awal</label>
            <div className="flex items-center gap-2">
              <input type="number" min="0" max="60" value={settings.allow_checkout_early_minutes ?? 0} onChange={(e) => updateField('allow_checkout_early_minutes', Number(e.target.value))} className="w-20 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold" />
              <span className="text-[11px] text-[#71716A]">menit (0 = tepat jam pulang)</span>
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold block">Durasi Shift Fleksibel</label>
            <div className="flex items-center gap-2">
              <input type="number" min="4" max="14" value={settings.flexible_shift_hours ?? 9} onChange={(e) => updateField('flexible_shift_hours', Number(e.target.value))} className="w-20 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold" />
              <span className="text-[11px] text-[#71716A]">jam</span>
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold block">Batas Maksimal Istirahat</label>
            <div className="flex items-center gap-2">
              <input type="number" min="15" max="180" value={settings.break_max_duration_minutes ?? 60} onChange={(e) => updateField('break_max_duration_minutes', Number(e.target.value))} className="w-20 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold" />
              <span className="text-[11px] text-[#71716A]">menit</span>
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold block">Auto-Hapus Foto Absensi</label>
            <div className="flex items-center gap-2">
              <input type="number" min="14" max="365" value={settings.auto_purge_attendance_photos_days ?? 60} onChange={(e) => updateField('auto_purge_attendance_photos_days', Number(e.target.value))} className="w-20 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold" />
              <span className="text-[11px] text-[#71716A]">hari</span>
            </div>
          </div>
          <label className="flex items-center gap-2 p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] cursor-pointer">
            <input type="checkbox" checked={Boolean(settings.enforce_wifi_check)} onChange={(e) => updateField('enforce_wifi_check', e.target.checked)} className="accent-[#18181B] w-4 h-4" />
            <span className="font-semibold">Wajib Validasi WiFi Venue</span>
          </label>
        </div>
      </div>

      {/* 6. Roster, Tukar Shift, Cuti & Lembur */}
      <div className="bg-white border border-[#E7E5DE] rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#18181B] border-b border-[#EFECE4] pb-2">
          <Calendar className="w-4 h-4 text-blue-700" />
          <span>Roster, Tukar Shift, Cuti &amp; Lembur</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold block">Kuota Cuti Tahunan</label>
            <div className="flex items-center gap-2">
              <input type="number" min="0" max="30" value={settings.annual_leave_quota_days ?? 12} onChange={(e) => updateField('annual_leave_quota_days', Number(e.target.value))} className="w-20 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold" />
              <span className="text-[11px] text-[#71716A]">hari / tahun</span>
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold block">Minimal Pengajuan Cuti (H-)</label>
            <div className="flex items-center gap-2">
              <input type="number" min="0" max="60" value={settings.annual_leave_min_notice_days ?? 14} onChange={(e) => updateField('annual_leave_min_notice_days', Number(e.target.value))} className="w-20 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold" />
              <span className="text-[11px] text-[#71716A]">hari sebelumnya</span>
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] space-y-1.5">
            <label className="font-bold block">Batas Arsip Export Excel</label>
            <div className="flex items-center gap-2">
              <input type="number" min="7" max="180" value={settings.export_retention_days ?? 45} onChange={(e) => updateField('export_retention_days', Number(e.target.value))} className="w-20 px-2 py-1 rounded border border-[#E2E0D8] bg-white font-mono font-bold" />
              <span className="text-[11px] text-[#71716A]">hari terakhir</span>
            </div>
          </div>
          {[
            ['roster_require_manager_approval', 'Roster Wajib ACC Manager'],
            ['swap_require_peer_approval', 'Tukar Shift Wajib ACC Teman'],
            ['swap_require_manager_approval', 'Tukar Shift Wajib ACC Manager'],
            ['captain_roster_reminder_enabled', 'Reminder Captain Belum Buat Roster'],
            ['enable_piket_toilet_validation', 'Validasi Piket Toilet Server LC'],
            ['enable_overtime_photo_proof', 'Wajib Foto Bukti Lembur'],
            ['excel_show_inactive_staff_biodata', 'Sertakan NON-AKTIF di Sheet Biodata Excel'],
            ['excel_include_berhak_sc', 'Tampilkan Label Berhak SC di Excel']
          ].map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 p-3 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] cursor-pointer">
              <input type="checkbox" checked={settings[key] !== false} onChange={(e) => updateField(key, e.target.checked)} className="accent-[#18181B] w-4 h-4" />
              <span className="font-semibold">{label}</span>
            </label>
          ))}
        </div>
      </div>

      {/* 7. Fitur Staff Portal, Gamifikasi & Notifikasi Push */}
      <div className="bg-white border border-[#E7E5DE] rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#18181B] border-b border-[#EFECE4] pb-2">
          <Sparkles className="w-4 h-4 text-rose-700" />
          <span>Fitur Staff Portal, Gamifikasi &amp; Notifikasi Push</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
          {[
            ['enable_leaderboard', 'Aktifkan Leaderboard'],
            ['enable_zombie_spotlight', 'Tampilkan Zona Zombie'],
            ['enable_weekly_quiz', 'Aktifkan Kuis Mingguan'],
            ['weekly_quiz_mandatory', 'Kuis Mingguan Wajib'],
            ['enable_pet_companion', 'Tampilkan Pet Companion'],
            ['enable_portalgram', 'Aktifkan Portalgram'],
            ['enable_kudos_stars', 'Aktifkan Bintang Apresiasi'],
            ['enable_staff_suggestions', 'Aktifkan Saran & Ide'],
            ['push_notify_shift_reminder', 'Push Notif Pengingat Shift'],
            ['push_notify_swap_request', 'Push Notif Tukar Shift'],
            ['push_notify_leave_update', 'Push Notif Update Izin/Cuti'],
            ['push_notify_point_update', 'Push Notif Update Poin']
          ].map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-[#FAF9F6] border border-[#E7E5DE] cursor-pointer">
              <input type="checkbox" checked={settings[key] !== false} onChange={(e) => updateField(key, e.target.checked)} className="accent-[#18181B] w-4 h-4" />
              <span className="font-semibold">{label}</span>
            </label>
          ))}
        </div>
      </div>

      {settings.updated_at && (
        <div className="text-[11px] text-[#71716A] text-right">
          Terakhir diubah oleh <strong>{settings.updated_by || 'Operational Manager'}</strong> pada{' '}
          {new Date(settings.updated_at).toLocaleString('id-ID', { timeZone: 'Asia/Makassar' })} WITA
        </div>
      )}
    </form>
  );
}
