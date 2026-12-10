import type { MutableRefObject } from 'react';
import type { IncidentRecord, UILanguage } from '../../shared/schemas.js';
import { GAZETTEER_PLACES, SECTOR_BOUNDS } from '../../shared/gazetteer.js';
import { UI_STRINGS } from '../../shared/i18n.js';
import {
  ANCHOR_HUB_KEYS,
  GRID_LAT_LINES,
  GRID_LNG_LINES,
  HALDI_RIVER_PATH,
  HOOGHLY_RIVER_PATH,
  LANDMASS_PATH,
  MATLA_CREEK_PATH,
  URGENCY_PIN_GLYPH,
  computePinLayout,
  handlePinKeyDown,
  projectPoint,
  SVG_HEIGHT,
  SVG_WIDTH,
  type Point,
} from './IncidentMapGeometry.js';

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
