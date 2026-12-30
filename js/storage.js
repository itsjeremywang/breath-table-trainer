// App state: defaults, validation, localStorage persistence and JSON backup.
// Everything read from storage or an imported file goes through sanitizeState.

import {
  DEFAULT_PB,
  DEFAULT_TABLE_SETTINGS,
  PB_LIMITS,
  clampInt,
  normalizePB,
  sanitizeTableSettings,
} from './tables.js';

export const STORAGE_KEY = 'breathTableTrainer.v1';
export const EXPORT_APP_ID = 'breath-table-trainer';
export const DEFAULT_CUES = Object.freeze({ voice: true, sound: true, vibration: true });

export function defaultSettings() {
  return { ...sanitizeTableSettings(DEFAULT_TABLE_SETTINGS), ...DEFAULT_CUES, restAfterHold: true };
}

export function defaultState() {
  return {
    safetyAckAt: null,
    pb: { seconds: DEFAULT_PB, testedAt: null },
    pbHistory: [],
    settings: defaultSettings(),
    sessions: [],
    retestSnoozedOn: null,
  };
}

const isoDate = (value) => {
  if (typeof value !== 'string') return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
};

const validPB = (value) =>
  Number.isFinite(value) && value >= PB_LIMITS.min && value <= PB_LIMITS.max;

const seconds = (value, max = 3600) =>
  Number.isFinite(value) && value >= 0 && value <= max ? value : null;

/**
 * Up to v1 the CO2 "first rest" came before hold 1. It now comes after it, so older
 * settings move down one step, which keeps every later rest exactly as it was.
 */
function upgradeSettings(raw) {
  const co2 = raw?.co2;
  if (!co2 || raw.restAfterHold === true || !Number.isFinite(co2.restStart)) return raw;
  const { restStart, restStep } = sanitizeTableSettings(raw).co2;
  return { ...raw, co2: { ...co2, restStart: restStart - restStep } };
}

function sanitizeSettings(saved) {
  const raw = upgradeSettings(saved);
  const out = { ...sanitizeTableSettings(raw), ...DEFAULT_CUES, restAfterHold: true };
  for (const key of Object.keys(DEFAULT_CUES)) {
    if (typeof raw?.[key] === 'boolean') out[key] = raw[key];
  }
  return out;
}

function sanitizeSession(raw) {
  const date = isoDate(raw?.date);
  if (!date || !['co2', 'o2', 'max'].includes(raw.type) || !Array.isArray(raw.rounds)) return null;
  if (typeof raw.id !== 'string' || !/^[\w-]{1,64}$/.test(raw.id)) return null;
  const rounds = raw.rounds.slice(0, 50).map((r, i) => ({
    round: clampInt(r?.round, [1, 50], i + 1),
    rest: seconds(r?.rest),
    planned: seconds(r?.planned),
    actual: seconds(r?.actual),
    early: r?.early === true,
  }));
  return {
    id: raw.id,
    date,
    type: raw.type,
    pb: validPB(raw.pb) ? Math.floor(raw.pb) : null,
    status: raw.status === 'completed' ? 'completed' : 'aborted',
    rounds,
    contractions: [1, 2, 3, 4, 5].includes(raw.contractions) ? raw.contractions : null,
  };
}

export function sanitizeState(raw) {
  const state = defaultState();
  if (!raw || typeof raw !== 'object') return state;
  state.safetyAckAt = isoDate(raw.safetyAckAt);
  if (validPB(raw.pb?.seconds)) {
    state.pb = { seconds: Math.floor(raw.pb.seconds), testedAt: isoDate(raw.pb.testedAt) };
  }
  if (Array.isArray(raw.pbHistory)) {
    state.pbHistory = raw.pbHistory
      .map((p) => ({
        date: isoDate(p?.date),
        seconds: validPB(p?.seconds) ? Math.floor(p.seconds) : null,
        source: ['initial', 'manual', 'test'].includes(p?.source) ? p.source : 'manual',
      }))
      .filter((p) => p.date && p.seconds !== null)
      .sort((a, b) => a.date.localeCompare(b.date));
  }
  state.settings = sanitizeSettings(raw.settings);
  if (Array.isArray(raw.sessions)) {
    const byId = new Map();
    for (const s of raw.sessions.map(sanitizeSession)) if (s) byId.set(s.id, s);
    state.sessions = [...byId.values()].sort((a, b) => a.date.localeCompare(b.date));
  }
  state.retestSnoozedOn =
    typeof raw.retestSnoozedOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.retestSnoozedOn)
      ? raw.retestSnoozedOn
      : null;
  return state;
}

export function loadState(storage) {
  let text = null;
  try {
    text = storage.getItem(STORAGE_KEY);
    if (text) return sanitizeState(JSON.parse(text));
  } catch {
    // Keep unreadable data aside instead of silently overwriting it.
    try {
      if (text) storage.setItem(`${STORAGE_KEY}.corrupt`, text);
    } catch {
      /* storage unavailable */
    }
  }
  return defaultState();
}

/** Returns false if the browser refused the write (private mode, storage full). */
export function saveState(storage, state) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function setPB(state, value, source, date = new Date()) {
  const pb = normalizePB(value);
  const iso = date.toISOString();
  state.pb = { seconds: pb, testedAt: iso };
  state.pbHistory.push({ date: iso, seconds: pb, source });
  state.retestSnoozedOn = null;
}

export function upsertSession(state, session) {
  const index = state.sessions.findIndex((s) => s.id === session.id);
  if (index === -1) state.sessions.push(session);
  else state.sessions[index] = session;
}

export function exportJSON(state, now = new Date()) {
  const { safetyAckAt, ...data } = state;
  return JSON.stringify({ app: EXPORT_APP_ID, version: 1, exportedAt: now.toISOString(), data }, null, 2);
}

/**
 * Parse a backup file into a new state. The safety acknowledgement stays with this
 * device: a file can never skip the safety screen. Throws on anything unrecognised.
 */
export function importJSON(text, current) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  const data = parsed?.data;
  if (
    parsed?.app !== EXPORT_APP_ID ||
    parsed.version !== 1 ||
    !validPB(data?.pb?.seconds) ||
    !Array.isArray(data.sessions) ||
    !Array.isArray(data.pbHistory)
  ) {
    throw new Error('That file is not a Breath Table Trainer backup.');
  }
  return { ...sanitizeState(data), safetyAckAt: current.safetyAckAt };
}
