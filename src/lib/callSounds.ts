/**
 * Self-contained Web Audio API ringtone, ringback tone, and call state chimes for HATK.
 * Requires zero external MP3 assets and automatically handles cleanup & mobile vibration.
 */

type StopHandle = () => void;

function createAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  gainPeak = 0.14,
  type: OscillatorType = 'sine'
) {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.001, gainPeak), now + 0.025);
  gain.gain.setValueAtTime(Math.max(0.001, gainPeak), Math.max(now + 0.03, now + durationSec - 0.05));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

/**
 * Starts the incoming call ringtone + mobile vibration loop.
 * Returns a stop function that halts sound & vibration immediately.
 */
export function startIncomingRingtone(): StopHandle {
  let stopped = false;
  let timerId: number | null = null;
  const ctx = createAudioCtx();

  const triggerCycle = () => {
    if (stopped) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([320, 160, 320, 1200]);
      }
    } catch {
      // ignore vibration errors
    }

    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    try {
      // Dual melodic ring pulse (warm crimson-luxury chime feel)
      playTone(ctx, 587.33, 0.0, 0.22, 0.16, 'triangle'); // D5
      playTone(ctx, 783.99, 0.11, 0.24, 0.16, 'sine');    // G5
      playTone(ctx, 880.0, 0.24, 0.34, 0.14, 'sine');     // A5

      playTone(ctx, 587.33, 0.72, 0.22, 0.16, 'triangle');
      playTone(ctx, 783.99, 0.83, 0.24, 0.16, 'sine');
      playTone(ctx, 987.77, 0.96, 0.42, 0.14, 'sine');     // B5
    } catch {
      // ignore audio graph errors
    }
  };

  const unlockHandler = () => {
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().then(triggerCycle).catch(() => {});
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', unlockHandler, { once: true, passive: true });
    window.addEventListener('keydown', unlockHandler, { once: true, passive: true });
  }

  triggerCycle();
  timerId = window.setInterval(triggerCycle, 2400);

  return () => {
    if (stopped) return;
    stopped = true;
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', unlockHandler);
      window.removeEventListener('keydown', unlockHandler);
    }
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(0);
      }
    } catch {
      // ignore
    }
    if (ctx) {
      ctx.close().catch(() => {});
    }
  };
}

/**
 * Starts the caller-side ringback tone ("ring... ring...") while waiting for answer.
 */
export function startOutgoingRingback(): StopHandle {
  let stopped = false;
  let timerId: number | null = null;
  const ctx = createAudioCtx();

  const triggerCycle = () => {
    if (stopped || !ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    try {
      // Classic gentle dual-frequency telephone ringback pulse
      playTone(ctx, 440, 0.0, 0.85, 0.075, 'sine');
      playTone(ctx, 480, 0.0, 0.85, 0.06, 'sine');
    } catch {
      // ignore
    }
  };

  triggerCycle();
  timerId = window.setInterval(triggerCycle, 2800);

  return () => {
    if (stopped) return;
    stopped = true;
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    if (ctx) {
      ctx.close().catch(() => {});
    }
  };
}

/**
 * Brief rising two-tone confirmation when the call is answered.
 */
export function playCallConnectedChime() {
  const ctx = createAudioCtx();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    playTone(ctx, 523.25, 0.0, 0.12, 0.1, 'sine'); // C5
    playTone(ctx, 659.25, 0.09, 0.18, 0.1, 'sine'); // E5
    window.setTimeout(() => ctx.close().catch(() => {}), 500);
  } catch {
    ctx.close().catch(() => {});
  }
}

/**
 * Brief falling tone when a call ends or is declined.
 */
export function playCallEndedTone() {
  const ctx = createAudioCtx();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    playTone(ctx, 440, 0.0, 0.11, 0.09, 'sine');
    playTone(ctx, 329.63, 0.09, 0.18, 0.09, 'sine');
    window.setTimeout(() => ctx.close().catch(() => {}), 500);
  } catch {
    ctx.close().catch(() => {});
  }
}
