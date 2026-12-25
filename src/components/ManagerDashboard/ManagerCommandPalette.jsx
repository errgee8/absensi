import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Search, ArrowRight, X } from 'lucide-react';

export default function ManagerCommandPalette({ isOpen, onClose, items = [] }) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const hay = `${item.label} ${item.group || ''} ${item.keywords || ''}`.toLowerCase();
      return q.split(/\s+/).every((part) => hay.includes(part));
    });
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        const chosen = filtered[activeIndex];
        onClose();
        chosen.action?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, filtered, activeIndex, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cari fitur Manager Dashboard"
      onClick={onClose}
      className="fixed inset-0 z-[100] flex items-start justify-center pt-[12vh] px-4 bg-black/60 backdrop-blur-sm animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--rz-surface)',
          border: '1px solid var(--rz-border-subtle)',
          borderRadius: '22px',
          boxShadow: 'var(--rz-shadow-raised)',
          color: 'var(--rz-ink)',
          fontFamily: 'var(--rz-font-sans)'
        }}
        className="w-full max-w-lg overflow-hidden"
      >
        <div
          className="flex items-center gap-2.5 px-4 py-3.5"
          style={{ borderBottom: '1px solid var(--rz-border-subtle)' }}
        >
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--rz-brand)' }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari menu, tab, atau fitur (mis. roster, izin, kuis, QR)..."
            style={{ background: 'transparent', color: 'var(--rz-ink)', border: 0 }}
            className="flex-1 text-sm font-medium focus:outline-none placeholder:opacity-55"
          />
          <button
            type="button"
            onClick={onClose}
            style={{ color: 'var(--rz-ink-muted)', background: 'var(--rz-surface-muted)' }}
            className="p-1.5 rounded-lg cursor-pointer hover:opacity-80"
            aria-label="Tutup pencarian"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs font-medium" style={{ color: 'var(--rz-ink-muted)' }}>
              Tidak ditemukan fitur yang cocok untuk “{query}”.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const isAct = idx === activeIndex;
              const prevGroup = idx > 0 ? filtered[idx - 1].group : null;
              const showGroup = !query.trim() && item.group && item.group !== prevGroup;
              return (
                <React.Fragment key={item.id}>
                  {showGroup && (
                    <div
                      className="px-3 pt-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider"
                      style={{ color: 'var(--rz-ink-muted)' }}
                    >
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      onClose();
                      item.action?.();
                    }}
                    style={
                      isAct
                        ? { background: 'var(--rz-soft)', color: 'var(--rz-soft-fg)' }
                        : { background: 'transparent', color: 'var(--rz-ink)' }
                    }
                    className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        style={
                          isAct
                            ? { background: 'var(--rz-rail-brand-bg)', color: '#ffffff' }
                            : { background: 'var(--rz-surface-muted)', color: 'var(--rz-ink-muted)' }
                        }
                        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                      >
                        {Icon && <Icon className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold truncate">{item.label}</div>
                        <div className="text-[10.5px] font-mono opacity-65 truncate">
                          {item.group}
                          {item.hint ? ` · ${item.hint}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {item.badge > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#e5534b] text-white">
                          {item.badge}
                        </span>
                      )}
                      <ArrowRight className="w-3.5 h-3.5 opacity-55" />
                    </div>
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div
          className="px-4 py-2 flex items-center justify-between text-[10.5px] font-mono"
          style={{
            borderTop: '1px solid var(--rz-border-subtle)',
            background: 'var(--rz-surface-muted)',
            color: 'var(--rz-ink-muted)'
          }}
        >
          <span>↑↓ pilih · Enter buka · Esc tutup</span>
          <span>Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
