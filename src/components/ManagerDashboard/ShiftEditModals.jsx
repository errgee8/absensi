import React, { useState, useEffect } from 'react';
import { X, Clock, Calendar, Check, AlertCircle, Plus, Edit3, Trash2 } from 'lucide-react';
import { updateShiftRecord, createManualShift, deleteShift } from '../../utils/api';
import { showToast } from '../Common/Toast';
import TimeInput24 from '../Common/TimeInput24';

function toWitaDatetimeLocal(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value || '00';
  const hh = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')}T${hh}:${get('minute')}`;
}

function getTodayWitaYmd() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date());
}

function addOneDayYmd(ymd) {
  const [y, m, d] = String(ymd).split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const dt = new Date(Date.UTC(y, m - 1, d + 1, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

export function EditShiftModal({ shift, adminAuth, onClose, onSuccess }) {
  const [checkinLocal, setCheckinLocal] = useState('');
  const [checkoutLocal, setCheckoutLocal] = useState('');
  const [shiftNumber, setShiftNumber] = useState('1');
  const [status, setStatus] = useState('COMPLETED');
  const [clearLate, setClearLate] = useState(false);
  const [reason, setReason] = useState('Penyesuaian audit bersama HOD');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!shift) return;
    setCheckinLocal(toWitaDatetimeLocal(shift.checkin_time || shift.check_in_time));
    setCheckoutLocal(toWitaDatetimeLocal(shift.checkout_time || shift.check_out_time));

    let notesObj = {};
    try {
      notesObj = typeof shift.notes === 'string' ? JSON.parse(shift.notes) : (shift.notes || {});
    } catch {}
    const sn = shift.shift_number ?? notesObj.shift_number;
    const sName = String(shift.shift_name || notesObj.shift_name || '').toLowerCase();
    if (sName.includes('fleksibel') || sName.includes('flex')) {
      setShiftNumber('FLEX');
    } else if (sn) {
      setShiftNumber(String(sn));
    } else {
      setShiftNumber('1');
    }

    setStatus(shift.checkout_time || shift.check_out_time ? 'COMPLETED' : (shift.status || 'COMPLETED'));
    setClearLate(false);
    setReason('Penyesuaian audit bersama HOD');
  }, [shift]);

  if (!shift) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!checkinLocal) {
      showToast('Jam masuk wajib diisi.', 'error');
      return;
    }
    const effectivePin = adminAuth?.pin || sessionStorage.getItem('manager_pin') || '';
    if (!effectivePin) {
      showToast('PIN Manajer tidak ditemukan di sesi. Silakan login ulang.', 'error');
      return;
    }

    setSaving(true);
    try {
      await updateShiftRecord(shift.id, {
        pin: effectivePin,
        checkinTime: checkinLocal,
        checkoutTime: checkoutLocal || null,
        shiftNumber,
        status: checkoutLocal ? 'COMPLETED' : status,
        clearLate,
        reason: reason.trim() || 'Penyesuaian audit bersama HOD'
      });
      showToast(`Shift ${shift.staff_name || 'staff'} berhasil disesuaikan.`, 'success');
      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      showToast('Gagal menyimpan penyesuaian shift: ' + err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCloseNow = () => {
    setCheckoutLocal(toWitaDatetimeLocal(new Date().toISOString()));
    setStatus('COMPLETED');
    if (!reason || reason === 'Penyesuaian audit bersama HOD') {
      setReason('Tutup shift manual oleh Manager');
    }
  };

  const handleDelete = async () => {
    const effectivePin = adminAuth?.pin || sessionStorage.getItem('manager_pin') || '';
    if (!effectivePin) {
      showToast('PIN Manajer tidak ditemukan di sesi. Silakan login ulang.', 'error');
      return;
    }
    const ok = window.confirm(`Hapus permanen log shift ${shift.staff_name || 'staff'} ini? Tindakan tercatat di Audit Log.`);
    if (!ok) return;
    setDeleting(true);
    try {
      await deleteShift(shift.id, effectivePin, reason.trim() || 'Hapus shift salah/duplikat oleh Manager');
      showToast(`Shift ${shift.staff_name || 'staff'} berhasil dihapus.`, 'success');
      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      showToast('Gagal menghapus shift: ' + err.message, 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[130] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
      <div className="bg-[#161b24] border border-slate-700 rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden text-slate-200">
        <div className="px-6 py-4 bg-[#1c2230] border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600/20 border border-blue-500/30 text-blue-400 flex items-center justify-center">
              <Edit3 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-white">Edit Jam &amp; Shift (Audit HOD)</h3>
              <p className="text-[11px] font-bold text-slate-400">
                {shift.staff_name} • {shift.staff_venue || shift.venue || '-'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-black text-slate-400 uppercase mb-1.5">
                Jam Masuk (WITA)
              </label>
              <input
                type="datetime-local"
                value={checkinLocal}
                onChange={(e) => setCheckinLocal(e.target.value)}
                required
                className="w-full bg-[#10141d] border border-slate-700 rounded-xl px-3 py-2.5 text-white font-bold focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-[11px] font-black text-slate-400 uppercase">
                  Jam Pulang (WITA)
                </label>
                {!checkoutLocal && (
                  <button
                    type="button"
                    onClick={handleCloseNow}
                    className="rz-outline-primary px-2 py-0.5 rounded-lg text-[10px] font-semibold cursor-pointer"
                  >
                    Tutup Sekarang
                  </button>
                )}
              </div>
              <input
                type="datetime-local"
                value={checkoutLocal}
                onChange={(e) => setCheckoutLocal(e.target.value)}
                className="w-full bg-[#10141d] border border-slate-700 rounded-xl px-3 py-2.5 text-white font-bold focus:outline-none focus:border-blue-500"
              />
              {!checkoutLocal && (
                <p className="text-[10px] text-amber-400 font-bold mt-1">
                  Kosongkan jika staff masih aktif bertugas
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-black text-slate-400 uppercase mb-1.5">
                Jadwal Shift
              </label>
              <select
                value={shiftNumber}
                onChange={(e) => setShiftNumber(e.target.value)}
                className="w-full bg-[#10141d] border border-slate-700 rounded-xl px-3 py-2.5 text-white font-bold focus:outline-none focus:border-blue-500"
              >
                <option value="1">Shift 1 (Pagi / Siang)</option>
                <option value="2">Shift 2 (Middle / Malam)</option>
                <option value="3">Shift 3 (Malam / Middle 1)</option>
                <option value="4">Shift 4 (Middle 2)</option>
                <option value="FLEX">Shift Fleksibel (Management)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-black text-slate-400 uppercase mb-1.5">
                Status Shift
              </label>
              <select
                value={checkoutLocal ? 'COMPLETED' : status}
                onChange={(e) => setStatus(e.target.value)}
                disabled={Boolean(checkoutLocal)}
                className="w-full bg-[#10141d] border border-slate-700 rounded-xl px-3 py-2.5 text-white font-bold focus:outline-none focus:border-blue-500 disabled:opacity-60"
              >
                <option value="COMPLETED">COMPLETED (Selesai)</option>
                <option value="ON_DUTY">ON_DUTY (Aktif)</option>
              </select>
            </div>
          </div>

          <label className="flex items-center space-x-2.5 p-3 rounded-xl bg-amber-950/30 border border-amber-500/30 cursor-pointer">
            <input
              type="checkbox"
              checked={clearLate}
              onChange={(e) => setClearLate(e.target.checked)}
              className="w-4 h-4 rounded accent-amber-500"
            />
            <span className="text-xs font-bold text-amber-200">
              Hapus status/flag keterlambatan pada shift ini
            </span>
          </label>

          <div>
            <label className="block text-[11px] font-black text-slate-400 uppercase mb-1.5">
              Alasan Penyesuaian
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Contoh: Koreksi jam sesuai laporan HOD"
              className="w-full bg-[#10141d] border border-slate-700 rounded-xl px-3 py-2.5 text-white font-bold focus:outline-none focus:border-blue-500"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {[
                'Duplikat / salah check-in',
                'Tutup shift manual oleh Manager',
                'Koreksi jam sesuai laporan HOD',
                'Lupa checkout — konfirmasi HOD',
                'Salah pilih shift saat absen'
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setReason(preset)}
                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-slate-300 transition"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting || saving}
              className="px-3.5 py-2.5 rounded-xl text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition disabled:opacity-50"
              style={{
                background: 'transparent',
                color: '#eb7663',
                border: '1px solid rgba(235, 118, 99, 0.55)'
              }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{deleting ? 'Menghapus…' : 'Hapus Shift'}</span>
            </button>
            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-black transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving || deleting}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black shadow-lg shadow-blue-600/30 transition flex items-center space-x-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{saving ? 'Menyimpan...' : 'Simpan Penyesuaian'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export function ManualShiftModal({ staff, staffList = [], initialDate = '', adminAuth, onClose, onSuccess }) {
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [shiftDate, setShiftDate] = useState(initialDate || getTodayWitaYmd());
  const [shiftNumber, setShiftNumber] = useState('1');
  const [checkinHm, setCheckinHm] = useState('10:00');
  const [checkoutHm, setCheckoutHm] = useState('19:00');
  const [reason, setReason] = useState('Input shift manual hasil audit bersama HOD');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (staff) {
      setSelectedStaffId(String(staff.id || staff.uuid || staff.staff_id || ''));
    } else if (staffList.length > 0 && !selectedStaffId) {
      setSelectedStaffId(String(staffList[0].id || staffList[0].uuid || ''));
    }
  }, [staff, staffList]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedStaffId || !shiftDate || !checkinHm) {
      showToast('Staff, tanggal, dan jam masuk wajib diisi.', 'error');
      return;
    }
    const effectivePin = adminAuth?.pin || sessionStorage.getItem('manager_pin') || '';
    if (!effectivePin) {
      showToast('PIN Manajer tidak ditemukan di sesi. Silakan login ulang.', 'error');
      return;
    }

    const checkinTime = `${shiftDate}T${checkinHm}`;
    let checkoutTime = null;
    if (checkoutHm) {
      const outDate = checkoutHm < checkinHm ? addOneDayYmd(shiftDate) : shiftDate;
      checkoutTime = `${outDate}T${checkoutHm}`;
    }

    setSaving(true);
    try {
      await createManualShift({
        pin: effectivePin,
        staffId: selectedStaffId,
        shiftDate,
        shiftNumber,
        checkinTime,
        checkoutTime,
        reason: reason.trim() || 'Input shift manual hasil audit bersama HOD'
      });
      showToast('Shift manual berhasil ditambahkan ke riwayat absensi.', 'success');
      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      showToast('Gagal menambah shift manual: ' + err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[130] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
      <div className="bg-[#161b24] border border-slate-700 rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden text-slate-200">
        <div className="px-6 py-4 bg-[#1c2230] border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-600/20 border border-emerald-500/30 text-emerald-400 flex items-center justify-center">
              <Plus className="w-4 h-4 stroke-[2.5]" />
            </div>
            <div>
              <h3 className="text-sm font-black text-white">Tambah Shift Manual (Audit HOD)</h3>
              <p className="text-[11px] font-bold text-slate-400">
                {staff ? `${staff.name} • ${staff.venue || '-'} (${staff.division || '-'})` : 'Catat kehadiran yang terlewat di aplikasi'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          {!staff && staffList.length > 0 && (
            <div>
              <label className="block text-[11px] font-black text-slate-400 uppercase mb-1.5">
                Pilih Staff
              </label>
              <select
                value={selectedStaffId}
                onChange={(e) => setSelectedStaffId(e.target.value)}
                className="w-full bg-[#10141d] border border-slate-700 rounded-xl px-3 py-2.5 text-white font-bold focus:outline-none focus:border-emerald-500"
              >
                {staffList.map((st) => (
                  <option key={st.id || st.uuid} value={st.id || st.uuid}>
                    {st.name} — {st.venue} ({st.division})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-black text-slate-400 uppercase mb-1.5">
                Tanggal Shift
              </label>
              <input
                type="date"
                value={shiftDate}
                onChange={(e) => setShiftDate(e.target.value)}
                required
                className="w-full bg-[#10141d] border border-slate-700 rounded-xl px-3 py-2.5 text-white font-bold focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-black text-slate-400 uppercase mb-1.5">
                Shift
              </label>
              <select
                value={shiftNumber}
                onChange={(e) => setShiftNumber(e.target.value)}
                className="w-full bg-[#10141d] border border-slate-700 rounded-xl px-3 py-2.5 text-white font-bold focus:outline-none focus:border-emerald-500"
              >
                <option value="1">Shift 1</option>
                <option value="2">Shift 2</option>
                <option value="3">Shift 3</option>
                <option value="4">Shift 4</option>
                <option value="FLEX">Shift Fleksibel</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-black text-slate-400 uppercase mb-1.5">
                Jam Masuk (WITA)
              </label>
              <TimeInput24
                value={checkinHm}
                onChange={(e) => setCheckinHm(e.target.value)}
                required
                allowEmpty={false}
                className="w-full justify-center bg-[#10141d] border border-slate-700 rounded-xl px-3 py-2.5 text-white font-bold"
              />
            </div>

            <div>
              <label className="block text-[11px] font-black text-slate-400 uppercase mb-1.5">
                Jam Pulang (WITA)
              </label>
              <TimeInput24
                value={checkoutHm}
                onChange={(e) => setCheckoutHm(e.target.value)}
                allowEmpty
                className="w-full justify-center bg-[#10141d] border border-slate-700 rounded-xl px-3 py-2.5 text-white font-bold"
              />
              {checkoutHm && checkoutHm < checkinHm && (
                <p className="text-[10px] text-sky-400 font-bold mt-1">
                  Otomatis dihitung pulang hari berikutnya (+1 hari)
                </p>
              )}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-black text-slate-400 uppercase mb-1.5">
              Alasan / Catatan Audit
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full bg-[#10141d] border border-slate-700 rounded-xl px-3 py-2.5 text-white font-bold focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="pt-2 flex items-center justify-end space-x-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-black transition"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black shadow-lg shadow-emerald-600/30 transition flex items-center space-x-1.5 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>{saving ? 'Menyimpan...' : 'Tambah Shift Manual'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
