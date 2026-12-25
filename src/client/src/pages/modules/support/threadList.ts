import type { SupportThreadEntity } from '../../../../../server/modules/support/support.entity';
export type SupportThread = SupportThreadEntity;
export type ThreadAction = 'read' | 'unread' | 'delete';
export const sortKeys = [
  'priority',
  'last_activity',
  'last_incoming',
  'read_at',
  'last_reply',
  'first_activity',
  'message_count',
  'unanswered_count',
  'sender_name',
  'telegram_id',
  'unread',
] as const;
export type SortKey = (typeof sortKeys)[number];
export type Order = { key: SortKey; ascending: boolean };

export function orderThreads(threads: SupportThread[], { key, ascending }: Order, locale: string) {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  const value = (row: SupportThread) => {
    if (key === 'priority') return Number(row.unanswered_count > 0);
    if (key === 'unread') return Number(row.unread);
    if (
      key === 'sender_name' ||
      key === 'message_count' ||
      key === 'unanswered_count' ||
      key === 'telegram_id'
    )
      return row[key];
    const date = Date.parse(row[key] ?? '');
    return Number.isFinite(date) ? date : null;
  };
  return threads
    .map((row) => ({ row, by: value(row) }))
    .sort((a, b) => {
      if (a.by == null || b.by == null) return Number(a.by == null) - Number(b.by == null);
      const diff =
        typeof a.by === 'string' ? collator.compare(a.by, String(b.by)) : a.by - Number(b.by);
      return (ascending ? 1 : -1) * diff;
    })
    .map((item) => item.row);
}
