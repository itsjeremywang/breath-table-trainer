import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_BREATHE_UP,
  RECOVERY_SECONDS,
  SessionEngine,
  maxTestSegments,
  pacerFor,
  phaseFor,
  tableSegments,
} from '../js/engine.js';
import { generateCO2Table, generateO2Table } from '../js/tables.js';

/** Tick every 100 ms until `until` returns true. Returns events with their time. */
function run(engine, clock, until = () => engine.status !== 'running') {
  const log = [];
  for (let i = 0; i < 100000 && !until(); i += 1) {
    clock.now += 100;
    for (const event of engine.tick(clock.now)) log.push({ ...event, at: clock.now });
  }
  return log;
}

function started(segments) {
  const engine = new SessionEngine(segments);
  const clock = { now: 0 };
  engine.start(0);
  return { engine, clock };
}

const inHold = (engine) => () => engine.segment.kind === 'hold';

test('segments: rest then hold for each round, then a final recovery', () => {
  const segments = tableSegments(generateCO2Table(47));
  assert.equal(segments.length, 17);
  assert.deepEqual(segments[0], { kind: 'rest', round: 1, duration: 15 });
  assert.deepEqual(segments[1], { kind: 'hold', round: 1, duration: 24 });
  assert.deepEqual(segments[16], { kind: 'recover', round: 8, duration: RECOVERY_SECONDS });
});

test('a full session records every planned hold', () => {
  for (const table of [generateCO2Table(47), generateO2Table(120)]) {
    const { engine, clock } = started(tableSegments(table));
    const log = run(engine, clock);
    assert.equal(engine.status, 'finished');
    assert.deepEqual(engine.results.map((r) => r.actual), table.rounds.map((r) => r.hold));
    assert.ok(engine.results.every((r) => !r.early));
    assert.equal(log.filter((e) => e.type === 'prepare').length, 8);
    assert.equal(log.filter((e) => e.type === 'halfway').length, 8);
    assert.deepEqual(
      log.filter((e) => e.type === 'countdown').slice(0, 3).map((e) => e.n),
      [3, 2, 1],
    );
    assert.equal(log.filter((e) => e.type === 'countdown').length, 24);
  }
});

test('cues fire at the right moments', () => {
  const { engine, clock } = started(tableSegments(generateCO2Table(120)));
  const log = run(engine, clock, inHold(engine));
  assert.equal(log.find((e) => e.type === 'prepare').at, 5_000);
  assert.deepEqual(log.filter((e) => e.type === 'countdown').map((e) => e.at), [12_000, 13_000, 14_000]);
  const holdStart = clock.now;
  const hold = run(engine, clock, () => engine.segment.kind !== 'hold');
  assert.equal(hold.find((e) => e.type === 'halfway').at - holdStart, 30_000);
  assert.equal(hold.find((e) => e.type === 'holdEnd').at - holdStart, 60_000);
});

test('ending a hold early logs the actual time and moves to the rest', () => {
  const { engine, clock } = started(tableSegments(generateCO2Table(120)));
  run(engine, clock, inHold(engine));
  clock.now += 21_400;
  const events = engine.endHold(clock.now);
  assert.equal(events[0].type, 'holdEnd');
  assert.deepEqual(engine.results[0], { round: 1, planned: 60, actual: 21.4, early: true });
  assert.deepEqual(engine.segment, { kind: 'rest', round: 2, duration: 105 });
});

test('a late tick never records more than the planned hold or shortens the rest', () => {
  const { engine, clock } = started(tableSegments(generateCO2Table(47)));
  run(engine, clock, inHold(engine));
  clock.now += 600_000;
  engine.tick(clock.now);
  assert.equal(engine.results[0].actual, 24);
  assert.equal(engine.segment.kind, 'rest');
  assert.equal(engine.remaining(clock.now), 105);
});

test('pausing during a hold ends it, so resuming cannot extend it', () => {
  const { engine, clock } = started(tableSegments(generateCO2Table(120)));
  run(engine, clock, inHold(engine));
  clock.now += 10_000;
  engine.pause(clock.now);
  assert.equal(engine.status, 'paused');
  assert.equal(engine.results[0].actual, 10);
  assert.equal(engine.segment.kind, 'rest');
  clock.now += 300_000;
  assert.deepEqual(engine.tick(clock.now), []);
  engine.resume(clock.now);
  assert.equal(engine.remaining(clock.now), 105);
});

test('pause freezes a rest; resuming near its end leaves 10 s to prepare', () => {
  const { engine, clock } = started(tableSegments(generateCO2Table(47)));
  run(engine, clock, () => engine.segment.round === 2);
  clock.now += 35_000;
  engine.pause(clock.now);
  clock.now += 450_000;
  engine.resume(clock.now);
  assert.equal(engine.remaining(clock.now), 70);

  clock.now += 68_000;
  engine.tick(clock.now);
  engine.pause(clock.now);
  engine.resume(clock.now);
  assert.equal(engine.remaining(clock.now), 10);
  assert.equal(engine.tick(clock.now)[0].type, 'prepare');
});

test('abort during a hold logs it and stops the session', () => {
  const { engine, clock } = started(tableSegments(generateCO2Table(47)));
  run(engine, clock, inHold(engine));
  clock.now += 5_000;
  const events = engine.abort(clock.now);
  assert.deepEqual(events.map((e) => e.type).at(-1), 'aborted');
  assert.equal(engine.results.length, 1);
  assert.equal(engine.status, 'aborted');
  assert.deepEqual(engine.tick(clock.now + 100_000), []);
});

test('max test: 2 minute breathe-up, then an open hold that only a tap ends', () => {
  const { engine, clock } = started(maxTestSegments());
  run(engine, clock, inHold(engine));
  assert.equal(clock.now, MAX_BREATHE_UP * 1000);
  assert.equal(engine.remaining(clock.now), null);
  clock.now += 3_600_000;
  assert.deepEqual(engine.tick(clock.now), []);
  clock.now -= 3_600_000;
  clock.now += 62_500;
  engine.endHold(clock.now);
  assert.deepEqual(engine.results[0], { round: 1, planned: null, actual: 62.5, early: false });
  run(engine, clock);
  assert.equal(engine.status, 'finished');
});

test('phases: BREATHE first, RECOVER after each hold, then BREATHE again', () => {
  const first = { kind: 'rest', round: 1, duration: 120 };
  const later = { kind: 'rest', round: 2, duration: 105 };
  assert.equal(phaseFor(first, 0), 'BREATHE');
  assert.equal(phaseFor(later, 0), 'RECOVER');
  assert.equal(phaseFor(later, RECOVERY_SECONDS), 'BREATHE');
  assert.equal(phaseFor({ kind: 'hold', round: 1, duration: 24 }, 0), 'HOLD');
});

test('recovery breathing is exactly 3 breaths and fits the shortest default rest', () => {
  assert.ok(RECOVERY_SECONDS <= 15);
  const rest = { kind: 'rest', round: 8, duration: 15 };
  const breaths = new Set();
  for (let t = 0; t < RECOVERY_SECONDS; t += 0.1) breaths.add(pacerFor(rest, t).breath);
  assert.deepEqual([...breaths], [1, 2, 3]);
});

test('pacer breathes 4 s in, 8 s out and ends on a last inhale', () => {
  const rest = { kind: 'rest', round: 1, duration: 120 };
  assert.equal(pacerFor(rest, 0).label, 'Breathe in');
  assert.equal(pacerFor(rest, 3.9).label, 'Breathe in');
  assert.equal(pacerFor(rest, 4).label, 'Breathe out');
  assert.equal(pacerFor(rest, 11.9).label, 'Breathe out');
  assert.equal(pacerFor(rest, 12).label, 'Breathe in');
  assert.equal(pacerFor(rest, 116).label, 'Last breath in');
  assert.equal(pacerFor(rest, 120).scale, 1);
  for (let t = 0; t <= 120; t += 0.1) {
    const { scale } = pacerFor(rest, t);
    assert.ok(scale >= -1e-9 && scale <= 1 + 1e-9);
  }
  assert.equal(pacerFor({ kind: 'hold', round: 1, duration: 24 }, 3), null);
});
