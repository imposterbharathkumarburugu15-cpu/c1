import { useState, type KeyboardEvent, type MutableRefObject } from 'react';
import { RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import type {
  Coordinates,
  IncidentRecord,
  UILanguage,
  UrgencyLevel,
} from '../../shared/schemas.js';
import { GAZETTEER_PLACES, SECTOR_BOUNDS } from '../../shared/gazetteer.js';
import { UI_STRINGS } from '../../shared/i18n.js';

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
const LANDMASS_PATH = `${buildPolyline([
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

const HOOGHLY_RIVER_PATH = buildPolyline([
  { lat: 23.1, lng: 88.42 },
  { lat: 22.97, lng: 88.43 },
  { lat: 22.77, lng: 88.38 },
  { lat: 22.58, lng: 88.34 },
  { lat: 22.48, lng: 88.24 },
  { lat: 22.19, lng: 88.18 },
  { lat: 21.88, lng: 88.16 },
  { lat: 21.64, lng: 88.09 },
]);

const MATLA_CREEK_PATH = buildPolyline([
  { lat: 22.45, lng: 88.55 },
  { lat: 22.31, lng: 88.66 },
  { lat: 22.16, lng: 88.81 },
  { lat: 21.88, lng: 88.78 },
]);

const HALDI_RIVER_PATH = buildPolyline([
  { lat: 22.42, lng: 87.35 },
  { lat: 22.3, lng: 87.92 },
  { lat: 22.07, lng: 88.07 },
  { lat: 22.05, lng: 88.16 },
]);

const ANCHOR_HUB_KEYS = new Set([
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

const GRID_LAT_LINES = [21.75, 22.15, 22.55, 22.95];
const GRID_LNG_LINES = [87.5, 87.9, 88.3, 88.7];

const URGENCY_PIN_GLYPH: Record<UrgencyLevel, string> = {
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

interface MapControlsBarProps {
  labels: (typeof UI_STRINGS)[UILanguage]['map'];
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetView: () => void;
}

/** Renders the zoom-in, zoom-out, and reset-view toolbar buttons for the map. */
export function MapControlsBar({
  labels,
  zoom,
  onZoomIn,
  onZoomOut,
  onResetView,
}: MapControlsBarProps) {
  return (
    <div className="map-controls-bar">
      <button
        type="button"
        className="btn btn-sm"
        onClick={onZoomIn}
        aria-label={labels.zoomIn}
        title={labels.zoomIn}
      >
        <ZoomIn size={15} aria-hidden="true" />
        {labels.zoomIn}
      </button>
      <button
        type="button"
        className="btn btn-sm"
        onClick={onZoomOut}
        disabled={zoom <= 1}
        aria-label={labels.zoomOut}
        title={labels.zoomOut}
      >
        <ZoomOut size={15} aria-hidden="true" />
        {labels.zoomOut}
      </button>
      <button
        type="button"
        className="btn btn-sm"
        onClick={onResetView}
        disabled={zoom <= 1}
        aria-label={labels.resetView}
        title={labels.resetView}
      >
        <RotateCcw size={15} aria-hidden="true" />
        {labels.resetView}
      </button>
    </div>
  );
}

/** Renders the static SVG sea, landmass, rivers, and district labels. */
export function MapGeographyLayer({ title }: { title: string }) {
  return (
    <>
      <title>{title}</title>
      <rect
        x={0}
        y={0}
        width={SVG_WIDTH}
        height={SVG_HEIGHT}
        className="map-sea"
      />
      <path d={LANDMASS_PATH} className="map-land" />
      <path d={HOOGHLY_RIVER_PATH} className="map-river" />
      <path d={MATLA_CREEK_PATH} className="map-river" />
      <path d={HALDI_RIVER_PATH} className="map-river" />
      <text x={545} y={135} className="map-district-label">
        NORTH 24 PARGANAS
      </text>
      <text x={535} y={425} className="map-district-label">
        SOUTH 24 PARGANAS
      </text>
      <text x={115} y={405} className="map-district-label">
        MEDINIPUR COAST
      </text>
      <text x={450} y={565} className="map-district-label">
        BAY OF BENGAL
      </text>
    </>
  );
}

/** Renders the SVG coordinate graticule and gazetteer anchor hub markers. */
export function MapGridAndHubs() {
  return (
    <>
      {GRID_LAT_LINES.map((lat) => {
        const p1 = projectPoint({ lat, lng: SECTOR_BOUNDS.minLng });
        const p2 = projectPoint({ lat, lng: SECTOR_BOUNDS.maxLng });
        return (
          <line
            key={`lat-${lat}`}
            x1={p1.x}
            y1={p1.y}
            x2={p2.x}
            y2={p2.y}
            className="map-grid-line"
          />
        );
      })}
      {GRID_LNG_LINES.map((lng) => {
        const p1 = projectPoint({ lat: SECTOR_BOUNDS.maxLat, lng });
        const p2 = projectPoint({ lat: SECTOR_BOUNDS.minLat, lng });
        return (
          <line
            key={`lng-${lng}`}
            x1={p1.x}
            y1={p1.y}
            x2={p2.x}
            y2={p2.y}
            className="map-grid-line"
          />
        );
      })}
      {GAZETTEER_PLACES.filter((place) =>
        ANCHOR_HUB_KEYS.has(place.canonicalKey),
      ).map((place) => {
        const { x, y } = projectPoint(place.coordinates);
        return (
          <g key={place.canonicalKey}>
            <circle cx={x} cy={y} r={3} className="map-place-dot" />
            <text x={x + 6} y={y + 3} className="map-place-label">
              {place.name}
            </text>
          </g>
        );
      })}
    </>
  );
}

interface VerifiedPinProps {
  incident: IncidentRecord;
  idx: number;
  total: number;
  layout: { cx: number; cy: number; pinRadius: number };
  isSelected: boolean;
  strings: (typeof UI_STRINGS)[UILanguage];
  setPinRef: (el: SVGGElement | null) => void;
  focusPin: (targetIdx: number) => void;
  onActivate: (center: Point) => void;
}

/** Shared SVG shapes for one pin: hit area, rings, critical halo, glyph. */
function PinShape(props: {
  cx: number;
  cy: number;
  pinRadius: number;
  urgency: string;
  glyph: string | number;
}) {
  return (
    <>
      <circle cx={props.cx} cy={props.cy} r={26} className="map-pin-hit" />
      <circle
        cx={props.cx}
        cy={props.cy}
        r={props.pinRadius + 5}
        className="map-pin-focus-ring"
      />
      {props.urgency === 'Critical' && (
        <circle
          cx={props.cx}
          cy={props.cy}
          r={props.pinRadius + 2.5}
          className="map-pin-critical-halo"
        />
      )}
      <circle
        cx={props.cx}
        cy={props.cy}
        r={props.pinRadius}
        className={`map-pin-circle map-pin-circle--${props.urgency}`}
      />
      <text x={props.cx} y={props.cy} className="map-pin-count tabular-nums">
        {props.glyph}
      </text>
    </>
  );
}

/** Renders an accessible, interactive SVG pin for a verified incident. */
export function VerifiedPin({
  incident,
  idx,
  total,
  layout,
  isSelected,
  strings,
  setPinRef,
  focusPin,
  onActivate,
}: VerifiedPinProps) {
  const { cx, cy, pinRadius } = layout;
  const urgency = incident.extracted.urgency;
  const ariaLabel = `${strings.map.pinAriaPrefix} ${incident.extracted.location ?? ''}, ${strings.urgency[urgency]}, ${strings.queue.priorityScoreLabel} ${Math.round(incident.priorityScore)}`;
  const glyph =
    incident.mergedCount > 1
      ? incident.mergedCount
      : URGENCY_PIN_GLYPH[urgency];

  return (
    <g
      ref={setPinRef}
      className={`map-pin-group ${isSelected ? 'map-pin-group--selected' : ''}`}
      tabIndex={0}
      role="button"
      aria-label={ariaLabel}
      aria-pressed={isSelected}
      onClick={() => onActivate({ x: cx, y: cy })}
      onKeyDown={(e) =>
        handlePinKeyDown(
          e,
          idx,
          total,
          () => onActivate({ x: cx, y: cy }),
          focusPin,
        )
      }
    >
      <PinShape
        cx={cx}
        cy={cy}
        pinRadius={pinRadius}
        urgency={urgency}
        glyph={glyph}
      />
    </g>
  );
}

interface MapLegendProps {
  strings: (typeof UI_STRINGS)[UILanguage];
  plottedCount: number;
  unplottedCount: number;
}

/** Renders the urgency and verification status legend below the map. */
export function MapLegend({
  strings,
  plottedCount,
  unplottedCount,
}: MapLegendProps) {
  const m = strings.map;
  return (
    <div className="map-legend">
      <span className="legend-item">
        <span className="legend-swatch legend-swatch--verified">!</span>
        <span>{strings.urgency.Critical}</span>
      </span>
      <span className="legend-item">
        <span className="legend-swatch legend-swatch--high">H</span>
        <span>{strings.urgency.High}</span>
      </span>
      <span className="legend-item">
        <span className="legend-swatch legend-swatch--medium">M</span>
        <span>{strings.urgency.Medium}</span>
      </span>
      <span className="legend-item">
        <span className="legend-swatch legend-swatch--low">L</span>
        <span>{strings.urgency.Low}</span>
      </span>
      <span className="legend-item">
        <span className="legend-swatch legend-swatch--verified" />
        <span>
          {m.legendVerified} ({plottedCount})
        </span>
      </span>
      <span className="legend-item">
        <span className="legend-swatch legend-swatch--unplotted" />
        <span>
          {m.legendUnplotted} ({unplottedCount})
        </span>
      </span>
    </div>
  );
}

interface SelectedIncidentCalloutProps {
  incident: IncidentRecord | null;
  strings: (typeof UI_STRINGS)[UILanguage];
}

/** Renders a status callout for the currently selected verified incident. */
export function SelectedIncidentCallout({
  incident,
  strings,
}: SelectedIncidentCalloutProps) {
  if (
    !incident ||
    !incident.extracted.locationVerified ||
    !incident.extracted.coordinates
  ) {
    return null;
  }
  return (
    <div className="map-selected-callout" role="status">
      <strong>
        {incident.extracted.location} ·{' '}
        {strings.urgency[incident.extracted.urgency]}
      </strong>
      <div>{incident.extracted.reason}</div>
    </div>
  );
}

interface UnplottedIncidentsPanelProps {
  incidents: IncidentRecord[];
  strings: (typeof UI_STRINGS)[UILanguage];
  onSelectIncident: (id: string) => void;
}

/** Renders the list of unplotted incidents lacking verified coordinates. */
export function UnplottedIncidentsPanel({
  incidents,
  strings,
  onSelectIncident,
}: UnplottedIncidentsPanelProps) {
  const m = strings.map;
  return (
    <div className="unlocated-panel">
      <h3 className="unlocated-heading">
        <span>{m.unlocatedHeading}</span>
        <span className="badge badge-unverified tabular-nums">
          {incidents.length}
        </span>
      </h3>
      {incidents.length === 0 ? (
        <p className="panel-subtitle">{m.unlocatedEmpty}</p>
      ) : (
        <ul className="unlocated-list">
          {incidents.map((inc) => (
            <li key={inc.id} className="unlocated-item">
              <button
                type="button"
                className="unlocated-item-btn"
                onClick={() => onSelectIncident(inc.id)}
              >
                <span>
                  <strong>{strings.urgency[inc.extracted.urgency]}</strong> ·{' '}
                  {inc.extracted.location
                    ? `${inc.extracted.location} (${strings.queue.locationUnverifiedBadge})`
                    : strings.queue.locationMissing}
                </span>
                <span>{inc.maskedText}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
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

interface VerifiedPinsLayerProps {
  plottedIncidents: IncidentRecord[];
  selectedIncidentId: string | null;
  strings: (typeof UI_STRINGS)[UILanguage];
  pinRefs: MutableRefObject<Array<SVGGElement | null>>;
  onSelectPin: (id: string, center: Point) => void;
}

/** Renders all verified incident pins inside the SVG map layer. */
export function VerifiedPinsLayer({
  plottedIncidents,
  selectedIncidentId,
  strings,
  pinRefs,
  onSelectPin,
}: VerifiedPinsLayerProps) {
  return (
    <>
      {plottedIncidents.map((inc, idx) => {
        const layout = computePinLayout(inc, idx, plottedIncidents);
        if (!layout) return null;
        return (
          <VerifiedPin
            key={inc.id}
            incident={inc}
            idx={idx}
            total={plottedIncidents.length}
            layout={layout}
            isSelected={inc.id === selectedIncidentId}
            strings={strings}
            setPinRef={(el) => {
              pinRefs.current[idx] = el;
            }}
            focusPin={(targetIdx) => pinRefs.current[targetIdx]?.focus()}
            onActivate={(center) => onSelectPin(inc.id, center)}
          />
        );
      })}
    </>
  );
}
