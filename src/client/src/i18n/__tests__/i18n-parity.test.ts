/**
 * i18n integrity suite: key parity for every dashboard language across the
 * shell and registry-content catalogs, and full registry coverage (every
 * module name, description, field label/help, column header, docs array, and
 * placeholder description must exist in every locale).
 * @module i18n/__tests__/i18n-parity
 */
import { describe, expect, it } from 'bun:test';
import en from '../locales/en.json';
import tr from '../locales/tr.json';
import de from '../locales/de.json';
import ru from '../locales/ru.json';
import modulesEn from '../locales/modules.en.json';
import modulesTr from '../locales/modules.tr.json';
import modulesDe from '../locales/modules.de.json';
import modulesRu from '../locales/modules.ru.json';
import { lockKeys } from '../../registry/locks';
import { MODULES, MINI_APPS_DOCS_ENTRY, PLACEHOLDERS } from '../../registry/modules';

type Json = Record<string, unknown>;

/** Every dashboard language: code -> { shell, modules } catalogs. */
const LANGUAGES: Record<string, { shell: Json; modules: Json }> = {
  en: { shell: en as Json, modules: modulesEn as Json },
  tr: { shell: tr as Json, modules: modulesTr as Json },
  de: { shell: de as Json, modules: modulesDe as Json },
  ru: { shell: ru as Json, modules: modulesRu as Json },
};

/** Shell keys living in the shared `modules` namespace (deepMerge partners). */
const SHELL_MODULE_KEYS = new Set([
  'managerTitle',
  'enabled',
  'configSaved',
  'toggleFailed',
  'noOptions',
  'onePerLine',
  'docsLink',
  'configureLink',
  'settings',
  'recordRemoved',
  'invalidJson',
  'includedModules',
]);

/**
 * Collects dotted leaf paths of a nested JSON object (arrays are leaves).
 * @param {Json} obj - Object to flatten.
 * @param {string} [prefix] - Recursion prefix.
 * @returns {string[]} Dotted key paths.
 */
function flatKeys(obj: Json, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return value && typeof value === 'object' && !Array.isArray(value)
      ? flatKeys(value as Json, path)
      : [path];
  });
}

/**
 * Reads a dotted path from a JSON object.
 * @param {Json} obj - Root object.
 * @param {string} path - Dotted key path.
 * @returns {unknown} Value when present.
 */
function getPath(obj: Json, path: string): unknown {
  let current: unknown = obj;
  for (const part of path.split('.')) {
    if (!current || typeof current !== 'object') return undefined;
    current = (current as Json)[part];
  }
  return current;
}

describe('shell locale parity (all languages vs en.json)', () => {
  for (const [code, catalogs] of Object.entries(LANGUAGES)) {
    if (code === 'en') continue;
    it(`has an identical key tree in ${code}.json`, () => {
      const enKeys = new Set(flatKeys(en));
      const localeKeys = new Set(flatKeys(catalogs.shell));
      const missing = [...enKeys].filter((key) => !localeKeys.has(key));
      const extra = [...localeKeys].filter((key) => !enKeys.has(key));
      expect(missing).toEqual([]);
      expect(extra).toEqual([]);
    });
  }
});

describe('registry content parity (all languages vs modules.en.json)', () => {
  for (const [code, catalogs] of Object.entries(LANGUAGES)) {
    if (code === 'en') continue;
    it(`has an identical key tree in modules.${code}.json`, () => {
      const enKeys = new Set(flatKeys(modulesEn));
      const localeKeys = new Set(flatKeys(catalogs.modules));
      const missing = [...enKeys].filter((key) => !localeKeys.has(key));
      const extra = [...localeKeys].filter((key) => !enKeys.has(key));
      expect(missing).toEqual([]);
      expect(extra).toEqual([]);
    });
  }

  it('does not collide with shell keys in the modules namespace', () => {
    const moduleKeys = Object.keys(modulesEn);
    const collisions = moduleKeys.filter((key) => SHELL_MODULE_KEYS.has(key));
    expect(collisions).toEqual([]);
  });
});

describe('registry content coverage', () => {
  const entries = [...MODULES, MINI_APPS_DOCS_ENTRY];

  /**
   * Collects the i18n keys one catalog entry requires.
   * @param {(typeof entries)[number]} entry - Catalog entry.
   * @returns {string[]} Required dotted key paths.
   */
  function requiredKeys(entry: (typeof entries)[number]): string[] {
    const base = `modules.${entry.key}`;
    const keys = [
      `${base}.name`,
      `${base}.description`,
      `${base}.docs.overview`,
      `${base}.docs.setup`,
      `${base}.docs.troubleshooting`,
    ];
    for (const field of [...(entry.configFields ?? []), ...(entry.crud?.formFields ?? [])]) {
      keys.push(`${base}.fields.${field.key}.label`);
      keys.push(`${base}.fields.${field.key}.help`);
    }
    for (const column of entry.crud?.columns ?? []) {
      keys.push(`${base}.columns.${column.key}`);
    }
    return keys;
  }

  for (const [code, catalogs] of Object.entries(LANGUAGES)) {
    const tree = { modules: catalogs.modules } as Json;

    it(`gives steps for each workspace guide in ${code}`, () => {
      for (const screen of ['bots', 'dashboard', 'features', 'chat', 'security']) {
        const steps = getPath(catalogs.shell, 'help.screens.' + screen);
        expect(
          Array.isArray(steps) &&
            steps.length >= 2 &&
            steps.every((step) => typeof step === 'string' && step.trim()),
        ).toBe(true);
      }
    });

    it(`covers every registry string in ${code}`, () => {
      const missing: string[] = [];
      for (const entry of entries) {
        for (const key of requiredKeys(entry)) {
          const value = getPath(tree, key);
          if (
            value === undefined ||
            (key.endsWith('.help') && (typeof value !== 'string' || !value.trim()))
          )
            missing.push(key);
        }
      }
      expect(missing).toEqual([]);
    });

    it(`labels every lock and preset in ${code}`, () => {
      const types = getPath(tree, 'modules.locks.types') as Record<string, string>;
      expect(Object.keys(types).sort()).toEqual([...lockKeys].sort());
      expect(new Set(Object.values(types).map((name) => name.trim())).size).toBe(lockKeys.length);
      for (const key of [
        'links',
        'forwards',
        'fun',
        'files',
        'search',
        'empty',
        'clear',
        'selected',
        'all',
      ])
        expect(getPath(tree, 'modules.locks.picker.' + key)).toBeTruthy();
    });

    it(`includes a distinct worked example for each guide in ${code}`, () => {
      const examples = entries.map(({ key }) => getPath(tree, `modules.${key}.docs.example`));
      expect(examples.every((value) => typeof value === 'string' && value.trim().length > 0)).toBe(
        true,
      );
      expect(new Set(examples).size).toBe(entries.length);
    });

    it(`keeps docs arrays complete in ${code}`, () => {
      for (const entry of entries) {
        for (const section of ['overview', 'setup', 'troubleshooting'] as const) {
          const localized = getPath(tree, `modules.${entry.key}.docs.${section}`);
          expect(Array.isArray(localized)).toBe(true);
          expect((localized as string[]).some((line) => line.trim().length > 0)).toBe(true);
          expect((localized as string[]).length).toBe(entry.docs[section].length);
        }
      }
    });
  }
});

describe('placeholder dictionary coverage', () => {
  for (const [code, catalogs] of Object.entries(LANGUAGES)) {
    it(`covers every placeholder description in ${code}`, () => {
      const missing = PLACEHOLDERS.map((placeholder) =>
        placeholder.tag.replace(/[{}]/g, ''),
      ).filter((tag) => getPath(catalogs.shell, `placeholders.${tag}`) === undefined);
      expect(missing).toEqual([]);
    });
  }
});

/**
 * Extracts the `{{placeholder}}` interpolation tokens of an i18next string.
 * Single-brace tokens (e.g. flow placeholder hints) are not interpolations
 * and are ignored.
 * @param {string} value - Catalog string value.
 * @returns {string[]} Sorted placeholder names.
 */
function interpolationTokens(value: string): string[] {
  return [...value.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]).sort();
}

describe('interpolation placeholder parity (all languages vs en)', () => {
  for (const [code, catalogs] of Object.entries(LANGUAGES)) {
    if (code === 'en') continue;
    it(`keeps every {{placeholder}} of en in ${code}`, () => {
      const problems: string[] = [];
      for (const [path, enValue] of Object.entries(flatPairs(en))) {
        const localeValue = getPath(catalogs.shell, path);
        if (typeof enValue !== 'string' || typeof localeValue !== 'string') continue;
        const expected = interpolationTokens(enValue);
        const actual = interpolationTokens(localeValue);
        const missing = expected.filter((token) => !actual.includes(token));
        const extra = actual.filter((token) => !expected.includes(token));
        if (missing.length > 0 || extra.length > 0) {
          problems.push(
            `${path}: en ${JSON.stringify(expected)} vs ${code} ${JSON.stringify(actual)}`,
          );
        }
      }
      expect(problems).toEqual([]);
    });
  }
});

/**
 * Flattens a JSON object into dotted-path -> leaf-value pairs.
 * @param {Json} obj - Object to flatten.
 * @param {string} [prefix] - Recursion prefix.
 * @returns {Record<string, unknown>} Leaf values keyed by dotted path.
 */
function flatPairs(obj: Json, prefix = ''): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(out, flatPairs(value as Json, path));
    } else {
      out[path] = value;
    }
  }
  return out;
}
