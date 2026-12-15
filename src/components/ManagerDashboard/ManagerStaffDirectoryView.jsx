import React, { useMemo, useState, useEffect } from 'react';
import { Search, Plus, History, Edit3, HardDriveDownload } from 'lucide-react';
import {
  getStaffList,
  getPoints,
  getSettings,
  getShifts,
  getLeaveRequests,
  getStaffDayAdjustments,
  getStaffAuditTrail
} from '../../utils/api';
import { getOperationalDateYMD, formatWitaTimeOnly } from '../../utils/time';
import { readManagerCache, writeManagerCache } from '../../utils/managerLocalCache';

function getInitials(name = '') {
  return String(name)
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'ST';
}

export default function ManagerStaffDirectoryView({
  shifts = [],
  venue = 'ALL',
  onOpenStaffTrail,
  onNavigateTab,
  isReadOnly = false
}) {
  const dirCacheKey = `staff_dir_${venue || 'ALL'}`;
  const initialCached = readManagerCache(dirCacheKey);

  const [staffList, setStaffList] = useState(() => initialCached?.staffList || []);
  const [monthShifts, setMonthShifts] = useState(() => initialCached?.monthShifts || []);
  const [pointsList, setPointsList] = useState(() => initialCached?.pointsList || []);
  const [streaksMap, setStreaksMap] = useState(() => initialCached?.streaksMap || {});
  const [profilesMap, setProfilesMap] = useState(() => initialCached?.profilesMap || {});
  const [search, setSearch] = useState('');
  const [divFilter, setDivFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL'); // 'ALL' | 'run' | 'brk' | 'late' | 'done' | 'off'
  const [sortBy, setSortBy] = useState('name'); // 'name' | 'status' | 'points' | 'late' | 'days' | 'streak' | 'lastActive'
  const [sortDir, setSortDir] = useState('asc');
  const [loading, setLoading] = useState(() => !initialCached);
  const [syncing, setSyncing] = useState(false);
  const [preloadingAll, setPreloadingAll] = useState(false);
  const [preloadProgress, setPreloadProgress] = useState('');

  const todayYmd = getOperationalDateYMD();
  const currentMonth = todayYmd.slice(0, 7);

  useEffect(() => {
    let active = true;
    const cached = readManagerCache(dirCacheKey);
    if (cached) {
      setStaffList(cached.staffList || []);
      setMonthShifts(cached.monthShifts || []);
      setPointsList(cached.pointsList || []);
      setStreaksMap(cached.streaksMap || {});
      setProfilesMap(cached.profilesMap || {});
      setLoading(false);
      setSyncing(true);
    } else {
      setLoading(true);
    }
    Promise.all([
      getStaffList(venue).catch(() => []),
      getPoints().catch(() => []),
      getSettings().catch(() => ({})),
      getShifts({ startDate: `${currentMonth}-01`, endDate: todayYmd, venue: venue || 'ALL' }).catch(() => []),
      getLeaveRequests().catch(() => []),
      getStaffDayAdjustments(currentMonth).catch(() => [])
    ])
      .then(([st, pts, settings, sh, leavesRes, adjRes]) => {
        if (!active) return;
        const cleanStaff = (Array.isArray(st) ? st : []).filter((s) => s.is_active !== false);
        const ptsArr = Array.isArray(pts?.points) ? pts.points : Array.isArray(pts) ? pts : [];
        const streaks = settings?.staff_streaks || {};
        const profiles = settings?.staff_profiles || {};
        const shArr = Array.isArray(sh) ? sh : [];
        const leavesArr = Array.isArray(leavesRes?.requests) ? leavesRes.requests : Array.isArray(leavesRes) ? leavesRes : [];
        const adjArr = Array.isArray(adjRes?.adjustments) ? adjRes.adjustments : Array.isArray(adjRes) ? adjRes : [];
        setStaffList(cleanStaff);
        setPointsList(ptsArr);
        setStreaksMap(streaks);
        setProfilesMap(profiles);
        setMonthShifts(shArr);
        writeManagerCache(dirCacheKey, {
          staffList: cleanStaff,
          pointsList: ptsArr,
          streaksMap: streaks,
          profilesMap: profiles,
          monthShifts: shArr
        });

        // Pre-populate Jejak & Kontrol cache for ALL staff from bulk data so every staff opens instantly
        for (const s of cleanStaff) {
          const idStr = String(s.id);
          const uuidStr = s.uuid ? String(s.uuid) : '';
          const tKey = `staff_trail_${s.id}_${currentMonth}`;
          const prev = readManagerCache(tKey) || {};
          const myShifts = shArr.filter((x) => String(x.staff_id) === idStr || (uuidStr && String(x.staff_id) === uuidStr));
          const myPts = ptsArr.filter((p) => String(p.staff_id) === idStr || (uuidStr && String(p.staff_id) === uuidStr));
          const myLeaves = leavesArr.filter(
            (l) =>
              (String(l.staff_id) === idStr || (uuidStr && String(l.staff_id) === uuidStr)) &&
              String(l.status || '').toUpperCase() === 'PENDING'
          );
          const myAdj = adjArr.find((a) => String(a.staff_id) === idStr || (uuidStr && String(a.staff_id) === uuidStr));
          writeManagerCache(tKey, {
            historyShifts: myShifts,
            auditLogs: prev.auditLogs || [],
            staffPoints: myPts,
            pendingLeaves: myLeaves,
            dayAdjustment: Number(myAdj?.adjustment_days) || 0
          });
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setSyncing(false);
        }
      });
    return () => {
      active = false;
    };
  }, [venue, currentMonth, todayYmd, dirCacheKey]);

  const combinedShifts = useMemo(() => {
    const map = new Map();
    for (const s of monthShifts) map.set(s.id, s);
    for (const s of shifts) map.set(s.id, s);
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.checkin_time || b.check_in_time || 0) - new Date(a.checkin_time || a.check_in_time || 0)
    );
  }, [monthShifts, shifts]);

  const handlePreloadAllAuditLogs = async () => {
    if (preloadingAll || staffList.length === 0) return;
    setPreloadingAll(true);
    let done = 0;
    const total = staffList.length;
    setPreloadProgress(`0/${total}`);
    for (let i = 0; i < staffList.length; i += 4) {
      const batch = staffList.slice(i, i + 4);
      await Promise.all(
        batch.map(async (s) => {
          try {
            const trail = await getStaffAuditTrail(s.id).catch(() => []);
            const trailList = Array.isArray(trail?.logs)
              ? trail.logs
              : Array.isArray(trail?.auditLogs)
              ? trail.auditLogs
              : Array.isArray(trail)
              ? trail
              : [];
            const tKey = `staff_trail_${s.id}_${currentMonth}`;
            const prev = readManagerCache(tKey) || {};
            writeManagerCache(tKey, {
              historyShifts: prev.historyShifts || [],
              auditLogs: trailList,
              staffPoints: prev.staffPoints || [],
              pendingLeaves: prev.pendingLeaves || [],
              dayAdjustment: prev.dayAdjustment || 0
            });
          } finally {
            done += 1;
            setPreloadProgress(`${done}/${total}`);
          }
        })
      );
    }
    setPreloadProgress(`Tersimpan (${total})`);
    setPreloadingAll(false);
  };

  const divisions = useMemo(() => {
    const counts = new Map();
    for (const s of staffList) {
      const div = String(s.division || 'Staff').trim();
      counts.set(div, (counts.get(div) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [staffList]);

  const enrichedStaff = useMemo(() => {
    return staffList.map((s) => {
      const idStr = String(s.id);
      const uuidStr = s.uuid ? String(s.uuid) : '';
      const myShifts = combinedShifts.filter(
        (sh) => String(sh.staff_id) === idStr || (uuidStr && String(sh.staff_id) === uuidStr)
      );
      const getSDate = (sh) => sh.date || sh.shift_date || (sh.checkin_time || sh.check_in_time || '').slice(0, 10);
      const monthShifts = myShifts.filter((sh) => getSDate(sh).startsWith(currentMonth));
      const todayShift = myShifts.find((sh) => getSDate(sh) === todayYmd);
      const lateCount = monthShifts.filter((sh) =>
        (sh.flags || []).some((f) => f.includes('LATE') && !f.includes('CLEARED') && !f.includes('APPROVED'))
      ).length;

      const myPoints = pointsList
        .filter(
          (p) =>
            String(p.staff_id) === idStr ||
            String(p.staff_uuid || '') === idStr ||
            (uuidStr && (String(p.staff_id) === uuidStr || String(p.staff_uuid || '') === uuidStr))
        )
        .reduce((acc, p) => {
          const val = Number(p.points) || 0;
          const signed = String(p.point_type || '').toUpperCase() === 'VIOLATION' ? -Math.abs(val) : val;
          return acc + signed;
        }, 0);

      const streak = streaksMap[idStr]?.current_streak ?? streaksMap[uuidStr]?.current_streak ?? 0;

      let statusLabel = 'Belum masuk';
      let statusCls = 'off';
      if (todayShift) {
        const co = todayShift.checkout_time || todayShift.check_out_time;
        if (!co) {
          const isLate = (todayShift.flags || []).some((f) => f.includes('LATE') && !f.includes('CLEARED'));
          if (todayShift.break_status === 'ON_BREAK' || todayShift.status === 'ON_BREAK' || todayShift.active_break) {
            statusLabel = 'Istirahat';
            statusCls = 'brk';
          } else if (isLate) {
            statusLabel = 'Telat hari ini';
            statusCls = 'late';
          } else {
            statusLabel = 'Bertugas';
            statusCls = 'run';
          }
        } else {
          statusLabel = 'Shift selesai';
          statusCls = 'done';
        }
      }

      const lastShift = myShifts[0];
      const lastActive = lastShift?.checkout_time || lastShift?.check_out_time || lastShift?.checkin_time || lastShift?.check_in_time;
      const photoUrl =
        profilesMap[idStr]?.photo_url ||
        (uuidStr && profilesMap[uuidStr]?.photo_url) ||
        lastShift?.staff_profile_photo_url ||
        null;

      return {
        ...s,
        photoUrl,
        points: myPoints,
        lateCount,
        workDays: new Set(monthShifts.map((m) => getSDate(m))).size,
        streak,
        statusLabel,
        statusCls,
        lastActiveMs: lastActive ? new Date(lastActive).getTime() : 0,
        lastActiveText: lastActive ? formatWitaTimeOnly(lastActive) : '—'
      };
    });
  }, [staffList, combinedShifts, pointsList, streaksMap, profilesMap, currentMonth, todayYmd]);

  const statusOrder = { run: 1, brk: 2, late: 3, done: 4, off: 5 };

  const handleSortClick = (col) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir(col === 'name' || col === 'status' ? 'asc' : 'desc');
    }
  };

  const sortArrow = (col) => (sortBy === col ? (sortDir === 'asc' ? ' ↑' : ' ↓') : '');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = enrichedStaff.filter((s) => {
      if (divFilter !== 'ALL' && String(s.division || '').trim() !== divFilter) return false;
      if (statusFilter !== 'ALL' && s.statusCls !== statusFilter) return false;
      if (!q) return true;
      return (
        String(s.name || '').toLowerCase().includes(q) ||
        String(s.division || '').toLowerCase().includes(q) ||
        String(s.venue || '').toLowerCase().includes(q) ||
        String(s.id || '').toLowerCase().includes(q)
      );
    });
    const mult = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortBy === 'status') return ((statusOrder[a.statusCls] || 9) - (statusOrder[b.statusCls] || 9)) * mult;
      if (sortBy === 'points') return (a.points - b.points) * mult;
      if (sortBy === 'late') return (a.lateCount - b.lateCount) * mult;
      if (sortBy === 'days') return (a.workDays - b.workDays) * mult;
      if (sortBy === 'streak') return (a.streak - b.streak) * mult;
      if (sortBy === 'lastActive') return (a.lastActiveMs - b.lastActiveMs) * mult;
      return String(a.name || '').localeCompare(String(b.name || '')) * mult;
    });
  }, [enrichedStaff, divFilter, statusFilter, search, sortBy, sortDir]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2.5 flex-wrap">
        <div className="flex items-center gap-2 flex-1 min-w-[220px] max-w-[340px] px-3 py-2 border border-[#E6E8EC] rounded-[10px] bg-white text-[#7A828E]">
          <Search className="w-4 h-4 shrink-0" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, divisi, atau venue…"
            className="border-0 outline-none bg-transparent text-[13px] text-[#171B21] w-full"
          />
        </div>

        <div className="flex gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setDivFilter('ALL')}
            className={`mc-fchip ${divFilter === 'ALL' ? 'on' : ''}`}
          >
            Semua ({staffList.length})
          </button>
          {divisions.map(([div, cnt]) => (
            <button
              key={div}
              type="button"
              onClick={() => setDivFilter(div)}
              className={`mc-fchip ${divFilter === div ? 'on' : ''}`}
            >
              {div} ({cnt})
            </button>
          ))}
        </div>

        <span className="flex-1" />
        {syncing && (
          <span className="text-[11px] font-semibold text-[#7A828E]">Menyinkronkan…</span>
        )}
        <button
          type="button"
          onClick={handlePreloadAllAuditLogs}
          disabled={preloadingAll || staffList.length === 0}
          className="mc-ghost"
          title="Unduh & simpan cache jejak semua staf ke perangkat ini"
        >
          <HardDriveDownload className="w-3.5 h-3.5" />
          {preloadingAll
            ? `Menyimpan ${preloadProgress}…`
            : preloadProgress
            ? preloadProgress
            : 'Cache Semua Staf'}
        </button>

        {!isReadOnly && (
          <button
            type="button"
            onClick={() => onNavigateTab('STAFF')}
            className="mc-ghost acc"
          >
            <Plus className="w-3.5 h-3.5" />
            Kelola / Tambah Staf
          </button>
        )}
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-[11px] font-bold text-[#7A828E] mr-1">Filter Status:</span>
        {[
          { k: 'ALL', label: 'Semua Status' },
          { k: 'run', label: 'Bertugas' },
          { k: 'brk', label: 'Istirahat' },
          { k: 'late', label: 'Telat' },
          { k: 'done', label: 'Shift selesai' },
          { k: 'off', label: 'Belum masuk' }
        ].map((st) => (
          <button
            key={st.k}
            type="button"
            onClick={() => setStatusFilter(st.k)}
            className={`mc-fchip ${statusFilter === st.k ? 'on' : ''}`}
          >
            {st.label}
          </button>
        ))}
      </div>

      <div className="mc-card">
        <div className="mc-panel pb-2 overflow-x-auto">
          <table className="mc-table">
            <thead>
              <tr>
                <th onClick={() => handleSortClick('name')} className="cursor-pointer select-none hover:text-[#171B21]">Staf{sortArrow('name')}</th>
                <th onClick={() => handleSortClick('status')} className="cursor-pointer select-none hover:text-[#171B21]">Status{sortArrow('status')}</th>
                <th onClick={() => handleSortClick('points')} className="cursor-pointer select-none hover:text-[#171B21]">Poin{sortArrow('points')}</th>
                <th onClick={() => handleSortClick('late')} className="cursor-pointer select-none hover:text-[#171B21]">Telat{sortArrow('late')}</th>
                <th onClick={() => handleSortClick('days')} className="cursor-pointer select-none hover:text-[#171B21]">Hari{sortArrow('days')}</th>
                <th onClick={() => handleSortClick('streak')} className="cursor-pointer select-none hover:text-[#171B21]">Streak{sortArrow('streak')}</th>
                <th onClick={() => handleSortClick('lastActive')} className="cursor-pointer select-none hover:text-[#171B21]">Terakhir aktif{sortArrow('lastActive')}</th>
                <th style={{ textAlign: 'right' }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} className="text-center text-xs text-[#7A828E] py-8">
                    Memuat data staf…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center text-xs text-[#7A828E] py-8">
                    Tidak ada staf yang cocok.
                  </td>
                </tr>
              ) : (
                filtered.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="mc-ava" style={{ width: 32, height: 32, fontSize: 10.5 }}>
                          {s.photoUrl ? (
                            <img
                              src={s.photoUrl}
                              alt={s.name}
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                          ) : (
                            getInitials(s.name)
                          )}
                        </span>
                        <div className="min-w-0">
                          <b className="block text-[13px] font-bold leading-tight truncate">{s.name}</b>
                          <small className="block text-[11px] text-[#7A828E] truncate">
                            {s.division || 'Staff'} · {s.venue || '-'}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className={`mc-tag ${s.statusCls}`}>
                        <span className="dot" />
                        {s.statusLabel}
                      </span>
                    </td>
                    <td
                      className="mc-num font-bold"
                      style={{ color: s.points < 0 ? 'var(--mc-warn)' : 'var(--mc-accent-ink)' }}
                    >
                      {s.points > 0 ? `+${s.points}` : s.points}
                    </td>
                    <td className="mc-num">{s.lateCount}x</td>
                    <td className="mc-num">{s.workDays}</td>
                    <td className="mc-num">{s.streak} hr</td>
                    <td className="mc-num text-xs text-[#7A828E]">{s.lastActiveText}</td>
                    <td>
                      <div className="flex gap-1.5 justify-end">
                        <button
                          type="button"
                          onClick={() => onOpenStaffTrail(s)}
                          className="mc-ghost"
                        >
                          <History className="w-3.5 h-3.5" />
                          Jejak
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenStaffTrail(s)}
                          className="mc-ghost"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Kelola
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
