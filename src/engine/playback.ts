import type { EngravedScore } from '../types/music';
import { midiToFrequency } from './musicTheory';

export type PlaybackSource = 'score' | 'original';

/**
 * Lightweight acoustic-piano synthesizer + original AudioBuffer player
 * with live beat/time cursor callback.
 */
export class MusicPlaybackEngine {
  private ctx: AudioContext | null = null;
  private isPlaying = false;
  private startCtxTime = 0;
  private offsetSec = 0;
  private totalDurationSec = 0;
  private rafId: number | null = null;
  private activeNodes: AudioNode[] = [];
  private activeSources: AudioScheduledSourceNode[] = [];
  private onProgress?: (currentSec: number, isPlaying: boolean) => void;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  /**
   * Play a single preview note (when user clicks a note on the sheet music).
   */
  public previewNotes(pitches: number[], durationSec = 0.55): void {
    const ctx = this.ensureContext();
    const now = ctx.currentTime + 0.01;
    const master = ctx.createGain();
    master.gain.value = 0.35 / Math.sqrt(Math.max(1, pitches.length));
    master.connect(ctx.destination);

    for (const midi of pitches) {
      this.schedulePianoTone(ctx, master, midi, now, durationSec, 0.85, false);
    }
  }

  private schedulePianoTone(
    ctx: AudioContext,
    dest: AudioNode,
    midi: number,
    startTime: number,
    durationSec: number,
    velocity: number,
    trackForStop = true
  ): void {
    const freq = midiToFrequency(midi);
    const dur = Math.max(0.08, durationSec);
    const release = 0.16;

    const gain = ctx.createGain();
    const peak = Math.max(0.08, Math.min(0.6, velocity * 0.42));

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peak, startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.015, peak * 0.32), startTime + dur);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur + release);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(7000, freq * 6), startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(600, freq * 2.2), startTime + dur + release);

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, startTime);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, startTime);

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.24;

    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    osc1.start(startTime);
    osc2.start(startTime);
    osc1.stop(startTime + dur + release + 0.02);
    osc2.stop(startTime + dur + release + 0.02);

    if (trackForStop) {
      this.activeSources.push(osc1, osc2);
      this.activeNodes.push(gain, filter, osc2Gain);
    }
  }

  public playScore(
    score: EngravedScore,
    fromSec = 0,
    onProgress?: (currentSec: number, isPlaying: boolean) => void
  ): void {
    this.stop();
    const ctx = this.ensureContext();
    this.onProgress = onProgress;
    this.offsetSec = Math.max(0, fromSec);
    this.totalDurationSec = Math.max(0.5, score.totalDurationSec);

    const master = ctx.createGain();
    master.gain.value = 0.72;
    master.connect(ctx.destination);
    this.activeNodes.push(master);

    const startBase = ctx.currentTime + 0.04;
    this.startCtxTime = startBase;
    this.isPlaying = true;

    for (const ev of score.events) {
      if (ev.startSec + ev.durationSec <= this.offsetSec) continue;
      const relStart = Math.max(0, ev.startSec - this.offsetSec);
      const t = startBase + relStart;
      const voiceScale = 1 / Math.sqrt(Math.max(1, ev.pitches.length));
      for (const midi of ev.pitches) {
        this.schedulePianoTone(ctx, master, midi, t, ev.durationSec, ev.velocity * voiceScale, true);
      }
    }

    this.startLoop();
  }

  public playAudioBuffer(
    buffer: AudioBuffer,
    fromSec = 0,
    onProgress?: (currentSec: number, isPlaying: boolean) => void,
    rangeStartSec = 0,
    rangeEndSec?: number
  ): void {
    this.stop();
    const ctx = this.ensureContext();
    this.onProgress = onProgress;

    const clampedStart = Math.max(0, Math.min(buffer.duration, rangeStartSec));
    const clampedEnd = Math.max(
      clampedStart + 0.1,
      Math.min(buffer.duration, rangeEndSec ?? buffer.duration)
    );
    const segmentDuration = Math.max(0.1, clampedEnd - clampedStart);

    this.offsetSec = Math.max(0, Math.min(segmentDuration, fromSec));
    this.totalDurationSec = segmentDuration;

    const absStart = clampedStart + this.offsetSec;
    const remainingDur = Math.max(0.05, clampedEnd - absStart);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = 0.85;
    src.connect(gain);
    gain.connect(ctx.destination);

    const startBase = ctx.currentTime + 0.03;
    this.startCtxTime = startBase;
    this.isPlaying = true;

    src.start(startBase, absStart, remainingDur);
    this.activeSources.push(src);
    this.activeNodes.push(gain);

    this.startLoop();
  }

  private startLoop(): void {
    const tick = () => {
      if (!this.isPlaying || !this.ctx) return;
      const elapsed = Math.max(0, this.ctx.currentTime - this.startCtxTime);
      const cur = this.offsetSec + elapsed;
      if (cur >= this.totalDurationSec + 0.12) {
        this.stop();
        this.onProgress?.(0, false);
        return;
      }
      this.onProgress?.(cur, true);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stop(): void {
    this.isPlaying = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    for (const s of this.activeSources) {
      try {
        s.stop();
      } catch {
        // already stopped
      }
      try {
        s.disconnect();
      } catch {
        // ignore
      }
    }
    for (const n of this.activeNodes) {
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources = [];
    this.activeNodes = [];
  }

  public dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
