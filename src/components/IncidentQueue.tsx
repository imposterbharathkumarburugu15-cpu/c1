import { useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import type {
  IncidentRecord,
  QueueStats,
  UILanguage,
  VerifyAction,
} from '../../shared/schemas.js';
import { UI_STRINGS } from '../../shared/i18n.js';
import { IncidentCard } from './IncidentCard.js';

export type QueueFilter =
  'all' | 'pending' | 'criticalHigh' | 'verified' | 'rejected';

interface IncidentQueueProps {
  incidents: IncidentRecord[];
  stats: QueueStats | null;
  uiLang: UILanguage;
  isLoading: boolean;
  loadError: string | null;
  selectedIncidentId: string | null;
  onSelectIncident: (id: string) => void;
  onVerifyIncident: (id: string, payload: VerifyAction) => Promise<void>;
  onInspectPipeline: (incident: IncidentRecord, triggerEl: HTMLElement) => void;
  onRetryLoad: () => void;
}

type QueueStrings = (typeof UI_STRINGS)['en']['queue'];
type QueueAllStrings = (typeof UI_STRINGS)['en'];

interface QueueCounts {
  all: number;
  pending: number;
  criticalHigh: number;
  verified: number;
  rejected: number;
}

/** Counts records per queue filter, mirroring the filter predicates below. */
function computeQueueCounts(incidents: IncidentRecord[]): QueueCounts {
  const all = incidents.length;
  const pending = incidents.filter(
    (i) => i.needsVerification || i.verificationStatus === 'pending',
  ).length;
  const criticalHigh = incidents.filter(
    (i) =>
      i.verificationStatus !== 'rejected' &&
      (i.extracted.urgency === 'Critical' || i.extracted.urgency === 'High'),
  ).length;
  const verified = incidents.filter(
    (i) =>
      i.verificationStatus === 'confirmed' || i.verificationStatus === 'edited',
  ).length;
  const rejected = incidents.filter(
    (i) => i.verificationStatus === 'rejected',
  ).length;
  return { all, pending, criticalHigh, verified, rejected };
}

/** Checks whether a record passes the active tab filter. */
function matchesQueueFilter(
  item: IncidentRecord,
  activeFilter: QueueFilter,
): boolean {
  if (activeFilter === 'pending') {
    return item.needsVerification || item.verificationStatus === 'pending';
  }
  if (activeFilter === 'criticalHigh') {
    return (
      item.verificationStatus !== 'rejected' &&
      (item.extracted.urgency === 'Critical' ||
        item.extracted.urgency === 'High')
    );
  }
  if (activeFilter === 'verified') {
    return (
      item.verificationStatus === 'confirmed' ||
      item.verificationStatus === 'edited'
    );
  }
  if (activeFilter === 'rejected') {
    return item.verificationStatus === 'rejected';
  }
  return true;
}

/** Case-insensitive full-text match across the record's operator fields. */
function matchesSearchQuery(item: IncidentRecord, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return true;
  const haystack = [
    item.maskedText,
    item.extracted.location ?? '',
    item.extracted.reason,
    item.extracted.resourcesNeeded.join(' '),
    item.extracted.injuries?.join(' ') ?? '',
  ]
    .join(' ')
    .toLowerCase();
  return haystack.includes(query);
}

function buildFilterOptions(
  q: QueueStrings,
  counts: QueueCounts,
): ReadonlyArray<{ key: QueueFilter; label: string; count: number }> {
  return [
    { key: 'all', label: q.filters.all, count: counts.all },
    { key: 'pending', label: q.filters.pending, count: counts.pending },
    {
      key: 'criticalHigh',
      label: q.filters.criticalHigh,
      count: counts.criticalHigh,
    },
    { key: 'verified', label: q.filters.verified, count: counts.verified },
    { key: 'rejected', label: q.filters.rejected, count: counts.rejected },
  ];
}

/** Header badge strip with live total and pending-verification counters. */
function QueueBadgeStrip(props: {
  q: QueueStrings;
  stats: QueueStats | null;
  counts: QueueCounts;
  filteredCount: number;
}) {
  return (
    <div className="badge-strip tabular-nums" aria-live="polite">
      <span className="badge badge-neutral">
        {props.q.filters.all}: {props.stats?.total ?? props.counts.all}
      </span>
      <span className="badge badge-status--pending">
        {props.q.filters.pending}:{' '}
        {props.stats?.pendingVerification ?? props.counts.pending}
      </span>
      <span className="sr-only">
        {props.filteredCount} / {props.counts.all}
      </span>
    </div>
  );
}

/** One roving-tabindex filter tab button. */
function FilterTabButton(props: {
  tab: { key: QueueFilter; label: string; count: number };
  selected: boolean;
  idx: number;
  tabRefs: React.MutableRefObject<Array<HTMLButtonElement | null>>;
  onSelect: (key: QueueFilter) => void;
  onKeyDown: (
    event: React.KeyboardEvent<HTMLButtonElement>,
    idx: number,
  ) => void;
}) {
  return (
    <button
      key={props.tab.key}
      id={`filter-tab-${props.tab.key}`}
      ref={(el) => {
        props.tabRefs.current[props.idx] = el;
      }}
      type="button"
      role="tab"
      aria-selected={props.selected}
      aria-controls="incident-queue-list"
      tabIndex={props.selected ? 0 : -1}
      className={`filter-tab ${props.selected ? 'filter-tab--active' : ''}`}
      onClick={() => props.onSelect(props.tab.key)}
      onKeyDown={(e) => props.onKeyDown(e, props.idx)}
    >
      <span>{props.tab.label}</span>
      <span className="filter-count tabular-nums">{props.tab.count}</span>
    </button>
  );
}

/** Roving-tabindex arrow/Home/End resolution for the filter tablist. */
function resolveNextTabIndex(
  key: string,
  idx: number,
  total: number,
): number | null {
  if (key === 'ArrowRight') return (idx + 1) % total;
  if (key === 'ArrowLeft') return (idx - 1 + total) % total;
  if (key === 'Home') return 0;
  if (key === 'End') return total - 1;
  return null;
}

/** Toolbar: roving-tabindex filter tablist plus the search box. */
function QueueToolbar(props: {
  strings: QueueAllStrings;
  filterOptions: ReadonlyArray<{
    key: QueueFilter;
    label: string;
    count: number;
  }>;
  activeFilter: QueueFilter;
  onTabSelect: (key: QueueFilter) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
}) {
  const q = props.strings.queue;
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    idx: number,
  ) => {
    const nextIdx = resolveNextTabIndex(
      event.key,
      idx,
      props.filterOptions.length,
    );
    if (nextIdx === null) return;
    event.preventDefault();
    const targetTab = props.filterOptions[nextIdx];
    if (targetTab) {
      props.onTabSelect(targetTab.key);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div className="queue-toolbar">
      <div
        className="filter-tabs-row"
        role="tablist"
        aria-label={props.strings.aria.filterTabs}
      >
        {props.filterOptions.map((tab, idx) => (
          <FilterTabButton
            key={tab.key}
            tab={tab}
            selected={props.activeFilter === tab.key}
            idx={idx}
            tabRefs={tabRefs}
            onSelect={props.onTabSelect}
            onKeyDown={handleTabKeyDown}
          />
        ))}
      </div>
      <QueueSearchBox
        placeholder={q.searchPlaceholder}
        value={props.searchQuery}
        onChange={props.onSearchChange}
      />
    </div>
  );
}

/** Screen-reader-labeled search input for filtering the queue. */
function QueueSearchBox(props: {
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="search-box-wrap">
      <Search size={16} className="search-icon" aria-hidden="true" />
      <label htmlFor="queue-search-input" className="sr-only">
        {props.placeholder}
      </label>
      <input
        id="queue-search-input"
        type="search"
        className="search-input"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && props.value) {
            e.preventDefault();
            props.onChange('');
          }
        }}
        aria-keyshortcuts="Escape"
        placeholder={props.placeholder}
      />
    </div>
  );
}

/** List body: error alert, loading/empty states, or the filtered cards. */
function QueueListBody(props: {
  strings: QueueAllStrings;
  uiLang: UILanguage;
  filteredIncidents: IncidentRecord[];
  isLoading: boolean;
  incidentsLength: number;
  loadError: string | null;
  selectedIncidentId: string | null;
  onSelectIncident: (id: string) => void;
  onVerifyIncident: (id: string, payload: VerifyAction) => Promise<void>;
  onInspectPipeline: (incident: IncidentRecord, triggerEl: HTMLElement) => void;
  onRetryLoad: () => void;
}) {
  const q = props.strings.queue;
  return (
    <div aria-busy={props.isLoading}>
      {props.loadError && (
        <div className="status-message status-message--error" role="alert">
          <div>{props.loadError}</div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={props.onRetryLoad}
          >
            Retry
          </button>
        </div>
      )}

      {props.isLoading && props.incidentsLength === 0 ? (
        <div className="empty-state-box" role="status">
          <p className="empty-state-title">
            {props.strings.ingestion.submitting}
          </p>
        </div>
      ) : props.filteredIncidents.length === 0 ? (
        <div className="empty-state-box" role="status">
          <p className="empty-state-title">{q.emptyState}</p>
        </div>
      ) : (
        props.filteredIncidents.map((incident) => (
          <IncidentCard
            key={incident.id}
            incident={incident}
            uiLang={props.uiLang}
            isSelected={incident.id === props.selectedIncidentId}
            onSelect={props.onSelectIncident}
            onVerify={props.onVerifyIncident}
            onInspectPipeline={props.onInspectPipeline}
          />
        ))
      )}
    </div>
  );
}

/** Panel heading plus live badge strip. */
function QueuePanelHeader(props: {
  q: QueueStrings;
  stats: QueueStats | null;
  counts: QueueCounts;
  filteredCount: number;
}) {
  return (
    <div className="panel-header">
      <div>
        <h2 id="queue-heading" className="panel-title">
          {props.q.heading}
        </h2>
      </div>
      <QueueBadgeStrip
        q={props.q}
        stats={props.stats}
        counts={props.counts}
        filteredCount={props.filteredCount}
      />
    </div>
  );
}

export function IncidentQueue({
  incidents,
  stats,
  uiLang,
  isLoading,
  loadError,
  selectedIncidentId,
  onSelectIncident,
  onVerifyIncident,
  onInspectPipeline,
  onRetryLoad,
}: IncidentQueueProps) {
  const strings = UI_STRINGS[uiLang];
  const q = strings.queue;

  const [activeFilter, setActiveFilter] = useState<QueueFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const counts = useMemo(() => computeQueueCounts(incidents), [incidents]);

  const filteredIncidents = useMemo(
    () =>
      incidents.filter(
        (item) =>
          matchesQueueFilter(item, activeFilter) &&
          matchesSearchQuery(item, searchQuery),
      ),
    [incidents, activeFilter, searchQuery],
  );

  const filterOptions = buildFilterOptions(q, counts);

  return (
    <section className="panel" aria-labelledby="queue-heading">
      <QueuePanelHeader
        q={q}
        stats={stats}
        counts={counts}
        filteredCount={filteredIncidents.length}
      />

      <QueueToolbar
        strings={strings}
        filterOptions={filterOptions}
        activeFilter={activeFilter}
        onTabSelect={setActiveFilter}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <div
        id="incident-queue-list"
        className="queue-list"
        role="tabpanel"
        aria-labelledby={`filter-tab-${activeFilter}`}
      >
        <QueueListBody
          strings={strings}
          uiLang={uiLang}
          filteredIncidents={filteredIncidents}
          isLoading={isLoading}
          incidentsLength={incidents.length}
          loadError={loadError}
          selectedIncidentId={selectedIncidentId}
          onSelectIncident={onSelectIncident}
          onVerifyIncident={onVerifyIncident}
          onInspectPipeline={onInspectPipeline}
          onRetryLoad={onRetryLoad}
        />
      </div>
    </section>
  );
}
