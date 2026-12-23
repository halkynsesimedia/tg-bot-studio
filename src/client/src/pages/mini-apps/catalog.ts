/** Mini App management record.
 * @property {number} id - App identifier.
 * @property {string} name - Operator name.
 * @property {string} slug - URL slug under /tma/.
 * @property {string} templateType - Template key.
 * @property {string} title - In-app title.
 * @property {number} isActive - Enabled flag.
 * @property {Record<string, unknown>} config - Parsed configuration.
 */
export interface MiniApp {
  configJson: string | null;
  id: string;
  name: string;
  slug: string;
  templateType: string;
  title: string;
  description: string | null;
  isActive: number;
  config: Record<string, unknown>;
  theme: Record<string, unknown>;
}

/** Available template choices (labels resolved via i18n at render time). */
export const TEMPLATES = [
  { value: 'ecommerce', labelKey: 'miniApps.templateEcommerce' },
  { value: 'loyalty', labelKey: 'miniApps.templateLoyalty' },
  { value: 'forms', labelKey: 'miniApps.templateForms' },
  { value: 'spin', labelKey: 'miniApps.templateSpin' },
  { value: 'webview', labelKey: 'miniApps.templateWebview' },
  { value: 'leaderboard', labelKey: 'miniApps.templateLeaderboard' },
  { value: 'profile', labelKey: 'miniApps.templateProfile' },
  { value: 'support', labelKey: 'miniApps.templateSupport' },
];
