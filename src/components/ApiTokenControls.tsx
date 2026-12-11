import { useRef, useState } from 'react';
import { KeyRound } from 'lucide-react';
import type { UILanguage } from '../../shared/schemas.js';
import { UI_STRINGS } from '../../shared/i18n.js';

const TOKEN_STORAGE_KEY = 'crisissense.apiToken';

function readStoredToken(): string {
  try {
    return globalThis.localStorage?.getItem(TOKEN_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

interface ApiTokenControlsProps {
  uiLang: UILanguage;
  onTokenChanged: () => void;
}

/**
 * Runtime bearer-token entry for auth-enabled deployments. The token is
 * stored only in this browser's localStorage and never compiled into the
 * bundle, replacing the removed VITE_API_TOKEN build-time path.
 */
export function ApiTokenControls({
  uiLang,
  onTokenChanged,
}: ApiTokenControlsProps) {
  const t = UI_STRINGS[uiLang].apiToken;
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [hasToken, setHasToken] = useState(() => readStoredToken().length > 0);

  const saveToken = () => {
    const trimmed = draft.trim();
    if (trimmed.length > 0) {
      try {
        globalThis.localStorage?.setItem(TOKEN_STORAGE_KEY, trimmed);
      } catch {
        // localStorage unavailable — nothing to persist.
      }
      setHasToken(true);
    }
    setDraft('');
    setIsOpen(false);
    onTokenChanged();
  };

  const clearToken = () => {
    try {
      globalThis.localStorage?.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // localStorage unavailable — nothing to remove.
    }
    setHasToken(false);
    setDraft('');
    setIsOpen(false);
    onTokenChanged();
  };

  return (
    <div className="api-token">
      <button
        ref={triggerRef}
        type="button"
        className={`btn-header-icon ${hasToken ? 'btn-header-icon--set' : ''}`}
        aria-label={t.buttonLabel}
        title={t.buttonLabel}
        aria-expanded={isOpen}
        aria-controls="api-token-popover"
        onClick={() => setIsOpen((open) => !open)}
      >
        <KeyRound size={16} aria-hidden="true" />
        {hasToken && <span className="sr-only">{t.savedHint}</span>}
      </button>

      {isOpen && (
        <form
          id="api-token-popover"
          className="api-token-popover"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setIsOpen(false);
              triggerRef.current?.focus();
            }
          }}
          onSubmit={(e) => {
            e.preventDefault();
            saveToken();
          }}
        >
          <label className="form-label" htmlFor="api-token-input">
            {t.inputLabel}
          </label>
          <input
            id="api-token-input"
            type="password"
            className="form-control"
            autoComplete="off"
            placeholder={t.placeholder}
            aria-describedby="api-token-hint"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <div className="api-token-actions">
            <button type="submit" className="btn btn-primary">
              {t.save}
            </button>
            {hasToken && (
              <button type="button" className="btn" onClick={clearToken}>
                {t.clear}
              </button>
            )}
          </div>
          <p id="api-token-hint" className="api-token-hint">
            {hasToken ? t.savedHint : t.hint}
          </p>
        </form>
      )}
    </div>
  );
}
