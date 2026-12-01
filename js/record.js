// Display of a saved session, shared by the summary and history screens.

import { formatTime } from './stats.js';
import { store } from './store.js';

/** Planned vs actual holds. All values in a record are validated numbers. */
export function roundsTable(record) {
  const rows = record.rounds.map((r) => {
    const planned = r.planned === null ? '—' : formatTime(r.planned);
    const actual = r.actual === null ? '—' : formatTime(r.actual, Math.floor);
    return `<tr class="${r.early ? 'early' : ''}"><td>${r.round}</td><td>${planned}</td>
      <td>${actual}${r.early ? ' <small>early</small>' : ''}</td></tr>`;
  });
  return `<table class="rounds">
    <thead><tr><th>Round</th><th>Planned</th><th>Actual</th></tr></thead>
    <tbody>${rows.join('')}</tbody></table>`;
}

/** Optional 1–5 contraction rating. Tapping the chosen number again clears it. */
export function ratingControl(sessionId) {
  const find = () => store.state.sessions.find((s) => s.id === sessionId);
  const box = document.createElement('fieldset');
  box.className = 'rating';
  const legend = document.createElement('legend');
  legend.textContent = 'Contractions felt (optional): 1 = hardly any, 5 = very many';
  box.append(legend);

  const buttons = [1, 2, 3, 4, 5].map((value) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = String(value);
    button.addEventListener('click', () => {
      const session = find();
      if (!session) return;
      session.contractions = session.contractions === value ? null : value;
      store.save();
      show();
    });
    box.append(button);
    return button;
  });

  function show() {
    const chosen = find()?.contractions;
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(chosen === i + 1)));
  }
  show();
  return box;
}
