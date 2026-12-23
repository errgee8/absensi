import React, { useState, useEffect, useMemo, useRef } from 'react';
import { formatWitaDateTime24 } from '../../utils/time';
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
  Star,
  Download
} from 'lucide-react';
import {
  getRosterWeek,
  getMyRoster,
  saveRosterBulk,
  copyPreviousWeekRoster,
  createRosterSwap,
  respondPeerRosterSwap,
  getStaffList,
  getRosterToiletAlerts,
  getCaptainDivisionLeaves,
  isLuckyCatServer,
  isLuckyCatFloorDivision,
  expandScheduleOptionsWithFloors,
  validateAndNormalizeServerFloors,
  validateLuckyCatServerPiketPerShift,
  getRosterApprovalKey,
  submitRosterForApproval,
  getFloorPlanAssignments,
  syncFloorPlanFromRoster
} from '../../utils/api';
import { STATION_COLORS, normalizeFloorKey, normalizeShiftBucket } from '../../utils/floorPlanConfig';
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

export default function StaffRosterModal({ isOpen, onClose, staff, initialTab = 'MY' }) {
  const isCaptain = Boolean(staff?.is_captain);
  const [tab, setTab] = useState(initialTab === 'CAPTAIN' && isCaptain ? 'CAPTAIN' : 'MY');
  const [weekStart, setWeekStart] = useState(() => getDefaultRosterStartWita());
  const [dates, setDates] = useState([]);
  const [myDays, setMyDays] = useState({});
  const [mySwaps, setMySwaps] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [splitConfig, setSplitConfig] = useState({ s1Start: '10:00', s1End: '15:00', s2Start: '22:00', s2End: '03:00' });
  const [loading, setLoading] = useState(true);

  // Captain Mode state
  const [editingCell, setEditingCell] = useState(null); // { staff, dateObj }
  const [lcCaptainDiv, setLcCaptainDiv] = useState('Server'); // 'Server' | 'Cashier' (for LuckyCat Server Captain)
  const [entriesByStaff, setEntriesByStaff] = useState({});
  const [divisionStaff, setDivisionStaff] = useState([]);
  const [dirtyEntries, setDirtyEntries] = useState({});
  const [toiletAlerts, setToiletAlerts] = useState([]);
  const [captainLeaves, setCaptainLeaves] = useState([]);
  const [leaveFilterStatus, setLeaveFilterStatus] = useState('ALL');
  const [approvals, setApprovals] = useState({});
  const [stationAssignments, setStationAssignments] = useState([]);
  const [myApprovalStatus, setMyApprovalStatus] = useState('PUBLISHED');
  const [saving, setSaving] = useState(false);

  // Swap Modal state
  const [swapTargetDate, setSwapTargetDate] = useState(null);
  const [swapPeerId, setSwapPeerId] = useState('');
  const [swapReason, setSwapReason] = useState('');
  const [swapSubmitting, setSwapSubmitting] = useState(false);
  const incomingSwapRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab === 'CAPTAIN' && isCaptain ? 'CAPTAIN' : 'MY');
    }
  }, [isOpen, initialTab, isCaptain]);

  useEffect(() => {
    if (isOpen && initialTab === 'SWAP_INCOMING' && !loading && incomingSwapRef.current) {
      incomingSwapRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [isOpen, initialTab, loading]);

  const loadData = async () => {
    if (!staff?.id) return;
    setLoading(true);
    try {
      const [myRes, weekRes, allStaff, toiletAlertsRes, capLeavesList, stAssigns] = await Promise.all([
        getMyRoster(staff.id, weekStart),
        getRosterWeek(weekStart).catch(() => ({ entriesByStaff: {} })),
        getStaffList('ALL').catch(() => []),
        isCaptain ? getRosterToiletAlerts().catch(() => ({ alerts: [] })) : Promise.resolve({ alerts: [] }),
        isCaptain ? getCaptainDivisionLeaves(staff.id).catch(() => []) : Promise.resolve([]),
        getFloorPlanAssignments({ startDate: weekStart, endDate: addDaysYMD(weekStart, 6), includePending: isCaptain }).catch(() => [])
      ]);
      setStationAssignments(Array.isArray(stAssigns) ? stAssigns : []);
      setToiletAlerts(Array.isArray(toiletAlertsRes?.alerts) ? toiletAlertsRes.alerts : []);
      setCaptainLeaves(Array.isArray(capLeavesList) ? capLeavesList : []);
      setDates(myRes.dates || []);
      setMyDays(myRes.myDays || {});
      setMySwaps(myRes.swaps || []);
      setSchedules(myRes.schedules || []);
      if (myRes.splitConfig || weekRes.splitConfig) {
        setSplitConfig(myRes.splitConfig || weekRes.splitConfig);
      }
      setMyApprovalStatus(myRes.approvalStatus || 'PUBLISHED');
      setEntriesByStaff(weekRes.entriesByStaff || {});
      setApprovals(weekRes.approvals || {});

      const myRosterDiv = getEffectiveRosterDivision(staff);
      const isCS = isCleaningServiceDiv(myRosterDiv);
      const isLCServerCap = isLuckyCatServer(staff.venue, myRosterDiv);
      const sameDiv = (Array.isArray(allStaff) ? allStaff : []).filter((s) => {
        if (String(s.name || '').trim().toLowerCase() === 'testt' || String(s.pin || '').trim() === '9399') return false;
        const targetDiv = getEffectiveRosterDivision(s);
        if (isCS) return isCleaningServiceDiv(targetDiv);
        if (isLCServerCap) return s.venue === staff.venue && (targetDiv === 'Server' || targetDiv === 'Cashier');
        return s.venue === staff.venue && targetDiv === myRosterDiv;
      });
      setDivisionStaff(sameDiv);
      setDirtyEntries({});
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) loadData();
  }, [isOpen, weekStart, staff?.id]);

  // Live schedules for this staff's venue & division (Cleaning Service & LuckyCat Server-Cashier exceptions)
  const isCleaningCaptain = isCleaningServiceDiv(getEffectiveRosterDivision(staff));
  const isLCServerCaptain = isLuckyCatServer(staff?.venue, getEffectiveRosterDivision(staff));
  const activeEditDivision = isLCServerCaptain ? lcCaptainDiv : getEffectiveRosterDivision(staff);
  const activeEditStaff = useMemo(() => {
    if (!isLCServerCaptain) return divisionStaff;
    return divisionStaff.filter((s) => getEffectiveRosterDivision(s) === lcCaptainDiv);
  }, [divisionStaff, isLCServerCaptain, lcCaptainDiv]);

  const divisionSchedules = useMemo(() => {
    const myDiv = getEffectiveRosterDivision(staff);
    const filtered = (schedules || []).filter((sc) => {
      if (isCleaningCaptain) return isCleaningServiceDiv(sc.division);
      if (isLCServerCaptain) return sc.venue === staff?.venue && (sc.division === 'Server' || sc.division === 'Cashier');
      return sc.venue === staff?.venue && (sc.division === myDiv || sc.division === staff?.division);
    });
    return expandScheduleOptionsWithFloors(filtered);
  }, [schedules, staff?.venue, staff?.division, staff?.roster_division, isCleaningCaptain, isLCServerCaptain]);

  const getSchedulesForTargetStaff = (targetStaff) => {
    if (!targetStaff) return divisionSchedules;
    const tDiv = getEffectiveRosterDivision(targetStaff);
    const exact = divisionSchedules.filter(
      (sc) => sc.venue === targetStaff.venue && (sc.division === tDiv || sc.division === targetStaff.division)
    );
    return exact.length > 0 ? exact : divisionSchedules;
  };

  const isCellLockedByLeave = (cell) => {
    if (!cell) return false;
    return Boolean(
      cell.lockedByLeave ||
      cell.lockedByFlexible ||
      cell.startTime === 'FLEXIBLE' ||
      cell.leaveType ||
      ['CUTI', 'IZIN', 'SAKIT'].includes(String(cell.label || '').toUpperCase())
    );
  };

  const captainDivKey = getRosterApprovalKey(staff?.venue, activeEditDivision);
  const captainApproval = approvals[captainDivKey] || { status: 'DRAFT' };
  const isRosterPublished = captainApproval.status === 'PUBLISHED';

  const handleCaptainSetCell = (targetStaff, date, option) => {
    if (isRosterPublished) {
      showToast('Terkunci: Roster minggu ini sudah di-ACC Manager & Terpublish.', 'warning');
      return;
    }
    const sid = String(targetStaff.id);
    const prevEntry = entriesByStaff[sid]?.[date] || {};
    if (isCellLockedByLeave(prevEntry)) {
      showToast('Terkunci: Jadwal ini sudah dikunci oleh Manager.', 'warning');
      return;
    }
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
    let keptNote = prevEntry.note || '';
    const nextFloor = option?.isOff ? '' : String(option.floor || '');
    if (option?.isOff && keptNote.toLowerCase().includes('toilet')) {
      keptNote = '';
    } else if (nextFloor.includes('1') && keptNote.toLowerCase().includes('lt 3')) {
      keptNote = '';
    } else if (nextFloor.includes('3') && keptNote.toLowerCase().includes('lt 1')) {
      keptNote = '';
    }
    const entry = option?.isOff
      ? { staffId: sid, date, isOff: true, label: 'OFF', floor: '', scheduleId: null, startTime: null, endTime: null, shiftNumber: null, note: keptNote }
      : {
          staffId: sid,
          date,
          isOff: false,
          scheduleId: String(option.id),
          shiftNumber: option.shift_number,
          label: option.name,
          floor: nextFloor,
          startTime: option.start_time,
          endTime: option.end_time,
          ...(option.isSplit || option.id === 'cs_split' || String(option.name || '').toUpperCase().startsWith('SPLIT')
            ? { isSplit: true, splitSessions: option.splitSessions || [{ start: splitConfig.s1Start, end: splitConfig.s1End }, { start: splitConfig.s2Start, end: splitConfig.s2End }] }
            : {}),
          note: keptNote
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

  const handleCaptainSetNote = (targetStaff, date, noteText) => {
    const sid = String(targetStaff.id);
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
    const nextNote = prevEntry.note === noteText ? '' : String(noteText || '').trim();
    const updated = { ...prevEntry, staffId: sid, date, note: nextNote };
    setEntriesByStaff((prev) => ({
      ...prev,
      [sid]: { ...(prev[sid] || {}), [date]: updated }
    }));
    setDirtyEntries((prev) => ({
      ...prev,
      [`${sid}:${date}`]: updated
    }));
  };

  const handleCaptainSave = async () => {
    const list = Object.values(dirtyEntries);
    if (list.length === 0) {
      showToast('Tidak ada perubahan untuk disimpan.', 'info');
      return;
    }
    const errMsg = validateAndNormalizeServerFloors(list, activeEditStaff);
    if (errMsg) {
      showToast(errMsg, 'error');
      return;
    }
    const weekEntries = [];
    for (const st of activeEditStaff) {
      if (!isLuckyCatFloorDivision(st.venue, st.division)) continue;
      for (const d of dates) {
        const c = entriesByStaff[String(st.id)]?.[d.date];
        if (c) weekEntries.push(c);
      }
    }
    const weekErr = validateAndNormalizeServerFloors(weekEntries, activeEditStaff);
    if (weekErr) {
      showToast(weekErr, 'error');
      return;
    }
    const piketErrs = validateLuckyCatServerPiketPerShift(dates, divisionStaff, entriesByStaff);
    if (piketErrs.length > 0) {
      showToast(`Piket Toilet wajib tepat 1 orang per shift! ${piketErrs[0]}`, 'error');
      return;
    }
    setSaving(true);
    try {
      await saveRosterBulk({
        weekStart,
        entries: list,
        updatedBy: `Captain ${staff.name}`,
        staffId: staff.id
      });
      setDirtyEntries({});
      showToast(`Draft roster disimpan (${list.length} jadwal). Klik Ajukan ACC Manager jika sudah lengkap!`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCaptainSubmitForApproval = async () => {
    if (isRosterPublished) {
      showToast('Roster minggu ini sudah di-ACC & Terpublish.', 'info');
      return;
    }
    for (const st of activeEditStaff) {
      for (const d of dates) {
        const c = entriesByStaff[String(st.id)]?.[d.date];
        if (!c) {
          showToast(`Masih ada jadwal kosong (${st.name} tgl ${d.date}). Semua hari wajib diisi Shift atau OFF sebelum diajukan!`, 'error');
          return;
        }
      }
    }
    const weekEntries = [];
    for (const st of activeEditStaff) {
      if (!isLuckyCatFloorDivision(st.venue, st.division)) continue;
      for (const d of dates) {
        const c = entriesByStaff[String(st.id)]?.[d.date];
        if (c) weekEntries.push(c);
      }
    }
    const weekErr = validateAndNormalizeServerFloors(weekEntries, activeEditStaff);
    if (weekErr) {
      showToast(weekErr, 'error');
      return;
    }
    const piketErrs = validateLuckyCatServerPiketPerShift(dates, activeEditStaff, entriesByStaff);
    if (piketErrs.length > 0) {
      showToast(`Piket Toilet wajib tepat 1 orang per shift! ${piketErrs[0]}`, 'error');
      return;
    }
    const missingStations = [];
    for (const st of activeEditStaff) {
      if (!isLuckyCatServer(st.venue, st.division)) continue;
      for (const d of dates) {
        const c = entriesByStaff[String(st.id)]?.[d.date];
        if (!c || c.isOff) continue;
        const lblLow = String(c.label || '').toLowerCase();
        const noteLow = String(c.note || '').toLowerCase();
        if (lblLow.includes('off') || lblLow.includes('libur') || lblLow.includes('alpha') || lblLow.includes('alpa') || lblLow.includes('izin') || lblLow.includes('sakit') || lblLow.includes('cuti') || noteLow.includes('alpha')) {
          continue;
        }
        const cellFloor = normalizeFloorKey(c.floor || c.location || lblLow);
        const cellShift = normalizeShiftBucket(`${lblLow} ${c.startTime || ''}`);
        const hasStation = stationAssignments.some(
          (a) =>
            a.date === d.date &&
            a.floor === cellFloor &&
            a.shift === cellShift &&
            String(a.staffName || '').trim().toLowerCase() === String(st.name || '').trim().toLowerCase()
        );
        if (!hasStation) {
          missingStations.push(`${st.name} (${d.date})`);
        }
      }
    }
    if (missingStations.length > 0) {
      const preview = missingStations.slice(0, 3).join(', ');
      const extra = missingStations.length > 3 ? ` +${missingStations.length - 3} lainnya` : '';
      showToast(`Belum bisa diajukan! Server berikut belum memiliki Station: ${preview}${extra}.`, 'error');
      return;
    }
    setSaving(true);
    try {
      const list = Object.values(dirtyEntries);
      if (list.length > 0) {
        await saveRosterBulk({
          weekStart,
          entries: list,
          updatedBy: `Captain ${staff.name}`,
          staffId: staff.id
        });
        setDirtyEntries({});
      }
      await submitRosterForApproval({
        weekStart,
        venue: staff.venue,
        division: activeEditDivision,
        submittedBy: `Captain ${staff.name}`,
        staffId: staff.id
      });
      await loadData();
      showToast('Roster 1 minggu berhasil diajukan ke Manager untuk ACC & Publish!', 'success');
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
        staffIds: activeEditStaff.map((s) => String(s.id)),
        updatedBy: `Captain ${staff.name}`,
        staffId: staff.id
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
    activeEditStaff.forEach((st, idx) => {
      const pool = getSchedulesForTargetStaff(st);
      if (pool.length === 0) return;
      const base = pool[idx % pool.length];
      dates.forEach((d, dIdx) => {
        const existingCell = entriesByStaff[String(st.id)]?.[d.date];
        if (isCellLockedByLeave(existingCell)) return; // Skip Manager-locked leave days
        const isOff = (dIdx + idx) % 7 === 6;
        handleCaptainSetCell(st, d.date, isOff ? { isOff: true } : base);
      });
    });
    showToast('Pola 6-1 diterapkan! Jangan lupa klik Simpan Roster.', 'info');
  };

  const handlePeerRespond = async (swapId, decision) => {
    try {
      await respondPeerRosterSwap(swapId, { decision });
      showToast(
        decision === 'APPROVED'
          ? 'Kamu menyetujui tukar shift! Sekarang menunggu ACC Management.'
          : 'Permintaan tukar shift ditolak.',
        decision === 'APPROVED' ? 'success' : 'info'
      );
      await loadData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleSubmitSwap = async (e) => {
    e.preventDefault();
    if (!swapReason.trim()) {
      showToast('Alasan tukar shift wajib diisi!', 'warning');
      return;
    }
    const peerStaff = divisionStaff.find((s) => String(s.id) === String(swapPeerId));
    if (!peerStaff) {
      showToast('Pilih teman yang akan diajak tukar shift!', 'warning');
      return;
    }

    const cur = myDays[swapTargetDate];
    const fromIsOff = !cur || Boolean(cur.isOff);
    const fromLabel = !fromIsOff
      ? `${cur.floor ? cur.floor + ' • ' : ''}${cur.label} (${cur.startTime || ''})`
      : 'OFF';

    const peerEntry = entriesByStaff[String(peerStaff.id)]?.[swapTargetDate] || entriesByStaff[String(peerStaff.uuid)]?.[swapTargetDate];
    const peerIsOff = !peerEntry || Boolean(peerEntry.isOff);
    const toLabel = !peerIsOff
      ? `${peerEntry.floor ? peerEntry.floor + ' • ' : ''}${peerEntry.label} (${peerEntry.startTime || ''})`
      : 'OFF';

    const payload = {
      requesterId: staff.id,
      requesterName: staff.name,
      targetStaffId: peerStaff.id,
      targetStaffName: peerStaff.name,
      venue: staff.venue,
      division: getEffectiveRosterDivision(staff),
      date: swapTargetDate,
      fromScheduleId: fromIsOff ? null : (cur?.scheduleId || null),
      fromLabel,
      fromStartTime: fromIsOff ? null : (cur?.startTime || null),
      fromEndTime: fromIsOff ? null : (cur?.endTime || null),
      fromFloor: fromIsOff ? '' : (cur?.floor || ''),
      fromShiftNumber: fromIsOff ? null : (cur?.shiftNumber || null),
      fromIsOff,
      toScheduleId: peerIsOff ? null : (peerEntry?.scheduleId || null),
      toLabel,
      toStartTime: peerIsOff ? null : (peerEntry?.startTime || null),
      toEndTime: peerIsOff ? null : (peerEntry?.endTime || null),
      toFloor: peerIsOff ? '' : (peerEntry?.floor || ''),
      toShiftNumber: peerIsOff ? null : (peerEntry?.shiftNumber || null),
      toIsOff: peerIsOff,
      reason: swapReason.trim(),
      createdBy: staff.name
    };

    const todayWita = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date());
    if (String(swapTargetDate).slice(0, 10) <= todayWita) {
      showToast('Tukar shift tidak boleh dilakukan di hari yang sama atau tanggal yang sudah lewat.', 'error');
      return;
    }
    const candidateTimes = [fromIsOff ? null : cur?.startTime, peerIsOff ? null : peerEntry?.startTime]
      .filter((t) => typeof t === 'string' && /^\d{1,2}:\d{2}/.test(t.trim()))
      .map((t) => {
        const [hh, mm] = t.trim().slice(0, 5).split(':').map(Number);
        return new Date(`${String(swapTargetDate).slice(0, 10)}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+08:00`).getTime();
      })
      .filter((ms) => Number.isFinite(ms));
    const earliestShiftMs = candidateTimes.length > 0
      ? Math.min(...candidateTimes)
      : new Date(`${String(swapTargetDate).slice(0, 10)}T09:00:00+08:00`).getTime();
    if (earliestShiftMs - Date.now() < 12 * 3600 * 1000) {
      showToast('Pengajuan tukar shift wajib dilakukan minimal 12 jam sebelum jam shift dimulai.', 'error');
      return;
    }

    setSwapSubmitting(true);
    try {
      await createRosterSwap(payload);
      setSwapTargetDate(null);
      setSwapReason('');
      await loadData();
      showToast(`Permintaan tukar shift dikirim ke ${peerStaff.name} untuk ACC!`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSwapSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const peerCandidates = divisionStaff.filter(
    (s) => String(s.id) !== String(staff?.id) && (!staff?.uuid || String(s.uuid) !== String(staff.uuid))
  );
  const myIds = [String(staff?.id || ''), String(staff?.uuid || '')].filter(Boolean);
  const incomingPeerSwaps = mySwaps.filter(
    (sw) => sw.status === 'PENDING_PEER' && myIds.includes(String(sw.targetStaffId || sw.target_staff_id || ''))
  );

  const getNotePresetsForCell = (targetStaff, cell) => {
    const venueLower = String(targetStaff?.venue || '').toLowerCase();
    const divLower = getEffectiveRosterDivision(targetStaff).toLowerCase();
    if (divLower.includes('cleaning')) {
      return [{ label: 'Piket Toilet', icon: '🚽' }];
    }
    if (divLower.includes('server') && venueLower.includes('jp')) {
      return [{ label: 'Piket Bar', icon: '🍸' }];
    }
    if (divLower.includes('server') && !venueLower.includes('jp')) {
      if (!cell || cell.isOff) return [];
      const startH = cell.startTime ? parseInt(String(cell.startTime).slice(0, 2), 10) : 10;
      const isNight = !Number.isNaN(startH) && startH >= 18;
      const fl = String(cell.floor || (!isNight ? 'Lt. 3' : ''));
      if (fl.includes('1')) return [{ label: 'Piket Toilet Lt 1', icon: '🚽' }];
      if (fl.includes('3')) return [{ label: 'Piket Toilet Lt 3', icon: '🚽' }];
      return [];
    }
    return [];
  };

  const dirtyCount = Object.keys(dirtyEntries).length;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
      <div className={`bg-[#0f131a] border border-slate-800 rounded-t-3xl sm:rounded-3xl w-full ${(tab === 'SUMMARY' || tab === 'CAPTAIN') ? 'max-w-lg sm:max-w-3xl' : 'max-w-lg'} h-[94vh] sm:h-auto sm:max-h-[92vh] flex flex-col overflow-hidden shadow-2xl`}>
        {/* Header */}
        <div className="p-4 bg-[#161b24] border-b border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-400" />
              <span>
                {tab === 'CAPTAIN' ? 'Atur Roster Divisi (Captain)' : tab === 'SUMMARY' ? 'Rangkuman Jadwal Divisi' : tab === 'LEAVES' ? 'Daftar Izin Staff Divisi' : 'Jadwal Roster Saya'}
              </span>
            </h3>
            <p className="text-[11px] text-slate-400 font-bold">{staff?.venue} • {getEffectiveRosterDivision(staff)}</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher (All Staff: Jadwal Saya & Rangkuman Divisi; Captain adds Atur Roster) */}
        <div className="px-4 pt-3">
          <div className={`bg-[#161b24] border border-slate-800 rounded-2xl p-1 grid ${isCaptain ? 'grid-cols-4' : 'grid-cols-2'} gap-1`}>
            <button
              onClick={() => setTab('MY')}
              className={`py-2 rounded-xl text-[10.5px] sm:text-xs font-black cursor-pointer ${
                tab === 'MY' ? 'bg-blue-600 text-white' : 'text-slate-400'
              }`}
            >
              📅 Jadwal
            </button>
            <button
              onClick={() => setTab('SUMMARY')}
              className={`py-2 rounded-xl text-[10.5px] sm:text-xs font-black cursor-pointer ${
                tab === 'SUMMARY' ? 'bg-blue-600 text-white' : 'text-slate-400'
              }`}
            >
              📊 Rangkuman
            </button>
            {isCaptain && (
              <>
                <button
                  onClick={() => setTab('CAPTAIN')}
                  className={`py-2 rounded-xl text-[10.5px] sm:text-xs font-black cursor-pointer flex items-center justify-center gap-1 ${
                    tab === 'CAPTAIN' ? 'bg-blue-600 text-white' : 'text-slate-400'
                  }`}
                >
                  <Star className="w-3 h-3 shrink-0" />
                  <span>Atur Roster</span>
                </button>
                <button
                  onClick={() => setTab('LEAVES')}
                  className={`py-2 rounded-xl text-[10.5px] sm:text-xs font-black cursor-pointer flex items-center justify-center gap-1 ${
                    tab === 'LEAVES' ? 'bg-amber-500 text-slate-950' : 'text-slate-400'
                  }`}
                >
                  <span>📋 Izin</span>
                  {captainLeaves.filter((l) => l.status === 'PENDING').length > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[9px] font-black">
                      {captainLeaves.filter((l) => l.status === 'PENDING').length}
                    </span>
                  )}
                </button>
              </>
            )}
          </div>
        </div>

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
              {myApprovalStatus !== 'PUBLISHED' && (
                <div className="bg-amber-500/15 border border-amber-500/40 rounded-2xl p-3 text-xs font-bold text-amber-200 flex items-center gap-2">
                  <span>⏳</span>
                  <span>Jadwal minggu ini sedang disusun / menunggu ACC Manager (belum terpublish).</span>
                </div>
              )}
              {/* Incoming Peer Swap Requests (Need My ACC First) */}
              {incomingPeerSwaps.length > 0 && (
                <div
                  ref={incomingSwapRef}
                  className={`bg-amber-950/30 border border-[#D4AF37]/60 rounded-2xl p-3 space-y-2.5 ${
                    initialTab === 'SWAP_INCOMING' ? 'ring-2 ring-[#D4AF37]/50' : ''
                  }`}
                >
                  <div className="text-[11px] font-black text-amber-300 uppercase">
                    🔔 Ajakan Tukar Shift Masuk ({incomingPeerSwaps.length})
                  </div>
                  {incomingPeerSwaps.map((sw) => (
                    <div key={sw.id} className="bg-[#161b24] border border-slate-800 rounded-xl p-2.5 space-y-2">
                      <div className="text-xs font-black text-white">
                        {sw.requesterName} mengajak tukar shift tgl {sw.date}
                      </div>
                      <div className="text-[11px] text-blue-300 font-bold">
                        Kamu dapat: {sw.fromLabel} • {sw.requesterName} dapat: {sw.toLabel}
                      </div>
                      <div className="text-[11px] text-slate-400">Alasan: {sw.reason}</div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => handlePeerRespond(sw.id, 'APPROVED')}
                          className="flex-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black cursor-pointer"
                        >
                          ✓ Setuju Tukar
                        </button>
                        <button
                          onClick={() => handlePeerRespond(sw.id, 'REJECTED')}
                          className="flex-1 py-1.5 rounded-lg bg-rose-600/20 border border-rose-500/30 text-rose-300 text-[11px] font-black cursor-pointer"
                        >
                          ✕ Tolak
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                {dates.map((d) => {
                  const entry = myDays[d.date];
                  const leaveLbl = entry?.leaveType || (['CUTI', 'IZIN', 'SAKIT'].includes(String(entry?.label || '').toUpperCase()) ? String(entry.label).toUpperCase() : '');
                  const isOff = !entry || entry.isOff;
                  const liveSched = entry?.scheduleId
                    ? schedules.find((s) => String(s.id) === String(entry.scheduleId))
                    : null;
                  const startT = liveSched?.start_time || entry?.startTime;
                  const endT = liveSched?.end_time || entry?.endTime;
                  const floor = liveSched?.floor ?? entry?.floor ?? '';
                  const label = leaveLbl ? `${leaveLbl} (ACC)` : isOff ? 'OFF (Libur)' : `${floor ? floor + ' • ' : ''}${liveSched?.name || entry?.label}`;
                  const isLt1 = !isOff && String(floor).toLowerCase().includes('1');
                  const isSplitMy = !isOff && Boolean(entry?.isSplit || entry?.scheduleId === 'cs_split' || String(entry?.label || '').toUpperCase().startsWith('SPLIT'));
                  const hasNoteMy = Boolean(entry?.note);
                  const noteLowerMy = String(entry?.note || '').toLowerCase();
                  const cardFrameCls = leaveLbl
                    ? 'border-2 border-sky-400 bg-sky-950/20'
                    : isSplitMy
                      ? 'border-2 border-teal-400 bg-teal-950/25'
                      : hasNoteMy
                        ? (noteLowerMy.includes('lt 1') || noteLowerMy.includes('lantai 1'))
                          ? 'border-2 border-fuchsia-400 bg-fuchsia-950/20'
                          : 'border-2 border-amber-400 bg-amber-950/20'
                        : 'border border-slate-800';

                  return (
                    <div key={d.date} className={`bg-[#161b24] ${cardFrameCls} rounded-2xl p-3 flex items-center justify-between gap-2`}>
                      <div>
                        <div className="text-xs font-black text-white">{d.dayName}, {d.date}</div>
                        <div className={`text-xs font-black mt-0.5 ${
                          leaveLbl ? 'text-sky-300' : isOff ? 'text-slate-400' : isSplitMy ? 'text-teal-300' : isLt1 ? 'text-amber-300' : 'text-blue-300'
                        }`}>
                          {isSplitMy ? `SPLIT (2x Masuk · ${splitConfig.s1Start}-${splitConfig.s1End} & ${splitConfig.s2Start}-${splitConfig.s2End})` : `${label}${!isOff && startT ? ` (${startT}–${endT})` : ''}`}
                        </div>
                        {entry?.note && (
                          <div className={`mt-1 inline-block px-2 py-0.5 rounded-md border text-[10px] font-black ${
                            noteLowerMy.includes('lt 1') || noteLowerMy.includes('lantai 1')
                              ? 'bg-fuchsia-500/20 border-fuchsia-400/50 text-fuchsia-200'
                              : 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                          }`}>
                            📝 {entry.note}
                          </div>
                        )}
                      </div>
                      <button
                        onClick={() => {
                          setSwapTargetDate(d.date);
                          setSwapPeerId(peerCandidates[0]?.id ? String(peerCandidates[0].id) : '');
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
                  <div className="text-[11px] font-black text-slate-300 uppercase">Riwayat Tukar Shift</div>
                  {mySwaps.slice(0, 6).map((sw) => {
                    const stBadge = {
                      PENDING_PEER: { text: `Tunggu ${sw.targetStaffName || 'Teman'}`, cls: 'bg-sky-500/20 text-sky-300' },
                      PENDING_MANAGER: { text: 'Tunggu ACC Manager', cls: 'bg-amber-500/20 text-amber-300' },
                      PENDING: { text: 'Tunggu ACC Manager', cls: 'bg-amber-500/20 text-amber-300' },
                      APPROVED: { text: 'Disetujui ✓', cls: 'bg-emerald-500/20 text-emerald-300' },
                      REJECTED_PEER: { text: `Ditolak ${sw.targetStaffName || 'Teman'}`, cls: 'bg-rose-500/20 text-rose-300' },
                      REJECTED: { text: 'Ditolak Manager', cls: 'bg-rose-500/20 text-rose-300' }
                    }[sw.status] || { text: sw.status, cls: 'bg-slate-700 text-slate-300' };
                    return (
                    <div key={sw.id} className="text-xs border-t border-slate-800 pt-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-white">
                          {sw.date}: {sw.requesterName} ⇄ {sw.targetStaffName || sw.toLabel}
                        </div>
                        <div className="text-[10px] text-blue-300">{sw.fromLabel} ⇄ {sw.toLabel}</div>
                        <div className="text-[10px] text-slate-400">{sw.reason}</div>
                        <div className="text-[9.5px] font-mono text-slate-400 mt-0.5 flex flex-wrap gap-x-2">
                          {sw.createdAt && (
                            <span>Diajukan: {formatWitaDateTime24(sw.createdAt)}</span>
                          )}
                          {sw.peerRespondedAt && (
                            <span className={sw.status === 'REJECTED_PEER' ? 'text-rose-300' : 'text-emerald-300'}>
                              {sw.status === 'REJECTED_PEER' ? 'Ditolak' : 'ACC'} {sw.targetStaffName || 'Teman'}: {formatWitaDateTime24(sw.peerRespondedAt)}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-black shrink-0 ${stBadge.cls}`}>
                        {stBadge.text}
                      </span>
                    </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : tab === 'SUMMARY' ? (
            /* VISUAL DIVISION SCHEDULE SUMMARY CARD (Auto-highlights logged-in staff) */
            (() => {
              const myDiv = activeEditDivision;
              const sumStaffList = tab === 'SUMMARY' ? activeEditStaff : divisionStaff;
              const isJP = String(staff?.venue || '').toLowerCase().includes('jp');
              const sheetTitle = `${myDiv.toUpperCase()} ${isJP ? 'JP' : 'LC'}`;
              const isServerLC = !isJP && myDiv.toLowerCase().includes('server');
              const isServerJP = isJP && myDiv.toLowerCase().includes('server');

              const getSummaryCell = (cell) => {
                if (!cell) return { bg: '#f1f5f9', title: '-', sub: '' };
                const leaveLbl = cell.leaveType || (['CUTI', 'IZIN', 'SAKIT'].includes(String(cell.label || '').toUpperCase()) ? String(cell.label).toUpperCase() : '');
                if (leaveLbl) return { bg: '#bae6fd', boxShadow: 'inset 0 0 0 2px #0284c7', title: leaveLbl, sub: 'ACC Manager' };
                if (cell.lockedByFlexible || cell.startTime === 'FLEXIBLE') return { bg: '#ddd6fe', boxShadow: 'inset 0 0 0 2px #6d28d9', title: 'Fleksibel 9J 🔒', sub: 'Terkunci' };
                if (cell.isOff) return { bg: '#86efac', title: 'Off', sub: '' };
                if (cell.isBlocked) {
                  return {
                    bg: '#dc2626',
                    boxShadow: 'inset 0 0 0 2.5px #450a0a',
                    title: 'ALPHA · DIBLOKIR',
                    sub: cell.blockReason ? `⛔ ${cell.blockReason}` : '⛔ Diblokir Management'
                  };
                }
                if (cell.isAlpha || String(cell.label || '').toUpperCase() === 'ALPHA') {
                  return { bg: '#dc2626', boxShadow: 'inset 0 0 0 2px #7f1d1d', title: 'ALPHA', sub: 'Tidak Masuk' };
                }
                const isSplitCell = Boolean(cell.isSplit || cell.scheduleId === 'cs_split' || String(cell.label || '').toUpperCase().startsWith('SPLIT'));
                if (isSplitCell) {
                  const s1s = cell.splitSessions?.[0]?.start || splitConfig.s1Start;
                  const s1e = cell.splitSessions?.[0]?.end || splitConfig.s1End;
                  const s2s = cell.splitSessions?.[1]?.start || splitConfig.s2Start;
                  const s2e = cell.splitSessions?.[1]?.end || splitConfig.s2End;
                  return { bg: '#99f6e4', boxShadow: 'inset 0 0 0 2.5px #0f766e', title: 'SPLIT (2x)', sub: cell.note || `${s1s}-${s1e} · ${s2s}-${s2e}` };
                }
                const startH = cell.startTime ? parseInt(String(cell.startTime).slice(0, 2), 10) : 10;
                const isMorning = !Number.isNaN(startH) && startH < 14;
                const isNight = !Number.isNaN(startH) && startH >= 18;
                const isMiddle = !isMorning && !isNight;
                const lcFloorDiv = isLuckyCatFloorDivision(staff?.venue, myDiv);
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
                const sub = [effectiveFloor, cell.note].filter(Boolean).join(' • ');
                return { bg, boxShadow, title, sub };
              };

              const legends = [
                ...divisionSchedules
                  .filter((sc) => !isLCServerCaptain || sc.division === myDiv)
                  .map((sc) => {
                  const h = sc.start_time ? parseInt(String(sc.start_time).slice(0, 2), 10) : 10;
                  const isM = !Number.isNaN(h) && h < 14;
                  const isN = !Number.isNaN(h) && h >= 18;
                  const isMid = !isM && !isN;
                  const isLt1 = String(sc.floor || '').toLowerCase().includes('1');
                  return {
                    label: `${sc.floor ? sc.floor + ' • ' : ''}${isM ? 'Morning' : isMid ? 'Middle' : 'Night'} (${sc.name})`,
                    desc: `${sc.start_time} - ${sc.end_time}`,
                    bg: isM ? '#7dd3fc' : isMid ? '#99f6e4' : isLt1 ? '#e9d5ff' : '#fed7aa'
                  };
                }),
                { label: 'Off', desc: 'Libur', bg: '#86efac' },
                ...(isServerLC
                  ? [
                      { label: 'Piket Toilet Lt 1', desc: 'Khusus Shift Lt 1', bg: '#f0abfc' },
                      { label: 'Piket Toilet Lt 3', desc: 'Khusus Shift Lt 3', bg: '#fde047' }
                    ]
                  : isServerJP
                    ? [{ label: 'Piket Bar', desc: 'Tugas Bar (Server JP)', bg: '#fde047' }]
                    : myDiv.toLowerCase().includes('cleaning')
                      ? [{ label: 'Piket Toilet', desc: 'Inspeksi Toilet 2 Jam Sekali', bg: '#fde047' }]
                      : [])
              ];

              const downloadSchedulePng = async () => {
                try {
                  // Preload custom Staff Portal logo
                  let logoImg = null;
                  try {
                    logoImg = await new Promise((resolve) => {
                      const img = new Image();
                      img.onload = () => resolve(img);
                      img.onerror = () => resolve(null);
                      img.src = '/staff-portal-logo.png';
                    });
                  } catch {}

                  const scale = 2;
                  const nameColW = 140;
                  const dayColW = 105;
                  const pad = 24;
                  const headerH = 74;
                  const theadH = 50;
                  const rowH = 42;
                  const legendRowH = 28;
                  const tableW = nameColW + dates.length * dayColW;
                  const totalW = Math.max(720, tableW + pad * 2);
                  const tableH = theadH + sumStaffList.length * rowH;
                  const legendH = legends.length * legendRowH;
                  const totalH = pad + headerH + tableH + 20 + legendH + pad;

                  const canvas = document.createElement('canvas');
                  canvas.width = totalW * scale;
                  canvas.height = totalH * scale;
                  const ctx = canvas.getContext('2d');
                  ctx.scale(scale, scale);

                  // White background
                  ctx.fillStyle = '#ffffff';
                  ctx.fillRect(0, 0, totalW, totalH);

                  // Top Header
                  const sumDivKey = getRosterApprovalKey(staff?.venue, myDiv);
                  const sumApp = approvals[sumDivKey];
                  const isSumPublished = sumApp?.status === 'PUBLISHED';
                  const sumAccName = (!sumApp?.approvedBy || sumApp.approvedBy === 'Manager') ? 'Operational Manager' : sumApp.approvedBy;
                  if (isSumPublished) {
                    ctx.fillStyle = '#065f46';
                    ctx.font = 'bold 11px Inter, system-ui, sans-serif';
                    ctx.fillText(`🔒 Acc by : ${sumAccName}`, pad, pad + 6);
                  }
                  ctx.fillStyle = '#1e293b';
                  ctx.font = 'bold 13px Inter, system-ui, sans-serif';
                  ctx.fillText(staff?.venue || 'PERIODE JADWAL', pad, pad + 24);
                  ctx.fillStyle = '#64748b';
                  ctx.font = 'bold 11px Inter, system-ui, sans-serif';
                  ctx.fillText(`${weekStart} s/d ${addDaysYMD(weekStart, 6)}`, pad, pad + 42);

                  // Center Title
                  ctx.fillStyle = '#020617';
                  ctx.font = '900 20px Inter, system-ui, sans-serif';
                  ctx.textAlign = 'center';
                  ctx.fillText(sheetTitle, totalW / 2, pad + 30);
                  const titleW = ctx.measureText(sheetTitle).width;
                  ctx.fillRect(totalW / 2 - titleW / 2, pad + 34, titleW, 2);

                  // Right Staff Portal Logo
                  if (logoImg) {
                    const logoH = 48;
                    const logoW = Math.round(logoH * (logoImg.width / Math.max(1, logoImg.height)));
                    ctx.drawImage(logoImg, totalW - pad - logoW, pad, logoW, logoH);
                  } else {
                    const badgeW = 136;
                    const badgeH = 38;
                    const badgeX = totalW - pad - badgeW;
                    const badgeY = pad + 8;
                    ctx.fillStyle = '#0f172a';
                    ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
                    ctx.fillStyle = '#ffffff';
                    ctx.font = '900 10px Inter, system-ui, sans-serif';
                    ctx.fillText('STAFF PORTAL', badgeX + 12, badgeY + 23);
                  }

                  // Table Header
                  const tx = pad;
                  const ty = pad + headerH;
                  ctx.strokeStyle = '#334155';
                  ctx.lineWidth = 1.5;

                  // Staf merged header
                  ctx.fillStyle = '#f1f5f9';
                  ctx.fillRect(tx, ty, nameColW, theadH);
                  ctx.strokeRect(tx, ty, nameColW, theadH);
                  ctx.fillStyle = '#0f172a';
                  ctx.font = '900 12px Inter, system-ui, sans-serif';
                  ctx.textAlign = 'left';
                  ctx.fillText('Staf', tx + 10, ty + 30);

                  dates.forEach((d, idx) => {
                    const x = tx + nameColW + idx * dayColW;
                    ctx.fillStyle = '#f1f5f9';
                    ctx.fillRect(x, ty, dayColW, 25);
                    ctx.strokeRect(x, ty, dayColW, 25);
                    ctx.fillStyle = '#f8fafc';
                    ctx.fillRect(x, ty + 25, dayColW, 25);
                    ctx.strokeRect(x, ty + 25, dayColW, 25);

                    ctx.textAlign = 'center';
                    ctx.fillStyle = '#0f172a';
                    ctx.font = '900 12px Inter, system-ui, sans-serif';
                    ctx.fillText(String(d.dayNum), x + dayColW / 2, ty + 17);
                    ctx.fillStyle = '#334155';
                    ctx.font = 'bold 10px Inter, system-ui, sans-serif';
                    ctx.fillText(String(d.dayName), x + dayColW / 2, ty + 41);
                  });

                  // Staff Rows
                  sumStaffList.forEach((st, rIdx) => {
                    const y = ty + theadH + rIdx * rowH;
                    const isMe = myIds.includes(String(st.id)) || (st.uuid && myIds.includes(String(st.uuid)));

                    ctx.fillStyle = isMe ? '#2563eb' : '#ffffff';
                    ctx.fillRect(tx, y, nameColW, rowH);
                    ctx.strokeRect(tx, y, nameColW, rowH);
                    ctx.fillStyle = isMe ? '#ffffff' : '#020617';
                    ctx.font = '900 12px Inter, system-ui, sans-serif';
                    ctx.textAlign = 'left';
                    ctx.fillText((isMe ? '👉 ' : '') + String(st.name || ''), tx + 8, y + 25);

                    dates.forEach((d, cIdx) => {
                      const x = tx + nameColW + cIdx * dayColW;
                      const cell = entriesByStaff[String(st.id)]?.[d.date] || (st.uuid ? entriesByStaff[String(st.uuid)]?.[d.date] : null);
                      const sc = getSummaryCell(cell);
                      ctx.fillStyle = sc.bg;
                      ctx.fillRect(x, y, dayColW, rowH);
                      ctx.strokeRect(x, y, dayColW, rowH);

                      ctx.textAlign = 'center';
                      ctx.fillStyle = '#020617';
                      ctx.font = '900 11px Inter, system-ui, sans-serif';
                      ctx.fillText(sc.title, x + dayColW / 2, sc.sub ? y + 17 : y + 25);
                      if (sc.sub) {
                        ctx.font = 'bold 9px Inter, system-ui, sans-serif';
                        ctx.fillText(sc.sub.slice(0, 18), x + dayColW / 2, y + 32);
                      }
                    });
                  });

                  // Legend Box
                  const lyStart = ty + tableH + 20;
                  const lCol1 = 170;
                  const lCol2 = 230;
                  legends.forEach((lg, idx) => {
                    const y = lyStart + idx * legendRowH;
                    ctx.fillStyle = lg.bg;
                    ctx.fillRect(tx, y, lCol1, legendRowH);
                    ctx.strokeRect(tx, y, lCol1, legendRowH);
                    ctx.fillStyle = '#020617';
                    ctx.font = '900 11px Inter, system-ui, sans-serif';
                    ctx.textAlign = 'center';
                    ctx.fillText(lg.label.slice(0, 24), tx + lCol1 / 2, y + 18);

                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(tx + lCol1, y, lCol2, legendRowH);
                    ctx.strokeRect(tx + lCol1, y, lCol2, legendRowH);
                    ctx.fillStyle = '#0f172a';
                    ctx.font = 'bold 11px Inter, system-ui, sans-serif';
                    ctx.textAlign = 'left';
                    ctx.fillText(lg.desc, tx + lCol1 + 10, y + 18);
                  });

                  const link = document.createElement('a');
                  link.download = `Jadwal_${sheetTitle.replace(/\s+/g, '_')}_${weekStart}.png`;
                  link.href = canvas.toDataURL('image/png');
                  link.click();
                  showToast('Gambar jadwal berhasil didownload ke perangkat Anda!', 'success');
                } catch (err) {
                  showToast('Gagal menyimpan gambar jadwal: ' + err.message, 'error');
                }
              };

              return (
                <div className="space-y-2.5">
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={downloadSchedulePng}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center gap-1.5 shadow cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Simpan Gambar ke Galeri (PNG)</span>
                    </button>
                  </div>
                <div className="bg-white text-slate-900 rounded-2xl p-3 sm:p-5 shadow-xl border-2 border-slate-300 space-y-3">
                  {/* Card Top Header */}
                  <div className="flex items-center justify-between gap-2 border-b-2 border-slate-200 pb-2.5">
                    <div>
                      {(() => {
                        const sumDivKey = getRosterApprovalKey(staff?.venue, myDiv);
                        const sumApp = approvals[sumDivKey];
                        const isSumPublished = sumApp?.status === 'PUBLISHED';
                        const sumAccName = (!sumApp?.approvedBy || sumApp.approvedBy === 'Manager') ? 'Operational Manager' : sumApp.approvedBy;
                        return isSumPublished ? (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 mb-1 rounded-md bg-emerald-100 border border-emerald-400 text-[10px] font-black text-emerald-900">
                            <span>🔒 Acc by : {sumAccName}</span>
                          </div>
                        ) : null;
                      })()}
                      <div className="text-[11px] sm:text-xs font-black text-slate-800">{staff?.venue || 'PERIODE JADWAL'}</div>
                      <div className="text-[10px] font-bold text-slate-500">{weekStart} s/d {addDaysYMD(weekStart, 6)}</div>
                    </div>
                    <div className="text-center">
                      <h4 className="text-sm sm:text-lg font-black underline decoration-2 underline-offset-4 text-slate-950 uppercase">
                        {sheetTitle}
                      </h4>
                    </div>
                    <img
                      src="/staff-portal-logo.png"
                      alt="Staff Portal by RyanGerrit"
                      className="h-11 w-auto object-contain shrink-0"
                    />
                  </div>

                  {/* Color-Coded Matrix Table */}
                  <div className="overflow-x-auto rounded-lg border-2 border-slate-800">
                    <table className="w-full border-collapse text-[10px] sm:text-xs text-center">
                      <thead>
                        <tr className="bg-slate-100 text-slate-900 font-black">
                          <th rowSpan={2} className="sticky left-0 z-10 bg-slate-100 border border-slate-700 py-1.5 px-2.5 text-left min-w-[88px]">
                            Staf
                          </th>
                          {dates.map((d) => (
                            <th key={d.date} className="border border-slate-700 py-1 px-1.5 min-w-[68px]">
                              {d.dayNum}
                            </th>
                          ))}
                        </tr>
                        <tr className="bg-slate-50 text-slate-700 font-bold text-[9px] sm:text-[10px]">
                          {dates.map((d) => (
                            <th key={d.date} className="border border-slate-700 py-1 px-1.5">
                              {d.dayName}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {sumStaffList.map((st) => {
                          const isMe = myIds.includes(String(st.id)) || (st.uuid && myIds.includes(String(st.uuid)));
                          return (
                            <tr key={st.id} className={isMe ? 'ring-2 ring-inset ring-blue-600' : ''}>
                              <td className={`sticky left-0 z-10 border border-slate-700 py-1.5 px-2.5 text-left font-black ${
                                isMe ? 'bg-blue-600 text-white' : 'bg-white text-slate-950'
                              }`}>
                                {isMe ? '👉 ' : ''}{st.name}
                              </td>
                              {dates.map((d) => {
                                const cell = entriesByStaff[String(st.id)]?.[d.date] || (st.uuid ? entriesByStaff[String(st.uuid)]?.[d.date] : null);
                                const sc = getSummaryCell(cell);
                                const stAssign = stationAssignments.find(
                                  (a) => a.date === d.date && String(a.staffName || '').trim().toLowerCase() === String(st.name || '').trim().toLowerCase()
                                );
                                return (
                                  <td
                                    key={d.date}
                                    style={{ background: sc.bg, boxShadow: sc.boxShadow }}
                                    className="border border-slate-700 py-1 px-1 leading-tight text-slate-950"
                                  >
                                    <div className="font-black text-[10px] sm:text-[11px]">{sc.title}</div>
                                    {sc.sub && (
                                      <div className="text-[8.5px] font-bold text-slate-900/90 mt-0.5">{sc.sub}</div>
                                    )}
                                    {stAssign && (
                                      <div
                                        className="mt-0.5 inline-block px-1 py-0.2 rounded text-[8px] font-black text-slate-950"
                                        style={{ background: stAssign.color || '#D4AF37' }}
                                      >
                                        {stAssign.stationName}{stAssign.note ? ` · ${stAssign.note}` : ''}
                                      </div>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Legend Box */}
                  <div className="max-w-sm border-2 border-slate-800 rounded-lg overflow-hidden text-[10px] sm:text-xs font-bold">
                    {legends.map((lg, idx) => (
                      <div key={idx} className="grid grid-cols-2 border-b border-slate-800 last:border-b-0">
                        <div style={{ background: lg.bg }} className="py-1 px-2 text-center font-black text-slate-950 border-r border-slate-800">
                          {lg.label}
                        </div>
                        <div className="py-1 px-2 bg-white text-slate-900 font-bold flex items-center">
                          {lg.desc}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                </div>
              );
            })()
          ) : tab === 'LEAVES' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-black text-white">📋 Daftar Pengajuan Izin / Cuti / Sakit Staff</div>
                <div className="flex gap-1">
                  {[
                    { id: 'ALL', label: 'Semua' },
                    { id: 'PENDING', label: 'Menunggu ACC' },
                    { id: 'APPROVED', label: 'Di-ACC' },
                    { id: 'REJECTED', label: 'Ditolak' }
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setLeaveFilterStatus(f.id)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black border cursor-pointer ${
                        leaveFilterStatus === f.id
                          ? 'bg-blue-600 text-white border-blue-400'
                          : 'bg-[#161b24] text-slate-400 border-slate-800'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {(() => {
                const list = captainLeaves.filter((lv) => {
                  if (leaveFilterStatus === 'ALL') return true;
                  if (leaveFilterStatus === 'APPROVED') return lv.status === 'APPROVED' || lv.status === 'ADJUSTED';
                  return lv.status === leaveFilterStatus;
                });
                if (list.length === 0) {
                  return (
                    <div className="py-10 text-center text-xs text-slate-400 bg-[#161b24] border border-slate-800 rounded-2xl">
                      Belum ada pengajuan izin/cuti pada filter ini.
                    </div>
                  );
                }
                return (
                  <div className="space-y-2">
                    {list.map((lv) => {
                      const isApp = lv.status === 'APPROVED' || lv.status === 'ADJUSTED';
                      const isRej = lv.status === 'REJECTED';
                      return (
                        <div key={lv.id} className="bg-[#161b24] border border-slate-800 rounded-2xl p-3 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <span className="text-xs font-black text-white">{lv.staff_name}</span>
                              {lv.staff_division && (
                                <span className="ml-1.5 text-[10px] text-slate-400 font-bold">({lv.staff_division})</span>
                              )}
                            </div>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                              isApp
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                                : isRej
                                  ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                                  : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                            }`}>
                              {isApp ? '✅ Di-ACC Manager' : isRej ? '❌ Ditolak' : '⏳ Menunggu ACC'}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] font-bold text-blue-300">
                            <span className="px-1.5 py-0.5 rounded bg-blue-500/15 border border-blue-500/30 text-[10px]">{lv.type}</span>
                            <span className="font-mono">
                              {lv.start_date}{lv.end_date && lv.end_date !== lv.start_date ? ` s/d ${lv.end_date}` : ''}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-300 bg-[#11151d] border border-slate-800/80 rounded-xl px-2.5 py-1.5">
                            <span className="text-[10px] font-black text-slate-400 uppercase mr-1">Alasan:</span>
                            <span>{lv.reason || '-'}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          ) : (
            /* CAPTAIN PORTRAIT 1-THUMB ROSTER */
            <div className="space-y-3">
              {toiletAlerts.length > 0 && (
                <div className="bg-rose-950/50 border border-rose-500/50 rounded-2xl p-3 space-y-1">
                  <div className="text-[11px] font-black text-rose-300 uppercase flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Wajib Tunjuk Pengganti Piket Toilet Hari Ini!</span>
                  </div>
                  {toiletAlerts.map((al) => (
                    <div key={al.staffId} className="text-[11px] text-rose-100 font-semibold">
                      • <strong>{al.staffName}</strong> ({al.note}) — {al.reason}. Silakan pindahkan piket toilet ke staff yang masuk!
                    </div>
                  ))}
                </div>
              )}
              {isLCServerCaptain && (
                <div className="bg-[#161b24] border border-slate-800 rounded-2xl p-1 grid grid-cols-2 gap-1">
                  {['Server', 'Cashier'].map((dv) => (
                    <button
                      key={dv}
                      type="button"
                      onClick={() => setLcCaptainDiv(dv)}
                      className={`py-1.5 rounded-xl text-xs font-black cursor-pointer transition ${
                        lcCaptainDiv === dv ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {dv === 'Server' ? '🍽️ Server LC' : '💳 Cashier LC'}
                    </button>
                  ))}
                </div>
              )}
              {(() => {
              const piketWarnings = validateLuckyCatServerPiketPerShift(dates, activeEditStaff, entriesByStaff);
              return piketWarnings.length > 0 && !isRosterPublished ? (
                <div className="bg-amber-950/50 border border-amber-500/50 rounded-2xl p-3 space-y-1">
                  <div className="text-[11px] font-black text-amber-300 uppercase flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Flag Piket Toilet (Wajib Tepat 1 Orang / Shift — {piketWarnings.length} temuan)</span>
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-0.5">
                    {piketWarnings.map((w, idx) => (
                      <div key={idx} className="text-[11px] text-amber-100 font-semibold">• {w}</div>
                    ))}
                  </div>
                </div>
              ) : null;
            })()}
              {/* Approval Status Banner */}
              <div className={`rounded-2xl p-3 border text-xs font-bold flex flex-wrap items-center justify-between gap-2 ${
                captainApproval.status === 'PUBLISHED'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                  : captainApproval.status === 'PENDING_MANAGER'
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                    : 'bg-slate-800/70 border-slate-700 text-slate-300'
              }`}>
                <div>
                  {captainApproval.status === 'PUBLISHED'
                    ? '✅ Terpublish (ACC Manager) 🔒 — Jadwal terkunci, hanya Manager yang bisa mengubah.'
                    : captainApproval.status === 'PENDING_MANAGER'
                      ? '⏳ Menunggu ACC Manager — Belum terpublish ke staff (masih bisa diedit sebelum di-ACC).'
                      : '📝 Status: Draft — Isi semua jadwal (Shift atau OFF), lalu klik Ajukan ACC Manager.'}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  onClick={handleCopyPrevWeek}
                  disabled={saving || isRosterPublished}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 disabled:opacity-40 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>Copy Minggu Lalu</span>
                </button>
                <button
                  onClick={handleAutoFill61}
                  disabled={isRosterPublished}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600/20 border border-emerald-500/40 disabled:opacity-40 text-emerald-300 text-[11px] font-black flex items-center gap-1 cursor-pointer"
                >
                  <Zap className="w-3 h-3" />
                  <span>Auto 6-1</span>
                </button>
                <div className="ml-auto flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={handleCaptainSave}
                    disabled={saving || isRosterPublished}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-black flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                      dirtyCount > 0 ? 'bg-blue-600 text-white shadow' : 'bg-slate-700 text-slate-200'
                    }`}
                  >
                    <Save className="w-3 h-3" />
                    <span>Simpan Draft {dirtyCount > 0 ? `(${dirtyCount})` : ''}</span>
                  </button>
                  {!isRosterPublished && (
                    <button
                      onClick={handleCaptainSubmitForApproval}
                      disabled={saving}
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer shadow"
                    >
                      <span>📤 Ajukan ACC Manager</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="text-[11px] text-slate-400 font-semibold flex items-center justify-between px-1">
                <span>👆 Tap kolom hari mana saja untuk ubah Shift, Lantai, & Piket</span>
                <span className="text-[10px] text-slate-500">Divisi: <strong className="text-slate-300">{getEffectiveRosterDivision(staff)}</strong></span>
              </div>

              {/* Interactive Color-Coded Matrix Table */}
              <div className="bg-white rounded-2xl overflow-x-auto border border-slate-700 shadow-lg">
                <table className="w-full border-collapse text-center min-w-[640px]">
                  <thead>
                    <tr className="bg-slate-100 text-slate-900 text-[10px] sm:text-xs font-black">
                      <th className="sticky left-0 z-10 bg-slate-100 border border-slate-300 py-2 px-2.5 text-left min-w-[100px] shadow-[2px_0_4px_rgba(0,0,0,0.06)]">
                        Staf
                      </th>
                      {dates.map((d) => (
                        <th key={d.date} className="border border-slate-300 py-1.5 px-1 min-w-[80px]">
                          <div className="font-mono text-[11px]">{d.dayNum}</div>
                          <div className="text-[10px] font-bold text-slate-600">{d.dayName}</div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activeEditStaff.map((st) => {
                      const isMe = String(st.id) === String(staff?.id);
                      const lcFloorDiv = isLuckyCatFloorDivision(st.venue, st.division);
                      return (
                        <tr key={st.id} className="hover:brightness-95">
                          <td className="sticky left-0 z-10 bg-white border border-slate-300 py-2 px-2.5 text-left font-black text-slate-950 text-[11px] sm:text-xs shadow-[2px_0_4px_rgba(0,0,0,0.06)]">
                            <div>{isMe ? '👉 ' : ''}{st.name}</div>
                            {isCleaningCaptain && (
                              <div className="text-[9px] font-bold text-slate-500">{st.venue}</div>
                            )}
                          </td>
                          {dates.map((d) => {
                            const cell = entriesByStaff[String(st.id)]?.[d.date];
                            const leaveLbl = cell?.leaveType || (['CUTI', 'IZIN', 'SAKIT'].includes(String(cell?.label || '').toUpperCase()) ? String(cell.label).toUpperCase() : '');
                            const isFlexLocked = Boolean(cell?.lockedByFlexible || cell?.startTime === 'FLEXIBLE');
                            const isLocked = isCellLockedByLeave(cell) || isRosterPublished;
                            const isOff = Boolean(cell?.isOff);
                            const startH = cell?.startTime ? parseInt(String(cell.startTime).slice(0, 2), 10) : 10;
                            const isMorning = !Number.isNaN(startH) && startH < 14;
                            const isNight = !Number.isNaN(startH) && startH >= 18;
                            const effFloor = cell && !isOff ? (cell.floor || (lcFloorDiv && !isNight ? 'Lt. 3' : '')) : '';
                            const missingFloor = Boolean(cell && !leaveLbl && !isOff && !isFlexLocked && lcFloorDiv && isNight && !effFloor);
                            const isLt1 = String(effFloor).toLowerCase().includes('1');
                            const isLt3 = String(effFloor).toLowerCase().includes('3');

                            let bg = '#f1f5f9';
                            let title = '-';
                            let sub = '';

                            if (leaveLbl) {
                              bg = '#bae6fd';
                              title = `${leaveLbl} 🔒`;
                              sub = 'ACC Manager';
                            } else if (isFlexLocked) {
                              bg = '#ddd6fe';
                              title = 'Fleksibel 9J 🔒';
                              sub = 'Terkunci';
                            } else if (cell?.isOff) {
                              bg = '#86efac';
                              title = 'Off';
                            } else if (cell?.isBlocked) {
                              bg = '#dc2626';
                              title = 'ALPHA · DIBLOKIR';
                              sub = cell.blockReason ? `⛔ ${cell.blockReason}` : '⛔ Diblokir Management';
                            } else if (cell?.isAlpha || String(cell?.label || '').toUpperCase() === 'ALPHA') {
                              bg = '#dc2626';
                              title = 'ALPHA';
                              sub = 'Tidak Masuk';
                            } else if (cell) {
                              const isSplitCell = Boolean(cell.isSplit || cell.scheduleId === 'cs_split' || String(cell.label || '').toUpperCase().startsWith('SPLIT'));
                              if (isSplitCell) {
                                bg = '#99f6e4';
                                const s1s = cell.splitSessions?.[0]?.start || splitConfig.s1Start;
                                const s1e = cell.splitSessions?.[0]?.end || splitConfig.s1End;
                                const s2s = cell.splitSessions?.[1]?.start || splitConfig.s2Start;
                                const s2e = cell.splitSessions?.[1]?.end || splitConfig.s2End;
                                title = 'SPLIT (2x)';
                                sub = cell.note || `${s1s}-${s1e} · ${s2s}-${s2e}`;
                              } else {
                              const base = isMorning ? 'Morning' : isNight ? 'Night' : (cell.label || 'Middle');
                              bg = isMorning ? '#7dd3fc' : isLt1 ? '#e9d5ff' : '#fed7aa';
                              const noteLower = String(cell.note || '').toLowerCase();
                              if (noteLower.includes('lt 1') || noteLower.includes('lantai 1')) bg = '#f0abfc';
                              else if (cell.note) bg = '#fde047';
                              if (missingFloor) bg = '#fecaca';
                              title = missingFloor
                                ? `${base} ⚠️`
                                : isLt1
                                  ? `${base} (Lt. 1)`
                                  : isLt3
                                    ? `${base} (Lt. 3)`
                                    : base;
                              sub = missingFloor ? 'Pilih Lt.1/3' : (cell.note || '');
                              }
                            }

                            return (
                              <td
                                key={d.date}
                                onClick={() => {
                                  if (isLocked) {
                                    showToast(
                                      isRosterPublished
                                        ? 'Terkunci: Roster minggu ini sudah di-ACC Manager & Terpublish.'
                                        : isFlexLocked
                                          ? 'Terkunci: Jadwal Fleksibel 9 Jam tidak bisa diubah.'
                                          : `Terkunci: ${leaveLbl} sudah di-ACC Manager.`,
                                      'warning'
                                    );
                                    return;
                                  }
                                  setEditingCell({ staff: st, dateObj: d });
                                }}
                                style={{
                                  background: bg,
                                  ...(cell && !cell.isOff && (cell.isSplit || cell.scheduleId === 'cs_split' || String(cell.label || '').toUpperCase().startsWith('SPLIT'))
                                    ? { boxShadow: 'inset 0 0 0 2.5px #0f766e' }
                                    : {})
                                }}
                                className={`border border-slate-300 py-2 px-1 leading-tight text-slate-950 transition select-none ${
                                  isLocked ? 'cursor-not-allowed opacity-90' : 'cursor-pointer active:scale-95 hover:ring-2 hover:ring-inset hover:ring-slate-900/40'
                                }`}
                              >
                                <div className="font-black text-[10px] sm:text-[11px]">{title}</div>
                                {sub && (
                                  <div className="text-[8.5px] font-bold text-slate-900/90 mt-0.5 truncate max-w-[85px] mx-auto">{sub}</div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Interactive Cell Dropdown / Action Sheet (Captain) */}
        {editingCell && (() => {
          const targetSt = editingCell.staff;
          const d = editingCell.dateObj;
          const cell = entriesByStaff[String(targetSt.id)]?.[d.date];
          const staffScheds = getSchedulesForTargetStaff(targetSt);
          const lcFloorDiv = isLuckyCatFloorDivision(targetSt.venue, targetSt.division);
          const notePresets = getNotePresetsForCell(targetSt, cell);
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
                    <div className="text-[11px] text-slate-400 font-bold">{d.dayName}, {d.date} • {targetSt.division}</div>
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
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">1. Pilih Shift & Lantai</div>
                  <div className="grid grid-cols-2 gap-2">
                    {staffScheds.map((sc) => {
                      const isLt1 = String(sc.floor || '').toLowerCase().includes('1');
                      const startH = sc.start_time ? parseInt(String(sc.start_time).slice(0, 2), 10) : 10;
                      const isNight = !Number.isNaN(startH) && startH >= 18;
                      const active = cell && !cell.isOff && String(cell.scheduleId) === String(sc.id)
                        && (!sc.floor || String(cell.floor || '').toLowerCase() === String(sc.floor).toLowerCase()
                          || (lcFloorDiv && !isNight && sc.floor === 'Lt. 3' && !cell.floor));
                      return (
                        <button
                          key={sc.optionKey || sc.id}
                          type="button"
                          onClick={() => handleCaptainSetCell(targetSt, d.date, sc)}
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
                    {String(targetSt.division || '').toLowerCase().includes('cleaning') && (() => {
                      const isSplitActive = Boolean(cell && !cell.isOff && (cell.isSplit || cell.scheduleId === 'cs_split' || String(cell.label || '').toUpperCase().startsWith('SPLIT')));
                      return (
                        <button
                          type="button"
                          onClick={() =>
                            handleCaptainSetCell(targetSt, d.date, {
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
                            })
                          }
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
                        handleCaptainSetCell(targetSt, d.date, { isOff: true });
                        setEditingCell(null);
                      }}
                      className={`py-2.5 px-3 rounded-2xl border text-left cursor-pointer transition ${
                        cell?.isOff
                          ? 'bg-emerald-600 text-white border-emerald-400 font-black'
                          : 'bg-[#11151d] border-slate-700 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <div className="text-xs font-black">OFF (Libur)</div>
                      <div className="text-[10px] opacity-80">Tidak masuk kerja</div>
                    </button>
                    {cell && (
                      <button
                        type="button"
                        onClick={() => {
                          handleCaptainSetCell(targetSt, d.date, { isEmpty: true });
                          setEditingCell(null);
                        }}
                        className="py-2.5 px-3 rounded-2xl border border-slate-700 bg-[#11151d] text-slate-400 hover:text-white text-left cursor-pointer transition"
                      >
                        <div className="text-xs font-black">Kosongkan (-)</div>
                        <div className="text-[10px] opacity-80">Reset ke belum diisi</div>
                      </button>
                    )}
                  </div>
                </div>

                {cell && !cell.isOff && (
                  <div className="space-y-1.5 pt-2 border-t border-slate-800">
                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">2. Piket & Catatan</div>
                    <div className="flex flex-wrap gap-2">
                      {notePresets.map((preset) => {
                        const activeNote = cell?.note === preset.label;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => handleCaptainSetNote(targetSt, d.date, preset.label)}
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
                          if (custom !== null) handleCaptainSetNote(targetSt, d.date, custom);
                        }}
                        className="px-3 py-2 rounded-xl text-xs font-bold bg-[#11151d] text-slate-300 border border-slate-700 hover:border-slate-500 cursor-pointer"
                      >
                        ✏️ {cell?.note && !notePresets.some((p) => p.label === cell.note) ? cell.note : 'Catatan Lain'}
                      </button>
                    </div>
                  </div>
                )}

                {cell && !cell.isOff && isLuckyCatServer(targetSt?.venue, targetSt?.division) && (() => {
                  const cellFloor = normalizeFloorKey(cell.floor || cell.location || cell.label || '');
                  const cellShift = normalizeShiftBucket(`${cell.label || ''} ${cell.startTime || ''}`);
                  const currentAssign = stationAssignments.find(
                    (a) =>
                      a.date === d.date &&
                      a.floor === cellFloor &&
                      a.shift === cellShift &&
                      String(a.staffName || '').trim().toLowerCase() === String(targetSt.name || '').trim().toLowerCase()
                  );
                  const maxStations = cellFloor === 'lt1' ? 4 : 6;
                  const stationOptions = Array.from({ length: maxStations }, (_, i) => ({
                    id: `st_${i + 1}`,
                    name: `STATION ${i + 1}`,
                    color: STATION_COLORS[i % STATION_COLORS.length]
                  }));

                  const handlePickStation = async (opt) => {
                    const staffPinVal = (() => { try { return sessionStorage.getItem('staff_pin') || ''; } catch { return ''; } })();
                    try {
                      await syncFloorPlanFromRoster({
                        floor: cellFloor,
                        date: d.date,
                        shift: cellShift,
                        staffId: targetSt.id,
                        staffName: targetSt.name,
                        stationId: opt ? opt.id : '',
                        stationName: opt ? opt.name : '',
                        staffPin: staffPinVal,
                        submittedBy: staff?.name || 'Captain'
                      });
                      setStationAssignments((prev) => {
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
                            status: 'SUBMITTED',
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
                          ? `${targetSt.name} ditempatkan di ${opt.name} (${cellFloor.toUpperCase()} • ${d.date})!`
                          : `Station ${targetSt.name} dikosongkan.`,
                        'success'
                      );
                    } catch (err) {
                      showToast(err.message || 'Gagal menyimpan station', 'error');
                    }
                  };

                  return (
                    <div className="space-y-1.5 pt-2 border-t border-slate-800">
                      <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                        3. Station Denah ({cellFloor === 'lt1' ? 'Lt. 1' : 'Lt. 3'} • {cellShift === 'night' ? 'Malam' : 'Pagi'})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handlePickStation(null)}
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
                              onClick={() => handlePickStation(opt)}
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

        {/* Swap Request Form Overlay */}
        {swapTargetDate && (() => {
          const myEntry = myDays[swapTargetDate];
          const myLbl = myEntry && !myEntry.isOff ? `${myEntry.floor ? myEntry.floor + ' • ' : ''}${myEntry.label} (${myEntry.startTime || ''})` : 'OFF';
          const selectedPeer = peerCandidates.find((p) => String(p.id) === String(swapPeerId));
          const peerEntry = selectedPeer ? (entriesByStaff[String(selectedPeer.id)]?.[swapTargetDate] || entriesByStaff[String(selectedPeer.uuid)]?.[swapTargetDate]) : null;
          const peerLbl = peerEntry && !peerEntry.isOff ? `${peerEntry.floor ? peerEntry.floor + ' • ' : ''}${peerEntry.label} (${peerEntry.startTime || ''})` : 'OFF';
          return (
          <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
            <form onSubmit={handleSubmitSwap} className="bg-[#161b24] border border-amber-500/40 rounded-3xl w-full max-w-sm p-5 space-y-3 shadow-2xl">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-black text-white">🔄 Ajukan Tukar Shift ({swapTargetDate})</h4>
                <button type="button" onClick={() => setSwapTargetDate(null)} className="text-slate-400 font-black">✕</button>
              </div>
              <div className="text-[11px] text-amber-300 font-bold">
                Alur: <strong>1. ACC Teman</strong> ➔ <strong>2. ACC Management</strong>. Setelah disetujui semua pihak, Roster otomatis bertukar.
              </div>
              <div>
                <label className="text-[10px] font-black text-slate-400 uppercase block mb-1">Pilih Teman yang Diajak Tukar</label>
                <select
                  required
                  value={swapPeerId}
                  onChange={(e) => setSwapPeerId(e.target.value)}
                  className="w-full bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white"
                >
                  {peerCandidates.length === 0 && <option value="">Tidak ada rekan satu divisi</option>}
                  {peerCandidates.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({isCleaningCaptain ? `${p.venue} • ` : ''}{p.role})
                    </option>
                  ))}
                </select>
              </div>
              <div className="bg-[#11151d] border border-slate-800 rounded-xl p-2.5 text-[11px] space-y-1">
                <div className="text-slate-300">Jadwal Kamu: <strong className="text-white">{myLbl}</strong></div>
                <div className="text-blue-300">Jadwal {selectedPeer?.name || 'Teman'}: <strong className="text-white">{peerLbl}</strong></div>
              </div>
              <div>
                <label className="text-[10px] font-black text-slate-400 uppercase block mb-1">Alasan Wajib Diisi</label>
                <textarea
                  rows={2}
                  required
                  value={swapReason}
                  onChange={(e) => setSwapReason(e.target.value)}
                  placeholder="Contoh: Tukar shift dengan Ica karena ada keperluan keluarga mendadak"
                  className="w-full bg-[#11151d] border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setSwapTargetDate(null)} className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold">Batal</button>
                <button type="submit" disabled={swapSubmitting || !swapPeerId} className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-black disabled:opacity-50">
                  {swapSubmitting ? 'Mengirim...' : 'Kirim ke Teman'}
                </button>
              </div>
            </form>
          </div>
          );
        })()}
      </div>
    </div>
  );
}
