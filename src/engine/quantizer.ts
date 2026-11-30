import type {
  AnalysisResult,
  DetectedNote,
  EngravedScore,
  Measure,
  PlayableEvent,
  ScoreNote,
  TimeSignature,
  TranscriptionSettings,
} from '../types/music';
import { detectKeySignature } from './musicTheory';

export function getTicksPerMeasure(timeSignature: TimeSignature): number {
  switch (timeSignature) {
    case '4/4':
      return 16;
    case '3/4':
      return 12;
    case '2/4':
      return 8;
    case '6/8':
      return 12;
  }
}

export function getTimeSignatureParts(timeSignature: TimeSignature): {
  beats: number;
  beatValue: number;
} {
  const [b, v] = timeSignature.split('/').map(Number);
  return { beats: b, beatValue: v };
}

interface DurationChunk {
  ticks: number;
  vexDuration: string;
  dots: number;
}

const CHUNK_TABLE: DurationChunk[] = [
  { ticks: 16, vexDuration: 'w', dots: 0 },
  { ticks: 12, vexDuration: 'h', dots: 1 },
  { ticks: 8, vexDuration: 'h', dots: 0 },
  { ticks: 6, vexDuration: 'q', dots: 1 },
  { ticks: 4, vexDuration: 'q', dots: 0 },
  { ticks: 3, vexDuration: '8', dots: 1 },
  { ticks: 2, vexDuration: '8', dots: 0 },
  { ticks: 1, vexDuration: '16', dots: 0 },
];

/**
 * Decompose an integer tick length starting at `localOffset` inside a measure
 * into standard musical rhythmic chunks that strictly sum to `totalTicks`
 * and respect metric beat/bar-midpoint boundaries.
 */
function decomposeTicks(
  totalTicks: number,
  localOffset: number,
  timeSignature: TimeSignature,
  isRest: boolean
): DurationChunk[] {
  const ticksPerMeasure = getTicksPerMeasure(timeSignature);
  const result: DurationChunk[] = [];
  let rem = totalTicks;
  let pos = localOffset;

  while (rem > 0) {
    let picked: DurationChunk | null = null;

    for (const c of CHUNK_TABLE) {
      if (c.ticks > rem) continue;

      if (c.ticks === ticksPerMeasure && pos === 0) {
        picked = c;
        break;
      }

      if (timeSignature === '4/4') {
        if (pos < 8 && pos + c.ticks > 8) {
          if (!(pos === 0 && (c.ticks === 12 || c.ticks === 16))) continue;
        }
        if (isRest) {
          if (c.ticks === 12) continue;
          if (c.ticks === 8 && pos !== 0 && pos !== 8) continue;
          if (c.ticks === 6) continue;
          if (c.ticks === 4 && pos % 4 !== 0) continue;
          if (c.ticks === 3) continue;
          if (c.ticks === 2 && pos % 2 !== 0) continue;
        } else {
          if (c.ticks === 8 && pos % 4 !== 0) continue;
          if (c.ticks === 6 && pos % 2 !== 0) continue;
          if (c.ticks === 4 && pos % 2 !== 0) continue;
          if (c.ticks === 3 && pos % 2 !== 0) continue;
        }
      } else if (timeSignature === '6/8') {
        if (pos < 6 && pos + c.ticks > 6) {
          if (!(pos === 0 && c.ticks === 12)) continue;
        }
        if (c.ticks === 8) continue;
        if (isRest) {
          if (c.ticks === 6 && pos !== 0 && pos !== 6) continue;
          if (c.ticks === 4 && pos !== 0 && pos !== 6) continue;
          if (c.ticks === 3) continue;
          if (c.ticks === 2 && pos % 2 !== 0) continue;
        } else {
          if (c.ticks === 6 && pos !== 0 && pos !== 6) continue;
          if (c.ticks === 4 && pos % 2 !== 0) continue;
          if (c.ticks === 3 && pos % 2 !== 0) continue;
        }
      } else if (timeSignature === '3/4') {
        if (isRest) {
          if (c.ticks === 8 && pos !== 0) continue;
          if (c.ticks === 6) continue;
          if (c.ticks === 4 && pos % 4 !== 0) continue;
          if (c.ticks === 3) continue;
          if (c.ticks === 2 && pos % 2 !== 0) continue;
        } else {
          if (c.ticks === 8 && pos % 4 !== 0) continue;
          if (c.ticks === 6 && pos % 4 !== 0) continue;
          if (c.ticks === 4 && pos % 2 !== 0) continue;
          if (c.ticks === 3 && pos % 2 !== 0) continue;
        }
      } else {
        // 2/4
        if (pos < 4 && pos + c.ticks > 4) {
          if (!(pos === 0 && c.ticks === 8)) continue;
        }
        if (isRest) {
          if (c.ticks === 6 || c.ticks === 3) continue;
          if (c.ticks === 4 && pos % 4 !== 0) continue;
          if (c.ticks === 2 && pos % 2 !== 0) continue;
        } else {
          if (c.ticks === 6 && pos !== 0) continue;
          if (c.ticks === 4 && pos % 2 !== 0) continue;
          if (c.ticks === 3 && pos % 2 !== 0) continue;
        }
      }

      picked = c;
      break;
    }

    if (!picked) {
      picked = { ticks: 1, vexDuration: '16', dots: 0 };
    }

    result.push(picked);
    rem -= picked.ticks;
    pos += picked.ticks;
  }

  return result;
}

interface QuantizedChord {
  startTick: number;
  endTick: number;
  pitches: number[];
  velocity: number;
}

function quantizeStaffNotes(
  notes: DetectedNote[],
  secPerTick: number,
  gridStep: number,
  transpose: number
): QuantizedChord[] {
  if (notes.length === 0) return [];

  const sorted = [...notes].sort((a, b) => a.startSec - b.startSec || a.midi - b.midi);
  const chordMap = new Map<number, { endTick: number; pitches: Set<number>; velocity: number }>();

  for (const n of sorted) {
    const midi = Math.max(24, Math.min(100, Math.round(n.midi + transpose)));
    const startTick = Math.max(0, Math.round(n.startSec / secPerTick / gridStep) * gridStep);
    const rawDurTicks = Math.round((n.endSec - n.startSec) / secPerTick / gridStep) * gridStep;
    const durTicks = Math.max(gridStep, rawDurTicks);
    const endTick = startTick + durTicks;

    const existing = chordMap.get(startTick);
    if (existing) {
      existing.pitches.add(midi);
      existing.endTick = Math.max(existing.endTick, endTick);
      existing.velocity = Math.max(existing.velocity, n.velocity);
    } else {
      chordMap.set(startTick, {
        endTick,
        pitches: new Set([midi]),
        velocity: n.velocity,
      });
    }
  }

  const chords: QuantizedChord[] = Array.from(chordMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([startTick, val]) => {
      let pitches = Array.from(val.pitches).sort((a, b) => a - b);
      if (pitches.length > 4) {
        pitches = [
          pitches[0],
          pitches[1],
          pitches[pitches.length - 2],
          pitches[pitches.length - 1],
        ];
      }
      return {
        startTick,
        endTick: val.endTick,
        pitches,
        velocity: val.velocity,
      };
    });

  // Resolve overlaps so each voice is strictly sequential
  for (let i = 0; i < chords.length - 1; i++) {
    const nextStart = chords[i + 1].startTick;
    if (chords[i].endTick > nextStart) {
      chords[i].endTick = Math.max(chords[i].startTick + gridStep, nextStart);
    }
  }

  return chords;
}

function buildStaffMeasures(
  chords: QuantizedChord[],
  numMeasures: number,
  ticksPerMeasure: number,
  timeSignature: TimeSignature,
  staff: 'treble' | 'bass'
): ScoreNote[][] {
  const measures: ScoreNote[][] = Array.from({ length: numMeasures }, () => []);
  let noteCounter = 0;

  const totalTicks = numMeasures * ticksPerMeasure;
  let curTick = 0;

  const pushSpan = (
    startTick: number,
    endTick: number,
    pitches: number[],
    isRest: boolean,
    velocity: number
  ) => {
    let pos = startTick;
    const pieces: ScoreNote[] = [];

    while (pos < endTick && pos < totalTicks) {
      const mIdx = Math.floor(pos / ticksPerMeasure);
      const localOffset = pos % ticksPerMeasure;
      const measureEnd = (mIdx + 1) * ticksPerMeasure;
      const segEnd = Math.min(endTick, measureEnd);
      const segLen = segEnd - pos;

      const chunks = decomposeTicks(segLen, localOffset, timeSignature, isRest);
      let chunkPos = pos;

      for (const ch of chunks) {
        const note: ScoreNote = {
          id: `${staff}-${mIdx}-${noteCounter++}`,
          pitches: isRest ? [] : pitches,
          isRest,
          measureIndex: mIdx,
          startTickInMeasure: chunkPos % ticksPerMeasure,
          durationTicks: ch.ticks,
          vexDuration: ch.vexDuration,
          dots: ch.dots,
          staff,
          globalStartTick: chunkPos,
          globalEndTick: chunkPos + ch.ticks,
          velocity,
        };
        measures[mIdx].push(note);
        if (!isRest) pieces.push(note);
        chunkPos += ch.ticks;
      }

      pos = segEnd;
    }

    if (!isRest && pieces.length > 1) {
      for (let i = 0; i < pieces.length - 1; i++) {
        pieces[i].tieStart = true;
        pieces[i + 1].tieEnd = true;
      }
    }
  };

  for (const ch of chords) {
    if (ch.startTick >= totalTicks) break;
    const clampedStart = Math.max(curTick, ch.startTick);
    if (clampedStart > curTick) {
      pushSpan(curTick, clampedStart, [], true, 0);
    }
    const clampedEnd = Math.min(totalTicks, Math.max(clampedStart + 1, ch.endTick));
    pushSpan(clampedStart, clampedEnd, ch.pitches, false, ch.velocity);
    curTick = clampedEnd;
  }

  if (curTick < totalTicks) {
    pushSpan(curTick, totalTicks, [], true, 0);
  }

  return measures;
}

export function resolveClefMode(
  clefMode: TranscriptionSettings['clefMode'],
  notes: DetectedNote[],
  transpose: number
): 'treble' | 'bass' | 'grand' {
  if (clefMode !== 'auto') return clefMode;
  if (notes.length === 0) return 'treble';

  const midis = notes.map((n) => n.midi + transpose).sort((a, b) => a - b);
  const low = midis[Math.floor(midis.length * 0.1)];
  const high = midis[Math.floor(midis.length * 0.9)];
  const median = midis[Math.floor(midis.length * 0.5)];

  if (low <= 53 && high >= 64) return 'grand';
  if (median < 57 && high <= 65) return 'bass';
  return 'treble';
}

export interface TimeRange {
  startSec: number;
  endSec: number;
}

export function buildEngravedScore(
  analysis: AnalysisResult,
  settings: TranscriptionSettings,
  range?: TimeRange
): EngravedScore {
  const bpm = settings.bpm === 'auto' ? analysis.detectedBpm : settings.bpm;

  // Apply optional [startSec, endSec] segment filter & clip notes to segment boundaries
  const hasRange =
    Boolean(range) &&
    Number.isFinite(range!.startSec) &&
    Number.isFinite(range!.endSec) &&
    range!.endSec > range!.startSec;

  const baseNotes: DetectedNote[] = hasRange
    ? analysis.notes
        .filter((n) => n.endSec > range!.startSec + 0.02 && n.startSec < range!.endSec - 0.02)
        .map((n) => {
          const clippedStart = Math.max(range!.startSec, n.startSec) - range!.startSec;
          const clippedEnd = Math.min(range!.endSec, n.endSec) - range!.startSec;
          return {
            ...n,
            startSec: clippedStart,
            endSec: clippedEnd,
          };
        })
        .filter((n) => n.endSec - n.startSec >= 0.04)
    : analysis.notes;

  const transposedNotes = baseNotes.map((n) => ({
    ...n,
    midi: n.midi + settings.transpose,
  }));

  const keySignature =
    settings.keySignature === 'auto'
      ? detectKeySignature(transposedNotes)
      : settings.keySignature;

  const resolvedClef = resolveClefMode(settings.clefMode, baseNotes, settings.transpose);
  const ticksPerMeasure = getTicksPerMeasure(settings.timeSignature);
  const secPerTick = 60 / bpm / 4;
  const gridStep = settings.quantization === 16 ? 1 : settings.quantization === 8 ? 2 : 4;

  let trimOffsetSec = 0;
  if (baseNotes.length > 0) {
    const firstStart = Math.min(...baseNotes.map((n) => n.startSec));
    const measureSec = ticksPerMeasure * secPerTick;
    if (firstStart > 0.15 && firstStart < measureSec) {
      if (firstStart < secPerTick * 2) {
        trimOffsetSec = firstStart;
      }
    } else if (!hasRange && firstStart >= measureSec) {
      trimOffsetSec = Math.floor(firstStart / measureSec) * measureSec;
    }
  }

  const shiftedNotes =
    trimOffsetSec > 0
      ? baseNotes.map((n) => ({
          ...n,
          startSec: Math.max(0, n.startSec - trimOffsetSec),
          endSec: Math.max(0.05, n.endSec - trimOffsetSec),
        }))
      : baseNotes;

  let trebleInput: DetectedNote[] = [];
  let bassInput: DetectedNote[] = [];

  if (resolvedClef === 'treble') {
    trebleInput = shiftedNotes;
  } else if (resolvedClef === 'bass') {
    bassInput = shiftedNotes;
  } else {
    for (const n of shiftedNotes) {
      if (n.midi + settings.transpose >= 60) {
        trebleInput.push(n);
      } else {
        bassInput.push(n);
      }
    }
  }

  const trebleChords = quantizeStaffNotes(trebleInput, secPerTick, gridStep, settings.transpose);
  const bassChords = quantizeStaffNotes(bassInput, secPerTick, gridStep, settings.transpose);

  const rangeTicksCap = hasRange
    ? Math.max(ticksPerMeasure, Math.ceil((range!.endSec - range!.startSec) / secPerTick))
    : Infinity;

  const maxEndTick = Math.min(
    rangeTicksCap,
    Math.max(
      ticksPerMeasure,
      trebleChords.reduce((m, c) => Math.max(m, c.endTick), 0),
      bassChords.reduce((m, c) => Math.max(m, c.endTick), 0)
    )
  );
  const numMeasures = Math.max(1, Math.min(64, Math.ceil(maxEndTick / ticksPerMeasure)));

  const trebleByMeasure =
    resolvedClef === 'bass'
      ? Array.from({ length: numMeasures }, () => [] as ScoreNote[])
      : buildStaffMeasures(
          trebleChords,
          numMeasures,
          ticksPerMeasure,
          settings.timeSignature,
          'treble'
        );

  const bassByMeasure =
    resolvedClef === 'treble'
      ? Array.from({ length: numMeasures }, () => [] as ScoreNote[])
      : buildStaffMeasures(bassChords, numMeasures, ticksPerMeasure, settings.timeSignature, 'bass');

  const measures: Measure[] = [];
  for (let i = 0; i < numMeasures; i++) {
    measures.push({
      index: i,
      trebleNotes: trebleByMeasure[i],
      bassNotes: bassByMeasure[i],
    });
  }

  const events: PlayableEvent[] = [];
  const collectStaffEvents = (staffNotesPerMeasure: ScoreNote[][], staff: 'treble' | 'bass') => {
    const flat = staffNotesPerMeasure.flat();
    let i = 0;
    while (i < flat.length) {
      const note = flat[i];
      if (note.isRest || note.pitches.length === 0) {
        i++;
        continue;
      }
      if (note.tieEnd && !note.tieStart) {
        i++;
        continue;
      }
      let totalTicks = note.durationTicks;
      let j = i;
      while (flat[j].tieStart && j + 1 < flat.length && flat[j + 1].tieEnd) {
        j++;
        totalTicks += flat[j].durationTicks;
      }
      events.push({
        noteId: note.id,
        pitches: note.pitches,
        startSec: note.globalStartTick * secPerTick,
        durationSec: totalTicks * secPerTick,
        velocity: note.velocity,
        measureIndex: note.measureIndex,
        staff,
      });
      i = j + 1;
    }
  };

  if (resolvedClef !== 'bass') collectStaffEvents(trebleByMeasure, 'treble');
  if (resolvedClef !== 'treble') collectStaffEvents(bassByMeasure, 'bass');
  events.sort((a, b) => a.startSec - b.startSec);

  const noteCount = events.reduce((acc, ev) => acc + ev.pitches.length, 0);

  return {
    title: analysis.title,
    bpm,
    timeSignature: settings.timeSignature,
    keySignature,
    resolvedClef,
    ticksPerMeasure,
    measures,
    totalDurationSec: numMeasures * ticksPerMeasure * secPerTick,
    events,
    noteCount,
  };
}
