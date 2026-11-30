export interface KeySignatureInfo {
  key: string; // VexFlow key string: 'C', 'G', 'D', 'A', 'E', 'B', 'F', 'Bb', 'Eb', 'Ab', 'Db'
  labelKo: string;
  fifths: number; // MusicXML fifths (-7..+7)
  useFlats: boolean;
  // Map of diatonic letter ('c'..'b') to default accidental in key: '' | '#' | 'b'
  alterations: Record<string, '' | '#' | 'b'>;
  // Semitone index (0..11) for tonic
  tonicPc: number;
}

export const KEY_SIGNATURES: KeySignatureInfo[] = [
  {
    key: 'C',
    labelKo: 'C 장조 / Am (표 없음)',
    fifths: 0,
    useFlats: false,
    alterations: { c: '', d: '', e: '', f: '', g: '', a: '', b: '' },
    tonicPc: 0,
  },
  {
    key: 'G',
    labelKo: 'G 장조 / Em (♯ 1)',
    fifths: 1,
    useFlats: false,
    alterations: { c: '', d: '', e: '', f: '#', g: '', a: '', b: '' },
    tonicPc: 7,
  },
  {
    key: 'D',
    labelKo: 'D 장조 / Bm (♯ 2)',
    fifths: 2,
    useFlats: false,
    alterations: { c: '#', d: '', e: '', f: '#', g: '', a: '', b: '' },
    tonicPc: 2,
  },
  {
    key: 'A',
    labelKo: 'A 장조 / F♯m (♯ 3)',
    fifths: 3,
    useFlats: false,
    alterations: { c: '#', d: '', e: '', f: '#', g: '#', a: '', b: '' },
    tonicPc: 9,
  },
  {
    key: 'E',
    labelKo: 'E 장조 / C♯m (♯ 4)',
    fifths: 4,
    useFlats: false,
    alterations: { c: '#', d: '#', e: '', f: '#', g: '#', a: '', b: '' },
    tonicPc: 4,
  },
  {
    key: 'B',
    labelKo: 'B 장조 / G♯m (♯ 5)',
    fifths: 5,
    useFlats: false,
    alterations: { c: '#', d: '#', e: '', f: '#', g: '#', a: '#', b: '' },
    tonicPc: 11,
  },
  {
    key: 'F',
    labelKo: 'F 장조 / Dm (♭ 1)',
    fifths: -1,
    useFlats: true,
    alterations: { c: '', d: '', e: '', f: '', g: '', a: '', b: 'b' },
    tonicPc: 5,
  },
  {
    key: 'Bb',
    labelKo: 'B♭ 장조 / Gm (♭ 2)',
    fifths: -2,
    useFlats: true,
    alterations: { c: '', d: '', e: 'b', f: '', g: '', a: '', b: 'b' },
    tonicPc: 10,
  },
  {
    key: 'Eb',
    labelKo: 'E♭ 장조 / Cm (♭ 3)',
    fifths: -3,
    useFlats: true,
    alterations: { c: '', d: '', e: 'b', f: '', g: '', a: 'b', b: 'b' },
    tonicPc: 3,
  },
  {
    key: 'Ab',
    labelKo: 'A♭ 장조 / Fm (♭ 4)',
    fifths: -4,
    useFlats: true,
    alterations: { c: '', d: 'b', e: 'b', f: '', g: '', a: 'b', b: 'b' },
    tonicPc: 8,
  },
  {
    key: 'Db',
    labelKo: 'D♭ 장조 / B♭m (♭ 5)',
    fifths: -5,
    useFlats: true,
    alterations: { c: '', d: 'b', e: 'b', f: '', g: 'b', a: 'b', b: 'b' },
    tonicPc: 1,
  },
];

export function getKeySignatureInfo(key: string): KeySignatureInfo {
  return KEY_SIGNATURES.find((k) => k.key === key) ?? KEY_SIGNATURES[0];
}

const SHARP_SPELLINGS: Array<{ letter: string; acc: '' | '#' }> = [
  { letter: 'c', acc: '' },
  { letter: 'c', acc: '#' },
  { letter: 'd', acc: '' },
  { letter: 'd', acc: '#' },
  { letter: 'e', acc: '' },
  { letter: 'f', acc: '' },
  { letter: 'f', acc: '#' },
  { letter: 'g', acc: '' },
  { letter: 'g', acc: '#' },
  { letter: 'a', acc: '' },
  { letter: 'a', acc: '#' },
  { letter: 'b', acc: '' },
];

const FLAT_SPELLINGS: Array<{ letter: string; acc: '' | 'b' }> = [
  { letter: 'c', acc: '' },
  { letter: 'd', acc: 'b' },
  { letter: 'd', acc: '' },
  { letter: 'e', acc: 'b' },
  { letter: 'e', acc: '' },
  { letter: 'f', acc: '' },
  { letter: 'g', acc: 'b' },
  { letter: 'g', acc: '' },
  { letter: 'a', acc: 'b' },
  { letter: 'a', acc: '' },
  { letter: 'b', acc: 'b' },
  { letter: 'b', acc: '' },
];

export interface SpelledPitch {
  letter: string; // 'c'..'b'
  accidental: '' | '#' | 'b';
  octave: number;
  vexKey: string; // e.g., 'c#/4' or 'bb/4'
  diatonicKey: string; // e.g., 'c/4' (letter + octave for accidental tracking)
}

export function spellMidiForKey(midi: number, keyInfo: KeySignatureInfo): SpelledPitch {
  const clamped = Math.max(21, Math.min(108, Math.round(midi)));
  const pc = ((clamped % 12) + 12) % 12;
  const octave = Math.floor(clamped / 12) - 1;
  const table = keyInfo.useFlats ? FLAT_SPELLINGS : SHARP_SPELLINGS;
  const { letter, acc } = table[pc];
  return {
    letter,
    accidental: acc,
    octave,
    vexKey: `${letter}${acc}/${octave}`,
    diatonicKey: `${letter}/${octave}`,
  };
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function frequencyToMidiFloat(freq: number): number {
  return 69 + 12 * Math.log2(freq / 440);
}

export function midiToNoteName(midi: number, useFlats = false): string {
  const clamped = Math.max(21, Math.min(108, Math.round(midi)));
  const pc = ((clamped % 12) + 12) % 12;
  const octave = Math.floor(clamped / 12) - 1;
  const namesSharp = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const namesFlat = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  return `${(useFlats ? namesFlat : namesSharp)[pc]}${octave}`;
}

export function midiToSolfegeKo(midi: number): string {
  const pc = ((Math.round(midi) % 12) + 12) % 12;
  const names = ['도', '도♯', '레', '레♯', '미', '파', '파♯', '솔', '솔♯', '라', '라♯', '시'];
  return names[pc];
}

// Krumhansl-Schmuckler major and minor key profiles
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function pearsonCorrelation(a: number[], b: number[]): number {
  const n = a.length;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < n; i++) {
    sumA += a[i];
    sumB += b[i];
  }
  const meanA = sumA / n;
  const meanB = sumB / n;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const den = Math.sqrt(denA * denB);
  return den > 0 ? num / den : 0;
}

/**
 * Detect the best key signature (returning its major key name for VexFlow, e.g. 'C', 'G', 'F', 'Bb')
 * using Krumhansl-Schmuckler correlation against both major and relative minor profiles.
 */
export function detectKeySignature(notes: Array<{ midi: number; startSec: number; endSec: number }>): string {
  if (notes.length === 0) return 'C';

  const histogram = new Array<number>(12).fill(0);
  for (const n of notes) {
    const dur = Math.max(0.05, n.endSec - n.startSec);
    const pc = ((Math.round(n.midi) % 12) + 12) % 12;
    histogram[pc] += dur;
  }

  let bestKey = 'C';
  let bestScore = -Infinity;

  for (const ks of KEY_SIGNATURES) {
    // Rotate histogram to match major tonic
    const rotMajor = new Array<number>(12);
    for (let i = 0; i < 12; i++) {
      rotMajor[i] = histogram[(i + ks.tonicPc) % 12];
    }
    const majorCorr = pearsonCorrelation(rotMajor, MAJOR_PROFILE);

    // Relative minor tonic is 9 semitones above major tonic (3 semitones below)
    const minorTonic = (ks.tonicPc + 9) % 12;
    const rotMinor = new Array<number>(12);
    for (let i = 0; i < 12; i++) {
      rotMinor[i] = histogram[(i + minorTonic) % 12];
    }
    const minorCorr = pearsonCorrelation(rotMinor, MINOR_PROFILE);

    // Slight preference for simpler key signatures when scores are nearly tied
    const simplicityBonus = -Math.abs(ks.fifths) * 0.015;
    const score = Math.max(majorCorr, minorCorr) + simplicityBonus;
    if (score > bestScore) {
      bestScore = score;
      bestKey = ks.key;
    }
  }

  return bestKey;
}
