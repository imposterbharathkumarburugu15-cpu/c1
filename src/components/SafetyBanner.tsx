import { ShieldAlert } from 'lucide-react';
import type { UILanguage } from '../../shared/schemas.js';
import { UI_STRINGS } from '../../shared/i18n.js';

interface SafetyBannerProps {
  uiLang: UILanguage;
}

export function SafetyBanner({ uiLang }: SafetyBannerProps) {
  const strings = UI_STRINGS[uiLang].safetyBanner;

  return (
    <div
      className="safety-banner"
      role="region"
      aria-label={strings.title}
    >
      <div className="safety-banner-inner">
        <ShieldAlert
          size={18}
          className="safety-banner-icon"
          aria-hidden="true"
        />
        <div className="safety-banner-text">
          <span className="safety-banner-title">{strings.title}:</span>
          <span>{strings.body}</span>
        </div>
      </div>
    </div>
  );
}
