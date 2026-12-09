import React, { useState, useEffect } from 'react';
import { Lightbulb, X, Send, CheckCircle2, Clock, Award, Lock, UserCheck, Sparkles, History } from 'lucide-react';
import { submitStaffSuggestion, getMyStaffSuggestions } from '../../utils/api';
import { formatWitaDateTime } from '../../utils/time';

const SUGGESTION_CATEGORIES = [
  'Operasional & Alur Kerja',
  'Pelayanan & Pengalaman Tamu',
  'Menu, Bar & Kitchen',
  'Fasilitas & Kebersihan Outlet',
  'Budaya Tim & Kenyamanan Kerja',
  'Lainnya'
];

export default function StaffSuggestionModal({ staff, isOpen, onClose }) {
  const [tab, setTab] = useState('NEW'); // 'NEW' | 'MY'
  const [category, setCategory] = useState(SUGGESTION_CATEGORIES[0]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  const [myList, setMyList] = useState([]);
  const [loadingList, setLoadingList] = useState(false);

  const loadMySuggestions = async () => {
    if (!staff) return;
    setLoadingList(true);
    try {
      const data = await getMyStaffSuggestions(staff.id || staff.uuid);
      setMyList(Array.isArray(data) ? data : []);
    } catch {} finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    if (isOpen && staff && tab === 'MY') loadMySuggestions();
  }, [tab, isOpen, staff]);

  if (!isOpen || !staff) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      setErrorMsg('Judul dan isi saran/ide wajib diisi.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await submitStaffSuggestion({
        staffId: staff.id || staff.uuid,
        category,
        title: title.trim(),
        description: description.trim(),
        isAnonymous
      });
      setTitle('');
      setDescription('');
      setSuccessMsg('Terima kasih! Saran/ide kamu sudah masuk ke Inbox Management.');
      loadMySuggestions();
    } catch (err) {
      setErrorMsg(err.message || 'Gagal mengirim saran/ide.');
    } finally {
      setSubmitting(false);
    }
  };

  const renderStatusBadge = (st) => {
    if (st === 'DIJALANKAN') {
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">
          ✓ Dijalankan
        </span>
      );
    }
    if (st === 'DITINJAU') {
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-500/20 text-blue-300 border border-blue-400/40">
          👀 Sedang Ditinjau
        </span>
      );
    }
    if (st === 'DITOLAK') {
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-700/60 text-slate-300 border border-slate-600">
          Belum Dapat Dijalankan
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500/20 text-amber-300 border border-amber-400/40">
        ⏳ Terkirim
      </span>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-lg bg-[#0f1422] border border-white/15 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-white/[0.08] flex items-center justify-between bg-gradient-to-r from-indigo-950/60 via-[#101522] to-[#101522]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-400/40 text-indigo-300 flex items-center justify-center shrink-0">
              <Lightbulb className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-white">Saran, Masukan &amp; Ide</h3>
              <p className="text-[11px] text-indigo-200/80">
                Ide yang dijalankan Management berhak mendapat <strong className="text-emerald-300">+Poin Plus</strong>!
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Switcher */}
        <div className="px-4 pt-3 flex gap-2">
          <button
            type="button"
            onClick={() => setTab('NEW')}
            className={`flex-1 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center justify-center gap-1.5 ${
              tab === 'NEW'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                : 'bg-white/[0.04] text-slate-400 hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Kirim Ide / Saran</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('MY')}
            className={`flex-1 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center justify-center gap-1.5 ${
              tab === 'MY'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                : 'bg-white/[0.04] text-slate-400 hover:text-white'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Riwayat Ide Saya</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {tab === 'NEW' ? (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                  Kategori Masukan / Ide
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full bg-[#090d16] border border-white/10 rounded-xl px-3 py-2.5 text-xs font-bold text-white focus:outline-none focus:border-indigo-400"
                >
                  {SUGGESTION_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                  Judul Singkat Ide / Saran
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Contoh: Tambah rak gelas dekat station bar Lt. 3"
                  className="w-full bg-[#090d16] border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                  Detail Saran / Masukan
                </label>
                <textarea
                  rows={4}
                  maxLength={1000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Jelaskan masalahnya dan ide solusi menurut kamu..."
                  className="w-full bg-[#090d16] border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400 resize-none"
                />
              </div>

              {/* Privacy Mode Choice: Open vs Anonymous */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setIsAnonymous(false)}
                  className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                    !isAnonymous
                      ? 'bg-indigo-600/20 border-indigo-400 text-white'
                      : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-black">
                    <UserCheck className="w-3.5 h-3.5 text-indigo-300" />
                    <span>Terbuka (Nama)</span>
                  </div>
                  <div className="text-[10px] opacity-80 mt-0.5">Tampil atas nama {staff.name}</div>
                </button>

                <button
                  type="button"
                  onClick={() => setIsAnonymous(true)}
                  className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                    isAnonymous
                      ? 'bg-purple-600/20 border-purple-400 text-white'
                      : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-black">
                    <Lock className="w-3.5 h-3.5 text-purple-300" />
                    <span>Kirim Anonim</span>
                  </div>
                  <div className="text-[10px] opacity-80 mt-0.5">Identitas Anda dirahasiakan</div>
                </button>
              </div>

              {errorMsg && (
                <div className="text-xs font-bold text-rose-300 bg-rose-950/60 border border-rose-500/40 rounded-xl p-3">
                  {errorMsg}
                </div>
              )}

              {successMsg && (
                <div className="text-xs font-bold text-emerald-300 bg-emerald-950/60 border border-emerald-500/40 rounded-xl p-3 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-full bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 disabled:opacity-50 text-white text-xs font-black shadow-lg shadow-indigo-600/30 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>{submitting ? 'Mengirim...' : 'Kirim Saran / Ide'}</span>
              </button>
            </form>
          ) : (
            <div className="space-y-3">
              {loadingList ? (
                <div className="py-10 text-center text-xs text-slate-400">Memuat riwayat saran &amp; ide...</div>
              ) : myList.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  Kamu belum pernah mengirim saran atau ide. Yuk bagikan idemu!
                </div>
              ) : (
                myList.map((item) => (
                  <div key={item.id} className="bg-[#151b2c] border border-white/10 rounded-2xl p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-bold text-indigo-300">{item.category}</span>
                        <h4 className="text-xs font-black text-white mt-0.5">{item.title}</h4>
                      </div>
                      {renderStatusBadge(item.status)}
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">{item.description}</p>
                    <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-white/[0.06]">
                      <span>{item.is_anonymous ? '🔒 Dikirim Anonim' : '👤 Dikirim Terbuka'}</span>
                      <span>{formatWitaDateTime(item.created_at)}</span>
                    </div>
                    {item.reward_points > 0 && (
                      <div className="p-2 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[11px] font-black flex items-center gap-1.5">
                        <Award className="w-4 h-4 shrink-0" />
                        <span>Selamat! Ide dijalankan: +{item.reward_points} Poin Plus</span>
                      </div>
                    )}
                    {item.manager_note && (
                      <div className="p-2 rounded-xl bg-white/[0.04] text-[11px] text-slate-300">
                        <strong className="text-white">Catatan Management:</strong> {item.manager_note}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
