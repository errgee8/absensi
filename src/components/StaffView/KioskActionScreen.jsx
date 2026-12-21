import React, { useState, useEffect } from 'react';
import { Camera, CheckCircle, Clock, ArrowLeft, Shirt, AlertCircle, Coffee, Play, Check, Sparkles, Lock } from 'lucide-react';
import { getAppNow, formatWitaTimeOnly, formatTimerSeconds, computeCheckoutLockState } from '../../utils/time';

export default function KioskActionScreen({
  staff,
  activeShift,
  hasApprovedEarlyLeave = false,
  onTriggerCamera,
  onLogout,
  onBackToPortal,
  onOpenEarlyDeparture
}) {
  const isCheckedIn = Boolean(activeShift);
  const activeBlock = staff?.activeBlock || null;
  const isAttendanceBlocked = Boolean(activeBlock?.message);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [breakSeconds, setBreakSeconds] = useState(0);

  // Shift selection & confirmation state
  const availableSchedules = staff?.availableSchedules || [];
  const detectedShift = staff?.detectedShift || (availableSchedules.length > 0 ? availableSchedules[0] : null);
  const [selectedShift, setSelectedShift] = useState(detectedShift);
  const [showManualShiftPicker, setShowManualShiftPicker] = useState(false);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);

  useEffect(() => {
    if (staff?.detectedShift) {
      setSelectedShift(staff.detectedShift);
    }
  }, [staff]);

  // Break states
  const breakStatus = activeShift?.break_status || 'NONE'; // 'NONE' | 'ON_BREAK' | 'COMPLETED'
  const isOnBreak = breakStatus === 'ON_BREAK';
  const hasTakenBreak = (activeShift?.break_count >= 1) || (breakStatus === 'COMPLETED');

  // Active shift timings
  const shiftStart = activeShift?.scheduled_start || selectedShift?.start_time || '13:00';
  const shiftEnd = activeShift?.scheduled_end || selectedShift?.end_time || '22:00';
  const currentShiftName = activeShift?.scheduled_start
    ? (availableSchedules.find((s) => s.start_time === activeShift.scheduled_start)?.name || 'Shift Aktif')
    : (selectedShift?.name || 'Shift 1');

  const isManagement = staff?.division === 'Management' || (selectedShift?.start_time === '00:00' && selectedShift?.end_time === '23:59');

  // Break policy rules
  const breakCutoffTime = staff?.breakCutoffTime || staff?.max_break_end || '20:00';
  const breakStartTime = staff?.break_start_time || null;
  const normVenue = (staff?.venue || '').replace(/\s+/g, '').toLowerCase();
  const shiftAllowsBreak = !isManagement && (staff?.allows_break !== 0 || normVenue === 'luckycat' || activeShift?.allows_break !== 0);
  const canTakeBreak = !isManagement && isCheckedIn && !isOnBreak && !hasTakenBreak && shiftAllowsBreak;
  const checkoutLock = computeCheckoutLockState({
    activeShift,
    staff,
    isManagement,
    hasApprovedEarlyLeave
  });

  // Live timer for active shift
  useEffect(() => {
    if (!activeShift?.checkin_time) return;

    const calc = () => {
      const nowMs = getAppNow().getTime();
      const start = new Date(activeShift.checkin_time).getTime();
      const diff = Math.max(0, Math.floor((nowMs - start) / 1000));
      setElapsedSeconds(diff);

      if (isOnBreak && activeShift.break_start_time) {
        const breakStart = new Date(activeShift.break_start_time).getTime();
        const bDiff = Math.max(0, Math.floor((nowMs - breakStart) / 1000));
        setBreakSeconds(bDiff);
      }
    };

    calc();
    const interval = setInterval(calc, 1000);
    return () => clearInterval(interval);
  }, [activeShift, isOnBreak]);

  return (
    <div className="max-w-md mx-auto">
      {/* Top Bar with Navigation Buttons */}
      <div className="flex items-center justify-between mb-4">
        {onBackToPortal ? (
          <button
            onClick={onBackToPortal}
            className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-[#161b24] border border-slate-800 text-xs font-black text-slate-200 hover:text-white hover:border-slate-700 shadow-sm transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Kembali ke Menu Utama</span>
          </button>
        ) : (
          <button
            onClick={onLogout}
            className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-[#161b24] border border-slate-800 text-xs font-black text-slate-200 hover:text-white hover:border-slate-700 shadow-sm transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Batal / Keluar</span>
          </button>
        )}

        <span className="text-xs font-black text-slate-300 bg-[#161b24] border border-slate-800 px-3 py-1 rounded-xl">
          {staff.venue} • {staff.division}
        </span>
      </div>

      {/* Main Crisp Action Card */}
      <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-6 sm:p-7 shadow-2xl relative overflow-hidden text-slate-200">
        {/* Header: Halo, [Nama]! Status */}
        <div className="mb-5">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span
              className={`px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider border ${
                isOnBreak
                  ? 'bg-sky-500/15 text-sky-300 border-sky-500/30 animate-pulse'
                  : isCheckedIn
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
              }`}
            >
              Status: {isOnBreak ? 'Sedang Istirahat' : isCheckedIn ? 'Sudah Masuk' : 'Belum Masuk'}
            </span>
            <span className="text-xs text-slate-400 font-extrabold">
              {staff.role}
            </span>
          </div>

          <h2 className="text-2xl sm:text-3xl font-black text-slate-100 tracking-tight">
            Halo, {staff.name}!
          </h2>
          <div className="flex flex-wrap items-center gap-2 mt-2">
            <span className="text-xs text-blue-300 font-black bg-blue-500/15 border border-blue-500/30 px-3 py-1 rounded-xl flex items-center space-x-1.5 shadow-sm">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-400 animate-pulse"></span>
              <span>{isManagement ? 'Shift Fleksibel (Management)' : `${currentShiftName} (${shiftStart} - ${shiftEnd} WITA)`}</span>
            </span>
          </div>
        </div>

        {/* Break in Progress Box */}
        {isOnBreak && (
          <div className="bg-[#1a202d] border border-sky-500/30 rounded-2xl p-4 mb-5 text-center">
            <span className="text-xs text-sky-300 uppercase font-black tracking-wider block mb-1">
              Waktu Istirahat Berjalan (Maksimal 1 Jam)
            </span>
            <div className="text-4xl font-black font-mono text-sky-400 my-1">
              {formatTimerSeconds(breakSeconds)}
            </div>
            <p className="text-xs text-slate-300 font-bold mt-1">
              Batas istirahat harus selesai sebelum: <strong className="text-sky-300">{breakCutoffTime} WITA</strong> (2 jam sebelum shift usai)
            </p>
          </div>
        )}

        {/* Active Shift Details Box if already checked in and not on break */}
        {isCheckedIn && !isOnBreak && (
          <div className="bg-[#1c2230] border border-slate-800 rounded-2xl p-4 mb-5">
            <div className="flex items-center justify-between text-xs text-slate-300 mb-2 font-black">
              <span className="flex items-center space-x-1.5">
                <Clock className="w-4 h-4 text-slate-400 stroke-[2.2]" />
                <span>Masuk Pukul:</span>
              </span>
              <span className="font-mono font-black text-slate-100 text-sm">
                {formatWitaTimeOnly(activeShift.checkin_time)}
              </span>
            </div>

            <div className="text-center py-2.5 bg-[#12161f] rounded-xl border border-slate-700/80 shadow-inner">
              <span className="text-[11px] text-slate-400 uppercase font-black tracking-wider block mb-0.5">
                Durasi Bertugas
              </span>
              <span className="text-3xl font-black font-mono text-blue-400">
                {formatTimerSeconds(elapsedSeconds)}
              </span>
            </div>
          </div>
        )}

        {/* =========================================================================
            ACTIONS SECTION: EXACT 4-STATE WORKFLOW
           ========================================================================= */}
        <div className="space-y-3">
          {/* STATE 1: ON BREAK -> ONLY 1 BUTTON: FINISH BREAK */}
          {isOnBreak ? (
            <div className="space-y-2">
              <button
                onClick={() => onTriggerCamera('break_end')}
                className="w-full py-4 px-6 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-base rounded-2xl shadow-lg shadow-emerald-600/30 active:scale-[0.98] transition flex items-center justify-center space-x-2.5 cursor-pointer"
              >
                <Coffee className="w-5 h-5 stroke-[2.5]" />
                <span>AMBIL FOTO & SELESAI ISTIRAHAT</span>
              </button>
              <p className="text-xs text-slate-400 text-center font-bold">
                Wajib foto selfie untuk verifikasi selesai istirahat dan kembali bertugas.
              </p>
            </div>
          ) : isCheckedIn ? (
            /* STATE 2: CHECKED-IN -> 2 BUTTONS (TAKE BREAK & CHECKOUT) OR 1 BUTTON (CHECKOUT ONLY) */
            <div className="space-y-3">
              {canTakeBreak ? (
                /* 2 BUTTONS: TAKE BREAK AND CHECK-OUT */
                <div className="space-y-3">
                  {/* Button 1: Take Break */}
                  <button
                    onClick={() => onTriggerCamera('break_start')}
                    className="w-full py-4 px-6 bg-blue-600 hover:bg-blue-500 text-white font-black text-base rounded-2xl shadow-lg shadow-blue-600/30 active:scale-[0.98] transition flex items-center justify-center space-x-2.5 cursor-pointer"
                  >
                    <Coffee className="w-5 h-5 stroke-[2.5]" />
                    <span>AMBIL FOTO & MULAI ISTIRAHAT</span>
                  </button>

                  {/* Button 2: Check Out */}
                  {checkoutLock.isEarlyAuthorized && (
                    <div className="p-2.5 bg-emerald-950/60 border border-emerald-500/50 rounded-xl flex items-center justify-center space-x-2 text-emerald-300 font-black text-xs animate-fade-in shadow-md">
                      <Check className="w-4 h-4 text-emerald-400 stroke-[3]" />
                      <span>Otorisasi Manajer: Absen Pulang Terbuka</span>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={checkoutLock.locked}
                    onClick={() => !checkoutLock.locked && onTriggerCamera('checkout')}
                    className={`w-full py-4 px-6 font-black text-base rounded-2xl transition flex items-center justify-center space-x-2.5 ${
                      checkoutLock.locked
                        ? 'bg-slate-800/80 text-slate-400 border border-slate-700 cursor-not-allowed'
                        : 'bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/30 active:scale-[0.98] cursor-pointer'
                    }`}
                  >
                    {checkoutLock.locked ? (
                      <>
                        <Lock className="w-5 h-5 stroke-[2.5]" />
                        <span>
                          CHECK-OUT TERKUNCI ({checkoutLock.unlockTimeStr ? `BUKA ${checkoutLock.unlockTimeStr}` : 'SAAT JAM PULANG'})
                        </span>
                      </>
                    ) : (
                      <>
                        <Camera className="w-5 h-5 stroke-[2.5]" />
                        <span>AMBIL FOTO & CHECK-OUT</span>
                      </>
                    )}
                  </button>

                  {checkoutLock.locked && onOpenEarlyDeparture && (
                    <button
                      type="button"
                      onClick={onOpenEarlyDeparture}
                      className="w-full py-2.5 px-4 bg-slate-800/60 hover:bg-slate-800 border border-slate-700 text-amber-300 text-xs font-bold rounded-xl transition cursor-pointer"
                    >
                      Darurat pulang lebih cepat? Ajukan Izin Pulang Awal →
                    </button>
                  )}

                  <p className="text-xs text-slate-400 text-center font-medium">
                    Istirahat hanya diperbolehkan 1x per shift selama maksimal 1 jam (60 menit).
                  </p>
                </div>
              ) : (
                /* ONLY 1 BUTTON: CHECKOUT (Either break already taken or not allowed) */
                <div className="space-y-3">
                  {checkoutLock.isEarlyAuthorized && (
                    <div className="p-2.5 bg-emerald-950/60 border border-emerald-500/50 rounded-xl flex items-center justify-center space-x-2 text-emerald-300 font-black text-xs animate-fade-in shadow-md">
                      <Check className="w-4 h-4 text-emerald-400 stroke-[3]" />
                      <span>Otorisasi Manajer: Absen Pulang Terbuka</span>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={checkoutLock.locked || isAttendanceBlocked}
                    onClick={() => !checkoutLock.locked && !isAttendanceBlocked && onTriggerCamera('checkout')}
                    className={`w-full py-5 px-6 font-black text-lg rounded-2xl transition flex items-center justify-center space-x-3 ${
                      checkoutLock.locked || isAttendanceBlocked
                        ? 'bg-slate-800/80 text-slate-400 border border-slate-700 cursor-not-allowed'
                        : 'bg-rose-600 hover:bg-rose-500 text-white shadow-xl shadow-rose-600/35 active:scale-[0.98] cursor-pointer'
                    }`}
                  >
                    {checkoutLock.locked || isAttendanceBlocked ? (
                      <>
                        <Lock className="w-6 h-6 stroke-[2.5]" />
                        <span className="tracking-wide text-sm sm:text-base">
                          {isAttendanceBlocked
                            ? 'CHECK-OUT DIBLOKIR MANAGEMENT'
                            : `CHECK-OUT TERKUNCI (${checkoutLock.unlockTimeStr ? `BUKA ${checkoutLock.unlockTimeStr}` : 'SAAT JAM PULANG'})`}
                        </span>
                      </>
                    ) : (
                      <>
                        <Camera className="w-6 h-6 stroke-[2.5]" />
                        <span className="tracking-wide">AMBIL FOTO & CHECK-OUT</span>
                      </>
                    )}
                  </button>

                  {checkoutLock.locked && onOpenEarlyDeparture && (
                    <button
                      type="button"
                      onClick={onOpenEarlyDeparture}
                      className="w-full py-2.5 px-4 bg-slate-800/60 hover:bg-slate-800 border border-slate-700 text-amber-300 text-xs font-bold rounded-xl transition cursor-pointer"
                    >
                      Darurat pulang lebih cepat? Ajukan Izin Pulang Awal →
                    </button>
                  )}

                  {hasTakenBreak ? (
                    <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-xs text-emerald-300 font-bold flex items-center justify-center space-x-2">
                      <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0 stroke-[2.5]" />
                      <span>Istirahat 1x (maksimal 1 jam) sudah selesai diambil untuk shift ini.</span>
                    </div>
                  ) : !shiftAllowsBreak ? (
                    <div className="p-3 bg-slate-800/80 border border-slate-700 rounded-xl text-xs text-slate-300 font-bold flex items-center justify-center space-x-2">
                      <Coffee className="w-4 h-4 text-slate-400 shrink-0 stroke-[2.5]" />
                      <span>Shift ini diatur tanpa waktu istirahat (No Break Allowed).</span>
                    </div>
                  ) : null}

                  <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-200 font-medium flex items-start space-x-2.5">
                    <Shirt className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-amber-300 font-black">Pengingat Selesai Kerja:</strong> Pastikan seragam sudah dilepas dan operan shift selesai.
                    </span>
                  </div>
                </div>
              )}

              {/* Shortcut: Request Early Departure (Sakit Mendadak / Urusan Darurat On Duty) */}
              {onOpenEarlyDeparture && (
                <div className="pt-2 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={onOpenEarlyDeparture}
                    className="w-full py-3 px-4 bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/30 rounded-2xl text-xs font-black text-purple-300 flex items-center justify-center space-x-2 transition shadow-sm active:scale-[0.99] cursor-pointer"
                  >
                    <span className="text-base">🏃</span>
                    <span>Izin Pulang Lebih Awal (Sakit Mendadak / On Duty)</span>
                  </button>
                  <p className="text-[10px] text-slate-500 font-bold text-center mt-1">
                    Memerlukan persetujuan Management agar shift ditutup tanpa penalti early checkout.
                  </p>
                </div>
              )}
            </div>
          ) : (
            /* STATE 3: HAVEN'T CHECKED IN -> ONLY 1 BUTTON: CHECK IN */
            <div className="space-y-3">
              {isAttendanceBlocked && (
                <div className="p-3.5 bg-rose-500/15 border border-rose-500/40 rounded-xl text-xs text-rose-200 font-semibold leading-relaxed">
                  ⛔ {activeBlock.message}
                </div>
              )}
              <button
                disabled={isAttendanceBlocked}
                onClick={() => {
                  if (isAttendanceBlocked) return;
                  if (isManagement) {
                    onTriggerCamera('checkin', selectedShift);
                  } else {
                    setConfirmModalOpen(true);
                  }
                }}
                className={`w-full py-5 px-6 font-black text-lg rounded-2xl transition flex items-center justify-center space-x-3 ${
                  isAttendanceBlocked
                    ? 'bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-xl shadow-emerald-600/35 active:scale-[0.98] cursor-pointer'
                }`}
              >
                {isAttendanceBlocked ? <Lock className="w-6 h-6 stroke-[2.5]" /> : <Camera className="w-6 h-6 stroke-[2.5]" />}
                <span className="tracking-wide">{isAttendanceBlocked ? 'CHECK-IN DIBLOKIR MANAGEMENT' : 'AMBIL FOTO & CHECK-IN'}</span>
              </button>

              <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-xs text-emerald-200 font-medium flex items-start space-x-2.5">
                <Shirt className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-emerald-300 font-black">Standar Grooming:</strong> Pastikan sudah rapi / grooming lengkap sebelum mengambil foto check-in.
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Shift details footer */}
        <div className="mt-6 pt-4 border-t border-slate-800 text-xs text-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-1 font-bold">
          <span className="flex items-center space-x-1.5">
            <span className="inline-block w-2.5 h-2.5 rounded-full bg-blue-500"></span>
            <span>Jadwal: <strong className="text-slate-100 font-black">
              {isManagement
                ? 'Fleksibel Penuh (Management)'
                : selectedShift?.start_time === 'FLEXIBLE'
                ? 'Shift Fleksibel 9 Jam (HOD)'
                : `${currentShiftName} (${shiftStart} - ${shiftEnd})`}
            </strong></span>
          </span>
          <span className={isManagement || selectedShift?.start_time === 'FLEXIBLE' ? "text-blue-400 font-black" : "text-emerald-400 font-black"}>
            {isManagement ? "Jam Kerja Fleksibel" : selectedShift?.start_time === 'FLEXIBLE' ? "Target 9 Jam Kerja" : "Toleransi Grace Period: 10 Menit"}
          </span>
        </div>
      </div>

      {/* =========================================================================
          CONFIRMATION MODAL: "Apakah anda masuk di jam sekian?"
         ========================================================================= */}
      {confirmModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#161b24] border border-slate-800 rounded-3xl max-w-sm w-full p-6 shadow-2xl relative text-center text-slate-200">
            <div className="w-14 h-14 rounded-2xl bg-blue-500/15 text-blue-400 mx-auto flex items-center justify-center border border-blue-500/30 mb-3 shadow-lg">
              <Clock className="w-7 h-7 stroke-[2.5]" />
            </div>

            <h3 className="text-xl font-black text-slate-100">Konfirmasi Jadwal Shift</h3>

            <p className="text-xs sm:text-sm text-slate-400 mt-1 font-bold">
              Apakah Anda masuk di jam:
            </p>

            {/* Selected Shift Highlight Box */}
            <div className="my-3.5 p-4 bg-[#12161f] rounded-2xl border border-blue-500/40 text-center">
              <span className="text-xs uppercase font-black text-blue-400 tracking-wider block">
                {selectedShift?.name || 'Shift Standar'}
              </span>
              <span className="text-2xl font-black text-slate-100 font-mono block mt-1">
                {selectedShift?.start_time === 'FLEXIBLE'
                  ? 'Jam Fleksibel (9 Jam Kerja)'
                  : `${selectedShift?.start_time || '13:00'} - ${selectedShift?.end_time || '22:00'} WITA`}
              </span>

              {selectedShift?.start_time === 'FLEXIBLE' ? (
                <span className="inline-block mt-2 text-[11px] font-black text-blue-300 bg-blue-500/15 px-3 py-1 rounded-full border border-blue-500/30">
                  ⚡ Bebas Masuk Jam Berapapun (Target 9 Jam)
                </span>
              ) : selectedShift?.fromRoster ? (
                <span className="inline-block mt-2 text-[11px] font-black text-emerald-300 bg-emerald-500/15 px-3 py-1 rounded-full border border-emerald-500/30">
                  ✓ Otomatis Sesuai Jadwal Roster Hari Ini
                </span>
              ) : selectedShift?.autoDetected ? (
                <span className="inline-block mt-2 text-[11px] font-black text-emerald-300 bg-emerald-500/15 px-3 py-1 rounded-full border border-emerald-500/30">
                  ✓ Otomatis Terdeteksi (±30 Menit dari Jam Shift)
                </span>
              ) : (
                <span className="inline-block mt-2 text-[11px] font-black text-amber-300 bg-amber-500/15 px-3 py-1 rounded-full border border-amber-500/30">
                  ⚠️ Di Luar Toleransi 30 Menit (Pastikan Shift Sesuai)
                </span>
              )}
            </div>

            {/* Selector if multiple shifts exist in division (collapsed if auto-detected from roster) */}
            {availableSchedules.length > 1 && selectedShift?.fromRoster && !showManualShiftPicker && (
              <div className="mb-3 text-center">
                <button
                  type="button"
                  onClick={() => setShowManualShiftPicker(true)}
                  className="text-[11px] font-bold text-slate-400 hover:text-blue-300 underline cursor-pointer"
                >
                  Ada perubahan mendadak? Pilih shift manual
                </button>
              </div>
            )}

            {availableSchedules.length > 1 && (!selectedShift?.fromRoster || showManualShiftPicker) && (
              <div className="mb-4 text-left">
                <label className="text-xs text-slate-300 block mb-1.5 font-black">
                  Bukan shift ini? Pilih shift Anda:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {availableSchedules.map((s, idx) => {
                    const isSelected = selectedShift?.start_time === s.start_time;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setSelectedShift(s)}
                        className={`p-2.5 rounded-xl text-xs font-black border transition text-center cursor-pointer ${
                          isSelected
                            ? 'bg-blue-600 border-blue-500 text-white shadow-lg'
                            : 'bg-[#1c2230] border-slate-700 text-slate-300 hover:bg-[#252d3d]'
                        }`}
                      >
                        <span className="block text-[11px] opacity-90">{s.name}</span>
                        <span className="block font-mono text-xs mt-0.5">
                          {s.start_time === 'FLEXIBLE' ? 'Bebas Masuk (9 Jam)' : `${s.start_time} - ${s.end_time}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Confirmation Buttons */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setConfirmModalOpen(false);
                  onTriggerCamera('checkin', selectedShift);
                }}
                className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm uppercase tracking-wider rounded-xl transition shadow-lg shadow-emerald-600/30 active:scale-95 flex items-center justify-center space-x-2 cursor-pointer"
              >
                <Check className="w-4 h-4 stroke-[3]" />
                <span>Ya, Benar (Lanjut Selfie)</span>
              </button>

              <button
                type="button"
                onClick={() => setConfirmModalOpen(false)}
                className="w-full py-2.5 text-xs text-slate-400 hover:text-white transition font-black cursor-pointer"
              >
                Batal
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
