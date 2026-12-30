// Voice, beeps, vibration and screen wake lock. Every feature is optional: a browser
// that lacks one (e.g. no vibration on iPhone) simply skips it.

let audio = null;
let options = { voice: true, sound: true, vibration: true };

export function setCueOptions(next) {
  options = { voice: next.voice, sound: next.sound, vibration: next.vibration };
  if (!options.voice) window.speechSynthesis?.cancel();
}

/** Browsers only allow sound after a tap, so call this from a click handler. */
export function unlockAudio() {
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (Context) {
      audio ??= new Context();
      if (audio.state !== 'running') audio.resume();
    }
  } catch {
    audio = null;
  }
}

function tone(frequency, duration, delay = 0, volume = 0.25) {
  if (!options.sound || !audio) return;
  const start = audio.currentTime + delay;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.05);
}

export function speak(text, { interrupt = true } = {}) {
  const synth = window.speechSynthesis;
  if (!options.voice || !synth) return;
  if (interrupt) synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-US';
  utterance.rate = 0.95;
  synth.speak(utterance);
}

function vibrate(pattern) {
  if (options.vibration) navigator.vibrate?.(pattern);
}

export const cues = {
  start(type) {
    speak(type === 'max' ? 'Breathe up. Slow and relaxed.' : 'Get ready.');
    tone(440, 0.3);
    vibrate(80);
  },
  prepare() {
    speak('Prepare');
    tone(520, 0.35);
    vibrate(150);
  },
  countdown(n) {
    speak(String(n));
    tone(660, 0.12);
    vibrate(60);
  },
  hold() {
    speak('Hold');
    tone(880, 0.6);
    vibrate(400);
  },
  halfway() {
    tone(600, 0.12);
    tone(600, 0.12, 0.22);
    vibrate([60, 80, 60]);
  },
  breathe(afterwards = 'Three recovery breaths.') {
    speak('Breathe');
    speak(afterwards, { interrupt: false });
    tone(660, 0.25);
    tone(440, 0.5, 0.25);
    vibrate([200, 100, 200]);
  },
  finished() {
    speak('Session complete. Well done.', { interrupt: false });
    tone(523, 0.25, 0);
    tone(659, 0.25, 0.25);
    tone(784, 0.5, 0.5);
    vibrate([120, 80, 120, 80, 240]);
  },
  silence() {
    window.speechSynthesis?.cancel();
    navigator.vibrate?.(0);
  },
};

// ---- Wake lock ----

let wanted = false;
let sentinel = null;
let pending = null;

async function acquire() {
  if (!wanted || sentinel || pending || document.visibilityState !== 'visible') return;
  if (!navigator.wakeLock) return;
  try {
    pending = navigator.wakeLock.request('screen');
    const lock = await pending;
    if (!wanted) {
      lock.release();
      return;
    }
    sentinel = lock;
    lock.addEventListener('release', () => {
      if (sentinel === lock) sentinel = null;
    });
  } catch {
    /* refused, e.g. low battery mode */
  } finally {
    pending = null;
  }
}

/** Resolves to false if the screen could not be kept awake. */
export async function keepAwake() {
  wanted = true;
  await acquire();
  return sentinel !== null;
}

export function allowSleep() {
  wanted = false;
  sentinel?.release().catch(() => {});
  sentinel = null;
}

// The system drops the lock whenever the app is hidden.
globalThis.document?.addEventListener('visibilitychange', acquire);
