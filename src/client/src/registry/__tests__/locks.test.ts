import { expect, test } from 'bun:test';
import { LOCK_TYPES } from '../../../../server/modules/locks/lock-evaluator';
import { lockKeys, lockPresets, lockSelection } from '../locks';

test('the picker covers every Telegram runtime lock once and presets contain only supported types', () => {
  expect([...lockKeys].sort()).toEqual([...LOCK_TYPES].sort());
  expect(new Set(lockKeys).size).toBe(lockKeys.length);
  for (const preset of Object.values(lockPresets))
    for (const key of preset) expect(LOCK_TYPES).toContain(key);
  expect(lockPresets.links).toEqual(['url', 'invitelink', 'botlink', 'button']);
  expect(lockPresets.forwards).toEqual(['forward']);
});
test('editing preserves old keys and order but ignores empty, duplicate and malformed values', () => {
  expect(lockSelection([' GIF ', 42, '', 'gif', null, 'older-lock', 'url'])).toEqual([
    'gif',
    'older-lock',
    'url',
  ]);
  expect(lockSelection('all')).toEqual([]);
});
