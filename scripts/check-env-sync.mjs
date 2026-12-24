import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

function extractRef(url) {
  const m = String(url || '').match(/https:\/\/([a-z0-9]+)\.supabase\.co/i);
  return m ? m[1] : null;
}

const envRef = extractRef(process.env.SUPABASE_URL);
const clientSrc = fs.readFileSync(path.join(process.cwd(), 'src/utils/supabaseClient.js'), 'utf8');
const clientRef = extractRef(clientSrc);

console.log('.env SUPABASE_URL ref:      ', envRef || 'MISSING');
console.log('supabaseClient.js ref:      ', clientRef || 'MISSING');

if (!envRef || !clientRef) {
  console.error('FAIL: Missing Supabase project ref in .env or supabaseClient.js');
  process.exit(1);
}
if (envRef !== clientRef) {
  console.error(`MISMATCH: .env (${envRef}) != supabaseClient.js (${clientRef})`);
  process.exit(1);
}
console.log('MATCH: Local .env and client fallback point to the same Supabase project.');
