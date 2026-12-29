# Project Eagle — Migrasi Supabase Single Source of Truth & Audit Hardening

Status: **Dijadwalkan mulai 6 Januari 2027** (minggu tenang setelah tutup buku 31 Des 2026, export gaji 1 Jan 2027, dan gajian 5 Jan 2027).
Kata kunci pemicu: **`jalankan project eagle`**.

## Aturan Eksekusi
- Kerjakan di **branch terpisah** per tahap (`eagle/stage-0-audit-logs`, `eagle/stage-1-points-leave`, dst.).
- **1 fitur per tahap**; jangan digabung sekaligus ke `main`.
- Sebelum menyentuh database di setiap tahap, jalankan `npm run backup`.
- Setiap tahap wajib lulus `npm run test` dan `npm run build` (`npm run audit`).
- Jangan mengubah aturan bisnis shift/grace/break/gaji/siklus poin `14–13` tanpa instruksi eksplisit.
- Jangan commit/push/deploy tanpa konfirmasi pengguna.

## Baseline (29 Desember 2026)
- `server/routes.js`: `14.186` baris, `~211` pemanggilan `db.prepare/exec/transaction` (SQLite), `~226` blok `catch {}` kosong.
- Tabel Supabase aktif (`5` tabel): `staff`, `shift_schedules`, `attendance_logs`, `break_logs`, `app_settings`.
- Item risiko rendah yang sudah selesai sebelum Project Eagle:
  - Pagination `fetchAllSupabasePages` (`leaderboard.js`, `backup.js`, `refreshStaffWorkDaysCache`, `cloudDb.getShifts`).
  - Guard `!process.env.VERCEL` pada timer monitor egress & `httpSend()` untuk Supabase Realtime.
  - Perbaikan `PATCH /points/:id` & `PATCH /leave-requests/:id` ke `app_settings` via `cloudDb` + fix event `POINT_UPDATE`.
  - Pembersihan duplikat Desember, `13` orphan `break_logs`, remap siklus poin ke `14–13`.
  - Penghapusan `src/components/ManagerDashboard/StaffManagementTab.jsx`.

## Tahapan Project Eagle

### Tahap 0 — Audit Log Endpoint Manager (boleh mulai 2–5 Jan 2027)
Tambahkan pencatatan `recordAuditLog` pada endpoint manager yang belum mencatat:
- `POST /api/admin/emergency-bypass`
- `POST /api/shifts/:id/authorize-early-checkout`
- `DELETE /api/shifts/:id` (tambahkan log manager selain log staf)
- `PUT /api/shifts/:id`
- `POST /api/shifts/manual`

### Tahap 1 — Poin & Izin (`staff_points`, `leave_requests`)
- Pindahkan penyimpanan dari `app_settings` JSON ke tabel Postgres khusus / RPC Postgres atomik (termasuk audit log dalam satu transaksi).
- Siapkan migrasi data 1:1 dan verifikasi jumlah baris + siklus poin `14–13` + `Jejak & Audit Staf` + Excel/PDF.
- Hapus tulis ganda ke SQLite dan perbarui `AGENTS.md` sesuai aturan baru (tanpa tulis ganda, tanpa `catch` kosong, tanpa query DB langsung dari route).

### Tahap 2 — Absensi & Shift
- Pindahkan `check-in`, `break/start`, `break/end`, `check-out`, serta `edit`/`manual`/`delete` shift ke modul akses data / RPC Postgres atomik + audit log.
- Pertahankan aturan grace 10 menit, split shift CS = 1 hari kerja, geofence 75m (exempt Hendy & Doni), dan flag `FLAG_MISSING_CHECKOUT`.

### Tahap 3 — Roster, Tukar Shift, Lembur
- Pindahkan mutasi roster mingguan, tukar shift, dan lembur ke RPC Postgres atomik + audit log.
- Pastikan sinkronisasi ke dashboard, `Jejak & Audit Staf`, dan export Excel/PDF tetap identik.

### Tahap 4 — Pembersihan Total & Gate Audit Otomatis
- Bersihkan sisa blok `catch {}` kosong dan pemanggilan SQLite langsung di `server/routes.js`.
- Tambahkan rule di `scripts/audit-codebase.js` agar `npm run build` **GAGAL** bila kode baru menambahkan:
  - tulis ganda SQLite + Supabase di route,
  - blok `catch {}` kosong,
  - query `supabase.from(...)` langsung di `server/routes.js`.
- Uji regresi end-to-end seluruh fitur utama (staf kiosk, manager override, laporan, Excel/PDF).
