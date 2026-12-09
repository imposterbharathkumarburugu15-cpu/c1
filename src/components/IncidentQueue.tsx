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
  | 'all'
  | 'pending'
  | 'criticalHigh'
  | 'verified'
  | 'rejected';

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
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const counts = useMemo(() => {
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
        i.verificationStatus === 'confirmed' ||
        i.verificationStatus === 'edited',
    ).length;
    const rejected = incidents.filter(
      (i) => i.verificationStatus === 'rejected',
    ).length;

    return { all, pending, criticalHigh, verified, rejected };
  }, [incidents]);

  const filteredIncidents = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return incidents.filter((item) => {
      if (activeFilter === 'pending') {
        if (!item.needsVerification && item.verificationStatus !== 'pending') {
          return false;
        }
      } else if (activeFilter === 'criticalHigh') {
        if (
          item.verificationStatus === 'rejected' ||
          (item.extracted.urgency !== 'Critical' &&
            item.extracted.urgency !== 'High')
        ) {
          return false;
        }
      } else if (activeFilter === 'verified') {
        if (
          item.verificationStatus !== 'confirmed' &&
          item.verificationStatus !== 'edited'
        ) {
          return false;
        }
      } else if (activeFilter === 'rejected') {
        if (item.verificationStatus !== 'rejected') {
          return false;
        }
      }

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
    });
  }, [incidents, activeFilter, searchQuery]);

  const filterOptions: ReadonlyArray<{
    key: QueueFilter;
    label: string;
    count: number;
  }> = [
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

  const handleTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    idx: number,
  ) => {
    const totalTabs = filterOptions.length;
    let nextIdx: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIdx = (idx + 1) % totalTabs;
    } else if (event.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + totalTabs) % totalTabs;
    } else if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = totalTabs - 1;
    }
    if (nextIdx !== null) {
      event.preventDefault();
      const targetTab = filterOptions[nextIdx];
      if (targetTab) {
        setActiveFilter(targetTab.key);
        tabRefs.current[nextIdx]?.focus();
      }
    }
  };

  return (
    <section className="panel" aria-labelledby="queue-heading">
      <div className="panel-header">
        <div>
          <h2 id="queue-heading" className="panel-title">
            {q.heading}
          </h2>
        </div>

        <div className="badge-strip tabular-nums" aria-live="polite">
          <span className="badge badge-neutral">
            {q.filters.all}: {stats?.total ?? counts.all}
          </span>
          <span className="badge badge-status--pending">
            {q.filters.pending}: {stats?.pendingVerification ?? counts.pending}
          </span>
          <span className="sr-only">
            {filteredIncidents.length} / {counts.all}
          </span>
        </div>
      </div>

      <div className="queue-toolbar">
        <div
          className="filter-tabs-row"
          role="tablist"
          aria-label={strings.aria.filterTabs}
        >
          {filterOptions.map((tab, idx) => {
            const selected = activeFilter === tab.key;
            return (
              <button
                key={tab.key}
                id={`filter-tab-${tab.key}`}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls="incident-queue-list"
                tabIndex={selected ? 0 : -1}
                className={`filter-tab ${selected ? 'filter-tab--active' : ''}`}
                onClick={() => setActiveFilter(tab.key)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
              >
                <span>{tab.label}</span>
                <span className="filter-count tabular-nums">{tab.count}</span>
              </button>
            );
          })}
        </div>

        <div className="search-box-wrap">
          <Search size={16} className="search-icon" aria-hidden="true" />
          <label htmlFor="queue-search-input" className="sr-only">
            {q.searchPlaceholder}
          </label>
          <input
            id="queue-search-input"
            type="search"
            className="search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={q.searchPlaceholder}
          />
        </div>
      </div>

      <div
        id="incident-queue-list"
        className="queue-list"
        role="tabpanel"
        aria-labelledby={`filter-tab-${activeFilter}`}
      >
        {loadError && (
          <div className="status-message status-message--error" role="alert">
            <div>{loadError}</div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onRetryLoad}
            >
              Retry
            </button>
          </div>
        )}

        {isLoading && incidents.length === 0 ? (
          <div className="empty-state-box" role="status">
            <p className="empty-state-title">{strings.ingestion.submitting}</p>
          </div>
        ) : filteredIncidents.length === 0 ? (
          <div className="empty-state-box">
            <p className="empty-state-title">{q.emptyState}</p>
          </div>
        ) : (
          filteredIncidents.map((incident) => (
            <IncidentCard
              key={incident.id}
              incident={incident}
              uiLang={uiLang}
              isSelected={incident.id === selectedIncidentId}
              onSelect={onSelectIncident}
              onVerify={onVerifyIncident}
              onInspectPipeline={onInspectPipeline}
            />
          ))
        )}
      </div>
    </section>
  );
}
