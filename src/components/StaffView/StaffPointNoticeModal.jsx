import React, { useState, useEffect } from 'react';
import { AlertTriangle, Camera, CheckCircle2, Clock, UserCheck, X, Award, Sparkles } from 'lucide-react';
import { formatWitaDateTime } from '../../utils/time';
import { showToast } from '../Common/Toast';

const VIOLATION_PLEDGE = 'Dengan menyetujui ini saya berjanji akan memperbaiki kesalahan saya dan tidak mengulangi lagi.';
const PLUS_PLEDGE = 'Dengan menyetujui ini saya bersyukur atas apresiasi Poin Plus ini dan berkomitmen untuk terus mempertahankan kinerja terbaik.';

export default function StaffPointNoticeModal({
  isOpen = true,
  onClose,
  pendingPoints = [],
  staff,
  onAcknowledge
}) {
  const [checked, setChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const currentPoint = pendingPoints[0] || null;

  useEffect(() => {
    setChecked(false);
  }, [currentPoint?.id, isOpen]);

  if (!isOpen || !currentPoint) return null;

  const isPlusPoint = currentPoint.point_type === 'PLUS' || currentPoint.type === 'PLUS' || (currentPoint.points > 0 && String(currentPoint.points).startsWith('+'));

  const handleConfirm = async (e) => {
    e.preventDefault();
    if (!checked || submitting) return;

    setSubmitting(true);
    try {
      await onAcknowledge(currentPoint.id);
      setChecked(false);
      showToast(isPlusPoint ? 'Apresiasi Poin Plus telah diterima!' : 'Konfirmasi persetujuan poin telah dicatat.', 'success');
    } catch (err) {
      showToast(err.message || 'Gagal mencatat konfirmasi poin.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-fade-in">
      <div className={`bg-[#161b24] border rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl animate-scale-up text-slate-200 flex flex-col max-h-[92vh] ${
        isPlusPoint
          ? 'border-emerald-500/50 shadow-emerald-950/50'
          : 'border-rose-500/50 shadow-rose-950/50'
      }`}>
        {/* Notification Header */}
        <div className={`p-5 border-b flex items-center justify-between gap-3 ${
          isPlusPoint
            ? 'bg-gradient-to-r from-emerald-950 via-teal-900/90 to-[#161b24] border-emerald-500/30'
            : 'bg-gradient-to-r from-rose-950 via-red-900/90 to-[#161b24] border-rose-500/30'
        }`}>
          <div className="flex items-center space-x-3 min-w-0">
            <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border ${
              isPlusPoint
                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                : 'bg-rose-500/20 border-rose-400/40 text-rose-300'
            }`}>
              {isPlusPoint ? (
                <Award className="w-6 h-6 stroke-[2.2]" />
              ) : (
                <AlertTriangle className="w-6 h-6 stroke-[2.2]" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center space-x-2">
                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider text-white ${
                  isPlusPoint ? 'bg-emerald-600' : 'bg-rose-600'
                }`}>
                  {isPlusPoint ? 'Pemberian Poin Plus (+)' : 'Pemberitahuan Pelanggaran'}
                </span>
                {pendingPoints.length > 1 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-slate-950">
                    1 dari {pendingPoints.length}
                  </span>
                )}
              </div>
              <h3 className="text-base sm:text-lg font-bold text-white mt-0.5 truncate">
                {isPlusPoint ? `Apresiasi Poin Plus (${staff?.name})` : `Pencatatan Poin Staff (${staff?.name})`}
              </h3>
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-black/25 hover:bg-black/45 text-slate-300 hover:text-white transition shrink-0 cursor-pointer"
              title="Tutup sementara"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <form onSubmit={handleConfirm} className="p-5 space-y-4 overflow-y-auto">
          <div className={`p-4 rounded-2xl border space-y-3 ${
            isPlusPoint
              ? 'bg-[#10171c] border-emerald-500/35'
              : 'bg-[#10141c] border-rose-500/30'
          }`}>
            <p className="text-xs sm:text-sm text-slate-200 leading-relaxed font-medium">
              {isPlusPoint
                ? 'Selamat! Manajemen memberikan Anda Poin Plus atas prestasi / apresiasi:'
                : 'Anda terkena pelanggaran atas alasan:'}
            </p>
            <div className={`p-3.5 rounded-xl border text-sm font-bold whitespace-pre-wrap leading-relaxed ${
              isPlusPoint
                ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-100'
                : 'bg-rose-950/40 border-rose-500/30 text-rose-100'
            }`}>
              "{currentPoint.reason}"
            </div>

            {currentPoint.proof_photo_url && (
              <div className="space-y-1.5 pt-1">
                <span className="text-xs font-bold text-slate-300 flex items-center space-x-1.5">
                  <Camera className={`w-3.5 h-3.5 ${isPlusPoint ? 'text-emerald-400' : 'text-rose-400'}`} />
                  <span>Foto Pendukung dari Management:</span>
                </span>
                <div className="rounded-xl overflow-hidden border border-slate-700 bg-black/60 max-h-56 flex items-center justify-center">
                  <img
                    src={currentPoint.proof_photo_url}
                    alt="Foto Pendukung"
                    className="w-full h-full object-contain max-h-56 cursor-pointer"
                    onClick={() => window.open(currentPoint.proof_photo_url, '_blank')}
                  />
                </div>
                <p className="text-[10px] text-slate-400 text-center">Ketuk gambar untuk melihat ukuran penuh</p>
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-slate-800">
              <span className="text-xs text-slate-400 font-semibold">
                {isPlusPoint ? 'Menerima Poin Plus sebesar:' : 'Dan dibebankan poin sebesar:'}
              </span>
              <span className={`px-3.5 py-1.5 rounded-xl text-white font-mono text-base font-black shadow-md ${
                isPlusPoint
                  ? 'bg-emerald-600 shadow-emerald-600/30'
                  : 'bg-rose-600 shadow-rose-600/30'
              }`}>
                {isPlusPoint ? `+${Math.abs(currentPoint.points)}` : `-${Math.abs(currentPoint.points)}`} Poin
              </span>
            </div>
          </div>

          {/* Metadata details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-[#12161f] border border-slate-800 flex items-center space-x-2.5">
              <UserCheck className="w-4 h-4 text-blue-400 shrink-0" />
              <div className="min-w-0">
                <span className="block text-[10px] text-slate-400 uppercase font-bold">Diberikan Oleh</span>
                <span className="text-slate-100 font-bold truncate block">{currentPoint.given_by}</span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#12161f] border border-slate-800 flex items-center space-x-2.5">
              <Clock className="w-4 h-4 text-amber-400 shrink-0" />
              <div className="min-w-0">
                <span className="block text-[10px] text-slate-400 uppercase font-bold">Waktu Pencatatan</span>
                <span className="text-slate-100 font-mono text-[11px] font-bold block truncate">
                  {formatWitaDateTime(currentPoint.created_at)}
                </span>
              </div>
            </div>
          </div>

          <div className="text-[11px] text-slate-400 font-medium flex items-center justify-between px-1">
            <span>Periode Akumulasi:</span>
            <span className="font-mono font-bold text-slate-300">{currentPoint.cycle_label}</span>
          </div>

          {/* Mandatory Pledge / Agreement Checkbox */}
          <label className={`flex items-start space-x-3 p-3.5 rounded-2xl border transition cursor-pointer select-none ${
            checked
              ? 'bg-emerald-950/35 border-emerald-500/50 text-emerald-100'
              : 'bg-[#12161f] border-slate-700 hover:border-slate-600 text-slate-300'
          }`}>
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-emerald-500 rounded cursor-pointer shrink-0"
              required
            />
            <span className="text-xs font-semibold leading-relaxed">
              {isPlusPoint ? PLUS_PLEDGE : VIOLATION_PLEDGE}
            </span>
          </label>

          {/* Mandatory Submit Button */}
          <button
            type="submit"
            disabled={!checked || submitting}
            style={{
              backgroundColor: !checked || submitting ? '#E2E8F0' : isPlusPoint ? '#059669' : '#2563EB',
              color: !checked || submitting ? '#475569' : '#FFFFFF'
            }}
            className={`w-full py-3.5 px-5 rounded-2xl font-bold text-sm shadow-lg transition flex items-center justify-center space-x-2 ${
              !checked || submitting
                ? 'border border-slate-300 cursor-not-allowed shadow-none'
                : isPlusPoint
                ? 'hover:brightness-110 shadow-emerald-600/25 cursor-pointer'
                : 'hover:brightness-110 shadow-blue-600/25 cursor-pointer'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
            <span>
              {submitting
                ? 'Menyimpan Konfirmasi...'
                : isPlusPoint
                ? 'Terima Poin Plus & Apresiasi ✓'
                : 'Saya Mengerti'}
            </span>
          </button>

          {!checked && (
            <p className="text-[11px] text-center text-amber-400/90 font-medium">
              Centang pernyataan di atas terlebih dahulu untuk mengaktifkan tombol konfirmasi.
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
