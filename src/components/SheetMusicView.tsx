import React, { useEffect, useRef, useState } from 'react';
import {
  Accidental,
  Barline,
  Beam,
  Dot,
  Formatter,
  Renderer,
  Stave,
  StaveConnector,
  StaveNote,
  StaveTie,
  Voice,
} from 'vexflow';
import type { EngravedScore, ScoreNote } from '../types/music';
import {
  getKeySignatureInfo,
  midiToNoteName,
  midiToSolfegeKo,
  spellMidiForKey,
} from '../engine/musicTheory';
import { getTimeSignatureParts } from '../engine/quantizer';

export type NoteLabelMode = 'none' | 'pitch' | 'solfege';

interface SheetMusicViewProps {
  score: EngravedScore;
  currentTimeSec: number;
  isPlaying: boolean;
  noteLabelMode: NoteLabelMode;
  onNoteClick?: (note: ScoreNote) => void;
  svgContainerRef?: React.RefObject<HTMLDivElement | null>;
}

interface RenderedNoteRef {
  note: ScoreNote;
  startSec: number;
  endSec: number;
  element: SVGElement | null;
}

export const SheetMusicView: React.FC<SheetMusicViewProps> = ({
  score,
  currentTimeSec,
  isPlaying,
  noteLabelMode,
  onNoteClick,
  svgContainerRef,
}) => {
  const internalRef = useRef<HTMLDivElement | null>(null);
  const hostRef = svgContainerRef ?? internalRef;
  const renderedNotesRef = useRef<RenderedNoteRef[]>([]);
  const [containerWidth, setContainerWidth] = useState(920);
  const [renderError, setRenderError] = useState<string | null>(null);

  // Observe container width for responsive engraving
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const updateWidth = () => {
      const w = el.clientWidth;
      if (w > 240) {
        setContainerWidth(Math.min(1120, Math.max(360, w - 16)));
      }
    };
    updateWidth();

    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [hostRef]);

  // Main VexFlow engraving effect
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    container.innerHTML = '';
    renderedNotesRef.current = [];
    setRenderError(null);

    try {
      const isGrand = score.resolvedClef === 'grand';
      const keyInfo = getKeySignatureInfo(score.keySignature);
      const { beats, beatValue } = getTimeSignatureParts(score.timeSignature);
      const secPerTick = 60 / score.bpm / 4;

      const paddingX = 24;
      const usableWidth = Math.max(320, containerWidth - paddingX * 2);

      // Decide how many measures per system based on width & clef complexity
      const minMeasureWidth = isGrand ? 225 : 195;
      const measuresPerSystem = Math.max(
        1,
        Math.min(4, Math.floor((usableWidth - 60) / minMeasureWidth))
      );

      const numMeasures = score.measures.length;
      const numSystems = Math.ceil(numMeasures / measuresPerSystem);

      const topMargin = isGrand && noteLabelMode !== 'none' ? 42 : 32;
      const systemHeight = isGrand ? 256 : 138;
      const labelExtra = noteLabelMode !== 'none' ? (isGrand ? 28 : 18) : 0;
      const effectiveSystemHeight = systemHeight + labelExtra;
      const totalHeight = topMargin + numSystems * effectiveSystemHeight + 36;

      const renderer = new Renderer(container, Renderer.Backends.SVG);
      renderer.resize(containerWidth, totalHeight);
      const context = renderer.getContext();

      // Set crisp ink styling on SVG root
      const svgEl = container.querySelector('svg');
      if (svgEl) {
        svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        svgEl.style.display = 'block';
        svgEl.style.margin = '0 auto';
        svgEl.style.maxWidth = '100%';
        svgEl.style.height = 'auto';
      }

      const buildVexNotesForMeasure = (
        notes: ScoreNote[],
        clef: 'treble' | 'bass'
      ): { staveNotes: StaveNote[]; pairs: Array<{ scoreNote: ScoreNote; vexNote: StaveNote }> } => {
        const activeAlterations = new Map<string, '' | '#' | 'b'>();
        const staveNotes: StaveNote[] = [];
        const pairs: Array<{ scoreNote: ScoreNote; vexNote: StaveNote }> = [];

        for (const sn of notes) {
          const dotSuffix = sn.dots > 0 ? 'd' : '';
          if (sn.isRest || sn.pitches.length === 0) {
            const restKey = clef === 'bass' ? 'd/3' : 'b/4';
            const vexNote = new StaveNote({
              keys: [restKey],
              duration: `${sn.vexDuration}${dotSuffix}r`,
              clef,
            });
            if (sn.dots > 0) {
              Dot.buildAndAttach([vexNote], { all: true });
            }
            staveNotes.push(vexNote);
            pairs.push({ scoreNote: sn, vexNote });
            continue;
          }

          const spelled = sn.pitches.map((m) => spellMidiForKey(m, keyInfo));
          const keys = spelled.map((sp) => sp.vexKey);

          const vexNote = new StaveNote({
            keys,
            duration: `${sn.vexDuration}${dotSuffix}`,
            clef,
            auto_stem: true,
          });

          // Apply accidentals accurately relative to key signature & earlier measure accidentals
          spelled.forEach((sp, keyIdx) => {
            const defaultAcc = keyInfo.alterations[sp.letter] ?? '';
            const currentActive = activeAlterations.has(sp.diatonicKey)
              ? activeAlterations.get(sp.diatonicKey)!
              : defaultAcc;

            if (sp.accidental !== currentActive) {
              const symbol = sp.accidental === '' ? 'n' : sp.accidental;
              vexNote.addModifier(new Accidental(symbol), keyIdx);
              activeAlterations.set(sp.diatonicKey, sp.accidental);
            }
          });

          if (sn.dots > 0) {
            Dot.buildAndAttach([vexNote], { all: true });
          }

          staveNotes.push(vexNote);
          pairs.push({ scoreNote: sn, vexNote });
        }

        return { staveNotes, pairs };
      };

      // Keep track of previous note per staff to draw ties across barlines
      const lastDrawnByStaff: Record<
        'treble' | 'bass',
        { scoreNote: ScoreNote; vexNote: StaveNote; systemIdx: number } | null
      > = {
        treble: null,
        bass: null,
      };

      for (let sys = 0; sys < numSystems; sys++) {
        const startM = sys * measuresPerSystem;
        const endM = Math.min(numMeasures, startM + measuresPerSystem);
        const countInSys = endM - startM;

        // First measure in each system gets extra width for clef + key signature (+ time sig on m0)
        const headerBonus = sys === 0 ? 78 : 54;
        const baseMeasureWidth = (usableWidth - headerBonus) / countInSys;
        const yTop = topMargin + sys * effectiveSystemHeight;
        const yBass = yTop + 104;

        let cursorX = paddingX;

        for (let mIdx = startM; mIdx < endM; mIdx++) {
          const isFirstInSys = mIdx === startM;
          const isLastInScore = mIdx === numMeasures - 1;
          const mWidth = isFirstInSys ? baseMeasureWidth + headerBonus : baseMeasureWidth;
          const measure = score.measures[mIdx];

          let trebleStave: Stave | null = null;
          let bassStave: Stave | null = null;

          if (score.resolvedClef !== 'bass') {
            trebleStave = new Stave(cursorX, yTop, mWidth);
            if (isFirstInSys) {
              trebleStave.addClef('treble');
              if (score.keySignature !== 'C') {
                trebleStave.addKeySignature(score.keySignature);
              }
              if (mIdx === 0) {
                trebleStave.addTimeSignature(score.timeSignature);
              }
              trebleStave.setMeasure(mIdx + 1);
            }
            if (isLastInScore) {
              trebleStave.setEndBarType(Barline.type.END);
            }
            trebleStave.setContext(context).draw();
          }

          if (score.resolvedClef !== 'treble') {
            bassStave = new Stave(cursorX, isGrand ? yBass : yTop, mWidth);
            if (isFirstInSys) {
              bassStave.addClef('bass');
              if (score.keySignature !== 'C') {
                bassStave.addKeySignature(score.keySignature);
              }
              if (mIdx === 0) {
                bassStave.addTimeSignature(score.timeSignature);
              }
              if (!isGrand) {
                bassStave.setMeasure(mIdx + 1);
              }
            }
            if (isLastInScore) {
              bassStave.setEndBarType(Barline.type.END);
            }
            bassStave.setContext(context).draw();
          }

          // Grand staff connectors
          if (isGrand && trebleStave && bassStave) {
            if (isFirstInSys) {
              const brace = new StaveConnector(trebleStave, bassStave);
              brace.setType(StaveConnector.type.BRACE);
              brace.setContext(context).draw();

              const leftLine = new StaveConnector(trebleStave, bassStave);
              leftLine.setType(StaveConnector.type.SINGLE_LEFT);
              leftLine.setContext(context).draw();
            }
            const rightLine = new StaveConnector(trebleStave, bassStave);
            rightLine.setType(
              isLastInScore ? StaveConnector.type.BOLD_DOUBLE_RIGHT : StaveConnector.type.SINGLE_RIGHT
            );
            rightLine.setContext(context).draw();
          }

          const voicesToFormat: Voice[] = [];
          const drawTargets: Array<{
            staff: 'treble' | 'bass';
            stave: Stave;
            voice: Voice;
            beams: Beam[];
            pairs: Array<{ scoreNote: ScoreNote; vexNote: StaveNote }>;
          }> = [];

          const prepareStaffVoice = (
            staff: 'treble' | 'bass',
            stave: Stave | null,
            notes: ScoreNote[]
          ) => {
            if (!stave || notes.length === 0) return;
            const { staveNotes, pairs } = buildVexNotesForMeasure(notes, staff);
            const voice = new Voice({ num_beats: beats, beat_value: beatValue }).setStrict(false);
            voice.addTickables(staveNotes);
            const beams = Beam.generateBeams(staveNotes, {
              beam_rests: false,
              maintain_stem_directions: false,
            });
            voicesToFormat.push(voice);
            drawTargets.push({ staff, stave, voice, beams, pairs });
          };

          prepareStaffVoice('treble', trebleStave, measure.trebleNotes);
          prepareStaffVoice('bass', bassStave, measure.bassNotes);

          if (voicesToFormat.length > 0) {
            const refStave = trebleStave ?? bassStave!;
            const noteStartX = refStave.getNoteStartX();
            const availWidth = Math.max(60, cursorX + mWidth - noteStartX - 14);
            const formatter = new Formatter();
            voicesToFormat.forEach((v) => formatter.joinVoices([v]));
            formatter.format(voicesToFormat, availWidth);

            for (const target of drawTargets) {
              target.voice.draw(context, target.stave);
              target.beams.forEach((b) => b.setContext(context).draw());

              // Draw ties & attach interactive metadata + optional pitch labels
              for (const { scoreNote, vexNote } of target.pairs) {
                const prev = lastDrawnByStaff[target.staff];
                if (scoreNote.tieEnd && prev && prev.scoreNote.tieStart) {
                  const indices = scoreNote.pitches.map((_, i) => i);
                  if (prev.systemIdx === sys) {
                    const tie = new StaveTie({
                      first_note: prev.vexNote,
                      last_note: vexNote,
                      first_indices: indices,
                      last_indices: indices,
                    });
                    tie.setContext(context).draw();
                  } else {
                    // System break ties
                    new StaveTie({
                      first_note: prev.vexNote,
                      last_note: undefined,
                      first_indices: indices,
                    })
                      .setContext(context)
                      .draw();
                    new StaveTie({
                      first_note: undefined,
                      last_note: vexNote,
                      last_indices: indices,
                    })
                      .setContext(context)
                      .draw();
                  }
                }

                if (!scoreNote.isRest) {
                  lastDrawnByStaff[target.staff] = {
                    scoreNote,
                    vexNote,
                    systemIdx: sys,
                  };
                } else {
                  lastDrawnByStaff[target.staff] = null;
                }

                const el = vexNote.getSVGElement() ?? null;
                if (el && !scoreNote.isRest) {
                  el.setAttribute('data-note-id', scoreNote.id);
                  el.style.cursor = 'pointer';
                  el.addEventListener('click', () => {
                    onNoteClick?.(scoreNote);
                  });

                  renderedNotesRef.current.push({
                    note: scoreNote,
                    startSec: scoreNote.globalStartTick * secPerTick,
                    endSec: scoreNote.globalEndTick * secPerTick,
                    element: el,
                  });

                  // Draw optional note label (pitch or Korean solfege) cleanly outside the staves
                  if (noteLabelMode !== 'none' && svgEl) {
                    const topPitch = scoreNote.pitches[scoreNote.pitches.length - 1];
                    const labelText =
                      noteLabelMode === 'solfege'
                        ? midiToSolfegeKo(topPitch)
                        : midiToNoteName(topPitch, keyInfo.useFlats);

                    const textEl = document.createElementNS('http://www.w3.org/2000/svg', 'text');
                    const xPos = vexNote.getAbsoluteX() + 4;
                    const yPos =
                      isGrand && target.staff === 'treble'
                        ? target.stave.getYForLine(0) - 14
                        : target.stave.getBottomY() + 10;
                    textEl.setAttribute('x', String(xPos));
                    textEl.setAttribute('y', String(yPos));
                    textEl.setAttribute('text-anchor', 'middle');
                    textEl.setAttribute('font-size', '10');
                    textEl.setAttribute('font-family', 'Noto Sans KR, sans-serif');
                    textEl.setAttribute('fill', '#786e60');
                    textEl.setAttribute('pointer-events', 'none');
                    textEl.textContent = labelText;
                    svgEl.appendChild(textEl);
                  }
                }
              }
            }
          }

          cursorX += mWidth;
        }
      }
    } catch (err) {
      console.error('VexFlow render error:', err);
      setRenderError(err instanceof Error ? err.message : '악보 렌더링 중 오류가 발생했습니다.');
    }
  }, [score, containerWidth, noteLabelMode, onNoteClick, hostRef]);

  // Smooth 60fps playback highlight directly on SVG elements (no full re-render!)
  useEffect(() => {
    const list = renderedNotesRef.current;
    for (const item of list) {
      const el = item.element;
      if (!el) continue;
      const active =
        isPlaying &&
        currentTimeSec >= item.startSec - 0.03 &&
        currentTimeSec <= item.endSec + 0.03;

      if (active) {
        el.classList.add('score-note-active');
      } else {
        el.classList.remove('score-note-active');
      }
    }
  }, [currentTimeSec, isPlaying]);

  return (
    <div className="sheet-paper relative rounded-2xl bg-[#fbf8f1] text-[#1a1917] shadow-[0_24px_70px_-20px_rgba(0,0,0,0.65)] ring-1 ring-[#e6decb] overflow-hidden">
      {/* Subtle manuscript paper header */}
      <div className="px-6 sm:px-10 pt-8 pb-3 border-b border-[#ebe3d3]/80 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h2 className="font-serif-kr text-2xl sm:text-3xl font-bold tracking-tight text-[#1c1917]">
            {score.title}
          </h2>
          <p className="text-xs sm:text-sm text-[#78716c] mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium text-[#44403c]">♩ = {score.bpm} BPM</span>
            <span>·</span>
            <span>박자 {score.timeSignature}</span>
            <span>·</span>
            <span>조표 {score.keySignature}</span>
            <span>·</span>
            <span>
              {score.measures.length}마디 · {score.noteCount}음표
            </span>
          </p>
        </div>
        <div className="text-xs text-[#8a8072] italic print:hidden">
          음표를 클릭하면 피아노 음을 미리 들을 수 있습니다
        </div>
      </div>

      {renderError ? (
        <div className="p-10 text-center text-red-700 text-sm">{renderError}</div>
      ) : (
        <div className="px-2 sm:px-6 py-4 overflow-x-auto">
          <div ref={hostRef} className="w-full min-h-[220px]" />
        </div>
      )}
    </div>
  );
};
