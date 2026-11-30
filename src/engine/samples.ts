import type { TimeSignature, TranscriptionMode } from '../types/music';
import { midiToFrequency } from './musicTheory';

export interface SampleSpec {
  id: string;
  title: string;
  subtitle: string;
  bpm: number;
  timeSignature: TimeSignature;
  keySignature: string;
  recommendedMode: TranscriptionMode;
  recommendedClef: 'auto' | 'treble' | 'bass' | 'grand';
  notes: Array<{
    midi: number | number[];
    beatStart: number; // in quarter-note beats
    beatDur: number; // in quarter-note beats
    velocity?: number;
  }>;
}

export const DEMO_SAMPLES: SampleSpec[] = [
  {
    id: 'twinkle',
    title: '작은 별 (Twinkle Twinkle)',
    subtitle: 'C 장조 · 4/4 · 단선율 멜로디',
    bpm: 112,
    timeSignature: '4/4',
    keySignature: 'C',
    recommendedMode: 'melody',
    recommendedClef: 'treble',
    notes: [
      // Bar 1: C C G G
      { midi: 60, beatStart: 0, beatDur: 0.92 },
      { midi: 60, beatStart: 1, beatDur: 0.92 },
      { midi: 67, beatStart: 2, beatDur: 0.92 },
      { midi: 67, beatStart: 3, beatDur: 0.92 },
      // Bar 2: A A G-
      { midi: 69, beatStart: 4, beatDur: 0.92 },
      { midi: 69, beatStart: 5, beatDur: 0.92 },
      { midi: 67, beatStart: 6, beatDur: 1.9 },
      // Bar 3: F F E E
      { midi: 65, beatStart: 8, beatDur: 0.92 },
      { midi: 65, beatStart: 9, beatDur: 0.92 },
      { midi: 64, beatStart: 10, beatDur: 0.92 },
      { midi: 64, beatStart: 11, beatDur: 0.92 },
      // Bar 4: D D C-
      { midi: 62, beatStart: 12, beatDur: 0.92 },
      { midi: 62, beatStart: 13, beatDur: 0.92 },
      { midi: 60, beatStart: 14, beatDur: 1.9 },
      // Bar 5: G G F F
      { midi: 67, beatStart: 16, beatDur: 0.92 },
      { midi: 67, beatStart: 17, beatDur: 0.92 },
      { midi: 65, beatStart: 18, beatDur: 0.92 },
      { midi: 65, beatStart: 19, beatDur: 0.92 },
      // Bar 6: E E D-
      { midi: 64, beatStart: 20, beatDur: 0.92 },
      { midi: 64, beatStart: 21, beatDur: 0.92 },
      { midi: 62, beatStart: 22, beatDur: 1.9 },
      // Bar 7: C C G G
      { midi: 60, beatStart: 24, beatDur: 0.92 },
      { midi: 60, beatStart: 25, beatDur: 0.92 },
      { midi: 67, beatStart: 26, beatDur: 0.92 },
      { midi: 67, beatStart: 27, beatDur: 0.92 },
      // Bar 8: A A G- (ending cadence: F E D C)
      { midi: 65, beatStart: 28, beatDur: 0.92 },
      { midi: 64, beatStart: 29, beatDur: 0.92 },
      { midi: 62, beatStart: 30, beatDur: 0.92 },
      { midi: 60, beatStart: 31, beatDur: 1.0 },
    ],
  },
  {
    id: 'arirang',
    title: '아리랑 (Arirang)',
    subtitle: 'G 장조 · 3/4 · 세마치 멜로디',
    bpm: 92,
    timeSignature: '3/4',
    keySignature: 'G',
    recommendedMode: 'melody',
    recommendedClef: 'treble',
    notes: [
      // Bar 1: D4. E4 D4 (dotted quarter + eighth + quarter) -> in G major: D4(62), E4(64), G4(67), A4(69), B4(71), D5(74), E5(76)
      { midi: 62, beatStart: 0, beatDur: 1.42 },
      { midi: 64, beatStart: 1.5, beatDur: 0.46 },
      { midi: 62, beatStart: 2, beatDur: 0.92 },
      // Bar 2: G4 A4 B4
      { midi: 67, beatStart: 3, beatDur: 1.42 },
      { midi: 69, beatStart: 4.5, beatDur: 0.46 },
      { midi: 71, beatStart: 5, beatDur: 0.92 },
      // Bar 3: A4 G4 E4
      { midi: 69, beatStart: 6, beatDur: 0.92 },
      { midi: 67, beatStart: 7, beatDur: 0.92 },
      { midi: 64, beatStart: 8, beatDur: 0.92 },
      // Bar 4: D4---
      { midi: 62, beatStart: 9, beatDur: 2.8 },
      // Bar 5: D5 D5 B4
      { midi: 74, beatStart: 12, beatDur: 1.42 },
      { midi: 74, beatStart: 13.5, beatDur: 0.46 },
      { midi: 71, beatStart: 14, beatDur: 0.92 },
      // Bar 6: A4 G4 A4
      { midi: 69, beatStart: 15, beatDur: 0.92 },
      { midi: 67, beatStart: 16, beatDur: 0.92 },
      { midi: 69, beatStart: 17, beatDur: 0.92 },
      // Bar 7: B4 A4 G4
      { midi: 71, beatStart: 18, beatDur: 0.92 },
      { midi: 69, beatStart: 19, beatDur: 0.92 },
      { midi: 67, beatStart: 20, beatDur: 0.92 },
      // Bar 8: G4---
      { midi: 67, beatStart: 21, beatDur: 2.8 },
    ],
  },
  {
    id: 'fur-elise',
    title: '엘리제를 위하여 (Für Elise)',
    subtitle: 'A 단조 · 3/4 · 임시표(♯) 멜로디',
    bpm: 120,
    timeSignature: '3/4',
    keySignature: 'C',
    recommendedMode: 'melody',
    recommendedClef: 'treble',
    notes: [
      // E5 D#5 E5 D#5 E5 B4 D5 C5 A4
      { midi: 76, beatStart: 0, beatDur: 0.46 },
      { midi: 75, beatStart: 0.5, beatDur: 0.46 },
      { midi: 76, beatStart: 1.0, beatDur: 0.46 },
      { midi: 75, beatStart: 1.5, beatDur: 0.46 },
      { midi: 76, beatStart: 2.0, beatDur: 0.46 },
      { midi: 71, beatStart: 2.5, beatDur: 0.46 },
      { midi: 74, beatStart: 3.0, beatDur: 0.46 },
      { midi: 72, beatStart: 3.5, beatDur: 0.46 },
      { midi: 69, beatStart: 4.0, beatDur: 1.4 },
      // C4 E4 A4 B4
      { midi: 60, beatStart: 5.5, beatDur: 0.46 },
      { midi: 64, beatStart: 6.0, beatDur: 0.46 },
      { midi: 69, beatStart: 6.5, beatDur: 0.46 },
      { midi: 71, beatStart: 7.0, beatDur: 1.4 },
      // E4 G#4 B4 C5
      { midi: 64, beatStart: 8.5, beatDur: 0.46 },
      { midi: 68, beatStart: 9.0, beatDur: 0.46 },
      { midi: 71, beatStart: 9.5, beatDur: 0.46 },
      { midi: 72, beatStart: 10.0, beatDur: 1.4 },
      // E4 E5 D#5 E5 D#5 E5 B4 D5 C5 A4
      { midi: 64, beatStart: 11.5, beatDur: 0.46 },
      { midi: 76, beatStart: 12.0, beatDur: 0.46 },
      { midi: 75, beatStart: 12.5, beatDur: 0.46 },
      { midi: 76, beatStart: 13.0, beatDur: 0.46 },
      { midi: 75, beatStart: 13.5, beatDur: 0.46 },
      { midi: 76, beatStart: 14.0, beatDur: 0.46 },
      { midi: 71, beatStart: 14.5, beatDur: 0.46 },
      { midi: 74, beatStart: 15.0, beatDur: 0.46 },
      { midi: 72, beatStart: 15.5, beatDur: 0.46 },
      { midi: 69, beatStart: 16.0, beatDur: 1.9 },
    ],
  },
  {
    id: 'canon',
    title: '캐논 변주곡 (Canon in D)',
    subtitle: 'D 장조 · 4/4 · 피아노 양손 화음',
    bpm: 96,
    timeSignature: '4/4',
    keySignature: 'D',
    recommendedMode: 'polyphonic',
    recommendedClef: 'grand',
    notes: [
      // Bar 1: D major (D3 + F#4) -> A major (A2 + E4)
      { midi: [50, 66], beatStart: 0, beatDur: 1.9 },
      { midi: [45, 64], beatStart: 2, beatDur: 1.9 },
      // Bar 2: Bm (B2 + D4) -> F#m (F#2/F#3 + C#4)
      { midi: [47, 62], beatStart: 4, beatDur: 1.9 },
      { midi: [42, 61], beatStart: 6, beatDur: 1.9 },
      // Bar 3: G (G2 + B3/B4) -> D (D3 + A4)
      { midi: [43, 71], beatStart: 8, beatDur: 1.9 },
      { midi: [50, 69], beatStart: 10, beatDur: 1.9 },
      // Bar 4: G (G2 + B4) -> A (A2 + C#5)
      { midi: [43, 71], beatStart: 12, beatDur: 1.9 },
      { midi: [45, 73], beatStart: 14, beatDur: 1.9 },
      // Bar 5: D (D3 + D5, F#4) -> A (A2 + C#5, E4)
      { midi: [50, 66, 74], beatStart: 16, beatDur: 1.9 },
      { midi: [45, 64, 73], beatStart: 18, beatDur: 1.9 },
      // Bar 6: Bm (B2 + B4, D4) -> F#m (F#2 + A4)
      { midi: [47, 62, 71], beatStart: 20, beatDur: 1.9 },
      { midi: [42, 61, 69], beatStart: 22, beatDur: 1.9 },
      // Bar 7: G (G2 + G4) -> D (D3 + F#4)
      { midi: [43, 67], beatStart: 24, beatDur: 1.9 },
      { midi: [50, 66], beatStart: 26, beatDur: 1.9 },
      // Bar 8: G (G2 + G4) -> A (A2 + A4) -> D chord
      { midi: [43, 67], beatStart: 28, beatDur: 0.92 },
      { midi: [45, 69], beatStart: 29, beatDur: 0.92 },
      { midi: [50, 66, 74], beatStart: 30, beatDur: 1.9 },
    ],
  },
];

/**
 * Synthesize a realistic warm piano-like AudioBuffer from a SampleSpec
 * so the demo runs through the exact same real DSP audio transcription pipeline.
 */
export function synthesizeSampleAudioBuffer(spec: SampleSpec): AudioBuffer {
  const sampleRate = 44100;
  const secPerBeat = 60 / spec.bpm;
  const maxBeat = spec.notes.reduce((m, n) => Math.max(m, n.beatStart + n.beatDur), 8);
  const totalSec = maxBeat * secPerBeat + 0.6;
  const totalSamples = Math.ceil(totalSec * sampleRate);

  const audioCtx = new OfflineAudioContext(1, totalSamples, sampleRate);
  const buffer = audioCtx.createBuffer(1, totalSamples, sampleRate);
  const data = buffer.getChannelData(0);

  for (const ev of spec.notes) {
    const midis = Array.isArray(ev.midi) ? ev.midi : [ev.midi];
    const startSample = Math.floor(ev.beatStart * secPerBeat * sampleRate);
    const durSec = ev.beatDur * secPerBeat;
    const releaseSec = 0.08;
    const totalNoteSamples = Math.floor((durSec + releaseSec) * sampleRate);
    const vel = (ev.velocity ?? 0.85) / Math.sqrt(midis.length);

    for (const midi of midis) {
      const f0 = midiToFrequency(midi);
      const omega = 2 * Math.PI * f0;

      for (let i = 0; i < totalNoteSamples; i++) {
        const idx = startSample + i;
        if (idx >= totalSamples) break;
        const t = i / sampleRate;

        // Piano-like envelope: crisp 6ms attack, natural exponential decay, clean release
        let env: number;
        if (t < 0.006) {
          env = t / 0.006;
        } else if (t < durSec) {
          env = Math.exp(-2.2 * (t - 0.006));
          env = 0.28 + 0.72 * env;
        } else {
          const rt = (t - durSec) / releaseSec;
          const base = 0.28 + 0.72 * Math.exp(-2.2 * (durSec - 0.006));
          env = base * Math.max(0, 1 - rt);
        }

        // Warm harmonic tone (1st..4th harmonics with faster decay on upper partials)
        const sig =
          1.0 * Math.sin(omega * t) +
          0.34 * Math.exp(-3.5 * t) * Math.sin(2 * omega * t) +
          0.16 * Math.exp(-5.0 * t) * Math.sin(3 * omega * t) +
          0.07 * Math.exp(-7.0 * t) * Math.sin(4 * omega * t);

        data[idx] += sig * env * vel * 0.36;
      }
    }
  }

  // Soft-clip / normalize peak to 0.9
  let peak = 0.001;
  for (let i = 0; i < totalSamples; i++) {
    const a = Math.abs(data[i]);
    if (a > peak) peak = a;
  }
  const norm = 0.9 / peak;
  for (let i = 0; i < totalSamples; i++) {
    data[i] *= norm;
  }

  return buffer;
}
