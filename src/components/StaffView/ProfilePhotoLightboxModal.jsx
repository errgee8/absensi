import React, { useState, useRef, useEffect, useCallback } from 'react';
import { X, Camera, Image as ImageIcon, Upload, RotateCcw, Check, Loader2, ArrowLeft } from 'lucide-react';
import { updateStaffProfilePhoto } from '../../utils/api';

function getInitials(name) {
  if (!name) return 'SP';
  return String(name)
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase() || 'SP';
}

function cropFileToSquareBase64(file, size = 480) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const minSide = Math.min(img.width, img.height);
        const sx = Math.max(0, (img.width - minSide) / 2);
        const sy = Math.max(0, (img.height - minSide) / 2);
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => reject(new Error('File gambar tidak valid.'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
}

function captureVideoSquareBase64(videoEl, size = 480, mirror = true) {
  const vw = videoEl.videoWidth || 640;
  const vh = videoEl.videoHeight || 640;
  const minSide = Math.min(vw, vh);
  const sx = Math.max(0, (vw - minSide) / 2);
  const sy = Math.max(0, (vh - minSide) / 2);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (mirror) {
    ctx.translate(size, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(videoEl, sx, sy, minSide, minSide, 0, 0, size, size);
  return canvas.toDataURL('image/jpeg', 0.86);
}

export default function ProfilePhotoLightboxModal({
  isOpen,
  onClose,
  staff,
  onProfilePhotoUpdated
}) {
  const [mode, setMode] = useState('VIEW');
  const [previewUrl, setPreviewUrl] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const galleryInputRef = useRef(null);
  const nativeCameraInputRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraLoading(false);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setMode('VIEW');
      setPreviewUrl(null);
      setError('');
      setCameraError('');
      setSaving(false);
    }
  }, [isOpen, stopCamera]);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const startCamera = useCallback(async () => {
    setError('');
    setCameraError('');
    setMode('CAMERA');
    setCameraLoading(true);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Kamera browser tidak tersedia.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 720 } },
        audio: false
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraActive(true);
    } catch {
      setCameraError('Kamera tidak dapat dibuka langsung. Kamu bisa pakai tombol kamera bawaan HP.');
      setCameraActive(false);
    } finally {
      setCameraLoading(false);
    }
  }, []);

  const handleCapture = () => {
    if (!videoRef.current || !cameraActive) return;
    try {
      const base64 = captureVideoSquareBase64(videoRef.current, 480, true);
      stopCamera();
      setPreviewUrl(base64);
      setMode('PREVIEW');
    } catch {
      setError('Gagal mengambil foto dari kamera.');
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    stopCamera();
    setError('');
    try {
      const base64 = await cropFileToSquareBase64(file, 480);
      setPreviewUrl(base64);
      setMode('PREVIEW');
    } catch (err) {
      setError(err?.message || 'Gagal memproses foto.');
    }
  };

  const handleSave = async () => {
    if (!staff?.id || !previewUrl || !previewUrl.startsWith('data:image/')) {
      setError('Pilih atau ambil foto terlebih dahulu.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await updateStaffProfilePhoto(staff.id, previewUrl);
      if (onProfilePhotoUpdated) {
        onProfilePhotoUpdated(res?.profile_photo_url || previewUrl);
      }
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Gagal menyimpan foto profil.');
    } finally {
      setSaving(false);
    }
  };

  const handleClose = () => {
    stopCamera();
    onClose?.();
  };

  if (!isOpen) return null;

  const currentPhoto = staff?.profile_photo_url || null;

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-sm bg-[#1E1E1E] border border-[#292929] rounded-[20px] p-5 shadow-2xl space-y-4 text-[#F6F5F2]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {mode !== 'VIEW' && (
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setError('');
                  setCameraError('');
                  setMode(mode === 'PREVIEW' ? 'CHOOSE' : 'VIEW');
                }}
                className="p-1.5 rounded-lg bg-[#292929] hover:bg-[#333333] text-[#F6F5F2] cursor-pointer shrink-0"
                title="Kembali"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <h3 className="text-[15px] font-semibold text-[#F6F5F2] truncate">
              {mode === 'VIEW' && 'Foto Profil'}
              {mode === 'CHOOSE' && 'Ganti Foto Profil'}
              {mode === 'CAMERA' && 'Ambil Foto'}
              {mode === 'PREVIEW' && 'Konfirmasi Foto'}
            </h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-lg bg-[#292929] hover:bg-[#333333] text-[#A9A7A0] hover:text-[#F6F5F2] cursor-pointer shrink-0"
            title="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />
        <input
          ref={nativeCameraInputRef}
          type="file"
          accept="image/*"
          capture="user"
          onChange={handleFileChange}
          className="hidden"
        />

        {mode === 'VIEW' && (
          <div className="space-y-4">
            <div className="w-full aspect-square max-w-[300px] mx-auto rounded-[20px] overflow-hidden bg-[#171717] border border-[#D4AF37]/35 flex items-center justify-center shadow-lg">
              {currentPhoto ? (
                <img
                  src={currentPhoto}
                  alt={staff?.name || 'Foto Profil'}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-5xl font-bold text-[#D4AF37]/80">
                  {getInitials(staff?.name)}
                </span>
              )}
            </div>
            <div className="text-center">
              <div className="text-[16px] font-semibold text-[#F6F5F2]">{staff?.name || 'Staff'}</div>
              <div className="text-[12px] text-[#A9A7A0] mt-0.5">
                {[staff?.division || staff?.role, staff?.venue].filter(Boolean).join(' · ')}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleClose}
                className="flex-1 py-2.5 rounded-[12px] bg-[#292929] hover:bg-[#333333] text-[#D7D3C9] text-[13px] font-semibold cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('CHOOSE');
                }}
                className="flex-1 py-2.5 rounded-[12px] bg-[#D4AF37] hover:bg-[#DFBD4F] text-[#121212] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>Ganti Foto</span>
              </button>
            </div>
          </div>
        )}

        {mode === 'CHOOSE' && (
          <div className="space-y-3">
            <p className="text-[12px] text-[#A9A7A0] leading-relaxed text-center">
              Pilih sumber foto profil. Pastikan memakai foto asli wajah kamu, bukan gambar atau objek lain.
            </p>
            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              className="w-full py-3.5 px-4 rounded-[14px] bg-[#171717] hover:bg-[#242424] border border-[#292929] hover:border-[#D4AF37]/50 text-[#F6F5F2] flex items-center gap-3 cursor-pointer transition text-left"
            >
              <span className="w-10 h-10 rounded-[11px] bg-[#30291A] text-[#D4AF37] flex items-center justify-center shrink-0">
                <ImageIcon className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold">Pilih dari Galeri</div>
                <div className="text-[11px] text-[#A9A7A0]">Ambil foto yang sudah tersimpan di HP</div>
              </div>
            </button>
            <button
              type="button"
              onClick={startCamera}
              className="w-full py-3.5 px-4 rounded-[14px] bg-[#171717] hover:bg-[#242424] border border-[#292929] hover:border-[#D4AF37]/50 text-[#F6F5F2] flex items-center gap-3 cursor-pointer transition text-left"
            >
              <span className="w-10 h-10 rounded-[11px] bg-[#30291A] text-[#D4AF37] flex items-center justify-center shrink-0">
                <Camera className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold">Ambil melalui Kamera</div>
                <div className="text-[11px] text-[#A9A7A0]">Foto selfie langsung dari kamera</div>
              </div>
            </button>
            {error && <p className="text-xs text-rose-400 text-center font-medium">{error}</p>}
          </div>
        )}

        {mode === 'CAMERA' && (
          <div className="space-y-3">
            <div className="relative w-full aspect-square max-w-[300px] mx-auto rounded-[20px] overflow-hidden bg-black border border-[#292929] flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover transform scale-x-[-1] ${cameraActive ? 'opacity-100' : 'opacity-0 absolute inset-0'}`}
              />
              {cameraActive && (
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div
                    className="absolute inset-0"
                    style={{
                      backgroundColor: 'rgba(0,0,0,0.48)',
                      backdropFilter: 'blur(5px)',
                      WebkitBackdropFilter: 'blur(5px)',
                      WebkitMaskImage: 'radial-gradient(ellipse 33% 39% at 50% 50%, transparent 98.5%, black 100%)',
                      maskImage: 'radial-gradient(ellipse 33% 39% at 50% 50%, transparent 98.5%, black 100%)'
                    }}
                  />
                  <div className="relative w-[66%] h-[78%] rounded-[50%] border-[3px] border-white/85 shadow-[0_0_24px_rgba(0,0,0,0.45)]">
                    <div className="absolute inset-[4px] rounded-[50%] border-[1.5px] border-[#D4AF37]/75" />
                    <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-[3px] rounded-full bg-[#D4AF37]" />
                    <div className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 w-7 h-[3px] rounded-full bg-[#D4AF37]" />
                  </div>
                </div>
              )}
              {cameraLoading && (
                <div className="flex flex-col items-center gap-2 text-[#A9A7A0] text-xs">
                  <Loader2 className="w-6 h-6 animate-spin text-[#D4AF37]" />
                  <span>Membuka kamera...</span>
                </div>
              )}
              {cameraError && !cameraLoading && (
                <div className="p-4 text-center space-y-3">
                  <p className="text-xs text-[#D7D3C9] leading-relaxed">{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => nativeCameraInputRef.current?.click()}
                    className="px-4 py-2 rounded-[10px] bg-[#D4AF37] text-[#121212] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Buka Kamera HP</span>
                  </button>
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setMode('CHOOSE');
                }}
                className="flex-1 py-2.5 rounded-[12px] bg-[#292929] hover:bg-[#333333] text-[#D7D3C9] text-[13px] font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleCapture}
                disabled={!cameraActive}
                className="flex-1 py-2.5 rounded-[12px] bg-[#D4AF37] hover:bg-[#DFBD4F] disabled:opacity-40 text-[#121212] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>Ambil Foto</span>
              </button>
            </div>
          </div>
        )}

        {mode === 'PREVIEW' && (
          <div className="space-y-3">
            <div className="w-full aspect-square max-w-[280px] mx-auto rounded-[20px] overflow-hidden bg-[#171717] border border-[#D4AF37]/40">
              {previewUrl && (
                <img src={previewUrl} alt="Preview Foto Profil" className="w-full h-full object-cover" />
              )}
            </div>
            <div className="bg-[#30291A] border border-[#D4AF37]/30 rounded-[12px] px-3 py-2 text-center">
              <p className="text-[11.5px] text-[#E6D18E] font-medium leading-relaxed">
                Pastikan memakai foto asli wajah kamu, bukan gambar atau objek lain.
              </p>
            </div>
            {error && <p className="text-xs text-rose-400 text-center font-medium">{error}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setPreviewUrl(null);
                  setError('');
                  setMode('CHOOSE');
                }}
                disabled={saving}
                className="flex-1 py-2.5 rounded-[12px] bg-[#292929] hover:bg-[#333333] text-[#D7D3C9] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Ulangi</span>
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !previewUrl}
                className="flex-1 py-2.5 rounded-[12px] bg-[#D4AF37] hover:bg-[#DFBD4F] disabled:opacity-45 text-[#121212] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                <span>{saving ? 'Menyimpan...' : 'Simpan Foto'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
