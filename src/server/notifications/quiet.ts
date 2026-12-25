import type { Quiet, NoticeKind } from './contract';
import { zonedParts } from '../common/utils/tz.util';
const minute = 60000;
function wall(time: number, zone: string) {
  const p = zonedParts(zone, new Date(time));
  return Date.UTC(p.year, p.month - 1, p.day, p.hours, p.minutes);
}
// Resolve ambiguous local times to the last occurrence; move a nonexistent
// time forward to the transition. Only examine nearby offsets for a given date.
function instant(value: number, zone: string, late: boolean) {
  const candidates = [-1, 0, 1]
    .map((day) => {
      const at = value + day * 86400000;
      return value + at - wall(at, zone);
    })
    .sort((a, b) => a - b);
  const valid = candidates.filter((at) => wall(at, zone) === value);
  if (valid.length) return late ? valid[valid.length - 1] : valid[0];
  let lo = candidates[0],
    hi = candidates[2];
  while (hi - lo > minute) {
    const mid = lo + Math.floor((hi - lo) / minute / 2) * minute;
    if (wall(mid, zone) < value) lo = mid;
    else hi = mid;
  }
  return hi;
}
function period(q: Quiet, at: Date, upcoming: boolean, kind?: string) {
  if (!q.enabled || q.exceptions.includes(kind as NoticeKind)) return null;
  const local = zonedParts(q.zone, at);
  const today = Date.UTC(local.year, local.month - 1, local.day);
  const offset = (s: string) => (Number(s.slice(0, 2)) * 60 + Number(s.slice(3))) * minute;
  for (let delta = -1; delta <= (upcoming ? 7 : 0); delta++) {
    const day = today + delta * 86400000;
    if (!q.days.includes(new Date(day).getUTCDay())) continue;
    const start = instant(day + offset(q.start), q.zone, false);
    const end = instant(day + offset(q.end) + (q.start > q.end ? 86400000 : 0), q.zone, true);
    if (start < end && (upcoming || at.getTime() >= start) && at.getTime() < end)
      return { start: new Date(start), until: new Date(end) };
  }
  return null;
}

export function quietPeriod(q: Quiet, at: Date, kind?: string) {
  return period(q, at, false, kind);
}
export function nextDigest(q: Quiet, at: Date) {
  if (!q.digest || !q.start || !q.end || q.start === q.end) return;
  return period(q, at, true)?.until;
}
