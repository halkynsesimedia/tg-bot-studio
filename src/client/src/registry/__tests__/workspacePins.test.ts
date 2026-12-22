import { expect, test } from 'bun:test';
import { pinStorageKey, readPins, togglePin } from '../../components/sidebar/workspacePins';
import { featurePath, groupFeatures } from '../featureNavigation';
import { MODULES, MINI_APPS_DOCS_ENTRY } from '../modules';

const entries = [
  ...MODULES,
  MINI_APPS_DOCS_ENTRY,
  ...['quick-reply', 'mini-app-list'].map((key) => ({ key, name: key, description: '' })),
];
const allowed = new Set(entries.map((item) => item.key));

test('a workspace starts without optional shortcuts and tolerates invalid storage', () => {
  for (const value of [null, '', 'not JSON', '{}', 'null', '123', '"scheduler"']) {
    expect(readPins(value, allowed)).toEqual([]);
  }
});
test('keys are local to a bot or selected chat with no scope collisions', () => {
  const keys = [
    pinStorageKey('a'),
    pinStorageKey('b'),
    pinStorageKey('a', 'b'),
    pinStorageKey('a:chat:b'),
    pinStorageKey('a', 'c'),
    pinStorageKey('b', 'b'),
  ];
  expect(new Set(keys).size).toBe(keys.length);
});
test('pinned order survives reload, removal and appending again without duplicates', () => {
  const first = readPins('["scheduler","night-mode","scheduler","connections"]', allowed);
  expect(first).toEqual(['scheduler', 'night-mode', 'connections']);
  const next = togglePin(first, 'night-mode', allowed);
  expect(next).toEqual(['scheduler', 'connections']);
  expect(readPins(JSON.stringify(togglePin(next, 'night-mode', allowed)), allowed)).toEqual([
    'scheduler',
    'connections',
    'night-mode',
  ]);
  expect(first).toHaveLength(3);
});
test('saved routes cannot inject links, unavailable modules or the permanent navigation', () => {
  const invalid = [
    'overview',
    'botDashboard',
    'modules',
    '/',
    '/bots/other',
    'https://example.org',
    '__proto__',
    'retired',
  ];
  for (const key of invalid) expect(togglePin([], key, allowed)).toEqual([]);
  expect(readPins(JSON.stringify([...invalid, null, {}, 'broadcast', 3]), allowed)).toEqual([
    'broadcast',
  ]);
  expect(readPins('["night-mode","broadcast"]', new Set(['night-mode']))).toEqual(['night-mode']);
});
test('every sidebar destination is pinnable and both Mini App routes remain distinct', () => {
  const grouped = groupFeatures(entries);
  expect(grouped.flatMap(([, items]) => items)).toHaveLength(allowed.size);
  for (const entry of entries) {
    expect(togglePin([], entry.key, allowed)).toEqual([entry.key]);
    expect(togglePin([entry.key], entry.key, allowed)).toEqual([]);
  }
  expect(featurePath('a', 'mini-app-list')).toBe('/bots/a/mini-apps');
  expect(featurePath('a', 'mini-apps')).toBe('/bots/a/mini-apps?create=form');
  expect(featurePath('a', 'quick-reply')).toBe('/bots/a/reply');
  expect(featurePath('b', 'scheduler')).toBe('/bots/b/m/scheduler');
});
