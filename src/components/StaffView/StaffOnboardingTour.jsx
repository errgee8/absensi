import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Sparkles, X, ChevronRight, Check } from 'lucide-react';

export const ONBOARDING_STORAGE_VERSION = 'v1';

export function getOnboardingStorageKey(staffId) {
  return `jplc_onboarding_${ONBOARDING_STORAGE_VERSION}_${staffId}`;
}

export function hasStaffSeenOnboarding(staffId) {
  if (!staffId) return true;
  try {
    return localStorage.getItem(getOnboardingStorageKey(staffId)) === '1';
  } catch {
    return true;
  }
}

export function markStaffSeenOnboarding(staffId) {
  if (!staffId) return;
  try {
    localStorage.setItem(getOnboardingStorageKey(staffId), '1');
  } catch {}
}

export default function StaffOnboardingTour({
  staff,
  isOpen,
  onFinish,
  isLuckyCatServer = false,
  onSwitchTab = null
}) {
  const [stepIdx, setStepIdx] = useState(-1);
  const [rect, setRect] = useState(null);
  const [viewport, setViewport] = useState({ w: 390, h: 800 });

  const candidateSteps = useMemo(() => {
    const base = [
      {
        selector: '[data-tour="biodata"]',
        tab: 'PROFILE',
        title: 'Wajib: Isi Data Diri',
        text: 'Sebelum mulai kerja, lengkapi data diri kamu dulu di sini (KTP, nomor rekening, dan kontak darurat).'
      },
      {
        selector: '[data-tour="absen"]',
        tab: 'HOME',
        title: 'Absen Masuk & Pulang',
        text: 'Absen masuk & pulang di sini. Pastikan GPS aktif dan foto selfie jelas ya.'
      },
      {
        selector: '[data-tour="sop"]',
        tab: 'PROFILE',
        title: 'Wajib: SOP & Rules',
        text: 'Baca SOP divisi & tata tertib kerja (HP, grooming, 3S, aksesoris, sanksi) di sini supaya tidak salah langkah.'
      },
      {
        selector: '[data-tour="shift-details"]',
        tab: 'HOME',
        title: 'Jadwal & Shift Details',
        text: 'Klik kotak jadwal ini untuk cek shift, lantai, piket, sampai jadwal 1 minggu ke depan.'
      },
      {
        selector: '[data-tour="leave"]',
        tab: 'ACTIVITY',
        title: 'Pengajuan Izin',
        text: 'Kalau berhalangan hadir, sakit, cuti, atau perlu pulang awal, ajukan langsung lewat sini.'
      },
      {
        selector: '[data-tour="overtime"]',
        tab: 'ACTIVITY',
        title: 'Pengajuan Lembur',
        text: 'Ada jam kerja tambahan? Ajukan & catat absen lembur kamu di menu ini.'
      }
    ];
    if (isLuckyCatServer) {
      base.push({
        selector: '[data-tour="floor-plan"]',
        tab: 'HOME',
        title: staff?.is_captain ? 'Atur Station & Denah' : 'Denah & Station',
        text: staff?.is_captain
          ? 'Atur pembagian station & meja tim Server di sini, lalu ajukan ke Management.'
          : 'Lihat station dan meja tanggung jawab kamu hari ini di sini.'
      });
    }
    if (staff?.is_captain) {
      base.push({
        selector: '[data-tour="roster"]',
        tab: 'HOME',
        title: 'Roster & Tukar Shift',
        text: 'Susun jadwal mingguan tim dan langsung pilih station tiap Server dari sini.'
      });
    }
    base.push(
      {
        selector: '[data-tour="toilet-qr"]',
        tab: 'HOME',
        title: 'QR Checklist',
        text: 'Habis cek atau bersihin area, langsung scan QR lewat sini buat laporan.'
      },
      {
        selector: '[data-tour="lapor-integritas"]',
        tab: 'HOME',
        title: 'Lapor! (Rahasia & +Poin)',
        text: 'Lihat titip absen, pelanggaran SOP, atau kecurangan? Laporkan secara rahasia di sini — identitas terlindungi dan laporan valid berhadiah +Poin!'
      },
      {
        selector: '[data-tour="points"]',
        tab: 'ACTIVITY',
        title: 'Poin & Performa',
        text: 'Pantau poin plus/minus dan disiplin kamu di sini. Jangan sampai kena minus!'
      }
    );
    return base;
  }, [staff?.is_captain, isLuckyCatServer]);

  const activeSteps = useMemo(() => {
    if (!isOpen || typeof document === 'undefined') return [];
    if (onSwitchTab) return candidateSteps;
    return candidateSteps.filter((st) => Boolean(document.querySelector(st.selector)));
  }, [isOpen, candidateSteps, onSwitchTab]);

  const currentStep = stepIdx >= 0 ? (activeSteps[stepIdx] || null) : null;

  const measureCurrent = useCallback(() => {
    if (!currentStep) {
      setRect(null);
      return;
    }
    const el = document.querySelector(currentStep.selector);
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    setViewport({ w: window.innerWidth, h: window.innerHeight });
    setRect({
      top: Math.max(4, r.top - 6),
      left: Math.max(4, r.left - 6),
      width: Math.min(window.innerWidth - 8, r.width + 12),
      height: r.height + 12
    });
  }, [currentStep]);

  useEffect(() => {
    if (!isOpen) {
      setStepIdx(-1);
      setRect(null);
      return;
    }
    if (activeSteps.length === 0) {
      if (staff?.id) markStaffSeenOnboarding(staff.id);
      if (onFinish) onFinish();
    }
  }, [isOpen, activeSteps.length, staff?.id, onFinish]);

  useEffect(() => {
    if (!isOpen || !currentStep) return;
    if (onSwitchTab && currentStep.tab) {
      onSwitchTab(currentStep.tab);
    }
    const focusTimer = setTimeout(() => {
      const el = document.querySelector(currentStep.selector);
      if (!el) return;
      try {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch {}
    }, 100);
    const t = setTimeout(measureCurrent, 360);
    const onResizeOrScroll = () => measureCurrent();
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      clearTimeout(focusTimer);
      clearTimeout(t);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [isOpen, currentStep, measureCurrent, onSwitchTab]);

  if (!isOpen) return null;

  const isWelcome = stepIdx === -1;
  const finishTour = () => {
    if (staff?.id) markStaffSeenOnboarding(staff.id);
    if (onFinish) onFinish();
  };

  if (isWelcome) {
    return (
      <div className="fixed inset-0 z-[9990] bg-[#090d16]/85 flex items-center justify-center p-4" onClick={(e) => e.stopPropagation()}>
        <div className="bg-[#161b24] border border-amber-400/40 text-white rounded-3xl w-full max-w-sm p-5 shadow-2xl space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-amber-400/20 text-amber-400 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-white leading-tight">
                Selamat Datang di Staff Portal 👋
              </h3>
              <p className="text-[11px] font-bold text-amber-300">
                JP Karaoke &amp; LuckyCat Billiard
              </p>
            </div>
          </div>

          <div className="space-y-2.5 text-xs text-slate-200 leading-relaxed">
            <p>
              Semua keperluan kerjamu kini diatur dari sini — mulai dari <strong>shift, izin, cuti, lembur, station, poin,</strong> sampai <strong>laporan integritas</strong>.
            </p>
            <div className="rounded-2xl bg-amber-500/10 border border-amber-400/30 p-3 text-amber-100">
              <strong>Penting:</strong> Staff Portal sudah menjadi <strong>acuan utama perhitungan penggajian</strong>. Management tidak lagi memakai data fingerprint kecuali aplikasi sedang gangguan. Pastikan setiap absensi, pengajuan, dan data yang kamu kirim selalu <strong>benar &amp; akurat</strong> ya!
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={finishTour}
              className="text-[11px] font-bold text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Lewati</span>
            </button>

            <button
              type="button"
              onClick={() => setStepIdx(0)}
              className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Mulai Panduan</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!currentStep) return null;

  const isLast = stepIdx >= activeSteps.length - 1;

  const handleNext = () => {
    if (isLast) {
      finishTour();
    } else {
      setStepIdx((i) => i + 1);
    }
  };

  const pad = 12;
  const cardW = Math.min(340, viewport.w - pad * 2);
  const targetCenterY = rect ? rect.top + rect.height / 2 : viewport.h / 2;
  const showAbove = targetCenterY > viewport.h * 0.54;
  const cardLeft = rect
    ? Math.max(pad, Math.min(viewport.w - cardW - pad, rect.left + rect.width / 2 - cardW / 2))
    : Math.max(pad, (viewport.w - cardW) / 2);

  const cardStyle = rect
    ? showAbove
      ? {
          left: `${cardLeft}px`,
          bottom: `${Math.max(12, viewport.h - rect.top + 14)}px`,
          width: `${cardW}px`
        }
      : {
          left: `${cardLeft}px`,
          top: `${Math.min(viewport.h - 190, rect.top + rect.height + 14)}px`,
          width: `${cardW}px`
        }
    : {
        left: `${cardLeft}px`,
        top: '50%',
        transform: 'translateY(-50%)',
        width: `${cardW}px`
      };

  return (
    <div className="fixed inset-0 z-[9990]" onClick={(e) => e.stopPropagation()}>
      <div className="absolute inset-0" style={{ pointerEvents: 'auto' }} />

      {rect ? (
        <div
          className="fixed rounded-2xl border-2 border-amber-400 pointer-events-none transition-all duration-300"
          style={{
            top: `${rect.top}px`,
            left: `${rect.left}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
            boxShadow: '0 0 0 9999px rgba(9, 13, 22, 0.78)'
          }}
        />
      ) : (
        <div className="fixed inset-0 bg-[#090d16]/80 pointer-events-none" />
      )}

      <div
        className="fixed z-[9995] bg-[#161b24] border border-slate-700 text-white rounded-2xl p-4 shadow-2xl transition-all duration-300"
        style={cardStyle}
      >
        <div className="flex items-start justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-sm font-black text-white">{currentStep.title}</span>
          </div>
          <span className="text-[10.5px] font-bold text-slate-400 bg-slate-800 px-2 py-0.5 rounded-full shrink-0">
            {stepIdx + 1}/{activeSteps.length}
          </span>
        </div>

        <p className="text-xs text-slate-200 leading-relaxed mb-3.5">
          {currentStep.text}
        </p>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={finishTour}
            className="text-[11px] font-bold text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Lewati</span>
          </button>

          <button
            type="button"
            onClick={handleNext}
            className="px-4 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black inline-flex items-center gap-1 cursor-pointer"
          >
            <span>{isLast ? 'Selesai' : 'Lanjut'}</span>
            {isLast ? <Check className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    </div>
  );
}
