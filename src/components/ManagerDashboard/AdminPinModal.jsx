import React, { useState, useEffect } from 'react';
import { Lock, X, AlertCircle } from 'lucide-react';
import { verifyAdminPin } from '../../utils/api';

export default function AdminPinModal({ isOpen, onClose, onSuccess }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setPin('');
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
    } catch (err) {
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
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#18181B]/45 backdrop-blur-sm animate-fade-in"
    >
      <div className="bg-white border border-[#E7E5DE] rounded-3xl max-w-xs w-full overflow-hidden shadow-2xl p-5 text-[#18181B]">
        <div className="flex items-center justify-between mb-4 pb-3 border-b border-[#EFECE4]">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#FAF9F6] border border-[#E7E5DE] text-[#18181B] flex items-center justify-center">
              <Lock className="w-4 h-4 stroke-[2.2]" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#18181B]">Akses Manajer</h3>
              <p className="text-[11px] text-[#6B6B64] font-medium">Manager &amp; Assistant Manager</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-[#71716A] hover:text-[#18181B] hover:bg-[#F4F2EC] transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-xs text-[#18181B] font-semibold block mb-2">
              Masukkan PIN Anda
            </label>
            <input
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={8}
              value={pin}
              onChange={(e) => {
                setPin(e.target.value);
                if (error) setError(null);
              }}
              placeholder="••••"
              className="w-full bg-[#FAF9F6] border border-[#DFDDD4] rounded-xl px-3 py-2.5 text-center text-2xl font-mono tracking-widest text-[#18181B] font-bold focus:outline-none focus:border-[#18181B]"
              autoFocus
            />
          </div>

          {error && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center space-x-1.5 font-semibold">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex space-x-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 bg-[#FAF9F6] hover:bg-[#F0EEE8] border border-[#E7E5DE] text-[#52524B] rounded-xl text-xs font-semibold transition cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={loading || !pin}
              className="flex-1 py-2.5 bg-[#18181B] hover:bg-[#27272A] text-white rounded-xl text-xs font-semibold shadow-sm disabled:opacity-50 transition cursor-pointer"
            >
              {loading ? 'Memeriksa...' : 'Buka Dashboard'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
