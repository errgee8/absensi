import React, { useMemo, useState, useEffect } from 'react';
import {
  Users,
  History,
  Edit3,
  AlertTriangle,
  Clock,
  MapPin,
  RefreshCw,
  CheckCircle2,
  XCircle
} from 'lucide-react';
import { getOperationalDateYMD, formatWitaTimeOnly } from '../../utils/time';
import { getShifts } from '../../utils/api';
import { readManagerCache, writeManagerCache } from '../../utils/managerLocalCache';

function getInitials(name = '') {
  return String(name)
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'ST';
}

function addDaysYmd(ymd, delta) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function formatLiveDuration(isoStart, nowMs) {
  if (!isoStart) return '00:00:00';
  const diff = Math.max(0, Math.floor((nowMs - new Date(isoStart).getTime()) / 1000));
  const h = String(Math.floor(diff / 3600)).padStart(2, '0');
  const m = String(Math.floor((diff % 3600) / 60)).padStart(2, '0');
  const s = String(diff % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export default function ManagerOverviewView({
  shifts = [],
  allStaffList = [],
  mangkirAlerts = [],
  approvedLeaveTodayKeys = new Set(),
  pendingLateCount = 0,
  pendingLeaveCount = 0,
  pendingOvertimeCount = 0,
  pendingPointsCount = 0,
  pendingSwapsCount = 0,
  onOpenStaffTrail,
  onEditShift,
  onNavigateTab,
  venue = 'ALL'
}) {
  const [nowMs, setNowMs] = useState(Date.now());
  const overviewCacheKey = `overview_14d_${venue || 'ALL'}`;
  const [recent14Shifts, setRecent14Shifts] = useState(() => readManagerCache(overviewCacheKey) || []);
  const [kpiFilter, setKpiFilter] = useState('ALL'); // 'ALL' | 'ON_DUTY' | 'ON_BREAK' | 'LATE'
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const todayYmd = getOperationalDateYMD();
  const yesterdayYmd = addDaysYmd(todayYmd, -1);
  const start14Ymd = addDaysYmd(todayYmd, -13);

  useEffect(() => {
    let active = true;
    const cached = readManagerCache(overviewCacheKey);
    if (Array.isArray(cached) && cached.length > 0) {
      setRecent14Shifts(cached);
    }
    getShifts({ startDate: start14Ymd, endDate: todayYmd, venue: venue || 'ALL' })
      .then((rows) => {
        if (active && Array.isArray(rows)) {
          setRecent14Shifts(rows);
          writeManagerCache(overviewCacheKey, rows);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [start14Ymd, todayYmd, venue, overviewCacheKey]);

  const combinedShifts = useMemo(() => {
    const map = new Map();
    for (const s of recent14Shifts) map.set(s.id, s);
    for (const s of shifts) map.set(s.id, s);
    return Array.from(map.values());
  }, [recent14Shifts, shifts]);

  const getShiftDate = (s) => s.date || s.shift_date || (s.checkin_time || s.check_in_time || '').slice(0, 10);
  const getCheckIn = (s) => s.checkin_time || s.check_in_time;
  const getCheckOut = (s) => s.checkout_time || s.check_out_time;
  const getVenue = (s) => s.staff_venue || s.venue || '';
  const getDivision = (s) => s.staff_division || s.division || 'Staff';

  const filteredShifts = useMemo(() => {
    if (!venue || venue === 'ALL') return combinedShifts;
    return combinedShifts.filter((s) => String(getVenue(s)).toLowerCase() === String(venue).toLowerCase());
  }, [combinedShifts, venue]);

  const todayShifts = useMemo(
    () => filteredShifts.filter((s) => getShiftDate(s) === todayYmd),
    [filteredShifts, todayYmd]
  );

  const activeOnDuty = useMemo(
    () => todayShifts.filter((s) => !getCheckOut(s)),
    [todayShifts]
  );

  const onBreakShifts = useMemo(
    () => activeOnDuty.filter((s) => s.break_status === 'ON_BREAK' || s.status === 'ON_BREAK' || s.active_break),
    [activeOnDuty]
  );

  const lateToday = useMemo(
    () => todayShifts.filter((s) => (s.flags || []).some((f) => f.includes('LATE') && !f.includes('CLEARED') && !f.includes('APPROVED'))),
    [todayShifts]
  );

  const lateYesterdayCount = useMemo(
    () =>
      filteredShifts.filter(
        (s) =>
          getShiftDate(s) === yesterdayYmd &&
          (s.flags || []).some((f) => f.includes('LATE') && !f.includes('CLEARED') && !f.includes('APPROVED'))
      ).length,
    [filteredShifts, yesterdayYmd]
  );

  const completedToday = useMemo(
    () => todayShifts.filter((s) => Boolean(getCheckOut(s))),
    [todayShifts]
  );

  const openAnomalies = useMemo(() => {
    const items = [];
    for (const s of filteredShifts.slice(0, 120)) {
      const flags = s.flags || [];
      const ci = getCheckIn(s);
      const tm = ci ? formatWitaTimeOnly(ci) : '—';
      const dist = s.checkin_distance ?? s.check_in_distance ?? 0;
      if (flags.includes('FLAG_FACE_MISMATCH')) {
        items.push({
          id: `face_${s.id}`,
          kind: 'dng',
          icon: AlertTriangle,
          title: 'Face mismatch saat check-in',
          desc: `${s.staff_name || 'Staf'} · kemiripan ${s.face_recog_similarity ?? '?'}%`,
          when: tm,
          staffId: s.staff_id,
          staffName: s.staff_name
        });
      }
      if (flags.includes('FLAG_BREAK_EXCEEDED')) {
        items.push({
          id: `brk_${s.id}`,
          kind: 'wrn',
          icon: Clock,
          title: 'Istirahat melebihi batas',
          desc: `${s.staff_name || 'Staf'} · ${getVenue(s)}`,
          when: tm,
          staffId: s.staff_id,
          staffName: s.staff_name
        });
      }
      if (flags.includes('FLAG_OUT_OF_GEOFENCE')) {
        items.push({
          id: `geo_${s.id}`,
          kind: 'blu',
          icon: MapPin,
          title: 'Check-in di luar geofence',
          desc: `${s.staff_name || 'Staf'} · ${Math.round(dist)}m dari venue`,
          when: tm,
          staffId: s.staff_id,
          staffName: s.staff_name
        });
      }
      if (flags.includes('FLAG_OFFLINE_SYNC')) {
        items.push({
          id: `sync_${s.id}`,
          kind: 'blu',
          icon: RefreshCw,
          title: 'Absensi offline tersinkron',
          desc: `${s.staff_name || 'Staf'} · tersinkron ke server`,
          when: tm,
          staffId: s.staff_id,
          staffName: s.staff_name
        });
      }
    }
    return items.slice(0, 5);
  }, [filteredShifts]);

  const bars14 = useMemo(() => {
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const ymd = addDaysYmd(todayYmd, -i);
      const dayShifts = filteredShifts.filter((s) => getShiftDate(s) === ymd);
      const late = dayShifts.filter((s) => (s.flags || []).some((f) => f.includes('LATE') && !f.includes('CLEARED'))).length;
      const onTime = Math.max(0, dayShifts.length - late);
      const total = dayShifts.length;
      days.push({
        ymd,
        label: i === 0 ? 'Hari' : String(parseInt(ymd.slice(8, 10), 10)),
        onTime,
        late,
        total,
        isToday: i === 0
      });
    }
    const maxTotal = Math.max(1, ...days.map((d) => d.total));
    return days.map((d) => ({
      ...d,
      heightPct: Math.max(d.total > 0 ? 18 : 6, Math.round((d.total / maxTotal) * 95)),
      onTimePct: d.total > 0 ? Math.round((d.onTime / d.total) * 100) : 100,
      latePct: d.total > 0 ? Math.round((d.late / d.total) * 100) : 0
    }));
  }, [filteredShifts, todayYmd]);

  const trendPoints = useMemo(() => {
    const pts = bars14.map((d, idx) => {
      const rate = d.total > 0 ? (d.onTime / d.total) * 100 : 100;
      const x = Math.round((idx / 13) * 552);
      const y = Math.round(140 - (rate / 100) * 115);
      return `${x},${y}`;
    });
    return pts.join(' ');
  }, [bars14]);

  const leaveCountToday = approvedLeaveTodayKeys.size || 0;
  const alpaCount = mangkirAlerts.length || 0;
  const totalDonut = Math.max(1, activeOnDuty.length + completedToday.length + alpaCount + leaveCountToday);
  const C = 339.3;
  const segRun = (activeOnDuty.length / totalDonut) * C;
  const segDone = (completedToday.length / totalDonut) * C;
  const segAbs = (alpaCount / totalDonut) * C;
  const segLeave = (leaveCountToday / totalDonut) * C;

  const staffLookup = useMemo(() => {
    const m = new Map();
    for (const st of allStaffList) {
      if (st.id) m.set(String(st.id), st);
      if (st.uuid) m.set(String(st.uuid), st);
    }
    return m;
  }, [allStaffList]);

  const tableRows = useMemo(() => {
    let list = [...activeOnDuty, ...completedToday];
    if (kpiFilter === 'ON_DUTY') list = activeOnDuty;
    else if (kpiFilter === 'ON_BREAK') list = onBreakShifts;
    else if (kpiFilter === 'LATE') list = lateToday;
    return list;
  }, [activeOnDuty, completedToday, onBreakShifts, lateToday, kpiFilter]);

  const pendingDecisions = [
    { key: 'LEAVE', label: 'Izin & Cuti Menunggu', count: pendingLeaveCount, color: '#0E7C5B', abbr: 'IZ' },
    { key: 'OVERTIME', label: 'Pengajuan Lembur', count: pendingOvertimeCount, color: '#175CD3', abbr: 'LB' },
    { key: 'LATE_REVIEW', label: 'Review Keterlambatan', count: pendingLateCount, color: '#B54708', abbr: 'TL' },
    { key: 'POINT', label: 'Review / Sanggahan Poin', count: pendingPointsCount, color: '#6941C6', abbr: 'PN' },
    { key: 'SWAPS', label: 'Tukar Shift', count: pendingSwapsCount, color: '#3D434D', abbr: 'TS' }
  ].filter((d) => d.count > 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="mc-kpis">
        <button
          type="button"
          onClick={() => setKpiFilter((f) => (f === 'ON_DUTY' ? 'ALL' : 'ON_DUTY'))}
          className={`mc-kpi text-left cursor-pointer transition hover:border-[#0E7C5B] ${kpiFilter === 'ON_DUTY' ? 'ring-2 ring-[#0E7C5B]' : ''}`}
        >
          <div className="l">Sedang bertugas</div>
          <div className="v">{activeOnDuty.length}</div>
          <div className="d up">{todayShifts.length} total absen hari ini · Klik filter</div>
        </button>
        <button
          type="button"
          onClick={() => setKpiFilter((f) => (f === 'ON_BREAK' ? 'ALL' : 'ON_BREAK'))}
          className={`mc-kpi text-left cursor-pointer transition hover:border-[#B54708] ${kpiFilter === 'ON_BREAK' ? 'ring-2 ring-[#B54708]' : ''}`}
        >
          <div className="l">Sedang istirahat</div>
          <div className="v">{onBreakShifts.length}</div>
          <div className="d flat">Monitor break aktif · Klik filter</div>
        </button>
        <button
          type="button"
          onClick={() => setKpiFilter((f) => (f === 'LATE' ? 'ALL' : 'LATE'))}
          className={`mc-kpi text-left cursor-pointer transition hover:border-[#B54708] ${kpiFilter === 'LATE' ? 'ring-2 ring-[#B54708]' : ''}`}
        >
          <div className="l">Telat hari ini</div>
          <div className="v">{lateToday.length}</div>
          <div className={`d ${lateToday.length > lateYesterdayCount ? 'down' : 'flat'}`}>
            Kemarin: {lateYesterdayCount} · Klik filter
          </div>
        </button>
        <button
          type="button"
          onClick={() => onNavigateTab('LEAVE')}
          className="mc-kpi text-left cursor-pointer transition hover:border-[#175CD3]"
        >
          <div className="l">Izin / tidak hadir</div>
          <div className="v">{leaveCountToday + alpaCount}</div>
          <div className="d flat">{leaveCountToday} izin · {alpaCount} alpa · Buka</div>
        </button>
        <button
          type="button"
          onClick={() => onNavigateTab('AUDIT')}
          className={`mc-kpi text-left cursor-pointer transition hover:border-[#D92D20] ${openAnomalies.length > 0 ? 'alert' : ''}`}
        >
          <div className="l">Anomali terbuka</div>
          <div className="v">{openAnomalies.length}</div>
          <div className={`d ${openAnomalies.length > 0 ? 'down' : 'up'}`}>
            {openAnomalies.length > 0 ? 'Klik untuk review' : 'Semua aman'}
          </div>
        </button>
      </div>

      <div className="mc-grid">
        <div className="flex flex-col gap-4 min-w-0">
          <div className="mc-card mc-panel">
            <div className="mc-panel-head">
              <span className="mc-lbl">Kehadiran 14 hari terakhir</span>
              <span className="hint">Data langsung dari log absensi</span>
            </div>
            <div className="flex items-end gap-1.5 h-[140px] pt-1">
              {bars14.map((b) => (
                <div
                  key={b.ymd}
                  className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end"
                  title={`${b.ymd}: ${b.onTime} tepat, ${b.late} telat`}
                >
                  <div
                    className="w-full max-w-[28px] flex flex-col-reverse rounded-[6px] overflow-hidden"
                    style={{ height: `${b.heightPct}%` }}
                  >
                    <i className="block" style={{ height: `${b.onTimePct}%`, background: 'var(--mc-accent)' }} />
                    {b.latePct > 0 && (
                      <i className="block" style={{ height: `${b.latePct}%`, background: '#E8A33D' }} />
                    )}
                  </div>
                  <span
                    className={`text-[10px] font-semibold ${
                      b.isToday ? 'text-[#0A5C44] font-extrabold' : 'text-[#A6ADB7]'
                    }`}
                  >
                    {b.label}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex gap-4 mt-3 text-[11.5px] font-semibold text-[#3D434D]">
              <span><i className="inline-block w-2.5 h-2.5 rounded-[3px] mr-1.5 align-[-1px]" style={{ background: 'var(--mc-accent)' }} />Hadir tepat waktu</span>
              <span><i className="inline-block w-2.5 h-2.5 rounded-[3px] mr-1.5 align-[-1px]" style={{ background: '#E8A33D' }} />Telat / pulang cepat</span>
            </div>
          </div>

          <div className="mc-card mc-panel">
            <div className="mc-panel-head">
              <span className="mc-lbl">Tren ketepatan waktu (%)</span>
              <span className="hint">Target minimal 90%</span>
            </div>
            <svg viewBox="0 0 560 150" preserveAspectRatio="none" className="w-full h-[130px] block">
              <line x1="0" y1="30" x2="560" y2="30" stroke="#EEF0F3" strokeWidth="1" />
              <line x1="0" y1="70" x2="560" y2="70" stroke="#EEF0F3" strokeWidth="1" />
              <line x1="0" y1="110" x2="560" y2="110" stroke="#EEF0F3" strokeWidth="1" />
              <line x1="0" y1="145" x2="560" y2="145" stroke="#E6E8EC" strokeWidth="1" />
              <line x1="0" y1="38" x2="560" y2="38" stroke="#0E7C5B" strokeWidth="1" strokeDasharray="5 5" opacity=".45" />
              <polyline
                points={trendPoints}
                fill="none"
                stroke="#0E7C5B"
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </svg>
            <div className="flex justify-between text-[10.5px] text-[#A6ADB7] mt-1.5">
              <span>{bars14[0]?.ymd}</span>
              <span>{bars14[6]?.ymd}</span>
              <span>{bars14[13]?.ymd}</span>
            </div>
          </div>

          <div className="mc-card">
            <div className="mc-panel">
              <div className="mc-panel-head">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="mc-lbl">
                    Staff berjalan hari ini ({tableRows.length})
                  </span>
                  {kpiFilter !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => setKpiFilter('ALL')}
                      className="text-[11px] font-bold text-[#0A5C44] bg-[#E7F4EF] px-2 py-0.5 rounded-full cursor-pointer"
                    >
                      Filter: {kpiFilter === 'ON_DUTY' ? 'Bertugas' : kpiFilter === 'ON_BREAK' ? 'Istirahat' : 'Telat'} ×
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab('STAFF_DIRECTORY')}
                  className="mc-ghost acc"
                >
                  <Users className="w-3.5 h-3.5" />
                  Semua staf
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="mc-table">
                  <thead>
                    <tr>
                      <th>Staf</th>
                      <th>Masuk</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tableRows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="text-center text-xs text-[#7A828E] py-6">
                          Tidak ada staf pada filter ini.
                        </td>
                      </tr>
                    ) : (
                      tableRows.map((s) => {
                        const staffObj = staffLookup.get(String(s.staff_id)) || {
                          id: s.staff_id,
                          name: s.staff_name,
                          venue: getVenue(s),
                          division: getDivision(s)
                        };
                        const ci = getCheckIn(s);
                        const co = getCheckOut(s);
                        const photoUrl = s.staff_profile_photo_url || s.checkin_photo || s.break_start_photo;
                        const isLate = (s.flags || []).some((f) => f.includes('LATE') && !f.includes('CLEARED'));
                        const isDone = Boolean(co);
                        const isBreak = !isDone && (s.break_status === 'ON_BREAK' || s.status === 'ON_BREAK');
                        return (
                          <tr key={s.id}>
                            <td>
                              <div
                                onClick={() => onOpenStaffTrail(staffObj)}
                                className="flex items-center gap-2.5 min-w-0 cursor-pointer"
                              >
                                <span className="mc-ava" style={{ width: 32, height: 32, fontSize: 10.5 }}>
                                  {photoUrl ? (
                                    <img
                                      src={photoUrl}
                                      alt={s.staff_name}
                                      className="w-full h-full object-cover"
                                      onError={(e) => {
                                        e.currentTarget.style.display = 'none';
                                      }}
                                    />
                                  ) : (
                                    getInitials(s.staff_name)
                                  )}
                                </span>
                                <div className="min-w-0">
                                  <b className="block text-[13px] font-bold leading-tight truncate">{s.staff_name}</b>
                                  <small className="block text-[11px] text-[#7A828E] truncate">
                                    {getDivision(s)} · {getVenue(s) || '-'}
                                  </small>
                                </div>
                              </div>
                            </td>
                            <td className="mc-num text-xs whitespace-nowrap">
                              <div>{ci ? formatWitaTimeOnly(ci).replace(' WITA', '') : '—'}</div>
                              <div className="text-[10.5px] text-[#7A828E]">{s.shift_name || `Shift ${s.shift_number || 1}`}</div>
                            </td>
                            <td>
                              {isDone ? (
                                <span className="mc-tag done">
                                  <span className="dot" />
                                  Selesai {formatWitaTimeOnly(co)}
                                </span>
                              ) : isBreak ? (
                                <span className="mc-tag brk">
                                  <span className="dot" />
                                  Istirahat
                                </span>
                              ) : isLate ? (
                                <span className="mc-tag late">
                                  <span className="dot" />
                                  Telat · {formatLiveDuration(ci, nowMs)}
                                </span>
                              ) : (
                                <span className="mc-tag run">
                                  <span className="dot" />
                                  Bertugas <span className="mc-num">{formatLiveDuration(ci, nowMs)}</span>
                                </span>
                              )}
                            </td>
                            <td>
                              <div className="flex gap-1.5 justify-end">
                                <button
                                  type="button"
                                  className="mc-ghost"
                                  onClick={() => onOpenStaffTrail(staffObj)}
                                >
                                  <History className="w-3.5 h-3.5" />
                                  Jejak
                                </button>
                                <button
                                  type="button"
                                  className="mc-ghost"
                                  onClick={() => onEditShift && onEditShift(s)}
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  Edit
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-4 min-w-0">
          <div className="mc-card mc-panel">
            <div className="mc-panel-head">
              <span className="mc-lbl">Status shift hari ini</span>
            </div>
            <div className="flex items-center gap-4">
              <div className="relative w-[132px] h-[132px] shrink-0">
                <svg width="132" height="132" viewBox="0 0 132 132" style={{ transform: 'rotate(-90deg)' }}>
                  <circle cx="66" cy="66" r="54" fill="none" stroke="#EEF0F3" strokeWidth="14" />
                  <circle cx="66" cy="66" r="54" fill="none" stroke="#0E7C5B" strokeWidth="14" strokeDasharray={`${segRun} ${C}`} strokeDashoffset="0" />
                  <circle cx="66" cy="66" r="54" fill="none" stroke="#E8A33D" strokeWidth="14" strokeDasharray={`${segDone} ${C}`} strokeDashoffset={-segRun} />
                  <circle cx="66" cy="66" r="54" fill="none" stroke="#D92D20" strokeWidth="14" strokeDasharray={`${segAbs} ${C}`} strokeDashoffset={-(segRun + segDone)} />
                  <circle cx="66" cy="66" r="54" fill="none" stroke="#175CD3" strokeWidth="14" strokeDasharray={`${segLeave} ${C}`} strokeDashoffset={-(segRun + segDone + segAbs)} />
                </svg>
                <div className="absolute inset-0 grid place-items-center text-center">
                  <div>
                    <b className="mc-num text-2xl font-semibold block leading-none">{todayShifts.length}</b>
                    <span className="text-[10px] font-semibold text-[#7A828E]">total absen</span>
                  </div>
                </div>
              </div>
              <ul className="flex-1 m-0 p-0 list-none text-[12.5px] text-[#3D434D]">
                <li className="flex items-center gap-2 py-1"><i className="w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ background: '#0E7C5B' }} />Bertugas<span className="ml-auto mc-num font-semibold text-[#171B21]">{activeOnDuty.length}</span></li>
                <li className="flex items-center gap-2 py-1"><i className="w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ background: '#E8A33D' }} />Selesai<span className="ml-auto mc-num font-semibold text-[#171B21]">{completedToday.length}</span></li>
                <li className="flex items-center gap-2 py-1"><i className="w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ background: '#D92D20' }} />Alpa / Mangkir<span className="ml-auto mc-num font-semibold text-[#171B21]">{alpaCount}</span></li>
                <li className="flex items-center gap-2 py-1"><i className="w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ background: '#175CD3' }} />Izin / Cuti<span className="ml-auto mc-num font-semibold text-[#171B21]">{leaveCountToday}</span></li>
              </ul>
            </div>
          </div>

          <div className="mc-card mc-panel">
            <div className="mc-panel-head">
              <span className="mc-lbl">Anomali terbaru</span>
              <button type="button" className="mc-ghost" onClick={() => onNavigateTab('AUDIT')}>
                Semua
              </button>
            </div>
            {openAnomalies.length === 0 ? (
              <p className="text-xs text-[#7A828E] py-3">Tidak ada anomali terbaru.</p>
            ) : (
              <ul className="m-0 p-0 list-none">
                {openAnomalies.map((a) => {
                  const Icon = a.icon;
                  const wrapCls =
                    a.kind === 'dng'
                      ? 'bg-[#FEECEB] text-[#D92D20]'
                      : a.kind === 'wrn'
                      ? 'bg-[#FDF2E4] text-[#B54708]'
                      : 'bg-[#EAF1FB] text-[#175CD3]';
                  return (
                    <li
                      key={a.id}
                      onClick={() => a.staffId && onOpenStaffTrail({ id: a.staffId, name: a.staffName })}
                      className="flex gap-2.5 py-2.5 border-b border-[#EEF0F3] last:border-0 items-start cursor-pointer hover:bg-[#FAFBFC] rounded-lg px-1 transition"
                    >
                      <span className={`w-7 h-7 rounded-[9px] grid place-items-center shrink-0 ${wrapCls}`}>
                        <Icon className="w-4 h-4" />
                      </span>
                      <span className="flex-1 min-w-0">
                        <b className="block text-[12.5px] font-bold">{a.title}</b>
                        <small className="block text-[11.5px] text-[#7A828E] truncate">{a.desc}</small>
                      </span>
                      <span className="mc-num text-[11px] text-[#A6ADB7] pt-0.5 shrink-0">{a.when}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="mc-card mc-panel">
            <div className="mc-panel-head">
              <span className="mc-lbl">Menunggu keputusan Anda</span>
            </div>
            {pendingDecisions.length === 0 ? (
              <div className="flex items-center gap-2 text-xs text-[#0A5C44] bg-[#E7F4EF] px-3 py-2.5 rounded-lg font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Semua pengajuan sudah diproses.
              </div>
            ) : (
              <table className="mc-table">
                <tbody>
                  {pendingDecisions.map((item) => (
                    <tr key={item.key}>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <span className="mc-ava" style={{ width: 30, height: 30, fontSize: 10.5, background: item.color }}>
                            {item.abbr}
                          </span>
                          <div>
                            <b className="block text-[13px] font-bold">{item.label}</b>
                            <small className="block text-[11px] text-[#7A828E]">{item.count} menunggu review</small>
                          </div>
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          onClick={() => onNavigateTab(item.key)}
                          className="mc-ghost acc"
                        >
                          Buka ({item.count})
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
