import React, { useState, useEffect, useMemo } from 'react';
import TimeInput24 from '../Common/TimeInput24';
import { formatWitaDateTime24 } from '../../utils/time';
import {
  Calendar,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Copy,
  Zap,
  Save,
  RefreshCw,
  Bell,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Building2,
  Sparkles,
  X,
  Eye,
  Check,
  RotateCcw
} from 'lucide-react';
import {
  getRosterWeek,
  saveRosterBulk,
  copyPreviousWeekRoster,
  reviewRosterSwap,
  getRosterAudit,
  getFloorPlanAssignments,
  syncFloorPlanFromRoster,
  triggerShiftReminders,
  getAdminStaffList,
  isLuckyCatServer,
  isLuckyCatFloorDivision,
  expandScheduleOptionsWithFloors,
  validateAndNormalizeServerFloors,
  validateLuckyCatServerPiketPerShift,
  getRosterApprovalKey,
  reviewRosterApproval,
  getDailyShiftBriefing,
  getPendingRosterApprovals,
  createManualShift
} from '../../utils/api';
import { showToast } from '../Common/Toast';
import { readManagerCache, writeManagerCache } from '../../utils/managerLocalCache';
import { ManualShiftModal } from './ShiftEditModals';

function addDaysYMD(ymd, days) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function getDefaultRosterStartWita() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date());
  if (today >= '2026-12-01' && today <= '2026-12-07') return '2026-12-01';
  if (today >= '2026-12-08' && today <= '2026-12-14') return '2026-12-08';
  const base = new Date(`${today}T12:00:00Z`);
  const dow = base.getUTCDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  base.setUTCDate(base.getUTCDate() + diff);
  return base.toISOString().slice(0, 10);
}

export default function RosterAuditTab({ adminAuth, onPendingSwapsChange, onPendingApprovalsChange, initialSubTab = 'ROSTER', hideSubNav = false, initialVenueFilter = 'LuckyCat', globalVenue = null }) {
  const [subTab, setSubTab] = useState(initialSubTab); // 'SUMMARY' | 'ROSTER' | 'AUDIT' | 'SWAPS'
  const [weekStart, setWeekStart] = useState(() => getDefaultRosterStartWita());
  const initialRosterCache = readManagerCache(`roster_week_${getDefaultRosterStartWita()}`);
  const [dates, setDates] = useState(() => initialRosterCache?.dates || []);
  const [entriesByStaff, setEntriesByStaff] = useState(() => initialRosterCache?.entriesByStaff || {});
  const [schedules, setSchedules] = useState(() => initialRosterCache?.schedules || []);
  const [swaps, setSwaps] = useState(() => initialRosterCache?.swaps || []);
  const [staffList, setStaffList] = useState(() => initialRosterCache?.activeStaff || []);
  const [weekAuditMap, setWeekAuditMap] = useState(() => initialRosterCache?.weekAuditMap || {});
  const [loading, setLoading] = useState(() => !initialRosterCache);
  const [saving, setSaving] = useState(false);
  const [approvingKeys, setApprovingKeys] = useState(() => new Set());
  const approvalChainRef = React.useRef(Promise.resolve());
  const [dirtyEntries, setDirtyEntries] = useState({});

  const [venueFilter, setVenueFilter] = useState(globalVenue || initialVenueFilter);
  const [divisionFilter, setDivisionFilter] = useState('ALL');

  useEffect(() => {
    if (globalVenue) {
      setVenueFilter(globalVenue);
      setDivisionFilter('ALL');
      setActiveBrush(null);
    }
  }, [globalVenue]);
  const [summaryFloorFilter, setSummaryFloorFilter] = useState('ALL');
  const [summaryFocusDate, setSummaryFocusDate] = useState(() => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date());
    return addDaysYMD(today, 1); // default to "Besok" for instant checking!
  });
  const [activeBrush, setActiveBrush] = useState(null); // kept for Auto 6-1
  const [editingCell, setEditingCell] = useState(null); // { staff, dateObj }
  const [showAllShiftOptions, setShowAllShiftOptions] = useState(false);
  const [customShiftName, setCustomShiftName] = useState('Middle');
  const [customShiftStart, setCustomShiftStart] = useState('14:00');
  const [splitConfig, setSplitConfig] = useState({ s1Start: '10:00', s1End: '15:00', s2Start: '22:00', s2End: '03:00' });
  const [customShiftEnd, setCustomShiftEnd] = useState('23:00');
  const [approvals, setApprovals] = useState({});

  // Auto-Audit state
  const [auditStart, setAuditStart] = useState(() => getDefaultRosterStartWita());
  const [auditEnd, setAuditEnd] = useState(() => {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date());
  });
  const [auditData, setAuditData] = useState(null);
  const [auditLoading, setAuditLoading] = useState(false);

  // Daily Executive Shift Briefing state
  const [briefingDate, setBriefingDate] = useState(() => {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date());
  });
  const [briefingData, setBriefingData] = useState(null);
  const [briefingStationMap, setBriefingStationMap] = useState({});
  const [weekStationAssignments, setWeekStationAssignments] = useState([]);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [pendingApprovals, setPendingApprovals] = useState([]);
  const [manualShiftTarget, setManualShiftTarget] = useState(null);

  const loadRoster = async () => {
    const rCacheKey = `roster_week_${weekStart}`;
    const cached = readManagerCache(rCacheKey);
    if (cached) {
      setDates(cached.dates || []);
      setEntriesByStaff(cached.entriesByStaff || {});
      setSchedules(cached.schedules || []);
      setSwaps(cached.swaps || []);
      setApprovals(cached.approvals || {});
      setPendingApprovals(cached.pendingArr || []);
      setStaffList(cached.activeStaff || []);
      setWeekAuditMap(cached.weekAuditMap || {});
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const weekEnd = addDaysYMD(weekStart, 6);
      const [rosterRes, allStaff, pendingList, weekAuditRes, weekStations] = await Promise.all([
        getRosterWeek(weekStart),
        getAdminStaffList().catch(() => []),
        getPendingRosterApprovals().catch(() => []),
        getRosterAudit({ startDate: weekStart, endDate: weekEnd }).catch(() => null),
        getFloorPlanAssignments({ startDate: weekStart, endDate: weekEnd, includePending: true }).catch(() => [])
      ]);
      setWeekStationAssignments(Array.isArray(weekStations) ? weekStations : []);
      const pendingArr = Array.isArray(pendingList) ? pendingList : [];
      const activeStaff = (Array.isArray(allStaff) ? allStaff : []).filter(
        (s) => s.is_active && String(s.name || '').trim().toLowerCase() !== 'testt' && String(s.pin || '').trim() !== '9399'
      );
      const nextWeekAuditMap = {};
      for (const row of weekAuditRes?.rows || []) {
        const sidKey = String(row.staffId || '');
        const dm = row.dailyMatrix || {};
        for (const [dKey, dVal] of Object.entries(dm)) {
          if (dVal?.status === 'ALPA' || dVal?.status === 'BACKUP_OFF' || dVal?.status === 'BEDA_SHIFT') {
            if (sidKey) nextWeekAuditMap[`${sidKey}:${dKey}`] = dVal.status;
          }
        }
      }
      setDates(rosterRes.dates || []);
      setEntriesByStaff(rosterRes.entriesByStaff || {});
      setSchedules(rosterRes.schedules || []);
      if (rosterRes.splitConfig) setSplitConfig(rosterRes.splitConfig);
      setSwaps(rosterRes.swaps || []);
      setApprovals(rosterRes.approvals || {});
      setPendingApprovals(pendingArr);
      if (onPendingApprovalsChange) onPendingApprovalsChange(pendingArr.length);
      setStaffList(activeStaff);
      setWeekAuditMap(nextWeekAuditMap);
      setDirtyEntries({});
      writeManagerCache(rCacheKey, {
        dates: rosterRes.dates || [],
        entriesByStaff: rosterRes.entriesByStaff || {},
        schedules: rosterRes.schedules || [],
        swaps: rosterRes.swaps || [],
        approvals: rosterRes.approvals || {},
        pendingArr,
        activeStaff,
        weekAuditMap: nextWeekAuditMap
      });
      if (onPendingSwapsChange) {
        const pending = (rosterRes.swaps || []).filter(
          (sw) =>
            sw.status === 'PENDING_MANAGER' ||
            sw.status === 'PENDING_PEER' ||
            sw.status === 'PENDING_CAPTAIN' ||
            sw.status === 'PENDING'
        ).length;
        onPendingSwapsChange(pending);
      }
    } catch (err) {
      if (!cached) showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const loadAudit = async () => {
    const aCacheKey = `roster_audit_${auditStart}_${auditEnd}_${venueFilter}_${divisionFilter}`;
    const cachedAudit = readManagerCache(aCacheKey);
    if (cachedAudit) {
      setAuditData(cachedAudit);
      setAuditLoading(false);
    } else {
      setAuditLoading(true);
    }
    try {
      const res = await getRosterAudit({
        startDate: auditStart,
        endDate: auditEnd,
        venue: venueFilter,
        division: divisionFilter
      });
      setAuditData(res);
      writeManagerCache(aCacheKey, res);
    } catch (err) {
      if (!cachedAudit) showToast(err.message, 'error');
    } finally {
      setAuditLoading(false);
    }
  };

  useEffect(() => {
    loadRoster();
  }, [weekStart]);

  useEffect(() => {
    if (subTab === 'AUDIT') {
      loadAudit();
    }
  }, [subTab, auditStart, auditEnd, venueFilter, divisionFilter]);

  const loadBriefing = async () => {
    setBriefingLoading(true);
    try {
      const [res, assigns] = await Promise.all([
        getDailyShiftBriefing({ date: briefingDate, venue: venueFilter }),
        getFloorPlanAssignments({ startDate: briefingDate, endDate: briefingDate, includePending: true }).catch(() => [])
      ]);
      const stMap = {};
      (assigns || []).forEach((a) => {
        const key = String(a.staffName || '').trim().toLowerCase();
        if (key && !stMap[key]) stMap[key] = a;
      });
      setBriefingStationMap(stMap);
      setBriefingData(res);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBriefingLoading(false);
    }
  };

  useEffect(() => {
    if (subTab === 'BRIEFING') {
      loadBriefing();
    }
  }, [subTab, briefingDate, venueFilter]);

  useEffect(() => {
    const onMasterRefresh = () => {
      loadRoster();
      if (subTab === 'AUDIT') loadAudit();
      if (subTab === 'BRIEFING') loadBriefing();
    };
    window.addEventListener('app:master-refresh', onMasterRefresh);
    return () => window.removeEventListener('app:master-refresh', onMasterRefresh);
  }, [subTab, auditStart, auditEnd, venueFilter, divisionFilter, briefingDate, weekStart]);

  const isExcludedFromRoster = (s) => {
    const div = String(s?.roster_division || s?.division || '').toLowerCase();
    const role = String(s?.role || '').toLowerCase();
    return (
      div.includes('management') ||
      div.includes('view only') ||
      role.includes('view only') ||
      role.includes('operational manager') ||
      role.includes('assistant manager')
    );
  };

  const divisionsForVenue = useMemo(() => {
    const set = new Set(
      staffList
        .filter((s) => !isExcludedFromRoster(s) && (venueFilter === 'ALL' || s.venue === venueFilter))
        .map((s) => s.roster_division || s.division)
        .filter(Boolean)
    );
    return Array.from(set);
  }, [staffList, venueFilter]);

  const filteredStaff = useMemo(() => {
    return staffList.filter((s) => {
      if (isExcludedFromRoster(s)) return false;
      const effDiv = s.roster_division || s.division || '';
      const isCS = String(effDiv).toLowerCase().includes('cleaning');
      if (isCS && divisionFilter.toLowerCase().includes('cleaning')) return true;
      if (venueFilter !== 'ALL' && s.venue !== venueFilter) return false;
      if (divisionFilter !== 'ALL' && effDiv !== divisionFilter && s.division !== divisionFilter) return false;
      return true;
    });
  }, [staffList, venueFilter, divisionFilter]);

  // Connected live schedules for the selected venue/division (deduplicated so no double buttons)
  const availableShifts = useMemo(() => {
    const filtered = schedules.filter((sc) => {
      if (venueFilter !== 'ALL' && sc.venue !== venueFilter) return false;
      if (divisionFilter !== 'ALL' && sc.division !== divisionFilter) return false;
      return true;
    });
    const expanded = expandScheduleOptionsWithFloors(filtered);
    const seen = new Set();
    return expanded.filter((sc) => {
      const sig = `${sc.floor || ''}|${sc.name}|${sc.start_time}`;
      if (seen.has(sig)) return false;
      seen.add(sig);
      return true;
    });
  }, [schedules, venueFilter, divisionFilter]);

  useEffect(() => {
    if (!activeBrush && availableShifts.length > 0) {
      setActiveBrush(availableShifts[0]);
    }
  }, [availableShifts]);

  const handleSetCell = (staff, date, option) => {
    const sid = String(staff.id);
    if (option?.isEmpty) {
      setEntriesByStaff((prev) => {
        const nextDays = { ...(prev[sid] || {}) };
        delete nextDays[date];
        return { ...prev, [sid]: nextDays };
      });
      setDirtyEntries((prev) => ({
        ...prev,
        [`${sid}:${date}`]: { staffId: sid, date, isEmpty: true }
      }));
      return;
    }
    let prevNote = entriesByStaff[sid]?.[date]?.note || '';
    let resolvedOpt = option;
    if (option && !option.isOff) {
      const keepExplicit = Boolean(
        option.isSplit ||
        option.id === 'cs_split' ||
        String(option.id || '').startsWith('custom_') ||
        String(option.name || '').toUpperCase().startsWith('SPLIT')
      );
      const effDiv = staff.roster_division || staff.division;
      const match = keepExplicit
        ? null
        : schedules.find(
            (sc) => sc.venue === staff.venue && (sc.division === effDiv || sc.division === staff.division) && sc.start_time === option.start_time
          );
      if (match) {
        resolvedOpt = { ...match, floor: option.floor || '' };
      }
      const fl = String(resolvedOpt.floor || '').toLowerCase();
      if (fl.includes('1') && prevNote.toLowerCase().includes('lt 3')) prevNote = '';
      if (fl.includes('3') && prevNote.toLowerCase().includes('lt 1')) prevNote = '';
    }
    const wasAlphaInAudit =
      weekAuditMap[`${sid}:${date}`] === 'ALPA' ||
      (staff.uuid ? weekAuditMap[`${staff.uuid}:${date}`] === 'ALPA' : false) ||
      Boolean(entriesByStaff[sid]?.[date]?.isAlpha);
    const entry = resolvedOpt?.isOff
      ? { staffId: sid, date, isOff: true, label: 'OFF', floor: '', scheduleId: null, startTime: null, endTime: null, shiftNumber: null, note: prevNote }
      : resolvedOpt?.isAlpha
      ? { staffId: sid, date, isOff: false, isAlpha: true, label: 'ALPHA', floor: '', scheduleId: null, startTime: null, endTime: null, shiftNumber: null, note: '' }
      : {
          staffId: sid,
          date,
          isOff: false,
          scheduleId: String(resolvedOpt.id),
          shiftNumber: resolvedOpt.shift_number,
          label: resolvedOpt.name,
          floor: resolvedOpt.floor || '',
          startTime: resolvedOpt.start_time,
          endTime: resolvedOpt.end_time,
          ...(resolvedOpt.isSplit || resolvedOpt.id === 'cs_split' || String(resolvedOpt.name || '').toUpperCase() === 'SPLIT'
            ? { isSplit: true, splitSessions: resolvedOpt.splitSessions || [{ start: splitConfig.s1Start, end: splitConfig.s1End }, { start: splitConfig.s2Start, end: splitConfig.s2End }] }
            : {}),
          note: prevNote,
          ...(resolvedOpt.isCustom || String(resolvedOpt.id || '').startsWith('custom_')
            ? { isCustom: true, customBy: 'Manager' }
            : {}),
          ...(wasAlphaInAudit ? { convertAlphaToPresent: true } : {})
        };

    setEntriesByStaff((prev) => ({
      ...prev,
      [sid]: {
        ...(prev[sid] || {}),
        [date]: entry
      }
    }));
    setDirtyEntries((prev) => ({
      ...prev,
      [`${sid}:${date}`]: entry
    }));
    if (resolvedOpt?.isAlpha) {
      setWeekAuditMap((prev) => ({ ...prev, [`${sid}:${date}`]: 'ALPA' }));
    } else if (wasAlphaInAudit) {
      setWeekAuditMap((prev) => {
        const next = { ...prev };
        delete next[`${sid}:${date}`];
        if (staff.uuid) delete next[`${staff.uuid}:${date}`];
        return next;
      });
    }
  };

  const handleSetNote = (staff, date, noteText) => {
    const sid = String(staff.id);
    const prevEntry = entriesByStaff[sid]?.[date] || {
      staffId: sid,
      date,
      isOff: true,
      label: 'OFF',
      floor: '',
      scheduleId: null,
      startTime: null,
      endTime: null,
      shiftNumber: null
    };
    const updated = { ...prevEntry, staffId: sid, date, note: String(noteText || '').trim() };
    setEntriesByStaff((prev) => ({
      ...prev,
      [sid]: { ...(prev[sid] || {}), [date]: updated }
    }));
    setDirtyEntries((prev) => ({
      ...prev,
      [`${sid}:${date}`]: updated
    }));
  };

  const handleSaveRoster = async () => {
    const list = Object.values(dirtyEntries);
    if (list.length === 0) {
      showToast('Tidak ada perubahan roster untuk disimpan.', 'info');
      return;
    }
    const errMsg = validateAndNormalizeServerFloors(list, staffList);
    if (errMsg) {
      showToast(errMsg, 'error');
      return;
    }
    // Also check if any visible LuckyCat Server Shift 2 cells in this week are still missing floor
    const weekEntries = [];
    for (const st of filteredStaff) {
      if (!isLuckyCatFloorDivision(st.venue, st.division)) continue;
      for (const d of dates) {
        const c = entriesByStaff[String(st.id)]?.[d.date];
        if (c) weekEntries.push(c);
      }
    }
    const weekErr = validateAndNormalizeServerFloors(weekEntries, staffList);
    if (weekErr) {
      showToast(weekErr, 'error');
      return;
    }
    setSaving(true);
    try {
      await saveRosterBulk({
        weekStart,
        entries: list,
        updatedBy: adminAuth?.label || 'Manager',
        isManager: true
      });
      const alphaToPresent = list.filter((e) => e.convertAlphaToPresent && !e.isOff && !e.isAlpha);
      if (alphaToPresent.length > 0) {
        const pin = adminAuth?.pin || sessionStorage.getItem('manager_pin') || '';
        for (const e of alphaToPresent) {
          const stTime = e.startTime && e.startTime !== 'FLEXIBLE' ? e.startTime : '13:00';
          const enTime = e.endTime && e.endTime !== 'FLEXIBLE' ? e.endTime : '22:00';
          const [sH, sM] = stTime.split(':').map(Number);
          const [eH, eM] = enTime.split(':').map(Number);
          let outDate = e.date;
          if (!Number.isNaN(sH) && !Number.isNaN(eH) && eH * 60 + (eM || 0) <= sH * 60 + (sM || 0)) {
            outDate = addDaysYMD(e.date, 1);
          }
          await createManualShift({
            pin,
            staffId: e.staffId,
            shiftDate: e.date,
            shiftNumber: e.shiftNumber || 1,
            shiftName: e.label || 'Shift 1',
            checkinTime: `${e.date}T${stTime}:00+08:00`,
            checkoutTime: `${outDate}T${enTime}:00+08:00`,
            reason: 'Diubah dari ALPHA menjadi Masuk melalui Roster'
          }).catch((err) => {
            console.warn('Auto createManualShift from ALPHA note:', err.message);
          });
        }
      }
      setDirtyEntries({});
      showToast(
        alphaToPresent.length > 0
          ? `Berhasil menyimpan ${list.length} roster & mencatat ${alphaToPresent.length} shift masuk!`
          : `Berhasil menyimpan ${list.length} jadwal roster!`,
        'success'
      );
      if (alphaToPresent.length > 0) {
        loadRoster();
        loadAudit();
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleManagerApproval = (venue, division, decision, targetWeekStart = weekStart) => {
    const itemKey = `${targetWeekStart}__${getRosterApprovalKey(venue, division)}`;
    if (approvingKeys.has(itemKey)) return;

    setApprovingKeys((prev) => {
      const next = new Set(prev);
      next.add(itemKey);
      return next;
    });

    setPendingApprovals((prev) => {
      const next = prev.filter(
        (p) => !(p.weekStart === targetWeekStart && getRosterApprovalKey(p.venue, p.division) === getRosterApprovalKey(venue, division))
      );
      if (onPendingApprovalsChange) onPendingApprovalsChange(next.length);
      return next;
    });

    approvalChainRef.current = approvalChainRef.current
      .catch(() => {})
      .then(async () => {
        try {
          const res = await reviewRosterApproval({
            weekStart: targetWeekStart,
            venue,
            division,
            decision,
            approvedBy: adminAuth?.label || 'Manager'
          });
          if (res?.divKey && res?.approval && targetWeekStart === weekStart) {
            setApprovals((prev) => ({ ...prev, [res.divKey]: res.approval }));
          }
          showToast(
            decision === 'PUBLISH'
              ? `Roster ${division} berhasil di-ACC & Terpublish!`
              : `Roster ${division} dikembalikan ke Draft untuk revisi Captain.`,
            'success'
          );
        } catch (err) {
          showToast(err.message, 'error');
          await loadRoster();
        } finally {
          setApprovingKeys((prev) => {
            const next = new Set(prev);
            next.delete(itemKey);
            if (next.size === 0) {
              loadRoster().catch(() => {});
            }
            return next;
          });
        }
      });
  };

  const handleCopyPrevWeek = async () => {
    setSaving(true);
    try {
      const res = await copyPreviousWeekRoster({
        weekStart,
        staffIds: filteredStaff.map((s) => String(s.id)),
        updatedBy: adminAuth?.label || 'Manager'
      });
      await loadRoster();
      showToast(`Berhasil menyalin ${res.copiedCount || 0} jadwal dari minggu lalu!`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAutoFill61 = () => {
    if (availableShifts.length === 0) {
      showToast('Belum ada jadwal shift untuk divisi ini.', 'error');
      return;
    }
    filteredStaff.forEach((st, idx) => {
      const effDiv = st.roster_division || st.division;
      const staffShifts = availableShifts.filter((sc) => sc.division === effDiv || sc.division === st.division);
      const pool = staffShifts.length > 0 ? staffShifts : availableShifts;
      const baseShift = pool[idx % pool.length];
      dates.forEach((d, dIdx) => {
        const isOff = (dIdx + idx) % 7 === 6;
        handleSetCell(st, d.date, isOff ? { isOff: true } : baseShift);
      });
    });
    showToast('Pola 6 hari kerja + 1 OFF diterapkan. Klik Simpan Roster untuk menyimpan.', 'info');
  };

  const handleReviewSwap = async (swapId, decision) => {
    try {
      await reviewRosterSwap(swapId, {
        decision,
        reviewedBy: adminAuth?.label || 'Operational Manager'
      });
      showToast(
        decision === 'APPROVED' ? 'Tukar shift disetujui & roster otomatis diperbarui!' : 'Pengajuan tukar shift ditolak.',
        decision === 'APPROVED' ? 'success' : 'info'
      );
      loadRoster();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleTestReminders = async () => {
    try {
      const res = await triggerShiftReminders();
      showToast(`Pengecekan reminder selesai (${res.nowWita} WITA). Terkirim: ${res.sentCount} notif.`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const pendingSwaps = swaps.filter(
    (sw) =>
      sw.status === 'PENDING_MANAGER' ||
      sw.status === 'PENDING_PEER' ||
      sw.status === 'PENDING_CAPTAIN' ||
      sw.status === 'PENDING'
  );
  const dirtyCount = Object.keys(dirtyEntries).length;

  return (
    <div className="space-y-4">
      {/* Top Sub-Navigation */}
      {!hideSubNav && (
      <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setSubTab('PENDING_APPROVALS')}
            className={`px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-1.5 ${
              subTab === 'PENDING_APPROVALS' ? 'bg-amber-500 text-slate-950 shadow-md' : 'bg-[#11151d] text-slate-300 hover:text-white border border-slate-800'
            }`}
          >
            <span>ACC Pengajuan Roster</span>
            {pendingApprovals.length > 0 && (
              <span
                className="inline-flex items-center justify-center rounded-full text-[10px] font-mono font-bold tabular-nums leading-none"
                style={{
                  minWidth: '18px',
                  height: '18px',
                  padding: '0 5px',
                  background: '#2563eb',
                  color: '#ffffff',
                  boxShadow: '0 2px 8px rgba(37, 99, 235, 0.35)'
                }}
              >
                {pendingApprovals.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setSubTab('BRIEFING')}
            className={`px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
              subTab === 'BRIEFING' ? 'bg-emerald-600 text-white shadow-md' : 'bg-[#11151d] text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            Ringkasan Shift Harian
          </button>
          <button
            onClick={() => setSubTab('SUMMARY')}
            className={`px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
              subTab === 'SUMMARY' ? 'bg-blue-600 text-white shadow-md' : 'bg-[#11151d] text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            Rangkuman Semua Divisi
          </button>
          <button
            onClick={() => setSubTab('ROSTER')}
            className={`px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
              subTab === 'ROSTER' ? 'bg-blue-600 text-white shadow-md' : 'bg-[#11151d] text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            Edit Matriks Roster
          </button>
          <button
            onClick={() => setSubTab('AUDIT')}
            className={`px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
              subTab === 'AUDIT' ? 'bg-blue-600 text-white shadow-md' : 'bg-[#11151d] text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            Auto-Audit (Expected vs Real)
          </button>
          <button
            onClick={() => setSubTab('SWAPS')}
            className={`px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-1.5 ${
              subTab === 'SWAPS' ? 'bg-blue-600 text-white shadow-md' : 'bg-[#11151d] text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            <span>Tukar Shift Mendadak</span>
            {pendingSwaps.length > 0 && (
              <span
                className="inline-flex items-center justify-center rounded-full text-[10px] font-mono font-bold tabular-nums leading-none"
                style={{
                  minWidth: '18px',
                  height: '18px',
                  padding: '0 5px',
                  background: '#2563eb',
                  color: '#ffffff',
                  boxShadow: '0 2px 8px rgba(37, 99, 235, 0.35)'
                }}
              >
                {pendingSwaps.length}
              </span>
            )}
          </button>
        </div>

        <button
          onClick={handleTestReminders}
          className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          title="Jalankan pengecekan push notification shift start sekarang"
        >
          <Bell className="w-3.5 h-3.5 text-amber-400" />
          <span>Cek Push Reminder</span>
        </button>
      </div>
      )}

      {/* Filters */}
      {subTab !== 'SWAPS' && (
        <div className="bg-[#161b24] border border-slate-800 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={divisionFilter}
              onChange={(e) => { setDivisionFilter(e.target.value); setActiveBrush(null); }}
              className="bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white"
            >
              <option value="ALL">Semua Divisi</option>
              {divisionsForVenue.map((div) => (
                <option key={div} value={div}>{div}</option>
              ))}
            </select>
          </div>

          {subTab === 'ROSTER' || subTab === 'SUMMARY' ? (
            <div className="flex flex-wrap items-center gap-2">
              {subTab === 'SUMMARY' && (
                <select
                  value={summaryFloorFilter}
                  onChange={(e) => setSummaryFloorFilter(e.target.value)}
                  className="bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-amber-300"
                >
                  <option value="ALL">Semua Lantai</option>
                  <option value="Lt 1">Khusus Lt 1</option>
                  <option value="Lt 3">Khusus Lt 3</option>
                </select>
              )}
              {(() => {
                const defaultStart = getDefaultRosterStartWita();
                const nextWeekStart = addDaysYMD(defaultStart, 7);
                const isThisWeek = weekStart === defaultStart;
                const isNextWeek = weekStart === nextWeekStart;
                return (
                  <>
                    <button
                      onClick={() => setWeekStart(defaultStart)}
                      className="px-3 py-1.5 rounded-full text-[11px] font-bold transition-colors cursor-pointer"
                      style={isThisWeek
                        ? { background: 'var(--rz-ink)', color: 'var(--rz-page)', border: '1px solid var(--rz-ink)' }
                        : { background: 'var(--rz-surface-muted)', color: 'var(--rz-ink-muted)', border: '1px solid var(--rz-border)' }}
                    >
                      Minggu Ini
                    </button>
                    <button
                      onClick={() => setWeekStart(nextWeekStart)}
                      className="px-3 py-1.5 rounded-full text-[11px] font-bold transition-colors cursor-pointer"
                      style={isNextWeek
                        ? { background: 'var(--rz-ink)', color: 'var(--rz-page)', border: '1px solid var(--rz-ink)' }
                        : { background: 'var(--rz-surface-muted)', color: 'var(--rz-ink-muted)', border: '1px solid var(--rz-border)' }}
                    >
                      Minggu Depan
                    </button>
                  </>
                );
              })()}
              <button
                onClick={() => setWeekStart(addDaysYMD(weekStart, -7))}
                className="p-2 rounded-full cursor-pointer transition-colors"
                style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span
                className="px-3 py-1.5 rounded-full text-xs font-bold tabular-nums"
                style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
              >
                {weekStart} s/d {addDaysYMD(weekStart, 6)}
              </span>
              <button
                onClick={() => setWeekStart(addDaysYMD(weekStart, 7))}
                className="p-2 rounded-full cursor-pointer transition-colors"
                style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="date"
                value={auditStart}
                onChange={(e) => setAuditStart(e.target.value)}
                className="bg-[#11151d] border border-slate-700 rounded-xl px-3 py-1.5 text-white font-bold"
              />
              <span className="text-slate-400 font-bold">s/d</span>
              <input
                type="date"
                value={auditEnd}
                onChange={(e) => setAuditEnd(e.target.value)}
                className="bg-[#11151d] border border-slate-700 rounded-xl px-3 py-1.5 text-white font-bold"
              />
              <button
                onClick={loadAudit}
                className="px-3 py-1.5 rounded-xl bg-blue-600 text-white font-black cursor-pointer"
              >
                Refresh Audit
              </button>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB -1: DEDICATED PENDING ROSTER APPROVALS QUEUE (ALL WEEKS) */}
      {subTab === 'PENDING_APPROVALS' && (
        <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-3 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <h3 className="text-sm font-black text-white">Antrean ACC Pengajuan Roster Mingguan ({pendingApprovals.length})</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Semua pengajuan roster dari Captain di seluruh minggu terkumpul di sini — tidak perlu scroll tanggal satu per satu.
              </p>
            </div>
            <button
              type="button"
              onClick={loadRoster}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          {pendingApprovals.length === 0 ? (
            <div className="py-10 text-center space-y-1">
              <div className="text-2xl"></div>
              <div className="text-xs font-black text-emerald-300">Semua pengajuan roster sudah di-ACC!</div>
              <div className="text-[11px] text-slate-500">Belum ada roster baru yang menunggu persetujuan Manager.</div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {pendingApprovals.map((item) => {
                const shortVenue = item.venue === 'ALL' ? 'JP & LC' : item.venue;
                return (
                  <div
                    key={item.fullKey}
                    className="bg-[#11151d] border border-amber-500/40 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[10px] font-black">
                          MENUNGGU ACC
                        </span>
                        <span className="text-sm font-black text-white">
                          {item.division} • {shortVenue}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-blue-300 font-mono">
                        Periode: {item.weekStart} s/d {item.weekEnd}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Diajukan oleh <strong className="text-slate-200">{item.submittedBy}</strong>
                        {item.submittedAt ? ` • ${formatWitaDateTime24(item.submittedAt)}` : ''}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setWeekStart(item.weekStart);
                          if (item.venue !== 'ALL') setVenueFilter(item.venue);
                          setDivisionFilter(item.division);
                          setSubTab('SUMMARY');
                        }}
                        className="px-3 py-2 rounded-[10px] bg-[#252525] hover:bg-[#2F2F2F] border border-[#484844] text-[#F6F5F2] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#D4AF37]" />
                        <span>Lihat Jadwal</span>
                      </button>
                      <button
                        type="button"
                        disabled={approvingKeys.has(`${item.weekStart}__${getRosterApprovalKey(item.venue, item.division)}`)}
                        onClick={() => handleManagerApproval(item.venue, item.division, 'PUBLISH', item.weekStart)}
                        className="px-3.5 py-2 rounded-[10px] bg-[#D4AF37] hover:bg-[#E8C96A] text-[#121212] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5 text-[#121212]" />
                        <span>ACC &amp; Publish</span>
                      </button>
                      <button
                        type="button"
                        disabled={approvingKeys.has(`${item.weekStart}__${getRosterApprovalKey(item.venue, item.division)}`)}
                        onClick={() => handleManagerApproval(item.venue, item.division, 'REVISION', item.weekStart)}
                        className="px-3 py-2 rounded-[10px] bg-[#2E1D1D] border border-[#824242] text-rose-300 hover:bg-[#3B2424] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-rose-300" />
                        <span>Revisi</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 00: DAILY EXECUTIVE SHIFT BRIEFING (1-PAGE FLOOR/SHIFT/PIKET OVERVIEW) */}
      {subTab === 'BRIEFING' && (
        <div className="space-y-4">
          {/* Controls & KPI Strip */}
          <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-black text-white">Tanggal:</span>
              <input
                type="date"
                value={briefingDate}
                onChange={(e) => setBriefingDate(e.target.value)}
                className="bg-[#11151d] border border-slate-700 rounded-xl px-3 py-1.5 text-xs font-bold text-white"
              />
              <button
                type="button"
                onClick={() => setBriefingDate(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date()))}
                className="px-2.5 py-1.5 rounded-xl bg-blue-600/20 border border-blue-500/40 text-blue-300 text-[11px] font-black cursor-pointer"
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => setBriefingDate(addDaysYMD(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date()), -1))}
                className="px-2.5 py-1.5 rounded-xl bg-slate-800 text-slate-300 text-[11px] font-bold cursor-pointer"
              >
                Kemarin
              </button>
              <button
                type="button"
                onClick={loadBriefing}
                disabled={briefingLoading}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${briefingLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {briefingData?.summary && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-black">
                <span className="px-2.5 py-1 rounded-xl bg-slate-800 text-slate-200 border border-slate-700">
                  Terjadwal: {briefingData.summary.totalScheduled}
                </span>
                <span className="px-2.5 py-1 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  Hadir: {briefingData.summary.totalPresent}
                </span>
                <span className="px-2.5 py-1 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-500/30">
                  Belum/Absen: {briefingData.summary.totalAbsent}
                </span>
                {briefingData.summary.totalLeaves > 0 && (
                  <span className="px-2.5 py-1 rounded-xl bg-sky-500/15 text-sky-300 border border-sky-500/30">
                    Izin/Cuti: {briefingData.summary.totalLeaves}
                  </span>
                )}
              </div>
            )}
          </div>

          {briefingLoading ? (
            <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-8 text-center text-xs text-slate-400">
              Memuat ringkasan shift eksekutif...
            </div>
          ) : !briefingData || (briefingData.groups?.length === 0 && briefingData.leaves?.length === 0 && briefingData.backups?.length === 0) ? (
            <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-8 text-center text-xs text-slate-400">
              Belum ada jadwal roster yang terisi untuk tanggal {briefingDate}.
            </div>
          ) : (() => {
            const byVenueFloor = new Map();
            for (const g of briefingData.groups || []) {
              const vfKey = `${g.venue}|||${g.floor}`;
              if (!byVenueFloor.has(vfKey)) byVenueFloor.set(vfKey, { venue: g.venue, floor: g.floor, rows: [], pikets: [] });
              byVenueFloor.get(vfKey).rows.push(g);
            }
            for (const pk of briefingData.pikets || []) {
              const vfKey = `${pk.venue}|||${pk.floor}`;
              if (!byVenueFloor.has(vfKey)) byVenueFloor.set(vfKey, { venue: pk.venue, floor: pk.floor, rows: [], pikets: [] });
              byVenueFloor.get(vfKey).pikets.push(pk);
            }
            const floorSections = Array.from(byVenueFloor.values());

            return (
              <div className="space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {floorSections.map((sec) => {
                    const isLt1 = sec.floor.includes('1');
                    return (
                      <div key={`${sec.venue}-${sec.floor}`} className="bg-[#161b24] border border-slate-800 rounded-3xl p-4 space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                          <span className={`px-2.5 py-1 rounded-xl text-[11px] font-black border ${
                            isLt1
                              ? 'bg-purple-500/20 text-purple-200 border-purple-500/40'
                              : 'bg-blue-500/20 text-blue-200 border-blue-500/40'
                          }`}>
                            {sec.venue} • {sec.floor}
                          </span>
                          <span className="text-[11px] font-bold text-slate-400">
                            {sec.rows.reduce((a, r) => a + r.staff.filter((s) => s.status !== 'ABSENT').length, 0)}/
                            {sec.rows.reduce((a, r) => a + r.staff.length, 0)} Hadir
                          </span>
                        </div>

                        <div className="space-y-2.5">
                          {sec.rows.map((r) => (
                            <div key={`${r.division}-${r.shiftName}-${r.startTime}`} className="bg-[#11151d] border border-slate-800/80 rounded-2xl p-3 space-y-2">
                              <div className="flex items-center justify-between text-xs font-black">
                                <span className="text-white">
                                  {r.division} • {r.shiftName} {r.startTime ? `(${r.startTime})` : ''}
                                </span>
                                <span className="text-emerald-300 font-mono">{r.staff.length} orang</span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {r.staff.map((st) => {
                                  const isMangkir = (() => {
                                    if (st.status !== 'ABSENT') return false;
                                    const parts = new Intl.DateTimeFormat('en-CA', {
                                      timeZone: 'Asia/Makassar',
                                      year: 'numeric', month: '2-digit', day: '2-digit',
                                      hour: '2-digit', minute: '2-digit', hour12: false
                                    }).formatToParts(new Date());
                                    const pm = {};
                                    for (const p of parts) pm[p.type] = p.value;
                                    const todayYmd = `${pm.year}-${pm.month}-${pm.day}`;
                                    if (briefingDate < todayYmd) return true;
                                    if (briefingDate > todayYmd) return false;
                                    if (!r.startTime || !/^\d{1,2}:\d{2}/.test(String(r.startTime))) return false;
                                    const [hh, mm] = String(r.startTime).split(':').map(Number);
                                    const nowMins = (Number(pm.hour === '24' ? 0 : pm.hour) * 60) + Number(pm.minute);
                                    return nowMins >= (hh * 60 + mm + 30);
                                  })();
                                  const stAssign = briefingStationMap[String(st.name || '').trim().toLowerCase()] || null;
                                  return (
                                    <span
                                      key={st.name}
                                      className={`px-2.5 py-1 rounded-xl text-[11px] font-black border inline-flex items-center gap-1 ${
                                        st.status === 'MATCH'
                                          ? 'bg-emerald-500/15 text-emerald-200 border-emerald-500/40'
                                          : st.status === 'MISMATCH'
                                            ? 'bg-amber-500/15 text-amber-200 border-amber-500/40'
                                            : 'bg-rose-500/15 text-rose-200 border-rose-500/40'
                                      }`}
                                    >
                                      <span>{st.status === 'MATCH' ? '✓' : st.status === 'MISMATCH' ? '!' : '✕'}</span>
                                      <span>{st.name}</span>
                                      {stAssign && (
                                        <span
                                          className="text-[9px] px-1.5 py-0.5 rounded font-black text-slate-950"
                                          style={{ background: stAssign.color || '#D4AF37' }}
                                          title={stAssign.status === 'APPROVED' ? 'Published' : 'Menunggu ACC'}
                                        >
                                          {stAssign.stationName}{stAssign.note ? ` · ${stAssign.note}` : ''}{stAssign.status !== 'APPROVED' ? '*' : ''}
                                        </span>
                                      )}
                                      {isMangkir && (
                                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-600 text-white font-black tracking-wide">
                                          MANGKIR
                                        </span>
                                      )}
                                      {st.checkInTime && (
                                        <span className="text-[9px] opacity-80 font-mono">({st.checkInTime}{st.isLate ? ' Telat' : ''})</span>
                                      )}
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                          ))}

                          {sec.pikets.length > 0 && (
                            <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-3 space-y-1.5">
                              <div className="text-[11px] font-black text-amber-300 uppercase">Piket Area ({sec.floor})</div>
                              <div className="flex flex-wrap gap-1.5">
                                {sec.pikets.map((pk, idx) => (
                                  <span
                                    key={`${pk.staffName}-${idx}`}
                                    className={`px-2.5 py-1 rounded-xl text-[11px] font-black border inline-flex items-center gap-1 ${
                                      pk.status !== 'ABSENT'
                                        ? 'bg-emerald-500/15 text-emerald-200 border-emerald-500/40'
                                        : 'bg-rose-500/15 text-rose-200 border-rose-500/40'
                                    }`}
                                  >
                                    <span>{pk.status !== 'ABSENT' ? '✓' : '✕'}</span>
                                    <span>{pk.staffName}</span>
                                    <span className="text-[9px] opacity-80">({pk.label})</span>
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {(briefingData.leaves?.length > 0 || briefingData.backups?.length > 0 || briefingData.flexStaff?.length > 0) && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {briefingData.leaves?.length > 0 && (
                      <div className="bg-[#161b24] border border-sky-500/30 rounded-2xl p-3 space-y-1.5">
                        <div className="text-[11px] font-black text-sky-300 uppercase">Izin / Cuti / Sakit ACC</div>
                        <div className="flex flex-wrap gap-1.5">
                          {briefingData.leaves.map((lv) => (
                            <span key={lv.staffName} className="px-2 py-0.5 rounded-lg bg-sky-500/15 border border-sky-500/30 text-[11px] font-bold text-sky-200">
                              {lv.staffName} ({lv.leaveType}{lv.checkedIn ? ` • Masuk ${lv.checkInTime}` : ''})
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {briefingData.backups?.length > 0 && (
                      <div className="bg-[#161b24] border border-emerald-500/30 rounded-2xl p-3 space-y-1.5">
                        <div className="text-[11px] font-black text-emerald-300 uppercase">Backup / Masuk Saat OFF</div>
                        <div className="flex flex-wrap gap-1.5">
                          {briefingData.backups.map((bk) => (
                            <span key={bk.staffName} className="px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-bold text-emerald-200">
                              {bk.staffName} ({bk.division} • {bk.checkInTime})
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {briefingData.flexStaff?.length > 0 && (
                      <div className="bg-[#161b24] border border-purple-500/30 rounded-2xl p-3 space-y-1.5">
                        <div className="text-[11px] font-black text-purple-300 uppercase">Jadwal Fleksibel 9 Jam</div>
                        <div className="flex flex-wrap gap-1.5">
                          {briefingData.flexStaff.map((fl) => (
                            <span key={fl.staffName} className="px-2 py-0.5 rounded-lg bg-purple-500/15 border border-purple-500/30 text-[11px] font-bold text-purple-200">
                              {fl.status === 'MATCH' ? `${fl.staffName} (${fl.checkInTime})` : `${fl.staffName} (Belum Absen)`}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* SUBTAB 0: ALL-IN-ONE VISUAL ROSTER SUMMARY (1-CLICK MANAGER VIEW) */}
      {subTab === 'SUMMARY' && (() => {
        const grouped = new Map();
        staffList.forEach((st) => {
          if (isExcludedFromRoster(st)) return;
          const rDiv = st.roster_division || st.division || 'Lainnya';
          const isCS = String(rDiv).toLowerCase().includes('cleaning');
          if (!isCS && venueFilter !== 'ALL' && st.venue !== venueFilter) return;
          if (divisionFilter !== 'ALL' && st.division !== divisionFilter && rDiv !== divisionFilter) return;
          const key = isCS ? 'CLEANING_ALL' : `${st.venue}|||${rDiv}`;
          if (!grouped.has(key)) {
            grouped.set(key, {
              venue: isCS ? 'JP & LuckyCat' : st.venue,
              division: isCS ? 'Cleaning Service' : rDiv,
              isCombinedCS: isCS,
              staff: []
            });
          }
          grouped.get(key).staff.push(st);
        });
        const groups = Array.from(grouped.values());

        const effectiveFocusDate = dates.some((d) => d.date === summaryFocusDate)
          ? summaryFocusDate
          : (dates[0]?.date || summaryFocusDate);

        const getVisualCell = (cell, st) => {
          if (!cell) return { bg: '#f1f5f9', title: '-', sub: '', floor: '', isWork: false };
          const leaveLbl = cell.leaveType || (['CUTI', 'IZIN', 'SAKIT'].includes(String(cell.label || '').toUpperCase()) ? String(cell.label).toUpperCase() : '');
          if (leaveLbl) return { bg: '#bae6fd', boxShadow: 'inset 0 0 0 2px #0284c7', title: leaveLbl, sub: 'ACC', floor: '', isWork: false };
          if (cell.lockedByFlexible || cell.startTime === 'FLEXIBLE') return { bg: '#ddd6fe', boxShadow: 'inset 0 0 0 2px #6d28d9', title: 'Fleksibel 9J ', sub: 'Terkunci', floor: '', isWork: true };
          if (cell.isOff) return { bg: '#86efac', title: 'Off', sub: '', floor: '', isWork: false };
          const isSplitCell = Boolean(cell.isSplit || cell.scheduleId === 'cs_split' || String(cell.label || '').toUpperCase().startsWith('SPLIT'));
          if (isSplitCell) {
            const s1s = cell.splitSessions?.[0]?.start || splitConfig.s1Start;
            const s1e = cell.splitSessions?.[0]?.end || splitConfig.s1End;
            const s2s = cell.splitSessions?.[1]?.start || splitConfig.s2Start;
            const s2e = cell.splitSessions?.[1]?.end || splitConfig.s2End;
            return {
              bg: '#99f6e4',
              boxShadow: 'inset 0 0 0 2.5px #0f766e',
              title: 'SPLIT (2x)',
              sub: cell.note || `${s1s}-${s1e} · ${s2s}-${s2e}`,
              floor: '',
              isWork: true
            };
          }
          const startH = cell.startTime ? parseInt(String(cell.startTime).slice(0, 2), 10) : 10;
          const isMorning = !Number.isNaN(startH) && startH < 14;
          const lcFloorDiv = st && isLuckyCatFloorDivision(st.venue, st.division);
          const isNight = !Number.isNaN(startH) && startH >= 18;
          const isMiddle = !isMorning && !isNight;
          const effectiveFloor = cell.floor || (lcFloorDiv && !isNight ? 'Lt. 3' : '');
          const isLt1 = String(effectiveFloor).toLowerCase().includes('1');
          const isLt3 = String(effectiveFloor).toLowerCase().includes('3');
          let bg = isMorning ? (isLt1 ? '#ddd6fe' : '#7dd3fc') : isMiddle ? '#99f6e4' : (isLt1 ? '#e9d5ff' : '#fed7aa');
          let boxShadow;
          const noteLower = String(cell.note || '').toLowerCase();
          if (noteLower.includes('lt 1') || noteLower.includes('lantai 1')) {
            bg = '#f0abfc';
            boxShadow = 'inset 0 0 0 2px #a21caf';
          } else if (cell.note) {
            bg = '#fde047';
            boxShadow = 'inset 0 0 0 2px #b45309';
          }
          const baseLabel = isMorning ? 'Morning' : isMiddle ? 'Middle' : 'Night';
          const title = isLt1
            ? `${baseLabel} (Lt. 1)`
            : isLt3
              ? `${baseLabel} (Lt. 3)`
              : lcFloorDiv
                ? `${baseLabel} (Pilih Lt!)`
                : baseLabel;
          return {
            bg,
            boxShadow,
            title,
            sub: [effectiveFloor, cell.note].filter(Boolean).join(' • '),
            floor: effectiveFloor,
            isWork: true
          };
        };

        return (
          <div className="space-y-4">
            {/* 1. Submission Status Checklist Across All Divisions */}
            <div
              className="rounded-3xl p-4 space-y-3"
              style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: 'var(--rz-ink-muted)' }}
                >
                  Status Pengumpulan Roster ({weekStart} s/d {addDaysYMD(weekStart, 6)})
                </h3>
                <button
                  onClick={loadRoster}
                  className="px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-colors"
                  style={{ background: 'var(--rz-surface-muted)', color: 'var(--rz-ink)', border: '1px solid var(--rz-border)' }}
                >
                  Refresh
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                {groups.map((grp) => {
                  const filledCount = grp.staff.filter((st) => {
                    const days = entriesByStaff[String(st.id)] || {};
                    return dates.some((d) => Boolean(days[d.date]));
                  }).length;
                  const shortVenue = grp.isCombinedCS ? 'JP & LC' : ((grp.venue || '').toLowerCase().includes('jp') ? 'JP' : 'LC');
                  const divKey = getRosterApprovalKey(grp.venue, grp.division);
                  const appStatus = approvals[divKey]?.status || 'DRAFT';
                  const isPublished = appStatus === 'PUBLISHED';
                  const isPending = appStatus === 'PENDING_MANAGER';
                  const pillStyle = isPublished
                    ? { background: 'var(--rz-ok-bg)', color: 'var(--rz-ok-fg)' }
                    : isPending
                      ? { background: 'var(--rz-warn-bg, rgba(245,158,11,0.16))', color: 'var(--rz-warn-fg, #b45309)' }
                      : { background: 'var(--rz-soft)', color: 'var(--rz-soft-fg)' };
                  const dotColor = isPublished ? 'var(--rz-ok-fg)' : isPending ? 'var(--rz-warn-fg, #d97706)' : 'var(--rz-brand)';
                  return (
                    <div
                      key={`${grp.venue}-${grp.division}`}
                      className="px-3 py-2.5 rounded-2xl flex items-center justify-between gap-2"
                      style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)' }}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: dotColor }} />
                          <span className="text-xs font-bold truncate" style={{ color: 'var(--rz-ink)' }}>
                            {grp.division} {shortVenue}
                          </span>
                          <span className="text-[11px] font-semibold tabular-nums shrink-0" style={{ color: 'var(--rz-ink-muted)' }}>
                            ({filledCount}/{grp.staff.length})
                          </span>
                        </div>
                        <span
                          className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold"
                          style={pillStyle}
                        >
                          {isPublished ? 'Published' : isPending ? 'Menunggu ACC' : 'Draft'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isPublished && (
                          <button
                            type="button"
                            onClick={() => handleManagerApproval(grp.venue, grp.division, 'PUBLISH')}
                            disabled={saving}
                            className="rz-btn-primary px-2.5 py-1 rounded-full text-[10px] font-bold cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            ACC & Publish
                          </button>
                        )}
                        {appStatus !== 'DRAFT' && (
                          <button
                            type="button"
                            onClick={() => handleManagerApproval(grp.venue, grp.division, 'REVISION')}
                            disabled={saving}
                            className="px-2.5 py-1 rounded-full text-[10px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50 transition-colors"
                            style={{ background: 'var(--rz-surface)', color: 'var(--rz-ink-muted)', border: '1px solid var(--rz-border)' }}
                          >
                            Revisi
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 2. Quick "Who Works On Date / Tomorrow" Spotlight */}
            <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-black uppercase tracking-wider text-blue-300">
                  Cek Cepat: Siapa Masuk Tanggal {effectiveFocusDate}
                </h3>
                <div className="flex flex-wrap gap-1">
                  {dates.map((d) => (
                    <button
                      key={d.date}
                      onClick={() => setSummaryFocusDate(d.date)}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-black cursor-pointer transition ${
                        effectiveFocusDate === d.date
                          ? 'bg-blue-600 text-white'
                          : 'bg-[#11151d] text-slate-400 hover:text-white border border-slate-800'
                      }`}
                    >
                      {d.shortName} {d.dayNum}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {groups.map((grp) => {
                  const shortVenue = grp.isCombinedCS ? 'JP & LC' : ((grp.venue || '').toLowerCase().includes('jp') ? 'JP' : 'LC');
                  const working = [];
                  const offOrLeave = [];
                  grp.staff.forEach((st) => {
                    const cell = entriesByStaff[String(st.id)]?.[effectiveFocusDate];
                    const vc = getVisualCell(cell, st);
                    if (summaryFloorFilter !== 'ALL' && vc.floor && vc.floor !== summaryFloorFilter) return;
                    if (vc.isWork) {
                      working.push({ name: st.name, ...vc, startTime: cell?.startTime || '' });
                    } else if (summaryFloorFilter === 'ALL') {
                      offOrLeave.push({ name: st.name, title: vc.title });
                    }
                  });
                  return (
                    <div key={`day-${grp.venue}-${grp.division}`} className="bg-[#11151d] border border-slate-800 rounded-2xl p-3 space-y-2">
                      <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                        <span className="text-xs font-black text-white">{grp.division} {shortVenue}</span>
                        <span className="text-[10px] font-black text-emerald-300">{working.length} Masuk</span>
                      </div>
                      {working.length === 0 ? (
                        <div className="text-[11px] text-slate-500">Belum ada / tidak ada yang masuk.</div>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {working.map((w) => (
                            <span
                              key={w.name}
                              style={{ background: w.bg }}
                              className="px-2 py-0.5 rounded-lg text-[10px] font-black text-slate-950"
                            >
                              {w.name} • {w.title}{w.sub ? ` (${w.sub})` : ''}
                            </span>
                          ))}
                        </div>
                      )}
                      {offOrLeave.length > 0 && (
                        <div className="text-[10px] text-slate-400">
                          Off/Izin: {offOrLeave.map((o) => `${o.name}${o.title !== 'Off' && o.title !== '-' ? ` (${o.title})` : ''}`).join(', ')}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. Visual Color-Coded Schedule Cards per Division */}
            <div className="space-y-4">
              {groups.map((grp) => {
                const shortVenue = grp.isCombinedCS ? 'JP & LC' : ((grp.venue || '').toLowerCase().includes('jp') ? 'JP' : 'LC');
                const sheetTitle = grp.isCombinedCS ? 'CLEANING SERVICE (JP & LC)' : `${grp.division.toUpperCase()} ${shortVenue}`;
                const divKey = getRosterApprovalKey(grp.venue, grp.division);
                const appRec = approvals[divKey];
                const isPublished = appRec?.status === 'PUBLISHED';
                const accName = (!appRec?.approvedBy || appRec.approvedBy === 'Manager') ? 'Operational Manager' : appRec.approvedBy;
                return (
                  <div key={`card-${grp.venue}-${grp.division}`} className="rz-paper-sheet bg-white text-slate-900 rounded-2xl p-3 sm:p-5 shadow-xl border-2 border-slate-300 space-y-3">
                    <div className="flex items-center justify-between gap-2 border-b-2 border-slate-200 pb-2">
                      <div>
                        {isPublished && (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 mb-1 rounded-md bg-emerald-100 border border-emerald-400 text-[10px] font-black text-emerald-900">
                            <span>Acc by : {accName}</span>
                          </div>
                        )}
                        <div className="text-[11px] font-black text-slate-800">{grp.venue}</div>
                        <div className="text-[10px] font-bold text-slate-500">{weekStart} s/d {addDaysYMD(weekStart, 6)}</div>
                      </div>
                      <h4 className="text-base sm:text-lg font-black underline decoration-2 underline-offset-4 text-slate-950 uppercase">
                        {sheetTitle}
                      </h4>
                      <img src="/staff-portal-logo.png" alt="Staff Portal" className="h-10 w-auto object-contain shrink-0" />
                    </div>

                    <div className="overflow-x-auto rounded-lg border-2 border-slate-800">
                      <table className="w-full border-collapse text-[10px] sm:text-xs text-center">
                        <thead>
                          <tr className="bg-slate-100 text-slate-900 font-black">
                            <th rowSpan={2} className="border border-slate-700 py-1.5 px-2.5 text-left min-w-[110px]">Staf</th>
                            {dates.map((d) => (
                              <th key={d.date} className="border border-slate-700 py-1 px-1.5 min-w-[78px]">{d.dayNum}</th>
                            ))}
                          </tr>
                          <tr className="bg-slate-50 text-slate-700 font-bold text-[10px]">
                            {dates.map((d) => (
                              <th key={d.date} className="border border-slate-700 py-1 px-1.5">{d.dayName}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {grp.staff.map((st) => (
                            <tr key={st.id}>
                              <td className="border border-slate-700 py-1.5 px-2.5 text-left font-black text-slate-950 bg-white">
                                {st.name}
                              </td>
                              {dates.map((d) => {
                                const cell = entriesByStaff[String(st.id)]?.[d.date];
                                const vc = getVisualCell(cell, st);
                                const dimmed = summaryFloorFilter !== 'ALL' && vc.floor && vc.floor !== summaryFloorFilter;
                                return (
                                  <td
                                    key={d.date}
                                    style={{ background: vc.bg, boxShadow: vc.boxShadow, opacity: dimmed ? 0.25 : 1 }}
                                    className="border border-slate-700 py-1 px-1 leading-tight text-slate-950"
                                  >
                                    <div className="font-black text-[10px] sm:text-[11px]">{vc.title}</div>
                                    {vc.sub && <div className="text-[8.5px] font-bold text-slate-900/90 mt-0.5">{vc.sub}</div>}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* SUBTAB 1: INTERACTIVE EXCEL-STYLE ROSTER TABLE + DROPDOWN */}
      {subTab === 'ROSTER' && (
        <div className="space-y-3">
          {(() => {
            const piketWarnings = validateLuckyCatServerPiketPerShift(dates, filteredStaff, entriesByStaff, weekAuditMap);
            return piketWarnings.length > 0 ? (
              <div className="bg-amber-950/50 border border-amber-500/50 rounded-2xl p-3 space-y-1">
                <div className="text-[11px] font-black text-amber-300 uppercase flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Flag Piket Toilet Server LC (Wajib Tepat 1 Orang / Shift — {piketWarnings.length} temuan)</span>
                </div>
                <div className="max-h-28 overflow-y-auto space-y-0.5">
                  {piketWarnings.map((w, idx) => (
                    <div key={idx} className="text-[11px] text-amber-100 font-semibold">• {w}</div>
                  ))}
                </div>
              </div>
            ) : null;
          })()}
          <div className="bg-[#161b24] border border-slate-800 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-300">
              Tap sel jadwal staff mana saja untuk memilih <strong className="text-white">Shift, Lantai, & Piket</strong> lewat dropdown
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleCopyPrevWeek}
                disabled={saving}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Minggu Lalu</span>
              </button>
              <button
                onClick={handleAutoFill61}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Auto 6-1</span>
              </button>
              <button
                onClick={handleSaveRoster}
                disabled={saving}
                className={`px-4 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition ${
                  dirtyCount > 0 ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/30' : 'bg-blue-600 text-white'
                }`}
              >
                <Save className="w-3.5 h-3.5" />
                <span>Simpan Roster {dirtyCount > 0 ? `(${dirtyCount})` : ''}</span>
              </button>
            </div>
          </div>

          <div className="rz-paper-sheet bg-white rounded-3xl overflow-hidden shadow-xl border border-slate-700">
            <div className="overflow-x-auto">
              <table className="w-full text-center border-collapse text-xs min-w-[700px]">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-300 text-[11px] font-black text-slate-900">
                    <th className="sticky left-0 z-10 bg-slate-100 border-r border-slate-300 py-2.5 px-3 text-left min-w-[140px] shadow-[2px_0_4px_rgba(0,0,0,0.06)]">
                      Nama Staff
                    </th>
                    {dates.map((d) => (
                      <th key={d.date} className="border-r border-slate-300 py-2 px-2 text-center min-w-[95px]">
                        <div className="font-mono text-xs">{d.dayNum}</div>
                        <div className="text-[10px] font-bold text-slate-600">{d.shortName}</div>
                      </th>
                    ))}
                    <th className="py-2 px-3 text-center min-w-[60px]">Kerja</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr><td colSpan={9} className="py-8 text-center text-slate-600 bg-white">Memuat data roster...</td></tr>
                  ) : filteredStaff.length === 0 ? (
                    <tr><td colSpan={9} className="py-8 text-center text-slate-600 bg-white">Tidak ada staff aktif pada filter ini.</td></tr>
                  ) : (
                    filteredStaff.map((st) => {
                      const sid = String(st.id);
                      const staffDays = entriesByStaff[sid] || {};
                      const workCount = dates.filter((d) => {
                        const dc = staffDays[d.date];
                        return dc && !dc.isOff && !dc.isAlpha && String(dc.label || '').toUpperCase() !== 'ALPHA';
                      }).length;
                      const lcFloorDiv = isLuckyCatFloorDivision(st.venue, st.division);
                      return (
                        <tr key={sid} className="border-b border-slate-300">
                          <td className="sticky left-0 z-10 bg-white border-r border-slate-300 py-2 px-3 text-left shadow-[2px_0_4px_rgba(0,0,0,0.06)]">
                            <div className="font-black text-slate-950">{st.name}</div>
                            <div className="text-[10px] font-bold text-slate-500">{st.division}</div>
                          </td>
                          {dates.map((d) => {
                            const cell = staffDays[d.date];
                            const leaveLbl = cell?.leaveType || (['CUTI', 'IZIN', 'SAKIT'].includes(String(cell?.label || '').toUpperCase()) ? String(cell.label).toUpperCase() : '');
                            const isFlexLocked = Boolean(cell?.lockedByFlexible || cell?.startTime === 'FLEXIBLE');
                            const isLocked = isFlexLocked;
                            const isOff = Boolean(cell?.isOff);
                            const startH = cell?.startTime ? parseInt(String(cell.startTime).slice(0, 2), 10) : 10;
                            const isMorning = !Number.isNaN(startH) && startH < 14;
                            const isNight = !Number.isNaN(startH) && startH >= 18;
                            const effFloor = cell && !isOff ? (cell.floor || (lcFloorDiv && !isNight ? 'Lt. 3' : '')) : '';
                            const isManualAlpha = Boolean(cell?.isAlpha || String(cell?.label || '').toUpperCase() === 'ALPHA');
                            const missingFloor = Boolean(cell && !leaveLbl && !isOff && !isManualAlpha && !isFlexLocked && lcFloorDiv && isNight && !effFloor);
                            const isLt1 = String(effFloor).toLowerCase().includes('1');
                            const isLt3 = String(effFloor).toLowerCase().includes('3');

                            let bg = '#f1f5f9';
                            let title = '-';
                            let sub = '';
                            let textColor = '#0f172a';
                            let subColor = 'rgba(15, 23, 42, 0.88)';
                            let cellBoxShadow;

                            const auditSt = weekAuditMap[`${sid}:${d.date}`] || (st.uuid && weekAuditMap[`${st.uuid}:${d.date}`]) || null;

                            if (leaveLbl) {
                              bg = '#bae6fd';
                              textColor = '#0c4a6e';
                              subColor = '#0369a1';
                              cellBoxShadow = 'inset 0 0 0 2px #0284c7';
                              title = `${leaveLbl} `;
                              sub = 'ACC Manager';
                            } else if (isFlexLocked) {
                              bg = '#ddd6fe';
                              title = 'Fleksibel 9J ';
                              sub = 'Terkunci';
                            } else if (cell?.isOff) {
                              bg = '#86efac';
                              title = 'Off';
                              if (auditSt === 'BACKUP_OFF') {
                                cellBoxShadow = 'inset 0 0 0 2px #ea580c';
                                sub = 'Masuk di OFF';
                              }
                            } else if (cell) {
                              const isSplitCell = Boolean(cell.isSplit || cell.scheduleId === 'cs_split' || String(cell.label || '').toUpperCase().startsWith('SPLIT'));
                              const base = isSplitCell ? 'SPLIT' : (isMorning ? 'Morning' : isNight ? 'Night' : (cell.label || 'Middle'));
                              if (auditSt === 'ALPA' || isManualAlpha || cell?.isBlocked) {
                                bg = '#dc2626';
                                textColor = '#ffffff';
                                subColor = 'rgba(255, 255, 255, 0.94)';
                                cellBoxShadow = cell?.isBlocked ? 'inset 0 0 0 2.5px #450a0a' : 'inset 0 0 0 2px #7f1d1d';
                                title = cell?.isBlocked ? 'ALPHA · DIBLOKIR' : (isSplitCell ? 'ALPHA · SPLIT' : 'ALPHA');
                                sub = cell?.isBlocked
                                  ? (cell.blockReason ? `${cell.blockReason}` : 'Diblokir Management')
                                  : isManualAlpha
                                    ? 'Manual · Tidak Masuk'
                                    : `${base}${effFloor ? ` (${effFloor})` : ''} · Tidak Masuk`;
                              } else if (isSplitCell) {
                                bg = '#99f6e4';
                                textColor = '#0f172a';
                                subColor = '#115e59';
                                cellBoxShadow = 'inset 0 0 0 2.5px #0f766e';
                                const s1s = cell.splitSessions?.[0]?.start || splitConfig.s1Start;
                                const s1e = cell.splitSessions?.[0]?.end || splitConfig.s1End;
                                const s2s = cell.splitSessions?.[1]?.start || splitConfig.s2Start;
                                const s2e = cell.splitSessions?.[1]?.end || splitConfig.s2End;
                                title = auditSt === 'BEDA_SHIFT' ? 'SPLIT (1/2) ' : 'SPLIT (2x)';
                                sub = cell.note || `${s1s}-${s1e} · ${s2s}-${s2e}`;
                              } else {
                                bg = isMorning ? '#7dd3fc' : isLt1 ? '#e9d5ff' : '#fed7aa';
                                const noteLower = String(cell.note || '').toLowerCase();
                                if (noteLower.includes('lt 1') || noteLower.includes('lantai 1')) {
                                  bg = '#f0abfc';
                                  cellBoxShadow = 'inset 0 0 0 2px #a21caf';
                                } else if (cell.note) {
                                  bg = '#fde047';
                                  cellBoxShadow = 'inset 0 0 0 2px #b45309';
                                }
                                if (missingFloor) {
                                  bg = '#fed7aa';
                                  cellBoxShadow = 'inset 0 0 0 2px #ea580c';
                                } else if (auditSt === 'BEDA_SHIFT') {
                                  cellBoxShadow = 'inset 0 0 0 2px #ea580c';
                                }
                                const isCustomCell = Boolean(
                                  cell.isCustom ||
                                  String(cell.scheduleId || '').startsWith('custom_') ||
                                  String(cell.note || '').toLowerCase().includes('custom by manager')
                                );
                                if (isCustomCell) {
                                  bg = '#fef3c7';
                                  cellBoxShadow = 'inset 0 0 0 2px #d97706';
                                  title = missingFloor
                                    ? 'Custom '
                                    : isLt1
                                      ? 'Custom (Lt. 1)'
                                      : isLt3
                                        ? 'Custom (Lt. 3)'
                                        : 'Custom';
                                  sub = missingFloor
                                    ? 'Pilih Lt.1/3'
                                    : `${cell.startTime || ''}${cell.endTime ? `–${cell.endTime}` : ''}\nCustom by Manager`;
                                } else {
                                  title = missingFloor
                                    ? `${base} `
                                    : isLt1
                                      ? `${base} (Lt. 1)`
                                      : isLt3
                                        ? `${base} (Lt. 3)`
                                        : base;
                                  sub = missingFloor ? 'Pilih Lt.1/3' : (cell.note || (auditSt === 'BEDA_SHIFT' ? 'Beda Shift' : ''));
                                }
                              }
                            }

                            return (
                              <td
                                key={d.date}
                                onClick={() => {
                                  if (isLocked) {
                                    showToast(
                                      isFlexLocked
                                        ? 'Terkunci: Staff ini masuk jadwal Fleksibel 9 Jam.'
                                        : `Terkunci: ${leaveLbl} sudah di-ACC Manager.`,
                                      'warning'
                                    );
                                    return;
                                  }
                                  setShowAllShiftOptions(false);
                                  setEditingCell({ staff: st, dateObj: d });
                                }}
                                style={{ background: bg, boxShadow: cellBoxShadow }}
                                className={`border-r border-slate-300 py-2 px-2 text-center transition select-none min-w-[116px] ${
                                  isLocked ? 'cursor-not-allowed opacity-90' : 'cursor-pointer hover:ring-2 hover:ring-inset hover:ring-slate-900/40'
                                }`}
                              >
                                <div className="font-black text-[11px] whitespace-nowrap" style={{ color: textColor }}>{title}</div>
                                {sub && (
                                  <div className="text-[9.5px] font-bold mt-0.5 leading-tight whitespace-pre-line" style={{ color: subColor }}>{sub}</div>
                                )}
                              </td>
                            );
                          })}
                          <td className="py-2 px-3 text-center font-mono font-black text-emerald-700 bg-slate-50">
                            {workCount} hr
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
      )}

      {/* Manager Cell Dropdown / Action Sheet */}
      {editingCell && (() => {
        const targetSt = editingCell.staff;
        const d = editingCell.dateObj;
        const cell = entriesByStaff[String(targetSt.id)]?.[d.date];
        const staffRawScheds = schedules.filter(
          (sc) => sc.venue === targetSt.venue && sc.division === targetSt.division
        );
        const staffScheds = expandScheduleOptionsWithFloors(
          staffRawScheds.length > 0 ? staffRawScheds : schedules.filter((sc) => sc.venue === targetSt.venue)
        );
        const lcFloorDiv = isLuckyCatFloorDivision(targetSt.venue, targetSt.division);
        const divLow = String(targetSt.division || '').toLowerCase();
        const venueLow = String(targetSt.venue || '').toLowerCase();
        const isOff = !cell || cell.isOff;
        const isManualAlpha = Boolean(cell?.isAlpha || String(cell?.label || '').toUpperCase() === 'ALPHA');
        const cellAuditSt = weekAuditMap[`${targetSt.id}:${d.date}`] || (targetSt.uuid ? weekAuditMap[`${targetSt.uuid}:${d.date}`] : null);
        const isCellAlpha = cellAuditSt === 'ALPA' || isManualAlpha;
        const startH = cell?.startTime ? parseInt(String(cell.startTime).slice(0, 2), 10) : 10;
        const isNight = !Number.isNaN(startH) && startH >= 18;
        const effFloor = !isOff ? String(cell.floor || (lcFloorDiv && !isNight ? 'Lt. 3' : '')) : '';
        const notePresets = [];
        if (!isOff) {
          if (divLow.includes('cleaning')) notePresets.push({ label: 'Piket Toilet', icon: '' });
          else if (divLow.includes('server') && venueLow.includes('jp')) notePresets.push({ label: 'Piket Bar', icon: '' });
          else if (divLow.includes('server') && !venueLow.includes('jp')) {
            if (effFloor.includes('1')) notePresets.push({ label: 'Piket Toilet Lt 1', icon: '' });
            else if (effFloor.includes('3')) notePresets.push({ label: 'Piket Toilet Lt 3', icon: '' });
          }
        }
        return (
          <div
            className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setEditingCell(null)}
          >
            <div
              className="bg-[#161b24] border border-slate-700 rounded-t-3xl sm:rounded-3xl w-full max-w-md p-5 space-y-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div>
                  <div className="text-sm font-black text-white">{targetSt.name}</div>
                  <div className="text-[11px] text-slate-400 font-bold">{d.shortName}, {d.date} • {targetSt.venue} ({targetSt.division})</div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingCell(null)}
                  className="p-1.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">1. Pilih Shift &amp; Lantai</div>
                  <button
                    type="button"
                    onClick={() => setShowAllShiftOptions((v) => !v)}
                    className="px-2 py-0.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/35 text-blue-300 border border-blue-500/30 text-[10px] font-black cursor-pointer transition"
                  >
                    {showAllShiftOptions ? 'Tutup Pilihan Lain' : '+ Semua Shift / Custom'}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-0.5">
                  {staffScheds.map((sc) => {
                    const isLt1 = String(sc.floor || '').toLowerCase().includes('1');
                    const scH = sc.start_time ? parseInt(String(sc.start_time).slice(0, 2), 10) : 10;
                    const scNight = !Number.isNaN(scH) && scH >= 18;
                    const active = cell && !cell.isOff && String(cell.scheduleId) === String(sc.id)
                      && (!sc.floor || String(cell.floor || '').toLowerCase() === String(sc.floor).toLowerCase()
                        || (lcFloorDiv && !scNight && sc.floor === 'Lt. 3' && !cell.floor));
                    return (
                      <button
                        key={sc.optionKey || sc.id}
                        type="button"
                        onClick={() => handleSetCell(targetSt, d.date, sc)}
                        className={`py-2.5 px-3 rounded-2xl border text-left leading-tight cursor-pointer transition ${
                          active
                            ? isLt1
                              ? 'bg-purple-600 text-white border-purple-300 ring-2 ring-purple-400/40 font-black'
                              : 'bg-blue-600 text-white border-blue-400 ring-2 ring-blue-400/40 font-black'
                            : isLt1
                              ? 'bg-[#11151d] border-purple-500/40 text-purple-300 hover:border-purple-400'
                              : 'bg-[#11151d] border-slate-700 text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        <div className="text-xs font-black">{sc.floor ? `${sc.floor} • ` : ''}{sc.name}</div>
                        <div className="text-[10px] opacity-80 font-mono">{sc.start_time} - {sc.end_time}</div>
                      </button>
                    );
                  })}
                  {divLow.includes('cleaning') && (() => {
                    const isSplitActive = Boolean(cell && !cell.isOff && (cell.isSplit || cell.scheduleId === 'cs_split' || String(cell.label || '').toUpperCase().startsWith('SPLIT')));
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          handleSetCell(targetSt, d.date, {
                            id: 'cs_split',
                            isSplit: true,
                            shift_number: 3,
                            name: 'SPLIT',
                            start_time: splitConfig.s1Start,
                            end_time: splitConfig.s2End,
                            splitSessions: [
                              { start: splitConfig.s1Start, end: splitConfig.s1End },
                              { start: splitConfig.s2Start, end: splitConfig.s2End }
                            ],
                            floor: ''
                          });
                        }}
                        className={`col-span-2 py-2.5 px-3 rounded-2xl border-2 text-left leading-tight cursor-pointer transition ${
                          isSplitActive
                            ? 'bg-teal-600 text-white border-teal-300 ring-2 ring-teal-400/40 font-black'
                            : 'bg-[#11151d] border-teal-500/60 text-teal-300 hover:border-teal-400'
                        }`}
                      >
                        <div className="text-xs font-black">SPLIT (2x Masuk · Cleaning Service)</div>
                        <div className="text-[10px] opacity-90 font-mono">
                          Sesi 1: {splitConfig.s1Start}-{splitConfig.s1End} · Sesi 2: {splitConfig.s2Start}-{splitConfig.s2End}
                        </div>
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => {
                      handleSetCell(targetSt, d.date, { isOff: true });
                      setEditingCell(null);
                    }}
                    className={`py-2.5 px-3 rounded-2xl border text-left cursor-pointer transition ${
                      cell?.isOff
                        ? 'bg-emerald-600 text-white border-emerald-400 font-black'
                        : 'bg-[#11151d] border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <div className="text-xs font-black">OFF (Libur)</div>
                    <div className="text-[10px] opacity-80">Hari libur</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleSetCell(targetSt, d.date, { isAlpha: true });
                      setEditingCell(null);
                    }}
                    className={`py-2.5 px-3 rounded-2xl border text-left cursor-pointer transition ${
                      isManualAlpha
                        ? 'bg-rose-600 text-white border-rose-400 font-black'
                        : 'bg-[#11151d] border-rose-500/40 text-rose-300 hover:border-rose-400'
                    }`}
                  >
                    <div className="text-xs font-black">ALPHA (Tidak Masuk)</div>
                    <div className="text-[10px] opacity-80">Tandai tidak masuk</div>
                  </button>
                  {cell && (
                    <button
                      type="button"
                      onClick={() => {
                        handleSetCell(targetSt, d.date, { isEmpty: true });
                        setEditingCell(null);
                      }}
                      className="py-2.5 px-3 rounded-2xl border border-slate-700 bg-[#11151d] text-slate-400 hover:text-white text-left cursor-pointer transition"
                    >
                      <div className="text-xs font-black">Kosongkan (-)</div>
                      <div className="text-[10px] opacity-80">Reset ke belum diisi</div>
                    </button>
                  )}
                </div>

                {showAllShiftOptions && (() => {
                  const seenKeys = new Set(
                    staffScheds.map((sc) => `${String(sc.name || '').toLowerCase()}|${sc.start_time}|${sc.end_time}`)
                  );
                  const otherScheds = [];
                  const sortedAll = [...(schedules || [])].sort((a, b) => {
                    const aSameVenue = a.venue === targetSt.venue ? 0 : 1;
                    const bSameVenue = b.venue === targetSt.venue ? 0 : 1;
                    return aSameVenue - bSameVenue || String(a.division || '').localeCompare(String(b.division || ''));
                  });
                  for (const sc of sortedAll) {
                    const k = `${String(sc.name || '').toLowerCase()}|${sc.start_time}|${sc.end_time}`;
                    if (seenKeys.has(k)) continue;
                    seenKeys.add(k);
                    otherScheds.push(sc);
                  }
                  return (
                    <div className="mt-2 pt-2 border-t border-slate-800 space-y-2">
                      {otherScheds.length > 0 && (
                        <>
                          <div className="text-[10px] font-black uppercase tracking-wider text-blue-300">
                            Shift Divisi Lain (Middle / Mid / dll)
                          </div>
                          <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto">
                            {otherScheds.map((sc) => {
                              const active = cell && !cell.isOff && String(cell.scheduleId) === String(sc.id);
                              return (
                                <button
                                  key={`other_${sc.id}`}
                                  type="button"
                                  onClick={() => {
                                    handleSetCell(targetSt, d.date, sc);
                                    showToast(`Shift ${sc.name} (${sc.start_time}-${sc.end_time}) diterapkan — klik "Simpan Roster" untuk menyimpan.`, 'success');
                                  }}
                                  className={`py-2 px-2.5 rounded-xl border text-left leading-tight cursor-pointer transition ${
                                    active
                                      ? 'bg-blue-600 text-white border-blue-400 font-black'
                                      : 'bg-[#11151d] border-slate-700 text-slate-300 hover:border-blue-400'
                                  }`}
                                >
                                  <div className="text-[11px] font-black truncate">{sc.name}</div>
                                  <div className="text-[9.5px] opacity-80 font-mono">{sc.start_time} - {sc.end_time}</div>
                                  <div className="text-[9px] text-slate-400 truncate">{sc.venue} · {sc.division}</div>
                                </button>
                              );
                            })}
                          </div>
                        </>
                      )}
                      <div className="p-2.5 rounded-xl bg-[#11151d] border border-slate-700 space-y-1.5">
                        <div className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                          Atau Buat Jam Shift Custom
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          <input
                            type="text"
                            value={customShiftName}
                            onChange={(e) => setCustomShiftName(e.target.value)}
                            placeholder="Nama (Middle)"
                            className="px-2 py-1 rounded-lg bg-[#161b24] border border-slate-700 text-[11px] text-white font-bold"
                          />
                          <TimeInput24
                            value={customShiftStart}
                            onChange={(e) => setCustomShiftStart(e.target.value)}
                            allowEmpty={false}
                            className="px-1 py-1 rounded-lg bg-[#161b24] border border-slate-700 text-[11px] text-white font-mono justify-center"
                          />
                          <TimeInput24
                            value={customShiftEnd}
                            onChange={(e) => setCustomShiftEnd(e.target.value)}
                            allowEmpty={false}
                            className="px-1 py-1 rounded-lg bg-[#161b24] border border-slate-700 text-[11px] text-white font-mono justify-center"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!customShiftName.trim() || !customShiftStart || !customShiftEnd) {
                              showToast('Nama shift, jam masuk, dan jam pulang wajib diisi.', 'error');
                              return;
                            }
                            const nameClean = customShiftName.trim();
                            const keepFloor = cell?.floor || '';
                            const customEntry = {
                              staffId: String(targetSt.id),
                              date: d.date,
                              isOff: false,
                              isCustom: true,
                              customBy: 'Manager',
                              scheduleId: `custom_${customShiftStart}_${customShiftEnd}`,
                              shiftNumber: parseInt(String(customShiftStart).slice(0, 2), 10) < 14 ? 1 : 2,
                              label: nameClean,
                              floor: keepFloor,
                              startTime: customShiftStart,
                              endTime: customShiftEnd,
                              note: cell?.note && !String(cell.note).includes('Custom by Manager') ? cell.note : 'Custom by Manager'
                            };
                            setEntriesByStaff((prev) => ({
                              ...prev,
                              [String(targetSt.id)]: {
                                ...(prev[String(targetSt.id)] || {}),
                                [d.date]: customEntry
                              }
                            }));
                            setDirtyEntries((prev) => ({
                              ...prev,
                              [`${String(targetSt.id)}:${d.date}`]: customEntry
                            }));
                            try {
                              await saveRosterBulk({
                                weekStart,
                                entries: [customEntry],
                                updatedBy: 'Manager',
                                isManager: true
                              });
                              setDirtyEntries((prev) => {
                                const next = { ...prev };
                                delete next[`${String(targetSt.id)}:${d.date}`];
                                return next;
                              });
                              showToast(`Shift "${nameClean}" (${customShiftStart}-${customShiftEnd}) · Custom by Manager tersimpan!`, 'success');
                            } catch (err) {
                              showToast(`Shift diterapkan di tampilan, tapi gagal auto-simpan: ${err.message}`, 'error');
                            }
                            setEditingCell(null);
                          }}
                          className="w-full py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-black cursor-pointer transition"
                        >
                          Terapkan Shift Custom ({customShiftName.trim() || 'Custom'} {customShiftStart}-{customShiftEnd})
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {!isOff && (
                <div className="space-y-1.5 pt-2 border-t border-slate-800">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">2. Piket & Catatan</div>
                  <div className="flex flex-wrap gap-2">
                    {notePresets.map((preset) => {
                      const activeNote = cell?.note === preset.label;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => handleSetNote(targetSt, d.date, activeNote ? '' : preset.label)}
                          className={`px-3 py-2 rounded-xl text-xs font-black border cursor-pointer transition ${
                            activeNote
                              ? 'bg-amber-400 text-slate-950 border-amber-200 ring-2 ring-amber-300/40'
                              : 'bg-[#11151d] text-slate-300 border-slate-700 hover:border-amber-400/60'
                          }`}
                        >
                          {preset.icon} {preset.label} {activeNote ? '✓' : ''}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        const custom = window.prompt(`Catatan untuk ${targetSt.name} (${d.date}):`, cell?.note || '');
                        if (custom !== null) handleSetNote(targetSt, d.date, custom);
                      }}
                      className="px-3 py-2 rounded-xl text-xs font-bold bg-[#11151d] text-slate-300 border border-slate-700 hover:border-slate-500 cursor-pointer"
                    >
                      {cell?.note && !notePresets.some((p) => p.label === cell.note) ? cell.note : 'Catatan Lain'}
                    </button>
                  </div>
                </div>
              )}

              {!isOff && isLuckyCatServer(targetSt?.venue, targetSt?.division) && (() => {
                const effFloorStr = String(cell?.floor || cell?.location || cell?.label || '').toLowerCase();
                const cellFloor = effFloorStr.includes('1') ? 'lt1' : 'lt3';
                const effShiftStr = `${cell?.label || ''} ${cell?.startTime || ''}`.toLowerCase();
                const cellShift = (effShiftStr.includes('2') || effShiftStr.includes('night') || effShiftStr.includes('malam') || effShiftStr.includes('18:') || effShiftStr.includes('19:') || effShiftStr.includes('close')) ? 'night' : 'morning';
                const currentAssign = weekStationAssignments.find(
                  (a) =>
                    a.date === d.date &&
                    a.floor === cellFloor &&
                    a.shift === cellShift &&
                    String(a.staffName || '').trim().toLowerCase() === String(targetSt.name || '').trim().toLowerCase()
                );
                const stColors = ['#D4AF37', '#38BDF8', '#22C55E', '#F97316', '#EF4444', '#A855F7'];
                const maxStations = cellFloor === 'lt1' ? 4 : 6;
                const stationOptions = Array.from({ length: maxStations }, (_, i) => ({
                  id: `st_${i + 1}`,
                  name: `STATION ${i + 1}`,
                  color: stColors[i % stColors.length]
                }));

                const handleManagerOverrideStation = async (opt) => {
                  const mgrPin = (() => { try { return sessionStorage.getItem('manager_pin') || ''; } catch { return ''; } })();
                  try {
                    await syncFloorPlanFromRoster({
                      floor: cellFloor,
                      date: d.date,
                      shift: cellShift,
                      staffId: targetSt.id,
                      staffName: targetSt.name,
                      stationId: opt ? opt.id : '',
                      stationName: opt ? opt.name : '',
                      managerPin: mgrPin,
                      submittedBy: 'Manager',
                      asApproved: true
                    });
                    setWeekStationAssignments((prev) => {
                      const filtered = prev.filter(
                        (a) =>
                          !(
                            a.date === d.date &&
                            a.floor === cellFloor &&
                            a.shift === cellShift &&
                            (String(a.staffName || '').trim().toLowerCase() === String(targetSt.name || '').trim().toLowerCase() ||
                              (opt && a.stationId === opt.id))
                          )
                      );
                      if (!opt) return filtered;
                      return [
                        ...filtered,
                        {
                          floor: cellFloor,
                          date: d.date,
                          shift: cellShift,
                          status: 'APPROVED',
                          stationId: opt.id,
                          stationName: opt.name,
                          color: opt.color,
                          staffId: targetSt.id,
                          staffName: targetSt.name
                        }
                      ];
                    });
                    showToast(
                      opt
                        ? `Override sukses: ${targetSt.name} → ${opt.name} (${cellFloor.toUpperCase()} • ${d.date})`
                        : `Station ${targetSt.name} dikosongkan.`,
                      'success'
                    );
                  } catch (err) {
                    showToast(err.message || 'Gagal override station', 'error');
                  }
                };

                return (
                  <div className="space-y-1.5 pt-2 border-t border-slate-800">
                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                      3. Station Denah — Override Manager ({cellFloor === 'lt1' ? 'Lt. 1' : 'Lt. 3'} • {cellShift === 'night' ? 'Malam' : 'Pagi'})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleManagerOverrideStation(null)}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border cursor-pointer transition ${
                          !currentAssign
                            ? 'bg-slate-700 text-white border-slate-400'
                            : 'bg-[#11151d] text-slate-400 border-slate-700 hover:border-slate-500'
                        }`}
                      >
                        Kosong
                      </button>
                      {stationOptions.map((opt) => {
                        const isSelected = currentAssign?.stationName?.toUpperCase() === opt.name;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleManagerOverrideStation(opt)}
                            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer transition inline-flex items-center gap-1.5 ${
                              isSelected
                                ? 'text-slate-950 border-white ring-2 ring-white/40'
                                : 'bg-[#11151d] text-slate-200 border-slate-700 hover:border-slate-400'
                            }`}
                            style={isSelected ? { background: opt.color } : undefined}
                          >
                            {!isSelected && (
                              <span className="w-2.5 h-2.5 rounded-full" style={{ background: opt.color }} />
                            )}
                            <span>{opt.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="w-full py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black cursor-pointer"
              >
                ✓ Selesai
              </button>
            </div>
          </div>
        );
      })()}

      {/* SUBTAB 2: AUTO-AUDIT */}
      {subTab === 'AUDIT' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-[#161b24] border border-slate-800 rounded-2xl p-4">
              <span className="text-[10px] font-black text-slate-400 uppercase">Total Staff</span>
              <div className="text-2xl font-black text-white mt-1">{auditData?.summary?.totalStaff ?? 0}</div>
            </div>
            <div className="bg-[#161b24] border border-emerald-500/30 rounded-2xl p-4">
              <span className="text-[10px] font-black text-emerald-300 uppercase">Cocok Sempurna</span>
              <div className="text-2xl font-black text-emerald-400 mt-1">{auditData?.summary?.matched ?? 0}</div>
            </div>
            <div className="bg-[#161b24] border border-rose-500/30 rounded-2xl p-4">
              <span className="text-[10px] font-black text-rose-300 uppercase">Alpa (Tidak Masuk)</span>
              <div className="text-2xl font-black text-rose-400 mt-1">{auditData?.summary?.alpa ?? 0}</div>
            </div>
            <div className="bg-[#161b24] border border-amber-500/30 rounded-2xl p-4">
              <span className="text-[10px] font-black text-amber-300 uppercase">Backup OFF / Beda Shift</span>
              <div className="text-2xl font-black text-amber-400 mt-1">{auditData?.summary?.anomalies ?? 0}</div>
            </div>
          </div>

          <div className="bg-[#161b24] border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#11151d] border-b border-slate-800 text-[10px] font-black uppercase text-slate-400">
                    <th className="py-3 px-4">Staff</th>
                    <th className="py-3 px-3 text-center">Expected</th>
                    <th className="py-3 px-3 text-center">Real</th>
                    <th className="py-3 px-3 text-center">Izin</th>
                    <th className="py-3 px-3 text-center">Selisih</th>
                    <th className="py-3 px-4">Temuan Otomatis Sistem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {auditLoading ? (
                    <tr><td colSpan={6} className="py-8 text-center text-slate-400">Menghitung Auto-Audit...</td></tr>
                  ) : !auditData?.rows?.length ? (
                    <tr><td colSpan={6} className="py-8 text-center text-slate-400">Belum ada data audit pada rentang tanggal ini.</td></tr>
                  ) : (
                    auditData.rows.map((r) => (
                      <tr key={r.staffId} className="hover:bg-[#1b2230]/40">
                        <td className="py-3 px-4">
                          <div className="font-black text-white">{r.name}</div>
                          <div className="text-[10px] text-slate-400">{r.division}</div>
                        </td>
                        <td className="py-3 px-3 text-center font-mono font-black text-slate-200">{r.expectedDays} hr</td>
                        <td className="py-3 px-3 text-center font-mono font-black text-emerald-300">{r.realDays} hr</td>
                        <td className="py-3 px-3 text-center font-mono font-bold text-sky-300">{r.leaveDays} hr</td>
                        <td className={`py-3 px-3 text-center font-mono font-black ${
                          r.diffDays === 0 ? 'text-slate-400' : r.diffDays > 0 ? 'text-amber-300' : 'text-rose-400'
                        }`}>
                          {r.diffDays > 0 ? `+${r.diffDays}` : r.diffDays} hr
                        </td>
                        <td className="py-3 px-4">
                          {r.findings.length === 0 ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-black">
                              {r.expectedDays > 0 ? 'CLEAR' : 'Belum ada roster'}
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {r.findings.map((f, idx) =>
                                f.type === 'ALPA' ? (
                                  <button
                                    key={idx}
                                    type="button"
                                    onClick={() =>
                                      setManualShiftTarget({
                                        staff: { id: r.staffId, name: r.name, venue: r.venue, division: r.division },
                                        date: f.date
                                      })
                                    }
                                    title="Klik untuk ubah ALPA menjadi Masuk (Tambah Shift Manual)"
                                    className="px-2 py-0.5 rounded text-[10px] font-black border bg-rose-500/20 text-rose-300 border-rose-500/30 hover:bg-emerald-500/20 hover:text-emerald-200 hover:border-emerald-400/50 cursor-pointer transition"
                                  >
                                    {f.date.slice(5)}: ALPA ({f.rosterLabel}) · + Masuk
                                  </button>
                                ) : (
                                  <span
                                    key={idx}
                                    className={`px-2 py-0.5 rounded text-[10px] font-black border ${
                                      f.type === 'BACKUP_OFF'
                                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                                        : f.type === 'IZIN'
                                          ? 'bg-sky-500/20 text-sky-300 border-sky-500/30'
                                          : 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30'
                                    }`}
                                  >
                                    {f.date.slice(5)}: {f.type === 'BACKUP_OFF' ? `Masuk di OFF (${f.actualLabel})` : f.type === 'IZIN' ? `IZIN (${f.actualLabel})` : `Beda Shift (${f.rosterLabel} ➔ ${f.actualLabel})`}
                                  </span>
                                )
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: SWAP REQUESTS (ACC MANAGER) */}
      {subTab === 'SWAPS' && (
        <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-black text-white">Daftar Pengajuan Tukar Shift Antar Teman</h3>
            <button onClick={loadRoster} className="px-3 py-1.5 rounded-xl bg-slate-800 text-xs font-bold text-slate-300 hover:text-white cursor-pointer">
              Refresh
            </button>
          </div>
          {swaps.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">Belum ada pengajuan tukar shift.</div>
          ) : (
            <div className="space-y-2.5">
              {swaps.map((sw) => {
                const isWaitingManager = sw.status === 'PENDING_MANAGER' || sw.status === 'PENDING';
                const isWaitingPeer = sw.status === 'PENDING_PEER';
                const badgeMap = {
                  PENDING_PEER: { text: `Menunggu ACC ${sw.targetStaffName || 'Teman'}`, cls: 'bg-sky-500/20 text-sky-300' },
                  PENDING_MANAGER: { text: 'Menunggu ACC Management', cls: 'bg-amber-500/20 text-amber-300' },
                  PENDING: { text: 'Menunggu ACC Management', cls: 'bg-amber-500/20 text-amber-300' },
                  APPROVED: { text: 'Disetujui (Roster Berubah)', cls: 'bg-emerald-500/20 text-emerald-300' },
                  REJECTED_PEER: { text: `Ditolak ${sw.targetStaffName || 'Teman'}`, cls: 'bg-rose-500/20 text-rose-300' },
                  REJECTED: { text: 'Ditolak Management', cls: 'bg-rose-500/20 text-rose-300' }
                };
                const badge = badgeMap[sw.status] || { text: sw.status, cls: 'bg-slate-700 text-slate-300' };
                return (
                <div key={sw.id} className="bg-[#11151d] border border-slate-800 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-black text-white">
                        {sw.requesterName} {sw.targetStaffName ? `⇄ ${sw.targetStaffName}` : ''}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] font-bold text-slate-300">{sw.date}</span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-black ${badge.cls}`}>
                        {badge.text}
                      </span>
                    </div>
                    <div className="text-xs text-blue-300 font-bold">
                      {sw.requesterName}: {sw.fromLabel || 'Jadwal Awal'} ➔ {sw.toLabel}
                      {sw.targetStaffName ? ` (${sw.targetStaffName} jadi ${sw.fromLabel || 'Jadwal Awal'})` : ''}
                    </div>
                    <div className="text-xs text-slate-400">
                      Alasan: <span className="text-slate-200 font-semibold">{sw.reason}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] font-mono text-slate-400 pt-0.5">
                      {sw.createdAt && (
                        <span>
                          Diajukan: <strong className="text-slate-200">{formatWitaDateTime24(sw.createdAt)}</strong>
                        </span>
                      )}
                      {sw.peerRespondedAt && (
                        <span>
                          {sw.status === 'REJECTED_PEER' ? 'Ditolak' : 'ACC'} {sw.targetStaffName || 'Teman'}: <strong className={sw.status === 'REJECTED_PEER' ? 'text-rose-300' : 'text-emerald-300'}>{formatWitaDateTime24(sw.peerRespondedAt)}</strong>
                        </span>
                      )}
                      {sw.reviewedAt && sw.reviewedAt !== sw.peerRespondedAt && (
                        <span>
                          {sw.status === 'REJECTED' ? 'Ditolak' : 'ACC'} {sw.reviewedBy || 'Management'}: <strong className={sw.status === 'REJECTED' ? 'text-rose-300' : 'text-emerald-300'}>{formatWitaDateTime24(sw.reviewedAt)}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                  {(isWaitingManager || isWaitingPeer) && (
                    <div className="flex items-center gap-2 shrink-0">
                      {isWaitingManager ? (
                        <button
                          onClick={() => handleReviewSwap(sw.id, 'APPROVED')}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
                        >
                          ✓ ACC Tukar Shift
                        </button>
                      ) : (
                        <span className="text-[11px] font-bold text-sky-300 px-2">Tunggu ACC Teman</span>
                      )}
                      <button
                        onClick={() => handleReviewSwap(sw.id, 'REJECTED')}
                        className="px-3.5 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/40 text-rose-300 border border-rose-500/30 text-xs font-black cursor-pointer"
                      >
                        ✕ Tolak
                      </button>
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {manualShiftTarget && (
        <ManualShiftModal
          staff={manualShiftTarget.staff}
          initialDate={manualShiftTarget.date}
          adminAuth={adminAuth}
          onClose={() => setManualShiftTarget(null)}
          onSuccess={() => {
            setManualShiftTarget(null);
            loadAudit();
            loadRoster();
          }}
        />
      )}
    </div>
  );
}
