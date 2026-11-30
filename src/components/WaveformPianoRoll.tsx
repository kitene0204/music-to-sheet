import React from 'react';
import type { AnalysisResult } from '../types/music';
import { midiToNoteName } from '../engine/musicTheory';

interface WaveformPianoRollProps {
  analysis: AnalysisResult;
  currentTimeSec: number;
  totalDurationSec: number;
  transpose: number;
  onSeek: (sec: number) => void;
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export const WaveformPianoRoll: React.FC<WaveformPianoRollProps> = ({
  analysis,
  currentTimeSec,
  totalDurationSec,
  transpose,
  onSeek,
}) => {
  const duration = Math.max(0.5, totalDurationSec, analysis.durationSec);
  const progressPct = Math.max(0, Math.min(100, (currentTimeSec / duration) * 100));

  const notes = analysis.notes;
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

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(ratio * duration);
  };

  return (
    <div className="rounded-xl bg-[#191b22] border border-white/10 p-3.5 sm:p-4">
      <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
        <div className="flex items-center gap-2">
          <span className="inline-block w-2 h-2 rounded-full bg-amber-400" />
          <span className="font-medium text-zinc-200">파형 &amp; 검출된 음높이 맵</span>
          <span className="text-zinc-500 hidden sm:inline">
            ({midiToNoteName(minMidi)} ~ {midiToNoteName(maxMidi)} · 검출 {notes.length}개)
          </span>
        </div>
        <div className="font-mono text-[11px] text-zinc-400">
          {formatSec(currentTimeSec)} / {formatSec(duration)}
        </div>
      </div>

      <div
        onClick={handleClick}
        role="slider"
        aria-label="재생 위치 탐색"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(currentTimeSec)}
        tabIndex={0}
        className="relative h-24 w-full rounded-lg bg-[#111318] border border-white/5 overflow-hidden cursor-pointer select-none group"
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
                fill="rgba(148, 163, 184, 0.22)"
              />
            );
          })}
        </svg>

        {/* Detected notes piano-roll bars */}
        <div className="absolute inset-0 pointer-events-none">
          {notes.map((n) => {
            const leftPct = (n.startSec / duration) * 100;
            const widthPct = Math.max(0.45, ((n.endSec - n.startSec) / duration) * 100);
            const m = n.midi + transpose;
            const topPct = 100 - ((m - minMidi) / midiSpan) * 86 - 10;
            const isActive =
              currentTimeSec >= n.startSec - 0.04 && currentTimeSec <= n.endSec + 0.04;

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
                    : 'bg-amber-500/80'
                }`}
              />
            );
          })}
        </div>

        {/* Playhead cursor */}
        <div
          style={{ left: `${progressPct}%` }}
          className="absolute top-0 bottom-0 w-0.5 bg-amber-300 shadow-[0_0_10px_rgba(251,191,36,0.85)] pointer-events-none"
        />
      </div>
    </div>
  );
};
