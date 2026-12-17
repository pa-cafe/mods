// The game's sounds, each made with Web Audio from an oscillator or a little noise, so there is no file to fetch. No
// AudioContext is made until the player's first press, as browsers ask. Where there is no Web Audio the game is silent.
export type Cue = 'cup' | 'ice' | 'shot' | 'pump' | 'lid' | 'toss' | 'coin' | 'paid' | 'good' | 'fine' | 'bad' | 'art' | 'goal' | 'bonk';

const KEY = 'coffee-to-go-sound';
export function soundOn() { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } }
export function chooseSound(on: boolean) { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* kept for this visit only */ } }

type Tone = { at: number; from: number; to?: number; ms: number; gain?: number; type?: OscillatorType };
const hiss = (ms: number, gain: number, at = 0) => ({ at, ms, gain });
/** Each cue as a few notes, and perhaps a breath of noise. */
const cues: Record<Cue, { tones?: readonly Tone[]; noise?: { at: number; ms: number; gain: number } }> = {
  cup: { tones: [{ at: 0, from: 220, to: 160, ms: 70, type: 'triangle' }] },
  ice: { tones: [0, 60, 110, 170].map((at, index) => ({ at, from: 1500 + index * 260, ms: 40, gain: 0.05, type: 'triangle' as const })) },
  shot: { noise: hiss(620, 0.05, 120), tones: [{ at: 0, from: 110, to: 90, ms: 120, type: 'square', gain: 0.04 }] },
  pump: { tones: [{ at: 0, from: 520, to: 260, ms: 110, type: 'sine' }], noise: hiss(90, 0.03, 40) },
  lid: { tones: [{ at: 0, from: 300, to: 420, ms: 60, type: 'triangle' }, { at: 70, from: 180, ms: 50, type: 'square', gain: 0.04 }] },
  toss: { tones: [{ at: 0, from: 300, to: 90, ms: 260, type: 'sawtooth', gain: 0.04 }] },
  coin: { tones: [{ at: 0, from: 1320, ms: 60, gain: 0.06 }, { at: 55, from: 1760, ms: 110, gain: 0.05 }] },
  paid: { tones: [{ at: 0, from: 1175, ms: 90 }, { at: 90, from: 1568, ms: 260 }], noise: hiss(60, 0.04) },
  good: { tones: [{ at: 0, from: 784, ms: 110 }, { at: 100, from: 988, ms: 110 }, { at: 200, from: 1319, ms: 300 }] },
  fine: { tones: [{ at: 0, from: 660, ms: 110 }, { at: 110, from: 784, ms: 220 }] },
  bad: { tones: [{ at: 0, from: 220, to: 150, ms: 320, type: 'sawtooth', gain: 0.05 }] },
  art: { tones: [{ at: 0, from: 880, to: 1320, ms: 260, type: 'sine' }] },
  // A squeaky toy hammer: a quick rising squeak and a soft thud.
  bonk: { tones: [{ at: 0, from: 900, to: 1900, ms: 90, type: 'square', gain: 0.04 }, { at: 80, from: 1700, to: 1100, ms: 110, type: 'triangle', gain: 0.05 }, { at: 20, from: 140, to: 70, ms: 120, type: 'sine', gain: 0.1 }] },
  goal: { tones: [0, 120, 240, 360].map((at, index) => ({ at, from: [523, 659, 784, 1047][index], ms: index === 3 ? 500 : 130 })) },
};

export interface Sound { play(cue: Cue): void; pour(on: boolean): void; hush(muted: boolean): void; dispose(): void; }

export function openSound(enabled: () => boolean): Sound {
  let audio: AudioContext | null = null, stream: { source: AudioBufferSourceNode; gain: GainNode } | null = null, noise: AudioBuffer | null = null, hushed = false;
  const context = () => {
    if (audio || typeof AudioContext === 'undefined') return audio;
    try { audio = new AudioContext(); } catch { return null; }
    noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
    const data = noise.getChannelData(0);
    for (let at = 0; at < data.length; at++) data[at] = Math.random() * 2 - 1;
    return audio;
  };
  const breath = (ctx: AudioContext, at: number, ms: number, gain: number, loop = false) => {
    const source = ctx.createBufferSource(), level = ctx.createGain(), band = ctx.createBiquadFilter();
    source.buffer = noise; source.loop = loop; band.type = 'bandpass'; band.frequency.value = 2400; band.Q.value = 0.6;
    level.gain.setValueAtTime(gain, at);
    if (!loop) level.gain.exponentialRampToValueAtTime(0.0001, at + ms / 1000);
    source.connect(band).connect(level).connect(ctx.destination);
    source.start(at); if (!loop) source.stop(at + ms / 1000 + 0.02);
    return { source, gain: level };
  };
  const stopStream = () => {
    if (stream && audio) {
      stream.gain.gain.setTargetAtTime(0.0001, audio.currentTime, 0.04);
      stream.source.stop(audio.currentTime + 0.2);
    }
    stream = null;
  };
  return {
    play(cue) {
      const ctx = !hushed && enabled() ? context() : null;
      if (!ctx) return;
      void ctx.resume();
      const now = ctx.currentTime, { tones = [], noise: air } = cues[cue];
      for (const tone of tones) {
        const start = now + tone.at / 1000, end = start + tone.ms / 1000, osc = ctx.createOscillator(), level = ctx.createGain();
        osc.type = tone.type ?? 'sine'; osc.frequency.setValueAtTime(tone.from, start);
        if (tone.to) osc.frequency.exponentialRampToValueAtTime(tone.to, end);
        level.gain.setValueAtTime(tone.gain ?? 0.08, start); level.gain.exponentialRampToValueAtTime(0.0001, end);
        osc.connect(level).connect(ctx.destination); osc.start(start); osc.stop(end + 0.02);
      }
      if (air) breath(ctx, now + air.at / 1000, air.ms, air.gain);
    },
    /** The sound of pouring, for as long as it pours. */
    pour(on) {
      if (!on) { stopStream(); return; }
      const ctx = !hushed && !stream && enabled() ? context() : null;
      if (!ctx) return;
      void ctx.resume();
      stream = breath(ctx, ctx.currentTime, 0, 0.035, true);
    },
    hush(muted) {
      hushed = muted;
      if (muted) {
        stopStream();
        void audio?.suspend?.();
      } else if (enabled()) {
        void audio?.resume?.();
      }
    },
    dispose() { try { stream?.source.stop(); } catch { /* never started */ } stream = null; void audio?.close(); audio = null; },
  };
}
