export const SVG_W = 1320;
export const SVG_H = 720;

export const STATION_COLORS = [
  '#D4AF37',
  '#38BDF8',
  '#22C55E',
  '#F97316',
  '#EF4444',
  '#A855F7',
  '#EC4899',
  '#14B8A6'
];

export const STATION_NOTE_PRESETS = [
  'RUNNER',
  'HOST',
  'GREETER',
  'SUPPORT',
  'COVER VIP',
  'STANDBY'
];

export const LT3_NODES = [
  { id: 'table_12', label: 'Table 12', kind: 'TABLE', x: 82, y: 108, w: 62, h: 120 },
  { id: 'table_11', label: 'Table 11', kind: 'TABLE', x: 162, y: 108, w: 62, h: 120 },
  { id: 'table_10', label: 'Table 10', kind: 'TABLE', x: 242, y: 108, w: 62, h: 120 },
  { id: 'table_9', label: 'Table 9', kind: 'TABLE', x: 322, y: 108, w: 62, h: 120 },
  { id: 'table_8', label: 'Table 8', kind: 'TABLE', x: 402, y: 108, w: 62, h: 120 },
  { id: 'table_7', label: 'Table 7', kind: 'TABLE', x: 482, y: 108, w: 62, h: 120 },
  { id: 'lounge_atas', label: 'Lounge Atas', shortLabel: 'LOUNGE', kind: 'AREA', x: 566, y: 96, w: 134, h: 166 },
  { id: 'table_6', label: 'Table 6', kind: 'TABLE', x: 722, y: 108, w: 62, h: 120 },
  { id: 'table_5', label: 'Table 5', kind: 'TABLE', x: 802, y: 108, w: 62, h: 120 },
  { id: 'table_3', label: 'Table 3', kind: 'TABLE', x: 882, y: 108, w: 62, h: 120 },
  { id: 'table_2', label: 'Table 2', kind: 'TABLE', x: 962, y: 108, w: 62, h: 120 },
  { id: 'table_1', label: 'Table 1', kind: 'TABLE', x: 1042, y: 108, w: 62, h: 120 },
  { id: 'vip_1', label: 'VIP 1', kind: 'ROOM', x: 1122, y: 84, w: 66, h: 168 },
  { id: 'vip_2', label: 'VIP 2', kind: 'ROOM', x: 1194, y: 84, w: 64, h: 168 },
  { id: 'table_16', label: 'Table 16', kind: 'TABLE', x: 96, y: 452, w: 120, h: 62 },
  { id: 'table_15', label: 'Table 15', kind: 'TABLE', x: 240, y: 452, w: 120, h: 62 },
  { id: 'table_13', label: 'Table 13', kind: 'TABLE', x: 384, y: 452, w: 120, h: 62 },
  { id: 'stage', label: 'Stage', shortLabel: 'STAGE', kind: 'AREA', x: 534, y: 450, w: 192, h: 80 },
  { id: 'lounge_bawah', label: 'Lounge Bawah', shortLabel: 'LOUNGE', kind: 'AREA', x: 816, y: 404, w: 146, h: 72 },
  { id: 'bar', label: 'Bar', shortLabel: 'BAR', kind: 'AREA', x: 794, y: 500, w: 192, h: 58 },
  { id: 'kasir', label: 'Kasir', shortLabel: 'KASIR', kind: 'AREA', x: 984, y: 312, w: 118, h: 54 },
  { id: 'mahjong', label: 'Mahjong', shortLabel: 'MAHJONG', kind: 'ROOM', x: 1178, y: 342, w: 78, h: 142 }
];

export const LT3_DEFAULT_STATIONS = [
  { id: 'st_1', name: 'STATION 1', color: '#D4AF37', x: 270, y: 342, staffName: '', staffId: null, targets: ['table_10', 'table_11', 'table_12', 'table_15', 'table_16'] },
  { id: 'st_2', name: 'STATION 2', color: '#38BDF8', x: 495, y: 342, staffName: '', staffId: null, targets: ['table_7', 'table_8', 'table_9', 'table_13', 'lounge_atas'] },
  { id: 'st_3', name: 'STATION 3', color: '#22C55E', x: 705, y: 376, staffName: '', staffId: null, targets: ['table_6', 'stage', 'lounge_bawah', 'bar'] },
  { id: 'st_4', name: 'STATION 4', color: '#F97316', x: 940, y: 332, staffName: '', staffId: null, targets: ['table_1', 'table_2', 'table_3', 'table_5', 'kasir'] },
  { id: 'st_5', name: 'STATION 5', color: '#EF4444', x: 1114, y: 448, staffName: '', staffId: null, targets: ['vip_1', 'vip_2', 'mahjong'] },
  { id: 'st_6', name: 'STATION 6', color: '#A855F7', x: 620, y: 320, staffName: '', staffId: null, targets: ['lounge_atas', 'lounge_bawah', 'stage'] }
];

export const LT1_NODES = [
  { id: 'table_12', label: 'Table 12', kind: 'TABLE', x: 404, y: 100, w: 120, h: 54 },
  { id: 'table_11', label: 'Table 11', kind: 'TABLE', x: 404, y: 174, w: 120, h: 54 },
  { id: 'table_10', label: 'Table 10', kind: 'TABLE', x: 404, y: 248, w: 120, h: 54 },
  { id: 'table_9', label: 'Table 9', kind: 'TABLE', x: 716, y: 100, w: 120, h: 54 },
  { id: 'table_8', label: 'Table 8', kind: 'TABLE', x: 716, y: 174, w: 120, h: 54 },
  { id: 'table_7', label: 'Table 7', kind: 'TABLE', x: 716, y: 248, w: 120, h: 54 },
  { id: 'bar', label: 'Bar', shortLabel: 'BAR', kind: 'AREA', x: 912, y: 186, w: 64, h: 122 },
  { id: 'vip_2', label: 'VIP 2', kind: 'ROOM', x: 108, y: 280, w: 152, h: 116 },
  { id: 'vip_1', label: 'VIP 1', kind: 'ROOM', x: 108, y: 406, w: 152, h: 124 },
  { id: 'lounge', label: 'Lounge', shortLabel: 'LOUNGE', kind: 'AREA', x: 108, y: 560, w: 142, h: 76 },
  { id: 'table_1', label: 'Table 1', kind: 'TABLE', x: 318, y: 378, w: 64, h: 112 },
  { id: 'table_2', label: 'Table 2', kind: 'TABLE', x: 444, y: 378, w: 64, h: 112 },
  { id: 'table_3', label: 'Table 3', kind: 'TABLE', x: 570, y: 378, w: 64, h: 112 },
  { id: 'table_5', label: 'Table 5', kind: 'TABLE', x: 696, y: 378, w: 64, h: 112 },
  { id: 'table_6', label: 'Table 6', kind: 'TABLE', x: 822, y: 378, w: 64, h: 112 },
  { id: 'kasir', label: 'Kasir', shortLabel: 'KASIR', kind: 'AREA', x: 310, y: 508, w: 222, h: 48 },
  { id: 'waiting_area', label: 'Waiting Area', shortLabel: 'WAITING AREA', kind: 'AREA', x: 726, y: 518, w: 262, h: 118 },
  { id: 'emergency_exit', label: 'Emergency Exit', shortLabel: 'EMERGENCY EXIT', kind: 'AREA', x: 1018, y: 326, w: 194, h: 86 },
  { id: 'vip_3', label: 'VIP 3', kind: 'ROOM', x: 1018, y: 422, w: 194, h: 214 }
];

export const LT1_DEFAULT_STATIONS = [
  { id: 'st_1', name: 'STATION 1', color: '#D4AF37', x: 620, y: 204, staffName: '', staffId: null, targets: ['table_7', 'table_8', 'table_9', 'table_10', 'table_11', 'table_12', 'bar'] },
  { id: 'st_2', name: 'STATION 2', color: '#38BDF8', x: 350, y: 324, staffName: '', staffId: null, targets: ['vip_1', 'vip_2', 'table_1', 'table_2', 'table_3'] },
  { id: 'st_3', name: 'STATION 3', color: '#22C55E', x: 728, y: 494, staffName: '', staffId: null, targets: ['table_3', 'table_5', 'table_6', 'kasir', 'waiting_area', 'vip_3', 'emergency_exit'] }
];

export const FLOOR_CONFIGS = {
  lt1: {
    key: 'lt1',
    label: 'Lt. 1',
    headerTitle: 'Denah & Map Floor — Lt. 1 LuckyCat Billiard',
    svgTitle: 'LT. 1 - STATION & AREA PLAN',
    nodes: LT1_NODES,
    defaultStations: LT1_DEFAULT_STATIONS
  },
  lt3: {
    key: 'lt3',
    label: 'Lt. 3',
    headerTitle: 'Denah & Map Floor — Lt. 3 LuckyCat Billiard',
    svgTitle: 'LT. 3 - STATION & AREA PLAN',
    nodes: LT3_NODES,
    defaultStations: LT3_DEFAULT_STATIONS
  }
};

export function getEdgePoint(sx, sy, node) {
  const dx = node.cx - sx;
  const dy = node.cy - sy;
  const len = Math.hypot(dx, dy) || 1;
  const padX = node.w / 2 + 6;
  const padY = node.h / 2 + 6;
  const tx = Math.abs(dx) > 0.001 ? padX / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 0.001 ? padY / Math.abs(dy) : Infinity;
  const t = Math.min(tx, ty, 1);
  const endX = node.cx - dx * t;
  const endY = node.cy - dy * t;
  const startOffset = Math.min(24, len * 0.25);
  const startX = sx + (dx / len) * startOffset;
  const startY = sy + (dy / len) * startOffset;
  return { startX, startY, endX, endY };
}

export function normalizeFloorKey(floorStr) {
  const s = String(floorStr || '').toLowerCase();
  if (s.includes('1') || s === 'lt1') return 'lt1';
  return 'lt3';
}

export function normalizeShiftBucket(shiftLabel) {
  const s = String(shiftLabel || '').toLowerCase();
  if (s.includes('2') || s.includes('night') || s.includes('malam') || s.includes('18:') || s.includes('19:') || s.includes('close')) {
    return 'night';
  }
  return 'morning';
}

export function shiftYMD(ymd, deltaDays) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function getWeekDatesFromYMD(ymd) {
  const d = new Date(`${ymd}T00:00:00Z`);
  const day = d.getUTCDay();
  const diff = (day === 0 ? -6 : 1) - day;
  d.setUTCDate(d.getUTCDate() + diff);
  const labels = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
  const out = [];
  for (let i = 0; i < 7; i += 1) {
    const cur = new Date(d);
    cur.setUTCDate(d.getUTCDate() + i);
    const iso = cur.toISOString().slice(0, 10);
    out.push({ date: iso, dayName: labels[i], dayNum: iso.slice(8, 10) });
  }
  return out;
}

export function getNodeLabelsText(floorKey, targetIds = []) {
  const cfg = FLOOR_CONFIGS[floorKey] || FLOOR_CONFIGS.lt3;
  const labels = (Array.isArray(targetIds) ? targetIds : [])
    .map((tid) => cfg.nodes.find((n) => n.id === tid)?.label || tid)
    .filter(Boolean);
  return labels.join(', ');
}

export function computeAdaptiveStations(templateStations, desiredCount, existingStations = null, defaultPresets = null) {
  const count = Math.max(1, Number(desiredCount) || 1);
  const presetMatch = defaultPresets && Array.isArray(defaultPresets[String(count)]) && defaultPresets[String(count)].length > 0
    ? defaultPresets[String(count)]
    : null;
  const base = presetMatch || (Array.isArray(templateStations) && templateStations.length > 0 ? templateStations : []);
  const finalCount = presetMatch ? presetMatch.length : count;
  const result = [];
  for (let i = 0; i < finalCount; i += 1) {
    const existing = Array.isArray(existingStations) ? existingStations[i] : null;
    const tpl = base[i];
    if (presetMatch && tpl) {
      result.push({
        ...tpl,
        id: tpl.id || `st_${i + 1}`,
        name: tpl.name || `STATION ${i + 1}`,
        note: tpl.note || '',
        color: tpl.color || STATION_COLORS[i % STATION_COLORS.length],
        targets: Array.isArray(tpl.targets) ? [...tpl.targets] : [],
        staffName: existing?.staffName || '',
        staffId: existing?.staffId ?? null
      });
    } else if (existing) {
      result.push({
        ...existing,
        id: existing.id || tpl?.id || `st_${i + 1}`,
        name: existing.name || tpl?.name || `STATION ${i + 1}`,
        note: existing.note ?? tpl?.note ?? '',
        color: existing.color || tpl?.color || STATION_COLORS[i % STATION_COLORS.length],
        x: typeof existing.x === 'number' ? existing.x : (tpl?.x ?? (240 + (i % 4) * 240)),
        y: typeof existing.y === 'number' ? existing.y : (tpl?.y ?? (320 + Math.floor(i / 4) * 90)),
        targets: Array.isArray(existing.targets) ? existing.targets : (Array.isArray(tpl?.targets) ? [...tpl.targets] : []),
        staffName: existing.staffName || '',
        staffId: existing.staffId ?? null
      });
    } else if (tpl) {
      result.push({
        ...tpl,
        id: tpl.id || `st_${i + 1}`,
        name: tpl.name || `STATION ${i + 1}`,
        color: tpl.color || STATION_COLORS[i % STATION_COLORS.length],
        targets: Array.isArray(tpl.targets) ? [...tpl.targets] : [],
        staffName: '',
        staffId: null
      });
    } else {
      result.push({
        id: `st_${i + 1}`,
        name: `STATION ${i + 1}`,
        color: STATION_COLORS[i % STATION_COLORS.length],
        x: 240 + (i % 4) * 240,
        y: 340 + Math.floor(i / 4) * 85,
        targets: [],
        staffName: '',
        staffId: null
      });
    }
  }
  return result;
}
