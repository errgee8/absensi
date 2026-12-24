const API_BASE = '/api';

export const RESTROOM_LOCATIONS = [
  {
    id: 'lc-men',
    name: 'Men Toilet LC',
    building: 'LuckyCat Billiard',
    floor: 'Ground',
    gender: 'male',
    qr_token: 'QR-LC-MEN'
  },
  {
    id: 'lc-women',
    name: 'Woman Toilet LC',
    building: 'LuckyCat Billiard',
    floor: 'Ground',
    gender: 'female',
    qr_token: 'QR-LC-WOMEN'
  },
  {
    id: 'lc-lt3-men',
    name: 'Men Toilet LC Lt. 3',
    building: 'LuckyCat Billiard',
    floor: 'Lantai 3',
    gender: 'male',
    qr_token: 'QR-LC-LT3-MEN'
  },
  {
    id: 'lc-lt3-women',
    name: 'Woman Toilet LC Lt. 3',
    building: 'LuckyCat Billiard',
    floor: 'Lantai 3',
    gender: 'female',
    qr_token: 'QR-LC-LT3-WOMEN'
  },
  {
    id: 'jp-men',
    name: 'Men Toilet JP',
    building: 'JPE KTV',
    floor: 'Main',
    gender: 'male',
    qr_token: 'QR-JP-MEN'
  },
  {
    id: 'jp-women',
    name: 'Woman Toilet JP',
    building: 'JPE KTV',
    floor: 'Main',
    gender: 'female',
    qr_token: 'QR-JP-WOMEN'
  }
];

export const ROUTINE_TASKS = [
  { id: 'task-lantai-kering', title: 'LANTAI KERING', applicable_gender: 'all' },
  { id: 'task-wastafel-kering', title: 'WASTAFEL KERING', applicable_gender: 'all' },
  { id: 'task-kaca-bersih', title: 'KACA BERSIH', applicable_gender: 'all' },
  { id: 'task-tissue-roll-terisi', title: 'TISSUE ROLL TERISI', applicable_gender: 'all' },
  { id: 'task-tissue-tangan-terisi', title: 'TISSUE TANGAN TERISI', applicable_gender: 'all' },
  { id: 'task-sabun-tangan-terisi', title: 'SABUN TANGAN TERISI DAN BOTOL BERSIH', applicable_gender: 'all' },
  { id: 'task-urinoir-bersih', title: 'URINOIR BERSIH', applicable_gender: 'male' },
  { id: 'task-es-batu-urinoir', title: 'ES BATU DI URINOIR', applicable_gender: 'male', applicable_building: 'LuckyCat' },
  { id: 'task-toilet-bersih', title: 'TOILET BERSIH', applicable_gender: 'all' },
  { id: 'task-sampah-kosong', title: 'SAMPAH KOSONG', applicable_gender: 'all' },
  { id: 'task-ruangan-harum', title: 'RUANGAN HARUM', applicable_gender: 'all' }
];

export function getApplicableToiletTasks(location) {
  return ROUTINE_TASKS.filter((t) => {
    const genderOk = t.applicable_gender === 'all' || t.applicable_gender === location?.gender;
    if (!genderOk) return false;
    if (t.applicable_building) {
      const b = String(location?.building || '').toLowerCase();
      const id = String(location?.id || '').toLowerCase();
      return b.includes(t.applicable_building.toLowerCase()) || id.startsWith('lc-');
    }
    return true;
  });
}

export async function getRecentToiletInspections(limit = 25) {
  try {
    const res = await fetch(`${API_BASE}/toilet/inspections?limit=${encodeURIComponent(limit)}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
    return Array.isArray(json.inspections) ? json.inspections : [];
  } catch (err) {
    console.warn('Failed to fetch toilet inspections:', err);
    return [];
  }
}

export async function getToiletLocations() {
  try {
    const inspections = await getRecentToiletInspections(50);
    const latestByLocation = new Map();
    for (const ins of inspections) {
      if (ins?.location_id && !latestByLocation.has(ins.location_id)) {
        latestByLocation.set(ins.location_id, ins);
      }
    }
    return RESTROOM_LOCATIONS.map((loc) => {
      const last = latestByLocation.get(loc.id);
      if (!last) return loc;
      return {
        ...loc,
        last_inspected_at: last.created_at || null,
        last_inspected_by: last.staff_name || null,
        last_status: last.overall_status === 'fail' ? 'needs_attention' : 'clean'
      };
    });
  } catch (err) {
    console.warn('Failed to enrich toilet locations, fallback to defaults:', err);
    return RESTROOM_LOCATIONS;
  }
}

export async function uploadToiletPhoto(base64Data, qrToken = 'QR') {
  if (!base64Data) return null;
  if (typeof base64Data === 'string' && (base64Data.startsWith('http://') || base64Data.startsWith('https://'))) {
    return base64Data;
  }
  if (!base64Data.startsWith('data:image')) return null;
  try {
    const res = await fetch(`${API_BASE}/toilet/upload-photo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64Data, qrToken })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.warn('Toilet photo upload error:', json?.error || res.status);
      return null;
    }
    return json?.url || null;
  } catch (e) {
    console.warn('Upload error:', e);
    return null;
  }
}

export async function submitRestroomInspection({
  location,
  staff,
  taskStatuses,
  taskPhotos = {},
  photoBase64,
  notes = ''
}) {
  const timestamp = new Date().toISOString();
  let uploadedPhotoUrl = null;

  if (photoBase64) {
    uploadedPhotoUrl = await uploadToiletPhoto(photoBase64, location.qr_token);
  }

  const applicableTasks = getApplicableToiletTasks(location);
  const uploadedTaskUrls = new Array(applicableTasks.length).fill(null);

  const concurrency = 4;
  for (let i = 0; i < applicableTasks.length; i += concurrency) {
    const batch = applicableTasks.slice(i, i + concurrency);
    const urls = await Promise.all(
      batch.map(async (t) => {
        const b64 = taskPhotos?.[t.id];
        if (!b64) return t.photo_url || null;
        return await uploadToiletPhoto(b64, `${location.qr_token}_${t.id}`);
      })
    );
    urls.forEach((url, offset) => {
      uploadedTaskUrls[i + offset] = url;
    });
  }

  const taskResults = applicableTasks.map((t, idx) => ({
    taskId: t.id,
    taskTitle: t.title,
    status: taskStatuses[t.id] || 'pass',
    isAdhoc: false,
    priority: 'normal',
    photo_url: uploadedTaskUrls[idx] || null
  }));

  if (!uploadedPhotoUrl) {
    uploadedPhotoUrl = taskResults.find((t) => t.photo_url)?.photo_url || null;
  }

  const allPassed = taskResults.every((t) => t.status === 'pass');
  const overallStatus = allPassed ? 'pass' : 'fail';
  const inspectionId = `ins-${Date.now()}`;
  const resolvedStaffId = staff?.id || staff?.legacy_code || staff?.uuid || null;

  const payload = {
    id: inspectionId,
    location_id: location.id,
    qr_token: location.qr_token,
    staff_id: resolvedStaffId,
    staff_name: staff.name,
    overall_status: overallStatus,
    photo_url: uploadedPhotoUrl,
    notes: notes || '',
    task_results: taskResults,
    upload_attempts: 1,
    telegram_notified: false,
    created_at: timestamp
  };

  const res = await fetch(`${API_BASE}/toilet/inspections`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || `Gagal menyimpan inspeksi toilet (HTTP ${res.status})`);
  }

  return { success: true, inspection: json.inspection, photoUrl: uploadedPhotoUrl };
}
