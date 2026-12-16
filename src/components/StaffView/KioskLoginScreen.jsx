import React, { useState, useEffect } from 'react';
import { Lock, Delete, AlertCircle, Loader2, Trophy, Clock, QrCode, Megaphone, BookOpen, Smartphone, X, ShieldAlert, CheckCircle2, Coffee, FileText, Star, ChevronRight } from 'lucide-react';
import StaffPortalLoader from '../Common/StaffPortalLoader';

export default function KioskLoginScreen({
  pin,
  setPin,
  onLogin,
  onOpenAdminAuth,
  onOpenLeaderboard,
  loading,
  error,
  directToiletLocation,
  publicAnnouncements = [],
  onOpenAnnouncement
}) {
  const [liveTime, setLiveTime] = useState(() => new Date());
  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [guideTab, setGuideTab] = useState('guide'); // 'guide' | 'install'

  // Real-time live WITA clock ticking every second
  useEffect(() => {
    const timer = setInterval(() => {
      setLiveTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const timeStr = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(liveTime);

  const dateStr = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar',
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  }).format(liveTime);

  // Keyboard navigation for physical numpad / keyboard typing
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (loading) return;
      if (e.key >= '0' && e.key <= '9') {
        if (pin.length < 4) {
          const nextPin = pin + e.key;
          setPin(nextPin);
          if (nextPin.length === 4) {
            onLogin(nextPin);
          }
        }
      } else if (e.key === 'Backspace') {
        setPin((prev) => prev.slice(0, -1));
      } else if (e.key === 'Escape') {
        setPin('');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pin, loading, onLogin, setPin]);

  // Numpad click
  const handleNumClick = (val) => {
    if (loading) return;
    if (pin.length < 4) {
      const nextPin = pin + val;
      setPin(nextPin);
      // Auto submit immediately on 4 digits
      if (nextPin.length === 4) {
        onLogin(nextPin);
      }
    }
  };

  const handleBackspace = () => {
    if (loading) return;
    setPin((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    if (loading) return;
    setPin('');
  };

  return (
    <div className="relative max-w-5xl mx-auto px-2 sm:px-4 pt-2 sm:pt-6 pb-8">
      {/* Subtle ambient background glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-20 mx-auto w-[480px] h-[320px] rounded-full bg-blue-600/[0.07] blur-[120px] -z-10"
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-center min-h-[calc(100vh-11rem)]">
        {/* LEFT COLUMN: Brand, Live Clock, Announcements, Leaderboard, Guide */}
        <div className="lg:col-span-6 flex flex-col items-center lg:items-start text-center lg:text-left space-y-4">
          {/* Brand Lockup */}
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-white border border-[#E7E5DE] flex items-center justify-center p-2 shadow-sm">
              <img
                src="/staff-portal-logo.png"
                alt="Staff Portal by RyanGerrit"
                className="w-full h-full object-contain select-none"
              />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#18181B] leading-tight">
                Staff Portal
              </h1>
              <p className="text-xs sm:text-sm text-[#71716A] font-medium">
                Lucky Cat &amp; JP Executive Karaoke
              </p>
            </div>
          </div>

          {/* Crisp Tabular Live WITA Clock */}
          <div className="py-1">
            <div className="font-mono text-4xl sm:text-5xl font-bold tracking-tight text-[#18181B] tabular-nums flex items-baseline justify-center lg:justify-start gap-2">
              <span>{timeStr}</span>
              <span className="text-sm sm:text-base font-semibold tracking-widest text-[#71716A]">WITA</span>
            </div>
            <p className="text-xs sm:text-sm text-[#71716A] font-medium mt-1">
              {dateStr}
            </p>
          </div>

          {/* Warm Light Announcement Card */}
          {publicAnnouncements && publicAnnouncements.length > 0 && (
            <button
              type="button"
              onClick={() => onOpenAnnouncement && onOpenAnnouncement(publicAnnouncements[0])}
              className="w-full max-w-md p-3.5 rounded-2xl bg-white hover:bg-[#FAF9F6] border border-[#E7E5DE] hover:border-amber-300 transition-all active:scale-[0.99] flex items-center justify-between gap-3 text-left group cursor-pointer shadow-xs"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <Megaphone className="w-4 h-4 stroke-[2]" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${
                      publicAnnouncements[0].urgency === 'URGENT'
                        ? 'bg-rose-600 text-white'
                        : 'bg-amber-100 text-amber-800'
                    }`}>
                      {publicAnnouncements[0].urgency === 'URGENT' ? 'URGENT' : 'PENGUMUMAN'}
                    </span>
                    {publicAnnouncements.length > 1 && (
                      <span className="text-[10px] text-[#71716A] font-semibold">
                        +{publicAnnouncements.length - 1} lainnya
                      </span>
                    )}
                  </div>
                  <div className="text-xs sm:text-sm font-semibold text-[#18181B] truncate mt-0.5">
                    {publicAnnouncements[0].title}
                  </div>
                </div>
              </div>
              <span className="px-3 py-1 rounded-full bg-[#FAF9F6] group-hover:bg-amber-100 border border-[#E7E5DE] text-[#18181B] text-[11px] font-semibold shrink-0 transition">
                Baca →
              </span>
            </button>
          )}

          {/* Warm Light Leaderboard Card */}
          {onOpenLeaderboard && (
            <button
              type="button"
              onClick={onOpenLeaderboard}
              className="w-full max-w-md p-3.5 rounded-2xl bg-white hover:bg-[#FAF9F6] border border-[#E7E5DE] hover:border-emerald-300 transition-all active:scale-[0.99] flex items-center justify-between gap-3 text-left group cursor-pointer shadow-xs"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <Trophy className="w-4 h-4 stroke-[2]" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs sm:text-sm font-semibold text-[#18181B] block truncate">
                    Leaderboard Staf Terajin
                  </span>
                  <span className="text-[11px] text-[#71716A] block">
                    Papan peringkat &amp; bonus bulanan
                  </span>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold shrink-0">
                Live Top 5 →
              </span>
            </button>
          )}

          {/* Subtle Guide & PWA Install Link */}
          <button
            type="button"
            onClick={() => {
              setGuideTab('guide');
              setGuideModalOpen(true);
            }}
            className="inline-flex items-center gap-2 text-xs font-medium text-[#71716A] hover:text-[#18181B] transition cursor-pointer pt-1"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#71716A]" />
            <span>Panduan Penggunaan &amp; Install PWA</span>
            <ChevronRight className="w-3.5 h-3.5 opacity-70" />
          </button>
        </div>

        {/* RIGHT COLUMN: Elevated Warm Light PIN Card */}
        <div className="lg:col-span-6 flex justify-center lg:justify-end">
          <div className="keep-rounded w-full max-w-[360px] sm:max-w-[390px] min-w-[290px] bg-white border border-[#E7E5DE] rounded-[2rem] p-6 sm:p-7 shadow-[0_12px_40px_-14px_rgba(20,20,19,0.12)] space-y-5 relative overflow-hidden">
            {/* Direct Toilet Scan Notice */}
            {directToiletLocation && (
              <div className="p-3 bg-teal-50 border border-teal-200 rounded-2xl flex items-center space-x-3 text-xs animate-fade-in">
                <div className="w-8 h-8 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center shrink-0">
                  <QrCode className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-teal-800 font-bold">Checklist {directToiletLocation.name}</div>
                  <div className="text-teal-700/80 text-[11px] truncate">
                    Ketik PIN untuk mengisi checklist otomatis
                  </div>
                </div>
              </div>
            )}

            {/* PIN Prompt & Charcoal Circular Dots */}
            <div className="text-center space-y-3">
              <label className="text-[11px] font-semibold text-[#71716A] uppercase tracking-[0.2em] block">
                Masukkan PIN Staf (4 Digit)
              </label>

              <div className="flex justify-center items-center space-x-4 py-1.5">
                {[0, 1, 2, 3].map((idx) => {
                  const isFilled = pin.length > idx;
                  return (
                    <div
                      key={idx}
                      className={`w-3.5 h-3.5 rounded-full transition-all duration-200 border ${
                        isFilled
                          ? 'bg-[#18181B] border-[#18181B] scale-125 shadow-sm'
                          : 'bg-[#FAF9F6] border-[#D6D3C9]'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            {/* Error Alert */}
            {error && (
              <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3 text-rose-700 text-xs flex items-center space-x-2 animate-shake">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span className="font-semibold">{error}</span>
              </div>
            )}

            {/* Circular iOS Keypad 3x4 Grid */}
            <div className="grid grid-cols-3 gap-3.5 justify-items-center pt-1">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
                <button
                  key={num}
                  type="button"
                  disabled={loading}
                  onClick={() => handleNumClick(String(num))}
                  className="w-16 h-16 sm:w-[4.5rem] sm:h-[4.5rem] rounded-full bg-[#FAF9F6] hover:bg-[#F1F0EB] border border-[#E7E5DE] hover:border-[#D6D3C9] text-2xl font-medium text-[#18181B] tabular-nums transition-all duration-150 flex items-center justify-center shadow-xs active:scale-90 active:bg-[#18181B] active:text-white focus:outline-none cursor-pointer select-none"
                >
                  {num}
                </button>
              ))}

              {/* Clear Button */}
              <button
                type="button"
                disabled={loading}
                onClick={handleClear}
                className="w-16 h-16 sm:w-[4.5rem] sm:h-[4.5rem] rounded-full bg-white hover:bg-[#FAF9F6] border border-[#E7E5DE] text-[#71716A] hover:text-[#18181B] active:scale-90 transition-all duration-150 flex items-center justify-center text-[11px] font-semibold tracking-wider cursor-pointer select-none"
              >
                Hapus
              </button>

              {/* Number 0 */}
              <button
                type="button"
                disabled={loading}
                onClick={() => handleNumClick('0')}
                className="w-16 h-16 sm:w-[4.5rem] sm:h-[4.5rem] rounded-full bg-[#FAF9F6] hover:bg-[#F1F0EB] border border-[#E7E5DE] hover:border-[#D6D3C9] text-2xl font-medium text-[#18181B] tabular-nums transition-all duration-150 flex items-center justify-center shadow-xs active:scale-90 active:bg-[#18181B] active:text-white focus:outline-none cursor-pointer select-none"
              >
                0
              </button>

              {/* Backspace Button */}
              <button
                type="button"
                disabled={loading}
                onClick={handleBackspace}
                className="w-16 h-16 sm:w-[4.5rem] sm:h-[4.5rem] rounded-full bg-white hover:bg-[#FAF9F6] border border-[#E7E5DE] text-[#71716A] hover:text-[#18181B] active:scale-90 transition-all duration-150 flex items-center justify-center cursor-pointer select-none"
                title="Hapus Satu Angka"
              >
                <Delete className="w-5 h-5 stroke-[1.8]" />
              </button>
            </div>

            <p className="text-center text-[11px] text-[#71716A] font-medium pt-1">
              Otomatis masuk setelah 4 digit
            </p>
          </div>
        </div>
      </div>

      {/* Auto-verifying Loading Overlay */}
      {loading && (
        <div className="fixed inset-0 z-50 bg-[#F5F4F0]/90 backdrop-blur-md flex flex-col items-center justify-center p-6 pointer-events-auto">
          <StaffPortalLoader label="Memverifikasi PIN..." />
        </div>
      )}

      {/* Panduan Penggunaan & Download Aplikasi Modal */}
      {guideModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md animate-fade-in text-slate-100">
          <div className="bg-[#12161f] border-2 border-slate-700/80 rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl flex flex-col max-h-[90vh] animate-scale-up">
            
            {/* Header */}
            <div className="p-4 sm:p-5 bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 border-b border-slate-800 flex items-center justify-between shrink-0">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-2xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-blue-300 shadow-sm">
                  <BookOpen className="w-5 h-5 stroke-[2.5]" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white">Panduan Staff Portal</h3>
                  <p className="text-xs text-blue-300 font-bold">Lucky Cat Billiard &amp; JP Executive Karaoke</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideModalOpen(false)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white transition cursor-pointer"
              >
                <X className="w-5 h-5 stroke-[2.5]" />
              </button>
            </div>

            {/* Tab Switcher */}
            <div className="p-2.5 bg-[#0e121a] border-b border-slate-800 flex space-x-2 shrink-0">
              <button
                type="button"
                onClick={() => setGuideTab('guide')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-black transition flex items-center justify-center space-x-2 cursor-pointer ${
                  guideTab === 'guide'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'bg-[#161b24] text-slate-400 hover:text-white border border-slate-800'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Tata Cara &amp; Fitur</span>
              </button>
              <button
                type="button"
                onClick={() => setGuideTab('install')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-black transition flex items-center justify-center space-x-2 cursor-pointer ${
                  guideTab === 'install'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'bg-[#161b24] text-slate-400 hover:text-white border border-slate-800'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Cara Download di HP</span>
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs text-slate-300 leading-relaxed">
              
              {/* TAB 1: PANDUAN PENGGUNAAN */}
              {guideTab === 'guide' && (
                <div className="space-y-3.5 animate-fade-in">
                  
                  {/* Section 1: Login */}
                  <div className="p-3.5 rounded-2xl bg-[#161b24] border border-slate-800 space-y-1.5">
                    <div className="flex items-center space-x-2 text-blue-400 font-black text-xs">
                      <Lock className="w-4 h-4 shrink-0" />
                      <span>1. Login &amp; Keamanan PIN</span>
                    </div>
                    <p className="text-slate-300">
                      Masukkan <strong>4-Digit PIN pribadi</strong> yang diberikan Manajer. Jaga kerahasiaan PIN Anda dan dilarang membagikan PIN kepada siapa pun.
                    </p>
                  </div>

                  {/* Section 2: Absensi */}
                  <div className="p-3.5 rounded-2xl bg-[#161b24] border border-slate-800 space-y-1.5">
                    <div className="flex items-center space-x-2 text-emerald-400 font-black text-xs">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>2. Absensi Masuk &amp; Pulang (Check-In / Out)</span>
                    </div>
                    <ul className="space-y-1 text-slate-300 list-disc pl-4">
                      <li><strong>Foto Selfie Wajib</strong>: Foto langsung di outlet dengan pencahayaan cukup dan wajah terlihat jelas tanpa masker.</li>
                      <li><strong>GPS &amp; WiFi</strong>: Wajib mengaktifkan GPS dan terhubung ke jaringan outlet.</li>
                      <li><strong>Toleransi Keterlambatan (Grace Period 10 Menit)</strong>: Sistem memberikan toleransi 10 menit dari jam shift Anda. Jika lewat dari 10 menit, wajib mengisi form alasan telat dan foto bukti.</li>
                      <li><strong>Absen Pulang</strong>: Tombol check-out otomatis terbuka <strong>tepat pada jam pulang shift Anda berakhir</strong>. Jangan lupa check-out sebelum pulang.</li>
                    </ul>
                  </div>

                  {/* Section 3: Istirahat & Toilet */}
                  <div className="p-3.5 rounded-2xl bg-[#161b24] border border-slate-800 space-y-1.5">
                    <div className="flex items-center space-x-2 text-amber-400 font-black text-xs">
                      <Coffee className="w-4 h-4 shrink-0" />
                      <span>3. Istirahat &amp; Checklist Toilet (Per 2 Jam)</span>
                    </div>
                    <ul className="space-y-1 text-slate-300 list-disc pl-4">
                      <li><strong>Istirahat</strong>: Bagi shift yang memiliki jam istirahat, tekan tombol <em>Mulai Istirahat</em> saat keluar dan <em>Selesai Istirahat</em> saat kembali bertugas.</li>
                      <li><strong>Scan QR Toilet</strong>: Petugas kebersihan/staf bertugas wajib scan QR di masing-masing toilet <strong>tiap 2 jam sekali</strong> untuk verifikasi kebersihan berkala.</li>
                    </ul>
                  </div>

                  {/* Section 4: Pengajuan & Poin */}
                  <div className="p-3.5 rounded-2xl bg-[#161b24] border border-slate-800 space-y-1.5">
                    <div className="flex items-center space-x-2 text-rose-400 font-black text-xs">
                      <FileText className="w-4 h-4 shrink-0" />
                      <span>4. Pengajuan Izin/Cuti &amp; Sistem Poin</span>
                    </div>
                    <ul className="space-y-1 text-slate-300 list-disc pl-4">
                      <li><strong>Pengajuan</strong>: Izin, Cuti, Sakit (wajib surat dokter), dan Pulang Awal diajukan via tombol <em>Pengajuan</em> untuk ditinjau oleh Manajer.</li>
                      <li><strong>Siklus Poin (Cut-off Tgl 16)</strong>: Poin pelanggaran dan poin plus dihitung dari <strong>tanggal 16 s/d tanggal 15 bulan berikutnya</strong>, dan reset otomatis ke 0 setiap tanggal 16.</li>
                    </ul>
                  </div>

                  {/* Section 5: Peraturan Tegas */}
                  <div className="p-3.5 rounded-2xl bg-rose-950/40 border border-rose-500/40 space-y-1.5 text-rose-200">
                    <div className="flex items-center space-x-2 font-black text-xs text-rose-300">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      <span>5. Peraturan &amp; Sanksi Tegas</span>
                    </div>
                    <p className="text-[11px] leading-relaxed">
                      • <strong>Dilarang keras titip absen</strong> atau memalsukan lokasi/foto (dikenakan sanksi Surat Peringatan / SP).<br />
                      • Jika lupa check-out, sistem otomatis menutup sesi pada <strong>cut-off pukul 07:00 WITA</strong> dengan status pelanggaran lupa absen pulang.
                    </p>
                  </div>

                </div>
              )}

              {/* TAB 2: CARA DOWNLOAD PWA */}
              {guideTab === 'install' && (
                <div className="space-y-4 animate-fade-in">
                  
                  {/* Android Chrome */}
                  <div className="p-4 rounded-2xl bg-[#161b24] border border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-black text-xs text-emerald-400 flex items-center gap-1.5">
                        🤖 Pengguna Android (Google Chrome)
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-500/30">
                        Rekomendasi
                      </span>
                    </div>
                    <ol className="space-y-2 text-slate-300 list-decimal pl-4">
                      <li>Buka link Staff Portal menggunakan browser <strong>Google Chrome</strong>.</li>
                      <li>Di pojok kanan atas, tekan icon <strong>Titik Tiga ( ⋮ )</strong>.</li>
                      <li>Pilih menu <strong>"Instal Aplikasi"</strong> atau <strong>"Tambahkan ke Layar Utama" (Add to Home screen)</strong>.</li>
                      <li>Tekan <strong>"Instal" / "Tambah"</strong> pada kotak konfirmasi.</li>
                      <li>Icon aplikasi Staff Portal akan langsung muncul di menu utama HP Anda seperti aplikasi biasa.</li>
                    </ol>
                  </div>

                  {/* iPhone Safari */}
                  <div className="p-4 rounded-2xl bg-[#161b24] border border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-black text-xs text-blue-400 flex items-center gap-1.5">
                        🍎 Pengguna iPhone / iPad (Safari)
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-950 text-blue-300 border border-blue-500/30">
                        Wajib Safari
                      </span>
                    </div>
                    <ol className="space-y-2 text-slate-300 list-decimal pl-4">
                      <li>Buka link Staff Portal <strong>wajib menggunakan browser Safari</strong> (bukan dari Chrome atau browser dalam WhatsApp).</li>
                      <li>Di bagian bawah tengah layar, tekan tombol <strong>Share</strong> (icon kotak dengan panah ke atas <span className="font-mono">[↑]</span>).</li>
                      <li>Gulir ke bawah dan pilih menu <strong>"Add to Home Screen" (Tambahkan ke Layar Utama / icon ⊞)</strong>.</li>
                      <li>Di pojok kanan atas layar, tekan tombol <strong>"Add" (Tambah)</strong>.</li>
                      <li>Aplikasi siap dibuka langsung dari layar depan iPhone Anda.</li>
                    </ol>
                  </div>

                  {/* Izin Akses */}
                  <div className="p-3 rounded-2xl bg-amber-950/40 border border-amber-500/40 text-amber-200 text-[11px] leading-relaxed">
                    <strong>PENTING:</strong> Saat pertama kali membuka aplikasi, pastikan memilih <strong>"Izinkan"</strong> saat browser meminta izin <strong>Kamera</strong> dan <strong>Lokasi (GPS)</strong> agar absensi selfie dan scan QR berjalan lancar.
                  </div>

                </div>
              )}

            </div>

            {/* Footer */}
            <div className="p-3 bg-[#0e121a] border-t border-slate-800 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setGuideModalOpen(false)}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-xs transition cursor-pointer shadow-md shadow-blue-600/30"
              >
                Tutup Panduan
              </button>
            </div>

          </div>
        </div>
      )}
    </div>
  );
}
