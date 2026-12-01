// The single in-memory copy of the app state, persisted to localStorage.

import { loadState, saveState } from './storage.js';
import { toast } from './ui.js';

function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null; // blocked: the app still runs, but nothing is kept
  }
}

const storage = browserStorage();

export const store = {
  state: loadState(storage),
  save() {
    if (!saveState(storage, this.state)) {
      toast('Could not save. Check that this browser allows site data.');
    }
  },
  replace(state) {
    this.state = state;
    this.save();
  },
  reload() {
    this.state = loadState(storage);
  },
};
