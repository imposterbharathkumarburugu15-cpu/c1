import type { UILanguage } from './schemas.js';
import type { UIStrings } from './i18n/types.js';
import { EN_STRINGS } from './i18n/en.js';
import { HI_STRINGS } from './i18n/hi.js';
import { BN_STRINGS } from './i18n/bn.js';

export type { UIStrings };

export const UI_STRINGS: Record<UILanguage, UIStrings> = {
  en: EN_STRINGS,
  hi: HI_STRINGS,
  bn: BN_STRINGS,
};
