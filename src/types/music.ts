export type TimeSignature = '4/4' | '3/4' | '2/4' | '6/8';
export type ClefMode = 'auto' | 'treble' | 'bass' | 'grand';
export type TranscriptionMode = 'melody' | 'polyphonic';
export type QuantizationGrid = 4 | 8 | 16;

export interface DetectedNote {
  id: string;
  midi: number;
  startSec: number;
  endSec: number;
  velocity: number; // 0..1
  confidence: number; // 0..1
  frequency: number;
}

export interface TranscriptionSettings {
  mode: TranscriptionMode;
  bpm: number | 'auto';
  timeSignature: TimeSignature;
  keySignature: string | 'auto'; // e.g., 'C', 'G', 'F', 'Bb', etc.
  clefMode: ClefMode;
  quantization: QuantizationGrid; // 4 = quarter, 8 = eighth, 16 = sixteenth
  sensitivity: number; // 0.1 to 0.9 (higher = picks up quieter notes)
  minNoteMs: number; // minimum note duration in ms
  transpose: number; // -12 to +12 semitones
}

export interface AnalysisResult {
  title: string;
  subtitle?: string;
  sourceType: 'audio' | 'midi' | 'mic' | 'sample';
  durationSec: number;
  detectedBpm: number;
  detectedKey: string;
  notes: DetectedNote[];
  waveformPeaks: number[]; // normalized 0..1 peaks for waveform display
  audioBuffer?: AudioBuffer;
}

export interface ScoreNote {
  id: string;
  pitches: number[]; // MIDI numbers (sorted ascending). Empty when isRest = true.
  isRest: boolean;
  measureIndex: number;
  startTickInMeasure: number; // in 16th-note ticks
  durationTicks: number; // in 16th-note ticks (1, 2, 3, 4, 6, 8, 12, 16)
  vexDuration: string; // 'w' | 'h' | 'q' | '8' | '16'
  dots: number; // 0 or 1
  tieStart?: boolean;
  tieEnd?: boolean;
  staff: 'treble' | 'bass';
  globalStartTick: number; // in 16th-note ticks from start of piece
  globalEndTick: number;
  velocity: number;
}

export interface Measure {
  index: number;
  trebleNotes: ScoreNote[];
  bassNotes: ScoreNote[];
}

export interface PlayableEvent {
  noteId: string;
  pitches: number[];
  startSec: number;
  durationSec: number;
  velocity: number;
  measureIndex: number;
  staff: 'treble' | 'bass';
}

export interface EngravedScore {
  title: string;
  bpm: number;
  timeSignature: TimeSignature;
  keySignature: string;
  resolvedClef: 'treble' | 'bass' | 'grand';
  ticksPerMeasure: number;
  measures: Measure[];
  totalDurationSec: number;
  events: PlayableEvent[];
  noteCount: number;
}
