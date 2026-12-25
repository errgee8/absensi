import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Sparkles, X, ChevronLeft, ChevronRight, Check } from 'lucide-react';

export const ONBOARDING_STORAGE_VERSION = 'v2';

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
  const [targetRect, setTargetRect] = useState(null);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? window.innerHeight : 844
  }));
  const rafRef = useRef(null);
  const retryRef = useRef(null);

  const steps = useMemo(() => {
    const list = [
      {
        selector: '[data-tour="absen"]',
        tab: 'HOME',
        title: 'Absen Masuk & Pulang',
        text: 'Absen masuk & pulang di sini. Setelah absen masuk, tombol Istirahat & Pulang otomatis muncul.'
      },
      {
        selector: '[data-tour="shift-details"]',
        tab: 'HOME',
        title: 'Jadwal & Shift Details',
        text: 'Klik kotak ini untuk cek shift besok, lusa, 1 minggu ke depan, atau tanggal tertentu.'
      },
      {
        selector: '[data-tour="toilet-qr"]',
        tab: 'HOME',
        title: 'Cek Restroom (Scan QR)',
        text: 'Habis cek atau bersihin area toilet, langsung scan QR lewat sini untuk laporan.'
      }
    ];

    if (staff?.is_captain) {
      list.push({
        selector: '[data-tour="roster"]',
        tab: 'HOME',
        title: 'Roster & Tukar Shift',
        text: 'Susun jadwal mingguan tim dan langsung atur station tiap Server dari menu ini.'
      });
    }

    if (isLuckyCatServer) {
      list.push({
        selector: '[data-tour="floor-plan"]',
        tab: 'HOME',
        title: staff?.is_captain ? 'Atur Station & Denah' : 'Denah & Station Saya',
        text: staff?.is_captain
          ? 'Atur pembagian station & meja tim Server lalu ajukan ke Management di sini.'
          : 'Lihat posisi station dan area meja tanggung jawab kamu hari ini di sini.'
      });
    }

    list.push(
      {
        selector: '[data-tour="lapor-integritas"]',
        tab: 'HOME',
        title: 'Lapor! (Rahasia & +Poin)',
        text: 'Lihat titip absen atau pelanggaran SOP? Laporkan secara rahasia — identitas aman dan laporan valid berhadiah +Poin.'
      },
      {
        selector: '[data-tour="points"]',
        tab: 'ACTIVITY',
        title: 'Ringkasan Aktivitas Bulan Ini',
        text: '• Poin: total poin plus/minus disiplin.\n• Telat: jumlah keterlambatan.\n• Hadir: total hari kerja.\n• Lembur: jumlah sesi lembur.\n• Alpha: hari tanpa keterangan.\n• Izin & Sakit: total hari izin/sakit.\n\nKetuk masing-masing kotak untuk melihat detail lengkapnya.'
      },
      {
        selector: '[data-tour="leave"]',
        tab: 'ACTIVITY',
        title: 'Pengajuan Izin',
        text: 'Kalau berhalangan hadir, sakit, cuti, atau izin pulang awal, ajukan langsung lewat sini.'
      },
      {
        selector: '[data-tour="overtime"]',
        tab: 'ACTIVITY',
        title: 'Pengajuan Lembur',
        text: 'Ada jam kerja tambahan? Mulai/selesai dan ajukan lembur kamu lewat menu ini.'
      },
      {
        selector: '[data-tour="biodata"]',
        tab: 'PROFILE',
        title: 'Wajib: Lengkapi Data Diri',
        text: 'Klik Edit untuk melengkapi No. WhatsApp, No. KTP, Foto KTP, No Wa Darurat, hubungan dengan kontak darurat, dan rekening payroll kamu.'
      },
      {
        selector: '[data-tour="sop"]',
        tab: 'PROFILE',
        title: 'Wajib: SOP & Rules',
        text: 'Baca SOP divisi & tata tertib kerja (HP, grooming, 3S, aksesoris, sanksi) agar tidak salah langkah.'
      }
    );

    if (typeof document !== 'undefined' && !onSwitchTab) {
      return list.filter((s) => Boolean(document.querySelector(s.selector)));
    }
    return list;
  }, [staff?.is_captain, isLuckyCatServer, onSwitchTab]);

  const currentStep = stepIdx >= 0 ? steps[stepIdx] || null : null;

  const measureElement = useCallback((el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return null;
    const pad = 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    setViewport({ w: vw, h: vh });
    return {
      top: Math.max(4, r.top - pad),
      left: Math.max(4, r.left - pad),
      width: Math.min(vw - 8, r.width + pad * 2),
      height: Math.min(vh - 8, r.height + pad * 2)
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setStepIdx(-1);
      setTargetRect(null);
      if (retryRef.current) clearTimeout(retryRef.current);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !currentStep) return undefined;
    let cancelled = false;
    let attempts = 0;

    if (onSwitchTab && currentStep.tab) {
      onSwitchTab(currentStep.tab);
    }

    const locate = () => {
      if (cancelled) return;
      const el = document.querySelector(currentStep.selector);
      if (!el) {
        attempts += 1;
        if (attempts < 18) {
          retryRef.current = setTimeout(locate, 80);
        } else {
          setTargetRect(null);
        }
        return;
      }
      try {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch {}
      setTimeout(() => {
        if (cancelled) return;
        const m = measureElement(el);
        if (m) setTargetRect(m);
      }, 260);
      setTimeout(() => {
        if (cancelled) return;
        const m = measureElement(el);
        if (m) setTargetRect(m);
      }, 520);
    };

    retryRef.current = setTimeout(locate, 80);

    const handleSync = () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        const el = document.querySelector(currentStep.selector);
        const m = measureElement(el);
        if (m) setTargetRect(m);
      });
    };

    window.addEventListener('resize', handleSync);
    window.addEventListener('scroll', handleSync, true);
    return () => {
      cancelled = true;
      if (retryRef.current) clearTimeout(retryRef.current);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      window.removeEventListener('resize', handleSync);
      window.removeEventListener('scroll', handleSync, true);
    };
  }, [isOpen, currentStep, onSwitchTab, measureElement]);

  if (!isOpen) return null;

  const finishTour = () => {
    if (staff?.id) markStaffSeenOnboarding(staff.id);
    if (onSwitchTab) onSwitchTab('HOME');
    if (onFinish) onFinish();
  };

  if (stepIdx === -1) {
    return (
      <div
        className="sp-tour-root fixed inset-0 z-[9990] flex items-center justify-center p-4"
        style={{ backgroundColor: 'rgba(0, 0, 0, 0.82)', backdropFilter: 'blur(3px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="sp-tour-card rounded-[22px] w-full max-w-sm p-5 shadow-2xl space-y-4"
          style={{ backgroundColor: '#1E1E1E', border: '1px solid rgba(212, 175, 55, 0.45)', color: '#F6F5F2' }}
        >
          <div className="flex items-center gap-3">
            <span
              className="w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0"
              style={{ backgroundColor: '#30291A', color: '#D4AF37' }}
            >
              <Sparkles className="w-5 h-5" />
            </span>
            <div>
              <h3 className="text-[16px] font-bold leading-tight" style={{ color: '#F6F5F2' }}>
                Selamat Datang di Staff Portal
              </h3>
              <p className="text-[11px] font-medium mt-0.5" style={{ color: '#D4AF37' }}>
                Panduan singkat ({steps.length} langkah)
              </p>
            </div>
          </div>

          <p className="text-[12.5px] leading-relaxed" style={{ color: '#D7D3C9' }}>
            Semua keperluan kerja kamu (absensi, shift, izin, cuti, lembur, station, poin, dan aduan) diatur di sini.
            Staff Portal adalah acuan utama perhitungan penggajian, jadi pastikan seluruh data kamu selalu benar dan akurat.
          </p>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={finishTour}
              className="flex-1 py-2.5 rounded-[12px] text-[13px] font-semibold cursor-pointer"
              style={{ backgroundColor: '#292929', color: '#D7D3C9' }}
            >
              Lewati
            </button>
            <button
              type="button"
              onClick={() => setStepIdx(0)}
              className="flex-1 py-2.5 rounded-[12px] text-[13px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
              style={{ backgroundColor: '#D4AF37', color: '#121212' }}
            >
              <span>Mulai Tur</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isLast = stepIdx >= steps.length - 1;
  const cardWidth = Math.min(340, viewport.w - 24);
  const estimatedCardH = 185;
  let tooltipTop = viewport.h / 2 - estimatedCardH / 2;
  let tooltipLeft = (viewport.w - cardWidth) / 2;

  if (targetRect) {
    const spaceBelow = viewport.h - (targetRect.top + targetRect.height) - 96;
    const spaceAbove = targetRect.top - 16;
    if (spaceBelow >= estimatedCardH || spaceBelow >= spaceAbove) {
      tooltipTop = Math.min(viewport.h - estimatedCardH - 16, targetRect.top + targetRect.height + 14);
    } else {
      tooltipTop = Math.max(12, targetRect.top - estimatedCardH - 14);
    }
    const centerX = targetRect.left + targetRect.width / 2;
    tooltipLeft = Math.max(12, Math.min(viewport.w - cardWidth - 12, centerX - cardWidth / 2));
  }

  return (
    <div
      className="sp-tour-root fixed inset-0 z-[9990] pointer-events-auto"
      style={{ backgroundColor: 'transparent' }}
      onClick={(e) => e.stopPropagation()}
    >
      <svg
        className="fixed inset-0 w-full h-full pointer-events-none"
        width={viewport.w}
        height={viewport.h}
        style={{ backgroundColor: 'transparent' }}
      >
        <defs>
          <mask id="sp-tour-mask">
            <rect x="0" y="0" width={viewport.w} height={viewport.h} fill="white" />
            {targetRect && (
              <rect
                x={targetRect.left}
                y={targetRect.top}
                width={targetRect.width}
                height={targetRect.height}
                rx="14"
                ry="14"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width={viewport.w}
          height={viewport.h}
          fill="rgba(0, 0, 0, 0.78)"
          mask="url(#sp-tour-mask)"
        />
      </svg>

      {targetRect && (
        <div
          className="sp-tour-ring fixed pointer-events-none rounded-[14px] transition-all duration-200"
          style={{
            backgroundColor: 'transparent',
            top: targetRect.top,
            left: targetRect.left,
            width: targetRect.width,
            height: targetRect.height,
            border: '2px solid #D4AF37',
            boxShadow: '0 0 0 4px rgba(212, 175, 55, 0.22), 0 0 24px rgba(212, 175, 55, 0.35)'
          }}
        />
      )}

      <div
        className="sp-tour-card fixed rounded-[18px] p-4 shadow-2xl space-y-3 transition-all duration-200"
        style={{
          top: tooltipTop,
          left: tooltipLeft,
          width: cardWidth,
          backgroundColor: '#1E1E1E',
          border: '1px solid rgba(212, 175, 55, 0.45)',
          color: '#F6F5F2'
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 shrink-0" style={{ color: '#D4AF37' }} />
            <h4 className="text-[14px] font-bold truncate" style={{ color: '#F6F5F2' }}>
              {currentStep?.title}
            </h4>
          </div>
          <span
            className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0"
            style={{ backgroundColor: '#2C2922', color: '#D4AF37' }}
          >
            {stepIdx + 1}/{steps.length}
          </span>
        </div>

        <p className="text-[12px] leading-relaxed whitespace-pre-line" style={{ color: '#D7D3C9' }}>
          {currentStep?.text}
        </p>

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={finishTour}
            className="inline-flex items-center gap-1 text-[11.5px] font-semibold cursor-pointer px-1 py-1"
            style={{ color: '#A9A7A0' }}
          >
            <X className="w-3.5 h-3.5" />
            <span>Lewati</span>
          </button>

          <div className="flex items-center gap-1.5">
            {stepIdx > 0 && (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                className="px-2.5 py-2 rounded-[10px] text-[12px] font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                style={{ backgroundColor: '#292929', color: '#D7D3C9' }}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Balik</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => (isLast ? finishTour() : setStepIdx((i) => i + 1))}
              className="px-3.5 py-2 rounded-[10px] text-[12px] font-bold inline-flex items-center gap-1 cursor-pointer"
              style={{ backgroundColor: '#D4AF37', color: '#121212' }}
            >
              <span>{isLast ? 'Selesai' : 'Lanjut'}</span>
              {isLast ? <Check className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
