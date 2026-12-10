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
import type { Point } from './IncidentMapParts.js';

interface IncidentMapProps {
  incidents: IncidentRecord[];
  uiLang: UILanguage;
  selectedIncidentId: string | null;
  onSelectIncident: (id: string) => void;
}

/** Panel header with the sector title and zoom controls. */
function MapPanelHeader(props: {
  m: (typeof UI_STRINGS)['en']['map'];
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetView: () => void;
}) {
  return (
    <div className="panel-header">
      <div>
        <h2 id="map-heading" className="panel-title">
          <MapPin size={18} aria-hidden="true" />
          {props.m.heading}
        </h2>
        <p className="panel-subtitle">{props.m.sectorName}</p>
      </div>
      <MapControlsBar
        labels={props.m}
        zoom={props.zoom}
        onZoomIn={props.onZoomIn}
        onZoomOut={props.onZoomOut}
        onResetView={props.onResetView}
      />
    </div>
  );
}

/** SVG frame with geography, grid, and the verified pins layer. */
function MapSvgFrame(props: {
  viewBox: string;
  ariaTitle: string;
  plottedIncidents: IncidentRecord[];
  selectedIncidentId: string | null;
  strings: (typeof UI_STRINGS)[UILanguage];
  pinRefs: React.MutableRefObject<Array<SVGGElement | null>>;
  onSelectPin: (id: string, center: Point) => void;
}) {
  return (
    <div className="map-svg-frame">
      <svg className="map-svg" viewBox={props.viewBox}>
        <MapGeographyLayer title={props.ariaTitle} />
        <MapGridAndHubs />
        <VerifiedPinsLayer
          plottedIncidents={props.plottedIncidents}
          selectedIncidentId={props.selectedIncidentId}
          strings={props.strings}
          pinRefs={props.pinRefs}
          onSelectPin={props.onSelectPin}
        />
      </svg>
    </div>
  );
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
      <MapPanelHeader
        m={m}
        zoom={zoom}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onResetView={handleResetView}
      />

      <div className="panel-body">
        <MapSvgFrame
          viewBox={viewBox}
          ariaTitle={strings.aria.sectorMap}
          plottedIncidents={plottedIncidents}
          selectedIncidentId={selectedIncidentId}
          strings={strings}
          pinRefs={pinRefs}
          onSelectPin={(id, center) => {
            onSelectIncident(id);
            setFocusCenter(center);
          }}
        />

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
