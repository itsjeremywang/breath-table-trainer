// Table settings and cue toggles. Every change is validated and saved immediately.

import { LIMITS, sanitizeTableSettings } from './tables.js';
import { defaultSettings } from './storage.js';
import { formatTime, parseTime } from './stats.js';
import { cues, setCueOptions, unlockAudio } from './cues.js';
import { store } from './store.js';
import { $, $$, ask, toast } from './ui.js';

const FIELDS = {
  co2: [
    { key: 'rounds', label: 'Rounds', step: 1 },
    { key: 'holdPct', label: 'Hold (% of PB)', step: 5 },
    { key: 'restStart', label: 'Rest after first hold', step: 5, time: true },
    { key: 'restStep', label: 'Rest drops by', step: 5, time: true },
    { key: 'minRest', label: 'Minimum rest', step: 5, time: true },
  ],
  o2: [
    { key: 'rounds', label: 'Rounds', step: 1 },
    { key: 'rest', label: 'Rest', step: 5, time: true },
    { key: 'startPct', label: 'First hold (% of PB)', step: 5 },
    { key: 'endPct', label: 'Last hold (% of PB)', step: 5 },
  ],
};

const CUES = [
  { key: 'voice', label: 'Voice prompts' },
  { key: 'sound', label: 'Beeps' },
  { key: 'vibration', label: 'Vibration' },
];

const show = (field, value) => (field.time ? formatTime(value) : String(value));

function stepper(type, field) {
  const id = `${type}-${field.key}`;
  return `<div class="field" data-type="${type}" data-key="${field.key}">
    <label for="${id}">${field.label}</label>
    <div class="stepper">
      <button type="button" data-delta="-1" aria-label="Decrease ${field.label}">−</button>
      <input id="${id}" ${field.time ? 'type="text"' : 'type="number" inputmode="numeric"'}
        autocomplete="off" value="${show(field, store.state.settings[type][field.key])}">
      <button type="button" data-delta="1" aria-label="Increase ${field.label}">+</button>
    </div>
  </div>`;
}

export function renderSettings(app) {
  const { settings } = store.state;
  const canVibrate = typeof navigator.vibrate === 'function';
  app.innerHTML = `
    <h1>Settings</h1>
    <section class="card">
      <h2>CO₂ table</h2>
      ${FIELDS.co2.map((f) => stepper('co2', f)).join('')}
      <a class="btn secondary" href="#preview/co2">Preview CO₂ table</a>
    </section>
    <section class="card">
      <h2>O₂ table</h2>
      ${FIELDS.o2.map((f) => stepper('o2', f)).join('')}
      <a class="btn secondary" href="#preview/o2">Preview O₂ table</a>
    </section>
    <p class="muted">Type times as m:ss or seconds. Holds can never be longer than your PB.</p>
    <section class="card">
      <h2>Cues</h2>
      ${CUES.map(
        (c) => `<label class="toggle"><span>${c.label}</span>
          <input type="checkbox" data-cue="${c.key}" ${settings[c.key] ? 'checked' : ''}></label>`,
      ).join('')}
      ${canVibrate ? '' : '<p class="muted">This browser does not support vibration.</p>'}
      <button class="btn secondary" type="button" id="test-cues">Test cues</button>
    </section>
    <button class="btn secondary" type="button" id="reset">Reset to defaults</button>
    <a class="btn secondary" href="#safety">Read safety rules</a>`;

  const refresh = () => {
    for (const row of $$('.field', app)) {
      const { type, key } = row.dataset;
      const field = FIELDS[type].find((f) => f.key === key);
      $('input', row).value = show(field, store.state.settings[type][key]);
    }
  };

  const set = (type, key, value) => {
    const current = store.state.settings;
    const next = { co2: { ...current.co2 }, o2: { ...current.o2 } };
    next[type][key] = value;
    Object.assign(current, sanitizeTableSettings(next));
    store.save();
    if (current[type][key] !== value) {
      const [low, high] = LIMITS[type][key];
      const time = FIELDS[type].find((f) => f.key === key).time;
      toast(
        key === 'endPct' && value >= low
          ? 'The last hold cannot be shorter than the first.'
          : `Allowed: ${time ? formatTime(low) : low} to ${time ? formatTime(high) : high}`,
      );
    }
    refresh();
  };

  for (const row of $$('.field', app)) {
    const { type, key } = row.dataset;
    const field = FIELDS[type].find((f) => f.key === key);
    const input = $('input', row);
    for (const button of $$('[data-delta]', row)) {
      button.addEventListener('click', () => {
        const [low, high] = LIMITS[type][key];
        const wanted = store.state.settings[type][key] + Number(button.dataset.delta) * field.step;
        set(type, key, Math.min(high, Math.max(low, wanted)));
      });
    }
    input.addEventListener('change', () => {
      const text = input.value.trim();
      const value = field.time ? parseTime(text) : text === '' ? null : Number(text);
      if (value === null || !Number.isFinite(value)) refresh();
      else set(type, key, Math.round(value));
    });
  }

  for (const box of $$('[data-cue]', app)) {
    box.addEventListener('change', () => {
      store.state.settings[box.dataset.cue] = box.checked;
      store.save();
      setCueOptions(store.state.settings);
    });
  }

  $('#test-cues', app).addEventListener('click', () => {
    unlockAudio();
    setCueOptions(store.state.settings);
    cues.prepare();
  });

  $('#reset', app).addEventListener('click', async () => {
    const answer = await ask(
      'Reset to defaults?',
      'Table and cue settings go back to the originals. Your PB and history are kept.',
      [
        { label: 'Reset', value: 'reset', style: 'primary' },
        { label: 'Cancel', value: 'cancel' },
      ],
    );
    if (answer !== 'reset') return;
    store.state.settings = defaultSettings();
    store.save();
    setCueOptions(store.state.settings);
    renderSettings(app);
    toast('Settings reset');
  });
}
