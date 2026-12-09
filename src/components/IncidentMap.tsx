import { useMemo, useRef } from 'react';
import { MapPin } from 'lucide-react';
import type { IncidentRecord, UILanguage } from '../../shared/schemas.js';
import { UI_STRINGS } from '../../shared/i18n.js';
import {
  computeViewBox,
  MapControlsBar,
  MapGeographyLayer,
  MapGridAndHubs,
  MapLegend,
  partitionIncidents,
  SelectedIncidentCallout,
  UnplottedIncidentsPanel,
  useMapZoom,
  VerifiedPinsLayer,
} from './IncidentMapParts.js';

interface IncidentMapProps {
  incidents: IncidentRecord[];
  uiLang: UILanguage;
  selectedIncidentId: string | null;
  onSelectIncident: (id: string) => void;
}

/** Interactive sector map displaying verified incident pins and unplotted incident queue. */
export function IncidentMap({
  incidents,
  uiLang,
  selectedIncidentId,
  onSelectIncident,
}: IncidentMapProps) {
  const strings = UI_STRINGS[uiLang];
  const m = strings.map;
  const pinRefs = useRef<Array<SVGGElement | null>>([]);

  // Strict Verified-Only Map Plotting Invariant:
  // Only non-rejected incidents with locationVerified === true && coordinates !== null are plotted.
  const { plottedIncidents, unplottedIncidents } = useMemo(
    () => partitionIncidents(incidents),
    [incidents],
  );
  const selectedIncident = useMemo(
    () => incidents.find((i) => i.id === selectedIncidentId) ?? null,
    [incidents, selectedIncidentId],
  );
  const {
    zoom,
    focusCenter,
    setFocusCenter,
    handleZoomIn,
    handleZoomOut,
    handleResetView,
  } = useMapZoom(selectedIncident);
  const viewBox = useMemo(
    () => computeViewBox(zoom, focusCenter),
    [zoom, focusCenter],
  );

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
        <MapControlsBar
          labels={m}
          zoom={zoom}
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
          onResetView={handleResetView}
        />
      </div>

      <div className="panel-body">
        <div className="map-svg-frame">
          <svg className="map-svg" viewBox={viewBox}>
            <MapGeographyLayer title={strings.aria.sectorMap} />
            <MapGridAndHubs />
            <VerifiedPinsLayer
              plottedIncidents={plottedIncidents}
              selectedIncidentId={selectedIncidentId}
              strings={strings}
              pinRefs={pinRefs}
              onSelectPin={(id, center) => {
                onSelectIncident(id);
                setFocusCenter(center);
              }}
            />
          </svg>
        </div>

        <MapLegend
          strings={strings}
          plottedCount={plottedIncidents.length}
          unplottedCount={unplottedIncidents.length}
        />
        {plottedIncidents.length === 0 && (
          <p className="panel-subtitle">{m.noPlottedPins}</p>
        )}
        <SelectedIncidentCallout
          incident={selectedIncident}
          strings={strings}
        />
        <UnplottedIncidentsPanel
          incidents={unplottedIncidents}
          strings={strings}
          onSelectIncident={onSelectIncident}
        />
      </div>
    </section>
  );
}
