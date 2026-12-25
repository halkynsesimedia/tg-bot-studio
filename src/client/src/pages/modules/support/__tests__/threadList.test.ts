import { test, expect } from 'bun:test';
import { orderThreads, type SupportThread } from '../threadList';

test('thread order is locale-aware, numeric and keeps unknown dates last in both directions', () => {
  const rows = [
    { telegram_id: 1, read_at: null, sender_name: 'Ömer', message_count: 2, unread: false },
    {
      telegram_id: 2,
      read_at: '2026-01-01T00:01Z',
      sender_name: 'Zeynep',
      message_count: 11,
      unread: true,
    },
    {
      telegram_id: 3,
      read_at: '2026-01-01T00:00Z',
      sender_name: 'Ali',
      message_count: 1,
      unread: false,
    },
  ] as SupportThread[];
  const by = (key: Parameters<typeof orderThreads>[1]['key'], ascending = true) =>
    orderThreads(rows, { key, ascending }, 'tr').map((r) => r.telegram_id);
  expect(by('read_at')).toEqual([3, 2, 1]);
  expect(by('read_at', false)).toEqual([2, 3, 1]);
  expect(by('message_count', false)).toEqual([2, 1, 3]);
  expect(by('sender_name')).toEqual([3, 1, 2]);
  expect(by('unread', false)).toEqual([2, 1, 3]);
  expect(rows[0].telegram_id).toBe(1);
});
