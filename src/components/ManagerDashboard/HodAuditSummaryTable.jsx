import React, { useMemo } from 'react';
import {
  Users,
  Clock,
  AlertTriangle,
  Calendar,
  Zap,
  Award,
  Plus,
  SearchCheck,
  CheckCircle2
} from 'lucide-react';
import { resolveShift, computeEffectiveLateMinutes } from '../../utils/shiftResolver';

function formatHoursMinutes(totalMins) {
  const m = Math.max(0, Math.round(Number(totalMins) || 0));
  if (m === 0) return '0 mnt';
  const hrs = Math.floor(m / 60);
  const rem = m % 60;
  if (hrs === 0) return `${rem} mnt`;
  if (rem === 0) return `${hrs} jam`;
  return `${hrs}j ${rem}m`;
}

function getWitaYmd(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(d);
}

export default function HodAuditSummaryTable({
  staffList = [],
  shifts = [],
  leaveRequests = [],
  overtimeLogs = [],
  staffPointTotals = [],
  dayAdjustments = [],
  schedules = [],
  startDate = '',
  endDate = '',
  venue = 'ALL',
  department = 'ALL',
  search = '',
  isReadOnly = false,
  onInspectStaff,
  onAddManualShift,
  onGiveOvertime
}) {
  const inRange = (ymd) => {
    if (!ymd) return true;
    const clean = String(ymd).slice(0, 10);
    if (startDate && clean < startDate) return false;
    if (endDate && clean > endDate) return false;
    return true;
  };

  const rows = useMemo(() => {
    const q = String(search || '').trim().toLowerCase();

    const filteredStaff = (staffList || []).filter((st) => {
      if (st.is_active === 0 || st.status === 'INACTIVE') return false;
      if (venue !== 'ALL' && st.venue !== venue) return false;
      if (department !== 'ALL' && st.division !== department) return false;
      if (q) {
        const hay = `${st.name || ''} ${st.id || ''} ${st.legacy_code || ''} ${st.division || ''} ${st.venue || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return filteredStaff
      .map((st) => {
        const sid = String(st.id || '').toUpperCase();
        const suuid = String(st.uuid || '').toUpperCase();
        const slegacy = String(st.legacy_code || '').toUpperCase();
        const sname = String(st.name || '').trim().toLowerCase();

        const matches = (rec) => {
          if (!rec) return false;
          const rid = String(rec.staff_id || '').toUpperCase();
          const ruuid = String(rec.staff_uuid || '').toUpperCase();
          const rname = String(rec.staff_name || '').trim().toLowerCase();
          if (sid && (rid === sid || ruuid === sid)) return true;
          if (suuid && (rid === suuid || ruuid === suuid)) return true;
          if (slegacy && (rid === slegacy || ruuid === slegacy)) return true;
          if (sname && rname && rname === sname) return true;
          return false;
        };

        // 1. Shifts & Work Days
        const staffShifts = (shifts || []).filter((s) => matches(s));
        const uniqueDates = new Set();
        let lateCount = 0;
        let totalLateMinutes = 0;
        let pendingLateCount = 0;
        let missingCheckoutCount = 0;

        staffShifts.forEach((s) => {
          const dKey = s.shift_date || getWitaYmd(s.checkin_time || s.check_in_time);
          if (dKey) uniqueDates.add(dKey);

          const flagsArr = Array.isArray(s.flags) ? s.flags : [];
          if (flagsArr.includes('FLAG_MISSING_CHECKOUT')) {
            missingCheckoutCount += 1;
          }

          const info = resolveShift(s, schedules);
          let lateMins = computeEffectiveLateMinutes(s, schedules, info);
          const isAcc =
            s.late_status === 'APPROVED' ||
            s.late_status === 'CLEARED_BY_MANAGER' ||
            flagsArr.includes('FLAG_LATE_EXCUSED');
          const isPartial =
            s.late_status === 'PARTIAL_APPROVED' || flagsArr.includes('FLAG_LATE_PARTIAL');
          const hasLateFlag =
            flagsArr.some(
              (f) => String(f).toLowerCase().includes('late') && !String(f).includes('EXCUSED')
            ) || isPartial;

          if (s.late_status === 'PENDING_REVIEW') {
            pendingLateCount += 1;
          }

          if (!isAcc && (hasLateFlag || lateMins > 0)) {
            if (lateMins === 0) lateMins = 15;
            if (isPartial) {
              lateMins =
                s.late_remaining_minutes != null
                  ? Number(s.late_remaining_minutes)
                  : Math.max(0, lateMins - Number(s.late_excused_minutes || 0));
            }
            if (lateMins > 0) {
              lateCount += 1;
              totalLateMinutes += lateMins;
            }
          }
        });

        const adjustmentDays = (dayAdjustments || [])
          .filter((a) => matches(a))
          .reduce((sum, a) => sum + Number(a.adjustment_days || 0), 0);
        const totalWorkDays = Math.max(0, uniqueDates.size + adjustmentDays);

        // 2. Leave / Izin / Sakit / Cuti
        let approvedLeaveDays = 0;
        let pendingLeaveCount = 0;
        (leaveRequests || []).forEach((lr) => {
          if (!matches(lr)) return;
          const lDate = lr.start_date || lr.date || lr.created_at;
          if (!inRange(lDate)) return;
          if (lr.status === 'PENDING') pendingLeaveCount += 1;
          if (lr.status === 'APPROVED') {
            approvedLeaveDays += Number(lr.total_days || lr.days || 1);
          }
        });

        // 3. Overtime
        let approvedOtMinutes = 0;
        let pendingOtCount = 0;
        (overtimeLogs || []).forEach((ot) => {
          if (!matches(ot)) return;
          if (!inRange(ot.overtime_date)) return;
          if (ot.status === 'PENDING') pendingOtCount += 1;
          if (ot.status === 'APPROVED' || ot.status === 'PARTIAL') {
            approvedOtMinutes += Number(ot.approved_minutes || 0);
          }
        });

        // 4. Points
        const ptEntry = (staffPointTotals || []).find((p) => matches(p));
        const totalPoints = Number(ptEntry?.total_points ?? 0);

        return {
          staff: st,
          rawDays: uniqueDates.size,
          adjustmentDays,
          totalWorkDays,
          lateCount,
          totalLateMinutes,
          pendingLateCount,
          missingCheckoutCount,
          approvedLeaveDays,
          pendingLeaveCount,
          approvedOtMinutes,
          pendingOtCount,
          totalPoints
        };
      })
      .sort((a, b) => {
        const divCmp = String(a.staff.division || '').localeCompare(String(b.staff.division || ''));
        if (divCmp !== 0) return divCmp;
        return String(a.staff.name || '').localeCompare(String(b.staff.name || ''));
      });
  }, [
    staffList,
    shifts,
    leaveRequests,
    overtimeLogs,
    staffPointTotals,
    dayAdjustments,
    schedules,
    startDate,
    endDate,
    venue,
    department,
    search
  ]);

  const totals = useMemo(() => {
    return rows.reduce(
      (acc, r) => ({
        staffCount: acc.staffCount + 1,
        workDays: acc.workDays + r.totalWorkDays,
        lateMinutes: acc.lateMinutes + r.totalLateMinutes,
        otMinutes: acc.otMinutes + r.approvedOtMinutes,
        pendingReviews:
          acc.pendingReviews + r.pendingLateCount + r.pendingLeaveCount + r.pendingOtCount,
        missingCheckouts: acc.missingCheckouts + r.missingCheckoutCount
      }),
      { staffCount: 0, workDays: 0, lateMinutes: 0, otMinutes: 0, pendingReviews: 0, missingCheckouts: 0 }
    );
  }, [rows]);

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Division / HOD Summary Banner */}
      <div className="bg-[#161b24] border border-slate-800 rounded-3xl p-4 shadow-md flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <div className="px-3 py-1.5 rounded-xl bg-blue-950/60 border border-blue-500/30 text-blue-200 font-black flex items-center space-x-1.5">
            <Users className="w-3.5 h-3.5 text-blue-400" />
            <span>{totals.staffCount} Staff</span>
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-emerald-950/60 border border-emerald-500/30 text-emerald-200 font-black">
            Total Hadir: {totals.workDays} hr
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-rose-950/60 border border-rose-500/30 text-rose-200 font-black">
            Total Telat: {totals.lateMinutes} mnt
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-indigo-950/60 border border-indigo-500/30 text-indigo-200 font-black">
            Lembur ACC: {formatHoursMinutes(totals.otMinutes)}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {totals.pendingReviews > 0 && (
            <span className="px-3 py-1.5 rounded-xl bg-amber-950/80 border border-amber-500/40 text-amber-300 font-black flex items-center space-x-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{totals.pendingReviews} Pending Review</span>
            </span>
          )}
          {totals.missingCheckouts > 0 && (
            <span className="px-3 py-1.5 rounded-xl bg-rose-950/80 border border-rose-500/40 text-rose-300 font-black flex items-center space-x-1.5">
              <Clock className="w-3.5 h-3.5" />
              <span>{totals.missingCheckouts} Lupa Checkout</span>
            </span>
          )}
          {totals.pendingReviews === 0 && totals.missingCheckouts === 0 && (
            <span className="px-3 py-1.5 rounded-xl bg-emerald-950/60 border border-emerald-500/30 text-emerald-300 font-black flex items-center space-x-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Semua Review Bersih</span>
            </span>
          )}
        </div>
      </div>

      {/* Staff Summary Table */}
      <div className="bg-[#161b24] border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#11151d] border-b border-slate-800 text-[10px] font-black uppercase tracking-wider text-slate-400">
                <th className="py-3.5 px-4">Staff &amp; Divisi</th>
                <th className="py-3.5 px-3 text-center">Hari Kerja</th>
                <th className="py-3.5 px-3 text-center">Telat</th>
                <th className="py-3.5 px-3 text-center">Izin / Cuti</th>
                <th className="py-3.5 px-3 text-center">Lembur ACC</th>
                <th className="py-3.5 px-3 text-center">Poin</th>
                <th className="py-3.5 px-4 text-right">Aksi Cepat Audit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 font-bold">
                    Tidak ada staff yang cocok dengan filter Outlet / Divisi / Pencarian.
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const st = r.staff;
                  const staffPayload = {
                    id: st.id || st.legacy_code,
                    uuid: st.uuid || st.id,
                    name: st.name,
                    venue: st.venue,
                    role: st.role,
                    division: st.division,
                    photo_url: st.photo_url
                  };

                  return (
                    <tr key={st.id || st.uuid || st.name} className="hover:bg-[#1b2230]/70 transition">
                      <td className="py-3 px-4">
                        <div className="flex items-center space-x-2.5">
                          <span className="text-base" title={st.venue}>
                            {st.venue === 'JP Karaoke' ? '🎤' : '🐱'}
                          </span>
                          <div>
                            <div className="font-black text-white flex items-center space-x-1.5">
                              <span>{st.name}</span>
                              {r.missingCheckoutCount > 0 && (
                                <span
                                  className="px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/40 text-[9px] font-black"
                                  title="Ada shift tanpa checkout — klik Audit untuk lengkapi jam pulang"
                                >
                                  {r.missingCheckoutCount}× No Out
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] font-bold text-slate-400">
                              {st.division || '-'} • {st.legacy_code || st.id}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Hari Kerja */}
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => onInspectStaff && onInspectStaff(staffPayload, 'WORK_DAYS')}
                          className="inline-flex flex-col items-center px-2.5 py-1 rounded-xl bg-emerald-950/50 hover:bg-emerald-900/60 border border-emerald-500/30 text-emerald-300 font-black transition"
                          title="Klik untuk cek & sesuaikan hari kerja / edit jam shift"
                        >
                          <span>{r.totalWorkDays} hr</span>
                          {r.adjustmentDays !== 0 && (
                            <span className="text-[9px] text-amber-300">
                              ({r.rawDays}{r.adjustmentDays > 0 ? `+${r.adjustmentDays}` : r.adjustmentDays})
                            </span>
                          )}
                        </button>
                      </td>

                      {/* Telat */}
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => onInspectStaff && onInspectStaff(staffPayload, 'LATE')}
                          className={`inline-flex flex-col items-center px-2.5 py-1 rounded-xl border font-black transition ${
                            r.totalLateMinutes > 0
                              ? 'bg-rose-950/60 hover:bg-rose-900/70 border-rose-500/40 text-rose-300'
                              : 'bg-slate-800/50 hover:bg-slate-800 border-slate-700 text-slate-400'
                          }`}
                          title="Klik untuk review / hapus telat"
                        >
                          <span>{r.totalLateMinutes} mnt ({r.lateCount}×)</span>
                          {r.pendingLateCount > 0 && (
                            <span className="text-[9px] text-amber-300">⏳ {r.pendingLateCount} Pending</span>
                          )}
                        </button>
                      </td>

                      {/* Izin */}
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => onInspectStaff && onInspectStaff(staffPayload, 'LEAVE')}
                          className={`inline-flex flex-col items-center px-2.5 py-1 rounded-xl border font-black transition ${
                            r.approvedLeaveDays > 0
                              ? 'bg-sky-950/60 hover:bg-sky-900/70 border-sky-500/40 text-sky-300'
                              : 'bg-slate-800/50 hover:bg-slate-800 border-slate-700 text-slate-400'
                          }`}
                          title="Klik untuk cek rincian izin / sakit / cuti"
                        >
                          <span>{r.approvedLeaveDays} hr</span>
                          {r.pendingLeaveCount > 0 && (
                            <span className="text-[9px] text-amber-300">⏳ {r.pendingLeaveCount} Pending</span>
                          )}
                        </button>
                      </td>

                      {/* Lembur */}
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => onInspectStaff && onInspectStaff(staffPayload, 'OVERTIME')}
                          className={`inline-flex flex-col items-center px-2.5 py-1 rounded-xl border font-black transition ${
                            r.approvedOtMinutes > 0
                              ? 'bg-indigo-950/60 hover:bg-indigo-900/70 border-indigo-500/40 text-indigo-300'
                              : 'bg-slate-800/50 hover:bg-slate-800 border-slate-700 text-slate-400'
                          }`}
                          title="Klik untuk cek & ubah keputusan lembur"
                        >
                          <span>{formatHoursMinutes(r.approvedOtMinutes)}</span>
                          {r.pendingOtCount > 0 && (
                            <span className="text-[9px] text-amber-300">⏳ {r.pendingOtCount} Pending</span>
                          )}
                        </button>
                      </td>

                      {/* Poin */}
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => onInspectStaff && onInspectStaff(staffPayload, 'POINTS')}
                          className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-xl border font-black transition ${
                            r.totalPoints > 0
                              ? 'bg-amber-950/60 hover:bg-amber-900/70 border-amber-500/40 text-amber-300'
                              : 'bg-slate-800/50 hover:bg-slate-800 border-slate-700 text-slate-400'
                          }`}
                          title="Klik untuk lihat & kelola poin disiplin"
                        >
                          <Award className="w-3 h-3" />
                          <span>{r.totalPoints}</span>
                        </button>
                      </td>

                      {/* Aksi */}
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center space-x-1.5">
                          <button
                            type="button"
                            onClick={() => onInspectStaff && onInspectStaff(staffPayload, 'WORK_DAYS')}
                            className="px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-[11px] flex items-center space-x-1 transition"
                            title="Buka rincian lengkap staff"
                          >
                            <SearchCheck className="w-3.5 h-3.5" />
                            <span>Audit</span>
                          </button>

                          {!isReadOnly && (
                            <>
                              <button
                                type="button"
                                onClick={() => onAddManualShift && onAddManualShift(staffPayload)}
                                className="px-2.5 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/40 border border-emerald-500/40 text-emerald-300 font-black text-[11px] flex items-center space-x-1 transition"
                                title="Tambah shift manual (jika lupa absen)"
                              >
                                <Plus className="w-3 h-3 stroke-[2.5]" />
                                <span>Shift</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onGiveOvertime && onGiveOvertime(staffPayload)}
                                className="px-2.5 py-1.5 rounded-xl bg-purple-600/20 hover:bg-purple-600/40 border border-purple-500/40 text-purple-300 font-black text-[11px] flex items-center space-x-1 transition"
                                title="Beri tambahan lembur manual"
                              >
                                <Zap className="w-3 h-3" />
                                <span>Lembur</span>
                              </button>
                            </>
                          )}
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
  );
}
