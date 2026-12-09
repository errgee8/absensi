import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { uploadsDir, getSetting, setSetting } from './db.js';
import { supabase, cloudDb, isSupabaseConfigured } from './supabase.js';
import { APP_SETTINGS_KEYS } from './settingsKeys.js';
import { getWitaDateYMD } from './shifts.js';

export const MOMENTS_MAX_PHOTOS_PER_DAY = 3;
export const MOMENTS_RETENTION_DAYS = 15;
export const MOMENTS_STORY_TTL_HOURS = 24;
const MOMENTS_RETENTION_MS = MOMENTS_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const MOMENTS_STORY_TTL_MS = MOMENTS_STORY_TTL_HOURS * 60 * 60 * 1000;
const PORTALGRAM_LAST_SEEN_KEY = 'portalgram_last_seen_map';

export async function getPortalgramLastSeen(staffIds = []) {
  let map = {};
  if (isSupabaseConfigured) {
    try {
      const v = await cloudDb.getSetting(PORTALGRAM_LAST_SEEN_KEY);
      if (v && typeof v === 'object') map = v;
    } catch {}
  } else {
    const v = getSetting(PORTALGRAM_LAST_SEEN_KEY);
    if (v && typeof v === 'object') map = v;
  }
  let latest = 0;
  for (const id of staffIds || []) {
    const val = Number(map[String(id)] || 0);
    if (val > latest) latest = val;
  }
  return latest;
}

export async function markPortalgramSeen(staffIds = []) {
  const cleanIds = (staffIds || []).filter(Boolean).map(String);
  if (cleanIds.length === 0) return;
  let map = {};
  if (isSupabaseConfigured) {
    try {
      const v = await cloudDb.getSetting(PORTALGRAM_LAST_SEEN_KEY);
      if (v && typeof v === 'object') map = { ...v };
    } catch {}
  } else {
    const v = getSetting(PORTALGRAM_LAST_SEEN_KEY);
    if (v && typeof v === 'object') map = { ...v };
  }
  const nowMs = Date.now();
  for (const id of cleanIds) {
    map[id] = nowMs;
  }
  try { setSetting(PORTALGRAM_LAST_SEEN_KEY, map); } catch {}
  if (isSupabaseConfigured) {
    await cloudDb.saveSetting(PORTALGRAM_LAST_SEEN_KEY, map, 'Portalgram per-staff last seen timestamp').catch(() => {});
  }
}

export function isCloudinaryConfigured() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
  );
}

function sha1Hex(str) {
  return crypto.createHash('sha1').update(str).digest('hex');
}

export async function readMomentsPosts() {
  if (isSupabaseConfigured) {
    try {
      const val = await cloudDb.getSetting(APP_SETTINGS_KEYS.TEAM_MOMENTS_POSTS);
      if (Array.isArray(val)) return val;
    } catch {}
  }
  const local = getSetting(APP_SETTINGS_KEYS.TEAM_MOMENTS_POSTS);
  return Array.isArray(local) ? local : [];
}

export async function writeMomentsPosts(posts) {
  const clean = Array.isArray(posts) ? posts : [];
  try {
    setSetting(APP_SETTINGS_KEYS.TEAM_MOMENTS_POSTS, clean);
  } catch {}
  if (isSupabaseConfigured) {
    await cloudDb.saveSetting(
      APP_SETTINGS_KEYS.TEAM_MOMENTS_POSTS,
      clean,
      'Staff Team Moments social feed posts (15-day retention)'
    );
  }
  return clean;
}

export async function uploadMomentPhoto(base64DataUrl, staffId) {
  if (!base64DataUrl || typeof base64DataUrl !== 'string') return null;

  // Option B (Primary): Cloudinary Free Tier (0 Supabase egress!)
  if (isCloudinaryConfigured()) {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;
    const timestamp = Math.floor(Date.now() / 1000);
    const folder = 'staff_portal_team_moments';
    const publicId = `m_${String(staffId || 'staff').replace(/[^a-zA-Z0-9_-]/g, '')}_${Date.now()}`;
    const sigStr = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
    const signature = sha1Hex(sigStr);

    const form = new URLSearchParams();
    form.append('file', base64DataUrl);
    form.append('api_key', apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    form.append('public_id', publicId);
    form.append('signature', signature);

    const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`, {
      method: 'POST',
      body: form
    });
    const data = await res.json();
    if (!res.ok || !data?.secure_url) {
      throw new Error(data?.error?.message || 'Gagal mengunggah foto ke Cloudinary');
    }
    return {
      url: data.secure_url,
      publicId: data.public_id,
      provider: 'cloudinary'
    };
  }

  // Fallback: Supabase Storage with 1-year browser cacheControl
  const match = base64DataUrl.match(/^data:image\/(\w+);base64,(.+)$/);
  const ext = match ? (match[1] === 'jpeg' ? 'jpg' : match[1]) : 'webp';
  const rawBase64 = match ? match[2] : base64DataUrl;
  const buf = Buffer.from(rawBase64, 'base64');

  if (isSupabaseConfigured && supabase) {
    const fileName = `team-moments/${String(staffId || 'staff').replace(/[^a-zA-Z0-9_-]/g, '')}_${Date.now()}.${ext}`;
    const contentType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    const { error } = await supabase.storage
      .from('attendance-photos')
      .upload(fileName, buf, {
        contentType,
        cacheControl: '31536000',
        upsert: false
      });
    if (!error) {
      const { data: pub } = supabase.storage.from('attendance-photos').getPublicUrl(fileName);
      if (pub?.publicUrl) {
        return {
          url: pub.publicUrl,
          storagePath: fileName,
          provider: 'supabase'
        };
      }
    }
  }

  // Local disk fallback
  const momentsDir = path.join(uploadsDir, 'moments');
  if (!fs.existsSync(momentsDir)) fs.mkdirSync(momentsDir, { recursive: true });
  const localFile = `${String(staffId || 'staff').replace(/[^a-zA-Z0-9_-]/g, '')}_${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(momentsDir, localFile), buf);
  return {
    url: `/uploads/moments/${localFile}`,
    storagePath: localFile,
    provider: 'local'
  };
}

export async function resolveMomentPhotoUrl(item) {
  if (!item?.photo_url) return item;
  if (item.photo_provider === 'supabase' && item.photo_storage_path && isSupabaseConfigured && supabase) {
    try {
      const { data } = await supabase.storage
        .from('attendance-photos')
        .createSignedUrl(item.photo_storage_path, 3600);
      if (data?.signedUrl) {
        return { ...item, photo_url: data.signedUrl };
      }
    } catch {}
  }
  return item;
}

export async function deleteMomentPhoto(post) {
  if (!post?.photo_url) return;
  try {
    if (post.photo_provider === 'cloudinary' && post.photo_public_id && isCloudinaryConfigured()) {
      const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
      const apiKey = process.env.CLOUDINARY_API_KEY;
      const apiSecret = process.env.CLOUDINARY_API_SECRET;
      const timestamp = Math.floor(Date.now() / 1000);
      const sigStr = `public_id=${post.photo_public_id}&timestamp=${timestamp}${apiSecret}`;
      const signature = sha1Hex(sigStr);

      const form = new URLSearchParams();
      form.append('public_id', post.photo_public_id);
      form.append('api_key', apiKey);
      form.append('timestamp', String(timestamp));
      form.append('signature', signature);

      await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/destroy`, {
        method: 'POST',
        body: form
      }).catch(() => {});
      return;
    }

    if (post.photo_provider === 'supabase' && post.photo_storage_path && isSupabaseConfigured && supabase) {
      await supabase.storage.from('attendance-photos').remove([post.photo_storage_path]).catch(() => {});
      return;
    }

    if (post.photo_provider === 'local' && post.photo_storage_path) {
      const fp = path.join(uploadsDir, 'moments', post.photo_storage_path);
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    }
  } catch (err) {
    console.warn('deleteMomentPhoto note:', err.message);
  }
}

export async function pruneExpiredMoments(posts = null) {
  const list = Array.isArray(posts) ? posts : await readMomentsPosts();
  const cutoffMs = Date.now() - MOMENTS_RETENTION_MS;
  const active = [];
  const expired = [];

  for (const p of list) {
    const ts = new Date(p.created_at || 0).getTime();
    if (!Number.isNaN(ts) && ts >= cutoffMs) {
      active.push(p);
    } else {
      expired.push(p);
    }
  }

  if (expired.length > 0) {
    for (const ex of expired) {
      await deleteMomentPhoto(ex);
    }
    await writeMomentsPosts(active);
  }

  return { active, removedCount: expired.length };
}

export function countStaffPhotoPostsToday(posts = [], staffIds = [], stories = []) {
  const idSet = new Set((staffIds || []).filter(Boolean).map(String));
  const todayYMD = getWitaDateYMD(new Date());
  let count = 0;
  for (const p of [...(posts || []), ...(stories || [])]) {
    if (!p.photo_url) continue;
    const pYmd = getWitaDateYMD(new Date(p.created_at || 0));
    if (pYmd !== todayYMD) continue;
    const pIds = [p.author_id, p.author_uuid, p.author_legacy_code].filter(Boolean).map(String);
    if (pIds.some((id) => idSet.has(id))) count += 1;
  }
  return count;
}

export async function readMomentsStories() {
  if (isSupabaseConfigured) {
    try {
      const val = await cloudDb.getSetting(APP_SETTINGS_KEYS.TEAM_MOMENTS_STORIES);
      if (Array.isArray(val)) return val;
    } catch {}
  }
  const local = getSetting(APP_SETTINGS_KEYS.TEAM_MOMENTS_STORIES);
  return Array.isArray(local) ? local : [];
}

export async function writeMomentsStories(stories) {
  const clean = Array.isArray(stories) ? stories : [];
  try {
    setSetting(APP_SETTINGS_KEYS.TEAM_MOMENTS_STORIES, clean);
  } catch {}
  if (isSupabaseConfigured) {
    await cloudDb.saveSetting(
      APP_SETTINGS_KEYS.TEAM_MOMENTS_STORIES,
      clean,
      'Staff Team Moments 24-hour stories'
    );
  }
  return clean;
}

export async function pruneExpiredStories(stories = null) {
  const list = Array.isArray(stories) ? stories : await readMomentsStories();
  const cutoffMs = Date.now() - MOMENTS_STORY_TTL_MS;
  const active = [];
  const expired = [];

  for (const s of list) {
    const ts = new Date(s.created_at || 0).getTime();
    if (!Number.isNaN(ts) && ts >= cutoffMs) {
      active.push(s);
    } else {
      expired.push(s);
    }
  }

  if (expired.length > 0) {
    for (const ex of expired) {
      await deleteMomentPhoto(ex);
    }
    await writeMomentsStories(active);
  }

  return { active, removedCount: expired.length };
}
