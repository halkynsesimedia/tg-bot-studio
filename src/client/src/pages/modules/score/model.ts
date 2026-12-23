import type { TFunction } from 'i18next';

import { formatDateTime } from '../../../utils/format';

export const PERIODS = ['daily', 'weekly', 'monthly', 'alltime'] as const;

/** Period label i18n keys keyed by period value. */
export const PERIOD_LABEL_KEYS: Record<(typeof PERIODS)[number], string> = {
  daily: 'periodDaily',
  weekly: 'periodWeekly',
  monthly: 'periodMonthly',
  alltime: 'periodAlltime',
};

/** Recurrence options for schedules. */
export const FREQUENCIES = ['once', 'hourly', 'daily', 'weekly'] as const;

/** Weekday label i18n keys indexed 0 (Sun) to 6 (Sat). */
export const WEEKDAY_KEYS = [
  'daySunday',
  'dayMonday',
  'dayTuesday',
  'dayWednesday',
  'dayThursday',
  'dayFriday',
  'daySaturday',
] as const;

/** Placeholders available in the message format editor. */
export const SCORE_PLACEHOLDERS: Array<{ tag: string; phKey: string }> = [
  { tag: '{group_name}', phKey: 'phGroupName' },
  { tag: '{period_label}', phKey: 'phPeriodLabel' },
  { tag: '{rank}', phKey: 'phRank' },
  { tag: '{medal}', phKey: 'phMedal' },
  { tag: '{mention}', phKey: 'phMention' },
  { tag: '{name}', phKey: 'phName' },
  { tag: '{username}', phKey: 'phUsername' },
  { tag: '{user_id}', phKey: 'phUserId' },
  { tag: '{score}', phKey: 'phScore' },
  { tag: '{messages}', phKey: 'phMessages' },
  { tag: '{replies}', phKey: 'phReplies' },
  { tag: '{media}', phKey: 'phMedia' },
  { tag: '{bot_name}', phKey: 'phBotName' },
  { tag: '{date}', phKey: 'phDate' },
  { tag: '{time}', phKey: 'phTime' },
];

/** Default composer values shown on first load. */
export const DEFAULT_COMPOSER = {
  chatIds: [] as string[],
  period: 'weekly',
  topLimit: 10,
  headerText: '🏆 <b>Most Active Members</b> — {group_name}\n<b>{period_label}</b>',
  rowTemplate:
    '{medal} {rank}. {mention} — <b>{score}</b> pts ({messages} msgs, {replies} replies)',
  footerText: '💡 Keep chatting to climb the ranks!',
  parseMode: 'HTML',
  medals: true,
  disableNotification: false,
};

export type ComposerState = typeof DEFAULT_COMPOSER;

/**
 * Leaderboard row from `GET /api/bots/:id/message-score/leaderboard`.
 * @interface LeaderRow
 */
export interface LeaderRow {
  telegram_id: number;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  messages: number;
  replies: number;
  media: number;
  score: number;
}

/**
 * Schedule row from the schedules CRUD endpoints.
 * @interface ScheduleRow
 */
export interface ScheduleRow {
  id: string;
  name: string;
  chat_ids_json: string;
  period: string;
  frequency: string;
  time_of_day: string | null;
  day_of_week: number | null;
  run_at: string;
  top_limit: number;
  header_text: string | null;
  row_template: string | null;
  footer_text: string | null;
  parse_mode: string | null;
  medals: number;
  disable_notification: number;
  status: string;
  last_run_at: string | null;
  last_result: string | null;
  revision: number;
  delivery: { chatId: string; status: 'done' | 'failed' | 'unconfirmed' }[];
}

/**
 * Server-rendered preview for one target chat.
 * @interface PreviewRow
 */
export interface PreviewRow {
  chatId: string;
  title: string;
  text: string;
}

/**
 * Recurrence fields collected by the schedule dialog.
 * @interface ScheduleDraft
 */
export interface ScheduleDraft {
  name: string;
  frequency: (typeof FREQUENCIES)[number];
  timeOfDay: string;
  dayOfWeek: number;
  runAt: string;
}

/** Blank recurrence draft. */
export const BLANK_DRAFT: ScheduleDraft = {
  name: 'Activity leaderboard',
  frequency: 'daily',
  timeOfDay: '18:00',
  dayOfWeek: 1,
  runAt: '',
};

/**
 * Parses the stored chat id JSON of a schedule row.
 * @param {string} json - Stored JSON array.
 * @returns {string[]} Chat ids.
 */
export function parseChatIds(json: string): string[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? parsed.map((entry) => String(entry)) : [];
  } catch {
    return [];
  }
}

/**
 * Normalizes a raw period value.
 * @param {string} value - Raw period.
 * @returns {(typeof PERIODS)[number]} Valid period.
 */
export function normalizePeriod(value: string): (typeof PERIODS)[number] {
  return (PERIODS as readonly string[]).includes(value)
    ? (value as (typeof PERIODS)[number])
    : 'weekly';
}

/**
 * Normalizes a raw frequency value.
 * @param {string} value - Raw frequency.
 * @returns {(typeof FREQUENCIES)[number]} Valid frequency.
 */
export function normalizeFrequency(value: string): (typeof FREQUENCIES)[number] {
  return (FREQUENCIES as readonly string[]).includes(value)
    ? (value as (typeof FREQUENCIES)[number])
    : 'weekly';
}

/**
 * Converts an ISO timestamp into the local datetime-local input format.
 * @param {string} iso - ISO timestamp.
 * @returns {string} Local input value (YYYY-MM-DDTHH:mm).
 */
export function toLocalInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

/**
 * Localized human label for a leaderboard period.
 * @param {string} period - Raw period value.
 * @param {TFunction} t - i18next translator.
 * @returns {string} Label such as `Last 7 days`.
 */
export function periodLabel(period: string, t: TFunction): string {
  const key = PERIOD_LABEL_KEYS[period as (typeof PERIODS)[number]] ?? PERIOD_LABEL_KEYS.weekly;
  return t(`messageScore.${key}`);
}

/**
 * Localized weekday label.
 * @param {number} index - Weekday index, 0 (Sun) to 6 (Sat).
 * @param {TFunction} t - i18next translator.
 * @returns {string} Weekday name.
 */
export function weekdayLabel(index: number, t: TFunction): string {
  return t(`messageScore.${WEEKDAY_KEYS[index] ?? WEEKDAY_KEYS[1]}`);
}

/**
 * Humanizes the recurrence of a schedule row.
 * @param {ScheduleRow} row - Schedule row.
 * @param {TFunction} t - i18next translator.
 * @returns {string} Label such as `Every day at 18:00`.
 */
export function recurrenceLabel(row: ScheduleRow, t: TFunction): string {
  const frequency = normalizeFrequency(row.frequency);
  if (frequency === 'once') return t('messageScore.onceAt', { time: formatDateTime(row.run_at) });
  if (frequency === 'hourly') return t('messageScore.freqHourly');
  const time = row.time_of_day ?? '18:00';
  if (frequency === 'daily') return t('messageScore.dailyAt', { time });
  const day = weekdayLabel(row.day_of_week ?? 1, t);
  return t('messageScore.weeklyOn', { day, time });
}
