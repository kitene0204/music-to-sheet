import React, { useEffect, useRef, useState } from 'react';
import { Scissors, RotateCcw, Sparkles } from 'lucide-react';
import type { AnalysisResult } from '../types/music';
import { midiToNoteName } from '../engine/musicTheory';

interface WaveformPianoRollProps {
  analysis: AnalysisResult;
  currentTimeSec: number; // relative to rangeStartSec (0..segmentDuration)
  totalDurationSec: number; // engraved segment duration
  transpose: number;
  rangeStartSec: number;
  rangeEndSec: number;
  isAnalyzing?: boolean;
  onRangeChange: (startSec: number, endSec: number) => void;
  onResetRange: () => void;
  onReanalyzeRange?: () => void;
  onSeek: (segmentRelativeSec: number) => void;
}

function formatMinSec(sec: number): string {
  const clamped = Math.max(0, sec);
  const m = Math.floor(clamped / 60);
  const s = Math.floor(clamped % 60);
  const tenth = Math.floor((clamped - Math.floor(clamped)) * 10);
  return `${m}:${s.toString().padStart(2, '0')}.${tenth}`;
}

function roundTenth(val: number): number {
  return Math.round(val * 10) / 10;
}

const MIN_SEGMENT_SEC = 1.0;

export const WaveformPianoRoll: React.FC<WaveformPianoRollProps> = ({
  analysis,
  currentTimeSec,
  totalDurationSec,
  transpose,
  rangeStartSec,
  rangeEndSec,
  isAnalyzing = false,
  onRangeChange,
  onResetRange,
  onReanalyzeRange,
  onSeek,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [draggingHandle, setDraggingHandle] = useState<'start' | 'end' | null>(null);
  const [startDraft, setStartDraft] = useState(String(roundTenth(rangeStartSec)));
  const [endDraft, setEndDraft] = useState(String(roundTenth(rangeEndSec)));

  const fullDuration = Math.max(1, analysis.durationSec);
  const clampedStart = Math.max(0, Math.min(fullDuration - MIN_SEGMENT_SEC, rangeStartSec));
  const clampedEnd = Math.max(
    clampedStart + MIN_SEGMENT_SEC,
    Math.min(fullDuration, rangeEndSec)
  );
  const segmentLen = clampedEnd - clampedStart;
  const isTrimmed = clampedStart > 0.05 || clampedEnd < fullDuration - 0.15;

  // Keep draft inputs in sync when handles are dragged or new song loads
  useEffect(() => {
    setStartDraft(String(roundTenth(clampedStart)));
    setEndDraft(String(roundTenth(clampedEnd)));
  }, [clampedStart, clampedEnd]);

  const startPct = (clampedStart / fullDuration) * 100;
  const endPct = (clampedEnd / fullDuration) * 100;
  const absPlayheadSec = Math.min(clampedEnd, clampedStart + Math.max(0, currentTimeSec));
  const playheadPct = Math.max(0, Math.min(100, (absPlayheadSec / fullDuration) * 100));

  const notes = analysis.notes;
  const notesInRangeCount = notes.filter(
    (n) => n.endSec > clampedStart + 0.02 && n.startSec < clampedEnd - 0.02
  ).length;

  let minMidi = 48;
  let maxMidi = 84;
  if (notes.length > 0) {
    let lo = 127;
    let hi = 0;
    for (const n of notes) {
      const m = n.midi + transpose;
      if (m < lo) lo = m;
      if (m > hi) hi = m;
    }
    minMidi = Math.max(24, lo - 3);
    maxMidi = Math.min(100, Math.max(lo + 12, hi + 3));
  }
  const midiSpan = Math.max(12, maxMidi - minMidi);

  const clientXToSec = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * fullDuration;
  };

  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (draggingHandle) return;
    const clickedAbs = clientXToSec(e.clientX);
    if (clickedAbs < clampedStart) {
      onSeek(0);
    } else if (clickedAbs > clampedEnd) {
      onSeek(Math.max(0, Math.min(segmentLen, totalDurationSec) - 0.1));
    } else {
      onSeek(clickedAbs - clampedStart);
    }
  };

  const startHandleDrag =
    (which: 'start' | 'end') => (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraggingHandle(which);
    };

  const moveHandleDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingHandle) return;
    e.stopPropagation();
    const sec = roundTenth(clientXToSec(e.clientX));
    if (draggingHandle === 'start') {
      const nextStart = Math.max(0, Math.min(clampedEnd - MIN_SEGMENT_SEC, sec));
      onRangeChange(nextStart, clampedEnd);
    } else {
      const nextEnd = Math.min(fullDuration, Math.max(clampedStart + MIN_SEGMENT_SEC, sec));
      onRangeChange(clampedStart, nextEnd);
    }
  };

  const endHandleDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingHandle) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setDraggingHandle(null);
  };

  const commitStartInput = () => {
    const parsed = parseFloat(startDraft);
    if (!Number.isFinite(parsed)) {
      setStartDraft(String(roundTenth(clampedStart)));
      return;
    }
    const nextStart = roundTenth(
      Math.max(0, Math.min(clampedEnd - MIN_SEGMENT_SEC, parsed))
    );
    onRangeChange(nextStart, clampedEnd);
  };

  const commitEndInput = () => {
    const parsed = parseFloat(endDraft);
    if (!Number.isFinite(parsed)) {
      setEndDraft(String(roundTenth(clampedEnd)));
      return;
    }
    const nextEnd = roundTenth(
      Math.min(fullDuration, Math.max(clampedStart + MIN_SEGMENT_SEC, parsed))
    );
    onRangeChange(clampedStart, nextEnd);
  };

  return (
    <div className="rounded-xl bg-[#191b22] border border-white/10 p-3.5 sm:p-4 space-y-3">
      {/* Top Row: Title + Playhead Time */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
        <div className="flex items-center gap-2">
          <span className="inline-block w-2 h-2 rounded-full bg-amber-400" />
          <span className="font-medium text-zinc-200">파형 &amp; 검출된 음높이 맵</span>
          <span className="text-zinc-500 hidden sm:inline">
            ({midiToNoteName(minMidi)} ~ {midiToNoteName(maxMidi)} · 선택 구간{' '}
            {notesInRangeCount}음 / 전체 {notes.length}음)
          </span>
        </div>
        <div className="font-mono text-[11px] text-zinc-400">
          {formatMinSec(absPlayheadSec)} / {formatMinSec(fullDuration)}
        </div>
      </div>

      {/* Interactive Waveform + Piano-Roll + Draggable Range Handles */}
      <div
        ref={trackRef}
        onClick={handleTrackClick}
        role="slider"
        aria-label="재생 위치 및 악보 변환 구간"
        aria-valuemin={0}
        aria-valuemax={Math.round(fullDuration)}
        aria-valuenow={Math.round(absPlayheadSec)}
        tabIndex={0}
        className="relative h-24 w-full rounded-lg bg-[#111318] border border-white/8 overflow-hidden cursor-pointer select-none"
      >
        {/* Background subtle staff grid lines */}
        <div className="absolute inset-0 pointer-events-none flex flex-col justify-between py-2 opacity-20">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div key={idx} className="w-full h-px bg-zinc-500/40" />
          ))}
        </div>

        {/* Waveform bars */}
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox={`0 0 ${analysis.waveformPeaks.length} 100`}
          preserveAspectRatio="none"
        >
          {analysis.waveformPeaks.map((pk, idx) => {
            const h = Math.max(4, pk * 84);
            const y = (100 - h) / 2;
            return (
              <rect
                key={idx}
                x={idx + 0.15}
                y={y}
                width={0.7}
                height={h}
                rx={0.2}
                fill="rgba(148, 163, 184, 0.24)"
              />
            );
          })}
        </svg>

        {/* Detected notes piano-roll bars */}
        <div className="absolute inset-0 pointer-events-none">
          {notes.map((n) => {
            const leftPct = (n.startSec / fullDuration) * 100;
            const widthPct = Math.max(0.45, ((n.endSec - n.startSec) / fullDuration) * 100);
            const m = n.midi + transpose;
            const topPct = 100 - ((m - minMidi) / midiSpan) * 86 - 10;
            const inRange = n.endSec > clampedStart + 0.02 && n.startSec < clampedEnd - 0.02;
            const isActive =
              inRange &&
              absPlayheadSec >= n.startSec - 0.04 &&
              absPlayheadSec <= n.endSec + 0.04;

            return (
              <div
                key={n.id}
                style={{
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
                  top: `${Math.max(4, Math.min(92, topPct))}%`,
                }}
                className={`absolute h-[5px] rounded-full transition-colors ${
                  isActive
                    ? 'bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.9)]'
                    : inRange
                      ? 'bg-amber-500/85'
                      : 'bg-zinc-600/45'
                }`}
              />
            );
          })}
        </div>

        {/* Dimmed overlays outside selected range */}
        {startPct > 0 && (
          <div
            style={{ width: `${startPct}%` }}
            className="absolute inset-y-0 left-0 bg-[#0b0d12]/72 pointer-events-none"
          />
        )}
        {endPct < 100 && (
          <div
            style={{ left: `${endPct}%`, right: 0 }}
            className="absolute inset-y-0 bg-[#0b0d12]/72 pointer-events-none"
          />
        )}

        {/* Active selected range border highlight */}
        <div
          style={{ left: `${startPct}%`, width: `${Math.max(0.5, endPct - startPct)}%` }}
          className="absolute inset-y-0 border-y-2 border-amber-400/55 bg-amber-400/[0.04] pointer-events-none"
        />

        {/* Left trim handle (Start) */}
        <div
          style={{ left: `${startPct}%` }}
          onPointerDown={startHandleDrag('start')}
          onPointerMove={moveHandleDrag}
          onPointerUp={endHandleDrag}
          onPointerCancel={endHandleDrag}
          onClick={(e) => e.stopPropagation()}
          title="드래그해서 시작 시간 조절"
          className="absolute inset-y-0 -translate-x-1/2 w-4 flex items-center justify-center cursor-ew-resize group z-10 touch-none"
        >
          <div className="w-1 h-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]" />
          <div className="absolute top-1.5 w-3.5 h-6 rounded-sm bg-amber-400 group-hover:bg-amber-300 text-zinc-950 flex items-center justify-center shadow-md">
            <span className="w-0.5 h-3 bg-zinc-900/70 rounded-full" />
          </div>
        </div>

        {/* Right trim handle (End) */}
        <div
          style={{ left: `${endPct}%` }}
          onPointerDown={startHandleDrag('end')}
          onPointerMove={moveHandleDrag}
          onPointerUp={endHandleDrag}
          onPointerCancel={endHandleDrag}
          onClick={(e) => e.stopPropagation()}
          title="드래그해서 끝 시간 조절"
          className="absolute inset-y-0 -translate-x-1/2 w-4 flex items-center justify-center cursor-ew-resize group z-10 touch-none"
        >
          <div className="w-1 h-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]" />
          <div className="absolute top-1.5 w-3.5 h-6 rounded-sm bg-amber-400 group-hover:bg-amber-300 text-zinc-950 flex items-center justify-center shadow-md">
            <span className="w-0.5 h-3 bg-zinc-900/70 rounded-full" />
          </div>
        </div>

        {/* Playhead cursor */}
        <div
          style={{ left: `${playheadPct}%` }}
          className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_10px_rgba(255,255,255,0.9)] pointer-events-none z-20"
        />
      </div>

      {/* Segment Range Controls Bar (몇 초 ~ 몇 초) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-zinc-300">
            <Scissors className="w-3.5 h-3.5 text-amber-400" />
            악보 변환 구간
          </span>

          <div className="inline-flex items-center gap-1.5 bg-[#111318] border border-white/10 rounded-lg px-2 py-1">
            <input
              type="number"
              min={0}
              max={roundTenth(Math.max(0, clampedEnd - MIN_SEGMENT_SEC))}
              step={0.5}
              value={startDraft}
              aria-label="시작 시간(초)"
              onChange={(e) => setStartDraft(e.target.value)}
              onBlur={commitStartInput}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitStartInput();
              }}
              className="w-16 bg-transparent text-right font-mono text-amber-300 focus:outline-none"
            />
            <span className="text-zinc-500">초</span>
            <span className="text-zinc-500 px-0.5">~</span>
            <input
              type="number"
              min={roundTenth(clampedStart + MIN_SEGMENT_SEC)}
              max={roundTenth(fullDuration)}
              step={0.5}
              value={endDraft}
              aria-label="끝 시간(초)"
              onChange={(e) => setEndDraft(e.target.value)}
              onBlur={commitEndInput}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitEndInput();
              }}
              className="w-16 bg-transparent text-right font-mono text-amber-300 focus:outline-none"
            />
            <span className="text-zinc-500">초</span>
          </div>

          <span className="text-[11px] font-mono text-zinc-400 bg-white/5 px-2 py-1 rounded-md border border-white/6">
            {formatMinSec(clampedStart)} ~ {formatMinSec(clampedEnd)} ({segmentLen.toFixed(1)}초)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isTrimmed && analysis.audioBuffer && onReanalyzeRange && (
            <button
              type="button"
              disabled={isAnalyzing}
              onClick={onReanalyzeRange}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 text-amber-200 border border-amber-400/35 font-medium transition disabled:opacity-50 cursor-pointer"
              title="선택한 구간만 별도로 음량 정규화·BPM·음높이를 정밀 재분석합니다"
            >
              <Sparkles className="w-3 h-3" />
              선택 구간 정밀 재분석
            </button>
          )}

          {isTrimmed && (
            <button
              type="button"
              onClick={onResetRange}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/6 hover:bg-white/12 text-zinc-300 border border-white/10 transition cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              전체 구간
            </button>
          )}

          {!isTrimmed && (
            <span className="text-[11px] text-zinc-500">
              파형 양끝 노란 손잡이를 드래그하거나 초를 입력해 원하는 구간만 악보로 만들 수
              있습니다.
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
