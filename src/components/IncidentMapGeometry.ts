import { useState, type KeyboardEvent } from 'react';
import type {
  Coordinates,
  IncidentRecord,
  UrgencyLevel,
} from '../../shared/schemas.js';
import { SECTOR_BOUNDS } from '../../shared/gazetteer.js';

export const SVG_WIDTH = 800;
export const SVG_HEIGHT = 620;
const PAD_X = 48;
const PAD_Y = 44;
const INNER_W = SVG_WIDTH - PAD_X * 2;
const INNER_H = SVG_HEIGHT - PAD_Y * 2;

export interface Point {
  x: number;
  y: number;
}

export const DEFAULT_FOCUS_CENTER: Point = {
  x: SVG_WIDTH / 2,
  y: SVG_HEIGHT / 2,
};

/** Projects geographic coordinates into SVG viewport coordinates. */
export function projectPoint(coords: Coordinates): Point {
  const xRatio =
    (coords.lng - SECTOR_BOUNDS.minLng) /
    (SECTOR_BOUNDS.maxLng - SECTOR_BOUNDS.minLng);
  const yRatio =
    (SECTOR_BOUNDS.maxLat - coords.lat) /
    (SECTOR_BOUNDS.maxLat - SECTOR_BOUNDS.minLat);

  return {
    x: Number((PAD_X + xRatio * INNER_W).toFixed(1)),
    y: Number((PAD_Y + yRatio * INNER_H).toFixed(1)),
  };
}

/** Converts an ordered list of coordinates into an SVG path string. */
export function buildPolyline(points: ReadonlyArray<Coordinates>): string {
  return points
    .map((pt, idx) => {
      const { x, y } = projectPoint(pt);
      return `${idx === 0 ? 'M' : 'L'} ${x} ${y}`;
    })
    .join(' ');
}

// Geographically grounded sector contours derived from SECTOR_BOUNDS
export const LANDMASS_PATH = `${buildPolyline([
  { lat: 23.15, lng: 87.2 },
  { lat: 23.15, lng: 89.05 },
  { lat: 22.15, lng: 89.05 },
  { lat: 21.82, lng: 88.88 },
  { lat: 21.68, lng: 88.45 },
  { lat: 21.65, lng: 88.08 },
  { lat: 21.88, lng: 87.98 },
  { lat: 21.75, lng: 87.75 },
  { lat: 21.61, lng: 87.5 },
  { lat: 21.58, lng: 87.2 },
])} Z`;

export const HOOGHLY_RIVER_PATH = buildPolyline([
  { lat: 23.1, lng: 88.42 },
  { lat: 22.97, lng: 88.43 },
  { lat: 22.77, lng: 88.38 },
  { lat: 22.58, lng: 88.34 },
  { lat: 22.48, lng: 88.24 },
  { lat: 22.19, lng: 88.18 },
  { lat: 21.88, lng: 88.16 },
  { lat: 21.64, lng: 88.09 },
]);

export const MATLA_CREEK_PATH = buildPolyline([
  { lat: 22.45, lng: 88.55 },
  { lat: 22.31, lng: 88.66 },
  { lat: 22.16, lng: 88.81 },
  { lat: 21.88, lng: 88.78 },
]);

export const HALDI_RIVER_PATH = buildPolyline([
  { lat: 22.42, lng: 87.35 },
  { lat: 22.3, lng: 87.92 },
  { lat: 22.07, lng: 88.07 },
  { lat: 22.05, lng: 88.16 },
]);

export const ANCHOR_HUB_KEYS = new Set([
  'salt-lake-sector-v',
  'howrah-station',
  'kalyani',
  'digha',
  'haldia',
  'gosaba',
  'sagar-island',
  'kharagpur',
  'canning',
  'basirhat',
]);

export const GRID_LAT_LINES = [21.75, 22.15, 22.55, 22.95];
export const GRID_LNG_LINES = [87.5, 87.9, 88.3, 88.7];

export const URGENCY_PIN_GLYPH: Record<UrgencyLevel, string> = {
  Critical: '!',
  High: 'H',
  Medium: 'M',
  Low: 'L',
};

const PIN_RADIUS_BY_URGENCY: Record<UrgencyLevel, number> = {
  Critical: 14,
  High: 12.5,
  Medium: 11,
  Low: 11,
};

/** Computes the clamped SVG viewBox attribute string for the current zoom and focus center. */
export function computeViewBox(zoom: number, focusCenter: Point): string {
  if (zoom <= 1) {
    return `0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`;
  }
  const vbW = SVG_WIDTH / zoom;
  const vbH = SVG_HEIGHT / zoom;
  const rawX = focusCenter.x - vbW / 2;
  const rawY = focusCenter.y - vbH / 2;
  const clampedX = Math.max(0, Math.min(SVG_WIDTH - vbW, rawX));
  const clampedY = Math.max(0, Math.min(SVG_HEIGHT - vbH, rawY));
  return `${clampedX.toFixed(1)} ${clampedY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}`;
}

/** Partitions non-rejected incidents into verified plotted pins and unplotted records. */
export function partitionIncidents(incidents: IncidentRecord[]): {
  plottedIncidents: IncidentRecord[];
  unplottedIncidents: IncidentRecord[];
} {
  const plotted: IncidentRecord[] = [];
  const unplotted: IncidentRecord[] = [];

  for (const inc of incidents) {
    if (inc.verificationStatus === 'rejected') continue;
    if (inc.extracted.locationVerified && inc.extracted.coordinates !== null) {
      plotted.push(inc);
    } else {
      unplotted.push(inc);
    }
  }

  return { plottedIncidents: plotted, unplottedIncidents: unplotted };
}

/** Computes jittered SVG coordinates and radius for a verified incident pin. */
export function computePinLayout(
  inc: IncidentRecord,
  idx: number,
  plottedIncidents: IncidentRecord[],
): { cx: number; cy: number; pinRadius: number } | null {
  const coords = inc.extracted.coordinates;
  if (!coords) return null;

  const base = projectPoint(coords);
  const offsetAngle = (idx % 6) * (Math.PI / 3);
  const dupIndex = plottedIncidents
    .slice(0, idx)
    .filter(
      (other) =>
        other.extracted.coordinates?.lat === coords.lat &&
        other.extracted.coordinates?.lng === coords.lng,
    ).length;
  const radiusOffset = dupIndex > 0 ? 11 : 0;

  return {
    cx: base.x + Math.cos(offsetAngle) * radiusOffset,
    cy: base.y + Math.sin(offsetAngle) * radiusOffset,
    pinRadius: PIN_RADIUS_BY_URGENCY[inc.extracted.urgency],
  };
}

/** Handles keyboard activation and roving arrow navigation across map pins. */
export function handlePinKeyDown(
  e: KeyboardEvent<SVGGElement>,
  idx: number,
  total: number,
  onActivate: () => void,
  focusPin: (targetIdx: number) => void,
): void {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    onActivate();
    return;
  }
  if (total <= 1) return;

  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
    e.preventDefault();
    focusPin((idx + 1) % total);
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    e.preventDefault();
    focusPin((idx - 1 + total) % total);
  }
}

/** Manages zoom level and focus center state for the sector map viewport. */
export function useMapZoom(selectedIncident: IncidentRecord | null) {
  const [zoom, setZoom] = useState<number>(1);
  const [focusCenter, setFocusCenter] = useState<Point>(DEFAULT_FOCUS_CENTER);

  const handleZoomIn = () => {
    if (selectedIncident?.extracted.coordinates) {
      setFocusCenter(projectPoint(selectedIncident.extracted.coordinates));
    } else if (zoom === 1) {
      // Focus near Kolkata/Howrah/South 24 Parganas cluster on first zoom if no pin selected
      setFocusCenter(projectPoint({ lat: 22.45, lng: 88.35 }));
    }
    setZoom((prev) => Math.min(2.8, Number((prev * 1.45).toFixed(2))));
  };

  const handleZoomOut = () => {
    setZoom((prev) => {
      const next = prev / 1.45;
      if (next <= 1.05) {
        setFocusCenter(DEFAULT_FOCUS_CENTER);
        return 1;
      }
      return Number(next.toFixed(2));
    });
  };

  const handleResetView = () => {
    setZoom(1);
    setFocusCenter(DEFAULT_FOCUS_CENTER);
  };

  return {
    zoom,
    focusCenter,
    setFocusCenter,
    handleZoomIn,
    handleZoomOut,
    handleResetView,
  };
}
