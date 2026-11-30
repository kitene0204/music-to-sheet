import React from 'react';
import { SlidersHorizontal, RotateCcw } from 'lucide-react';
import type {
  ClefMode,
  QuantizationGrid,
  TimeSignature,
  TranscriptionMode,
  TranscriptionSettings,
} from '../types/music';
import { KEY_SIGNATURES } from '../engine/musicTheory';
import type { NoteLabelMode } from './SheetMusicView';

interface ControlPanelProps {
  settings: TranscriptionSettings;
  detectedBpm: number;
  detectedKey: string;
  hasAudioBuffer: boolean;
  noteLabelMode: NoteLabelMode;
  onNoteLabelModeChange: (mode: NoteLabelMode) => void;
  onChange: (patch: Partial<TranscriptionSettings>, needsReanalyze?: boolean) => void;
  onReset: () => void;
}

export const ControlPanel: React.FC<ControlPanelProps> = ({
  settings,
  detectedBpm,
  detectedKey,
  hasAudioBuffer,
  noteLabelMode,
  onNoteLabelModeChange,
  onChange,
  onReset,
}) => {
  const effectiveBpm = settings.bpm === 'auto' ? detectedBpm : settings.bpm;

  return (
    <aside className="rounded-2xl bg-[#181a22] border border-white/10 p-4 sm:p-5 space-y-5">
      <div className="flex items-center justify-between border-b border-white/8 pb-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-amber-400" />
          <h3 className="text-sm font-semibold text-zinc-100">채보 &amp; 악보 설정</h3>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
          title="기본값으로 초기화"
        >
          <RotateCcw className="w-3 h-3" />
          초기화
        </button>
      </div>

      {/* Analysis mode (Audio DSP only) */}
      {hasAudioBuffer && (
        <div className="space-y-2">
          <label className="text-xs font-medium text-zinc-400">음높이 분석 모드</label>
          <div className="grid grid-cols-2 gap-1.5 bg-[#111318] p-1 rounded-xl border border-white/8">
            {(
              [
                { val: 'melody', label: '멜로디 (단선율)' },
                { val: 'polyphonic', label: '화음 (피아노)' },
              ] as Array<{ val: TranscriptionMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.val}
                type="button"
                onClick={() => onChange({ mode: opt.val }, true)}
                className={`py-1.5 px-2 rounded-lg text-xs font-medium transition cursor-pointer ${
                  settings.mode === opt.val
                    ? 'bg-amber-400 text-zinc-950 font-semibold shadow'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-zinc-500 leading-relaxed">
            {settings.mode === 'melody'
              ? '보컬·허밍·단선율 악기에 최적화된 YIN 고정밀 피치 엔진'
              : '동시에 울리는 여러 화음·반주를 검출하는 다성부 하모닉 엔진'}
          </p>
        </div>
      )}

      {/* Tempo BPM */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium text-zinc-400">템포 (BPM)</label>
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono font-semibold text-amber-300">
              {effectiveBpm} BPM
            </span>
            {settings.bpm !== 'auto' && (
              <button
                type="button"
                onClick={() => onChange({ bpm: 'auto' })}
                className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-zinc-300 hover:bg-white/20 cursor-pointer"
              >
                자동({detectedBpm})
              </button>
            )}
          </div>
        </div>
        <input
          type="range"
          min={50}
          max={200}
          step={1}
          value={effectiveBpm}
          onChange={(e) => onChange({ bpm: Number(e.target.value) })}
          className="w-full accent-amber-400 cursor-pointer"
        />
      </div>

      {/* Time Signature & Quantization */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-zinc-400">박자표</label>
          <select
            value={settings.timeSignature}
            onChange={(e) => onChange({ timeSignature: e.target.value as TimeSignature })}
            className="w-full rounded-lg bg-[#111318] border border-white/12 px-2.5 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400"
          >
            <option value="4/4">4/4 박자</option>
            <option value="3/4">3/4 박자</option>
            <option value="2/4">2/4 박자</option>
            <option value="6/8">6/8 박자</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-zinc-400">리듬 정밀도</label>
          <select
            value={settings.quantization}
            onChange={(e) =>
              onChange({ quantization: Number(e.target.value) as QuantizationGrid })
            }
            className="w-full rounded-lg bg-[#111318] border border-white/12 px-2.5 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400"
          >
            <option value={4}>4분음표 (단순)</option>
            <option value={8}>8분음표 (권장)</option>
            <option value={16}>16분음표 (정밀)</option>
          </select>
        </div>
      </div>

      {/* Key Signature */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-zinc-400">조표 (Key)</label>
        <select
          value={settings.keySignature}
          onChange={(e) => onChange({ keySignature: e.target.value })}
          className="w-full rounded-lg bg-[#111318] border border-white/12 px-2.5 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400"
        >
          <option value="auto">자동 감지 ({detectedKey})</option>
          {KEY_SIGNATURES.map((ks) => (
            <option key={ks.key} value={ks.key}>
              {ks.labelKo}
            </option>
          ))}
        </select>
      </div>

      {/* Clef Mode */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-zinc-400">보표 / 음자리표</label>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { val: 'auto', label: '자동' },
              { val: 'treble', label: '높은음자리' },
              { val: 'bass', label: '낮은음자리' },
              { val: 'grand', label: '피아노 양손' },
            ] as Array<{ val: ClefMode; label: string }>
          ).map((opt) => (
            <button
              key={opt.val}
              type="button"
              onClick={() => onChange({ clefMode: opt.val })}
              className={`py-1.5 px-2 rounded-lg text-xs border transition cursor-pointer ${
                settings.clefMode === opt.val
                  ? 'bg-amber-400/15 border-amber-400/60 text-amber-200 font-semibold'
                  : 'bg-[#111318] border-white/8 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Note Labels */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-zinc-400">음표 라벨 표시</label>
        <div className="grid grid-cols-3 gap-1.5 bg-[#111318] p-1 rounded-xl border border-white/8">
          {(
            [
              { val: 'none', label: '끄기' },
              { val: 'pitch', label: 'C4' },
              { val: 'solfege', label: '도레미' },
            ] as Array<{ val: NoteLabelMode; label: string }>
          ).map((opt) => (
            <button
              key={opt.val}
              type="button"
              onClick={() => onNoteLabelModeChange(opt.val)}
              className={`py-1 rounded-lg text-xs transition cursor-pointer ${
                noteLabelMode === opt.val
                  ? 'bg-white/15 text-white font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Transpose */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium text-zinc-400">조옮김 (반음)</label>
          <span className="text-xs font-mono text-zinc-200">
            {settings.transpose > 0 ? `+${settings.transpose}` : settings.transpose}
          </span>
        </div>
        <input
          type="range"
          min={-12}
          max={12}
          step={1}
          value={settings.transpose}
          onChange={(e) => onChange({ transpose: Number(e.target.value) })}
          className="w-full accent-amber-400 cursor-pointer"
        />
      </div>

      {/* Sensitivity & Min Note Duration (Audio DSP) */}
      {hasAudioBuffer && (
        <div className="space-y-3 pt-2 border-t border-white/8">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-zinc-400">음 검출 민감도</label>
              <span className="text-xs font-mono text-zinc-300">
                {Math.round(settings.sensitivity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.15}
              max={0.9}
              step={0.05}
              value={settings.sensitivity}
              onChange={(e) => onChange({ sensitivity: Number(e.target.value) }, true)}
              className="w-full accent-amber-400 cursor-pointer"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-zinc-400">최소 음표 길이</label>
              <span className="text-xs font-mono text-zinc-300">{settings.minNoteMs} ms</span>
            </div>
            <input
              type="range"
              min={45}
              max={180}
              step={15}
              value={settings.minNoteMs}
              onChange={(e) => onChange({ minNoteMs: Number(e.target.value) }, true)}
              className="w-full accent-amber-400 cursor-pointer"
            />
          </div>
        </div>
      )}
    </aside>
  );
};
