import React, { useState, useRef } from 'react';
import {
  X,
  CheckCircle,
  AlertTriangle,
  Camera,
  RefreshCw,
  Send,
  Loader2,
  Building2,
  User,
  Circle
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { ROUTINE_TASKS, submitRestroomInspection } from '../../utils/toiletService';
import { stampPhotoWithAppTime } from '../../utils/watermark';
import { showToast } from '../Common/Toast';

export default function ToiletChecklistForm({ location, staff, onClose, onSuccess }) {
  const applicableTasks = ROUTINE_TASKS.filter(
    (t) => t.applicable_gender === 'all' || t.applicable_gender === location.gender
  );

  // Default all tasks to neutral (null = Belum Dicek) so staff must inspect each item
  const [taskStatuses, setTaskStatuses] = useState(
    applicableTasks.reduce((acc, t) => ({ ...acc, [t.id]: null }), {})
  );
  // Per-task mandatory photo proof: { [taskId]: base64DataUrl }
  const [taskPhotos, setTaskPhotos] = useState({});

  // Camera capture state for a specific task
  const [cameraActive, setCameraActive] = useState(false);
  const [activePhotoTaskId, setActivePhotoTaskId] = useState(null);
  const [facingMode, setFacingMode] = useState('environment');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);

  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const setTaskStatus = (taskId, status) => {
    setTaskStatuses((prev) => ({ ...prev, [taskId]: status }));
  };

  const checkedCount = applicableTasks.filter(
    (t) => taskStatuses[t.id] === 'pass' || taskStatuses[t.id] === 'fail'
  ).length;
  const uncheckedCount = applicableTasks.length - checkedCount;

  const photoCount = applicableTasks.filter((t) => Boolean(taskPhotos[t.id])).length;
  const missingPhotoCount = applicableTasks.length - photoCount;

  const activePhotoTask = applicableTasks.find((t) => t.id === activePhotoTaskId) || null;

  const startCameraForTask = async (taskId, mode = facingMode) => {
    setActivePhotoTaskId(taskId);
    setCameraActive(true);
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: mode, width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.warn('Camera error:', err);
      showToast('Tidak dapat mengakses kamera: ' + err.message, 'error');
      setCameraActive(false);
      setActivePhotoTaskId(null);
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
    setActivePhotoTaskId(null);
  };

  const switchCamera = () => {
    const nextMode = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextMode);
    if (activePhotoTaskId) {
      startCameraForTask(activePhotoTaskId, nextMode);
    }
  };

  const takePhoto = async () => {
    if (!videoRef.current || !activePhotoTaskId) return;
    const taskTitle = activePhotoTask?.title || 'Inspeksi Toilet';
    try {
      const watermarked = await stampPhotoWithAppTime({
        source: videoRef.current,
        staffName: staff?.name || 'Staff CS',
        status: `Cek: ${taskTitle}`,
        locationName: location?.name || 'Toilet',
        maxWidth: 1024,
        quality: 0.78
      });
      setTaskPhotos((prev) => ({ ...prev, [activePhotoTaskId]: watermarked }));
      stopCamera();
    } catch (err) {
      console.error('Failed to stamp toilet photo:', err);
      const canvas = document.createElement('canvas');
      canvas.width = videoRef.current.videoWidth || 1024;
      canvas.height = videoRef.current.videoHeight || 720;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
      setTaskPhotos((prev) => ({
        ...prev,
        [activePhotoTaskId]: canvas.toDataURL('image/jpeg', 0.75)
      }));
      stopCamera();
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg(null);

    if (uncheckedCount > 0) {
      const msg = `Harap tentukan status (OK / Bermasalah) untuk semua poin checklist (${uncheckedCount} poin belum dicek).`;
      setErrorMsg(msg);
      showToast(msg, 'error');
      return;
    }

    if (missingPhotoCount > 0) {
      const firstMissing = applicableTasks.find((t) => !taskPhotos[t.id]);
      const msg = `Setiap poin checklist wajib melampirkan foto bukti (${missingPhotoCount} poin belum ada foto, mis. ${firstMissing?.title || ''}).`;
      setErrorMsg(msg);
      showToast(msg, 'error');
      return;
    }

    setSubmitting(true);

    try {
      await submitRestroomInspection({
        location,
        staff,
        taskStatuses,
        taskPhotos,
        notes
      });

      confetti({
        particleCount: 50,
        spread: 60,
        origin: { y: 0.7 }
      });

      onSuccess();
    } catch (err) {
      console.error('Submit inspection failed:', err);
      setErrorMsg(err.message || 'Gagal menyimpan checklist toilet. Coba periksa koneksi internet.');
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-sm animate-fade-in text-slate-200">
      <div className="bg-[#161b24] border border-slate-800 rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="p-4 sm:p-5 bg-gradient-to-r from-blue-950 via-indigo-950 to-[#12161f] border-b border-slate-800 text-white flex items-center justify-between">
          <div>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-white/10 text-white">
              Checklist Kebersihan Toilet
            </span>
            <h3 className="text-xl font-black text-white mt-1">{location.name}</h3>
            <p className="text-xs text-slate-300 flex items-center space-x-1.5 mt-0.5 font-bold">
              <Building2 className="w-4 h-4 stroke-[2.5]" />
              <span>{location.building} • {location.floor}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
          >
            <X className="w-5 h-5 stroke-[2.5]" />
          </button>
        </div>

        {/* Staff Identity & Progress Bar */}
        <div className="p-3 bg-[#12161f] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs px-4 sm:px-5">
          <div className="flex items-center space-x-2 text-slate-300 font-extrabold">
            <User className="w-4 h-4 text-blue-400 stroke-[2.5]" />
            <span>Petugas: <strong className="text-white font-black">{staff.name}</strong></span>
          </div>
          <div className="flex items-center space-x-2">
            <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black border ${
              uncheckedCount === 0
                ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                : 'bg-slate-800 text-slate-300 border-slate-700'
            }`}>
              Status: {checkedCount}/{applicableTasks.length}
            </span>
            <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black border ${
              missingPhotoCount === 0
                ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                : 'bg-rose-950/70 text-rose-300 border-rose-500/40'
            }`}>
              Foto: {photoCount}/{applicableTasks.length}
            </span>
          </div>
        </div>

        {/* Live Camera Capture Overlay when taking photo for a task */}
        {cameraActive && (
          <div className="p-4 bg-[#0f131b] border-b border-blue-500/40 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-blue-300 uppercase tracking-wider">
                📷 Foto Bukti: {activePhotoTask?.title || 'Checklist'}
              </span>
              <button
                type="button"
                onClick={stopCamera}
                className="text-xs font-bold text-slate-400 hover:text-white"
              >
                Tutup Kamera
              </button>
            </div>
            <div className="relative aspect-video bg-black rounded-2xl overflow-hidden shadow-md border border-slate-700">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                className="w-full h-full object-cover"
              />
              <button
                type="button"
                onClick={switchCamera}
                className="absolute top-2 right-2 p-2 rounded-xl bg-black/70 text-white hover:bg-black/90 shadow"
                title="Putar Kamera"
              >
                <RefreshCw className="w-4 h-4 stroke-[2.5]" />
              </button>
            </div>
            <div className="flex space-x-2">
              <button
                type="button"
                onClick={takePhoto}
                className="flex-1 py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-black text-xs shadow-md shadow-blue-600/30 flex items-center justify-center space-x-2 cursor-pointer"
              >
                <Camera className="w-4 h-4 stroke-[2.5]" />
                <span>Jepret Foto ({activePhotoTask?.title})</span>
              </button>
              <button
                type="button"
                onClick={stopCamera}
                className="px-4 py-3 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl font-black text-xs cursor-pointer"
              >
                Batal
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 text-xs overflow-y-auto flex-1">
          {errorMsg && (
            <div className="p-3.5 bg-rose-950/70 border border-rose-500/50 text-rose-200 rounded-xl text-xs flex items-center space-x-2 font-bold">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 stroke-[2.5]" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Checklist Tasks List (Each item requires status + photo proof) */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-slate-100 font-black text-xs uppercase tracking-wider">
                Daftar Pengecekan ({applicableTasks.length} Poin • Wajib Foto Tiap Poin)
              </label>
            </div>

            <div className="space-y-2.5">
              {applicableTasks.map((task, idx) => {
                const status = taskStatuses[task.id];
                const isPass = status === 'pass';
                const isFail = status === 'fail';
                const taskPhoto = taskPhotos[task.id];

                return (
                  <div
                    key={task.id}
                    className={`p-3 rounded-2xl border-2 transition-all space-y-2.5 ${
                      isPass
                        ? 'bg-emerald-950/30 border-emerald-500/50'
                        : isFail
                        ? 'bg-amber-950/30 border-amber-500/50'
                        : 'bg-[#12161f] border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center space-x-2 min-w-0">
                        {isPass ? (
                          <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0 stroke-[2.5]" />
                        ) : isFail ? (
                          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 stroke-[2.5]" />
                        ) : (
                          <Circle className="w-4 h-4 text-slate-400 shrink-0 stroke-[2.2]" />
                        )}
                        <span className="text-xs sm:text-sm font-black text-white truncate">
                          {idx + 1}. {task.title}
                        </span>
                      </div>

                      {/* Photo Thumbnail or Capture Button */}
                      <button
                        type="button"
                        onClick={() => startCameraForTask(task.id)}
                        className={`shrink-0 px-2.5 py-1.5 rounded-xl text-[11px] font-black flex items-center space-x-1.5 border transition cursor-pointer ${
                          taskPhoto
                            ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300 hover:bg-emerald-600/30'
                            : 'bg-blue-600 hover:bg-blue-500 border-blue-500 text-white shadow-sm'
                        }`}
                      >
                        {taskPhoto ? (
                          <>
                            <img
                              src={taskPhoto}
                              alt={task.title}
                              className="w-5 h-5 rounded object-cover border border-emerald-400/60"
                            />
                            <span>✓ Ulangi Foto</span>
                          </>
                        ) : (
                          <>
                            <Camera className="w-3.5 h-3.5" />
                            <span>Foto Wajib</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Status Choice Pills (Neutral by default) */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setTaskStatus(task.id, 'pass')}
                        className={`py-2 px-3 rounded-xl text-[11px] font-black border transition cursor-pointer flex items-center justify-center space-x-1.5 ${
                          isPass
                            ? 'bg-emerald-600 border-emerald-400 text-white shadow-sm'
                            : 'bg-[#161b24] border-slate-700 text-slate-300 hover:border-emerald-500/50'
                        }`}
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        <span>Bersih / OK</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setTaskStatus(task.id, 'fail')}
                        className={`py-2 px-3 rounded-xl text-[11px] font-black border transition cursor-pointer flex items-center justify-center space-x-1.5 ${
                          isFail
                            ? 'bg-amber-600 border-amber-400 text-white shadow-sm'
                            : 'bg-[#161b24] border-slate-700 text-slate-300 hover:border-amber-500/50'
                        }`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Perlu Perhatian</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="text-slate-100 font-black text-xs uppercase tracking-wider block mb-1">
              Catatan Tambahan (Opsional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Kran wastafel kiri agak longgar, sabun sisa 1/4 botol..."
              className="w-full p-3 bg-[#12161f] border border-slate-700 rounded-xl text-white font-bold focus:outline-none focus:border-blue-500 text-xs"
            />
          </div>

          {/* Footer Submit Buttons */}
          <div className="pt-2 border-t border-slate-800 flex space-x-2">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              className="flex-1 py-3 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl font-black text-xs transition cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-2 py-3 px-6 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-black text-xs shadow-lg shadow-blue-600/30 active:scale-[0.98] transition flex items-center justify-center space-x-2 cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Mengunggah {photoCount} Foto &amp; Menyimpan...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4 stroke-[2.5]" />
                  <span>Kirim Checklist ({photoCount}/{applicableTasks.length} Foto)</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
