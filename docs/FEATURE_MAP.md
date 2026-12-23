# Feature Map — JP Karaoke & LuckyCat Staff Portal

Peta ringkas koneksi fitur antar UI, API, penyimpanan Supabase/SQLite, audit log, dan export Excel/PDF.
Selalu jadikan kode sumber sebagai acuan utama bila ada perbedaan.

## 1. Absensi & Shift (Check-in / Check-out / Break)
- **Staff UI:** `src/components/StaffView/KioskPortalFigmaV2.jsx`, `KioskCameraModal.jsx`, `StaffShiftDetailsModal.jsx`
- **Manager UI:** `src/components/ManagerDashboard/ManagerDashboard.jsx` (default `AUDIT → LOG`), `ShiftTable.jsx`, `LateReviewModal.jsx`, `LatenessReviewTab.jsx`
- **Shared logic:** `src/utils/shiftResolver.js`, `src/utils/time.js`, `src/utils/offlineQueue.js`
- **API:** `POST /api/staff/verify-pin`, `POST /api/checkin`, `POST /api/checkout`, `POST /api/break/start`, `POST /api/break/end`, `PUT /api/admin/break-auth-settings`
- **Data:** Supabase `attendance_logs` / SQLite `shifts`
- **Rules:** grace period 10 menit; LuckyCat mendukung break (opsional PIN break 1x pakai), JP Karaoke tanpa break.
- **Outputs:** `src/utils/excelExport.js`, `src/utils/pdfExport.js`, `src/components/ManagerDashboard/StaffAuditTab.jsx`

## 2. Payroll & Unpaid Leave
- **Shared logic (single source of truth):** `src/utils/payrollRules.js`
  - `CLEAN_RESET_DATE = '2026-11-23'` (`clampAuditDate`)
  - `isEarlyCheckoutOrLateLeave` & `isUnpaidLeaveRequest`
  - `computeEffectiveWorkDays`, `computeLateDeduction` (Rp 50.000 / 10 mnt), `computePointAdjustment` (+Rp 10.000 / -Rp 5.000)
- **Tests:** `tests/payrollRules.test.mjs` (`npm test`)
- **Rules:**
  - `Hari Kerja (THP)` = hanya absen masuk aktual + penyesuaian manual manajer.
  - `IZIN`, `SAKIT`, `CUTI` (ACC maupun tidak) = **Unpaid Leave** (tidak menambah hari kerja).
  - `IZIN_PULANG_AWAL` tetap dihitung masuk (`Hari Kerja`) dan dikecualikan dari `Unpaid Leave`.
- **Outputs:** `excelExport.js`, `pdfExport.js`, `StaffAuditTab.jsx`, `LeaveManagementTab.jsx`

## 3. Roster, Tukar Shift & Denah Station
- **Staff UI:** `StaffRosterModal.jsx` (mendukung `initialTab`: `MY`, `CAPTAIN`, `SWAP_INCOMING` auto-scroll), `StaffFloorPlanModal.jsx`
- **Manager UI:** `RosterAuditTab.jsx`, `FloorPlanTab.jsx`
- **API:** `GET /api/roster/my`, `POST /api/roster/bulk`, `POST /api/roster/approve`, `GET/POST /api/roster/swaps`, `PUT /api/roster/swaps/:id/peer-respond`, `PUT /api/roster/swaps/:id/review`, `GET /api/roster/audit`
- **Data:** `server/roster.js`, Supabase `app_settings` (`roster_*`, `swap_requests`) + SQLite fallback
- **Rules:** Tukar shift dilarang di hari yang sama dan wajib minimal **12 jam** sebelum shift dimulai.
- **Notifications:** Banner emas & badge merah di `KioskPortalFigmaV2.jsx` Home + push notification saat pengajuan (`id`/`uuid`/`legacy_code`) + pengingat per jam via GitHub Actions.

## 4. Poin, Sanksi, Saran/Ide & Whistleblower
- **Staff UI:** `StaffPointNoticeModal.jsx`, `StaffPointHistoryModal.jsx`, `StaffSuggestionModal.jsx`, `StaffReportModal.jsx`
- **Manager UI:** `PointManagementTab.jsx`, `StaffReportsTab.jsx`, `StaffAuditTab.jsx`
- **API:** `GET/POST /api/points`, `PATCH/DELETE /api/points/:id`, `POST /api/points/:id/acknowledge`, `POST /api/admin/suggestions/:id/review`
- **Data:** Supabase `app_settings` (`staff_points`, `staff_whistleblower_reports`, `staff_suggestions`) + SQLite `staff_points`
- **Audit:** `POINT_CREATE`, `POINT_EDIT`, `POINT_DELETE` dicatat lewat `recordAuditLog` (termasuk reward dari Ide/Saran & Whistleblower).

## 5. Pengumuman Resmi (Target Outlet & Divisi)
- **Staff UI:** `StaffAnnouncementModal.jsx`, banner di `KioskPortalFigmaV2.jsx`
- **Manager UI:** `AnnouncementManagementModal.jsx` (multi-select outlet + divisi)
- **API:** `GET/POST /api/announcements`, `PUT /api/announcements/:id`, `POST /api/announcements/:id/acknowledge`, `GET /api/announcements/:id/readers`, `POST /api/announcements/:id/send-push`
- **Data:** Supabase `app_settings` (`management_announcements`, `management_announcement_reads`) + SQLite `announcements` (`target_divisions TEXT DEFAULT 'ALL'`)

## 6. Push Notifications & Reminder Scheduler
- **Server:** `server/push.js`, `GET/POST /api/cron/point-reminders` (pengingat poin `status !== 'ACKNOWLEDGED'` & tukar shift `PENDING_PEER`, cooldown 55 menit)
- **Client:** `src/utils/pushNotifications.js`, `MandatoryNotificationModal.jsx`, baris status **Profil → Notifikasi HP** (satu arah ON, tanpa tombol matikan)
- **Scheduler:** `.github/workflows/point-reminders.yml` (`0 * * * *`, mendukung optional `CRON_SECRET`)

## 7. Manager Audit Log & Keamanan
- **UI:** `src/components/ManagerDashboard/ManagerAuditLogsTab.jsx` (format waktu 24 jam WITA)
- **Server:** `server/auditLog.js` (`recordAuditLog`, `readAuditLogs`)
- **Tracked actions:** `POINT_*`, `LEAVE_*`, `ROSTER_*`, `FLOOR_PLAN_*`, `OVERTIME_REVIEW`, `LATE_REVIEW`, `DAY_ADJUST`, `SWAP_REVIEW`, `SETTINGS_UPDATE`, `BREAK_AUTH_UPDATE`, `STAFF_UPDATE`, `STAFF_BLOCK`/`UNBLOCK`, `STAFF_PIN_RESET`, `STAFF_STATUS_TOGGLE`, `STAFF_DELETE`, `BACKUP_RESTORE`, `PHOTO_PURGE`

## 8. PWA & Tema
- **Shell & Service Worker:** `public/sw.js`, `public/manifest.json`, `public/sp-logo-gold.svg`
- **Tema dark-gold:** `src/index.css`, `src/styles/managerMockup.css`, fallback gambar rusak global di `src/main.jsx` (`.sp-img-broken`)
