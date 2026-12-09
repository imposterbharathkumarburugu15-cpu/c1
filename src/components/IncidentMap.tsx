import { useMemo, useRef, useState } from 'react';
import { MapPin, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import type {
  Coordinates,
  IncidentRecord,
  UILanguage,
  UrgencyLevel,
} from '../../shared/schemas.js';
import { GAZETTEER_PLACES, SECTOR_BOUNDS } from '../../shared/gazetteer.js';
import { UI_STRINGS } from '../../shared/i18n.js';

interface IncidentMapProps {
  incidents: IncidentRecord[];
  uiLang: UILanguage;
  selectedIncidentId: string | null;
  onSelectIncident: (id: string) => void;
}

const SVG_WIDTH = 800;
const SVG_HEIGHT = 620;
const PAD_X = 48;
const PAD_Y = 44;
const INNER_W = SVG_WIDTH - PAD_X * 2;
const INNER_H = SVG_HEIGHT - PAD_Y * 2;

function projectPoint(coords: Coordinates): { x: number; y: number } {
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

function buildPolyline(points: ReadonlyArray<Coordinates>): string {
  return points
    .map((pt, idx) => {
      const { x, y } = projectPoint(pt);
      return `${idx === 0 ? 'M' : 'L'} ${x} ${y}`;
    })
    .join(' ');
}

// Geographically grounded sector contours derived from SECTOR_BOUNDS
const LANDMASS_PATH = (() => {
  const pts: Coordinates[] = [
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
  ];
  return `${buildPolyline(pts)} Z`;
})();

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

const URGENCY_PIN_GLYPH: Record<UrgencyLevel, string> = {
  Critical: '!',
  High: 'H',
  Medium: 'M',
  Low: 'L',
};

export function IncidentMap({
  incidents,
  uiLang,
  selectedIncidentId,
  onSelectIncident,
}: IncidentMapProps) {
  const strings = UI_STRINGS[uiLang];
  const m = strings.map;

  const [zoom, setZoom] = useState<number>(1);
  const [focusCenter, setFocusCenter] = useState<{ x: number; y: number }>({
    x: SVG_WIDTH / 2,
    y: SVG_HEIGHT / 2,
  });
  const pinRefs = useRef<Array<SVGGElement | null>>([]);

  // Strict Verified-Only Map Plotting Invariant:
  // Only non-rejected incidents with locationVerified === true && coordinates !== null are plotted.
  const { plottedIncidents, unplottedIncidents } = useMemo(() => {
    const plotted: IncidentRecord[] = [];
    const unplotted: IncidentRecord[] = [];

    for (const inc of incidents) {
      if (inc.verificationStatus === 'rejected') continue;
      if (
        inc.extracted.locationVerified &&
        inc.extracted.coordinates !== null
      ) {
        plotted.push(inc);
      } else {
        unplotted.push(inc);
      }
    }

    return { plottedIncidents: plotted, unplottedIncidents: unplotted };
  }, [incidents]);

  const selectedIncident = useMemo(
    () => incidents.find((i) => i.id === selectedIncidentId) ?? null,
    [incidents, selectedIncidentId],
  );

  // Compute SVG viewBox purely as attribute (zero inline style)
  const viewBox = useMemo(() => {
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
  }, [zoom, focusCenter]);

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
        setFocusCenter({ x: SVG_WIDTH / 2, y: SVG_HEIGHT / 2 });
        return 1;
      }
      return Number(next.toFixed(2));
    });
  };

  const handleResetView = () => {
    setZoom(1);
    setFocusCenter({ x: SVG_WIDTH / 2, y: SVG_HEIGHT / 2 });
  };

  const gridLatLines = [21.75, 22.15, 22.55, 22.95];
  const gridLngLines = [87.5, 87.9, 88.3, 88.7];

  return (
    <section className="panel" aria-labelledby="map-heading">
      <div className="panel-header">
        <div>
          <h2 id="map-heading" className="panel-title">
            <MapPin size={18} aria-hidden="true" />
            {m.heading}
          </h2>
          <p className="panel-subtitle">{m.sectorName}</p>
        </div>

        <div className="map-controls-bar">
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleZoomIn}
            aria-label={m.zoomIn}
            title={m.zoomIn}
          >
            <ZoomIn size={15} aria-hidden="true" />
            {m.zoomIn}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleZoomOut}
            disabled={zoom <= 1}
            aria-label={m.zoomOut}
            title={m.zoomOut}
          >
            <ZoomOut size={15} aria-hidden="true" />
            {m.zoomOut}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleResetView}
            disabled={zoom <= 1}
            aria-label={m.resetView}
            title={m.resetView}
          >
            <RotateCcw size={15} aria-hidden="true" />
            {m.resetView}
          </button>
        </div>
      </div>

      <div className="panel-body">
        <div className="map-svg-frame">
          <svg className="map-svg" viewBox={viewBox}>
            <title>{strings.aria.sectorMap}</title>
            <rect
              x={0}
              y={0}
              width={SVG_WIDTH}
              height={SVG_HEIGHT}
              className="map-sea"
            />
            <path d={LANDMASS_PATH} className="map-land" />

            {gridLatLines.map((lat) => {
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

            {gridLngLines.map((lng) => {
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

            {plottedIncidents.map((inc, idx) => {
              const coords = inc.extracted.coordinates;
              if (!coords) return null;

              const base = projectPoint(coords);
              // Deterministic micro-jitter when multiple unmerged incidents share exact coordinates
              const offsetAngle = (idx % 6) * (Math.PI / 3);
              const dupIndex = plottedIncidents
                .slice(0, idx)
                .filter(
                  (other) =>
                    other.extracted.coordinates?.lat === coords.lat &&
                    other.extracted.coordinates?.lng === coords.lng,
                ).length;
              const radiusOffset = dupIndex > 0 ? 11 : 0;
              const cx = base.x + Math.cos(offsetAngle) * radiusOffset;
              const cy = base.y + Math.sin(offsetAngle) * radiusOffset;

              const isSelected = inc.id === selectedIncidentId;
              const pinRadius =
                inc.extracted.urgency === 'Critical'
                  ? 14
                  : inc.extracted.urgency === 'High'
                    ? 12.5
                    : 11;

              const ariaLabel = `${m.pinAriaPrefix} ${inc.extracted.location ?? ''}, ${strings.urgency[inc.extracted.urgency]}, ${strings.queue.priorityScoreLabel} ${Math.round(inc.priorityScore)}`;

              return (
                <g
                  key={inc.id}
                  ref={(el) => {
                    pinRefs.current[idx] = el;
                  }}
                  className={`map-pin-group ${isSelected ? 'map-pin-group--selected' : ''}`}
                  tabIndex={0}
                  role="button"
                  aria-label={ariaLabel}
                  aria-pressed={isSelected}
                  onClick={() => {
                    onSelectIncident(inc.id);
                    setFocusCenter({ x: cx, y: cy });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectIncident(inc.id);
                      setFocusCenter({ x: cx, y: cy });
                    } else if (
                      e.key === 'ArrowRight' ||
                      e.key === 'ArrowDown'
                    ) {
                      if (plottedIncidents.length > 1) {
                        e.preventDefault();
                        const nextIdx = (idx + 1) % plottedIncidents.length;
                        pinRefs.current[nextIdx]?.focus();
                      }
                    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                      if (plottedIncidents.length > 1) {
                        e.preventDefault();
                        const prevIdx =
                          (idx - 1 + plottedIncidents.length) %
                          plottedIncidents.length;
                        pinRefs.current[prevIdx]?.focus();
                      }
                    }
                  }}
                >
                  <circle cx={cx} cy={cy} r={26} className="map-pin-hit" />
                  <circle
                    cx={cx}
                    cy={cy}
                    r={pinRadius + 5}
                    className="map-pin-focus-ring"
                  />
                  {inc.extracted.urgency === 'Critical' && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={pinRadius + 2.5}
                      className="map-pin-critical-halo"
                    />
                  )}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={pinRadius}
                    className={`map-pin-circle map-pin-circle--${inc.extracted.urgency}`}
                  />
                  <text x={cx} y={cy} className="map-pin-count tabular-nums">
                    {inc.mergedCount > 1
                      ? inc.mergedCount
                      : URGENCY_PIN_GLYPH[inc.extracted.urgency]}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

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
              {m.legendVerified} ({plottedIncidents.length})
            </span>
          </span>
          <span className="legend-item">
            <span className="legend-swatch legend-swatch--unplotted" />
            <span>
              {m.legendUnplotted} ({unplottedIncidents.length})
            </span>
          </span>
        </div>

        {plottedIncidents.length === 0 && (
          <p className="panel-subtitle">{m.noPlottedPins}</p>
        )}

        {selectedIncident &&
          selectedIncident.extracted.locationVerified &&
          selectedIncident.extracted.coordinates && (
            <div className="map-selected-callout" role="status">
              <strong>
                {selectedIncident.extracted.location} ·{' '}
                {strings.urgency[selectedIncident.extracted.urgency]}
              </strong>
              <div>{selectedIncident.extracted.reason}</div>
            </div>
          )}

        <div className="unlocated-panel">
          <h3 className="unlocated-heading">
            <span>{m.unlocatedHeading}</span>
            <span className="badge badge-unverified tabular-nums">
              {unplottedIncidents.length}
            </span>
          </h3>

          {unplottedIncidents.length === 0 ? (
            <p className="panel-subtitle">{m.unlocatedEmpty}</p>
          ) : (
            <ul className="unlocated-list">
              {unplottedIncidents.map((inc) => (
                <li key={inc.id} className="unlocated-item">
                  <button
                    type="button"
                    className="unlocated-item-btn"
                    onClick={() => onSelectIncident(inc.id)}
                  >
                    <span>
                      <strong>{strings.urgency[inc.extracted.urgency]}</strong>{' '}
                      ·{' '}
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
      </div>
    </section>
  );
}
