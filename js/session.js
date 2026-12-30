// The live session screen (tables and max test) and the summary that follows it.

import { normalizePB, PB_LIMITS } from './tables.js';
import {
  SessionEngine,
  PACER,
  RECOVERY_BREATHS,
  maxTestSegments,
  pacerFor,
  phaseFor,
  tableSegments,
} from './engine.js';
import { setPB, upsertSession } from './storage.js';
import { TYPE_NAMES, formatTime } from './stats.js';
import { cues, unlockAudio, keepAwake, allowSleep, setCueOptions } from './cues.js';
import { store } from './store.js';
import { $, ask, closeDialog } from './ui.js';
import { ratingControl, roundsTable } from './record.js';

const TICK_MS = 100;
/** Ignore a second tap on the stop button this soon after a hold starts. */
const MIN_STOP_SECONDS = 1;

let active = null;

export const isSessionOpen = () => active !== null;

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function startSession(table, context) {
  open({ type: table.type, table, pb: table.pb, segments: tableSegments(table), ...context });
}

export function startMaxTest(context) {
  open({ type: 'max', table: null, pb: store.state.pb.seconds, segments: maxTestSegments(), ...context });
}

function open({ type, table, pb, segments, container, go }) {
  if (active) return;
  unlockAudio();
  setCueOptions(store.state.settings);

  active = {
    type,
    table,
    pb,
    container,
    go,
    engine: new SessionEngine(segments),
    id: newId(),
    date: new Date().toISOString(),
    timer: 0,
    confirming: false,
    interrupted: false,
    note: '',
    lastDuration: null,
  };

  document.body.dataset.screen = 'session';
  container.innerHTML = template(type);
  $('#end-hold', container).addEventListener('click', stopHold);
  $('#pause', container).addEventListener('click', togglePause);
  $('#abort', container).addEventListener('click', confirmAbort);
  $('#voice', container).addEventListener('click', toggleVoice);
  $('#dial', container).addEventListener('click', () => {
    if (active?.type === 'max') stopHold();
  });
  showVoiceState();

  // An extra history entry lets the Android back button ask before leaving.
  history.pushState({ session: true }, '');
  window.addEventListener('popstate', onBack);
  document.addEventListener('visibilitychange', onVisibility);

  const session = active;
  keepAwake().then((ok) => {
    if (active === session) $('#wake-warn', container).hidden = ok;
  });

  handle(active.engine.start(Date.now()));
  cues.start(type);
  active.timer = setInterval(update, TICK_MS);
  update();
}

function template(type) {
  return `
    <section class="session" data-phase="BREATHE">
      <header>
        <span class="badge">⚠ Land only</span>
        <span id="round" class="round"></span>
        <button id="voice" class="chip" type="button"></button>
      </header>
      <h1 id="phase" aria-live="polite"></h1>
      <div id="dial" class="dial">
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <circle class="track" cx="100" cy="100" r="90"/>
          <circle id="ring" class="ring" cx="100" cy="100" r="90" pathLength="100"
            transform="rotate(-90 100 100)"/>
        </svg>
        <div id="orb" class="orb"></div>
        <div class="readout">
          <div id="time" class="time" role="timer"></div>
          <div id="instruction" class="instruction"></div>
        </div>
      </div>
      <p id="detail" class="detail"></p>
      <p class="stop-rule">Stop if dizzy or tingly, or if you see tunnel vision.</p>
      <p id="wake-warn" class="wake-warn" hidden>Screen may sleep. Turn off auto-lock.</p>
      <div class="controls">
        <button id="end-hold" class="btn stop" type="button">${type === 'max' ? 'Tap to stop' : 'End hold'}</button>
        <div class="row">
          <button id="pause" class="btn secondary" type="button">Pause</button>
          <button id="abort" class="btn danger" type="button">Abort</button>
        </div>
      </div>
    </section>`;
}

// ---- Engine events ----

function handle(events) {
  for (const event of events) {
    if (event.type === 'segment') {
      if (event.segment.kind === 'hold') cues.hold();
      active.note = '';
    } else if (event.type === 'prepare') cues.prepare();
    else if (event.type === 'countdown') cues.countdown(event.n);
    else if (event.type === 'halfway') cues.halfway();
    else if (event.type === 'holdEnd') {
      cues.breathe();
      if (active.type === 'max') active.maxResult = event.actual;
      saveRecord();
    } else if (event.type === 'finished') {
      cues.finished();
      finish();
      return;
    }
  }
}

function update() {
  if (!active) return;
  handle(active.engine.tick(Date.now()));
  if (active) draw();
}

function draw() {
  const { engine, container, type, pb } = active;
  const now = Date.now();
  const segment = engine.segment;
  const elapsed = engine.elapsed(now);
  const paused = engine.status === 'paused';
  const phase = phaseFor(segment, elapsed);
  const open = segment.duration === null;
  const holding = segment.kind === 'hold';
  const screen = $('.session', container);

  screen.dataset.phase = phase;
  screen.dataset.paused = paused;
  screen.dataset.type = type;
  screen.dataset.holding = holding;

  setText('#round', type === 'max' ? 'Max test' : `Round ${segment.round} of ${engine.totalRounds}`);
  setText('#phase', paused ? 'PAUSED' : phase);
  setText('#time', open ? formatTime(elapsed, Math.floor) : formatTime(engine.remaining(now), Math.ceil));

  // Ring: time left in a timed segment; progress towards the PB in a max hold.
  const fraction = open ? Math.min(1, elapsed / pb) : 1 - Math.min(1, elapsed / segment.duration);
  $('#ring', container).style.strokeDashoffset = String(100 * (1 - fraction));

  const pacer = paused ? null : pacerFor(segment, elapsed);
  const orb = $('#orb', container);
  orb.style.transform = `scale(${pacer ? 0.35 + 0.65 * pacer.scale : 0.35})`;
  orb.style.opacity = pacer ? '' : '0';

  let instruction = '';
  if (paused) instruction = 'Breathe normally';
  else if (holding) instruction = 'Stay relaxed';
  else if (segment.kind === 'rest' && engine.remaining(now) <= PACER.inhale) instruction = 'Last breath in';
  else if (pacer) instruction = pacer.count ? `${pacer.label} ${pacer.count}` : pacer.label;
  setText('#instruction', instruction);

  setText('#detail', detailText(segment, elapsed, phase, pacer));

  const endHold = $('#end-hold', container);
  endHold.hidden = !holding;
  setText('#pause', paused ? 'Resume' : holding ? 'End & pause' : 'Pause');
}

function detailText(segment, elapsed, phase, pacer) {
  const { engine, type, pb, note, maxResult } = active;
  if (note) return note;
  if (segment.kind === 'hold') {
    return segment.duration === null
      ? `Current PB ${formatTime(pb)}`
      : `${formatTime(elapsed, Math.floor)} of ${formatTime(segment.duration)}`;
  }
  const lines = [];
  if (type === 'max' && segment.kind === 'recover') lines.push(`Your hold: ${formatTime(maxResult, Math.floor)}`);
  if (phase === 'RECOVER' && pacer) lines.push(`Recovery breath ${pacer.breath} of ${RECOVERY_BREATHS}`);
  if (segment.kind === 'rest') {
    const next = engine.segments[engine.index + 1];
    if (engine.remaining(Date.now()) <= 10 && segment.duration > 10) lines.push('Prepare');
    else if (phase === 'BREATHE') lines.push('Gentle breaths. Do not hyperventilate.');
    if (next.duration !== null) lines.push(`Next hold ${formatTime(next.duration)}`);
  }
  return lines.join('\n');
}

function setText(selector, text) {
  const el = $(selector, active.container);
  if (el.textContent !== text) el.textContent = text;
}

// ---- Controls ----

function stopHold() {
  const { engine } = active;
  const now = Date.now();
  if (engine.segment.kind !== 'hold' || engine.elapsed(now) < MIN_STOP_SECONDS) return;
  handle(engine.endHold(now));
  update();
}

function togglePause() {
  const { engine } = active;
  unlockAudio();
  if (engine.status === 'paused') {
    handle(engine.resume(Date.now()));
    active.note = '';
    const session = active;
    keepAwake().then((ok) => {
      if (active === session) $('#wake-warn', session.container).hidden = ok;
    });
  } else {
    pause();
  }
  update();
}

function pause() {
  const { engine } = active;
  const wasHolding = engine.segment.kind === 'hold';
  handle(engine.pause(Date.now()));
  if (wasHolding && active) active.note = 'Hold ended and logged. Take 3 recovery breaths.';
}

async function confirmAbort() {
  const session = active;
  if (!session || session.confirming) return;
  const { engine } = session;

  // Nothing left to lose once the last hold is over.
  if (engine.segment.kind === 'recover') {
    abort();
    return;
  }

  const wasRunning = engine.status === 'running';
  if (wasRunning) pause();
  if (active !== session) return; // pausing the last hold can only lead to recovery
  draw();

  session.confirming = true;
  const answer = await ask(
    session.type === 'max' ? 'Cancel the max test?' : 'End this session?',
    session.engine.results.length
      ? 'The holds you have done are saved.'
      : 'Nothing will be saved.',
    [
      { label: 'End session', value: 'end', style: 'danger' },
      { label: 'Keep going', value: 'resume', style: 'primary' },
    ],
  );
  session.confirming = false;
  if (active !== session) return;

  if (answer === 'end') abort();
  else if (answer === 'resume' && wasRunning) togglePause();
}

function abort() {
  handle(active.engine.abort(Date.now()));
  cues.silence();
  finish();
}

function toggleVoice() {
  unlockAudio();
  store.state.settings.voice = !store.state.settings.voice;
  store.save();
  setCueOptions(store.state.settings);
  showVoiceState();
}

function showVoiceState() {
  const on = store.state.settings.voice;
  const button = $('#voice', active.container);
  button.textContent = on ? 'Voice on' : 'Voice off';
  button.setAttribute('aria-pressed', String(on));
}

function onBack() {
  if (!active) return;
  history.pushState({ session: true }, '');
  confirmAbort();
}

function onVisibility() {
  if (!active || document.visibilityState !== 'hidden') return;
  const { engine } = active;
  if (engine.status !== 'running') return;
  // A max hold keeps timing (the clock stays accurate); it is flagged on the result.
  if (active.type === 'max' && engine.segment.kind === 'hold') {
    active.interrupted = true;
    return;
  }
  pause();
  if (active) {
    active.note ||= 'Paused because you left the app.';
    draw();
  }
}

// ---- Saving and finishing ----

function buildRecord() {
  const { engine, id, date, type, pb, table } = active;
  const planned = type === 'max' ? [{ round: 1, rest: null, hold: null }] : table.rounds;
  const rounds = planned.map((r) => {
    const result = engine.results.find((x) => x.round === r.round);
    return {
      round: r.round,
      rest: r.rest,
      planned: r.hold,
      actual: result ? result.actual : null,
      early: result?.early ?? false,
    };
  });
  const existing = store.state.sessions.find((s) => s.id === id);
  return {
    id,
    date,
    type,
    pb,
    status: rounds.every((r) => r.actual !== null) ? 'completed' : 'aborted',
    rounds,
    contractions: existing?.contractions ?? null,
  };
}

/** Saved after every hold, so nothing is lost if the phone closes the app. */
function saveRecord() {
  if (!active.engine.results.length) return;
  upsertSession(store.state, buildRecord());
  store.save();
}

function finish() {
  const session = active;
  saveRecord();
  const record = session.engine.results.length ? buildRecord() : null;

  clearInterval(session.timer);
  window.removeEventListener('popstate', onBack);
  document.removeEventListener('visibilitychange', onVisibility);
  closeDialog();
  allowSleep();
  active = null;

  if (!record) {
    session.go('#home');
    return;
  }
  document.body.dataset.screen = 'summary';
  if (record.type === 'max') renderMaxResult(session, record);
  else renderSummary(session, record);
  window.scrollTo(0, 0);
}

function renderSummary({ container, go }, record) {
  const done = record.rounds.filter((r) => r.actual !== null).length;
  container.innerHTML = `
    <h1>${record.status === 'completed' ? 'Session complete' : 'Session ended early'}</h1>
    <p>${TYPE_NAMES[record.type]} · ${done} of ${record.rounds.length} holds · saved</p>
    ${roundsTable(record)}
    <div id="rating"></div>
    <button class="btn primary" id="done" type="button">Done</button>`;
  $('#rating', container).replaceWith(ratingControl(record.id));
  $('#done', container).addEventListener('click', () => go('#home'));
}

function renderMaxResult({ container, go, interrupted }, record) {
  const held = record.rounds[0].actual;
  const previous = store.state.pb.seconds;
  const usable = held >= PB_LIMITS.min && held <= PB_LIMITS.max;
  const seconds = usable ? normalizePB(held) : Math.floor(held);
  const difference = seconds - previous;
  const comparison =
    difference > 0
      ? `${formatTime(difference)} longer than your PB of ${formatTime(previous)}.`
      : difference < 0
        ? `${formatTime(-difference)} shorter than your PB of ${formatTime(previous)}.`
        : `Equal to your PB of ${formatTime(previous)}.`;

  container.innerHTML = `
    <h1>Your hold</h1>
    <p class="result">${formatTime(seconds)}</p>
    <p class="center">${comparison}</p>
    ${interrupted ? '<p class="warn">The app was in the background during this hold. Check the time before saving it.</p>' : ''}
    <div id="choice">
      ${
        usable
          ? `<button class="btn primary" id="save-pb" type="button">Save ${formatTime(seconds)} as new PB</button>
             <button class="btn secondary" id="keep-pb" type="button">Keep PB at ${formatTime(previous)}</button>`
          : `<p class="warn">Too short or too long to use as a PB (${formatTime(PB_LIMITS.min)} to ${formatTime(PB_LIMITS.max)}).</p>`
      }
    </div>
    <div id="rating"></div>
    <button class="btn secondary" id="done" type="button">Done</button>`;

  $('#rating', container).replaceWith(ratingControl(record.id));
  $('#done', container).addEventListener('click', () => go('#home'));

  const decided = (message) => {
    const p = document.createElement('p');
    p.className = 'confirmed';
    p.textContent = message;
    $('#choice', container).replaceChildren(p);
  };
  $('#save-pb', container)?.addEventListener('click', () => {
    setPB(store.state, seconds, 'test');
    store.save();
    decided(`New PB saved: ${formatTime(seconds)}. Your tables are updated.`);
  });
  $('#keep-pb', container)?.addEventListener('click', () => {
    // The test still counts, so the 14-day reminder starts again.
    store.state.pb.testedAt = new Date().toISOString();
    store.save();
    decided(`PB stays at ${formatTime(previous)}.`);
  });
}
