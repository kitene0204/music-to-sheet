import type { AnalysisResult, DetectedNote, TranscriptionSettings } from '../types/music';
import { detectKeySignature, frequencyToMidiFloat, midiToFrequency } from './musicTheory';

/**
 * In-place iterative radix-2 Cooley-Tukey FFT.
 * `re` and `im` must have length equal to a power of 2.
 */
function fftInPlace(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (-2 * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);

    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;

        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;

        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }
}

function createHannWindow(size: number): Float32Array {
  const win = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (size - 1)));
  }
  return win;
}

/**
 * Mix multi-channel AudioBuffer to mono, remove DC offset, normalize peak to 1.0,
 * and downsample to ~22050 Hz for fast & accurate musical DSP.
 */
function prepareMonoSignal(buffer: AudioBuffer): { samples: Float32Array; sampleRate: number } {
  const numChannels = buffer.numberOfChannels;
  const origLen = buffer.length;
  const origSr = buffer.sampleRate;

  const mono = new Float32Array(origLen);
  for (let ch = 0; ch < numChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < origLen; i++) {
      mono[i] += data[i] / numChannels;
    }
  }

  // Downsample by integer factor if > 26000 Hz
  const factor = origSr > 26000 ? Math.max(1, Math.floor(origSr / 22050)) : 1;
  let samples: Float32Array;
  let sampleRate: number;

  if (factor > 1) {
    const newLen = Math.floor(origLen / factor);
    samples = new Float32Array(newLen);
    for (let i = 0; i < newLen; i++) {
      let sum = 0;
      const base = i * factor;
      for (let k = 0; k < factor; k++) {
        sum += mono[base + k];
      }
      samples[i] = sum / factor;
    }
    sampleRate = origSr / factor;
  } else {
    samples = mono;
    sampleRate = origSr;
  }

  // Remove DC offset and normalize
  let mean = 0;
  for (let i = 0; i < samples.length; i++) mean += samples[i];
  mean /= Math.max(1, samples.length);

  let maxAbs = 0;
  for (let i = 0; i < samples.length; i++) {
    samples[i] -= mean;
    const a = Math.abs(samples[i]);
    if (a > maxAbs) maxAbs = a;
  }

  if (maxAbs > 1e-6) {
    const inv = 1 / maxAbs;
    for (let i = 0; i < samples.length; i++) {
      samples[i] *= inv;
    }
  }

  return { samples, sampleRate };
}

/**
 * Compute normalized waveform peaks for visual display.
 */
export function computeWaveformPeaks(buffer: AudioBuffer, numBuckets = 240): number[] {
  const data = buffer.getChannelData(0);
  const len = data.length;
  if (len === 0) return new Array(numBuckets).fill(0);

  const step = Math.max(1, Math.floor(len / numBuckets));
  const peaks: number[] = [];
  let globalMax = 0.001;

  for (let b = 0; b < numBuckets; b++) {
    const start = b * step;
    const end = Math.min(len, start + step);
    let maxVal = 0;
    for (let i = start; i < end; i++) {
      const v = Math.abs(data[i]);
      if (v > maxVal) maxVal = v;
    }
    peaks.push(maxVal);
    if (maxVal > globalMax) globalMax = maxVal;
  }

  return peaks.map((p) => p / globalMax);
}

/**
 * YIN pitch detection (de Cheveigné & Kawahara 2002) with parabolic interpolation.
 */
function detectPitchYIN(
  samples: Float32Array,
  offset: number,
  windowSize: number,
  sampleRate: number,
  minFreq = 65,
  maxFreq = 1480
): { freq: number; confidence: number } | null {
  const tauMin = Math.max(2, Math.floor(sampleRate / maxFreq));
  const tauMax = Math.min(Math.floor(windowSize / 2), Math.ceil(sampleRate / minFreq));
  const halfLen = Math.min(512, windowSize - tauMax);
  if (offset + windowSize > samples.length || halfLen < 64 || tauMax <= tauMin) {
    return null;
  }

  const cmnd = new Float32Array(tauMax + 1);
  cmnd[0] = 1;
  let runningSum = 0;

  for (let tau = 1; tau <= tauMax; tau++) {
    let diff = 0;
    const baseA = offset;
    const baseB = offset + tau;
    // Stride-2 integration cuts compute in half with negligible loss in fundamental periodicity
    for (let i = 0; i < halfLen; i += 2) {
      const delta = samples[baseA + i] - samples[baseB + i];
      diff += delta * delta;
    }
    runningSum += diff;
    cmnd[tau] = runningSum > 1e-12 ? (diff * tau) / runningSum : 1;
  }

  // Find first dip below threshold
  const threshold = 0.16;
  let tauEstimate = -1;
  for (let tau = tauMin; tau < tauMax; tau++) {
    if (cmnd[tau] < threshold) {
      while (tau + 1 < tauMax && cmnd[tau + 1] < cmnd[tau]) {
        tau++;
      }
      tauEstimate = tau;
      break;
    }
  }

  // Fallback: global minimum if still reasonably periodic
  if (tauEstimate === -1) {
    let minVal = 1;
    for (let tau = tauMin; tau < tauMax; tau++) {
      if (cmnd[tau] < minVal) {
        minVal = cmnd[tau];
        tauEstimate = tau;
      }
    }
    if (minVal > 0.30) return null;
  }

  // Parabolic interpolation around tauEstimate
  let betterTau = tauEstimate;
  if (tauEstimate > tauMin && tauEstimate < tauMax) {
    const s0 = cmnd[tauEstimate - 1];
    const s1 = cmnd[tauEstimate];
    const s2 = cmnd[tauEstimate + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-9) {
      betterTau = tauEstimate + (s2 - s0) / denom;
    }
  }

  const freq = sampleRate / betterTau;
  if (!Number.isFinite(freq) || freq < minFreq || freq > maxFreq) return null;

  const confidence = Math.max(0, Math.min(1, 1 - cmnd[tauEstimate]));
  return { freq, confidence };
}

/**
 * Polyphonic multi-pitch detector via iterative harmonic comb matching pursuit on a 4096-pt FFT
 * with true 4096-sample Hann window for crisp low-register (bass) semitone separation.
 */
function detectPolyphonicPitches(
  samples: Float32Array,
  offset: number,
  sampleRate: number,
  hann4096: Float32Array,
  fftRe: Float32Array,
  fftIm: Float32Array,
  maxVoices = 4,
  sensitivity = 0.55
): number[] {
  const fftSize = 4096;
  if (offset + fftSize > samples.length) return [];

  for (let i = 0; i < fftSize; i++) {
    fftRe[i] = samples[offset + i] * hann4096[i];
    fftIm[i] = 0;
  }
  fftInPlace(fftRe, fftIm);

  const half = fftSize >> 1;
  const mag = new Float32Array(half);
  let maxMag = 0;
  for (let k = 1; k < half; k++) {
    const m = Math.hypot(fftRe[k], fftIm[k]);
    mag[k] = m;
    if (m > maxMag) maxMag = m;
  }
  if (maxMag < 1e-4) return [];

  // Normalize & gently compress magnitude
  const spec = new Float32Array(half);
  const invMax = 1 / maxMag;
  for (let k = 1; k < half; k++) {
    spec[k] = Math.log1p(10 * mag[k] * invMax);
  }

  const binHz = sampleRate / fftSize;
  const minMidi = 38; // D2
  const maxMidi = 86; // D6
  const harmonicWeights = [1.0, 0.58, 0.38, 0.24];

  const sampleSpec = (freq: number): number => {
    const exactBin = freq / binHz;
    const lo = Math.floor(exactBin);
    const hi = lo + 1;
    if (lo < 1 || hi >= half) return 0;
    const frac = exactBin - lo;
    return spec[lo] * (1 - frac) + spec[hi] * frac;
  };

  const detected: number[] = [];
  const minScoreRatio = 0.64 - sensitivity * 0.24; // ~0.42 to 0.60
  let firstScore = 0;

  for (let v = 0; v < maxVoices; v++) {
    let bestMidi = -1;
    let bestScore = 0;

    for (let m = minMidi; m <= maxMidi; m++) {
      if (detected.includes(m)) continue;
      if (detected.some((d) => Math.abs(d - m) <= 1)) continue;

      const f0 = midiToFrequency(m);
      const fundBin = Math.round(f0 / binHz);
      if (fundBin < 2 || fundBin >= half - 2) continue;

      // Require clear local peak at fundamental
      const f0Val = Math.max(sampleSpec(f0), spec[fundBin]);
      if (f0Val < 0.45) continue;
      const neighborMax = Math.max(spec[fundBin - 2] ?? 0, spec[fundBin + 2] ?? 0);
      if (f0Val < neighborMax * 1.15) continue;

      let score = 0;
      let weightSum = 0;
      for (let h = 0; h < harmonicWeights.length; h++) {
        const hf = f0 * (h + 1);
        if (hf / binHz >= half - 2) break;
        const val = sampleSpec(hf);
        score += val * harmonicWeights[h];
        weightSum += harmonicWeights[h];
      }
      score /= Math.max(1, weightSum);

      // Penalize spurious sub-octaves if 2nd harmonic vastly outweighs fundamental
      const h2Val = sampleSpec(f0 * 2);
      if (h2Val > f0Val * 1.75) {
        score *= 0.65;
      }

      if (score > bestScore) {
        bestScore = score;
        bestMidi = m;
      }
    }

    if (bestMidi === -1) break;
    if (v === 0) {
      if (bestScore < 0.50) break;
      firstScore = bestScore;
    } else if (bestScore < firstScore * minScoreRatio || bestScore < 0.46) {
      break;
    }

    detected.push(bestMidi);

    // Subtract detected note's harmonic template from residual spectrum
    const f0 = midiToFrequency(bestMidi);
    for (let h = 1; h <= 6; h++) {
      const center = Math.round((f0 * h) / binHz);
      const decay = h === 1 ? 0.96 : Math.max(0.45, 0.9 / h);
      for (let b = Math.max(1, center - 2); b <= Math.min(half - 1, center + 2); b++) {
        spec[b] *= 1 - decay;
      }
    }
  }

  return detected.sort((a, b) => a - b);
}

/**
 * Estimate tempo (BPM) from onset strength envelope via weighted autocorrelation.
 */
function estimateBpm(onsetFlux: Float32Array, hopSec: number): number {
  const n = onsetFlux.length;
  if (n < 30) return 110;

  // Normalize & subtract mean
  let mean = 0;
  for (let i = 0; i < n; i++) mean += onsetFlux[i];
  mean /= n;

  const env = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    env[i] = Math.max(0, onsetFlux[i] - mean * 0.7);
  }

  const minBpm = 64;
  const maxBpm = 176;
  const minLag = Math.max(1, Math.round(60 / (maxBpm * hopSec)));
  const maxLag = Math.min(Math.floor(n / 2), Math.round(60 / (minBpm * hopSec)));

  if (maxLag <= minLag) return 110;

  let bestBpm = 110;
  let bestScore = -1;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    const limit = n - lag;
    for (let i = 0; i < limit; i++) {
      corr += env[i] * env[i + lag];
    }
    corr /= Math.max(1, limit);

    // Add harmonic support at 2x lag (two-beat grouping)
    if (lag * 2 < n) {
      let corr2 = 0;
      const limit2 = n - lag * 2;
      for (let i = 0; i < limit2; i++) {
        corr2 += env[i] * env[i + lag * 2];
      }
      corr += 0.35 * (corr2 / Math.max(1, limit2));
    }

    const bpm = 60 / (lag * hopSec);
    // Log-normal perceptual prior centered around 110 BPM to discourage half/double time errors
    const logRatio = Math.log2(bpm / 110);
    const prior = Math.exp(-0.5 * (logRatio / 0.65) * (logRatio / 0.65));
    const score = corr * (0.45 + 0.55 * prior);

    if (score > bestScore) {
      bestScore = score;
      bestBpm = bpm;
    }
  }

  // Snap to nearest integer in sane range
  const rounded = Math.round(bestBpm);
  return Math.max(60, Math.min(180, rounded));
}

function median3(a: number, b: number, c: number): number {
  if (a > b) {
    if (b > c) return b;
    return a > c ? c : a;
  } else {
    if (a > c) return a;
    return b > c ? c : b;
  }
}

/**
 * Main AudioBuffer -> AnalysisResult transcription pipeline.
 */
export function transcribeAudioBuffer(
  buffer: AudioBuffer,
  title: string,
  sourceType: AnalysisResult['sourceType'],
  settings: TranscriptionSettings
): AnalysisResult {
  const { samples, sampleRate } = prepareMonoSignal(buffer);
  const waveformPeaks = computeWaveformPeaks(buffer, 260);

  const hopSize = Math.max(128, Math.round(sampleRate * 0.02)); // 20 ms hop (50 fps, fast & accurate)
  const hopSec = hopSize / sampleRate;
  const yinWindow = Math.min(1024, Math.max(896, Math.round(sampleRate * 0.046)));
  const fluxFftSize = 1024;
  const numFrames = Math.max(0, Math.floor((samples.length - Math.max(yinWindow, fluxFftSize)) / hopSize));

  if (numFrames < 2) {
    return {
      title,
      sourceType,
      durationSec: buffer.duration,
      detectedBpm: 110,
      detectedKey: 'C',
      notes: [],
      waveformPeaks,
      audioBuffer: buffer,
    };
  }

  const hannFlux = createHannWindow(fluxFftSize);
  const fluxRe = new Float32Array(fluxFftSize);
  const fluxIm = new Float32Array(fluxFftSize);
  const prevMag = new Float32Array(fluxFftSize >> 1);

  const rmsArr = new Float32Array(numFrames);
  const fluxArr = new Float32Array(numFrames);

  let maxRms = 1e-6;
  let maxFlux = 1e-6;

  // Pass 1: RMS energy + Spectral Flux
  for (let f = 0; f < numFrames; f++) {
    const offset = f * hopSize;
    let sumSq = 0;
    for (let i = 0; i < fluxFftSize; i++) {
      const s = samples[offset + i];
      sumSq += s * s;
      fluxRe[i] = s * hannFlux[i];
      fluxIm[i] = 0;
    }
    const rms = Math.sqrt(sumSq / fluxFftSize);
    rmsArr[f] = rms;
    if (rms > maxRms) maxRms = rms;

    fftInPlace(fluxRe, fluxIm);
    let flux = 0;
    const half = fluxFftSize >> 1;
    for (let k = 2; k < half; k++) {
      const mag = Math.hypot(fluxRe[k], fluxIm[k]);
      const diff = mag - prevMag[k];
      if (diff > 0) flux += diff;
      prevMag[k] = mag;
    }
    fluxArr[f] = flux;
    if (flux > maxFlux) maxFlux = flux;
  }

  // Detect onset frames using local adaptive peak picking
  const isOnset = new Uint8Array(numFrames);
  const minOnsetGapFrames = Math.max(3, Math.round(0.085 / hopSec));
  let lastOnsetFrame = -minOnsetGapFrames;

  for (let f = 2; f < numFrames - 2; f++) {
    const cur = fluxArr[f];
    if (cur < fluxArr[f - 1] || cur < fluxArr[f + 1]) continue;

    // Local mean over +-6 frames
    let localSum = 0;
    let count = 0;
    for (let k = Math.max(0, f - 6); k <= Math.min(numFrames - 1, f + 6); k++) {
      localSum += fluxArr[k];
      count++;
    }
    const localMean = localSum / count;

    const strongFlux = cur > localMean * 1.65 && cur > maxFlux * 0.08;
    const strongAttack =
      rmsArr[f + 1] > rmsArr[Math.max(0, f - 2)] * 1.45 && rmsArr[f + 1] > maxRms * 0.06;

    if ((strongFlux || strongAttack) && f - lastOnsetFrame >= minOnsetGapFrames) {
      isOnset[f] = 1;
      lastOnsetFrame = f;
    }
  }

  // Noise gate derived from sensitivity (0.1..0.9)
  // Higher sensitivity -> lower threshold
  const rmsGate = maxRms * (0.14 - settings.sensitivity * 0.115); // ~0.036 at 0.9, ~0.128 at 0.1
  const minDurSec = Math.max(0.04, settings.minNoteMs / 1000);

  let detectedNotes: DetectedNote[] = [];

  if (settings.mode === 'melody') {
    const rawMidi = new Int16Array(numFrames).fill(-1);
    const frameConf = new Float32Array(numFrames);
    const frameFreq = new Float32Array(numFrames);

    for (let f = 0; f < numFrames; f++) {
      if (rmsArr[f] < rmsGate) continue;
      const offset = f * hopSize;
      const res = detectPitchYIN(samples, offset, yinWindow, sampleRate);
      if (res && res.confidence >= 0.68) {
        const midi = Math.round(frequencyToMidiFloat(res.freq));
        if (midi >= 36 && midi <= 96) {
          rawMidi[f] = midi;
          frameConf[f] = res.confidence;
          frameFreq[f] = res.freq;
        }
      }
    }

    // 3-frame median smoothing on voiced regions to eliminate single-frame octave glitches
    const smoothMidi = new Int16Array(numFrames).fill(-1);
    for (let f = 0; f < numFrames; f++) {
      if (f === 0 || f === numFrames - 1) {
        smoothMidi[f] = rawMidi[f];
      } else {
        const a = rawMidi[f - 1];
        const b = rawMidi[f];
        const c = rawMidi[f + 1];
        if (a >= 0 && b >= 0 && c >= 0) {
          smoothMidi[f] = median3(a, b, c);
        } else if (a >= 0 && c >= 0 && a === c && b === -1) {
          // Bridge single-frame dropout
          smoothMidi[f] = a;
        } else if (b >= 0 && a === -1 && c === -1) {
          // Suppress isolated 1-frame spike
          smoothMidi[f] = -1;
        } else {
          smoothMidi[f] = b;
        }
      }
    }

    // Segment into discrete notes
    let curMidi = -1;
    let startFrame = 0;
    let peakRms = 0;
    let confSum = 0;
    let confCount = 0;
    let noteIdx = 0;

    const flushNote = (endFrame: number) => {
      if (curMidi < 0) return;
      const startSec = startFrame * hopSec;
      const endSec = endFrame * hopSec;
      if (endSec - startSec >= minDurSec) {
        detectedNotes.push({
          id: `n-${noteIdx++}`,
          midi: curMidi,
          startSec,
          endSec,
          velocity: Math.max(0.25, Math.min(1, peakRms / maxRms)),
          confidence: confCount > 0 ? confSum / confCount : 0.8,
          frequency: midiToFrequency(curMidi),
        });
      }
      curMidi = -1;
      peakRms = 0;
      confSum = 0;
      confCount = 0;
    };

    for (let f = 0; f < numFrames; f++) {
      const m = smoothMidi[f];
      if (m < 0) {
        flushNote(f);
        continue;
      }

      if (curMidi < 0) {
        curMidi = m;
        startFrame = f;
        peakRms = rmsArr[f];
        confSum = frameConf[f];
        confCount = 1;
      } else if (m !== curMidi) {
        flushNote(f);
        curMidi = m;
        startFrame = f;
        peakRms = rmsArr[f];
        confSum = frameConf[f];
        confCount = 1;
      } else if (isOnset[f] && (f - startFrame) * hopSec >= minDurSec) {
        // Re-articulated same pitch!
        flushNote(f);
        curMidi = m;
        startFrame = f;
        peakRms = rmsArr[f];
        confSum = frameConf[f];
        confCount = 1;
      } else {
        if (rmsArr[f] > peakRms) peakRms = rmsArr[f];
        confSum += frameConf[f];
        confCount++;
      }
    }
    flushNote(numFrames);
  } else {
    // Polyphonic mode: analyze every 2nd frame (~30ms resolution) with full 4096-sample Hann FFT
    const polyStep = 2;
    const hann4096 = createHannWindow(4096);
    const polyRe = new Float32Array(4096);
    const polyIm = new Float32Array(4096);

    interface ActiveVoice {
      startFrame: number;
      lastSeenFrame: number;
      peakRms: number;
    }

    const active = new Map<number, ActiveVoice>();
    let noteIdx = 0;

    const finishVoice = (midi: number, voice: ActiveVoice, endFrame: number) => {
      const startSec = voice.startFrame * hopSec;
      const endSec = endFrame * hopSec;
      if (endSec - startSec >= minDurSec) {
        detectedNotes.push({
          id: `pn-${noteIdx++}`,
          midi,
          startSec,
          endSec,
          velocity: Math.max(0.25, Math.min(1, voice.peakRms / maxRms)),
          confidence: 0.85,
          frequency: midiToFrequency(midi),
        });
      }
    };

    for (let f = 0; f < numFrames; f += polyStep) {
      const offset = f * hopSize;
      const hasOnset =
        isOnset[f] === 1 || (f + 1 < numFrames && isOnset[f + 1] === 1);

      let pitches: number[] = [];
      if (rmsArr[f] >= rmsGate && offset + 4096 <= samples.length) {
        pitches = detectPolyphonicPitches(
          samples,
          offset,
          sampleRate,
          hann4096,
          polyRe,
          polyIm,
          4,
          settings.sensitivity
        );
      }

      const pitchSet = new Set(pitches);

      // Update or close active voices
      for (const [midi, voice] of active.entries()) {
        if (!pitchSet.has(midi)) {
          if (f - voice.lastSeenFrame > polyStep * 2) {
            finishVoice(midi, voice, voice.lastSeenFrame + polyStep);
            active.delete(midi);
          }
        } else if (hasOnset && (f - voice.startFrame) * hopSec >= minDurSec * 1.4) {
          // Re-attack on strong onset
          finishVoice(midi, voice, f);
          active.set(midi, { startFrame: f, lastSeenFrame: f, peakRms: rmsArr[f] });
        } else {
          voice.lastSeenFrame = f;
          if (rmsArr[f] > voice.peakRms) voice.peakRms = rmsArr[f];
        }
      }

      // Open newly appearing pitches
      for (const midi of pitches) {
        if (!active.has(midi)) {
          active.set(midi, { startFrame: f, lastSeenFrame: f, peakRms: rmsArr[f] });
        }
      }
    }

    for (const [midi, voice] of active.entries()) {
      finishVoice(midi, voice, voice.lastSeenFrame + polyStep);
    }

    detectedNotes.sort((a, b) => a.startSec - b.startSec || a.midi - b.midi);
  }

  const detectedBpm = estimateBpm(fluxArr, hopSec);
  const detectedKey = detectKeySignature(detectedNotes);

  return {
    title,
    sourceType,
    durationSec: buffer.duration,
    detectedBpm,
    detectedKey,
    notes: detectedNotes,
    waveformPeaks,
    audioBuffer: buffer,
  };
}
