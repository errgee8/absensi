import React, { useState, useEffect, useMemo } from 'react';
import { X, Calendar, Clock, MapPin, ClipboardList, Sparkles, Layers } from 'lucide-react';
import { getMyRoster, getFloorPlanAssignments, isLuckyCatServer } from '../../utils/api';
import { getOperationalDateYMD } from '../../utils/time';
import { shiftYMD, getNodeLabelsText, normalizeFloorKey } from '../../utils/floorPlanConfig';

function getMondayYMD(ymd) {
  const d = new Date(`${ymd}T00:00:00Z`);
  const day = d.getUTCDay();
  const diff = (day === 0 ? -6 : 1) - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

function formatIndoDate(ymd) {
  if (!ymd) return '';
  try {
    const dt = new Date(`${ymd}T12:00:00+08:00`);
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Asia/Makassar'
    }).format(dt);
  } catch {
    return ymd;
  }
}

export default function StaffShiftDetailsModal({ isOpen, onClose, staff }) {
  const todayYmd = useMemo(() => getOperationalDateYMD(), []);
  const [viewMode, setViewMode] = useState('DAY');
  const [selectedDate, setSelectedDate] = useState(todayYmd);
  const [loading, setLoading] = useState(false);
  const [daysMap, setDaysMap] = useState({});
  const [stationsMap, setStationsMap] = useState({});

  const isLCServer = isLuckyCatServer(staff?.venue, staff?.division);

  const next7Dates = useMemo(
    () => Array.from({ length: 7 }, (_, i) => shiftYMD(todayYmd, i)),
    [todayYmd]
  );

  useEffect(() => {
    if (!isOpen || !staff?.id) return;
    let mounted = true;
    setLoading(true);

    const neededWeeks = new Set();
    next7Dates.forEach((d) => neededWeeks.add(getMondayYMD(d)));
    neededWeeks.add(getMondayYMD(selectedDate));
    const weekList = Array.from(neededWeeks).sort();
    const minDate = weekList[0];
    const maxDate = shiftYMD(weekList[weekList.length - 1], 6);

    Promise.all([
      Promise.all(weekList.map((wk) => getMyRoster(staff.id, wk).catch(() => ({ myDays: {} })))),
      isLCServer
        ? getFloorPlanAssignments({ startDate: minDate, endDate: maxDate, includePending: false }).catch(() => [])
        : Promise.resolve([])
    ])
      .then(([weekResults, assigns]) => {
        if (!mounted) return;
        const mergedDays = {};
        weekResults.forEach((res) => {
          Object.assign(mergedDays, res?.myDays || {});
        });
        setDaysMap(mergedDays);

        const stMap = {};
        const myNameLow = String(staff?.name || '').trim().toLowerCase();
        (assigns || []).forEach((a) => {
          if (
            (a.staffId && String(a.staffId) === String(staff.id)) ||
            (a.staffName && String(a.staffName).trim().toLowerCase() === myNameLow)
          ) {
            stMap[a.date] = a;
          }
        });
        setStationsMap(stMap);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [isOpen, staff?.id, staff?.name, isLCServer, selectedDate, next7Dates]);

  if (!isOpen || !staff) return null;

  const renderDetailCard = (dateStr) => {
    const entry = daysMap[dateStr] || null;
    const stAssign = isLCServer ? (stationsMap[dateStr] || null) : null;
    const lbl = String(entry?.label || '').trim();
    const lblLow = lbl.toLowerCase();
    const isOff = !entry ? false : (Boolean(entry.isOff) || lblLow.includes('off') || lblLow.includes('libur'));
    const isAlpha = lblLow.includes('alpha') || lblLow.includes('alpa');
    const isLeave = lblLow.includes('izin') || lblLow.includes('sakit') || lblLow.includes('cuti');
    const floorText = entry?.floor || (stAssign?.floor === 'lt1' ? 'Lt. 1' : stAssign?.floor === 'lt3' ? 'Lt. 3' : '');
    const timeText = entry?.startTime && entry?.endTime ? `${entry.startTime} – ${entry.endTime}` : (entry?.startTime || '');
    const piketText = String(entry?.note || '').trim();
    const tableLabels = stAssign
      ? getNodeLabelsText(normalizeFloorKey(stAssign.floor), stAssign.targets)
      : '';

    const isFigmaDark = typeof document !== 'undefined' && document.body.classList.contains('figma-dark-portal');
    if (isFigmaDark) {
      return (
        <div className="bg-[#1E1E1E] border border-[#292929] rounded-[16px] p-5 relative overflow-hidden space-y-4">
          <svg
            aria-hidden="true"
            className="pointer-events-none select-none absolute right-0 top-0 h-[140px] w-[140px] opacity-85"
            viewBox="0 0 150 152"
            fill="none"
          >
            <circle cx="110" cy="48" r="24" stroke="#D4AF37" strokeOpacity="0.22" strokeWidth="1" />
            <circle cx="110" cy="48" r="46" stroke="#D4AF37" strokeOpacity="0.15" strokeWidth="1" />
            <circle cx="110" cy="48" r="68" stroke="#D4AF37" strokeOpacity="0.09" strokeWidth="1" />
          </svg>
          <div className="relative z-10 flex flex-wrap items-start justify-between gap-2 border-b border-[#292929] pb-3.5">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-[1.35px] text-[#D4AF37]">
                {dateStr === todayYmd ? 'HARI INI' : dateStr === shiftYMD(todayYmd, 1) ? 'BESOK' : dateStr === shiftYMD(todayYmd, 2) ? 'LUSA' : 'DETAIL TANGGAL'}
              </div>
              <div className="text-[19px] font-semibold text-[#F6F5F2] tracking-[-0.4px] mt-0.5">{formatIndoDate(dateStr)}</div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-[#292929] text-[#D7D3C9] text-[10.5px] font-medium">
              {staff.venue} · {staff.division}
            </span>
          </div>

          {!entry ? (
            <div className="relative z-10 py-8 text-center text-xs font-medium text-[#A9A7A0]">
              Belum ada jadwal yang dipublish untuk tanggal ini.
            </div>
          ) : (
            <div className="relative z-10 space-y-3">
              <div className="bg-[#171717] border border-[#292929] rounded-[14px] p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-[1.2px] text-[#D4AF37] mb-1">SHIFT</div>
                  <div className="text-[22px] font-semibold text-[#F6F5F2] leading-tight">
                    {isOff ? 'OFF (Libur)' : lbl || 'Masuk'}
                  </div>
                  {!isOff && timeText && (
                    <div className="text-xs text-[#A9A7A0] mt-1 font-mono">{timeText} WITA</div>
                  )}
                </div>
                <span className={`px-3 py-1 rounded-full text-[11px] font-semibold ${
                  isOff ? 'bg-[#282828] text-[#D9D5CA]' : isAlpha ? 'bg-[#2A1D1D] text-[#FCA5A5]' : isLeave ? 'bg-[#282828] text-[#D4AF37]' : 'bg-[#30291A] text-[#D4AF37]'
                }`}>
                  {isOff ? 'Libur' : isAlpha ? 'Alpha' : isLeave ? 'Izin/Cuti' : 'Terjadwal'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="bg-[#171717] border border-[#292929] rounded-[14px] p-3.5">
                  <div className="text-[10px] font-bold uppercase tracking-[1px] text-[#A9A7A0] flex items-center gap-1 mb-1">
                    <Layers className="w-3 h-3 text-[#D4AF37]" /> Lantai / Lokasi
                  </div>
                  <div className="text-[15px] font-semibold text-[#F6F5F2]">
                    {isOff ? '—' : (floorText || staff.venue || '—')}
                  </div>
                </div>
                <div className="bg-[#171717] border border-[#292929] rounded-[14px] p-3.5">
                  <div className="text-[10px] font-bold uppercase tracking-[1px] text-[#A9A7A0] flex items-center gap-1 mb-1">
                    <Sparkles className="w-3 h-3 text-[#D4AF37]" /> Piket / Tugas
                  </div>
                  <div className="text-[14px] font-semibold text-[#D4AF37]">
                    {piketText || 'Tidak ada piket'}
                  </div>
                </div>
              </div>

              {isLCServer && (
                <div className="bg-[#171717] border border-[#292929] rounded-[14px] p-3.5 space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-[1px] text-[#A9A7A0] flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-[#D4AF37]" /> Station Denah
                  </div>
                  {stAssign ? (
                    <>
                      <span className="inline-block px-2.5 py-1 rounded-[8px] bg-[#30291A] text-[#D4AF37] text-xs font-bold">
                        {stAssign.stationName}{stAssign.note ? ` · ${stAssign.note}` : ''}
                      </span>
                      {tableLabels && (
                        <div className="text-[11.5px] text-[#A9A7A0] leading-snug">
                          Area: <span className="text-[#F6F5F2]">{tableLabels}</span>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="text-xs text-[#A9A7A0]">
                      {isOff ? '—' : 'Belum dipublish Management'}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="bg-white border border-[#E7E5DE] rounded-3xl p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0EFE9] pb-3">
          <div>
            <div className="text-[11px] font-bold text-[#71716A] uppercase tracking-wider">
              {dateStr === todayYmd ? 'Hari Ini' : dateStr === shiftYMD(todayYmd, 1) ? 'Besok' : dateStr === shiftYMD(todayYmd, 2) ? 'Lusa' : 'Jadwal Tanggal'}
            </div>
            <div className="text-base font-black text-[#18181B]">{formatIndoDate(dateStr)}</div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-[#F4F3EE] text-[#52524B] text-[10.5px] font-black">
            {staff.venue} · {staff.division}
          </span>
        </div>

        {!entry ? (
          <div className="py-6 text-center text-xs font-bold text-[#71716A]">
            Belum ada jadwal yang dipublish untuk tanggal ini.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className={`rounded-2xl p-3.5 border ${
              isOff ? 'bg-slate-50 border-slate-200' : isAlpha ? 'bg-rose-50 border-rose-200' : isLeave ? 'bg-sky-50 border-sky-200' : 'bg-emerald-50 border-emerald-200'
            }`}>
              <div className="text-[10px] font-black uppercase tracking-wider text-[#71716A] flex items-center gap-1 mb-1">
                <Clock className="w-3 h-3" /> Shift
              </div>
              <div className={`text-base font-black ${
                isOff ? 'text-slate-700' : isAlpha ? 'text-rose-800' : isLeave ? 'text-sky-800' : 'text-emerald-900'
              }`}>
                {isOff ? 'OFF (Libur)' : lbl || 'Masuk'}
              </div>
              {!isOff && timeText && (
                <div className="text-xs font-bold text-[#52524B] mt-0.5">{timeText} WITA</div>
              )}
            </div>

            <div className="rounded-2xl p-3.5 border border-[#E7E5DE] bg-[#FAF9F6]">
              <div className="text-[10px] font-black uppercase tracking-wider text-[#71716A] flex items-center gap-1 mb-1">
                <Layers className="w-3 h-3" /> Lantai / Lokasi
              </div>
              <div className="text-base font-black text-[#18181B]">
                {isOff ? '—' : (floorText || staff.venue || '—')}
              </div>
            </div>

            <div className="rounded-2xl p-3.5 border border-amber-200 bg-amber-50/70">
              <div className="text-[10px] font-black uppercase tracking-wider text-amber-800 flex items-center gap-1 mb-1">
                <Sparkles className="w-3 h-3" /> Piket / Tugas
              </div>
              <div className="text-sm font-black text-amber-950">
                {piketText || 'Tidak ada piket'}
              </div>
            </div>

            {isLCServer && (
              <div className="rounded-2xl p-3.5 border border-[#E7E5DE] bg-[#FAF9F6]">
                <div className="text-[10px] font-black uppercase tracking-wider text-[#71716A] flex items-center gap-1 mb-1">
                  <MapPin className="w-3 h-3" /> Station Denah
                </div>
                {stAssign ? (
                  <div>
                    <span
                      className="inline-block px-2 py-0.5 rounded-md text-xs font-black text-slate-950"
                      style={{ background: stAssign.color || '#D4AF37' }}
                    >
                      {stAssign.stationName}{stAssign.note ? ` · ${stAssign.note}` : ''}
                    </span>
                    {tableLabels && (
                      <div className="text-[11px] font-semibold text-[#52524B] mt-1 leading-snug">
                        Area: {tableLabels}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-xs font-bold text-[#71716A]">
                    {isOff ? '—' : 'Belum dipublish Management'}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-[#FAF9F6] rounded-t-3xl sm:rounded-3xl w-full max-w-2xl h-[90vh] sm:h-auto sm:max-h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-[#E7E5DE]">
        <div className="px-4 sm:px-5 py-3 bg-white border-b border-[#E7E5DE] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#18181B] text-amber-400 flex items-center justify-center shrink-0">
              <ClipboardList className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-[#18181B]">Shift Details</h3>
              <p className="text-[11px] text-[#71716A]">{staff.name} · {staff.venue}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-[#EFECE4] text-[#52524B] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-3.5 sm:px-5 py-2.5 bg-white border-b border-[#F0EFE9] flex items-center justify-between gap-2 text-xs overflow-x-auto flex-nowrap sm:flex-wrap shrink-0" style={{ WebkitOverflowScrolling: 'touch' }}>
          <div className="flex items-center gap-1.5 shrink-0">
            {[
              { key: 'TODAY', label: 'Hari Ini', date: todayYmd },
              { key: 'TOMORROW', label: 'Besok', date: shiftYMD(todayYmd, 1) },
              { key: 'DAY2', label: 'Lusa', date: shiftYMD(todayYmd, 2) }
            ].map((btn) => {
              const active = viewMode === 'DAY' && selectedDate === btn.date;
              return (
                <button
                  key={btn.key}
                  type="button"
                  onClick={() => { setViewMode('DAY'); setSelectedDate(btn.date); }}
                  className={`px-3 py-1.5 rounded-xl font-black text-[11px] cursor-pointer transition ${
                    active ? 'bg-[#18181B] text-amber-400' : 'bg-[#F4F3EE] text-[#52524B] hover:bg-[#E7E5DE]'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setViewMode('WEEK')}
              className={`px-3 py-1.5 rounded-xl font-black text-[11px] cursor-pointer inline-flex items-center gap-1 transition ${
                viewMode === 'WEEK' ? 'bg-[#18181B] text-amber-400' : 'bg-[#F4F3EE] text-[#52524B] hover:bg-[#E7E5DE]'
              }`}
            >
              <Calendar className="w-3 h-3" /> 1 Minggu
            </button>
          </div>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => {
              if (!e.target.value) return;
              setViewMode('DAY');
              setSelectedDate(e.target.value);
            }}
            className="px-2.5 py-1 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B]"
          />
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-3">
          {loading ? (
            <div className="py-12 text-center text-xs font-bold text-[#71716A]">Memuat Shift Details...</div>
          ) : viewMode === 'DAY' ? (
            renderDetailCard(selectedDate)
          ) : (
            <div className="space-y-2.5">
              {next7Dates.map((d) => {
                const entry = daysMap[d] || null;
                const stAssign = isLCServer ? (stationsMap[d] || null) : null;
                const lbl = String(entry?.label || '').trim();
                const isOff = entry && (Boolean(entry.isOff) || lbl.toLowerCase().includes('off') || lbl.toLowerCase().includes('libur'));
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => { setSelectedDate(d); setViewMode('DAY'); }}
                    className="w-full text-left bg-white border border-[#E7E5DE] hover:border-[#18181B]/40 rounded-2xl p-3.5 shadow-xs transition cursor-pointer flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-black text-[#18181B]">{formatIndoDate(d)}</div>
                      <div className="text-[11px] font-semibold text-[#71716A] mt-0.5 flex flex-wrap items-center gap-1.5">
                        <span>{!entry ? 'Belum dijadwalkan' : isOff ? 'OFF (Libur)' : `${lbl}${entry.startTime ? ` (${entry.startTime})` : ''}`}</span>
                        {entry?.floor && !isOff && <span className="text-[#18181B]">· {entry.floor}</span>}
                        {entry?.note && <span className="text-amber-700 font-bold">· {entry.note}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {stAssign && (
                        <span
                          className="px-2 py-0.5 rounded-md text-[10px] font-black text-slate-950"
                          style={{ background: stAssign.color || '#D4AF37' }}
                        >
                          {stAssign.stationName}{stAssign.note ? ` · ${stAssign.note}` : ''}
                        </span>
                      )}
                      <span className="text-xs text-[#71716A]">→</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
