// Routing, plus the safety, home and table preview screens.

import { generateTable, tableTotals, PB_LIMITS } from './tables.js';
import { setPB, STORAGE_KEY } from './storage.js';
import {
  TYPE_NAMES,
  WEEK_TARGET,
  dateKey,
  formatTime,
  retestStatus,
  weekCounts,
  weeklyStreak,
} from './stats.js';
import { setCueOptions } from './cues.js';
import { store } from './store.js';
import { $, closeDialog, toast } from './ui.js';
import { isSessionOpen, startSession, startMaxTest } from './session.js';
import { renderHistory } from './history.js';
import { renderSettings } from './settings.js';

const app = $('#app');
const tabs = $('#tabs');

export function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

function route() {
  if (isSessionOpen()) return;
  closeDialog();
  const [screen, arg] = location.hash.slice(1).split('/');
  const needsSafety = !store.state.safetyAckAt;
  tabs.hidden = needsSafety;
  document.body.dataset.screen = needsSafety ? 'safety' : screen || 'home';

  if (needsSafety) renderSafety(true);
  else if (screen === 'safety') renderSafety(false);
  else if (screen === 'preview' && (arg === 'co2' || arg === 'o2')) renderPreview(arg);
  else if (screen === 'preview' && arg === 'max') renderMaxIntro();
  else if (screen === 'history') renderHistory(app);
  else if (screen === 'settings') renderSettings(app);
  else renderHome();

  const tab = screen === 'history' || screen === 'settings' ? screen : 'home';
  for (const link of tabs.querySelectorAll('a')) {
    if (link.dataset.tab === tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
}

// ---- Safety ----

function renderSafety(firstTime) {
  app.innerHTML = `
    <section class="safety">
      <h1>Safety first</h1>
      <p class="lead">Breath-hold training can make you black out without warning.</p>
      <ul class="rules">
        <li><strong>Land only.</strong> Do these tables sitting or lying down. Never in water,
          in a bath, or while driving.</li>
        <li><strong>Never alone underwater.</strong> Never hold your breath underwater without a
          trained buddy watching.</li>
        <li><strong>Do not hyperventilate</strong> before holds.</li>
        <li><strong>Stop</strong> if you feel dizzy or tingly, or if you see tunnel vision.</li>
      </ul>
      <p class="muted">This app is not medical advice. If you are pregnant, or have a heart, lung,
        blood pressure or seizure condition, talk to a doctor before training.</p>
      ${
        firstTime
          ? `<label class="check"><input type="checkbox" id="agree">
               <span>I have read these rules and will follow them.</span></label>
             <button class="btn primary" id="accept" disabled>I understand</button>`
          : '<a class="btn primary" href="#settings">Back</a>'
      }
    </section>`;
  if (!firstTime) return;
  const button = $('#accept', app);
  $('#agree', app).addEventListener('change', (e) => {
    button.disabled = !e.target.checked;
  });
  button.addEventListener('click', () => {
    const { state } = store;
    state.safetyAckAt = new Date().toISOString();
    if (!state.pbHistory.length) setPB(state, state.pb.seconds, 'initial');
    store.save();
    go('#home');
  });
}

// ---- Home ----

function pbAge(status) {
  if (status.daysSince === null) return 'Not tested yet';
  const when = status.daysSince <= 0 ? 'today' : status.daysSince === 1 ? 'yesterday' : `${status.daysSince} days ago`;
  const next = status.due
    ? 'retest due'
    : `retest in ${status.daysLeft} day${status.daysLeft === 1 ? '' : 's'}`;
  return `Set ${when} · ${next}`;
}

function renderHome() {
  const { state } = store;
  const pb = state.pb.seconds;
  const retest = retestStatus(state.pb.testedAt);
  const showRetest = retest.due && state.retestSnoozedOn !== dateKey(new Date());
  const co2 = generateTable('co2', pb, state.settings);
  const o2 = generateTable('o2', pb, state.settings);
  const week = weekCounts(state.sessions);
  const streak = weeklyStreak(state.sessions);
  const minutes = (t) => `${Math.ceil(tableTotals(t).total / 60)} min`;

  app.innerHTML = `
    <h1>Breath Table Trainer</h1>
    ${
      showRetest
        ? `<section class="card banner">
             <h2>Time to retest your PB</h2>
             <p>${retest.daysSince === null ? 'Your PB has no test date.' : `It is ${retest.daysSince} days old.`}
               A fresh max keeps your tables right.</p>
             <a class="btn primary" href="#preview/max">Start max test</a>
             <button class="btn secondary" id="snooze">Remind me tomorrow</button>
           </section>`
        : ''
    }
    <section class="card pb">
      <div class="pb-row">
        <div>
          <p class="label">Personal best</p>
          <p class="pb-value">${formatTime(pb)}</p>
          <p class="muted">${pbAge(retest)}</p>
        </div>
        <button class="btn secondary small" id="edit-pb" aria-expanded="false">Edit</button>
      </div>
      <form id="pb-form" hidden novalidate>
        <p>Enter your current max static hold.</p>
        <div class="time-inputs">
          <label>Minutes<input id="pb-min" type="number" inputmode="numeric" min="0" max="15"
            value="${Math.floor(pb / 60)}"></label>
          <label>Seconds<input id="pb-sec" type="number" inputmode="numeric" min="0" max="59"
            value="${pb % 60}"></label>
        </div>
        <button class="btn primary" type="submit">Save PB</button>
      </form>
    </section>

    <a class="card train co2" href="#preview/co2">
      <h2>CO₂ table</h2>
      <p>Tolerate the urge to breathe</p>
      <p class="muted">${co2.rounds.length} rounds · hold ${formatTime(co2.rounds[0].hold)} · ${minutes(co2)}</p>
    </a>
    <a class="card train o2" href="#preview/o2">
      <h2>O₂ table</h2>
      <p>Go longer on less oxygen</p>
      <p class="muted">${o2.rounds.length} rounds · hold ${formatTime(o2.rounds[0].hold)} to
        ${formatTime(o2.rounds.at(-1).hold)} · ${minutes(o2)}</p>
    </a>
    <a class="card train max" href="#preview/max">
      <h2>Max test</h2>
      <p>2 min breathe-up, then one timed hold</p>
    </a>

    <a class="card week" href="#history">
      <p class="label">This week</p>
      <p>CO₂ <strong>${week.co2}/${WEEK_TARGET.co2}</strong> · O₂ <strong>${week.o2}/${WEEK_TARGET.o2}</strong></p>
      <p class="muted">Streak: ${streak} week${streak === 1 ? '' : 's'}</p>
    </a>`;

  $('#snooze', app)?.addEventListener('click', () => {
    store.state.retestSnoozedOn = dateKey(new Date());
    store.save();
    renderHome();
  });

  const form = $('#pb-form', app);
  const edit = $('#edit-pb', app);
  edit.addEventListener('click', () => {
    form.hidden = !form.hidden;
    edit.setAttribute('aria-expanded', String(!form.hidden));
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const minutesValue = Number($('#pb-min', app).value);
    const secondsValue = Number($('#pb-sec', app).value);
    const total = minutesValue * 60 + secondsValue;
    const valid =
      Number.isInteger(minutesValue) && Number.isInteger(secondsValue) &&
      minutesValue >= 0 && secondsValue >= 0 && secondsValue <= 59 &&
      total >= PB_LIMITS.min && total <= PB_LIMITS.max;
    if (!valid) {
      toast(`Enter a time from ${formatTime(PB_LIMITS.min)} to ${formatTime(PB_LIMITS.max)}.`);
      return;
    }
    setPB(store.state, total, 'manual');
    store.save();
    toast(`PB set to ${formatTime(total)}`);
    renderHome();
  });
}

// ---- Previews ----

const DESCRIPTIONS = {
  co2: 'Same hold every round, with less rest each time.',
  o2: 'Same rest every round, with a longer hold each time.',
};

function renderPreview(type) {
  const table = generateTable(type, store.state.pb.seconds, store.state.settings);
  const totals = tableTotals(table);
  app.innerHTML = `
    <a class="back" href="#home">‹ Train</a>
    <h1>${TYPE_NAMES[type]}</h1>
    <p>${DESCRIPTIONS[type]}</p>
    <p class="muted">From your PB of ${formatTime(table.pb)}</p>
    <table class="rounds">
      <thead><tr><th>Round</th><th>Breathe</th><th>Hold</th><th>% PB</th></tr></thead>
      <tbody>
        ${table.rounds
          .map(
            (r) => `<tr><td>${r.round}</td><td>${formatTime(r.rest)}</td>
              <td class="hold">${formatTime(r.hold)}</td>
              <td>${Math.round((r.hold / table.pb) * 100)}%</td></tr>`,
          )
          .join('')}
      </tbody>
    </table>
    <p class="muted">Total ${formatTime(totals.total)}, of which ${formatTime(totals.hold)} holding.
      Breathe calmly for a couple of minutes before you start: round 1 begins after a short
      countdown.</p>
    <p class="warn">Sit or lie down on dry land. Do not hyperventilate.</p>
    <button class="btn primary start" id="start">Start session</button>
    <a class="btn secondary" href="#settings">Edit table settings</a>`;
  $('#start', app).addEventListener('click', () => {
    tabs.hidden = true;
    startSession(table, { container: app, go });
  });
}

function renderMaxIntro() {
  app.innerHTML = `
    <a class="back" href="#home">‹ Train</a>
    <h1>Max test</h1>
    <ol class="steps">
      <li>Breathe calmly with the pacer for 2 minutes: 4 s in, 8 s out.</li>
      <li>On “Hold”, take your last breath in and hold.</li>
      <li>Tap the big button the moment you breathe again.</li>
      <li>Choose whether to save the result as your new PB.</li>
    </ol>
    <p class="warn">Sit or lie down on dry land, ideally with someone nearby. Do not
      hyperventilate. Stop at once if you feel dizzy or tingly, or see tunnel vision.</p>
    <p class="muted">Current PB ${formatTime(store.state.pb.seconds)}</p>
    <button class="btn primary start" id="start">Start breathe-up</button>`;
  $('#start', app).addEventListener('click', () => {
    tabs.hidden = true;
    startMaxTest({ container: app, go });
  });
}

// ---- Boot ----

window.addEventListener('hashchange', route);
// Pick up changes made in another tab of the app.
window.addEventListener('storage', (e) => {
  if (e.key !== STORAGE_KEY || isSessionOpen()) return;
  store.reload();
  route();
});
// Refresh date-based prompts when the app comes back to the foreground.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && ['', '#home'].includes(location.hash)) {
    if ($('#pb-form', app)?.hidden) route();
  }
});

setCueOptions(store.state.settings);
route();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {
    /* not available on insecure origins: the app works, just not offline */
  });
}
// Ask the browser not to evict saved sessions when space runs low.
navigator.storage?.persist?.().catch(() => {});
