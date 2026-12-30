// Session state machine. Pure: the caller passes the current time in milliseconds,
// so it can be tested with a fake clock and stays accurate when timers are throttled.

export const PACER = Object.freeze({ inhale: 4, exhale: 8 });
export const RECOVERY_BREATH = Object.freeze({ inhale: 1, hold: 1.5, exhale: 2 });
export const RECOVERY_BREATHS = 3;
const RECOVERY_CYCLE = RECOVERY_BREATH.inhale + RECOVERY_BREATH.hold + RECOVERY_BREATH.exhale;
export const RECOVERY_SECONDS = RECOVERY_CYCLE * RECOVERY_BREATHS;
export const MAX_BREATHE_UP = 120;
export const PREPARE_AT = 10;

/**
 * Each round is "rest, then hold". The first rest is only a short get-ready countdown;
 * later rests start with the recovery breaths. A last recovery follows the final hold.
 */
export function tableSegments(table) {
  const segments = [];
  for (const r of table.rounds) {
    segments.push({ kind: 'rest', round: r.round, duration: r.rest });
    segments.push({ kind: 'hold', round: r.round, duration: r.hold });
  }
  segments.push({ kind: 'recover', round: table.rounds.length, duration: RECOVERY_SECONDS });
  return segments;
}

/** A max test hold is open-ended (duration null): only the user stops it. */
export function maxTestSegments() {
  return [
    { kind: 'rest', round: 1, duration: MAX_BREATHE_UP },
    { kind: 'hold', round: 1, duration: null },
    { kind: 'recover', round: 1, duration: RECOVERY_SECONDS },
  ];
}

export class SessionEngine {
  constructor(segments) {
    this.segments = segments;
    this.index = 0;
    this.status = 'idle'; // idle | running | paused | finished | aborted
    this.segmentStart = 0;
    this.pausedElapsed = 0;
    this.fired = new Set();
    /** One entry per finished hold: { round, planned, actual, early }. */
    this.results = [];
  }

  get segment() {
    return this.segments[this.index];
  }

  get totalRounds() {
    return this.segments.filter((s) => s.kind === 'hold').length;
  }

  /** Seconds spent in the current segment. */
  elapsed(now) {
    if (this.status === 'running') return Math.max(0, (now - this.segmentStart) / 1000);
    return this.pausedElapsed;
  }

  /** Seconds left in the current segment, or null for an open-ended hold. */
  remaining(now) {
    const { duration } = this.segment;
    return duration === null ? null : Math.max(0, duration - this.elapsed(now));
  }

  start(now) {
    if (this.status !== 'idle') return [];
    this.status = 'running';
    return this.#enter(0, now);
  }

  tick(now) {
    if (this.status !== 'running') return [];
    const segment = this.segment;
    const elapsed = this.elapsed(now);
    const { duration } = segment;

    if (duration !== null && elapsed >= duration) {
      if (segment.kind === 'hold') return this.#finishHold(duration, false, now);
      // The next segment starts "now", so a late tick can never skip or shorten one.
      return this.#advance(now);
    }

    const events = [];
    if (segment.kind === 'rest') {
      const left = duration - elapsed;
      if (left <= 3) {
        const n = Math.max(1, Math.ceil(left));
        if (duration > n && !this.fired.has(`count${n}`)) {
          this.fired.add(`count${n}`);
          this.fired.add('prepare');
          events.push({ type: 'countdown', n });
        }
      } else if (left <= PREPARE_AT && duration > PREPARE_AT && !this.fired.has('prepare')) {
        this.fired.add('prepare');
        events.push({ type: 'prepare' });
      }
    } else if (segment.kind === 'hold' && duration !== null) {
      if (elapsed >= duration / 2 && !this.fired.has('halfway')) {
        this.fired.add('halfway');
        events.push({ type: 'halfway' });
      }
    }
    return events;
  }

  /** End the current hold now (early end of a table hold, or stopping a max test). */
  endHold(now) {
    if (this.status !== 'running' || this.segment.kind !== 'hold') return [];
    const { duration } = this.segment;
    const elapsed = this.elapsed(now);
    if (duration !== null && elapsed >= duration) return this.#finishHold(duration, false, now);
    return this.#finishHold(elapsed, duration !== null, now);
  }

  /**
   * A breath hold cannot be paused: pausing during one ends it (logging the real
   * time) and pauses at the start of the following recovery.
   */
  pause(now) {
    if (this.status !== 'running') return [];
    const events = this.segment.kind === 'hold' ? this.endHold(now) : [];
    this.pausedElapsed = this.elapsed(now);
    this.status = 'paused';
    return events;
  }

  /** Resuming a rest always leaves at least 10 s of warning before the next hold. */
  resume(now) {
    if (this.status !== 'paused') return [];
    const { kind, duration } = this.segment;
    if (kind === 'rest') {
      const lead = Math.min(PREPARE_AT, duration);
      if (duration - this.pausedElapsed < lead) this.pausedElapsed = duration - lead;
      this.fired.clear(); // so "Prepare" and the countdown play again
    }
    this.segmentStart = now - this.pausedElapsed * 1000;
    this.status = 'running';
    return [];
  }

  abort(now) {
    if (this.status === 'finished' || this.status === 'aborted') return [];
    const events = this.status === 'running' && this.segment.kind === 'hold' ? this.endHold(now) : [];
    this.pausedElapsed = this.elapsed(now);
    this.status = 'aborted';
    events.push({ type: 'aborted' });
    return events;
  }

  #finishHold(actual, early, now) {
    const { round, duration } = this.segment;
    const result = { round, planned: duration, actual: Math.round(actual * 10) / 10, early };
    this.results.push(result);
    return [{ type: 'holdEnd', ...result }, ...this.#advance(now)];
  }

  #advance(now) {
    if (this.index >= this.segments.length - 1) {
      this.pausedElapsed = this.segment.duration ?? this.elapsed(now);
      this.status = 'finished';
      return [{ type: 'finished' }];
    }
    return this.#enter(this.index + 1, now);
  }

  #enter(index, now) {
    this.index = index;
    this.segmentStart = now;
    this.pausedElapsed = 0;
    this.fired = new Set();
    return [{ type: 'segment', segment: this.segment }];
  }
}

/** Which label the screen shows: BREATHE, HOLD or RECOVER. */
export function phaseFor(segment, elapsed) {
  if (segment.kind === 'hold') return 'HOLD';
  if (segment.kind === 'recover') return 'RECOVER';
  return segment.round > 1 && elapsed < RECOVERY_SECONDS ? 'RECOVER' : 'BREATHE';
}

function pacedBreath(t) {
  const cycle = PACER.inhale + PACER.exhale;
  const at = ((t % cycle) + cycle) % cycle;
  if (at < PACER.inhale) {
    return { label: 'Breathe in', count: Math.ceil(PACER.inhale - at), scale: at / PACER.inhale };
  }
  return {
    label: 'Breathe out',
    count: Math.ceil(cycle - at),
    scale: 1 - (at - PACER.inhale) / PACER.exhale,
  };
}

/**
 * Animated pacer: { label, count, scale (0 = empty, 1 = full) } or null during holds.
 * Rests breathe 4 s in / 8 s out and finish on one last inhale.
 */
export function pacerFor(segment, elapsed) {
  const phase = phaseFor(segment, elapsed);
  if (phase === 'HOLD') return null;

  if (phase === 'RECOVER') {
    const breath = Math.min(RECOVERY_BREATHS, Math.floor(elapsed / RECOVERY_CYCLE) + 1);
    const at = Math.min(RECOVERY_CYCLE, elapsed - (breath - 1) * RECOVERY_CYCLE);
    const { inhale, hold, exhale } = RECOVERY_BREATH;
    if (at < inhale) return { label: 'Quick breath in', breath, scale: at / inhale };
    if (at < inhale + hold) return { label: 'Brief hold', breath, scale: 1 };
    return { label: 'Breathe out', breath, scale: Math.max(0, 1 - (at - inhale - hold) / exhale) };
  }

  const offset = segment.round > 1 ? RECOVERY_SECONDS : 0;
  const finalStart = segment.duration - PACER.inhale;
  if (elapsed >= finalStart && finalStart >= offset) {
    const from = pacedBreath(finalStart - offset).scale;
    const progress = Math.min(1, (elapsed - finalStart) / PACER.inhale);
    return {
      label: 'Last breath in',
      count: Math.max(1, Math.ceil(segment.duration - elapsed)),
      scale: from + (1 - from) * progress,
    };
  }
  return pacedBreath(elapsed - offset);
}
