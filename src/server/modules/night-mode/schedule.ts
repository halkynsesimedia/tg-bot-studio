import { isValidTimeZone, zonedParts } from '../../common/utils/tz.util';

export const nightDefaults = {
  enabled: true,
  startTime: '00:00',
  endTime: '07:00',
  timeZone: 'Europe/Istanbul',
};
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function validSchedule(config: Record<string, unknown>): config is typeof nightDefaults {
  const { enabled, startTime, endTime, timeZone } = config;
  return (
    typeof enabled === 'boolean' &&
    typeof startTime === 'string' &&
    clock.test(startTime) &&
    typeof endTime === 'string' &&
    clock.test(endTime) &&
    startTime !== endTime &&
    typeof timeZone === 'string' &&
    !!timeZone &&
    isValidTimeZone(timeZone)
  );
}

/** Compare local clock minutes, including intervals that span midnight. */
export function inNightWindow(config: typeof nightDefaults, now: Date): boolean {
  const { hours, minutes } = zonedParts(config.timeZone, now);
  const local = [hours, minutes].map((n) => String(n).padStart(2, '0')).join(':');
  const { startTime: start, endTime: end } = config;
  return (
    config.enabled && (start < end ? local >= start && local < end : local >= start || local < end)
  );
}
