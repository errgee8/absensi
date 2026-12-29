# Client Setup Guide — Plug & Play Onboarding (~10–15 Menit)

Panduan ringkas saat ada bisnis baru membeli **Staff Portal PWA** (Subscription atau Beli Putus *License to Use* — **source code tetap private**).

## Prasyarat
- Klien sudah mengirim kembali [Form_Onboarding_Staff_Portal.xlsx](Form_Onboarding_Staff_Portal.xlsx) yang terisi lengkap (dan `service_role key` Supabase via DM pribadi).
- Klien sudah membuat 1 project baru di **Supabase** (Free tier cukup untuk skala awal ±1–80 staf).

## Langkah Cepat (10–15 Menit)

### 1. Siapkan Database Supabase Klien (~2 menit)
1. Buka **Supabase Dashboard** klien → **SQL Editor**.
2. Salin & jalankan seluruh isi [supabase/00_init_schema.sql](../supabase/00_init_schema.sql).
3. Pastikan 5 tabel (`staff`, `shift_schedules`, `attendance_logs`, `break_logs`, `app_settings`) dan bucket privat `attendance-photos` sudah terbentuk.

### 2. Generate Env Vars, PIN, Manifest & Preview Seed (~2 menit)
Jalankan **dry-run** dulu dari terminal root:
```bash
node scripts/setup-new-client.mjs --excel "path/ke/Form_Klien.xlsx" --dry-run
```
Output tersimpan di folder lokal `client-setup/<nama-bisnis>/` *(jangan pernah di-commit ke git!)*:
- `.env.vercel` — siap tempel ke Vercel Project Environment Variables (termasuk fresh `VAPID` keys, `CRON_SECRET`, dan semua `FEATURE_*` / `VITE_FEATURE_*`).
- `DAFTAR_PIN_STAF.txt` — daftar PIN awal untuk diserahkan secara pribadi ke klien.
- `manifest.json` — default **Staff Portal** (atau nama custom jika klien beli add-on `Custom Logo`).
- `seed-payload.json` — preview `master_settings` & `shift_schedules`.

### 3. Seed Data Awal ke Supabase Klien (~1 menit)
Setelah hasil dry-run dicek benar:
```bash
node scripts/setup-new-client.mjs --excel "path/ke/Form_Klien.xlsx" --seed
```
*(Script otomatis **menolak** berjalan jika URL Supabase mengarah ke database produksi JP/LC.)*

### 4. Deploy ke Vercel (~5 menit)
- Gunakan repo **template white-label private** Anda (bukan repo produksi JP/LC yang berisi seed & fallback JP/LC — lihat [white_label_selling_plan.md](file:///C:/Users/Ryand/.gemini/antigravity/brain/833df715-009d-494a-ab73-e3383f0e0218/white_label_selling_plan.md)).
- Tempel seluruh isi `.env.vercel` ke **Vercel → Project Settings → Environment Variables**.
- Jika klien mengambil add-on `FEATURE_CUSTOM_BRANDING`: ganti `public/manifest.json` dan `public/icons/*` dengan logo klien. Jika tidak, tetap gunakan default **Staff Portal**.
- Deploy & pasang custom domain jika diminta.

### 5. Smoke Test & Serah Terima (~3 menit)
- Uji `/api/health` → `{"status":"healthy","supabase":true}`.
- Uji login 1 staf + check-in/out + login manager.
- Kirim link aplikasi & `DAFTAR_PIN_STAF.txt` via DM pribadi, dan minta klien segera mengganti PIN Manager awal.
- Hapus folder `client-setup/<nama-bisnis>/` lokal setelah serah terima selesai agar tidak ada rahasia tertinggal di laptop.
