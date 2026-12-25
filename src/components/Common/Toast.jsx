import React, { useState, useEffect } from 'react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';

export function showToast(message, type = 'info', duration = 3500) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('app-toast', {
        detail: {
          id: `${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          message,
          type,
          duration
        }
      })
    );
  }
}

export default function ToastContainer() {
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    const handleToastEvent = (e) => {
      const newToast = e.detail;
      if (!newToast || !newToast.message) return;

      setToasts((prev) => [...prev.slice(-3), newToast]);

      if (newToast.duration && newToast.duration > 0) {
        setTimeout(() => {
          removeToast(newToast.id);
        }, newToast.duration);
      }
    };

    window.addEventListener('app-toast', handleToastEvent);
    return () => window.removeEventListener('app-toast', handleToastEvent);
  }, []);

  const removeToast = (id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-4 right-4 z-[9999] flex flex-col items-end gap-2 max-w-sm w-full pointer-events-none px-3 sm:px-0">
      {toasts.map((toast) => {
        const isSuccess = toast.type === 'success';
        const isError = toast.type === 'error';
        const isWarning = toast.type === 'warning';

        return (
          <div
            key={toast.id}
            role="status"
            style={{
              fontFamily: '"Figtree", "Plus Jakarta Sans", -apple-system, sans-serif',
              boxShadow: '0 14px 34px -12px rgba(0,0,0,0.65), 0 2px 8px rgba(0,0,0,0.35)'
            }}
            className={`pointer-events-auto inline-flex items-center gap-2.5 pl-3.5 pr-2.5 py-2.5 rounded-full border backdrop-blur-md transition-all duration-200 animate-in slide-in-from-top-2 fade-in max-w-full ${
              isSuccess
                ? 'bg-[#13261d]/95 border-[#3fb950]/45 text-[#e4f9eb]'
                : isError
                ? 'bg-[#2c1715]/95 border-[#e57a62]/50 text-[#fde8e4]'
                : isWarning
                ? 'bg-[#2b2214]/95 border-[#e39452]/50 text-[#fae9d4]'
                : 'bg-[#14223a]/95 border-[#6ea3ff]/45 text-[#dce9fb]'
            }`}
          >
            <div className="shrink-0">
              {isSuccess && <CheckCircle2 className="w-4 h-4 text-[#6ee7a0] stroke-[2.2]" />}
              {isError && <AlertCircle className="w-4 h-4 text-[#f3a194] stroke-[2.2]" />}
              {isWarning && <AlertTriangle className="w-4 h-4 text-[#f0b27d] stroke-[2.2]" />}
              {!isSuccess && !isError && !isWarning && <Info className="w-4 h-4 text-[#7fa7d6] stroke-[2.2]" />}
            </div>

            <p className="text-[12.5px] font-semibold leading-snug whitespace-pre-line min-w-0">
              {toast.message}
            </p>

            <button
              type="button"
              onClick={() => removeToast(toast.id)}
              className="shrink-0 w-6 h-6 rounded-full flex items-center justify-center opacity-70 hover:opacity-100 hover:bg-white/10 transition cursor-pointer"
              title="Tutup"
              aria-label="Tutup notifikasi"
            >
              <X className="w-3.5 h-3.5 stroke-[2.2]" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
