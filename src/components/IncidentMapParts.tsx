import { RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import type { IncidentRecord, UILanguage } from '../../shared/schemas.js';
import { UI_STRINGS } from '../../shared/i18n.js';
export * from './IncidentMapGeometry.js';
export * from './IncidentMapSvg.js';

interface MapControlsBarProps {
  labels: (typeof UI_STRINGS)[UILanguage]['map'];
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetView: () => void;
}

interface MapLegendProps {
  strings: (typeof UI_STRINGS)[UILanguage];
  plottedCount: number;
  unplottedCount: number;
}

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
