// Pure table-generation logic. No DOM, no storage — unit tested in tests/tables.test.js.
//
// Safety invariant: no generated hold is ever longer than the PB. It is enforced
// here (not only in the settings UI) so that hand-edited or imported data cannot
// get around it.

export const DEFAULT_PB = 47;
export const PB_LIMITS = Object.freeze({ min: 5, max: 900 });

/**
 * Seconds before the first hold of a table: one slow breath, then the last breath in.
 * The user is expected to have settled their breathing before pressing Start.
 */
export const GET_READY = 15;

export const DEFAULT_TABLE_SETTINGS = Object.freeze({
  co2: Object.freeze({ rounds: 8, holdPct: 50, restStart: 105, restStep: 15, minRest: 15 }),
  o2: Object.freeze({ rounds: 8, rest: 120, startPct: 40, endPct: 80 }),
});

/** [lowest, highest] accepted value for every editable setting. */
export const LIMITS = Object.freeze({
  co2: Object.freeze({
    rounds: [1, 16],
    holdPct: [10, 100],
    restStart: [10, 600],
    restStep: [0, 120],
    minRest: [5, 300],
  }),
  o2: Object.freeze({
    rounds: [1, 16],
    rest: [10, 600],
    startPct: [10, 100],
    endPct: [10, 100],
  }),
});

export function clampInt(value, [low, high], fallback) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
    return fallback;
  }
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(high, Math.max(low, Math.round(n)));
}

function sanitizeGroup(type, raw) {
  const out = {};
  for (const [key, range] of Object.entries(LIMITS[type])) {
    out[key] = clampInt(raw?.[key], range, DEFAULT_TABLE_SETTINGS[type][key]);
  }
  return out;
}

export function sanitizeTableSettings(raw) {
  const co2 = sanitizeGroup('co2', raw?.co2);
  const o2 = sanitizeGroup('o2', raw?.o2);
  // O2 holds only ever go up.
  o2.endPct = Math.max(o2.endPct, o2.startPct);
  return { co2, o2 };
}

/** Whole seconds, rounded down so a PB is never overstated. Throws if unusable. */
export function normalizePB(pbSeconds) {
  const n = Math.floor(Number(pbSeconds));
  if (!Number.isFinite(n) || n < PB_LIMITS.min || n > PB_LIMITS.max) {
    throw new RangeError(`PB must be between ${PB_LIMITS.min} and ${PB_LIMITS.max} seconds`);
  }
  return n;
}

/** Percentage of PB in whole seconds (nearest), always within 1..PB. */
function holdFor(pb, pct) {
  return Math.min(pb, Math.max(1, Math.round((pb * pct) / 100)));
}

/** CO2 table: the same hold every round. restStart follows hold 1, then shrinks to a floor. */
export function generateCO2Table(pbSeconds, settings) {
  const pb = normalizePB(pbSeconds);
  const s = sanitizeTableSettings({ co2: settings }).co2;
  const hold = holdFor(pb, s.holdPct);
  const rounds = Array.from({ length: s.rounds }, (_, i) => ({
    round: i + 1,
    rest: i === 0 ? GET_READY : Math.max(s.minRest, s.restStart - s.restStep * (i - 1)),
    hold,
  }));
  return { type: 'co2', pb, rounds };
}

/** O2 table: the same rest every round, hold rising evenly from startPct to endPct. */
export function generateO2Table(pbSeconds, settings) {
  const pb = normalizePB(pbSeconds);
  const s = sanitizeTableSettings({ o2: settings }).o2;
  const rounds = Array.from({ length: s.rounds }, (_, i) => {
    const progress = s.rounds === 1 ? 0 : i / (s.rounds - 1);
    const pct = s.startPct + (s.endPct - s.startPct) * progress;
    return { round: i + 1, rest: i === 0 ? GET_READY : s.rest, hold: holdFor(pb, pct) };
  });
  return { type: 'o2', pb, rounds };
}

export function generateTable(type, pbSeconds, tableSettings) {
  if (type === 'co2') return generateCO2Table(pbSeconds, tableSettings?.co2);
  if (type === 'o2') return generateO2Table(pbSeconds, tableSettings?.o2);
  throw new Error(`Unknown table type: ${type}`);
}

export function tableTotals(table) {
  const hold = table.rounds.reduce((sum, r) => sum + r.hold, 0);
  const rest = table.rounds.reduce((sum, r) => sum + r.rest, 0);
  return { hold, rest, total: hold + rest };
}
