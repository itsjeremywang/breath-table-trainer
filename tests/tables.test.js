import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TABLE_SETTINGS as DEFAULTS,
  LIMITS,
  generateCO2Table,
  generateO2Table,
  generateTable,
  normalizePB,
  sanitizeTableSettings,
  tableTotals,
} from '../js/tables.js';

const holds = (t) => t.rounds.map((r) => r.hold);
const rests = (t) => t.rounds.map((r) => r.rest);
const STANDARD_RESTS = [15, 105, 90, 75, 60, 45, 30, 15];

test('CO2 table for PB 0:47: 8 equal holds at 50%, 0:15 start, then rest 1:45 down to 0:15', () => {
  const t = generateCO2Table(47);
  assert.deepEqual(holds(t), Array(8).fill(24)); // 23.5 rounds to 24
  assert.deepEqual(rests(t), STANDARD_RESTS);
  assert.deepEqual(t.rounds.map((r) => r.round), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('CO2 table for PB 2:00', () => {
  const t = generateCO2Table(120);
  assert.deepEqual(holds(t), Array(8).fill(60));
  assert.deepEqual(rests(t), STANDARD_RESTS);
});

test('O2 table for PB 0:47: rest fixed at 2:00, holds 40% to 80%', () => {
  const t = generateO2Table(47);
  assert.deepEqual(holds(t), [19, 21, 24, 27, 30, 32, 35, 38]);
  assert.deepEqual(rests(t), [15, ...Array(7).fill(120)]);
});

test('O2 table for PB 2:00', () => {
  const t = generateO2Table(120);
  assert.deepEqual(holds(t), [48, 55, 62, 69, 75, 82, 89, 96]);
  assert.deepEqual(rests(t), [15, ...Array(7).fill(120)]);
});

test('CO2 rest never drops below the minimum', () => {
  const t = generateCO2Table(120, { ...DEFAULTS.co2, rounds: 12 });
  assert.deepEqual(rests(t), [...STANDARD_RESTS, 15, 15, 15, 15]);
  const floor30 = generateCO2Table(120, { ...DEFAULTS.co2, minRest: 30 });
  assert.equal(Math.min(...rests(floor30).slice(1)), 30);
});

test('custom settings are applied', () => {
  const co2 = generateCO2Table(100, { rounds: 4, holdPct: 60, restStart: 90, restStep: 20, minRest: 40 });
  assert.deepEqual(holds(co2), [60, 60, 60, 60]);
  assert.deepEqual(rests(co2), [15, 90, 70, 50]);
  const o2 = generateO2Table(100, { rounds: 3, rest: 60, startPct: 50, endPct: 70 });
  assert.deepEqual(holds(o2), [50, 60, 70]);
  assert.deepEqual(rests(o2), [15, 60, 60]);
});

test('a single-round O2 table uses the start percentage', () => {
  assert.deepEqual(holds(generateO2Table(100, { ...DEFAULTS.o2, rounds: 1 })), [40]);
});

test('percentages above 100 can never produce a hold longer than the PB', () => {
  const co2 = generateCO2Table(47, { ...DEFAULTS.co2, holdPct: 250 });
  const o2 = generateO2Table(47, { ...DEFAULTS.o2, startPct: 180, endPct: 999 });
  for (const hold of [...holds(co2), ...holds(o2)]) assert.equal(hold, 47);
});

test('no hold exceeds the PB for any PB and any extreme settings', () => {
  const extremes = [-1e9, 0, 1, 50, 99.9, 100, 101, 1e9, NaN, Infinity, '200', null];
  for (let pb = 5; pb <= 900; pb += 1) {
    for (const value of extremes) {
      const tables = [
        generateCO2Table(pb, { ...DEFAULTS.co2, holdPct: value, rounds: value }),
        generateO2Table(pb, { rounds: value, rest: value, startPct: value, endPct: value }),
      ];
      for (const t of tables) {
        for (const r of t.rounds) {
          assert.ok(Number.isInteger(r.hold) && r.hold >= 1 && r.hold <= pb, `pb ${pb}, ${value}`);
          assert.ok(Number.isInteger(r.rest) && r.rest >= 5, `rest for pb ${pb}, ${value}`);
        }
      }
    }
  }
});

test('a fractional PB is rounded down, so holds stay within the real PB', () => {
  assert.equal(normalizePB(47.9), 47);
  const t = generateCO2Table(47.9, { ...DEFAULTS.co2, holdPct: 100 });
  assert.equal(t.rounds[0].hold, 47);
});

test('unusable PB values are rejected', () => {
  for (const pb of [0, -5, 4, 901, NaN, Infinity, undefined, 'abc']) {
    assert.throws(() => generateCO2Table(pb), RangeError, String(pb));
    assert.throws(() => generateO2Table(pb), RangeError, String(pb));
  }
});

test('settings are clamped, filled in, and O2 holds cannot descend', () => {
  assert.deepEqual(sanitizeTableSettings(undefined), {
    co2: { ...DEFAULTS.co2 },
    o2: { ...DEFAULTS.o2 },
  });
  const s = sanitizeTableSettings({ co2: { rounds: 99, minRest: '' }, o2: { startPct: 70, endPct: 50 } });
  assert.equal(s.co2.rounds, LIMITS.co2.rounds[1]);
  assert.equal(s.co2.minRest, DEFAULTS.co2.minRest);
  assert.equal(s.o2.endPct, 70);
});

test('generating a table does not change the defaults', () => {
  generateCO2Table(47, { rounds: 3 });
  assert.equal(DEFAULTS.co2.rounds, 8);
});

test('generateTable picks the type and tableTotals adds it up', () => {
  const settings = sanitizeTableSettings();
  assert.equal(generateTable('co2', 47, settings).type, 'co2');
  assert.equal(generateTable('o2', 47, settings).type, 'o2');
  assert.throws(() => generateTable('max', 47, settings));
  assert.deepEqual(tableTotals(generateTable('co2', 47, settings)), { hold: 192, rest: 435, total: 627 });
});
