import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Map as MapIcon,
  Save,
  RotateCcw,
  Plus,
  Trash2,
  Move,
  MousePointerClick,
  Check,
  Users,
  CheckCircle2,
  Calendar,
  Layers,
  Sparkles,
  Clock,
  AlertTriangle,
  Copy,
  RefreshCw
} from 'lucide-react';
import { getFloorPlan, saveFloorPlan, approveFloorPlan, getRosterWeek, getFloorPlanPendingCount, subscribeRealtimeEvents, isLuckyCatServer } from '../../utils/api';
import { getOperationalDateYMD } from '../../utils/time';
import {
  FLOOR_CONFIGS,
  STATION_COLORS,
  STATION_NOTE_PRESETS,
  computeAdaptiveStations,
  normalizeFloorKey,
  normalizeShiftBucket,
  getWeekDatesFromYMD,
  shiftYMD
} from '../../utils/floorPlanConfig';
import FloorPlanSvgCanvas from '../Common/FloorPlanSvgCanvas';
import { showToast } from '../Common/Toast';

export default function FloorPlanTab({ adminAuth, staffList = [], isReadOnly = false, isActive = true, onPendingChange = null }) {
  const [activeFloor, setActiveFloor] = useState('lt3');
  const [mode, setMode] = useState('SCHEDULE');
  const [presetCount, setPresetCount] = useState('MAIN');
  const [selectedDate, setSelectedDate] = useState(() => getOperationalDateYMD());
  const [selectedShift, setSelectedShift] = useState('night');
  const [store, setStore] = useState(null);
  const [pendingItems, setPendingItems] = useState([]);
  const [stations, setStations] = useState(FLOOR_CONFIGS.lt3.defaultStations);
  const [selectedStationId, setSelectedStationId] = useState('st_1');
  const [rosterInfo, setRosterInfo] = useState({ total: 0, excluded: 0, activeNames: [], activeStaff: [], excludedStaff: [] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [showNodePicker, setShowNodePicker] = useState(false);

  const floorConfig = FLOOR_CONFIGS[activeFloor] || FLOOR_CONFIGS.lt3;
  const scheduleKey = `${selectedDate}_${selectedShift}`;
  const currentSchedule = store?.schedules?.[scheduleKey] || null;
  const scheduleStatus = currentSchedule?.status || 'DRAFT';

  const lcStaff = useMemo(
    () =>
      (staffList || [])
        .filter((s) => s.is_active !== 0 && isLuckyCatServer(s.venue, s.division))
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))),
    [staffList]
  );

  const loadPendingItems = useCallback(async () => {
    try {
      const res = await getFloorPlanPendingCount();
      const list = Array.isArray(res?.items) ? res.items : [];
      setPendingItems(list);
      if (onPendingChange) onPendingChange(list.length);
    } catch {}
  }, [onPendingChange]);

  const loadData = useCallback(async (floorKey) => {
    setLoading(true);
    try {
      const fp = await getFloorPlan(floorKey);
      setStore(fp || { floor: floorKey, stations: [], defaultStations: [], schedules: {} });
    } catch {
      setStore({ floor: floorKey, stations: [], defaultStations: [], schedules: {} });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData(activeFloor);
    loadPendingItems();
  }, [activeFloor, loadData, loadPendingItems]);

  useEffect(() => {
    if (isActive) {
      loadData(activeFloor);
      loadPendingItems();
    }
  }, [isActive, activeFloor, loadData, loadPendingItems]);

  useEffect(() => {
    const unsub = subscribeRealtimeEvents((evt) => {
      if (evt?.type === 'FLOOR_PLAN_UPDATE' || evt?.event === 'FLOOR_PLAN_UPDATE') {
        loadData(activeFloor);
        loadPendingItems();
      }
    });
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, [activeFloor, loadData, loadPendingItems]);

  useEffect(() => {
    let mounted = true;
    const d = new Date(`${selectedDate}T00:00:00Z`);
    const day = d.getUTCDay();
    const diff = (day === 0 ? -6 : 1) - day;
    d.setUTCDate(d.getUTCDate() + diff);
    const weekStart = d.toISOString().slice(0, 10);

    getRosterWeek(weekStart)
      .then((res) => {
        if (!mounted || !res) return;
        const entriesByStaff = res.entriesByStaff || {};
        const activeStaff = [];
        const excludedStaff = [];
        let excluded = 0;

        lcStaff.forEach((st) => {
          const cell = entriesByStaff[String(st.id)]?.[selectedDate] || (st.uuid ? entriesByStaff[String(st.uuid)]?.[selectedDate] : null);
          if (!cell) return;
          const labelLow = String(cell.shift_label || cell.shiftLabel || cell.label || '').toLowerCase();
          const noteLow = String(cell.notes || cell.note || '').toLowerCase();
          const isOff = cell.is_off === 1 || cell.isOff || labelLow.includes('off') || labelLow.includes('libur');
          if (isOff) return;
          const rFloor = normalizeFloorKey(cell.floor || cell.location || labelLow);
          if (rFloor !== activeFloor) return;
          const rShift = normalizeShiftBucket(`${labelLow} ${cell.start_time || ''}`);
          if (rShift !== selectedShift) return;

          const isAlpha = labelLow.includes('alpha') || labelLow.includes('alpa') || noteLow.includes('alpha');
          const isLeave = labelLow.includes('izin') || labelLow.includes('sakit') || labelLow.includes('cuti') || Boolean(cell.leaveApproved || cell.leave_status === 'APPROVED');
          if (isAlpha || isLeave) {
            excluded += 1;
            excludedStaff.push({
              name: st.name,
              reason: isAlpha ? 'Alpha' : 'Izin/Sakit ACC'
            });
            return;
          }
          activeStaff.push({ id: st.id, name: st.name, division: st.division || 'Server' });
        });

        setRosterInfo({
          total: activeStaff.length + excluded,
          excluded,
          activeNames: activeStaff.map((x) => x.name),
          activeStaff,
          excludedStaff
        });
      })
      .catch(() => {
        if (mounted) setRosterInfo({ total: 0, excluded: 0, activeNames: [], activeStaff: [], excludedStaff: [] });
      });
    return () => {
      mounted = false;
    };
  }, [activeFloor, selectedDate, selectedShift, lcStaff]);

  const templateStations = useMemo(() => {
    const saved = store?.defaultStations?.length ? store.defaultStations : store?.stations;
    return Array.isArray(saved) && saved.length > 0 ? saved : floorConfig.defaultStations;
  }, [store, floorConfig]);

  const defaultPresets = useMemo(
    () => (store?.defaultPresets && typeof store.defaultPresets === 'object' ? store.defaultPresets : {}),
    [store]
  );

  useEffect(() => {
    if (!store) return;
    if (mode === 'DEFAULT') {
      if (presetCount !== 'MAIN') {
        const preset = defaultPresets[String(presetCount)];
        const base = Array.isArray(preset) && preset.length > 0
          ? preset
          : computeAdaptiveStations(templateStations, Number(presetCount));
        setStations(base);
        setSelectedStationId(base[0]?.id || 'st_1');
      } else {
        setStations(templateStations);
        setSelectedStationId(templateStations[0]?.id || 'st_1');
      }
    } else {
      const sch = store.schedules?.[scheduleKey];
      if (sch?.stations?.length) {
        setStations(sch.stations);
        setSelectedStationId(sch.stations[0].id);
      } else {
        const targetCount = rosterInfo.activeStaff.length > 0 ? rosterInfo.activeStaff.length : templateStations.length;
        const adaptive = computeAdaptiveStations(templateStations, targetCount, null, defaultPresets);
        setStations(adaptive);
        setSelectedStationId(adaptive[0]?.id || 'st_1');
      }
    }
    setDirty(false);
  }, [store, mode, presetCount, scheduleKey, templateStations, defaultPresets, rosterInfo.activeStaff.length]);

  const handleSwitchFloor = (nextFloor) => {
    if (nextFloor === activeFloor) return;
    if (dirty && !window.confirm(`Perubahan di ${floorConfig.label} belum disimpan. Pindah lantai tanpa menyimpan?`)) {
      return;
    }
    setActiveFloor(nextFloor);
  };

  const handleMoveStation = (id, nx, ny) => {
    if (isReadOnly) return;
    setStations((prev) => prev.map((s) => (s.id === id ? { ...s, x: nx, y: ny } : s)));
    setDirty(true);
  };

  const toggleTargetOnSelected = (nodeId) => {
    if (isReadOnly) return;
    setStations((prev) =>
      prev.map((st) => {
        if (st.id !== selectedStationId) return st;
        const exists = (st.targets || []).includes(nodeId);
        return {
          ...st,
          targets: exists ? st.targets.filter((t) => t !== nodeId) : [...(st.targets || []), nodeId]
        };
      })
    );
    setDirty(true);
  };

  const handleAddStation = () => {
    if (isReadOnly) return;
    const idx = stations.length + 1;
    const newId = `st_${Date.now()}`;
    const nextStation = {
      id: newId,
      name: `STATION ${idx}`,
      color: STATION_COLORS[(idx - 1) % STATION_COLORS.length],
      x: 560,
      y: 340,
      staffName: '',
      staffId: null,
      targets: []
    };
    setStations((prev) => [...prev, nextStation]);
    setSelectedStationId(newId);
    setDirty(true);
  };

  const handleDeleteStation = (id) => {
    if (isReadOnly || stations.length <= 1) return;
    const next = stations.filter((s) => s.id !== id);
    setStations(next);
    if (selectedStationId === id && next[0]) setSelectedStationId(next[0].id);
    setDirty(true);
  };

  const handleApplyAdaptive = () => {
    if (isReadOnly || rosterInfo.activeStaff.length === 0) return;
    const adapted = computeAdaptiveStations(templateStations, rosterInfo.activeStaff.length, stations, defaultPresets);
    const withSuggestedNames = adapted.map((st, idx) => {
      if (st.staffName && rosterInfo.activeStaff.some((s) => s.name.toLowerCase() === st.staffName.toLowerCase())) {
        return st;
      }
      const alreadyUsed = new Set(adapted.map((x) => (x.staffName || '').toLowerCase()).filter(Boolean));
      const nextPerson = rosterInfo.activeStaff.find((s) => !alreadyUsed.has(s.name.toLowerCase())) || rosterInfo.activeStaff[idx];
      return {
        ...st,
        staffName: nextPerson?.name || '',
        staffId: nextPerson?.id || null
      };
    });
    setStations(withSuggestedNames);
    setDirty(true);
    const usedPreset = Boolean(defaultPresets[String(rosterInfo.activeStaff.length)]);
    showToast(
      usedPreset
        ? `Diterapkan Preset ${rosterInfo.activeStaff.length} Station sesuai roster aktif.`
        : `Station disesuaikan otomatis menjadi ${rosterInfo.activeStaff.length} sesuai roster aktif.`,
      'info'
    );
  };

  const handleCopyFromDate = (deltaDays, label) => {
    if (isReadOnly) return;
    const srcDate = shiftYMD(selectedDate, deltaDays);
    const srcKey = `${srcDate}_${selectedShift}`;
    const src = store?.schedules?.[srcKey];
    if (!src?.stations?.length) {
      showToast(`Belum ada denah tersimpan di ${label} (${srcDate}).`, 'info');
      return;
    }
    setStations(src.stations.map((s) => ({ ...s, targets: Array.isArray(s.targets) ? [...s.targets] : [] })));
    setSelectedStationId(src.stations[0]?.id || 'st_1');
    setDirty(true);
    showToast(`Berhasil menyalin susunan station dari ${label} (${srcDate}) — klik Simpan / Publish.`, 'success');
  };

  const stationConflicts = useMemo(() => {
    if (mode !== 'SCHEDULE' || !rosterInfo.excludedStaff?.length) return [];
    const out = [];
    stations.forEach((st) => {
      const nameLow = String(st.staffName || '').trim().toLowerCase();
      if (!nameLow) return;
      const ex = rosterInfo.excludedStaff.find((e) => e.name.toLowerCase() === nameLow);
      if (ex) out.push({ stationName: st.name, staffName: st.staffName, reason: ex.reason });
    });
    return out;
  }, [mode, stations, rosterInfo.excludedStaff]);

  const handleResetDefault = () => {
    if (isReadOnly) return;
    const target = mode === 'DEFAULT'
      ? (presetCount === 'MAIN' ? floorConfig.defaultStations : computeAdaptiveStations(floorConfig.defaultStations, Number(presetCount)))
      : computeAdaptiveStations(templateStations, rosterInfo.activeStaff.length || templateStations.length, null, defaultPresets);
    setStations(target);
    setSelectedStationId(target[0]?.id || 'st_1');
    setDirty(true);
    showToast('Dikembalikan ke layout default — klik Simpan untuk menerapkan.', 'info');
  };

  const handleSave = async () => {
    if (isReadOnly) return;
    const pin = adminAuth?.pin || sessionStorage.getItem('manager_pin') || '';
    setSaving(true);
    try {
      if (mode === 'DEFAULT') {
        const res = await saveFloorPlan(
          { stations },
          pin,
          activeFloor,
          presetCount !== 'MAIN' ? { presetCount } : {}
        );
        if (res?.floorPlan) setStore(res.floorPlan);
        showToast(
          presetCount !== 'MAIN'
            ? `Preset ${presetCount} Station untuk ${floorConfig.label} berhasil disimpan!`
            : `Layout Default ${floorConfig.label} berhasil disimpan!`,
          'success'
        );
      } else {
        const res = await saveFloorPlan(
          {},
          pin,
          activeFloor,
          {
            scheduleKey,
            scheduleData: {
              date: selectedDate,
              shift: selectedShift,
              stations,
              status: scheduleStatus === 'APPROVED' ? 'APPROVED' : 'DRAFT'
            }
          }
        );
        if (res?.floorPlan) setStore(res.floorPlan);
        showToast(`Perubahan denah ${floorConfig.label} (${selectedDate}) tersimpan!`, 'success');
      }
      setDirty(false);
    } catch (err) {
      showToast(err.message || 'Gagal menyimpan denah', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleApprovePublish = async () => {
    if (isReadOnly) return;
    const pin = adminAuth?.pin || sessionStorage.getItem('manager_pin') || '';
    setSaving(true);
    try {
      const res = await approveFloorPlan({
        floor: activeFloor,
        date: selectedDate,
        shift: selectedShift,
        stations,
        pin
      });
      if (res?.floorPlan) setStore(res.floorPlan);
      setDirty(false);
      loadPendingItems();
      showToast(`Denah ${floorConfig.label} (${selectedDate}) di-ACC & dipublish ke dashboard staf!`, 'success');
    } catch (err) {
      showToast(err.message || 'Gagal publish denah', 'error');
    } finally {
      setSaving(false);
    }
  };

  const selectedStation = stations.find((s) => s.id === selectedStationId) || stations[0];
  const ownerByNode = useMemo(() => {
    const map = new Map();
    stations.forEach((st) => {
      (st.targets || []).forEach((tid) => {
        if (!map.has(tid)) map.set(tid, []);
        map.get(tid).push(st);
      });
    });
    return map;
  }, [stations]);

  const statusMeta =
    scheduleStatus === 'APPROVED'
      ? { label: 'Published ke Staf', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' }
      : scheduleStatus === 'SUBMITTED'
      ? { label: 'Diajukan Captain — Menunggu ACC', cls: 'bg-amber-100 text-amber-800 border-amber-300' }
      : { label: 'Draft Internal', cls: 'bg-slate-100 text-slate-700 border-slate-300' };

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="bg-white border border-[#E7E5DE] rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#18181B] text-amber-400 flex items-center justify-center shrink-0">
              <MapIcon className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="text-base font-black text-[#18181B]">{floorConfig.headerTitle}</h3>
                <div className="inline-flex items-center rounded-xl bg-[#F4F3EE] p-0.5 border border-[#E7E5DE]">
                  {['lt1', 'lt3'].map((fk) => (
                    <button
                      key={fk}
                      type="button"
                      onClick={() => handleSwitchFloor(fk)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-black cursor-pointer transition ${
                        activeFloor === fk
                          ? 'bg-[#18181B] text-amber-400 shadow-xs'
                          : 'text-[#71716A] hover:text-[#18181B]'
                      }`}
                    >
                      {FLOOR_CONFIGS[fk].label}
                    </button>
                  ))}
                </div>
                <div className="inline-flex items-center rounded-xl bg-[#F4F3EE] p-0.5 border border-[#E7E5DE]">
                  <button
                    type="button"
                    onClick={() => setMode('SCHEDULE')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer inline-flex items-center gap-1 transition ${
                      mode === 'SCHEDULE' ? 'bg-white text-[#18181B] shadow-xs' : 'text-[#71716A]'
                    }`}
                  >
                    <Calendar className="w-3 h-3" /> Jadwal Tanggal
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('DEFAULT')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer inline-flex items-center gap-1 transition ${
                      mode === 'DEFAULT' ? 'bg-white text-[#18181B] shadow-xs' : 'text-[#71716A]'
                    }`}
                  >
                    <Layers className="w-3 h-3" /> Layout Default
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-[#71716A] mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-1">
                  <Move className="w-3 h-3 text-blue-600" />
                  Drag titik Station
                </span>
                <span className="inline-flex items-center gap-1">
                  <MousePointerClick className="w-3 h-3 text-emerald-600" />
                  Klik meja/area untuk pasang/lepas panah
                </span>
              </p>
            </div>
          </div>

          {!isReadOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => { loadData(activeFloor); loadPendingItems(); }}
                className="px-2.5 py-2 rounded-xl bg-[#FAF9F6] hover:bg-[#EFECE4] border border-[#E7E5DE] text-xs font-bold text-[#52524B] inline-flex items-center gap-1 cursor-pointer"
                title="Muat ulang denah terbaru"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={handleAddStation}
                className="px-3 py-2 rounded-xl bg-[#FAF9F6] hover:bg-[#EFECE4] border border-[#E7E5DE] text-xs font-bold text-[#18181B] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah</span>
              </button>
              <button
                type="button"
                onClick={handleResetDefault}
                className="px-3 py-2 rounded-xl bg-[#FAF9F6] hover:bg-[#EFECE4] border border-[#E7E5DE] text-xs font-bold text-[#52524B] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className={`px-3.5 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition disabled:opacity-50 ${
                  dirty
                    ? 'bg-[#18181B] hover:bg-[#27272A] text-white shadow-md'
                    : 'bg-[#F4F3EE] text-[#52524B]'
                }`}
              >
                {dirty ? <Save className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                <span>{saving ? 'Menyimpan...' : dirty ? 'Simpan *' : 'Tersimpan'}</span>
              </button>
              {pendingItems.length > 0 && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-black text-amber-900 inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              Pengajuan Captain Menunggu ACC ({pendingItems.length}):
            </span>
            {pendingItems.map((it) => {
              const isCurrent = it.floor === activeFloor && it.date === selectedDate && it.shift === selectedShift && mode === 'SCHEDULE';
              return (
                <button
                  key={`${it.floor}_${it.date}_${it.shift}`}
                  type="button"
                  onClick={() => {
                    setMode('SCHEDULE');
                    setActiveFloor(it.floor);
                    setSelectedDate(it.date);
                    setSelectedShift(it.shift);
                  }}
                  className={`px-2.5 py-1 rounded-xl border text-[11px] font-black cursor-pointer transition ${
                    isCurrent
                      ? 'bg-[#18181B] text-amber-400 border-[#18181B]'
                      : 'bg-white hover:bg-amber-100 text-amber-950 border-amber-400'
                  }`}
                >
                  {it.floor === 'lt1' ? 'Lt. 1' : 'Lt. 3'} · {it.date} · {it.shift === 'night' ? 'Malam' : 'Pagi'} ({it.submittedBy})
                </button>
              );
            })}
          </div>
        )}

        {mode === 'SCHEDULE' && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleApprovePublish}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow-sm disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{scheduleStatus === 'APPROVED' ? 'Update Publish' : 'ACC & Publish'}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {pendingItems.length > 0 && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-black text-amber-900 inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              Pengajuan Captain Menunggu ACC ({pendingItems.length}):
            </span>
            {pendingItems.map((it) => {
              const isCurrent = it.floor === activeFloor && it.date === selectedDate && it.shift === selectedShift && mode === 'SCHEDULE';
              return (
                <button
                  key={`${it.floor}_${it.date}_${it.shift}`}
                  type="button"
                  onClick={() => {
                    setMode('SCHEDULE');
                    setActiveFloor(it.floor);
                    setSelectedDate(it.date);
                    setSelectedShift(it.shift);
                  }}
                  className={`px-2.5 py-1 rounded-xl border text-[11px] font-black cursor-pointer transition ${
                    isCurrent
                      ? 'bg-[#18181B] text-amber-400 border-[#18181B]'
                      : 'bg-white hover:bg-amber-100 text-amber-950 border-amber-400'
                  }`}
                >
                  {it.floor === 'lt1' ? 'Lt. 1' : 'Lt. 3'} · {it.date} · {it.shift === 'night' ? 'Malam' : 'Pagi'} ({it.submittedBy})
                </button>
              );
            })}
          </div>
        )}

        {mode === 'SCHEDULE' && (
          <div className="pt-3 border-t border-[#F0EFE9] space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedDate((d) => shiftYMD(d, -7))}
                  className="px-2 py-1 rounded-lg bg-[#F4F3EE] hover:bg-[#E7E5DE] font-black text-[#18181B] cursor-pointer"
                  title="Minggu Sebelumnya"
                >
                  ◀
                </button>
                {getWeekDatesFromYMD(selectedDate).map((wd) => {
                  const isActive = wd.date === selectedDate;
                  const keyMorning = `${wd.date}_morning`;
                  const keyNight = `${wd.date}_night`;
                  const hasSubmitted = store?.schedules?.[keyMorning]?.status === 'SUBMITTED' || store?.schedules?.[keyNight]?.status === 'SUBMITTED';
                  const hasApproved = store?.schedules?.[keyMorning]?.status === 'APPROVED' || store?.schedules?.[keyNight]?.status === 'APPROVED';
                  return (
                    <button
                      key={wd.date}
                      type="button"
                      onClick={() => setSelectedDate(wd.date)}
                      className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold cursor-pointer transition relative ${
                        isActive
                          ? 'bg-[#18181B] text-amber-400 border-[#18181B]'
                          : 'bg-[#FAF9F6] text-[#52524B] border-[#E7E5DE] hover:border-[#18181B]/40'
                      }`}
                    >
                      <span>{wd.dayName} {wd.dayNum}</span>
                      {(hasSubmitted || hasApproved) && (
                        <span
                          className={`ml-1 inline-block w-1.5 h-1.5 rounded-full ${
                            hasSubmitted ? 'bg-amber-400' : 'bg-emerald-500'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setSelectedDate((d) => shiftYMD(d, 7))}
                  className="px-2 py-1 rounded-lg bg-[#F4F3EE] hover:bg-[#E7E5DE] font-black text-[#18181B] cursor-pointer"
                  title="Minggu Berikutnya"
                >
                  ▶
                </button>
              </div>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="px-2.5 py-1 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl bg-[#F4F3EE] p-0.5 border border-[#E7E5DE]">
                  <button
                    type="button"
                    onClick={() => setSelectedShift('morning')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                      selectedShift === 'morning' ? 'bg-white text-[#18181B] shadow-xs' : 'text-[#71716A]'
                    }`}
                  >
                    Pagi (Shift 1)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedShift('night')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                      selectedShift === 'night' ? 'bg-white text-[#18181B] shadow-xs' : 'text-[#71716A]'
                    }`}
                  >
                    Malam (Shift 2)
                  </button>
                </div>
                <span className={`px-2.5 py-1 rounded-full text-[10.5px] font-black border inline-flex items-center gap-1 ${statusMeta.cls}`}>
                  {scheduleStatus === 'SUBMITTED' ? <Clock className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                  {statusMeta.label}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isReadOnly && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleCopyFromDate(-1, 'Kemarin')}
                      className="px-2.5 py-1 rounded-xl bg-[#FAF9F6] hover:bg-[#EFECE4] text-[#52524B] border border-[#E7E5DE] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Salin Kemarin</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyFromDate(-7, 'Minggu Lalu')}
                      className="px-2.5 py-1 rounded-xl bg-[#FAF9F6] hover:bg-[#EFECE4] text-[#52524B] border border-[#E7E5DE] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Salin Minggu Lalu</span>
                    </button>
                  </>
                )}
                <span className="px-2.5 py-1 rounded-xl bg-blue-50 text-blue-800 border border-blue-200 text-[11px] font-bold">
                  Roster Aktif: {rosterInfo.activeStaff.length} orang
                  {rosterInfo.excluded > 0 ? ` (${rosterInfo.total} terjadwal − ${rosterInfo.excluded} izin/alpha)` : ''}
                </span>
                {!isReadOnly && rosterInfo.activeStaff.length > 0 && rosterInfo.activeStaff.length !== stations.length && (
                  <button
                    type="button"
                    onClick={handleApplyAdaptive}
                    className="px-2.5 py-1 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Sesuaikan ({rosterInfo.activeStaff.length} Station)</span>
                  </button>
                )}
              </div>
            </div>

            {stationConflicts.length > 0 && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-bold text-rose-900">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>
                    Perlu penyesuaian: {stationConflicts.map((c) => `${c.staffName} (${c.stationName} · ${c.reason})`).join(', ')}. Silakan isi ulang atau klik Sesuaikan Station.
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {mode === 'DEFAULT' && (
          <div className="pt-3 border-t border-[#F0EFE9] space-y-2 text-[11px] font-semibold text-[#52524B]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-black text-[#18181B]">Preset Khusus Manager ({floorConfig.label}):</span>
                {[
                  { key: 'MAIN', label: 'Utama' },
                  { key: '3', label: '3 Station' },
                  { key: '4', label: '4 Station' },
                  { key: '5', label: '5 Station' },
                  { key: '6', label: '6 Station' }
                ].map((opt) => {
                  const hasSaved = opt.key !== 'MAIN' && Array.isArray(defaultPresets[opt.key]) && defaultPresets[opt.key].length > 0;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setPresetCount(opt.key)}
                      className={`px-2.5 py-1 rounded-xl border text-[11px] font-black cursor-pointer transition ${
                        presetCount === opt.key
                          ? 'bg-[#18181B] text-amber-400 border-[#18181B]'
                          : 'bg-[#FAF9F6] text-[#52524B] border-[#E7E5DE] hover:border-[#18181B]/40'
                      }`}
                    >
                      {opt.label}{hasSaved ? ' ✓' : ''}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              Atur susunan &amp; pembagian meja untuk setiap jumlah Server aktif. Hanya Manager yang dapat mengubah preset ini.
            </div>
          </div>
        )}
      </div>

      <div className="bg-[#11151d] border border-slate-800 rounded-2xl p-3 sm:p-4 shadow-xl overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-xs text-slate-400">Memuat denah {floorConfig.label}...</div>
        ) : (
          <FloorPlanSvgCanvas
            floorKey={activeFloor}
            stations={stations}
            selectedStationId={selectedStationId}
            onSelectStation={setSelectedStationId}
            onToggleTarget={toggleTargetOnSelected}
            onMoveStation={handleMoveStation}
            readOnly={isReadOnly}
          />
        )}
      </div>

      {selectedStation && (
        <div className="bg-white border border-[#E7E5DE] rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0EFE9] pb-3">
            <div className="flex items-center gap-2.5">
              <span className="w-3.5 h-3.5 rounded-full border border-black/20" style={{ background: selectedStation.color }} />
              <span className="text-sm font-black text-[#18181B]">{selectedStation.name}</span>
              <span className="text-xs font-bold text-[#71716A]">
                · {(selectedStation.targets || []).length} meja/area
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {currentSchedule?.submittedBy && mode === 'SCHEDULE' && (
                <span className="text-[11px] text-amber-700 font-semibold">
                  Diajukan: {currentSchedule.submittedBy}
                </span>
              )}
              {currentSchedule?.approvedBy && mode === 'SCHEDULE' && (
                <span className="text-[11px] text-emerald-700 font-semibold">
                  ACC: {currentSchedule.approvedBy}
                </span>
              )}
              {!isReadOnly && stations.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleDeleteStation(selectedStation.id)}
                  className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Hapus Station</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="text-[11px] font-bold text-[#71716A] block mb-1.5">Nama Station</label>
              <input
                type="text"
                disabled={isReadOnly}
                value={selectedStation.name}
                onChange={(e) => {
                  const v = e.target.value;
                  setStations((prev) => prev.map((s) => (s.id === selectedStation.id ? { ...s, name: v } : s)));
                  setDirty(true);
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B]"
              />
            </div>

            <div>
              <label className="text-[11px] font-bold text-[#71716A] block mb-1.5 flex items-center gap-1">
                <Users className="w-3.5 h-3.5" /> PIC / Staf Bertugas
              </label>
              <select
                disabled={isReadOnly}
                value={selectedStation.staffName || ''}
                onChange={(e) => {
                  const v = e.target.value;
                  const found = lcStaff.find((s) => s.name === v) || rosterInfo.activeStaff.find((s) => s.name === v);
                  setStations((prev) =>
                    prev.map((s) =>
                      s.id === selectedStation.id ? { ...s, staffName: v, staffId: found?.id || null } : s
                    )
                  );
                  setDirty(true);
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B]"
              >
                <option value="">— Belum ditentukan —</option>
                {rosterInfo.activeStaff.length > 0 && (
                  <optgroup label={`Terjadwal ${floorConfig.label} (${selectedShift === 'night' ? 'Malam' : 'Pagi'})`}>
                    {rosterInfo.activeStaff.map((st) => (
                      <option key={`ros_${st.name}`} value={st.name}>{st.name} ({st.division})</option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Semua Staf LuckyCat">
                  {lcStaff.map((st) => (
                    <option key={st.id} value={st.name}>{st.name} ({st.division})</option>
                  ))}
                </optgroup>
              </select>
            </div>

            <div>
              <label className="text-[11px] font-bold text-[#71716A] block mb-1.5">Warna Penanda</label>
              <div className="flex flex-wrap gap-2 pt-1">
                {STATION_COLORS.map((col) => (
                  <button
                    key={col}
                    type="button"
                    disabled={isReadOnly}
                    onClick={() => {
                      setStations((prev) => prev.map((s) => (s.id === selectedStation.id ? { ...s, color: col } : s)));
                      setDirty(true);
                    }}
                    className={`w-6 h-6 rounded-full cursor-pointer border-2 transition ${
                      selectedStation.color === col ? 'border-[#18181B] scale-110' : 'border-transparent opacity-75 hover:opacity-100'
                    }`}
                    style={{ background: col }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-[#F0EFE9] space-y-2 text-xs">
            <label className="text-[11px] font-bold text-[#71716A] block">
              Note / Peran Station (Opsional — mis. RUNNER)
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={isReadOnly}
                onClick={() => {
                  setStations((prev) => prev.map((s) => (s.id === selectedStation.id ? { ...s, note: '' } : s)));
                  setDirty(true);
                }}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border cursor-pointer transition ${
                  !selectedStation.note
                    ? 'bg-[#18181B] text-white border-[#18181B]'
                    : 'bg-[#FAF9F6] text-[#71716A] border-[#E7E5DE] hover:border-[#18181B]/40'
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
                    disabled={isReadOnly}
                    onClick={() => {
                      setStations((prev) => prev.map((s) => (s.id === selectedStation.id ? { ...s, note: preset } : s)));
                      setDirty(true);
                    }}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-black border cursor-pointer transition ${
                      active
                        ? 'bg-amber-400 text-slate-950 border-amber-500'
                        : 'bg-[#FAF9F6] text-[#52524B] border-[#E7E5DE] hover:border-amber-400'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
              <input
                type="text"
                disabled={isReadOnly}
                placeholder="Atau ketik note manual..."
                value={selectedStation.note || ''}
                onChange={(e) => {
                  const v = e.target.value;
                  setStations((prev) => prev.map((s) => (s.id === selectedStation.id ? { ...s, note: v } : s)));
                  setDirty(true);
                }}
                className="flex-1 min-w-[160px] max-w-[260px] px-3 py-1 rounded-xl border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B] text-[11px]"
              />
            </div>
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowNodePicker((v) => !v)}
              className="text-[11px] font-bold text-[#52524B] hover:text-[#18181B] underline underline-offset-4 cursor-pointer"
            >
              {showNodePicker ? 'Sembunyikan daftar meja/area' : `Atur meja/area via daftar (${(selectedStation.targets || []).length} dipilih)`}
            </button>

            {showNodePicker && (
              <div className="flex flex-wrap gap-1.5 mt-3">
                {floorConfig.nodes.map((node) => {
                  const active = (selectedStation.targets || []).includes(node.id);
                  const owners = ownerByNode.get(node.id) || [];
                  return (
                    <button
                      key={node.id}
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => toggleTargetOnSelected(node.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition ${
                        active
                          ? 'text-white border-transparent shadow-xs'
                          : 'bg-[#FAF9F6] text-[#52524B] border-[#E7E5DE] hover:border-[#18181B]/40'
                      }`}
                      style={active ? { background: selectedStation.color, color: '#0F172A' } : undefined}
                    >
                      <span>{active ? '✓ ' : ''}{node.label}</span>
                      {owners.length > 0 && (
                        <span className="inline-flex items-center gap-0.5">
                          {owners.map((ow) => (
                            <span
                              key={`btn_dot_${node.id}_${ow.id}`}
                              className="w-2 h-2 rounded-full border border-[#0F172A]/50"
                              style={{ background: ow.color }}
                              title={ow.name}
                            />
                          ))}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
