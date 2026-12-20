import React, { useState, useEffect, useMemo } from 'react';
import { X, Map as MapIcon, Send, CheckCircle2, Clock, Sparkles, Users, AlertTriangle, Copy } from 'lucide-react';
import { getPublicFloorPlan, submitFloorPlan, getRosterWeek, getStaffList, isLuckyCatServer } from '../../utils/api';
import { getOperationalDateYMD } from '../../utils/time';
import {
  FLOOR_CONFIGS,
  STATION_NOTE_PRESETS,
  computeAdaptiveStations,
  normalizeFloorKey,
  normalizeShiftBucket,
  getWeekDatesFromYMD,
  shiftYMD
} from '../../utils/floorPlanConfig';
import FloorPlanSvgCanvas from '../Common/FloorPlanSvgCanvas';
import { showToast } from '../Common/Toast';

export default function StaffFloorPlanModal({
  isOpen,
  onClose,
  staff,
  isCaptain = false,
  initialFloor = 'lt3',
  initialDate = '',
  initialShift = 'night'
}) {
  const [activeFloor, setActiveFloor] = useState(initialFloor || 'lt3');
  const [selectedDate, setSelectedDate] = useState(initialDate || getOperationalDateYMD());
  const [selectedShift, setSelectedShift] = useState(initialShift || 'night');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [schedule, setSchedule] = useState(null);
  const [allSchedules, setAllSchedules] = useState({});
  const [stations, setStations] = useState([]);
  const [defaultStations, setDefaultStations] = useState([]);
  const [defaultPresets, setDefaultPresets] = useState({});
  const [selectedStationId, setSelectedStationId] = useState(null);
  const [rosterInfo, setRosterInfo] = useState({ total: 0, excluded: 0, activeStaff: [], excludedStaff: [] });

  const floorConfig = FLOOR_CONFIGS[activeFloor] || FLOOR_CONFIGS.lt3;
  const staffPin = useMemo(() => {
    try { return sessionStorage.getItem('staff_pin') || ''; } catch { return ''; }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let mounted = true;
    setLoading(true);
    const d = new Date(`${selectedDate}T00:00:00Z`);
    const day = d.getUTCDay();
    const diff = (day === 0 ? -6 : 1) - day;
    d.setUTCDate(d.getUTCDate() + diff);
    const weekStart = d.toISOString().slice(0, 10);

    Promise.all([
      getPublicFloorPlan({
        floor: activeFloor,
        date: selectedDate,
        shift: selectedShift,
        includeDraft: isCaptain
      }),
      getRosterWeek(weekStart).catch(() => null),
      getStaffList('ALL').catch(() => [])
    ])
      .then(([fp, rosterRes, allStaff]) => {
        if (!mounted) return;
        const activeStaff = [];
        const excludedStaff = [];
        let excluded = 0;
        if (rosterRes && Array.isArray(allStaff)) {
          const entriesByStaff = rosterRes.entriesByStaff || {};
          allStaff.forEach((st) => {
            if (st.is_active === 0) return;
            if (!isLuckyCatServer(st.venue, st.division)) return;
            const cell = entriesByStaff[String(st.id)]?.[selectedDate] || (st.uuid ? entriesByStaff[String(st.uuid)]?.[selectedDate] : null);
            if (!cell) return;
            const labelLow = String(cell.shift_label || cell.shiftLabel || cell.label || '').toLowerCase();
            const noteLow = String(cell.notes || cell.note || '').toLowerCase();
            if (cell.is_off === 1 || cell.isOff || labelLow.includes('off') || labelLow.includes('libur')) return;
            if (normalizeFloorKey(cell.floor || cell.location || labelLow) !== activeFloor) return;
            if (normalizeShiftBucket(`${labelLow} ${cell.start_time || ''}`) !== selectedShift) return;

            const isAlpha = labelLow.includes('alpha') || labelLow.includes('alpa') || noteLow.includes('alpha');
            const isLeave = labelLow.includes('izin') || labelLow.includes('sakit') || labelLow.includes('cuti') || Boolean(cell.leaveApproved || cell.leave_status === 'APPROVED');
            if (isAlpha || isLeave) {
              excluded += 1;
              excludedStaff.push({ name: st.name, reason: isAlpha ? 'Alpha' : 'Izin/Sakit ACC' });
              return;
            }
            activeStaff.push({ id: st.id, name: st.name, division: st.division || 'Server' });
          });
        }

        setRosterInfo({ total: activeStaff.length + excluded, excluded, activeStaff, excludedStaff });

        const tpl = Array.isArray(fp?.defaultStations) && fp.defaultStations.length > 0
          ? fp.defaultStations
          : floorConfig.defaultStations;
        const presets = fp?.defaultPresets && typeof fp.defaultPresets === 'object' ? fp.defaultPresets : {};
        setDefaultStations(tpl);
        setDefaultPresets(presets);
        setAllSchedules(fp?.schedules && typeof fp.schedules === 'object' ? fp.schedules : {});
        setSchedule(fp?.schedule || null);

        if (fp?.schedule?.stations?.length) {
          setStations(fp.schedule.stations);
          const mySt = fp.schedule.stations.find((s) => String(s.staffName || '').trim().toLowerCase() === String(staff?.name || '').trim().toLowerCase());
          setSelectedStationId(mySt?.id || fp.schedule.stations[0].id);
        } else if (isCaptain) {
          const adaptive = computeAdaptiveStations(tpl, activeStaff.length > 0 ? activeStaff.length : tpl.length, null, presets);
          setStations(adaptive);
          setSelectedStationId(adaptive[0]?.id || null);
        } else {
          setStations([]);
          setSelectedStationId(null);
        }
      })
      .catch(() => {
        if (mounted) {
          setSchedule(null);
          setStations([]);
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [isOpen, activeFloor, selectedDate, selectedShift, isCaptain, floorConfig, staff?.name]);

  if (!isOpen) return null;

  const selectedStation = stations.find((s) => s.id === selectedStationId) || null;
  const myStation = stations.find((s) => String(s.staffName || '').trim().toLowerCase() === String(staff?.name || '').trim().toLowerCase()) || null;
  const myTableLabels = myStation
    ? (myStation.targets || [])
        .map((tid) => floorConfig.nodes.find((n) => n.id === tid)?.label || tid)
        .join(', ')
    : '';

  const handleApplyAdaptive = () => {
    if (!isCaptain || rosterInfo.activeStaff.length === 0) return;
    const adapted = computeAdaptiveStations(defaultStations, rosterInfo.activeStaff.length, stations, defaultPresets);
    setStations(adapted);
    setSelectedStationId(adapted[0]?.id || null);
    showToast(`Jumlah station disesuaikan menjadi ${rosterInfo.activeStaff.length} sesuai preset/roster aktif.`, 'info');
  };

  const handleCopyFromDate = (deltaDays, label) => {
    if (!isCaptain) return;
    const srcDate = shiftYMD(selectedDate, deltaDays);
    const srcKey = `${srcDate}_${selectedShift}`;
    const src = allSchedules[srcKey];
    if (!src?.stations?.length) {
      showToast(`Belum ada denah tersimpan di ${label} (${srcDate}).`, 'info');
      return;
    }
    setStations(src.stations.map((s) => ({ ...s, targets: Array.isArray(s.targets) ? [...s.targets] : [] })));
    setSelectedStationId(src.stations[0]?.id || null);
    showToast(`Susunan station disalin dari ${label} (${srcDate}) — jangan lupa Ajukan ke Management!`, 'success');
  };

  const stationConflicts = useMemo(() => {
    if (!rosterInfo.excludedStaff?.length) return [];
    const out = [];
    stations.forEach((st) => {
      const nameLow = String(st.staffName || '').trim().toLowerCase();
      if (!nameLow) return;
      const ex = rosterInfo.excludedStaff.find((e) => e.name.toLowerCase() === nameLow);
      if (ex) out.push({ stationName: st.name, staffName: st.staffName, reason: ex.reason });
    });
    return out;
  }, [stations, rosterInfo.excludedStaff]);

  const handleSubmit = async () => {
    if (!isCaptain) return;
    setSubmitting(true);
    try {
      const res = await submitFloorPlan({
        floor: activeFloor,
        date: selectedDate,
        shift: selectedShift,
        stations,
        staffId: staff?.id,
        staffPin,
        submittedBy: staff?.name || 'Captain'
      });
      if (res?.schedule) setSchedule(res.schedule);
      showToast('Penugasan station berhasil diajukan ke Management untuk di-ACC!', 'success');
    } catch (err) {
      showToast(err.message || 'Gagal mengajukan denah', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const statusBadge =
    schedule?.status === 'APPROVED'
      ? { label: 'Published', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300', icon: CheckCircle2 }
      : schedule?.status === 'SUBMITTED'
      ? { label: 'Menunggu ACC Management', cls: 'bg-amber-100 text-amber-800 border-amber-300', icon: Clock }
      : { label: 'Draft Captain', cls: 'bg-slate-100 text-slate-700 border-slate-300', icon: Clock };
  const StatusIcon = statusBadge.icon;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-t-3xl sm:rounded-3xl w-full max-w-6xl h-[94vh] sm:h-auto sm:max-h-[94vh] flex flex-col overflow-hidden shadow-2xl border border-[#E7E5DE]">
        <div className="px-3.5 sm:px-5 py-2.5 sm:py-3.5 border-b border-[#E7E5DE] flex items-center justify-between gap-2 bg-[#FAF9F6] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#18181B] text-amber-400 flex items-center justify-center shrink-0">
              <MapIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[13px] sm:text-base font-black text-[#18181B] truncate">
                {isCaptain ? 'Atur Station & Denah' : 'Denah & Station Saya'}
              </h3>
              <p className="text-[10px] sm:text-[11px] text-[#71716A] truncate">
                {floorConfig.label} · {selectedDate} ({selectedShift === 'night' ? 'Malam' : 'Pagi'})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isCaptain && (
              <button
                type="button"
                disabled={submitting || stations.length === 0}
                onClick={handleSubmit}
                className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] sm:text-xs font-black inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                <span>{submitting ? 'Mengirim...' : 'Ajukan'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 sm:p-2 rounded-xl hover:bg-[#EFECE4] text-[#52524B] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-3 sm:px-5 py-2 border-b border-[#F0EFE9] space-y-1.5 text-xs bg-white shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 flex-nowrap" style={{ WebkitOverflowScrolling: 'touch' }}>
            <button
              type="button"
              onClick={() => setSelectedDate((d) => shiftYMD(d, -7))}
              className="px-2 py-1 rounded-lg bg-[#F4F3EE] hover:bg-[#E7E5DE] font-black text-[#18181B] cursor-pointer shrink-0"
            >
              ◀
            </button>
            {getWeekDatesFromYMD(selectedDate).map((wd) => {
              const isActive = wd.date === selectedDate;
              return (
                <button
                  key={wd.date}
                  type="button"
                  onClick={() => setSelectedDate(wd.date)}
                  className={`px-2 py-1 rounded-xl border text-[10.5px] font-bold cursor-pointer shrink-0 whitespace-nowrap ${
                    isActive
                      ? 'bg-[#18181B] text-amber-400 border-[#18181B]'
                      : 'bg-[#FAF9F6] text-[#52524B] border-[#E7E5DE]'
                  }`}
                >
                  {wd.dayName} {wd.dayNum}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setSelectedDate((d) => shiftYMD(d, 7))}
              className="px-2 py-1 rounded-lg bg-[#F4F3EE] hover:bg-[#E7E5DE] font-black text-[#18181B] cursor-pointer shrink-0"
            >
              ▶
            </button>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-2 py-1 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B] text-[10.5px] shrink-0"
            />
          </div>

          <div className="flex items-center justify-between gap-2 overflow-x-auto pb-0.5 flex-nowrap" style={{ WebkitOverflowScrolling: 'touch' }}>
            <div className="flex items-center gap-1.5 shrink-0">
              <div className="inline-flex rounded-xl bg-[#F4F3EE] p-0.5 border border-[#E7E5DE]">
                {['lt1', 'lt3'].map((fk) => (
                  <button
                    key={fk}
                    type="button"
                    onClick={() => setActiveFloor(fk)}
                    className={`px-2.5 py-1 rounded-lg text-[10.5px] font-black cursor-pointer whitespace-nowrap ${
                      activeFloor === fk ? 'bg-[#18181B] text-amber-400' : 'text-[#71716A]'
                    }`}
                  >
                    {FLOOR_CONFIGS[fk].label}
                  </button>
                ))}
              </div>
              <div className="inline-flex rounded-xl bg-[#F4F3EE] p-0.5 border border-[#E7E5DE]">
                <button
                  type="button"
                  onClick={() => setSelectedShift('morning')}
                  className={`px-2 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer ${
                    selectedShift === 'morning' ? 'bg-white text-[#18181B] shadow-xs' : 'text-[#71716A]'
                  }`}
                >
                  Pagi
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedShift('night')}
                  className={`px-2 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer ${
                    selectedShift === 'night' ? 'bg-white text-[#18181B] shadow-xs' : 'text-[#71716A]'
                  }`}
                >
                  Malam
                </button>
              </div>
              <span className={`px-2 py-1 rounded-full text-[10px] font-black border inline-flex items-center gap-1 whitespace-nowrap ${statusBadge.cls}`}>
                <StatusIcon className="w-3 h-3" />
                {statusBadge.label}
              </span>
            </div>

            {isCaptain && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopyFromDate(-1, 'Kemarin')}
                  className="px-2 py-1 rounded-xl bg-[#FAF9F6] text-[#52524B] border border-[#E7E5DE] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3 h-3" /> Kemarin
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyFromDate(-7, 'Minggu Lalu')}
                  className="px-2 py-1 rounded-xl bg-[#FAF9F6] text-[#52524B] border border-[#E7E5DE] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3 h-3" /> Mgg Lalu
                </button>
                <span className="px-2 py-1 rounded-xl bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-bold whitespace-nowrap">
                  Aktif: {rosterInfo.activeStaff.length}
                </span>
                {rosterInfo.activeStaff.length > 0 && rosterInfo.activeStaff.length !== stations.length && (
                  <button
                    type="button"
                    onClick={handleApplyAdaptive}
                    className="px-2 py-1 rounded-xl bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="w-3 h-3" />
                    Sesuaikan ({rosterInfo.activeStaff.length})
                  </button>
                )}
              </div>
            )}
          </div>
          {isCaptain && stationConflicts.length > 0 && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-1.5 flex items-center gap-2 text-[10.5px] font-bold text-rose-900">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              <span>
                Perhatian: {stationConflicts.map((c) => `${c.staffName} (${c.stationName} · ${c.reason})`).join(', ')}. Silakan atur ulang station!
              </span>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 sm:p-4 space-y-3" style={{ WebkitOverflowScrolling: 'touch' }}>
          {myStation && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full" style={{ background: myStation.color }} />
                <span className="font-black text-amber-950">
                  Penempatan kamu: {myStation.name}{myStation.note ? ` · ${myStation.note}` : ''}
                </span>
                {myTableLabels && (
                  <span className="text-amber-800 font-semibold">· Area: {myTableLabels}</span>
                )}
              </div>
              <span className="text-[10.5px] font-bold text-amber-700">Ditandai bintang ★ di denah</span>
            </div>
          )}

          <div className="bg-[#11151d] border border-slate-800 rounded-2xl p-3 shadow-inner">
            {loading ? (
              <div className="py-16 text-center text-xs text-slate-400">Memuat denah {floorConfig.label}...</div>
            ) : stations.length === 0 ? (
              <div className="py-16 text-center space-y-1">
                <div className="text-sm font-bold text-slate-200">Denah belum dipublish oleh Management</div>
                <div className="text-xs text-slate-400">Silakan cek kembali setelah Captain mengajukan &amp; Management ACC denah hari ini.</div>
              </div>
            ) : (
              <FloorPlanSvgCanvas
                floorKey={activeFloor}
                stations={stations}
                selectedStationId={selectedStationId}
                onSelectStation={setSelectedStationId}
                highlightStaffName={staff?.name || ''}
                readOnly={!isCaptain}
                canDrag={false}
                canToggleTarget={false}
              />
            )}
          </div>

          {isCaptain && selectedStation && (
            <div className="bg-[#FAF9F6] border border-[#E7E5DE] rounded-2xl p-3.5 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="w-3.5 h-3.5 rounded-full border border-black/20" style={{ background: selectedStation.color }} />
                  <span className="font-black text-[#18181B]">{selectedStation.name}</span>
                  {selectedStation.note && (
                    <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-black">
                      {selectedStation.note}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 min-w-[220px] flex-1 sm:flex-none">
                  <Users className="w-3.5 h-3.5 text-[#71716A]" />
                  <select
                    value={selectedStation.staffName || ''}
                    onChange={(e) => {
                      const v = e.target.value;
                      const found = rosterInfo.activeStaff.find((s) => s.name === v);
                      setStations((prev) =>
                        prev.map((s) =>
                          s.id === selectedStation.id ? { ...s, staffName: v, staffId: found?.id || null } : s
                        )
                      );
                    }}
                    className="flex-1 px-3 py-1.5 rounded-xl border border-[#E7E5DE] bg-white font-bold text-[#18181B]"
                  >
                    <option value="">— Pilih PIC / Staf —</option>
                    {rosterInfo.activeStaff.map((st) => (
                      <option key={`cap_${st.name}`} value={st.name}>{st.name} ({st.division})</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#E7E5DE]">
                <span className="text-[10.5px] font-bold text-[#71716A] mr-1">Note:</span>
                <button
                  type="button"
                  onClick={() => setStations((prev) => prev.map((s) => (s.id === selectedStation.id ? { ...s, note: '' } : s)))}
                  className={`px-2 py-1 rounded-lg text-[10.5px] font-bold border cursor-pointer ${
                    !selectedStation.note ? 'bg-[#18181B] text-white border-[#18181B]' : 'bg-white text-[#71716A] border-[#E7E5DE]'
                  }`}
                >
                  Kosong
                </button>
                {STATION_NOTE_PRESETS.map((preset) => {
                  const active = String(selectedStation.note || '').toUpperCase() === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setStations((prev) => prev.map((s) => (s.id === selectedStation.id ? { ...s, note: preset } : s)))}
                      className={`px-2 py-1 rounded-lg text-[10.5px] font-black border cursor-pointer ${
                        active ? 'bg-amber-400 text-slate-950 border-amber-500' : 'bg-white text-[#52524B] border-[#E7E5DE]'
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
                <input
                  type="text"
                  placeholder="Ketik manual..."
                  value={selectedStation.note || ''}
                  onChange={(e) => {
                    const v = e.target.value;
                    setStations((prev) => prev.map((s) => (s.id === selectedStation.id ? { ...s, note: v } : s)));
                  }}
                  className="flex-1 min-w-[130px] max-w-[200px] px-2.5 py-1 rounded-lg border border-[#E7E5DE] bg-white font-bold text-[#18181B] text-[10.5px]"
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
