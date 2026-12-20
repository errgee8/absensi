import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Map as MapIcon, Save, RotateCcw, Plus, Trash2, Move, MousePointerClick, Check, Users } from 'lucide-react';
import { getFloorPlan, saveFloorPlan } from '../../utils/api';
import { showToast } from '../Common/Toast';

const SVG_W = 1200;
const SVG_H = 620;

const LT3_NODES = [
  // Top-left vertical billiard tables
  { id: 'table_12', label: 'Table 12', kind: 'TABLE', x: 74, y: 105, w: 56, h: 108 },
  { id: 'table_11', label: 'Table 11', kind: 'TABLE', x: 146, y: 105, w: 56, h: 108 },
  { id: 'table_10', label: 'Table 10', kind: 'TABLE', x: 218, y: 105, w: 56, h: 108 },
  { id: 'table_9', label: 'Table 9', kind: 'TABLE', x: 290, y: 105, w: 56, h: 108 },
  { id: 'table_8', label: 'Table 8', kind: 'TABLE', x: 362, y: 105, w: 56, h: 108 },
  { id: 'table_7', label: 'Table 7', kind: 'TABLE', x: 434, y: 105, w: 56, h: 108 },

  // Center-top Lounge
  { id: 'lounge_atas', label: 'Lounge Atas', shortLabel: 'LOUNGE', kind: 'AREA', x: 512, y: 92, w: 120, h: 148 },

  // Top-right vertical billiard tables
  { id: 'table_6', label: 'Table 6', kind: 'TABLE', x: 656, y: 105, w: 56, h: 108 },
  { id: 'table_5', label: 'Table 5', kind: 'TABLE', x: 728, y: 105, w: 56, h: 108 },
  { id: 'table_3', label: 'Table 3', kind: 'TABLE', x: 800, y: 105, w: 56, h: 108 },
  { id: 'table_2', label: 'Table 2', kind: 'TABLE', x: 872, y: 105, w: 56, h: 108 },
  { id: 'table_1', label: 'Table 1', kind: 'TABLE', x: 944, y: 105, w: 56, h: 108 },

  // VIP Rooms (Top-Right)
  { id: 'vip_1', label: 'VIP 1', kind: 'ROOM', x: 1020, y: 78, w: 68, h: 148 },
  { id: 'vip_2', label: 'VIP 2', kind: 'ROOM', x: 1094, y: 78, w: 68, h: 148 },

  // Bottom-left horizontal billiard tables
  { id: 'table_16', label: 'Table 16', kind: 'TABLE', x: 96, y: 392, w: 108, h: 56 },
  { id: 'table_15', label: 'Table 15', kind: 'TABLE', x: 222, y: 392, w: 108, h: 56 },
  { id: 'table_13', label: 'Table 13', kind: 'TABLE', x: 348, y: 392, w: 108, h: 56 },

  // Stage, Lounge Bawah, Bar, Kasir, Mahjong
  { id: 'stage', label: 'Stage', shortLabel: 'STAGE', kind: 'AREA', x: 482, y: 388, w: 172, h: 74 },
  { id: 'lounge_bawah', label: 'Lounge Bawah', shortLabel: 'LOUNGE', kind: 'AREA', x: 748, y: 356, w: 132, h: 66 },
  { id: 'bar', label: 'Bar', shortLabel: 'BAR', kind: 'AREA', x: 730, y: 444, w: 172, h: 54 },
  { id: 'kasir', label: 'Kasir', shortLabel: 'KASIR', kind: 'AREA', x: 896, y: 278, w: 106, h: 48 },
  { id: 'mahjong', label: 'Mahjong', shortLabel: 'MAHJONG', kind: 'ROOM', x: 1088, y: 298, w: 74, h: 122 }
];

const LT3_DEFAULT_STATIONS = [
  { id: 'st_1', name: 'STATION 1', color: '#D4AF37', x: 245, y: 295, staffName: '', targets: ['table_10', 'table_11', 'table_12', 'table_15', 'table_16'] },
  { id: 'st_2', name: 'STATION 2', color: '#38BDF8', x: 455, y: 295, staffName: '', targets: ['table_7', 'table_8', 'table_9', 'table_13', 'lounge_atas'] },
  { id: 'st_3', name: 'STATION 3', color: '#22C55E', x: 645, y: 325, staffName: '', targets: ['table_6', 'stage', 'lounge_bawah', 'bar'] },
  { id: 'st_4', name: 'STATION 4', color: '#F97316', x: 865, y: 295, staffName: '', targets: ['table_1', 'table_2', 'table_3', 'table_5', 'kasir'] },
  { id: 'st_5', name: 'STATION 5', color: '#EF4444', x: 1018, y: 382, staffName: '', targets: ['vip_1', 'vip_2', 'mahjong'] }
];

const LT1_NODES = [
  // Top-center horizontal billiard tables (2 columns of 3)
  { id: 'table_12', label: 'Table 12', kind: 'TABLE', x: 384, y: 98, w: 106, h: 48 },
  { id: 'table_11', label: 'Table 11', kind: 'TABLE', x: 384, y: 162, w: 106, h: 48 },
  { id: 'table_10', label: 'Table 10', kind: 'TABLE', x: 384, y: 226, w: 106, h: 48 },
  { id: 'table_9', label: 'Table 9', kind: 'TABLE', x: 644, y: 98, w: 106, h: 48 },
  { id: 'table_8', label: 'Table 8', kind: 'TABLE', x: 644, y: 162, w: 106, h: 48 },
  { id: 'table_7', label: 'Table 7', kind: 'TABLE', x: 644, y: 226, w: 106, h: 48 },

  // Top-right Bar
  { id: 'bar', label: 'Bar', shortLabel: 'BAR', kind: 'AREA', x: 818, y: 172, w: 54, h: 102 },

  // Left Wing VIP Rooms & Bottom-Left Lounge
  { id: 'vip_2', label: 'VIP 2', kind: 'ROOM', x: 118, y: 256, w: 136, h: 98 },
  { id: 'vip_1', label: 'VIP 1', kind: 'ROOM', x: 118, y: 364, w: 136, h: 106 },
  { id: 'lounge', label: 'Lounge', shortLabel: 'LOUNGE', kind: 'AREA', x: 118, y: 496, w: 122, h: 60 },

  // Middle row vertical billiard tables (1, 2, 3, 5, 6)
  { id: 'table_1', label: 'Table 1', kind: 'TABLE', x: 304, y: 330, w: 56, h: 98 },
  { id: 'table_2', label: 'Table 2', kind: 'TABLE', x: 412, y: 330, w: 56, h: 98 },
  { id: 'table_3', label: 'Table 3', kind: 'TABLE', x: 520, y: 330, w: 56, h: 98 },
  { id: 'table_5', label: 'Table 5', kind: 'TABLE', x: 628, y: 330, w: 56, h: 98 },
  { id: 'table_6', label: 'Table 6', kind: 'TABLE', x: 736, y: 330, w: 56, h: 98 },

  // Lower-center Kasir, Waiting Area, Emergency Exit & VIP 3
  { id: 'kasir', label: 'Kasir', shortLabel: 'KASIR', kind: 'AREA', x: 298, y: 446, w: 196, h: 42 },
  { id: 'waiting_area', label: 'Waiting Area', shortLabel: 'WAITING AREA', kind: 'AREA', x: 660, y: 452, w: 224, h: 104 },
  { id: 'emergency_exit', label: 'Emergency Exit', shortLabel: 'EMERGENCY EXIT', kind: 'AREA', x: 912, y: 296, w: 168, h: 72 },
  { id: 'vip_3', label: 'VIP 3', kind: 'ROOM', x: 912, y: 378, w: 168, h: 178 }
];

const LT1_DEFAULT_STATIONS = [
  { id: 'st_1', name: 'STATION 1', color: '#D4AF37', x: 567, y: 190, staffName: '', targets: ['table_7', 'table_8', 'table_9', 'table_10', 'table_11', 'table_12', 'bar'] },
  { id: 'st_2', name: 'STATION 2', color: '#38BDF8', x: 326, y: 292, staffName: '', targets: ['vip_1', 'vip_2', 'table_1', 'table_2', 'table_3'] },
  { id: 'st_3', name: 'STATION 3', color: '#22C55E', x: 660, y: 432, staffName: '', targets: ['table_3', 'table_5', 'table_6', 'kasir', 'waiting_area', 'vip_3', 'emergency_exit'] }
];

const FLOOR_CONFIGS = {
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

const STATION_COLORS = ['#D4AF37', '#38BDF8', '#22C55E', '#F97316', '#EF4444', '#A855F7', '#EC4899', '#14B8A6'];

function getEdgePoint(sx, sy, node) {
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

export default function FloorPlanTab({ adminAuth, staffList = [], isReadOnly = false }) {
  const svgRef = useRef(null);
  const dragRef = useRef(null);
  const [activeFloor, setActiveFloor] = useState('lt3');
  const floorConfig = FLOOR_CONFIGS[activeFloor] || FLOOR_CONFIGS.lt3;
  const FLOOR_NODES = floorConfig.nodes;
  const NODE_BY_ID = useMemo(
    () => new Map(FLOOR_NODES.map((n) => [n.id, { ...n, cx: n.x + n.w / 2, cy: n.y + n.h / 2 }])),
    [FLOOR_NODES]
  );

  const [stations, setStations] = useState(floorConfig.defaultStations);
  const [selectedStationId, setSelectedStationId] = useState(floorConfig.defaultStations[0].id);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [meta, setMeta] = useState({ updatedAt: null, updatedBy: null });

  const lcStaff = useMemo(
    () =>
      (staffList || [])
        .filter((s) => s.is_active !== 0 && !String(s.venue || '').toLowerCase().includes('jp'))
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))),
    [staffList]
  );

  useEffect(() => {
    let mounted = true;
    const cfg = FLOOR_CONFIGS[activeFloor] || FLOOR_CONFIGS.lt3;
    setLoading(true);
    setDirty(false);
    setStations(cfg.defaultStations);
    setSelectedStationId(cfg.defaultStations[0].id);
    setMeta({ updatedAt: null, updatedBy: null });
    getFloorPlan(activeFloor)
      .then((fp) => {
        if (!mounted || !fp) return;
        if (Array.isArray(fp.stations) && fp.stations.length > 0) {
          setStations(fp.stations);
          setSelectedStationId(fp.stations[0].id);
        }
        setMeta({ updatedAt: fp.updatedAt || null, updatedBy: fp.updatedBy || null });
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [activeFloor]);

  const handleSwitchFloor = (nextFloor) => {
    if (nextFloor === activeFloor) return;
    if (dirty && !window.confirm(`Perubahan di ${floorConfig.label} belum disimpan. Pindah lantai tanpa menyimpan?`)) {
      return;
    }
    setActiveFloor(nextFloor);
  };

  const toSvgCoords = (clientX, clientY) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const ctm = svg.getScreenCTM();
    if (ctm) {
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const transformed = pt.matrixTransform(ctm.inverse());
      return { x: transformed.x, y: transformed.y };
    }
    const rect = svg.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * SVG_W,
      y: ((clientY - rect.top) / rect.height) * SVG_H
    };
  };

  const handleStationPointerDown = (e, st) => {
    e.stopPropagation();
    setSelectedStationId(st.id);
    if (isReadOnly) return;
    const pt = toSvgCoords(e.clientX, e.clientY);
    dragRef.current = {
      id: st.id,
      offsetX: st.x - pt.x,
      offsetY: st.y - pt.y
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handleSvgPointerMove = (e) => {
    if (!dragRef.current || isReadOnly) return;
    const pt = toSvgCoords(e.clientX, e.clientY);
    const nx = Math.max(70, Math.min(1130, Math.round(pt.x + dragRef.current.offsetX)));
    const ny = Math.max(95, Math.min(545, Math.round(pt.y + dragRef.current.offsetY)));
    const dragId = dragRef.current.id;
    setStations((prev) => prev.map((s) => (s.id === dragId ? { ...s, x: nx, y: ny } : s)));
    setDirty(true);
  };

  const handleSvgPointerUp = () => {
    dragRef.current = null;
  };

  const toggleTargetOnSelected = (nodeId) => {
    if (isReadOnly) return;
    setStations((prev) =>
      prev.map((st) => {
        if (st.id !== selectedStationId) return st;
        const exists = (st.targets || []).includes(nodeId);
        return {
          ...st,
          targets: exists ? st.targets.filter((t) => t !== nodeId) : [...(st.targets || []), nodeId]
        };
      })
    );
    setDirty(true);
  };

  const handleAddStation = () => {
    if (isReadOnly) return;
    const idx = stations.length + 1;
    const newId = `st_${Date.now()}`;
    const nextStation = {
      id: newId,
      name: `STATION ${idx}`,
      color: STATION_COLORS[(idx - 1) % STATION_COLORS.length],
      x: 560,
      y: 300,
      staffName: '',
      targets: []
    };
    setStations((prev) => [...prev, nextStation]);
    setSelectedStationId(newId);
    setDirty(true);
  };

  const handleDeleteStation = (id) => {
    if (isReadOnly || stations.length <= 1) return;
    const next = stations.filter((s) => s.id !== id);
    setStations(next);
    if (selectedStationId === id && next[0]) setSelectedStationId(next[0].id);
    setDirty(true);
  };

  const handleResetDefault = () => {
    if (isReadOnly) return;
    setStations(floorConfig.defaultStations);
    setSelectedStationId(floorConfig.defaultStations[0].id);
    setDirty(true);
    showToast(`Denah ${floorConfig.label} dikembalikan ke posisi default — klik Simpan Denah untuk menyimpan.`, 'info');
  };

  const handleSave = async () => {
    if (isReadOnly) return;
    const pin = adminAuth?.pin || sessionStorage.getItem('manager_pin') || '';
    setSaving(true);
    try {
      const res = await saveFloorPlan({ stations }, pin, activeFloor);
      setDirty(false);
      if (res?.floorPlan) {
        setMeta({ updatedAt: res.floorPlan.updatedAt, updatedBy: res.floorPlan.updatedBy });
      }
      showToast(`Denah & penugasan Station ${floorConfig.label} berhasil disimpan!`, 'success');
    } catch (err) {
      showToast(err.message || 'Gagal menyimpan denah', 'error');
    } finally {
      setSaving(false);
    }
  };

  const selectedStation = stations.find((s) => s.id === selectedStationId) || stations[0];

  const ownerByNode = useMemo(() => {
    const map = new Map();
    stations.forEach((st) => {
      (st.targets || []).forEach((tid) => {
        if (!map.has(tid)) map.set(tid, []);
        map.get(tid).push(st);
      });
    });
    return map;
  }, [stations]);

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Header Toolbar */}
      <div className="bg-white border border-[#E7E5DE] rounded-2xl p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#18181B] text-amber-400 flex items-center justify-center shrink-0">
            <MapIcon className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-black text-[#18181B]">{floorConfig.headerTitle}</h3>
              <div className="inline-flex items-center rounded-xl bg-[#F4F3EE] p-0.5 border border-[#E7E5DE]">
                {['lt1', 'lt3'].map((fk) => (
                  <button
                    key={fk}
                    type="button"
                    onClick={() => handleSwitchFloor(fk)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer transition ${
                      activeFloor === fk
                        ? 'bg-[#18181B] text-amber-400 shadow-xs'
                        : 'text-[#71716A] hover:text-[#18181B]'
                    }`}
                  >
                    {FLOOR_CONFIGS[fk].label}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-xs text-[#71716A] mt-0.5 flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <Move className="w-3.5 h-3.5 text-blue-600" />
                <strong>Drag &amp; drop</strong> titik Station untuk memindahkan posisi
              </span>
              <span className="inline-flex items-center gap-1">
                <MousePointerClick className="w-3.5 h-3.5 text-emerald-600" />
                Pilih Station lalu <strong>klik meja/area</strong> untuk pasang atau lepas panah tanggung jawab
              </span>
            </p>
          </div>
        </div>

        {!isReadOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleAddStation}
              className="px-3 py-2 rounded-xl bg-[#FAF9F6] hover:bg-[#EFECE4] border border-[#E7E5DE] text-xs font-bold text-[#18181B] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Station</span>
            </button>
            <button
              type="button"
              onClick={handleResetDefault}
              className="px-3 py-2 rounded-xl bg-[#FAF9F6] hover:bg-[#EFECE4] border border-[#E7E5DE] text-xs font-bold text-[#52524B] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Default</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className={`px-4 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition disabled:opacity-50 ${
                dirty
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md'
                  : 'bg-[#18181B] hover:bg-[#27272A] text-white'
              }`}
            >
              {dirty ? <Save className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
              <span>{saving ? 'Menyimpan...' : dirty ? 'Simpan Denah *' : 'Tersimpan'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Interactive Architectural Floor Plan Canvas */}
      <div className="bg-[#11151d] border border-slate-800 rounded-2xl p-3 sm:p-4 shadow-xl overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-xs text-slate-400">Memuat denah {floorConfig.label}...</div>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              onPointerMove={handleSvgPointerMove}
              onPointerUp={handleSvgPointerUp}
              onPointerCancel={handleSvgPointerUp}
              className="w-full min-w-[820px] h-auto select-none touch-none rounded-xl"
              style={{ background: '#131820' }}
            >
              <defs>
                <pattern id="fp-grid" width="40" height="40" patternUnits="userSpaceOnUse">
                  <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#1E2633" strokeWidth="1" />
                </pattern>
                {FLOOR_NODES.map((node) => (
                  <clipPath key={`clip_${node.id}`} id={`clip_${node.id}`}>
                    <rect
                      x={node.x}
                      y={node.y}
                      width={node.w}
                      height={node.h}
                      rx={node.kind === 'TABLE' ? 6 : 4}
                    />
                  </clipPath>
                ))}
                {stations.map((st) => (
                  <marker
                    key={`mk_${st.id}`}
                    id={`arrow_${st.id}`}
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill={st.color} />
                  </marker>
                ))}
              </defs>

              {/* Background Grid */}
              <rect width={SVG_W} height={SVG_H} fill="url(#fp-grid)" />

              {/* Title Header */}
              <text x={SVG_W / 2} y="34" textAnchor="middle" fill="#E6C67A" fontSize="22" fontWeight="900" letterSpacing="2">
                {floorConfig.svgTitle}
              </text>
              <text x={SVG_W / 2} y="54" textAnchor="middle" fill="#94A3B8" fontSize="11" fontWeight="700" letterSpacing="1.5">
                OPERATIONAL STATION &amp; FLOOR COVERAGE • LUCKYCAT BILLIARD
              </text>

              {activeFloor === 'lt1' ? (
                <>
                  {/* Lt. 1 Outer Walls */}
                  <rect x="110" y="74" width="980" height="492" fill="#161C24" stroke="#E5E0D0" strokeWidth="5" />
                  {/* Lt. 1 Internal Structural Walls */}
                  <line x1="344" y1="74" x2="344" y2="250" stroke="#E5E0D0" strokeWidth="3.5" />
                  <line x1="110" y1="250" x2="344" y2="250" stroke="#E5E0D0" strokeWidth="3.5" />
                  <line x1="110" y1="358" x2="262" y2="358" stroke="#E5E0D0" strokeWidth="3.5" />
                  <line x1="262" y1="250" x2="262" y2="480" stroke="#E5E0D0" strokeWidth="3.5" />
                  <line x1="110" y1="480" x2="600" y2="480" stroke="#E5E0D0" strokeWidth="3.5" />
                  <line x1="904" y1="74" x2="904" y2="566" stroke="#E5E0D0" strokeWidth="3.5" />
                  <line x1="904" y1="290" x2="1090" y2="290" stroke="#E5E0D0" strokeWidth="3.5" />
                  <line x1="904" y1="372" x2="1090" y2="372" stroke="#E5E0D0" strokeWidth="3.5" />

                  {/* Fixed Non-Assignable Architectural Landmarks (Storage, Kitchen, Lift 1 & 2) */}
                  <g>
                    <rect x="118" y="82" width="218" height="160" rx="4" fill="#1A2029" stroke="#475569" strokeWidth="1.5" strokeDasharray="4 3" />
                    <text x="227" y="168" textAnchor="middle" fill="#CBD5E1" fontSize="14" fontWeight="800">STORAGE</text>

                    <rect x="912" y="82" width="168" height="200" rx="4" fill="#1A2029" stroke="#475569" strokeWidth="1.5" strokeDasharray="4 3" />
                    <text x="996" y="186" textAnchor="middle" fill="#CBD5E1" fontSize="14" fontWeight="800">KITCHEN</text>

                    <rect x="256" y="502" width="76" height="54" rx="4" fill="#1C232E" stroke="#94A3B8" strokeWidth="2" />
                    <text x="294" y="534" textAnchor="middle" fill="#CBD5E1" fontSize="12" fontWeight="800">LIFT 1</text>

                    <rect x="500" y="502" width="76" height="54" rx="4" fill="#1C232E" stroke="#94A3B8" strokeWidth="2" />
                    <text x="538" y="534" textAnchor="middle" fill="#CBD5E1" fontSize="12" fontWeight="800">LIFT 2</text>
                  </g>
                </>
              ) : (
                <>
                  {/* Lt. 3 Fixed Architectural Outer Walls */}
                  <path
                    d="M 52 74 L 1172 74 L 1172 560 L 1005 560 L 1005 520 L 908 520 L 908 560 L 700 560 L 700 478 L 52 478 Z"
                    fill="#161C24"
                    stroke="#E5E0D0"
                    strokeWidth="5"
                  />
                  {/* Internal Structural Walls (VIP, Mahjong, Kasir, Lifts, Lounge Dividers) */}
                  <line x1="1014" y1="74" x2="1014" y2="232" stroke="#E5E0D0" strokeWidth="3.5" />
                  <line x1="1090" y1="74" x2="1090" y2="232" stroke="#E5E0D0" strokeWidth="3.5" />
                  <line x1="1014" y1="232" x2="1172" y2="232" stroke="#E5E0D0" strokeWidth="3.5" />
                  <line x1="1084" y1="292" x2="1172" y2="292" stroke="#E5E0D0" strokeWidth="3.5" />
                  <line x1="1084" y1="292" x2="1084" y2="428" stroke="#E5E0D0" strokeWidth="3.5" />
                  <line x1="1084" y1="428" x2="1172" y2="428" stroke="#E5E0D0" strokeWidth="3.5" />
                  <line x1="890" y1="272" x2="1014" y2="272" stroke="#E5E0D0" strokeWidth="3" />
                  <line x1="890" y1="332" x2="1014" y2="332" stroke="#E5E0D0" strokeWidth="3" />

                  {/* Fixed Lifts (Non-assignable architectural landmarks) */}
                  <g>
                    <rect x="738" y="505" width="94" height="48" rx="4" fill="#1C232E" stroke="#94A3B8" strokeWidth="2" />
                    <text x="785" y="534" textAnchor="middle" fill="#CBD5E1" fontSize="13" fontWeight="800">LIFT</text>
                    <rect x="1030" y="492" width="76" height="58" rx="4" fill="#1C232E" stroke="#94A3B8" strokeWidth="2" />
                    <text x="1068" y="526" textAnchor="middle" fill="#CBD5E1" fontSize="13" fontWeight="800">LIFT</text>
                  </g>
                </>
              )}

              {/* Fixed Clickable Tables & Areas */}
              {FLOOR_NODES.map((node) => {
                const owners = ownerByNode.get(node.id) || [];
                const isSplit = owners.length >= 2;
                const assignedToSelected = selectedStation && (selectedStation.targets || []).includes(node.id);
                const primaryColor = assignedToSelected
                  ? selectedStation.color
                  : owners[0]?.color || null;
                const rxVal = node.kind === 'TABLE' ? 6 : 4;

                return (
                  <g
                    key={node.id}
                    onClick={() => toggleTargetOnSelected(node.id)}
                    style={{ cursor: isReadOnly ? 'default' : 'pointer' }}
                  >
                    <rect
                      x={node.x}
                      y={node.y}
                      width={node.w}
                      height={node.h}
                      rx={rxVal}
                      fill={!isSplit && assignedToSelected ? `${selectedStation.color}26` : '#1B222C'}
                      stroke={isSplit ? 'none' : (primaryColor || '#8A95A5')}
                      strokeWidth={assignedToSelected ? 3 : primaryColor ? 2 : 1.5}
                    />
                    {isSplit && (
                      <g clipPath={`url(#clip_${node.id})`}>
                        {owners.map((ow, idx) => {
                          const bandW = node.w / owners.length;
                          const isSelectedOwner = selectedStation && ow.id === selectedStation.id;
                          return (
                            <rect
                              key={`split_fill_${node.id}_${ow.id}`}
                              x={node.x + idx * bandW}
                              y={node.y}
                              width={bandW + 0.5}
                              height={node.h}
                              fill={ow.color}
                              fillOpacity={isSelectedOwner ? 0.34 : 0.22}
                            />
                          );
                        })}
                        {owners.slice(1).map((ow, idx) => {
                          const divX = node.x + ((idx + 1) * node.w) / owners.length;
                          return (
                            <line
                              key={`split_div_${node.id}_${ow.id}`}
                              x1={divX}
                              y1={node.y}
                              x2={divX}
                              y2={node.y + node.h}
                              stroke="#0F172A"
                              strokeWidth="1.5"
                              strokeDasharray="3 2"
                            />
                          );
                        })}
                        {owners.map((ow, idx) => {
                          const segW = node.w / owners.length;
                          return (
                            <g key={`split_bar_${node.id}_${ow.id}`}>
                              <line
                                x1={node.x + idx * segW}
                                y1={node.y + 1.5}
                                x2={node.x + (idx + 1) * segW}
                                y2={node.y + 1.5}
                                stroke={ow.color}
                                strokeWidth="3.5"
                              />
                              <line
                                x1={node.x + idx * segW}
                                y1={node.y + node.h - 1.5}
                                x2={node.x + (idx + 1) * segW}
                                y2={node.y + node.h - 1.5}
                                stroke={ow.color}
                                strokeWidth="3.5"
                              />
                            </g>
                          );
                        })}
                      </g>
                    )}
                    {isSplit && (
                      <rect
                        x={node.x}
                        y={node.y}
                        width={node.w}
                        height={node.h}
                        rx={rxVal}
                        fill="none"
                        stroke={assignedToSelected ? selectedStation.color : '#E2E8F0'}
                        strokeOpacity={assignedToSelected ? 0.95 : 0.55}
                        strokeWidth={assignedToSelected ? 2.5 : 1.5}
                      />
                    )}
                    {node.kind === 'TABLE' && (
                      <rect
                        x={node.x + 6}
                        y={node.y + 6}
                        width={node.w - 12}
                        height={node.h - 12}
                        rx={3}
                        fill="none"
                        stroke={isSplit ? '#E2E8F0' : (primaryColor || '#64748B')}
                        strokeOpacity={isSplit ? 0.35 : 0.45}
                        strokeWidth="1"
                      />
                    )}
                    <text
                      x={node.x + node.w / 2}
                      y={node.y + node.h / 2 + (isSplit ? 1 : 4)}
                      textAnchor="middle"
                      fill="#F1F5F9"
                      fontSize={node.kind === 'TABLE' ? '11.5' : '12'}
                      fontWeight="800"
                    >
                      {node.shortLabel || node.label}
                    </text>
                    {isSplit && (
                      <text
                        x={node.x + node.w / 2}
                        y={node.y + node.h / 2 + 13}
                        textAnchor="middle"
                        fill="#E2E8F0"
                        fontSize="7.5"
                        fontWeight="800"
                        letterSpacing="0.4"
                      >
                        SPLIT {owners.length} ST
                      </text>
                    )}
                    {owners.length === 1 && (
                      <g transform={`translate(${node.x + node.w - 10}, ${node.y + 10})`}>
                        <circle r="7" fill={primaryColor} stroke="#131820" strokeWidth="1.5" />
                      </g>
                    )}
                    {isSplit && (
                      <g transform={`translate(${node.x + node.w - 8 - (owners.length - 1) * 11}, ${node.y + 10})`}>
                        {owners.map((ow, idx) => (
                          <circle
                            key={`dot_${node.id}_${ow.id}`}
                            cx={idx * 11}
                            cy={0}
                            r="5.5"
                            fill={ow.color}
                            stroke="#131820"
                            strokeWidth="1.5"
                          />
                        ))}
                      </g>
                    )}
                  </g>
                );
              })}

              {/* Directional Arrows from Stations -> Assigned Tables/Areas */}
              {stations.map((st) =>
                (st.targets || []).map((tid) => {
                  const target = NODE_BY_ID.get(tid);
                  if (!target) return null;
                  const { startX, startY, endX, endY } = getEdgePoint(st.x, st.y, target);
                  const isSel = st.id === selectedStationId;
                  return (
                    <line
                      key={`arr_${st.id}_${tid}`}
                      x1={startX}
                      y1={startY}
                      x2={endX}
                      y2={endY}
                      stroke={st.color}
                      strokeWidth={isSel ? 2.8 : 2}
                      strokeOpacity={isSel ? 0.95 : 0.72}
                      markerEnd={`url(#arrow_${st.id})`}
                      style={{ pointerEvents: 'none' }}
                    />
                  );
                })
              )}

              {/* Draggable Station Nodes */}
              {stations.map((st) => {
                const isSel = st.id === selectedStationId;
                const targetLabels = (st.targets || [])
                  .map((tid) => NODE_BY_ID.get(tid)?.label || tid)
                  .join(', ');
                const summaryText = targetLabels
                  ? `(${targetLabels.length > 34 ? targetLabels.slice(0, 32) + '..' : targetLabels})`
                  : '(Belum ada meja/area)';

                return (
                  <g
                    key={st.id}
                    transform={`translate(${st.x}, ${st.y})`}
                    onPointerDown={(e) => handleStationPointerDown(e, st)}
                    style={{ cursor: isReadOnly ? 'pointer' : 'grab' }}
                  >
                    {isSel && (
                      <circle r="24" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeDasharray="4 3" />
                    )}
                    <circle
                      r="16"
                      fill={st.color}
                      stroke="#0F172A"
                      strokeWidth="2.5"
                    />
                    <text y="4" textAnchor="middle" fill="#0F172A" fontSize="11" fontWeight="900">
                      {st.name.replace(/[^0-9]/g, '') || 'S'}
                    </text>

                    {/* Station Label Pill */}
                    <g transform="translate(0, 28)">
                      <rect
                        x="-78"
                        y="-10"
                        width="156"
                        height={st.staffName ? 38 : 28}
                        rx="6"
                        fill="#0F172A"
                        fillOpacity="0.88"
                        stroke={st.color}
                        strokeWidth={isSel ? 1.8 : 1}
                      />
                      <text y="3" textAnchor="middle" fill={st.color} fontSize="10.5" fontWeight="900">
                        {st.name}
                      </text>
                      <text y="14" textAnchor="middle" fill="#CBD5E1" fontSize="8.5" fontWeight="600">
                        {summaryText}
                      </text>
                      {st.staffName && (
                        <text y="24" textAnchor="middle" fill="#FDE68A" fontSize="8.5" fontWeight="800">
                          PIC: {st.staffName}
                        </text>
                      )}
                    </g>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </div>

      {/* Station Inspector & Assignment Control Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Station Selector List */}
        <div className="bg-white border border-[#E7E5DE] rounded-2xl p-4 shadow-sm space-y-2.5">
          <div className="text-[11px] font-black uppercase tracking-wider text-[#52524B]">
            Daftar Station ({stations.length})
          </div>
          <div className="space-y-1.5 max-h-72 overflow-y-auto">
            {stations.map((st) => {
              const isSel = st.id === selectedStationId;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setSelectedStationId(st.id)}
                  className={`w-full px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 cursor-pointer transition ${
                    isSel
                      ? 'bg-[#FAF9F6] border-[#18181B] ring-1 ring-[#18181B]/20'
                      : 'bg-white hover:bg-[#FAF9F6] border-[#E7E5DE]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/20" style={{ background: st.color }} />
                    <div className="min-w-0">
                      <div className="text-xs font-black text-[#18181B] truncate">{st.name}</div>
                      <div className="text-[10.5px] text-[#71716A] truncate">
                        {(st.targets || []).length} area/meja{st.staffName ? ` · PIC: ${st.staffName}` : ''}
                      </div>
                    </div>
                  </div>
                  {!isReadOnly && stations.length > 1 && (
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteStation(st.id);
                      }}
                      className="p-1 rounded hover:bg-rose-50 text-rose-600"
                      title="Hapus Station"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Station Details & Staff Assignment */}
        {selectedStation && (
          <div className="lg:col-span-2 bg-white border border-[#E7E5DE] rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0EFE9] pb-2.5">
              <div className="flex items-center gap-2">
                <span className="w-4 h-4 rounded-full border border-black/20" style={{ background: selectedStation.color }} />
                <span className="text-sm font-black text-[#18181B]">Pengaturan {selectedStation.name}</span>
              </div>
              {meta.updatedAt && (
                <span className="text-[10.5px] text-[#71716A]">
                  Disimpan oleh {meta.updatedBy || 'Manager'} · {new Date(meta.updatedAt).toLocaleString('id-ID', { timeZone: 'Asia/Makassar' })} WITA
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="text-[10.5px] font-bold text-[#71716A] block mb-1">Nama Station</label>
                <input
                  type="text"
                  disabled={isReadOnly}
                  value={selectedStation.name}
                  onChange={(e) => {
                    const v = e.target.value;
                    setStations((prev) => prev.map((s) => (s.id === selectedStation.id ? { ...s, name: v } : s)));
                    setDirty(true);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B]"
                />
              </div>

              <div>
                <label className="text-[10.5px] font-bold text-[#71716A] block mb-1 flex items-center gap-1">
                  <Users className="w-3 h-3" /> PIC / Staf Bertugas (Opsional)
                </label>
                <select
                  disabled={isReadOnly}
                  value={selectedStation.staffName || ''}
                  onChange={(e) => {
                    const v = e.target.value;
                    setStations((prev) => prev.map((s) => (s.id === selectedStation.id ? { ...s, staffName: v } : s)));
                    setDirty(true);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#E7E5DE] bg-[#FAF9F6] font-bold text-[#18181B]"
                >
                  <option value="">— Belum ditentukan —</option>
                  {lcStaff.map((st) => (
                    <option key={st.id} value={st.name}>{st.name} ({st.division})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10.5px] font-bold text-[#71716A] block mb-1">Warna Panah &amp; Titik</label>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {STATION_COLORS.map((col) => (
                    <button
                      key={col}
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => {
                        setStations((prev) => prev.map((s) => (s.id === selectedStation.id ? { ...s, color: col } : s)));
                        setDirty(true);
                      }}
                      className={`w-6 h-6 rounded-full cursor-pointer border-2 transition ${
                        selectedStation.color === col ? 'border-[#18181B] scale-110' : 'border-transparent opacity-75 hover:opacity-100'
                      }`}
                      style={{ background: col }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div>
              <div className="text-[10.5px] font-bold text-[#71716A] mb-1.5">
                Meja &amp; Area Tanggung Jawab ({(selectedStation.targets || []).length} dipilih — klik pada denah atau tombol di bawah):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {FLOOR_NODES.map((node) => {
                  const active = (selectedStation.targets || []).includes(node.id);
                  const owners = ownerByNode.get(node.id) || [];
                  return (
                    <button
                      key={node.id}
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => toggleTargetOnSelected(node.id)}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[10.5px] font-bold border cursor-pointer transition ${
                        active
                          ? 'text-white border-transparent shadow-xs'
                          : 'bg-[#FAF9F6] text-[#52524B] border-[#E7E5DE] hover:border-[#18181B]/40'
                      }`}
                      style={active ? { background: selectedStation.color, color: '#0F172A' } : undefined}
                    >
                      <span>{active ? '✓ ' : ''}{node.label}</span>
                      {owners.length > 0 && (
                        <span className="inline-flex items-center gap-0.5">
                          {owners.map((ow) => (
                            <span
                              key={`btn_dot_${node.id}_${ow.id}`}
                              className="w-2 h-2 rounded-full border border-[#0F172A]/50"
                              style={{ background: ow.color }}
                              title={ow.name}
                            />
                          ))}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
