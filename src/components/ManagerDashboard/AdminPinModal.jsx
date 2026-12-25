import React, { useState, useEffect } from 'react';
import { Lock, X, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { verifyAdminPin } from '../../utils/api';
import '../../styles/portalTheme.css';

function getStoredTheme() {
  if (typeof window === 'undefined') return 'dark';
  return window.localStorage.getItem('rz_manager_theme') || 'dark';
}

export default function AdminPinModal({ isOpen, onClose, onSuccess }) {
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const theme = getStoredTheme();

  useEffect(() => {
    if (isOpen) {
      setPin('');
      setShowPin(false);
      setError(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!pin) return;
    setLoading(true);
    setError(null);

    try {
      const authData = await verifyAdminPin(pin);
      const enteredPin = pin;
      setPin('');
      onSuccess({ ...authData, pin: enteredPin });
    } catch {
      setError('PIN Manager / Assistant Manager salah. Akses ditolak.');
      setPin('');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Akses Manajer"
      data-theme={theme}
      onClick={onClose}
      className="sp-nb sp-loader-root fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[348px] rounded-[26px] p-6 shadow-2xl"
        style={{
          background: 'var(--sp-surface)',
          border: '1px solid var(--sp-border)',
          color: 'var(--sp-ink)',
          fontFamily: 'var(--sp-font-sans)'
        }}
      >
        <div
          className="flex items-center justify-between mb-5 pb-3.5"
          style={{ borderBottom: '1px solid var(--sp-border)' }}
        >
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-[14px] flex items-center justify-center shrink-0"
              style={{ background: 'var(--sp-soft)', color: 'var(--sp-accent)' }}
            >
              <Lock className="w-4 h-4 stroke-[2.2]" />
            </div>
            <div>
              <h3 className="text-[15.5px] font-bold tracking-[-0.02em]" style={{ color: 'var(--sp-ink)' }}>
                Akses Manajer
              </h3>
              <p className="text-[11.5px]" style={{ color: 'var(--sp-muted)' }}>
                Manager &amp; Assistant Manager
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition hover:opacity-80"
            style={{ background: 'var(--sp-surface-muted)', border: '1px solid var(--sp-border)', color: 'var(--sp-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-xs font-semibold block mb-2" style={{ color: 'var(--sp-ink)' }}>
              Masukkan PIN Anda
            </label>
            <div className="relative">
              <input
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={8}
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="••••"
                autoFocus
                className="w-full rounded-[14px] px-4 py-3 pr-11 text-center text-2xl font-mono tracking-[0.28em] font-semibold focus:outline-none transition"
                style={{
                  background: 'var(--sp-surface-muted)',
                  border: '1px solid var(--sp-border)',
                  color: 'var(--sp-ink)'
                }}
              />
              <button
                type="button"
                onClick={() => setShowPin((v) => !v)}
                aria-label={showPin ? 'Sembunyikan PIN' : 'Lihat PIN'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition hover:opacity-80"
                style={{ color: 'var(--sp-muted)', background: 'transparent', border: 'none' }}
              >
                {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              className="p-2.5 rounded-[12px] text-xs flex items-center gap-2 font-semibold"
              style={{
                background: 'rgba(225, 29, 72, 0.14)',
                border: '1px solid rgba(225, 29, 72, 0.35)',
                color: theme === 'light' ? '#be123c' : '#fda4af'
              }}
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-[14px] text-xs font-semibold cursor-pointer transition hover:opacity-85"
              style={{
                background: 'var(--sp-surface-muted)',
                border: '1px solid var(--sp-border)',
                color: 'var(--sp-ink)'
              }}
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={loading || !pin}
              className="flex-1 py-2.5 rounded-[14px] text-xs font-semibold text-white cursor-pointer disabled:opacity-50 transition hover:opacity-95"
              style={{
                background: 'linear-gradient(135deg, #4f739e 0%, #2c4a70 100%)',
                boxShadow: '0 8px 20px rgba(79, 115, 158, 0.32)'
              }}
            >
              {loading ? 'Memeriksa…' : 'Buka Dashboard'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
