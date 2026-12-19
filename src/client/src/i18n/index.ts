import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
// Only the shell is needed to show the login form.
import en from './locales/en.json';

/**
 * Every supported dashboard language with its native display name. The list
 * drives the sidebar language cycle button; adding a language means adding
 * its shell + modules JSON pair and one entry here.
 */
export const UI_LANGUAGES = [
  { code: 'en', native: 'English' },
  { code: 'tr', native: 'Türkçe' },
  { code: 'de', native: 'Deutsch' },
  { code: 'ru', native: 'Русский' },
] as const;

/** Codes of the supported dashboard languages. */
export const UI_LANGUAGE_CODES: string[] = UI_LANGUAGES.map((language) => language.code);

const shells: Record<string, () => Promise<{ default: object }>> = {
  tr: () => import('./locales/tr.json'),
  de: () => import('./locales/de.json'),
  ru: () => import('./locales/ru.json'),
};
const pending = new Map<string, Promise<void>>();
let dashboard = false;

// Reuse in-flight imports. Failed imports remain retryable after reconnecting.
function once(key: string, load: () => Promise<void>) {
  let promise = pending.get(key);
  if (!promise) {
    promise = load().catch((error) => {
      pending.delete(key);
      throw error;
    });
    pending.set(key, promise);
  }
  return promise;
}

async function moduleCatalog(code: string) {
  await once('modules:' + code, async () => {
    const catalog = await import(`./locales/modules.${code}.json`);
    i18n.addResourceBundle(code, 'translation', { modules: catalog.default }, true, true);
  });
}

export async function ensureLanguage(code: string): Promise<void> {
  if (!UI_LANGUAGE_CODES.includes(code)) return;
  const shell = shells[code];
  if (shell)
    await once('shell:' + code, async () => {
      const resource = await shell();
      i18n.addResourceBundle(code, 'translation', resource.default, true, true);
    });
  if (dashboard) await moduleCatalog(code);
}

export async function prepareDashboard() {
  dashboard = true;
  await Promise.all([...new Set(['en', initialLanguage, i18n.language])].map(ensureLanguage));
}

/** First-run language: follow the browser locale (Turkish market first). */
function detectLanguage(): string {
  if (typeof window === 'undefined') return 'en';
  const saved = localStorage.getItem('studio_language');
  if (saved && UI_LANGUAGE_CODES.includes(saved)) return saved;
  const candidates = navigator.languages ?? [navigator.language ?? 'en'];
  for (const candidate of candidates) {
    const lower = candidate.toLowerCase();
    const match = UI_LANGUAGE_CODES.find((code) => lower.startsWith(code));
    if (match) return match;
  }
  return 'en';
}

/** Applies html lang/dir attributes so text direction follows the language. */
function applyDocumentLanguage(code: string): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = code;
  document.documentElement.dir = code === 'ar' || code === 'fa' ? 'rtl' : 'ltr';
}

const initialLanguage = detectLanguage();

void i18n.use(initReactI18next).init({
  resources: {
    en: {
      translation: en,
    },
  },
  lng: 'en',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
  // The tree is not wrapped in a Suspense boundary for translations; key
  // flashes are preferable to suspension while lazy catalogs load.
  react: { useSuspense: false },
});

applyDocumentLanguage(initialLanguage);
i18n.on('languageChanged', applyDocumentLanguage);
i18n.on('languageChanged', (code) => {
  // Safety net: any language change (including direct i18n.changeLanguage
  // calls) makes sure its catalogs exist.
  void ensureLanguage(code);
});

// Switch to the detected language once its catalogs arrive — the first paint
// renders in English (the fallback) for non-English operators instead of
// flashing raw keys.
if (initialLanguage !== 'en') {
  void ensureLanguage(initialLanguage).then(() => {
    void i18n.changeLanguage(initialLanguage);
  });
}

export default i18n;
