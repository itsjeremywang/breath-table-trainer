// Storage, backup and progress-tracking logic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY,
  defaultState,
  exportJSON,
  importJSON,
  loadState,
  sanitizeState,
  saveState,
  setPB,
  upsertSession,
} from '../js/storage.js';
import { formatTime, monthGrid, parseTime, retestStatus, weekCounts, weeklyStreak } from '../js/stats.js';

const memoryStorage = (initial = {}) => {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
};

const session = (id, type, date, status = 'completed') => ({
  id,
  type,
  date: date.toISOString(),
  pb: 47,
  status,
  rounds: [{ round: 1, rest: 120, planned: 24, actual: 24, early: false }],
  contractions: 3,
});

test('a new install starts at PB 0:47', () => {
  assert.equal(loadState(memoryStorage()).pb.seconds, 47);
});

test('state survives a save and load', () => {
  const storage = memoryStorage();
  const state = defaultState();
  setPB(state, 65, 'test', new Date(2026, 5, 1, 9));
  upsertSession(state, session('a', 'co2', new Date(2026, 5, 2, 9)));
  state.settings.voice = false;
  assert.equal(saveState(storage, state), true);
  assert.deepEqual(loadState(storage), state);
});

test('upsert replaces a session with the same id', () => {
  const state = defaultState();
  upsertSession(state, session('a', 'co2', new Date(), 'aborted'));
  upsertSession(state, session('a', 'co2', new Date()));
  assert.equal(state.sessions.length, 1);
  assert.equal(state.sessions[0].status, 'completed');
});

test('corrupt storage is set aside, not lost', () => {
  const storage = memoryStorage({ [STORAGE_KEY]: '{oops' });
  assert.equal(loadState(storage).pb.seconds, 47);
  assert.equal(storage.data[`${STORAGE_KEY}.corrupt`], '{oops');
});

test('export then import restores everything but the safety acknowledgement', () => {
  const state = defaultState();
  state.safetyAckAt = new Date().toISOString();
  setPB(state, 90, 'manual');
  upsertSession(state, session('a', 'o2', new Date()));
  const fresh = defaultState();
  const restored = importJSON(exportJSON(state), fresh);
  assert.equal(restored.safetyAckAt, null);
  assert.deepEqual({ ...restored, safetyAckAt: state.safetyAckAt }, state);
});

test('import rejects other files', () => {
  for (const text of ['nope', '{}', '[1]', '{"app":"breath-table-trainer","version":1,"data":{}}']) {
    assert.throws(() => importJSON(text, defaultState()), Error, text);
  }
});

test('imported values are validated', () => {
  const state = sanitizeState({
    pb: { seconds: 99999 },
    settings: { co2: { holdPct: 400 }, voice: 'yes' },
    sessions: [
      session('ok', 'co2', new Date()),
      { ...session('<img src=x>', 'co2', new Date()) },
      { ...session('bad-type', 'co2', new Date()), type: 'swim' },
      { ...session('odd', 'co2', new Date()), contractions: '<b>' },
    ],
  });
  assert.equal(state.pb.seconds, 47);
  assert.equal(state.settings.co2.holdPct, 100);
  assert.equal(state.settings.voice, true);
  assert.deepEqual(state.sessions.map((s) => s.id).sort(), ['odd', 'ok']);
  assert.equal(state.sessions.find((s) => s.id === 'odd').contractions, null);
});

test('PB retest is prompted every 14 days', () => {
  const tested = new Date(2026, 9, 25, 23, 0).toISOString();
  assert.equal(retestStatus(tested, new Date(2026, 10, 7, 23, 59)).due, false);
  assert.equal(retestStatus(tested, new Date(2026, 10, 8, 0, 1)).due, true);
  assert.equal(retestStatus(null).due, true);
});

test('weekly counts use Monday weeks and ignore aborted and max sessions', () => {
  const sessions = [
    session('1', 'co2', new Date(2026, 10, 30, 8)), // Monday
    session('2', 'co2', new Date(2026, 11, 6, 22)), // Sunday, same week
    session('3', 'o2', new Date(2026, 11, 7, 8)), // next Monday
    session('4', 'o2', new Date(2026, 11, 2, 8), 'aborted'),
    session('5', 'max', new Date(2026, 11, 2, 9)),
  ];
  assert.deepEqual(weekCounts(sessions, new Date(2026, 11, 3)), { co2: 2, o2: 0 });
});

test('streak counts weeks with 2 CO2 and 1 O2', () => {
  const week = (monday, id) => [
    session(`${id}a`, 'co2', new Date(2026, 10, monday, 8)),
    session(`${id}b`, 'o2', new Date(2026, 10, monday + 2, 8)),
    session(`${id}c`, 'co2', new Date(2026, 10, monday + 4, 8)),
  ];
  const twoWeeks = [...week(16, 'x'), ...week(23, 'y')];
  assert.equal(weeklyStreak(twoWeeks, new Date(2026, 11, 1)), 2); // current week still open
  assert.equal(weeklyStreak([...twoWeeks, ...week(30, 'z')], new Date(2026, 11, 5)), 3);
  assert.equal(weeklyStreak(week(16, 'x'), new Date(2026, 11, 1)), 0); // a week was missed
});

test('typed times accept m:ss or seconds', () => {
  assert.equal(parseTime('2:00'), 120);
  assert.equal(parseTime(' 0:15 '), 15);
  assert.equal(parseTime('90'), 90);
  for (const text of ['', 'abc', '1:75', '-5', '1:2:3']) assert.equal(parseTime(text), null, text);
});

test('time formatting and month grid', () => {
  assert.equal(formatTime(47), '0:47');
  assert.equal(formatTime(120), '2:00');
  assert.equal(formatTime(0.2, Math.ceil), '0:01');
  assert.equal(formatTime(59.9, Math.floor), '0:59');
  const december = monthGrid(2026, 11); // 1 Dec 2026 is a Tuesday
  assert.equal(december.length, 32);
  assert.equal(december[0], null);
  assert.equal(december[1].getDate(), 1);
});

test('older settings keep the same rests after the first-rest change', () => {
  const old = { settings: { co2: { rounds: 8, holdPct: 50, restStart: 120, restStep: 15, minRest: 15 } } };
  const once = sanitizeState(old);
  assert.equal(once.settings.co2.restStart, 105);
  assert.equal(sanitizeState(JSON.parse(JSON.stringify(once))).settings.co2.restStart, 105);
  assert.equal(sanitizeState({}).settings.co2.restStart, 105);
});
