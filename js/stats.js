// Pure date, formatting and progress helpers. All calendar maths uses local time.

export const RETEST_DAYS = 14;
export const WEEK_TARGET = Object.freeze({ co2: 2, o2: 1 });
export const TYPE_NAMES = Object.freeze({ co2: 'CO₂ table', o2: 'O₂ table', max: 'Max test' });

/** 47 -> "0:47". Pass Math.ceil for countdowns, Math.floor for count-ups. */
export function formatTime(seconds, round = Math.round) {
  const s = Math.max(0, round(Number(seconds) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** "2:00" or "120" -> 120. Returns null if it is not a time. */
export function parseTime(text) {
  const match = /^\s*(?:(\d{1,3}):([0-5]?\d)|(\d{1,4}))\s*$/.exec(String(text));
  if (!match) return null;
  return match[3] !== undefined ? Number(match[3]) : Number(match[1]) * 60 + Number(match[2]);
}

export function dateKey(date) {
  const d = new Date(date);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Whole calendar days from one date to another (unaffected by daylight saving). */
export function daysBetween(from, to) {
  const utcDay = (value) => {
    const d = new Date(value);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
  };
  return utcDay(to) - utcDay(from);
}

export function retestStatus(testedAt, now = new Date()) {
  if (!testedAt) return { due: true, daysSince: null, daysLeft: 0 };
  const daysSince = daysBetween(testedAt, now);
  return {
    due: daysSince >= RETEST_DAYS,
    daysSince,
    daysLeft: Math.max(0, RETEST_DAYS - daysSince),
  };
}

/** Monday 00:00 of the week containing the date. */
export function weekStart(date) {
  const d = new Date(date);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
}

/** Completed table sessions in the week containing the date. */
export function weekCounts(sessions, date = new Date()) {
  const key = dateKey(weekStart(date));
  const counts = { co2: 0, o2: 0 };
  for (const s of sessions) {
    if (s.status !== 'completed' || !(s.type in counts)) continue;
    if (dateKey(weekStart(s.date)) === key) counts[s.type] += 1;
  }
  return counts;
}

export function weekMet(counts) {
  return counts.co2 >= WEEK_TARGET.co2 && counts.o2 >= WEEK_TARGET.o2;
}

/** Consecutive weeks on target. An unfinished current week does not break the streak. */
export function weeklyStreak(sessions, now = new Date()) {
  let week = weekStart(now);
  const previous = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7);
  let streak = weekMet(weekCounts(sessions, week)) ? 1 : 0;
  for (week = previous(week); weekMet(weekCounts(sessions, week)); week = previous(week)) {
    streak += 1;
  }
  return streak;
}

/** Monday-first month grid: leading nulls, then Date objects. */
export function monthGrid(year, month) {
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const cells = Array((first.getDay() + 6) % 7).fill(null);
  for (let day = 1; day <= days; day += 1) cells.push(new Date(year, month, day));
  return cells;
}
