import { db, getSetting, setSetting } from './db.js';
import { supabase, isSupabaseConfigured } from './supabase.js';

const AUDIT_SETTING_KEY = 'manager_audit_logs_v1';
const MAX_AUDIT_ENTRIES = 500;

export async function readAuditLogs() {
  let logs = [];
  if (isSupabaseConfigured && supabase) {
    try {
      const { data } = await supabase
        .from('app_settings')
        .select('value')
        .eq('key', AUDIT_SETTING_KEY)
        .maybeSingle();
      if (data?.value) {
        const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
        if (Array.isArray(parsed)) logs = parsed;
      }
    } catch {}
  }
  if (logs.length === 0) {
    try {
      const local = getSetting(AUDIT_SETTING_KEY);
      if (local) {
        const parsed = typeof local === 'string' ? JSON.parse(local) : local;
        if (Array.isArray(parsed)) logs = parsed;
      }
    } catch {}
  }
  return logs;
}

export async function recordAuditLog({ actor = 'Manager', role = 'MANAGER', action = 'UPDATE', target = '', detail = '', meta = null }) {
  try {
    const entry = {
      id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      at: new Date().toISOString(),
      actor: String(actor || 'Manager'),
      role: String(role || 'MANAGER'),
      action: String(action || 'UPDATE'),
      target: String(target || ''),
      detail: String(detail || ''),
      meta: meta && typeof meta === 'object' ? meta : null
    };
    const existing = await readAuditLogs();
    const next = [entry, ...existing].slice(0, MAX_AUDIT_ENTRIES);
    const serialized = JSON.stringify(next);
    try { setSetting(AUDIT_SETTING_KEY, serialized); } catch {}
    if (isSupabaseConfigured && supabase) {
      await supabase
        .from('app_settings')
        .upsert({ key: AUDIT_SETTING_KEY, value: serialized }, { onConflict: 'key' });
    }
    return entry;
  } catch (err) {
    console.warn('recordAuditLog note:', err?.message || err);
    return null;
  }
}
