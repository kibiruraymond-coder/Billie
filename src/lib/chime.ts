// A short "money received" chime for the till, made in the browser (no sound file to download).
// Each till device can switch it off; it is on by default.

const KEY = "billie_payment_sound";
const heard = new Set<string>();
let ctx: AudioContext | null = null;

export function isSoundOn() {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

const listeners = new Set<() => void>();

/** For useSyncExternalStore: re-render when the setting changes. */
export function subscribeSound(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function setSoundOn(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // private mode: the setting just won't stick
  }
  listeners.forEach((fn) => fn());
  if (on) playChime();
}

/** Two bright rising notes, like a till bell. */
export function playChime() {
  if (typeof window === "undefined") return;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    if (ctx.state === "suspended") void ctx.resume();
    const start = ctx.currentTime + 0.02;
    [
      [1318.5, 0], // E6
      [1760, 0.14], // A6
    ].forEach(([freq, at]) => {
      const osc = ctx!.createOscillator();
      const gain = ctx!.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start + at);
      gain.gain.exponentialRampToValueAtTime(0.35, start + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + at + 0.6);
      osc.connect(gain).connect(ctx!.destination);
      osc.start(start + at);
      osc.stop(start + at + 0.65);
    });
  } catch {
    // no sound on this device
  }
}

/**
 * Plays the chime once per payment, however many screens notice it
 * (the till's watcher and the payment window both look for new payments).
 */
export function announcePayment(key: string) {
  if (heard.has(key)) return false;
  heard.add(key);
  if (isSoundOn()) playChime();
  return true;
}

/** Marks payments as already known (e.g. ones that came in before the till opened) without a sound. */
export function markHeard(keys: string[]) {
  for (const k of keys) heard.add(k);
}
