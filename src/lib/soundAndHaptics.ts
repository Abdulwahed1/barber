let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function triggerHaptic(pattern: number | number[] = 30): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore unsupported vibration
    }
  }
}

export function playGoalCelebrationSound(muted: boolean): void {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  // 1. Referee Whistle (short sharp trill)
  const whistleOsc = ctx.createOscillator();
  const whistleLfo = ctx.createOscillator();
  const whistleLfoGain = ctx.createGain();
  const whistleGain = ctx.createGain();

  whistleOsc.type = 'sine';
  whistleOsc.frequency.setValueAtTime(2850, now);

  whistleLfo.type = 'sine';
  whistleLfo.frequency.setValueAtTime(38, now);
  whistleLfoGain.gain.setValueAtTime(140, now);

  whistleLfo.connect(whistleLfoGain);
  whistleLfoGain.connect(whistleOsc.frequency);

  whistleGain.gain.setValueAtTime(0.001, now);
  whistleGain.gain.exponentialRampToValueAtTime(0.16, now + 0.03);
  whistleGain.gain.setValueAtTime(0.16, now + 0.35);
  whistleGain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);

  whistleOsc.connect(whistleGain);
  whistleGain.connect(ctx.destination);

  whistleOsc.start(now);
  whistleLfo.start(now);
  whistleOsc.stop(now + 0.55);
  whistleLfo.stop(now + 0.55);

  // 2. Stadium Crowd Cheer (filtered noise swell + warm triumphant chord)
  const cheerDuration = 2.1;
  const bufferSize = Math.floor(ctx.sampleRate * cheerDuration);
  const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = (Math.random() * 2 - 1) * 0.6;
  }

  const noiseSource = ctx.createBufferSource();
  noiseSource.buffer = noiseBuffer;

  const bandpass = ctx.createBiquadFilter();
  bandpass.type = 'bandpass';
  bandpass.frequency.setValueAtTime(650, now + 0.25);
  bandpass.frequency.exponentialRampToValueAtTime(1150, now + 1.0);
  bandpass.Q.value = 0.8;

  const cheerGain = ctx.createGain();
  cheerGain.gain.setValueAtTime(0.001, now + 0.25);
  cheerGain.gain.exponentialRampToValueAtTime(0.18, now + 0.7);
  cheerGain.gain.setValueAtTime(0.15, now + 1.4);
  cheerGain.gain.exponentialRampToValueAtTime(0.001, now + 2.3);

  noiseSource.connect(bandpass);
  bandpass.connect(cheerGain);
  cheerGain.connect(ctx.destination);

  noiseSource.start(now + 0.25);
  noiseSource.stop(now + 2.35);

  // Triumphant brass-like royal chord (C5 - E5 - G5)
  const notes = [523.25, 659.25, 783.99];
  notes.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now + 0.32 + idx * 0.05);
    gain.gain.setValueAtTime(0.001, now + 0.32 + idx * 0.05);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.42 + idx * 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.65);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + 0.32 + idx * 0.05);
    osc.stop(now + 1.7);
  });
}

export function playTurnApproachingAlert(muted: boolean): void {
  triggerHaptic([300, 120, 300, 120, 450]);
  if (muted) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const chimes = [587.33, 739.99, 880]; // D5 - F#5 - A5
  chimes.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const t = now + i * 0.16;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.6);
  });
}
