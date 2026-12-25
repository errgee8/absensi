import React, { useState } from 'react';
import { Search, Calendar, RefreshCw, Clock, X, CalendarCheck2, Check } from 'lucide-react';
import { formatWitaDateFull } from '../../utils/time';

export default function FilterBar({
  dateRange,
  setDateRange,
  specificDate,
  setSpecificDate,
  shiftFilter = 'ALL',
  setShiftFilter,
  venue = 'ALL',
  setVenue,
  department = 'ALL',
  setDepartment,
  flagFilter = 'ALL',
  setFlagFilter,
  search,
  setSearch,
  departments = [],
  loading = false,
  onRefresh,
  rightAction = null
}) {
  const [isSpinning, setIsSpinning] = useState(false);
  const [justRefreshed, setJustRefreshed] = useState(false);

  const isActuallyRefreshing = loading || isSpinning;

  const handleRefreshClick = async () => {
    if (!onRefresh || isActuallyRefreshing) return;
    setIsSpinning(true);
    setJustRefreshed(false);
    const minSpinPromise = new Promise((resolve) => setTimeout(resolve, 700));
    try {
      await Promise.all([Promise.resolve(onRefresh()), minSpinPromise]);
      setJustRefreshed(true);
      setTimeout(() => setJustRefreshed(false), 1800);
    } catch (err) {
      console.error('Refresh failed:', err);
    } finally {
      setIsSpinning(false);
    }
  };

  const isCustomDate = dateRange === 'CUSTOM' && specificDate;

  const handlePickDate = (e) => {
    const val = e.target.value;
    if (val) {
      const CLEAN_RESET_DATE = '2026-11-23';
      setSpecificDate(val < CLEAN_RESET_DATE ? CLEAN_RESET_DATE : val);
      setDateRange('CUSTOM');
    } else {
      setSpecificDate('');
      setDateRange('ALL');
    }
  };

  const handleClearDate = () => {
    setSpecificDate('');
    setDateRange('ALL');
  };

  const handlePresetDate = (range) => {
    setSpecificDate('');
    setDateRange(range);
  };

  const presets = [
    { key: 'TODAY', label: 'Hari Ini' },
    { key: 'YESTERDAY', label: 'Kemarin' },
    { key: 'LAST_7_DAYS', label: '7 Hari' },
    { key: 'THIS_MONTH', label: 'Bulan Ini' },
    { key: 'ALL', label: 'Semua' }
  ];

  const fieldStyle = {
    background: 'var(--rz-surface-muted)',
    border: '1px solid var(--rz-border)',
    color: 'var(--rz-ink)',
    borderRadius: '12px'
  };

  return (
    <div
      className="p-4 space-y-3"
      style={{
        background: 'var(--rz-surface)',
        border: '1px solid var(--rz-border-subtle)',
        borderRadius: '22px',
        boxShadow: 'var(--rz-shadow-panel)'
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search
            className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 stroke-[2]"
            style={{ color: 'var(--rz-ink-muted)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama / ID staf..."
            style={fieldStyle}
            className="w-full pl-9 pr-3 py-2 text-xs font-medium focus:outline-none transition"
          />
        </div>

        <select
          value={venue}
          onChange={(e) => setVenue && setVenue(e.target.value)}
          style={fieldStyle}
          className="px-3 py-2 text-xs font-medium cursor-pointer focus:outline-none"
        >
          <option value="ALL">Semua Outlet</option>
          <option value="JP Karaoke">JP Karaoke</option>
          <option value="LuckyCat">LuckyCat</option>
        </select>

        <select
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
          style={fieldStyle}
          className="px-3 py-2 text-xs font-medium cursor-pointer focus:outline-none"
        >
          <option value="ALL">Semua Divisi</option>
          {departments.map((dept) => (
            <option key={dept} value={dept}>
              {dept}
            </option>
          ))}
        </select>

        <select
          value={shiftFilter}
          onChange={(e) => setShiftFilter && setShiftFilter(e.target.value)}
          style={
            shiftFilter !== 'ALL'
              ? {
                  background: 'var(--rz-soft)',
                  border: '1px solid rgba(110,163,255,0.45)',
                  color: 'var(--rz-soft-fg)',
                  borderRadius: '12px'
                }
              : fieldStyle
          }
          className="px-3 py-2 text-xs font-medium cursor-pointer focus:outline-none"
        >
          <option value="ALL">Semua Shift</option>
          <option value="1">Shift 1 (Pagi / Siang)</option>
          <option value="2">Shift 2 (Middle / Malam)</option>
          <option value="3">Shift 3 (Malam / Middle 1)</option>
          <option value="4">Shift 4 (Middle 2)</option>
          <option value="FLEX">Shift Fleksibel (Management)</option>
        </select>

        <select
          value={flagFilter}
          onChange={(e) => setFlagFilter(e.target.value)}
          style={
            flagFilter === 'FLAGS_ONLY'
              ? {
                  background: 'var(--rz-coral-bg)',
                  border: '1px solid rgba(229,122,98,0.45)',
                  color: 'var(--rz-coral-fg)',
                  borderRadius: '12px'
                }
              : fieldStyle
          }
          className="px-3 py-2 text-xs font-medium cursor-pointer focus:outline-none"
        >
          <option value="ALL">Semua Status</option>
          <option value="FLAGS_ONLY">Flag Anomali Saja</option>
          <option value="NORMAL_ONLY">Shift Normal Saja</option>
        </select>

        {rightAction && <div className="shrink-0">{rightAction}</div>}
      </div>

      <div
        className="pt-3 flex flex-wrap items-center justify-between gap-2.5 text-xs"
        style={{ borderTop: '1px solid var(--rz-border-subtle)' }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-wider" style={{ color: 'var(--rz-ink-muted)' }}>
            <Calendar className="w-3.5 h-3.5" style={{ color: 'var(--rz-brand)' }} />
            <span>Audit Tanggal</span>
          </div>

          <input
            type="date"
            min="2026-11-23"
            value={specificDate || ''}
            onChange={handlePickDate}
            title="Pilih tanggal spesifik untuk audit riwayat absensi"
            style={
              isCustomDate
                ? {
                    background: 'var(--rz-rail-brand-bg)',
                    border: '1px solid transparent',
                    color: '#ffffff',
                    borderRadius: '12px'
                  }
                : fieldStyle
            }
            className="px-2.5 py-1 text-xs font-mono font-semibold cursor-pointer focus:outline-none"
          />

          <div className="flex items-center flex-wrap gap-1.5">
            {presets.map((p) => {
              const active = dateRange === p.key && !specificDate;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => handlePresetDate(p.key)}
                  style={
                    active
                      ? {
                          background: 'var(--rz-rail-brand-bg)',
                          color: '#ffffff',
                          border: '1px solid transparent'
                        }
                      : {
                          background: 'var(--rz-surface-muted)',
                          color: 'var(--rz-ink-muted)',
                          border: '1px solid var(--rz-border)'
                        }
                  }
                  className="px-3 py-1 rounded-full text-[11px] font-semibold transition active:scale-95 cursor-pointer hover:opacity-90"
                >
                  {p.label}
                </button>
              );
            })}

            {isCustomDate && (
              <button
                type="button"
                onClick={handleClearDate}
                style={{
                  background: 'var(--rz-coral-bg)',
                  color: 'var(--rz-coral-fg)',
                  border: '1px solid rgba(229,122,98,0.35)'
                }}
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isCustomDate ? (
            <span
              style={{ background: 'var(--rz-soft)', color: 'var(--rz-soft-fg)' }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-mono text-[10.5px] font-semibold"
            >
              <CalendarCheck2 className="w-3.5 h-3.5" />
              <span>{formatWitaDateFull(specificDate)}</span>
            </span>
          ) : dateRange === 'TODAY' ? (
            <span
              style={{ background: 'var(--rz-soft)', color: 'var(--rz-soft-fg)' }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-mono text-[10.5px] font-semibold"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>08:00 – 05:00 WITA</span>
            </span>
          ) : dateRange === 'YESTERDAY' ? (
            <span
              style={{ background: 'var(--rz-surface-muted)', color: 'var(--rz-ink-muted)', border: '1px solid var(--rz-border)' }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-mono text-[10.5px] font-semibold"
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Arsip Kemarin</span>
            </span>
          ) : null}

          {onRefresh && (
            <button
              type="button"
              onClick={handleRefreshClick}
              disabled={isActuallyRefreshing}
              style={
                justRefreshed
                  ? { background: 'var(--rz-ok-bg)', color: 'var(--rz-ok-fg)', border: '1px solid rgba(63,185,80,0.35)' }
                  : { background: 'var(--rz-surface-muted)', color: 'var(--rz-ink)', border: '1px solid var(--rz-border)' }
              }
              className="px-3 py-1 rounded-full font-semibold flex items-center gap-1.5 text-[11px] transition cursor-pointer active:scale-95"
              title="Perbarui riwayat absensi"
            >
              {justRefreshed ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Terkini</span>
                </>
              ) : (
                <>
                  <RefreshCw className={`w-3.5 h-3.5 ${isActuallyRefreshing ? 'animate-spin' : ''}`} />
                  <span>{isActuallyRefreshing ? 'Memuat…' : 'Refresh'}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
