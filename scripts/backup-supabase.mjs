import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY;
if (!supabaseUrl || !supabaseKey) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });
const TABLES = ['staff', 'shift_schedules', 'attendance_logs', 'break_logs', 'app_settings'];

async function fetchAll(table) {
  const rows = [];
  const pageSize = 1000;
  let from = 0;
  while (true) {
    const { data, error } = await supabase.from(table).select('*').range(from, from + pageSize - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return rows;
}

async function run() {
  const outDir = path.join(process.cwd(), 'backups');
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outPath = path.join(outDir, `supabase_full_backup_${stamp}.json`);

  const payload = { created_at: new Date().toISOString(), tables: {} };
  for (const t of TABLES) {
    const data = await fetchAll(t);
    payload.tables[t] = data;
    console.log(`[backup] ${t}: ${data.length} rows`);
  }

  fs.writeFileSync(outPath, JSON.stringify(payload), 'utf8');
  const sizeKb = (fs.statSync(outPath).size / 1024).toFixed(1);
  console.log(`[backup] Saved ${outPath} (${sizeKb} KB)`);
}

run().catch((e) => {
  console.error('[backup] Fatal:', e.message);
  process.exit(1);
});
