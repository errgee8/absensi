import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Copy,
  Zap,
  Save,
  ArrowLeftRight,
  AlertTriangle,
  Star
} from 'lucide-react';
import {
  getRosterWeek,
  getMyRoster,
  saveRosterBulk,
  copyPreviousWeekRoster,
  createRosterSwap,
  getStaffList
} from '../../utils/api';
import { showToast } from '../Common/Toast';

function isCleaningServiceDiv(div) {
  return String(div || '').toLowerCase().includes('cleaning');
}

function getEffectiveRosterDivision(st) {
  return String(st?.roster_division || st?.division || '').trim();
}

function addDaysYMD(ymd, days) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function getMondayWita(offsetDays = 0) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date());
  const base = new Date(`${today}T12:00:00Z`);
  const dow = base.getUTCDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  base.setUTCDate(base.getUTCDate() + diff + offsetDays);
  return base.toISOString().slice(0, 10);
}

export default function StaffRosterModal({ isOpen, onClose, staff, initialTab = 'MY' }) {
  const isCaptain = Boolean(staff?.is_captain);
  const [tab, setTab] = useState(initialTab === 'CAPTAIN' && isCaptain ? 'CAPTAIN' : 'MY');
  const [weekStart, setWeekStart] = useState(() => getMondayWita(0));
  const [dates, setDates] = useState([]);
  const [myDays, setMyDays] = useState({});
  const [mySwaps, setMySwaps] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [loading, setLoading] = useState(true);

  // Captain Mode state
  const [captainSubMode, setCaptainSubMode] = useState('BY_DAY'); // 'BY_DAY' | 'BY_STAFF'
  const [selectedDayIdx, setSelectedDayIdx] = useState(0);
  const [selectedStaffIdx, setSelectedStaffIdx] = useState(0);
  const [entriesByStaff, setEntriesByStaff] = useState({});
  const [divisionStaff, setDivisionStaff] = useState([]);
  const [dirtyEntries, setDirtyEntries] = useState({});
  const [saving, setSaving] = useState(false);

  // Swap Modal state
  const [swapTargetDate, setSwapTargetDate] = useState(null);
  const [swapToOption, setSwapToOption] = useState('');
  const [swapReason, setSwapReason] = useState('');
  const [swapSubmitting, setSwapSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab === 'CAPTAIN' && isCaptain ? 'CAPTAIN' : 'MY');
    }
  }, [isOpen, initialTab, isCaptain]);

  const loadData = async () => {
    if (!staff?.id) return;
    setLoading(true);
    try {
      const myRes = await getMyRoster(staff.id, weekStart);
      setDates(myRes.dates || []);
      setMyDays(myRes.myDays || {});
      setMySwaps(myRes.swaps || []);
      setSchedules(myRes.schedules || []);

      if (isCaptain) {
        const [weekRes, allStaff] = await Promise.all([
          getRosterWeek(weekStart),
          getStaffList('ALL').catch(() => [])
        ]);
        setEntriesByStaff(weekRes.entriesByStaff || {});
        const myRosterDiv = getEffectiveRosterDivision(staff);
        const isCS = isCleaningServiceDiv(myRosterDiv);
        const sameDiv = (Array.isArray(allStaff) ? allStaff : []).filter((s) => {
          const targetDiv = getEffectiveRosterDivision(s);
          return isCS
            ? isCleaningServiceDiv(targetDiv)
            : (s.venue === staff.venue && targetDiv === myRosterDiv);
        });
        setDivisionStaff(sameDiv);
        setDirtyEntries({});
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) loadData();
  }, [isOpen, weekStart, staff?.id]);

  // Live schedules for this staff's venue & division (Cleaning Service exception: cross-outlet JP & LuckyCat)
  const isCleaningCaptain = isCleaningServiceDiv(getEffectiveRosterDivision(staff));
  const divisionSchedules = useMemo(() => {
    const myDiv = getEffectiveRosterDivision(staff);
    return (schedules || []).filter((sc) =>
      isCleaningCaptain
        ? isCleaningServiceDiv(sc.division)
        : (sc.venue === staff?.venue && (sc.division === myDiv || sc.division === staff?.division))
    );
  }, [schedules, staff?.venue, staff?.division, staff?.roster_division, isCleaningCaptain]);

  const getSchedulesForTargetStaff = (targetStaff) => {
    if (!targetStaff) return divisionSchedules;
    const tDiv = getEffectiveRosterDivision(targetStaff);
    const exact = divisionSchedules.filter(
      (sc) => sc.venue === targetStaff.venue && (sc.division === tDiv || sc.division === targetStaff.division)
    );
    return exact.length > 0 ? exact : divisionSchedules;
  };

  const handleCaptainSetCell = (targetStaff, date, option) => {
    const sid = String(targetStaff.id);
    const entry = option?.isOff
      ? { staffId: sid, date, isOff: true, label: 'OFF', floor: '', scheduleId: null, startTime: null, endTime: null, shiftNumber: null }
      : {
          staffId: sid,
          date,
          isOff: false,
          scheduleId: String(option.id),
          shiftNumber: option.shift_number,
          label: option.name,
          floor: option.floor || '',
          startTime: option.start_time,
          endTime: option.end_time
        };
    setEntriesByStaff((prev) => ({
      ...prev,
      [sid]: { ...(prev[sid] || {}), [date]: entry }
    }));
    setDirtyEntries((prev) => ({
      ...prev,
      [`${sid}:${date}`]: entry
    }));
  };

  const handleCaptainSave = async () => {
    const list = Object.values(dirtyEntries);
    if (list.length === 0) {
      showToast('Tidak ada perubahan untuk disimpan.', 'info');
      return;
    }
    setSaving(true);
    try {
      await saveRosterBulk({
        weekStart,
        entries: list,
        updatedBy: `Captain ${staff.name}`
      });
      setDirtyEntries({});
      showToast(`Roster berhasil disimpan (${list.length} jadwal)!`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyPrevWeek = async () => {
    setSaving(true);
    try {
      const res = await copyPreviousWeekRoster({
        weekStart,
        staffIds: divisionStaff.map((s) => String(s.id)),
        updatedBy: `Captain ${staff.name}`
      });
      await loadData();
      showToast(`Berhasil salin ${res.copiedCount || 0} jadwal minggu lalu!`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAutoFill61 = () => {
    if (divisionSchedules.length === 0) {
      showToast('Belum ada jadwal shift dari Manager untuk divisi ini.', 'error');
      return;
    }
    divisionStaff.forEach((st, idx) => {
      const pool = getSchedulesForTargetStaff(st);
      if (pool.length === 0) return;
      const base = pool[idx % pool.length];
      dates.forEach((d, dIdx) => {
        const isOff = (dIdx + idx) % 7 === 6;
        handleCaptainSetCell(st, d.date, isOff ? { isOff: true } : base);
      });
    });
    showToast('Pola 6-1 diterapkan! Jangan lupa klik Simpan Roster.', 'info');
  };

  const handleSubmitSwap = async (e) => {
    e.preventDefault();
    if (!swapReason.trim()) {
      showToast('Alasan tukar shift wajib diisi!', 'warning');
      return;
    }
    const cur = myDays[swapTargetDate];
    const fromLabel = cur && !cur.isOff
      ? `${cur.floor ? cur.floor + ' • ' : ''}${cur.label} (${cur.startTime || ''})`
      : 'OFF';

    let payload = {
      requesterId: staff.id,
      requesterName: staff.name,
      venue: staff.venue,
      division: staff.division,
      date: swapTargetDate,
      fromScheduleId: cur?.scheduleId || null,
      fromLabel,
      reason: swapReason.trim(),
      createdBy: staff.name
    };

    if (swapToOption === 'OFF') {
      payload = { ...payload, toIsOff: true, toLabel: 'OFF' };
    } else {
      const targetSched = divisionSchedules.find((s) => String(s.id) === String(swapToOption));
      if (!targetSched) {
        showToast('Pilih shift tujuan terlebih dahulu.', 'warning');
        return;
      }
      payload = {
        ...payload,
        toIsOff: false,
        toScheduleId: String(targetSched.id),
        toShiftNumber: targetSched.shift_number,
        toLabel: `${targetSched.floor ? targetSched.floor + ' • ' : ''}${targetSched.name} (${targetSched.start_time})`,
        toStartTime: targetSched.start_time,
        toEndTime: targetSched.end_time,
        toFloor: targetSched.floor || ''
      };
    }

    setSwapSubmitting(true);
    try {
      await createRosterSwap(payload);
      setSwapTargetDate(null);
      setSwapReason('');
      await loadData();
      showToast('Pengajuan tukar shift dikirim untuk ACC Manager!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSwapSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const dirtyCount = Object.keys(dirtyEntries).length;
  const activeDay = dates[selectedDayIdx];
  const floorStats = useMemo(() => {
    if (!activeDay) return { floors: {}, off: 0 };
    const floors = {};
    let off = 0;
    divisionStaff.forEach((st) => {
      const cell = entriesByStaff[String(st.id)]?.[activeDay.date];
      if (!cell || cell.isOff) {
        off++;
      } else {
        const key = cell.floor || 'Umum';
        floors[key] = (floors[key] || 0) + 1;
      }
    });
    return { floors, off };
  }, [activeDay, divisionStaff, entriesByStaff]);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
      <div className="bg-[#0f131a] border border-slate-800 rounded-t-3xl sm:rounded-3xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="p-4 bg-[#161b24] border-b border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-400" />
              <span>{tab === 'CAPTAIN' ? 'Atur Roster Divisi (Captain)' : 'Jadwal Roster Saya'}</span>
            </h3>
            <p className="text-[11px] text-slate-400 font-bold">{staff?.venue} • {getEffectiveRosterDivision(staff)}</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher if Captain */}
        {isCaptain && (
          <div className="px-4 pt-3">
            <div className="bg-[#161b24] border border-slate-800 rounded-2xl p-1 grid grid-cols-2 gap-1">
              <button
                onClick={() => setTab('MY')}
                className={`py-2 rounded-xl text-xs font-black cursor-pointer ${
                  tab === 'MY' ? 'bg-blue-600 text-white' : 'text-slate-400'
                }`}
              >
                📅 Jadwal Saya
              </button>
              <button
                onClick={() => setTab('CAPTAIN')}
                className={`py-2 rounded-xl text-xs font-black cursor-pointer flex items-center justify-center gap-1 ${
                  tab === 'CAPTAIN' ? 'bg-blue-600 text-white' : 'text-slate-400'
                }`}
              >
                <Star className="w-3.5 h-3.5" />
                <span>Atur Roster Divisi</span>
              </button>
            </div>
          </div>
        )}

        {/* Week Selector */}
        <div className="px-4 pt-3 flex items-center justify-between gap-2">
          <button
            onClick={() => setWeekStart(addDaysYMD(weekStart, -7))}
            className="p-2 rounded-xl bg-[#161b24] border border-slate-800 text-slate-300 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs font-black text-white">
            {weekStart} s/d {addDaysYMD(weekStart, 6)}
          </span>
          <button
            onClick={() => setWeekStart(addDaysYMD(weekStart, 7))}
            className="p-2 rounded-xl bg-[#161b24] border border-slate-800 text-slate-300 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {loading ? (
            <div className="py-10 text-center text-xs text-slate-400">Memuat jadwal...</div>
          ) : tab === 'MY' ? (
            <>
              <div className="space-y-2">
                {dates.map((d) => {
                  const entry = myDays[d.date];
                  const isOff = !entry || entry.isOff;
                  const liveSched = entry?.scheduleId
                    ? schedules.find((s) => String(s.id) === String(entry.scheduleId))
                    : null;
                  const startT = liveSched?.start_time || entry?.startTime;
                  const endT = liveSched?.end_time || entry?.endTime;
                  const floor = liveSched?.floor ?? entry?.floor ?? '';
                  const label = isOff ? 'OFF (Libur)' : `${floor ? floor + ' • ' : ''}${liveSched?.name || entry?.label}`;
                  const isLt1 = !isOff && String(floor).toLowerCase().includes('1');

                  return (
                    <div key={d.date} className="bg-[#161b24] border border-slate-800 rounded-2xl p-3 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-black text-white">{d.dayName}, {d.date}</div>
                        <div className={`text-xs font-black mt-0.5 ${
                          isOff ? 'text-slate-400' : isLt1 ? 'text-amber-300' : 'text-blue-300'
                        }`}>
                          {label} {!isOff && startT ? `(${startT}–${endT})` : ''}
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          setSwapTargetDate(d.date);
                          setSwapToOption(divisionSchedules[0]?.id ? String(divisionSchedules[0].id) : 'OFF');
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-amber-300 flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <ArrowLeftRight className="w-3 h-3" />
                        <span>Tukar</span>
                      </button>
                    </div>
                  );
                })}
              </div>

              {mySwaps.length > 0 && (
                <div className="bg-[#161b24] border border-slate-800 rounded-2xl p-3 space-y-2">
                  <div className="text-[11px] font-black text-slate-300 uppercase">Riwayat Pengajuan Tukar Shift</div>
                  {mySwaps.slice(0, 5).map((sw) => (
                    <div key={sw.id} className="text-xs border-t border-slate-800 pt-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-white">{sw.date}: {sw.toLabel}</div>
                        <div className="text-[10px] text-slate-400">{sw.reason}</div>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                        sw.status === 'PENDING' ? 'bg-amber-500/20 text-amber-300' : sw.status === 'APPROVED' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                      }`}>
                        {sw.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            /* CAPTAIN PORTRAIT 1-THUMB ROSTER */
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                <button
                  onClick={handleCopyPrevWeek}
                  disabled={saving}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>Copy Minggu Lalu</span>
                </button>
                <button
                  onClick={handleAutoFill61}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 text-[11px] font-black flex items-center gap-1 cursor-pointer"
                >
                  <Zap className="w-3 h-3" />
                  <span>Auto 6-1</span>
                </button>
                <button
                  onClick={handleCaptainSave}
                  disabled={saving}
                  className={`ml-auto px-3.5 py-1.5 rounded-xl text-[11px] font-black flex items-center gap-1 cursor-pointer ${
                    dirtyCount > 0 ? 'bg-emerald-600 text-white shadow' : 'bg-blue-600 text-white'
                  }`}
                >
                  <Save className="w-3 h-3" />
                  <span>Simpan {dirtyCount > 0 ? `(${dirtyCount})` : ''}</span>
                </button>
              </div>

              {/* Sub-mode: Per Hari vs Per Staff */}
              <div className="bg-[#161b24] border border-slate-800 rounded-2xl p-1 grid grid-cols-2 gap-1">
                <button
                  onClick={() => setCaptainSubMode('BY_DAY')}
                  className={`py-1.5 rounded-xl text-xs font-black cursor-pointer ${
                    captainSubMode === 'BY_DAY' ? 'bg-blue-600 text-white' : 'text-slate-400'
                  }`}
                >
                  📆 Isi Per Hari
                </button>
                <button
                  onClick={() => setCaptainSubMode('BY_STAFF')}
                  className={`py-1.5 rounded-xl text-xs font-black cursor-pointer ${
                    captainSubMode === 'BY_STAFF' ? 'bg-blue-600 text-white' : 'text-slate-400'
                  }`}
                >
                  👤 Isi Per Staff
                </button>
              </div>

              {captainSubMode === 'BY_DAY' ? (
                <>
                  {/* 7 Day Pills */}
                  <div className="grid grid-cols-7 gap-1 bg-[#161b24] border border-slate-800 rounded-2xl p-1.5">
                    {dates.map((d, idx) => (
                      <button
                        key={d.date}
                        onClick={() => setSelectedDayIdx(idx)}
                        className={`py-1.5 rounded-xl text-center cursor-pointer ${
                          idx === selectedDayIdx ? 'bg-blue-600 text-white' : 'text-slate-400'
                        }`}
                      >
                        <div className="text-[10px] font-bold">{d.shortName}</div>
                        <div className="text-xs font-black font-mono">{d.dayNum}</div>
                      </button>
                    ))}
                  </div>

                  {/* Floor Composition Summary */}
                  <div className="flex flex-wrap gap-1.5 text-[10px] font-black">
                    {Object.entries(floorStats.floors).map(([fl, cnt]) => (
                      <span key={fl} className="px-2.5 py-1 rounded-xl bg-blue-950/50 border border-blue-500/30 text-blue-200">
                        🏢 {fl}: {cnt} org
                      </span>
                    ))}
                    <span className="px-2.5 py-1 rounded-xl bg-slate-800 text-slate-300">
                      💤 OFF: {floorStats.off}
                    </span>
                  </div>

                  {/* Staff Cards */}
                  <div className="space-y-2">
                    {divisionStaff.map((st) => {
                      const cell = activeDay ? entriesByStaff[String(st.id)]?.[activeDay.date] : null;
                      const staffScheds = getSchedulesForTargetStaff(st);
                      return (
                        <div key={st.id} className="bg-[#161b24] border border-slate-800 rounded-2xl p-3 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-black text-white">{st.name}</span>
                            <span className="text-[10px] text-slate-400">
                              {isCleaningCaptain ? `${st.venue} • ` : ''}{st.role}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                            {staffScheds.map((sc) => {
                              const active = cell && !cell.isOff && String(cell.scheduleId) === String(sc.id);
                              const isLt1 = String(sc.floor || '').toLowerCase().includes('1');
                              return (
                                <button
                                  key={sc.id}
                                  onClick={() => activeDay && handleCaptainSetCell(st, activeDay.date, sc)}
                                  className={`py-1.5 px-2 rounded-xl border text-left leading-tight cursor-pointer ${
                                    active
                                      ? isLt1
                                        ? 'bg-amber-500 text-slate-950 border-amber-300 font-black'
                                        : 'bg-blue-600 text-white border-blue-400 font-black'
                                      : 'bg-[#11151d] border-slate-700 text-slate-400'
                                  }`}
                                >
                                  <div className="text-[11px] font-black">{sc.floor ? `${sc.floor} • ` : ''}{sc.name}</div>
                                  <div className="text-[9px] opacity-80">{sc.start_time}</div>
                                </button>
                              );
                            })}
                            <button
                              onClick={() => activeDay && handleCaptainSetCell(st, activeDay.date, { isOff: true })}
                              className={`py-1.5 px-2 rounded-xl border text-center cursor-pointer ${
                                !cell || cell.isOff
                                  ? 'bg-slate-600 text-white border-slate-400 font-black'
                                  : 'bg-[#11151d] border-slate-700 text-slate-400'
                              }`}
                            >
                              <div className="text-[11px] font-black">OFF</div>
                              <div className="text-[9px] opacity-80">Libur</div>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                /* BY_STAFF */
                <>
                  <select
                    value={selectedStaffIdx}
                    onChange={(e) => setSelectedStaffIdx(Number(e.target.value))}
                    className="w-full bg-[#161b24] border border-slate-700 rounded-xl px-3 py-2 text-xs font-black text-white"
                  >
                    {divisionStaff.map((s, idx) => (
                      <option key={s.id} value={idx}>
                        {s.name} ({isCleaningCaptain ? `${s.venue} • ` : ''}{s.role})
                      </option>
                    ))}
                  </select>
                  {divisionStaff[selectedStaffIdx] && (
                    <div className="space-y-2">
                      {dates.map((d) => {
                        const targetSt = divisionStaff[selectedStaffIdx];
                        const cell = entriesByStaff[String(targetSt.id)]?.[d.date];
                        const staffScheds = getSchedulesForTargetStaff(targetSt);
                        return (
                          <div key={d.date} className="bg-[#161b24] border border-slate-800 rounded-2xl p-3 space-y-2">
                            <div className="text-xs font-black text-white">{d.dayName}, {d.date}</div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                              {staffScheds.map((sc) => {
                                const active = cell && !cell.isOff && String(cell.scheduleId) === String(sc.id);
                                return (
                                  <button
                                    key={sc.id}
                                    onClick={() => handleCaptainSetCell(targetSt, d.date, sc)}
                                    className={`py-1.5 px-2 rounded-xl border text-left leading-tight cursor-pointer ${
                                      active ? 'bg-blue-600 text-white border-blue-400' : 'bg-[#11151d] border-slate-700 text-slate-400'
                                    }`}
                                  >
                                    <div className="text-[11px] font-black">{sc.floor ? `${sc.floor} • ` : ''}{sc.name}</div>
                                    <div className="text-[9px] opacity-80">{sc.start_time}</div>
                                  </button>
                                );
                              })}
                              <button
                                onClick={() => handleCaptainSetCell(targetSt, d.date, { isOff: true })}
                                className={`py-1.5 px-2 rounded-xl border text-center cursor-pointer ${
                                  !cell || cell.isOff ? 'bg-slate-600 text-white border-slate-400' : 'bg-[#11151d] border-slate-700 text-slate-400'
                                }`}
                              >
                                <div className="text-[11px] font-black">OFF</div>
                                <div className="text-[9px] opacity-80">Libur</div>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Swap Request Form Overlay */}
        {swapTargetDate && (
          <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
            <form onSubmit={handleSubmitSwap} className="bg-[#161b24] border border-amber-500/40 rounded-3xl w-full max-w-sm p-5 space-y-3 shadow-2xl">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-black text-white">🔄 Ajukan Tukar Shift ({swapTargetDate})</h4>
                <button type="button" onClick={() => setSwapTargetDate(null)} className="text-slate-400 font-black">✕</button>
              </div>
              <div className="text-[11px] text-amber-300 font-bold">
                Wajib mengisi alasan dan menunggu <strong>ACC Operational Manager</strong>.
              </div>
              <div>
                <label className="text-[10px] font-black text-slate-400 uppercase block mb-1">Pindah ke Shift</label>
                <select
                  value={swapToOption}
                  onChange={(e) => setSwapToOption(e.target.value)}
                  className="w-full bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white"
                >
                  {divisionSchedules.map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.floor ? `${sc.floor} • ` : ''}{sc.name} ({sc.start_time}–{sc.end_time})
                    </option>
                  ))}
                  <option value="OFF">OFF (Libur)</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-black text-slate-400 uppercase block mb-1">Alasan Wajib Diisi</label>
                <textarea
                  rows={2}
                  required
                  value={swapReason}
                  onChange={(e) => setSwapReason(e.target.value)}
                  placeholder="Contoh: Tukar shift dengan rekan karena keperluan keluarga mendadak"
                  className="w-full bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setSwapTargetDate(null)} className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold">Batal</button>
                <button type="submit" disabled={swapSubmitting} className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-black">
                  {swapSubmitting ? 'Mengirim...' : 'Kirim ke Manager'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
