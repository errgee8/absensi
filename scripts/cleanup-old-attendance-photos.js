import 'dotenv/config';
import { supabase, isSupabaseConfigured, cloudDb, extractAttendancePhotoPath } from '../server/supabase.js';

const args = process.argv.slice(2);
const execute = args.includes('--execute');
const daysArg = args.find((a) => a.startsWith('--days='));
const retentionDays = Math.max(1, parseInt(daysArg ? daysArg.split('=')[1] : '30', 10) || 30);

async function run() {
  if (!isSupabaseConfigured || !supabase) {
    console.error('Supabase is not configured.');
    process.exit(1);
  }

  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const protectedPaths = new Set();

  for (const key of ['staff_profiles', 'staff_biometrics']) {
    const map = (await cloudDb.getSetting(key)) || {};
    for (const val of Object.values(map)) {
      const p = extractAttendancePhotoPath(val?.photo_url);
      if (p) protectedPaths.add(p);
    }
  }

  let offset = 0;
  const PAGE_SIZE = 500;
  let scanned = 0;
  let protectedCount = 0;
  let eligibleBytes = 0;
  const toDelete = [];

  while (true) {
    const { data: files, error } = await supabase.storage
      .from('attendance-photos')
      .list('uploads', {
        limit: PAGE_SIZE,
        offset,
        sortBy: { column: 'created_at', order: 'asc' }
      });

    if (error) throw new Error(error.message);
    if (!files || files.length === 0) break;

    for (const file of files) {
      if (!file.name || file.name === '.emptyFolderPlaceholder') continue;
      scanned++;
      const filePath = `uploads/${file.name}`;

      if (
        protectedPaths.has(filePath) ||
        file.name.startsWith('profile_') ||
        file.name.startsWith('biometric_')
      ) {
        protectedCount++;
        continue;
      }

      let ts = file.created_at ? new Date(file.created_at).getTime() : 0;
      if (!ts || Number.isNaN(ts)) {
        const m = file.name.match(/_(\d{12,14})_/);
        if (m?.[1]) ts = Number(m[1]);
      }

      if (ts && ts < cutoffMs) {
        toDelete.push(filePath);
        eligibleBytes += file.metadata?.size || 0;
      }
    }

    if (files.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  const eligibleMb = (eligibleBytes / (1024 * 1024)).toFixed(2);
  console.log(`Mode: ${execute ? 'EXECUTE (DELETE)' : 'DRY-RUN'}`);
  console.log(`Retention: > ${retentionDays} days (cutoff ${new Date(cutoffMs).toISOString()})`);
  console.log(`Scanned: ${scanned} | Protected: ${protectedCount} | Eligible to delete: ${toDelete.length} (${eligibleMb} MB)`);

  if (!execute || toDelete.length === 0) {
    process.exit(0);
  }

  let deleted = 0;
  for (let i = 0; i < toDelete.length; i += 100) {
    const batch = toDelete.slice(i, i + 100);
    const { error } = await supabase.storage.from('attendance-photos').remove(batch);
    if (error) {
      console.error(`Batch ${i / 100 + 1} error:`, error.message);
    } else {
      deleted += batch.length;
    }
  }

  console.log(`Deleted ${deleted} / ${toDelete.length} files (${eligibleMb} MB freed).`);
  process.exit(0);
}

run().catch((err) => {
  console.error('Cleanup failed:', err.message);
  process.exit(1);
});
