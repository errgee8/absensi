import React, { useRef, useMemo, useState } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import {
  SVG_W,
  SVG_H,
  FLOOR_CONFIGS,
  getEdgePoint
} from '../../utils/floorPlanConfig';

export default function FloorPlanSvgCanvas({
  floorKey = 'lt3',
  stations = [],
  selectedStationId = null,
  onSelectStation,
  onToggleTarget,
  onMoveStation,
  highlightStaffName = '',
  readOnly = false,
  canDrag = true,
  canToggleTarget = true
}) {
  const svgRef = useRef(null);
  const dragRef = useRef(null);
  const [zoomed, setZoomed] = useState(false);
  const isDragActive = !readOnly && canDrag && Boolean(onMoveStation);
  const floorConfig = FLOOR_CONFIGS[floorKey] || FLOOR_CONFIGS.lt3;
  const nodes = floorConfig.nodes;

  const nodeById = useMemo(
    () => new Map(nodes.map((n) => [n.id, { ...n, cx: n.x + n.w / 2, cy: n.y + n.h / 2 }])),
    [nodes]
  );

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

  const selectedStation = stations.find((s) => s.id === selectedStationId) || null;
  const normalizedHighlight = String(highlightStaffName || '').trim().toLowerCase();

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
    if (onSelectStation) onSelectStation(st.id);
    if (readOnly || !canDrag || !onMoveStation) return;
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
    if (!dragRef.current || readOnly || !canDrag || !onMoveStation) return;
    const pt = toSvgCoords(e.clientX, e.clientY);
    const nx = Math.max(80, Math.min(1240, Math.round(pt.x + dragRef.current.offsetX)));
    const ny = Math.max(95, Math.min(625, Math.round(pt.y + dragRef.current.offsetY)));
    onMoveStation(dragRef.current.id, nx, ny);
  };

  const handleSvgPointerUp = () => {
    dragRef.current = null;
  };

  return (
    <div className="w-full">
      <div className="flex items-center justify-between gap-2 mb-2 px-0.5 sm:hidden">
        <span className="text-[10.5px] font-bold text-slate-400">
          {zoomed ? 'Geser layar untuk melihat semua area' : 'Tampilan penuh layar'}
        </span>
        <button
          type="button"
          onClick={() => setZoomed((z) => !z)}
          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[10.5px] font-bold text-slate-100 inline-flex items-center gap-1 cursor-pointer shrink-0"
        >
          {zoomed ? <ZoomOut className="w-3 h-3" /> : <ZoomIn className="w-3 h-3" />}
          <span>{zoomed ? 'Fit Layar' : 'Perbesar'}</span>
        </button>
      </div>

      <div
        className="w-full overflow-x-auto overflow-y-hidden rounded-xl"
        style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x pan-y' }}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerCancel={handleSvgPointerUp}
          className={`h-auto select-none rounded-xl ${
            zoomed ? 'min-w-[920px] w-[920px]' : 'w-full'
          } sm:w-full sm:min-w-[780px] ${isDragActive ? 'touch-none' : 'touch-pan-x touch-pan-y'}`}
          style={{ background: '#131820' }}
        >
          <defs>
            <pattern id={`fp-grid-${floorKey}`} width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#1E2633" strokeWidth="1" />
            </pattern>
            {nodes.map((node) => (
              <clipPath key={`clip_${floorKey}_${node.id}`} id={`clip_${floorKey}_${node.id}`}>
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
                key={`mk_${floorKey}_${st.id}`}
                id={`arrow_${floorKey}_${st.id}`}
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

          <rect width={SVG_W} height={SVG_H} fill={`url(#fp-grid-${floorKey})`} />

          <text x={SVG_W / 2} y="34" textAnchor="middle" fill="#E6C67A" fontSize="22" fontWeight="900" letterSpacing="2">
            {floorConfig.svgTitle}
          </text>
          <text x={SVG_W / 2} y="54" textAnchor="middle" fill="#94A3B8" fontSize="11" fontWeight="700" letterSpacing="1.5">
            OPERATIONAL STATION &amp; FLOOR COVERAGE • LUCKYCAT BILLIARD
          </text>

          {floorKey === 'lt1' ? (
            <>
              <rect x="100" y="76" width="1120" height="570" rx="4" fill="#161C24" stroke="#E5E0D0" strokeWidth="4.5" />
              <line x1="362" y1="76" x2="362" y2="272" stroke="#E5E0D0" strokeWidth="3" />
              <line x1="100" y1="272" x2="362" y2="272" stroke="#E5E0D0" strokeWidth="3" />
              <line x1="100" y1="400" x2="270" y2="400" stroke="#E5E0D0" strokeWidth="3" />
              <line x1="270" y1="272" x2="270" y2="540" stroke="#E5E0D0" strokeWidth="3" />
              <line x1="100" y1="540" x2="660" y2="540" stroke="#E5E0D0" strokeWidth="3" />
              <line x1="1008" y1="76" x2="1008" y2="646" stroke="#E5E0D0" strokeWidth="3" />
              <line x1="1008" y1="320" x2="1220" y2="320" stroke="#E5E0D0" strokeWidth="3" />
              <line x1="1008" y1="416" x2="1220" y2="416" stroke="#E5E0D0" strokeWidth="3" />
              <g>
                <rect x="108" y="84" width="246" height="180" rx="4" fill="#192029" stroke="#334155" strokeWidth="1.5" strokeDasharray="4 3" />
                <text x="231" y="179" textAnchor="middle" fill="#64748B" fontSize="13" fontWeight="800" letterSpacing="1">STORAGE</text>
                <rect x="1016" y="84" width="196" height="228" rx="4" fill="#192029" stroke="#334155" strokeWidth="1.5" strokeDasharray="4 3" />
                <text x="1114" y="202" textAnchor="middle" fill="#64748B" fontSize="13" fontWeight="800" letterSpacing="1">KITCHEN</text>
                <rect x="268" y="568" width="88" height="64" rx="4" fill="#1A222D" stroke="#475569" strokeWidth="1.5" />
                <text x="312" y="605" textAnchor="middle" fill="#94A3B8" fontSize="12" fontWeight="800">LIFT 1</text>
                <rect x="548" y="568" width="88" height="64" rx="4" fill="#1A222D" stroke="#475569" strokeWidth="1.5" />
                <text x="592" y="605" textAnchor="middle" fill="#94A3B8" fontSize="12" fontWeight="800">LIFT 2</text>
              </g>
            </>
          ) : (
            <>
              <path
                d="M 56 76 L 1264 76 L 1264 646 L 1080 646 L 1080 600 L 976 600 L 976 646 L 760 646 L 760 554 L 56 554 Z"
                fill="#161C24"
                stroke="#E5E0D0"
                strokeWidth="4.5"
              />
              <line x1="1116" y1="76" x2="1116" y2="258" stroke="#E5E0D0" strokeWidth="3" />
              <line x1="1191" y1="76" x2="1191" y2="258" stroke="#E5E0D0" strokeWidth="3" />
              <line x1="1116" y1="258" x2="1264" y2="258" stroke="#E5E0D0" strokeWidth="3" />
              <line x1="1172" y1="336" x2="1264" y2="336" stroke="#E5E0D0" strokeWidth="3" />
              <line x1="1172" y1="336" x2="1172" y2="490" stroke="#E5E0D0" strokeWidth="3" />
              <line x1="1172" y1="490" x2="1264" y2="490" stroke="#E5E0D0" strokeWidth="3" />
              <line x1="978" y1="306" x2="1116" y2="306" stroke="#E5E0D0" strokeWidth="2.5" />
              <line x1="978" y1="372" x2="1116" y2="372" stroke="#E5E0D0" strokeWidth="2.5" />
              <g>
                <rect x="804" y="584" width="104" height="52" rx="4" fill="#1A222D" stroke="#475569" strokeWidth="1.5" />
                <text x="856" y="615" textAnchor="middle" fill="#94A3B8" fontSize="12" fontWeight="800">LIFT</text>
                <rect x="1118" y="572" width="84" height="64" rx="4" fill="#1A222D" stroke="#475569" strokeWidth="1.5" />
                <text x="1160" y="609" textAnchor="middle" fill="#94A3B8" fontSize="12" fontWeight="800">LIFT</text>
              </g>
            </>
          )}

          {nodes.map((node) => {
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
                onClick={() => {
                  if (!readOnly && canToggleTarget && onToggleTarget) onToggleTarget(node.id);
                }}
                style={{ cursor: !readOnly && canToggleTarget && onToggleTarget ? 'pointer' : 'default' }}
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
                  <g clipPath={`url(#clip_${floorKey}_${node.id})`}>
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
                  y={node.y + node.h / 2 + 4}
                  textAnchor="middle"
                  fill="#F1F5F9"
                  fontSize={node.kind === 'TABLE' ? '12' : '12.5'}
                  fontWeight="800"
                >
                  {node.shortLabel || node.label}
                </text>
                {owners.length === 1 && (
                  <g transform={`translate(${node.x + node.w - 10}, ${node.y + 10})`}>
                    <circle r="6" fill={primaryColor} stroke="#131820" strokeWidth="1.5" />
                  </g>
                )}
                {isSplit && (
                  <g transform={`translate(${node.x + node.w - 9 - (owners.length - 1) * 11}, ${node.y + 11})`}>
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

          {stations.map((st) =>
            (st.targets || []).map((tid) => {
              const target = nodeById.get(tid);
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
                  markerEnd={`url(#arrow_${floorKey}_${st.id})`}
                  style={{ pointerEvents: 'none' }}
                />
              );
            })
          )}

          {stations.map((st) => {
            const isSel = st.id === selectedStationId;
            const isMine = normalizedHighlight && String(st.staffName || '').trim().toLowerCase() === normalizedHighlight;
            const count = (st.targets || []).length;
            const hasStaff = Boolean(st.staffName && String(st.staffName).trim());
            const noteText = String(st.note || '').trim();
            const displayName = hasStaff ? String(st.staffName).trim() : `${count} meja/area`;
            const pillTitle = `${st.name}${noteText ? ` · ${noteText}` : ''}${isMine ? ' ★' : ''}`;
            const maxChars = Math.max(pillTitle.length + 2, displayName.length);
            const pillW = Math.max(128, Math.min(270, Math.round(maxChars * (hasStaff ? 8.6 : 7.4) + 28)));
            const pillH = hasStaff ? 42 : 31;

            return (
              <g
                key={st.id}
                transform={`translate(${st.x}, ${st.y})`}
                onPointerDown={(e) => handleStationPointerDown(e, st)}
                style={{ cursor: !readOnly && canDrag && onMoveStation ? 'grab' : 'pointer' }}
              >
                {(isSel || isMine) && (
                  <circle
                    r="25"
                    fill="none"
                    stroke={isMine ? '#FDE047' : '#FFFFFF'}
                    strokeWidth={isMine ? 2.8 : 2}
                    strokeDasharray="4 3"
                  />
                )}
                <circle r="18" fill={st.color} stroke="#0F172A" strokeWidth="2.8" />
                <text y="5" textAnchor="middle" fill="#0F172A" fontSize="13" fontWeight="900">
                  {st.name.replace(/[^0-9]/g, '') || 'S'}
                </text>

                <g transform="translate(0, 32)">
                  <rect
                    x={-pillW / 2}
                    y="-10"
                    width={pillW}
                    height={pillH}
                    rx="9"
                    fill="#0B1120"
                    fillOpacity="0.96"
                    stroke={isMine ? '#FDE047' : st.color}
                    strokeWidth={isSel || isMine ? 2.2 : 1.4}
                  />
                  <text
                    y={hasStaff ? '4' : '2.5'}
                    textAnchor="middle"
                    fill={isMine ? '#FDE047' : st.color}
                    fontSize="10.5"
                    fontWeight="900"
                    letterSpacing="0.6"
                  >
                    {pillTitle}
                  </text>
                  <text
                    y={hasStaff ? '22' : '14.5'}
                    textAnchor="middle"
                    fill={hasStaff ? '#FFFFFF' : '#94A3B8'}
                    fontSize={hasStaff ? '13.5' : '9.5'}
                    fontWeight={hasStaff ? '800' : '700'}
                    letterSpacing={hasStaff ? '0.2' : '0'}
                  >
                    {displayName}
                  </text>
                </g>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="mt-3 pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-wrap items-center gap-2">
          {stations.map((st) => {
            const isSel = st.id === selectedStationId;
            const isMine = normalizedHighlight && String(st.staffName || '').trim().toLowerCase() === normalizedHighlight;
            return (
              <button
                key={`leg_${st.id}`}
                type="button"
                onClick={() => onSelectStation && onSelectStation(st.id)}
                className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-[11px] font-bold transition cursor-pointer border ${
                  isMine
                    ? 'bg-amber-500/20 text-amber-200 border-amber-400'
                    : isSel
                    ? 'bg-slate-800 text-white border-slate-500'
                    : 'bg-slate-900/70 text-slate-300 border-slate-800 hover:border-slate-600'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: st.color }} />
                <span>{st.name}{st.note ? ` · ${st.note}` : ''}</span>
                {st.staffName && <span className="text-amber-300">· {st.staffName}</span>}
                <span className="text-slate-400">({(st.targets || []).length})</span>
              </button>
            );
          })}
        </div>
        <span className="text-[10.5px] text-slate-400 font-semibold">
          Meja warna ganda = Split / tanggung jawab bersama
        </span>
      </div>
    </div>
  );
}
