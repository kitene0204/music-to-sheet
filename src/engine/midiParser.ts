import type { AnalysisResult, DetectedNote } from '../types/music';
import { detectKeySignature, midiToFrequency } from './musicTheory';

interface TempoEvent {
  tick: number;
  microsecondsPerQuarter: number;
}

interface RawMidiNote {
  midi: number;
  startTick: number;
  endTick: number;
  velocity: number;
}

function readUint16(view: DataView, offset: number): number {
  return view.getUint16(offset, false);
}

function readUint32(view: DataView, offset: number): number {
  return view.getUint32(offset, false);
}

function readVarLen(bytes: Uint8Array, pos: { offset: number }): number {
  let value = 0;
  for (let i = 0; i < 4; i++) {
    if (pos.offset >= bytes.length) break;
    const b = bytes[pos.offset++];
    value = (value << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) break;
  }
  return value;
}

/**
 * Parse a Standard MIDI File (SMF Type 0 or Type 1) into an AnalysisResult.
 */
export function parseMidiFile(arrayBuffer: ArrayBuffer, fileName: string): AnalysisResult {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);

  if (bytes.length < 14) {
    throw new Error('유효한 MIDI 파일이 아닙니다.');
  }

  const headerId = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (headerId !== 'MThd') {
    throw new Error('MIDI 헤더(MThd)를 찾을 수 없습니다.');
  }

  const headerLen = readUint32(view, 4);
  const trackCount = readUint16(view, 10);
  const division = readUint16(view, 12);
  const ticksPerQuarter = division & 0x8000 ? 480 : Math.max(1, division);

  const tempos: TempoEvent[] = [{ tick: 0, microsecondsPerQuarter: 500000 }]; // default 120 BPM
  const rawNotes: RawMidiNote[] = [];

  let offset = 8 + headerLen;

  for (let t = 0; t < trackCount && offset + 8 <= bytes.length; t++) {
    const chunkId = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const chunkLen = readUint32(view, offset + 4);
    offset += 8;
    const trackEnd = Math.min(bytes.length, offset + chunkLen);

    if (chunkId !== 'MTrk') {
      offset = trackEnd;
      continue;
    }

    const pos = { offset };
    let curTick = 0;
    let runningStatus = 0;
    const activeNotes = new Map<string, { startTick: number; velocity: number }>();

    while (pos.offset < trackEnd) {
      const delta = readVarLen(bytes, pos);
      curTick += delta;
      if (pos.offset >= trackEnd) break;

      let status = bytes[pos.offset];
      if (status < 0x80) {
        status = runningStatus;
      } else {
        pos.offset++;
        if (status < 0xf0) runningStatus = status;
      }

      if (status === 0xff) {
        // Meta event
        if (pos.offset >= trackEnd) break;
        const metaType = bytes[pos.offset++];
        const len = readVarLen(bytes, pos);
        if (metaType === 0x51 && len === 3 && pos.offset + 3 <= trackEnd) {
          const us =
            (bytes[pos.offset] << 16) |
            (bytes[pos.offset + 1] << 8) |
            bytes[pos.offset + 2];
          if (us > 0) {
            tempos.push({ tick: curTick, microsecondsPerQuarter: us });
          }
        }
        pos.offset += len;
      } else if (status === 0xf0 || status === 0xf7) {
        // SysEx
        const len = readVarLen(bytes, pos);
        pos.offset += len;
      } else {
        const type = status & 0xf0;
        const channel = status & 0x0f;

        if (type === 0xc0 || type === 0xd0) {
          pos.offset += 1;
        } else if (type === 0x80 || type === 0x90) {
          if (pos.offset + 2 > trackEnd) break;
          const note = bytes[pos.offset++];
          const vel = bytes[pos.offset++];

          // Skip percussion channel 10 (index 9)
          if (channel !== 9 && note >= 21 && note <= 108) {
            const key = `${channel}:${note}`;
            if (type === 0x90 && vel > 0) {
              const existing = activeNotes.get(key);
              if (existing) {
                rawNotes.push({
                  midi: note,
                  startTick: existing.startTick,
                  endTick: Math.max(existing.startTick + 1, curTick),
                  velocity: existing.velocity / 127,
                });
              }
              activeNotes.set(key, { startTick: curTick, velocity: vel });
            } else {
              const existing = activeNotes.get(key);
              if (existing) {
                rawNotes.push({
                  midi: note,
                  startTick: existing.startTick,
                  endTick: Math.max(existing.startTick + 1, curTick),
                  velocity: existing.velocity / 127,
                });
                activeNotes.delete(key);
              }
            }
          }
        } else if (type === 0xa0 || type === 0xb0 || type === 0xe0) {
          pos.offset += 2;
        } else {
          break;
        }
      }
    }

    // Flush any hanging notes
    for (const [key, info] of activeNotes.entries()) {
      const note = Number(key.split(':')[1]);
      rawNotes.push({
        midi: note,
        startTick: info.startTick,
        endTick: Math.max(info.startTick + ticksPerQuarter / 2, curTick),
        velocity: info.velocity / 127,
      });
    }

    offset = trackEnd;
  }

  tempos.sort((a, b) => a.tick - b.tick);

  // Convert ticks to seconds using tempo map
  const tickToSec = (targetTick: number): number => {
    let sec = 0;
    let lastTick = 0;
    let curUs = tempos[0]?.microsecondsPerQuarter ?? 500000;

    for (const te of tempos) {
      if (te.tick >= targetTick) break;
      sec += ((te.tick - lastTick) / ticksPerQuarter) * (curUs / 1_000_000);
      lastTick = te.tick;
      curUs = te.microsecondsPerQuarter;
    }
    sec += ((targetTick - lastTick) / ticksPerQuarter) * (curUs / 1_000_000);
    return sec;
  };

  const notes: DetectedNote[] = rawNotes
    .map((rn, idx) => ({
      id: `midi-${idx}`,
      midi: rn.midi,
      startSec: tickToSec(rn.startTick),
      endSec: tickToSec(rn.endTick),
      velocity: Math.max(0.2, Math.min(1, rn.velocity)),
      confidence: 1,
      frequency: midiToFrequency(rn.midi),
    }))
    .sort((a, b) => a.startSec - b.startSec || a.midi - b.midi);

  const durationSec = notes.reduce((max, n) => Math.max(max, n.endSec), 4);
  const firstTempoUs = tempos[tempos.length > 1 && tempos[1].tick === 0 ? 1 : 0].microsecondsPerQuarter;
  const detectedBpm = Math.max(40, Math.min(220, Math.round(60_000_000 / firstTempoUs)));
  const detectedKey = detectKeySignature(notes);

  // Synthesize density peaks for visual timeline
  const numBuckets = 240;
  const waveformPeaks = new Array<number>(numBuckets).fill(0.05);
  for (const n of notes) {
    const bStart = Math.floor((n.startSec / durationSec) * numBuckets);
    const bEnd = Math.min(numBuckets - 1, Math.floor((n.endSec / durationSec) * numBuckets));
    for (let b = Math.max(0, bStart); b <= bEnd; b++) {
      waveformPeaks[b] = Math.min(1, waveformPeaks[b] + 0.32 * n.velocity);
    }
  }

  return {
    title: fileName.replace(/\.(mid|midi)$/i, ''),
    sourceType: 'midi',
    durationSec,
    detectedBpm,
    detectedKey,
    notes,
    waveformPeaks,
  };
}
