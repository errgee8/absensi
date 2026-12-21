import React from 'react';

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

export default function TimeInput24({
  value = '',
  onChange,
  required = false,
  disabled = false,
  className = '',
  id,
  name,
  allowEmpty = true
}) {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  const hh = match ? String(Math.min(23, Math.max(0, parseInt(match[1], 10)))).padStart(2, '0') : '';
  const mm = match ? String(Math.min(59, Math.max(0, parseInt(match[2], 10)))).padStart(2, '0') : '';

  const emit = (nextH, nextM) => {
    if (!onChange) return;
    if (!nextH && !nextM) {
      onChange({ target: { value: '' } });
      return;
    }
    const resolvedH = nextH || '00';
    const resolvedM = nextM || '00';
    onChange({ target: { value: `${resolvedH}:${resolvedM}` } });
  };

  return (
    <div
      id={id}
      className={`inline-flex items-center gap-0.5 font-mono tabular-nums ${className}`}
    >
      <select
        name={name ? `${name}_hour` : undefined}
        aria-label="Jam (24 jam)"
        value={hh}
        required={required}
        disabled={disabled}
        onChange={(e) => emit(e.target.value, mm)}
        className="bg-transparent text-inherit font-inherit focus:outline-none cursor-pointer pr-0.5 min-w-[2.4rem] text-center"
      >
        {(allowEmpty || !hh) && <option value="" className="text-slate-900 bg-white">--</option>}
        {HOURS.map((h) => (
          <option key={h} value={h} className="text-slate-900 bg-white">
            {h}
          </option>
        ))}
      </select>
      <span className="opacity-70 font-black select-none">:</span>
      <select
        name={name ? `${name}_minute` : undefined}
        aria-label="Menit"
        value={mm}
        required={required}
        disabled={disabled}
        onChange={(e) => emit(hh, e.target.value)}
        className="bg-transparent text-inherit font-inherit focus:outline-none cursor-pointer pl-0.5 min-w-[2.4rem] text-center"
      >
        {(allowEmpty || !mm) && <option value="" className="text-slate-900 bg-white">--</option>}
        {MINUTES.map((m) => (
          <option key={m} value={m} className="text-slate-900 bg-white">
            {m}
          </option>
        ))}
      </select>
    </div>
  );
}
