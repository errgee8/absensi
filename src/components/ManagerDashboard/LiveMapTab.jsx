import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  MapPin,
  RefreshCw,
  AlertTriangle,
  Navigation,
  Crosshair,
  LogIn,
  LogOut,
  Coffee,
  Radio,
  Layers
} from 'lucide-react';
import { getShifts } from '../../utils/api';
import { getOperationalDateYMD, formatWitaTimeOnly } from '../../utils/time';

const TILE_LAYERS = {
  street: {
    label: 'Jalan',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors'
  },
  satellite: {
    label: 'Satelit',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri World Imagery'
  },
  dark: {
    label: 'Gelap',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO'
  }
};

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function createPinIcon(kind, isOutside, initials, isActiveBreak = false) {
  const palette = isOutside
    ? { bg: '#ef4444', ring: 'rgba(239,68,68,0.45)', tag: '!' }
    : kind === 'IN'
      ? { bg: '#2563eb', ring: 'rgba(37,99,235,0.35)', tag: 'IN' }
      : kind === 'OUT'
        ? { bg: '#059669', ring: 'rgba(5,150,105,0.35)', tag: 'OUT' }
        : kind === 'BREAK_END'
          ? { bg: '#0d9488', ring: 'rgba(13,148,136,0.35)', tag: 'B-OUT' }
          : kind === 'BREAK_START'
            ? { bg: '#b45309', ring: 'rgba(180,83,9,0.28)', tag: 'B-IN' }
            : { bg: '#f59e0b', ring: 'rgba(245,158,11,0.48)', tag: 'BRK' };

  const pulseColor = isOutside ? '#ef4444' : '#f59e0b';
  const pulseRing = (isOutside || isActiveBreak)
    ? `<span style="position:absolute;inset:-6px;border-radius:9999px;border:2px solid ${pulseColor};animation:lvMapPulse 1.6s ease-out infinite;"></span>`
    : '';

  const html = `
    <div style="position:relative;width:36px;height:36px;display:flex;align-items:center;justify-content:center;">
      ${pulseRing}
      <div style="width:32px;height:32px;border-radius:9999px;background:${palette.bg};border:2.5px solid #ffffff;box-shadow:0 4px 14px ${palette.ring},0 2px 6px rgba(0,0,0,0.28);display:flex;align-items:center;justify-content:center;color:#fff;font-size:10px;font-weight:800;letter-spacing:0.01em;font-family:ui-sans-serif,system-ui,sans-serif;">
        ${initials}
      </div>
      <span style="position:absolute;bottom:-4px;right:-4px;min-width:18px;height:14px;padding:0 3px;border-radius:9999px;background:${isOutside ? '#991b1b' : '#0f172a'};border:1.5px solid #fff;color:#fff;font-size:8px;font-weight:800;display:flex;align-items:center;justify-content:center;line-height:1;">
        ${palette.tag}
      </span>
    </div>
  `;

  return L.divIcon({
    html,
    className: 'lv-custom-pin',
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    popupAnchor: [0, -18]
  });
}

function createCenterIcon() {
  return L.divIcon({
    html: `
      <div style="width:18px;height:18px;border-radius:9999px;background:#0f172a;border:3px solid #3b82f6;box-shadow:0 0 0 4px rgba(59,130,246,0.22);"></div>
    `,
    className: 'lv-center-pin',
    iconSize: [18, 18],
    iconAnchor: [9, 9]
  });
}

function getInitials(name) {
  const parts = String(name || 'S').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return String(parts[0] || 'S').slice(0, 2).toUpperCase();
}

export default function LiveMapTab({
  venueSettings = null,
  shiftsToday = null,
  isActive = false
}) {
  const venueLat = Number(venueSettings?.venue_lat ?? -8.780981);
  const venueLng = Number(venueSettings?.venue_lng ?? 115.176863);
  const geofenceRadius = Number(venueSettings?.geofence_radius ?? 75);

  const [selectedDate, setSelectedDate] = useState(() => getOperationalDateYMD());
  const [venueFilter, setVenueFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [tileKey, setTileKey] = useState('street');
  const [showRef150, setShowRef150] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState([]);
  const [selectedEventId, setSelectedEventId] = useState(null);

  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const tileLayerRef = useRef(null);
  const overlaysRef = useRef(null);
  const markerMapRef = useRef(new Map());

  const opToday = getOperationalDateYMD();

  const loadDateShifts = async (dateYmd = selectedDate) => {
    setLoading(true);
    try {
      const data = await getShifts({ startDate: dateYmd, endDate: dateYmd });
      setRows(Array.isArray(data) ? data : []);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedDate === opToday && Array.isArray(shiftsToday) && shiftsToday.length > 0) {
      setRows(shiftsToday);
    } else {
      loadDateShifts(selectedDate);
    }
  }, [selectedDate, shiftsToday]);

  const events = useMemo(() => {
    const out = [];
    for (const s of rows || []) {
      const v = String(s.staff_venue || s.venue || '');
      if (venueFilter === 'JP Karaoke' && !v.toLowerCase().includes('jp')) continue;
      if (venueFilter === 'LuckyCat' && v.toLowerCase().includes('jp')) continue;

      const baseName = s.staff_name || 'Staff';
      const baseDiv = s.staff_division || s.staff_role || '-';
      const baseVenue = v.toLowerCase().includes('jp') ? 'JP Karaoke' : 'LuckyCat';
      const initials = getInitials(baseName);

      const isCompletedShift = Boolean(
        s.checkout_time || (s.status === 'COMPLETED')
      );

      // 1. On Duty / Check-In point (active shifts when not yet checked out)
      const inLat = s.checkin_lat != null ? Number(s.checkin_lat) : null;
      const inLng = s.checkin_lng != null ? Number(s.checkin_lng) : null;
      if (!isCompletedShift && Number.isFinite(inLat) && Number.isFinite(inLng)) {
        const dist = s.checkin_distance != null
          ? Math.round(Number(s.checkin_distance))
          : Math.round(haversineMeters(venueLat, venueLng, inLat, inLng));
        const acc = s.checkin_accuracy != null ? Math.round(Number(s.checkin_accuracy)) : null;
        out.push({
          id: `${s.id || baseName}-IN`,
          kind: 'IN',
          kindLabel: 'On Duty (Check-In)',
          name: baseName,
          initials,
          venue: baseVenue,
          division: baseDiv,
          lat: inLat,
          lng: inLng,
          distance: dist,
          accuracy: acc,
          isOutside: dist > geofenceRadius,
          isImprecise: acc != null && acc >= 500,
          timeStr: s.checkin_time ? formatWitaTimeOnly(s.checkin_time) : '-',
          note: (s.break_end_time && s.break_start_lat != null)
            ? `Selesai istirahat ${formatWitaTimeOnly(s.break_end_time)}${s.break_start_distance != null ? ` (lokasi break ${Math.round(Number(s.break_start_distance))}m)` : ''}`
            : (s.shift_name || s.scheduled_start || '')
        });
      }

      // 2. Break points: real-time active break (pulsing BRK) + completed break history (B-IN & B-OUT)
      const hasActiveBreak = s.break_status === 'ON_BREAK' || (s.break_start_time && !s.break_end_time);
      const hasBreakStartGps = s.break_start_lat != null && s.break_start_lng != null;
      const hasBreakEndGps = s.break_end_lat != null && s.break_end_lng != null;

      if (hasActiveBreak) {
        const bLat = hasBreakStartGps ? Number(s.break_start_lat) : inLat;
        const bLng = hasBreakStartGps ? Number(s.break_start_lng) : inLng;
        if (Number.isFinite(bLat) && Number.isFinite(bLng)) {
          const dist = hasBreakStartGps && s.break_start_distance != null
            ? Math.round(Number(s.break_start_distance))
            : Math.round(haversineMeters(venueLat, venueLng, bLat, bLng));
          const acc = hasBreakStartGps && s.break_start_accuracy != null
            ? Math.round(Number(s.break_start_accuracy))
            : (s.checkin_accuracy != null ? Math.round(Number(s.checkin_accuracy)) : null);
          out.push({
            id: `${s.id || baseName}-BRK`,
            kind: 'BREAK',
            isActiveBreak: true,
            kindLabel: 'Sedang Istirahat (Live)',
            name: baseName,
            initials,
            venue: baseVenue,
            division: baseDiv,
            lat: hasBreakStartGps ? bLat : bLat + 0.00004,
            lng: hasBreakStartGps ? bLng : bLng + 0.00004,
            distance: dist,
            accuracy: acc,
            isOutside: dist > geofenceRadius,
            isImprecise: acc != null && acc >= 500,
            timeStr: s.break_start_time ? formatWitaTimeOnly(s.break_start_time) : '-',
            note: hasBreakStartGps ? 'Real-time sedang break (GPS asli)' : 'Data lama (pakai titik check-in)'
          });
        }
      } else {
        if (hasBreakStartGps) {
          const bLat = Number(s.break_start_lat);
          const bLng = Number(s.break_start_lng);
          const dist = s.break_start_distance != null
            ? Math.round(Number(s.break_start_distance))
            : Math.round(haversineMeters(venueLat, venueLng, bLat, bLng));
          const acc = s.break_start_accuracy != null ? Math.round(Number(s.break_start_accuracy)) : null;
          out.push({
            id: `${s.id || baseName}-BIN`,
            kind: 'BREAK_START',
            isActiveBreak: false,
            kindLabel: 'Mulai Istirahat (Riwayat)',
            name: baseName,
            initials,
            venue: baseVenue,
            division: baseDiv,
            lat: bLat,
            lng: bLng,
            distance: dist,
            accuracy: acc,
            isOutside: dist > geofenceRadius,
            isImprecise: acc != null && acc >= 500,
            timeStr: s.break_start_time ? formatWitaTimeOnly(s.break_start_time) : '-',
            note: s.break_end_time ? `Break selesai ${formatWitaTimeOnly(s.break_end_time)}` : 'GPS asli mulai istirahat'
          });
        }
        if (hasBreakEndGps) {
          const eLat = Number(s.break_end_lat);
          const eLng = Number(s.break_end_lng);
          const dist = s.break_end_distance != null
            ? Math.round(Number(s.break_end_distance))
            : Math.round(haversineMeters(venueLat, venueLng, eLat, eLng));
          const acc = s.break_end_accuracy != null ? Math.round(Number(s.break_end_accuracy)) : null;
          out.push({
            id: `${s.id || baseName}-BOUT`,
            kind: 'BREAK_END',
            isActiveBreak: false,
            kindLabel: 'Selesai Istirahat (Riwayat)',
            name: baseName,
            initials,
            venue: baseVenue,
            division: baseDiv,
            lat: eLat,
            lng: eLng,
            distance: dist,
            accuracy: acc,
            isOutside: dist > geofenceRadius,
            isImprecise: acc != null && acc >= 500,
            timeStr: s.break_end_time ? formatWitaTimeOnly(s.break_end_time) : '-',
            note: s.break_duration_minutes != null ? `Durasi break: ${s.break_duration_minutes} menit` : 'GPS asli selesai istirahat'
          });
        }
      }

      // 3. Off Duty / Check-Out point
      const outLat = s.checkout_lat != null ? Number(s.checkout_lat) : null;
      const outLng = s.checkout_lng != null ? Number(s.checkout_lng) : null;
      if (s.checkout_time && Number.isFinite(outLat) && Number.isFinite(outLng)) {
        const dist = s.checkout_distance != null
          ? Math.round(Number(s.checkout_distance))
          : Math.round(haversineMeters(venueLat, venueLng, outLat, outLng));
        const acc = s.checkout_accuracy != null ? Math.round(Number(s.checkout_accuracy)) : null;
        out.push({
          id: `${s.id || baseName}-OUT`,
          kind: 'OUT',
          kindLabel: 'Off Duty (Check-Out)',
          name: baseName,
          initials,
          venue: baseVenue,
          division: baseDiv,
          lat: outLat,
          lng: outLng,
          distance: dist,
          accuracy: acc,
          isOutside: dist > geofenceRadius,
          isImprecise: acc != null && acc >= 500,
          timeStr: formatWitaTimeOnly(s.checkout_time),
          note: 'Absen pulang (tidak wajib dalam radius)'
        });
      }
    }
    return out;
  }, [rows, venueFilter, venueLat, venueLng, geofenceRadius]);

  const isBreakKind = (k) => k === 'BREAK' || k === 'BREAK_START' || k === 'BREAK_END';

  const filteredEvents = useMemo(() => {
    if (typeFilter === 'ALL') return events;
    if (typeFilter === 'BREAK') return events.filter((e) => isBreakKind(e.kind));
    if (typeFilter === 'OUTSIDE') return events.filter((e) => e.isOutside);
    if (typeFilter === 'IMPRECISE') return events.filter((e) => e.isImprecise);
    return events.filter((e) => e.kind === typeFilter);
  }, [events, typeFilter]);

  const outsideEvents = useMemo(
    () => events.filter((e) => e.isOutside).sort((a, b) => (a.kind === 'IN' ? -1 : 1) - (b.kind === 'IN' ? -1 : 1) || b.distance - a.distance),
    [events]
  );

  const stats = useMemo(() => ({
    total: events.length,
    checkIn: events.filter((e) => e.kind === 'IN').length,
    checkOut: events.filter((e) => e.kind === 'OUT').length,
    onBreak: events.filter((e) => e.kind === 'BREAK').length,
    breakHistory: events.filter((e) => e.kind === 'BREAK_START' || e.kind === 'BREAK_END').length,
    outside: outsideEvents.length,
    imprecise: events.filter((e) => e.isImprecise).length
  }), [events, outsideEvents]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    const map = L.map(mapContainerRef.current, {
      center: [venueLat, venueLng],
      zoom: 17,
      zoomControl: true
    });
    tileLayerRef.current = L.tileLayer(TILE_LAYERS[tileKey].url, {
      attribution: TILE_LAYERS[tileKey].attribution,
      maxZoom: 20
    }).addTo(map);
    overlaysRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      overlaysRef.current = null;
    };
  }, []);

  // Refresh map layout when tab becomes visible
  useEffect(() => {
    if (isActive && mapRef.current) {
      setTimeout(() => mapRef.current?.invalidateSize(), 120);
    }
  }, [isActive]);

  // Switch tile layer
  useEffect(() => {
    if (!mapRef.current || !tileLayerRef.current) return;
    tileLayerRef.current.setUrl(TILE_LAYERS[tileKey].url);
  }, [tileKey]);

  // Redraw circles + markers whenever data or filters change
  useEffect(() => {
    const group = overlaysRef.current;
    if (!mapRef.current || !group) return;
    group.clearLayers();
    markerMapRef.current.clear();

    if (showRef150) {
      L.circle([venueLat, venueLng], {
        radius: 150,
        color: '#64748b',
        weight: 1.5,
        dashArray: '6 6',
        fillColor: '#64748b',
        fillOpacity: 0.04
      }).addTo(group);
    }

    // Active Geofence Circle (75m)
    L.circle([venueLat, venueLng], {
      radius: geofenceRadius,
      color: '#2563eb',
      weight: 2.5,
      fillColor: '#3b82f6',
      fillOpacity: 0.14
    }).addTo(group);

    L.marker([venueLat, venueLng], { icon: createCenterIcon(), zIndexOffset: -50 })
      .bindPopup(
        `<div style="font-family:ui-sans-serif,system-ui;font-size:12px;line-height:1.45;">
          <strong>Titik Pusat Geofence</strong><br/>
          Radius aktif: <b>${geofenceRadius} m</b><br/>
          <span style="color:#64748b;font-family:monospace;">${venueLat.toFixed(6)}, ${venueLng.toFixed(6)}</span>
        </div>`
      )
      .addTo(group);

    filteredEvents.forEach((ev) => {
      const badgeColor = ev.isOutside
        ? '#ef4444'
        : ev.kind === 'IN'
          ? '#2563eb'
          : ev.kind === 'OUT'
            ? '#059669'
            : ev.kind === 'BREAK_END'
              ? '#0d9488'
              : ev.kind === 'BREAK_START'
                ? '#b45309'
                : '#f59e0b';

      const popupHtml = `
        <div style="font-family:ui-sans-serif,system-ui;min-width:190px;font-size:12px;line-height:1.45;color:#0f172a;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
            <strong style="font-size:13px;">${ev.name}</strong>
            <span style="background:${badgeColor};color:#fff;font-size:10px;font-weight:700;padding:1px 7px;border-radius:999px;">${ev.kindLabel}</span>
          </div>
          <div style="color:#475569;font-size:11px;margin-bottom:6px;">${ev.venue} &middot; ${ev.division}</div>
          <div style="display:grid;grid-template-columns:auto 1fr;gap:2px 8px;font-size:11.5px;">
            <span style="color:#64748b;">Jam:</span><strong>${ev.timeStr} WITA</strong>
            <span style="color:#64748b;">Jarak:</span><strong style="color:${ev.isOutside ? '#dc2626' : '#059669'};">${ev.distance} m ${ev.isOutside ? `(Di luar ${geofenceRadius}m)` : '(Dalam radius)'}</strong>
            <span style="color:#64748b;">Akurasi:</span><strong style="color:${ev.isImprecise ? '#d97706' : '#0f172a'};">${ev.accuracy != null ? `±${ev.accuracy} m` : '-'}</strong>
          </div>
          ${ev.isImprecise ? `<div style="margin-top:6px;padding:4px 6px;border-radius:6px;background:#fef3c7;color:#92400e;font-size:10.5px;font-weight:600;">Lokasi Perkiraan (BTS/Approximate)</div>` : ''}
          ${ev.note ? `<div style="margin-top:4px;color:#64748b;font-size:10.5px;">${ev.note}</div>` : ''}
        </div>
      `;

      const marker = L.marker([ev.lat, ev.lng], {
        icon: createPinIcon(ev.kind, ev.isOutside, ev.initials, Boolean(ev.isActiveBreak)),
        zIndexOffset: ev.isOutside ? 500 : (ev.isActiveBreak ? 350 : 100)
      })
        .bindPopup(popupHtml)
        .on('click', () => setSelectedEventId(ev.id))
        .addTo(group);

      markerMapRef.current.set(ev.id, marker);
    });
  }, [filteredEvents, venueLat, venueLng, geofenceRadius, showRef150]);

  const focusVenue = () => {
    mapRef.current?.flyTo([venueLat, venueLng], 17, { duration: 0.6 });
  };

  const focusEvent = (ev) => {
    setSelectedEventId(ev.id);
    const map = mapRef.current;
    if (!map) return;
    map.flyTo([ev.lat, ev.lng], ev.distance > 400 ? 15 : 18, { duration: 0.65 });
    setTimeout(() => {
      markerMapRef.current.get(ev.id)?.openPopup();
    }, 350);
  };

  return (
    <div className="space-y-4">
      <style>{`
        @keyframes lvMapPulse {
          0% { transform: scale(0.95); opacity: 0.85; }
          100% { transform: scale(1.65); opacity: 0; }
        }
        .lv-custom-pin, .lv-center-pin { background: transparent !important; border: none !important; }
      `}</style>

      {/* Header & Controls */}
      <div
        className="rounded-[20px] p-4 space-y-3"
        style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: 'var(--rz-soft)', color: 'var(--rz-brand)' }}
            >
              <Radio className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold flex items-center gap-2 flex-wrap" style={{ color: 'var(--rz-ink)' }}>
                <span>Live Map Geofence</span>
                <span
                  className="font-mono text-[10.5px] font-bold px-2 py-0.5 rounded-full"
                  style={{ background: 'var(--rz-soft)', color: 'var(--rz-brand)' }}
                >
                  Radius {geofenceRadius} m
                </span>
              </h2>
              <p className="text-[11.5px]" style={{ color: 'var(--rz-ink-muted)' }}>
                Pemantauan lokasi Check-In, Check-Out, dan Istirahat secara real-time.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={selectedDate}
              max={opToday}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl text-[12px] font-semibold font-mono"
              style={{
                background: 'var(--rz-surface-muted)',
                border: '1px solid var(--rz-border)',
                color: 'var(--rz-ink)'
              }}
            />
            <button
              type="button"
              onClick={focusVenue}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-semibold cursor-pointer transition hover:opacity-85"
              style={{ background: 'var(--rz-surface-muted)', border: '1px solid var(--rz-border)', color: 'var(--rz-ink)' }}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>Fokus Venue</span>
            </button>
            <button
              type="button"
              onClick={() => loadDateShifts(selectedDate)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-semibold cursor-pointer transition disabled:opacity-60"
              style={{ background: 'var(--rz-brand)', color: '#fff' }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* KPI Strip (klik untuk filter titik di peta) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {[
            { id: 'ALL', label: 'Total Titik', val: stats.total, color: 'var(--rz-ink)', bg: 'var(--rz-surface-muted)', activeBorder: 'var(--rz-brand)', icon: MapPin },
            { id: 'IN', label: 'On Duty', val: stats.checkIn, color: '#2563eb', bg: 'rgba(37,99,235,0.08)', activeBorder: '#2563eb', icon: LogIn },
            { id: 'OUT', label: 'Off Duty', val: stats.checkOut, color: '#059669', bg: 'rgba(5,150,105,0.08)', activeBorder: '#059669', icon: LogOut },
            { id: 'BREAK', label: 'Istirahat', val: stats.onBreak, sub: stats.breakHistory > 0 ? `+${stats.breakHistory} riwayat` : null, color: '#d97706', bg: 'rgba(217,119,6,0.08)', activeBorder: '#d97706', icon: Coffee },
            { id: 'OUTSIDE', label: `Luar ${geofenceRadius}m`, val: stats.outside, color: '#ef4444', bg: stats.outside > 0 ? 'rgba(239,68,68,0.12)' : 'var(--rz-surface-muted)', activeBorder: '#ef4444', icon: AlertTriangle },
            { id: 'IMPRECISE', label: 'Lokasi Perkiraan', val: stats.imprecise, color: '#d97706', bg: 'var(--rz-surface-muted)', activeBorder: '#d97706', icon: Navigation }
          ].map((k) => {
            const Icon = k.icon;
            const isSelected = typeFilter === k.id;
            return (
              <button
                type="button"
                key={k.id}
                onClick={() => setTypeFilter((prev) => (prev === k.id && k.id !== 'ALL' ? 'ALL' : k.id))}
                className="w-full text-left px-3 py-2 rounded-xl flex items-center justify-between gap-2 cursor-pointer transition hover:opacity-90"
                style={{
                  background: k.bg,
                  border: isSelected ? `2px solid ${k.activeBorder}` : '1px solid var(--rz-border)',
                  boxShadow: isSelected ? `0 0 0 3px ${k.id === 'OUTSIDE' ? 'rgba(239,68,68,0.16)' : 'rgba(59,130,246,0.16)'}` : 'none'
                }}
                title={`Klik untuk menampilkan hanya: ${k.label}`}
              >
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wide truncate" style={{ color: 'var(--rz-ink-muted)' }}>
                    {k.label}
                  </div>
                  <div className="font-mono text-[16px] font-bold tabular-nums leading-tight" style={{ color: k.color }}>
                    {k.val}
                  </div>
                  {k.sub && (
                    <div className="text-[9.5px] font-semibold truncate" style={{ color: 'var(--rz-ink-muted)' }}>
                      {k.sub}
                    </div>
                  )}
                </div>
                <Icon className="w-4 h-4 shrink-0 opacity-75" style={{ color: k.color }} />
              </button>
            );
          })}
        </div>

        {/* Filter Chips */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {['ALL', 'JP Karaoke', 'LuckyCat'].map((v) => (
              <button
                type="button"
                key={v}
                onClick={() => setVenueFilter(v)}
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition"
                style={venueFilter === v
                  ? { background: 'var(--rz-soft)', color: 'var(--rz-brand)', border: '1px solid var(--rz-brand)' }
                  : { background: 'var(--rz-surface-muted)', color: 'var(--rz-ink-muted)', border: '1px solid var(--rz-border)' }}
              >
                {v === 'ALL' ? 'Semua Outlet' : v}
              </button>
            ))}
            <span className="w-px h-4 mx-1" style={{ background: 'var(--rz-border)' }} />
            {[
              { id: 'ALL', label: 'Semua' },
              { id: 'IN', label: 'On Duty' },
              { id: 'OUT', label: 'Off Duty' },
              { id: 'BREAK', label: 'Istirahat' },
              { id: 'OUTSIDE', label: `Luar Radius (${stats.outside})` },
              { id: 'IMPRECISE', label: `Perkiraan (${stats.imprecise})` }
            ].map((t) => (
              <button
                type="button"
                key={t.id}
                onClick={() => setTypeFilter(t.id)}
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition"
                style={typeFilter === t.id
                  ? {
                      background: t.id === 'OUTSIDE' ? 'rgba(239,68,68,0.14)' : 'var(--rz-soft)',
                      color: t.id === 'OUTSIDE' ? '#ef4444' : 'var(--rz-brand)',
                      border: `1px solid ${t.id === 'OUTSIDE' ? '#ef4444' : 'var(--rz-brand)'}`
                    }
                  : { background: 'var(--rz-surface-muted)', color: 'var(--rz-ink-muted)', border: '1px solid var(--rz-border)' }}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Layers className="w-3.5 h-3.5" style={{ color: 'var(--rz-ink-muted)' }} />
            {Object.entries(TILE_LAYERS).map(([k, info]) => (
              <button
                type="button"
                key={k}
                onClick={() => setTileKey(k)}
                className="px-2 py-0.5 rounded-md text-[10.5px] font-semibold cursor-pointer"
                style={tileKey === k
                  ? { background: 'var(--rz-brand)', color: '#fff' }
                  : { background: 'var(--rz-surface-muted)', color: 'var(--rz-ink-muted)', border: '1px solid var(--rz-border)' }}
              >
                {info.label}
              </button>
            ))}
            <label className="inline-flex items-center gap-1.5 text-[11px] ml-1 cursor-pointer" style={{ color: 'var(--rz-ink-muted)' }}>
              <input
                type="checkbox"
                checked={showRef150}
                onChange={(e) => setShowRef150(e.target.checked)}
              />
              <span>Ref 150m</span>
            </label>
          </div>
        </div>
      </div>

      {/* Main Map + Side Outside-Radius Alert Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div
          className="lg:col-span-8 rounded-[20px] overflow-hidden relative"
          style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
        >
          <div ref={mapContainerRef} className="w-full h-[460px] lg:h-[560px] z-0" />
          {/* Legend Overlay */}
          <div
            className="absolute bottom-3 left-3 z-[400] flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl text-[10.5px] font-semibold shadow-md"
            style={{ background: 'rgba(15,23,42,0.88)', color: '#f8fafc', backdropFilter: 'blur(6px)' }}
          >
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-blue-500" />On Duty</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />Off Duty</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-amber-400/50" />Break Aktif</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-700" />B-IN</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-teal-600" />B-OUT</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-red-500" />Luar {geofenceRadius}m</span>
          </div>
        </div>

        {/* Outside-Radius Flagged Staff List */}
        <div
          className="lg:col-span-4 rounded-[20px] p-4 flex flex-col gap-3 max-h-[560px]"
          style={{ background: 'var(--rz-surface)', border: '1px solid var(--rz-border)' }}
        >
          <div className="flex items-center justify-between gap-2 pb-2" style={{ borderBottom: '1px solid var(--rz-border)' }}>
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" style={{ color: outsideEvents.length > 0 ? '#ef4444' : 'var(--rz-ink-muted)' }} />
              <h3 className="text-[13px] font-bold" style={{ color: 'var(--rz-ink)' }}>
                Flag Di Luar {geofenceRadius}m
              </h3>
            </div>
            <span
              className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums"
              style={outsideEvents.length > 0
                ? { background: 'rgba(239,68,68,0.14)', color: '#ef4444' }
                : { background: 'var(--rz-soft)', color: 'var(--rz-brand)' }}
            >
              {outsideEvents.length}
            </span>
          </div>

          <div className="overflow-y-auto space-y-2 pr-1 flex-1">
            {outsideEvents.length === 0 ? (
              <div
                className="p-4 rounded-xl text-center text-[12px]"
                style={{ background: 'var(--rz-surface-muted)', color: 'var(--rz-ink-muted)' }}
              >
                Semua titik GPS berada di dalam radius {geofenceRadius}m.
              </div>
            ) : outsideEvents.map((ev) => (
              <button
                type="button"
                key={ev.id}
                onClick={() => focusEvent(ev)}
                className="w-full text-left p-3 rounded-xl transition cursor-pointer hover:opacity-90 space-y-1"
                style={{
                  background: selectedEventId === ev.id ? 'rgba(239,68,68,0.16)' : 'var(--rz-surface-muted)',
                  border: selectedEventId === ev.id ? '1.5px solid #ef4444' : '1px solid rgba(239,68,68,0.38)'
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-bold truncate" style={{ color: 'var(--rz-ink)' }}>{ev.name}</span>
                  <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-full shrink-0" style={{ background: '#ef4444', color: '#fff' }}>
                    {ev.kindLabel}
                  </span>
                </div>
                <div className="text-[11px]" style={{ color: 'var(--rz-ink-muted)' }}>
                  {ev.venue} &middot; {ev.division} &middot; {ev.timeStr} WITA
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="font-mono text-[10.5px] font-bold" style={{ color: '#ef4444' }}>
                    Jarak: {ev.distance.toLocaleString('id-ID')} m
                  </span>
                  {ev.accuracy != null && (
                    <span
                      className="font-mono text-[10px] px-1.5 py-0.5 rounded-md"
                      style={ev.isImprecise
                        ? { background: 'rgba(217,119,6,0.16)', color: '#d97706' }
                        : { background: 'var(--rz-surface)', color: 'var(--rz-ink-muted)' }}
                    >
                      {ev.isImprecise ? `Perkiraan ±${ev.accuracy}m` : `±${ev.accuracy}m`}
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
