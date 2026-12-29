import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createRequire } from 'module';
import ExcelJS from 'exceljs';
import { createClient } from '@supabase/supabase-js';

const require = createRequire(import.meta.url);
const webPush = require('web-push');

const FORBIDDEN_REFS = ['sunifhzxhxbrblufhujx'];

function argValue(flag, fallback = null) {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const excelPath = argValue('--excel', 'docs/Form_Onboarding_Staff_Portal.xlsx');
const shouldSeed = process.argv.includes('--seed');
const dryRun = !shouldSeed || process.argv.includes('--dry-run');

function clean(v) {
  if (v == null) return '';
  if (typeof v === 'object' && v.text != null) return String(v.text).trim();
  if (typeof v === 'object' && v.result != null) return String(v.result).trim();
  return String(v).trim();
}

function isExample(text) {
  return String(text || '').toUpperCase().includes('[CONTOH]');
}

function isYes(v) {
  return ['YA', 'YES', 'TRUE', '1'].includes(clean(v).toUpperCase());
}

function slugify(str) {
  return clean(str)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'client';
}

function parseTimezone(label) {
  const u = clean(label).toUpperCase();
  if (u.includes('WIB') || u.includes('JAKARTA')) return 'Asia/Jakarta';
  if (u.includes('WIT') && !u.includes('WITA')) return 'Asia/Jayapura';
  return 'Asia/Makassar';
}

function randomPin(used) {
  for (let i = 0; i < 500; i++) {
    const p = String(Math.floor(1000 + Math.random() * 9000));
    if (!used.has(p)) {
      used.add(p);
      return p;
    }
  }
  throw new Error('Tidak dapat menghasilkan PIN unik baru.');
}

function hoursBetween(start, end) {
  const [sh, sm] = clean(start).split(':').map(Number);
  const [eh, em] = clean(end).split(':').map(Number);
  if ([sh, sm, eh, em].some(Number.isNaN)) return 8;
  let diff = (eh * 60 + em) - (sh * 60 + sm);
  if (diff <= 0) diff += 24 * 60;
  return Math.round((diff / 60) * 10) / 10;
}

function readKVSheet(ws) {
  const map = {};
  if (!ws) return map;
  ws.eachRow((row) => {
    const k = clean(row.getCell(1).value);
    const v = clean(row.getCell(3).value);
    if (k) map[k] = v;
  });
  return map;
}

async function main() {
  if (!fs.existsSync(excelPath)) {
    throw new Error(`File Excel tidak ditemukan: ${excelPath}`);
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(excelPath);

  const profile = readKVSheet(wb.getWorksheet('2. Profil Bisnis & Paket'));
  const rules = readKVSheet(wb.getWorksheet('6. Aturan Gaji & Add-on'));

  const businessName = profile['Nama Bisnis / Perusahaan'] || 'Staff Portal Client';
  const slug = slugify(businessName);
  const timezone = parseTimezone(profile['Zona Waktu Operasional']);
  const customBranding = isYes(profile['Add-on: Custom Logo & Nama Aplikasi']);
  const appName = customBranding && profile['Custom Nama Aplikasi (Jika YA di atas)']
    ? profile['Custom Nama Aplikasi (Jika YA di atas)']
    : 'Staff Portal';

  const flags = {
    FEATURE_TOILET_QR: isYes(profile['Add-on: Toilet / Cleaning QR']),
    FEATURE_LIVE_MAP: isYes(profile['Add-on: Live Map GPS']),
    FEATURE_PAYSLIP_EXPORT: isYes(profile['Add-on: Slip Gaji & Export Excel/PDF']),
    FEATURE_QUIZ: isYes(profile['Add-on: Kuis Mingguan']),
    FEATURE_PORTALGRAM: isYes(profile['Add-on: Portalgram (Social Feed)']),
    FEATURE_CUSTOM_BRANDING: customBranding
  };

  // Sheet 3: Outlets
  const outlets = [];
  const wsOut = wb.getWorksheet('3. Outlet & Lokasi');
  if (wsOut) {
    for (let r = 5; r <= wsOut.rowCount; r++) {
      const row = wsOut.getRow(r);
      const name = clean(row.getCell(2).value);
      if (!name || isExample(name)) continue;
      outlets.push({
        name,
        code: clean(row.getCell(3).value).toUpperCase() || slugify(name).slice(0, 4).toUpperCase(),
        address: clean(row.getCell(4).value),
        lat: Number(clean(row.getCell(5).value)) || null,
        lng: Number(clean(row.getCell(6).value)) || null,
        geofence_radius: Number(clean(row.getCell(7).value)) || 75,
        wifi_ip: clean(row.getCell(8).value),
        require_geofence: isYes(row.getCell(9).value),
        allows_break: isYes(row.getCell(10).value),
        max_break_minutes: Number(clean(row.getCell(11).value)) || 60
      });
    }
  }

  // Sheet 4: Shifts
  const shifts = [];
  const wsShift = wb.getWorksheet('4. Divisi & Jadwal Shift');
  const shiftCounters = {};
  if (wsShift) {
    for (let r = 5; r <= wsShift.rowCount; r++) {
      const row = wsShift.getRow(r);
      const venue = clean(row.getCell(2).value);
      const division = clean(row.getCell(3).value);
      const name = clean(row.getCell(4).value);
      const startTime = clean(row.getCell(5).value);
      const endTime = clean(row.getCell(6).value);
      if (!venue || !division || !startTime || !endTime || isExample(venue) || isExample(division)) continue;
      const key = `${venue}|${division}`;
      shiftCounters[key] = (shiftCounters[key] || 0) + 1;
      const outletCfg = outlets.find((o) => o.name.toLowerCase() === venue.toLowerCase());
      shifts.push({
        venue,
        division,
        shift_number: shiftCounters[key],
        name: name || `Shift ${shiftCounters[key]}`,
        start_time: startTime,
        end_time: endTime,
        is_flexible_checkout: false,
        allows_break: outletCfg ? outletCfg.allows_break : true,
        grace_period_minutes: Number(clean(row.getCell(9).value)) || 10
      });
    }
  }

  // Sheet 5: Staff
  const staffList = [];
  const usedPins = new Set([
    profile['PIN Manager Awal (4–6 digit)'],
    profile['PIN Supervisor / Captain Awal']
  ].filter(Boolean));
  const wsStaff = wb.getWorksheet('5. Data Staf Awal');
  if (wsStaff) {
    for (let r = 5; r <= wsStaff.rowCount; r++) {
      const row = wsStaff.getRow(r);
      const name = clean(row.getCell(3).value);
      const venue = clean(row.getCell(4).value);
      const division = clean(row.getCell(5).value);
      const role = clean(row.getCell(6).value) || 'Staff';
      if (!name || !venue || isExample(name)) continue;
      const rawPin = clean(row.getCell(11).value);
      const pin = rawPin || randomPin(usedPins);
      usedPins.add(pin);
      const outletCode = outlets.find((o) => o.name.toLowerCase() === venue.toLowerCase())?.code || 'OUT';
      const divCode = slugify(division).slice(0, 3).toUpperCase() || 'STF';
      const legacyCode = clean(row.getCell(2).value) || `${outletCode}-${divCode}-${String(staffList.length + 1).padStart(2, '0')}`;
      const defShiftName = clean(row.getCell(7).value);
      const matchedShift = shifts.find((s) =>
        s.venue.toLowerCase() === venue.toLowerCase() &&
        s.division.toLowerCase() === division.toLowerCase() &&
        (!defShiftName || s.name.toLowerCase() === defShiftName.toLowerCase())
      );
      staffList.push({
        legacy_code: legacyCode,
        name,
        pin,
        role: clean(row.getCell(8).value) ? `${role} (${clean(row.getCell(8).value)})`.replace(/\s+\(STAFF\)$/i, '') : role,
        venue,
        division: division || 'Operasional',
        department: division || 'Operasional',
        shift_start: matchedShift?.start_time || '09:00',
        shift_end: matchedShift?.end_time || '17:00',
        standard_hours: matchedShift ? hoursBetween(matchedShift.start_time, matchedShift.end_time) : 8,
        is_active: clean(row.getCell(12).value) ? isYes(row.getCell(12).value) : true,
        whatsapp: clean(row.getCell(9).value),
        base_salary: Number(clean(row.getCell(10).value).replace(/[^\d]/g, '')) || 0
      });
    }
  }

  // Generate fresh cryptographic keys
  const vapid = webPush.generateVAPIDKeys();
  const cronSecret = crypto.randomBytes(24).toString('hex');
  const supabaseUrl = profile['Supabase Project URL'] || '';
  const supabaseAnon = profile['Supabase Anon / Publishable Key'] || '';
  const supabaseService = profile['Supabase Service Role Key'] || '';
  const customDomain = profile['Nama Custom Domain (Jika Ada)'] || '';
  const allowedOrigin = customDomain
    ? (customDomain.startsWith('http') ? customDomain : `https://${customDomain}`)
    : `https://staff-portal-${slug}.vercel.app`;

  const outDir = path.join(process.cwd(), 'client-setup', slug);
  fs.mkdirSync(outDir, { recursive: true });

  const envLines = [
    `SUPABASE_URL=${supabaseUrl}`,
    `SUPABASE_ANON_KEY=${supabaseAnon}`,
    `SUPABASE_SERVICE_ROLE_KEY=${supabaseService}`,
    `VITE_SUPABASE_URL=${supabaseUrl}`,
    `VITE_SUPABASE_ANON_KEY=${supabaseAnon}`,
    `ADMIN_PIN=${profile['PIN Manager Awal (4–6 digit)'] || ''}`,
    `SUPERVISOR_PIN=${profile['PIN Supervisor / Captain Awal'] || ''}`,
    `ALLOWED_ORIGINS=${allowedOrigin}`,
    `CRON_SECRET=${cronSecret}`,
    `VAPID_PUBLIC_KEY=${vapid.publicKey}`,
    `VAPID_PRIVATE_KEY=${vapid.privateKey}`,
    `APP_NAME=${appName}`,
    `TIMEZONE=${timezone}`,
    ...Object.entries(flags).flatMap(([k, v]) => [`${k}=${v}`, `VITE_${k}=${v}`]),
    `CLOUDINARY_CLOUD_NAME=${profile['Cloudinary Cloud Name (Portalgram)'] || ''}`,
    `CLOUDINARY_API_KEY=${profile['Cloudinary API Key (Portalgram)'] || ''}`,
    `CLOUDINARY_API_SECRET=${profile['Cloudinary API Secret (Portalgram)'] || ''}`
  ];

  fs.writeFileSync(path.join(outDir, '.env.vercel'), envLines.join('\n') + '\n', 'utf8');

  const pinLines = [
    `DAFTAR PIN AWAL — ${businessName}`,
    `Generated: ${new Date().toISOString()}`,
    `Segera ganti PIN Manager & Supervisor setelah login pertama.`,
    '',
    `PIN Manager Awal    : ${profile['PIN Manager Awal (4–6 digit)'] || '(BELUM DIISI)'}`,
    `PIN Supervisor Awal : ${profile['PIN Supervisor / Captain Awal'] || '(Opsional)'}`,
    '',
    'KODE | NAMA | OUTLET | DIVISI | PIN',
    ...staffList.map((s) => `${s.legacy_code} | ${s.name} | ${s.venue} | ${s.division} | ${s.pin}`)
  ];
  fs.writeFileSync(path.join(outDir, 'DAFTAR_PIN_STAF.txt'), pinLines.join('\n') + '\n', 'utf8');

  const manifest = {
    name: appName,
    short_name: appName.slice(0, 14),
    description: `${appName} — Staff Attendance & Operations PWA`,
    start_url: '/',
    display: 'standalone',
    background_color: '#F5F4F0',
    theme_color: '#F5F4F0',
    orientation: 'portrait-primary',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
    ]
  };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  const primaryOutlet = outlets[0] || {};
  const masterSettings = {
    app_name: appName,
    business_name: businessName,
    timezone,
    venue_lat: primaryOutlet.lat ?? null,
    venue_lng: primaryOutlet.lng ?? null,
    geofence_radius_meters: primaryOutlet.geofence_radius ?? 75,
    payday_day: Number(rules['Tanggal Gajian Tiap Bulan']) || 5,
    sc_enabled: isYes(rules['Ada Service Charge (SC)?']),
    sc_payday_day: Number(rules['Tanggal Terima SC (Jika YA)']) || 20,
    late_penalty_per_10m: Number(rules['Denda Telat (per 10 menit)']) || 50000,
    daily_rate_divisor: Number(rules['Pembagi Gaji Harian']) || 26,
    auto_close_cutoff_hour: Number(String(rules['Auto-Close Shift Lupa Checkout'] || '6').split(':')[0]) || 6,
    feature_flags: flags,
    outlets
  };

  fs.writeFileSync(
    path.join(outDir, 'seed-payload.json'),
    JSON.stringify({ masterSettings, shifts, staffCount: staffList.length }, null, 2) + '\n',
    'utf8'
  );

  console.log(`[setup-new-client] Client   : ${businessName} (${slug})`);
  console.log(`[setup-new-client] App Name : ${appName} (customBranding=${customBranding})`);
  console.log(`[setup-new-client] Outlets  : ${outlets.length}`);
  console.log(`[setup-new-client] Shifts   : ${shifts.length}`);
  console.log(`[setup-new-client] Staff    : ${staffList.length}`);
  console.log(`[setup-new-client] Flags    :`, JSON.stringify(flags));
  console.log(`[setup-new-client] Output   : ${outDir}`);

  if (dryRun) {
    console.log('[setup-new-client] DRY-RUN selesai. Tidak ada data yang ditulis ke Supabase.');
    return;
  }

  if (!supabaseUrl || !supabaseService) {
    throw new Error('Supabase Project URL dan Service Role Key wajib diisi di Excel untuk menjalankan --seed.');
  }
  if (FORBIDDEN_REFS.some((ref) => supabaseUrl.includes(ref))) {
    throw new Error('BLOCKED: URL Supabase mengarah ke production JP/LC! Gunakan project Supabase klien baru.');
  }

  const clientDb = createClient(supabaseUrl, supabaseService, { auth: { persistSession: false } });

  await clientDb.from('app_settings').upsert([
    { key: 'master_settings', value: masterSettings, description: 'Master tenant configuration' },
    { key: 'geofence_radius', value: primaryOutlet.geofence_radius ?? 75, description: 'Default geofence radius (m)' },
    { key: 'venue_lat', value: primaryOutlet.lat ?? null, description: 'Primary outlet latitude' },
    { key: 'venue_lng', value: primaryOutlet.lng ?? null, description: 'Primary outlet longitude' },
    {
      key: 'staff_salaries',
      value: Object.fromEntries(staffList.filter((s) => s.base_salary > 0).map((s) => [s.legacy_code, s.base_salary])),
      description: 'Initial staff base salaries'
    }
  ]);

  if (shifts.length > 0) {
    const { error: shErr } = await clientDb.from('shift_schedules').insert(shifts);
    if (shErr) throw new Error('Seed shift_schedules gagal: ' + shErr.message);
  }

  if (staffList.length > 0) {
    const rows = staffList.map(({ whatsapp, base_salary, ...rest }) => rest);
    const { error: stErr } = await clientDb.from('staff').upsert(rows, { onConflict: 'legacy_code' });
    if (stErr) throw new Error('Seed staff gagal: ' + stErr.message);
  }

  console.log('[setup-new-client] SEED BERHASIL ke Supabase klien!');
}

main().catch((e) => {
  console.error('[setup-new-client] ERROR:', e.message);
  process.exit(1);
});
