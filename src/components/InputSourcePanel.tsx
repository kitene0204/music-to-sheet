import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FileAudio, Mic, Square, Upload, Sparkles, Music2, Youtube, X } from 'lucide-react';
import { DEMO_SAMPLES, type SampleSpec } from '../engine/samples';
import { frequencyToMidiFloat, midiToNoteName, midiToSolfegeKo } from '../engine/musicTheory';
import { YouTubeInputPanel } from './YouTubeInputPanel';

interface InputSourcePanelProps {
  isAnalyzing: boolean;
  onFileSelected: (file: File) => void;
  onRecordedAudio: (buffer: AudioBuffer, title: string) => void;
  onYouTubeAudio: (buffer: AudioBuffer, title: string) => void;
  onSampleSelected: (sample: SampleSpec) => void;
  compact?: boolean;
}

/**
 * Lightweight live autocorrelation pitch monitor for visual feedback during mic recording.
 */
function quickPitchMonitor(buf: Float32Array, sampleRate: number): number | null {
  let rms = 0;
  for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / buf.length);
  if (rms < 0.015) return null;

  const minLag = Math.floor(sampleRate / 1200);
  const maxLag = Math.min(Math.floor(buf.length / 2), Math.ceil(sampleRate / 75));
  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag < maxLag; lag++) {
    let corr = 0;
    for (let i = 0; i < buf.length - lag; i += 2) {
      corr += buf[i] * buf[i + lag];
    }
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }
  if (bestLag <= 0) return null;
  return sampleRate / bestLag;
}

export const InputSourcePanel: React.FC<InputSourcePanelProps> = ({
  isAnalyzing,
  onFileSelected,
  onRecordedAudio,
  onYouTubeAudio,
  onSampleSelected,
  compact = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showYouTubeModal, setShowYouTubeModal] = useState(false);

  // Microphone recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [liveNoteLabel, setLiveNoteLabel] = useState<string>('--');
  const [micError, setMicError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);

  const cleanupMic = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    setIsRecording(false);
    setMicLevel(0);
    setLiveNoteLabel('--');
  }, []);

  useEffect(() => {
    return () => cleanupMic();
  }, [cleanupMic]);

  const startRecording = async () => {
    setMicError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      streamRef.current = stream;

      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);

      const timeBuf = new Float32Array(analyser.fftSize);
      const monitorLoop = () => {
        analyser.getFloatTimeDomainData(timeBuf);
        let sumSq = 0;
        for (let i = 0; i < timeBuf.length; i++) sumSq += timeBuf[i] * timeBuf[i];
        const rms = Math.sqrt(sumSq / timeBuf.length);
        setMicLevel(Math.min(1, rms * 5.5));

        const freq = quickPitchMonitor(timeBuf, ctx.sampleRate);
        if (freq && freq >= 75 && freq <= 1200) {
          const midi = Math.round(frequencyToMidiFloat(freq));
          setLiveNoteLabel(`${midiToNoteName(midi)} (${midiToSolfegeKo(midi)})`);
        } else {
          setLiveNoteLabel('--');
        }
        rafRef.current = requestAnimationFrame(monitorLoop);
      };
      rafRef.current = requestAnimationFrame(monitorLoop);

      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        cleanupMic();
        try {
          const arrBuf = await blob.arrayBuffer();
          const decodeCtx = new AudioContext();
          const decoded = await decodeCtx.decodeAudioData(arrBuf);
          void decodeCtx.close();
          const now = new Date();
          const stamp = `${now.getHours().toString().padStart(2, '0')}:${now
            .getMinutes()
            .toString()
            .padStart(2, '0')}`;
          onRecordedAudio(decoded, `마이크 녹음 (${stamp})`);
        } catch {
          setMicError('녹음된 오디오를 디코딩할 수 없습니다. 조금 더 길게 녹음해 보세요.');
        }
      };

      recorder.start();
      setRecordSec(0);
      setIsRecording(true);
      const started = Date.now();
      timerRef.current = window.setInterval(() => {
        setRecordSec((Date.now() - started) / 1000);
      }, 100);
    } catch {
      cleanupMic();
      setMicError('마이크 접근 권한이 필요합니다. 브라우저에서 마이크를 허용해 주세요.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupMic();
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onFileSelected(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onFileSelected(file);
      e.target.value = '';
    }
  };

  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.mid,.midi"
          onChange={handleFileChange}
          className="hidden"
        />
        <button
          type="button"
          disabled={isAnalyzing || isRecording}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/8 hover:bg-white/14 text-zinc-100 border border-white/10 transition disabled:opacity-50 cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5 text-amber-400" />
          다른 음악 열기
        </button>

        <button
          type="button"
          disabled={isAnalyzing || isRecording}
          onClick={() => setShowYouTubeModal(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-red-500/15 hover:bg-red-500/25 text-red-200 border border-red-500/30 transition disabled:opacity-50 cursor-pointer"
        >
          <Youtube className="w-3.5 h-3.5 text-red-400" />
          유튜브 링크
        </button>

        {!isRecording ? (
          <button
            type="button"
            disabled={isAnalyzing}
            onClick={startRecording}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-500/30 transition disabled:opacity-50 cursor-pointer"
          >
            <Mic className="w-3.5 h-3.5" />
            마이크 녹음
          </button>
        ) : (
          <button
            type="button"
            onClick={stopRecording}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-900/40 animate-pulse cursor-pointer"
          >
            <Square className="w-3 h-3 fill-current" />
            녹음 중 {recordSec.toFixed(1)}s · {liveNoteLabel} (클릭해 변환)
          </button>
        )}

        {micError && <span className="text-xs text-rose-400">{micError}</span>}

        {showYouTubeModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
            onClick={() => setShowYouTubeModal(false)}
          >
            <div
              className="w-full max-w-2xl rounded-2xl bg-[#181a22] border border-white/12 p-5 sm:p-6 shadow-2xl relative"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setShowYouTubeModal(false)}
                aria-label="닫기"
                className="absolute top-4 right-4 p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
              <YouTubeInputPanel
                isAnalyzing={isAnalyzing}
                onAudioReady={onYouTubeAudio}
                compactModalMode
                onDone={() => setShowYouTubeModal(false)}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* YouTube URL Input Card */}
      <YouTubeInputPanel isAnalyzing={isAnalyzing} onAudioReady={onYouTubeAudio} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Drop zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => !isAnalyzing && !isRecording && fileInputRef.current?.click()}
          className={`lg:col-span-7 relative rounded-2xl border-2 border-dashed p-7 sm:p-9 transition cursor-pointer flex flex-col items-center justify-center text-center ${
            isDragging
              ? 'border-amber-400 bg-amber-500/10'
              : 'border-white/15 bg-[#181a22] hover:border-amber-400/60 hover:bg-[#1c1f29]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.mid,.midi"
            onChange={handleFileChange}
            className="hidden"
          />
          <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center mb-4">
            <FileAudio className="w-7 h-7 text-amber-300" />
          </div>
          <h3 className="text-lg font-semibold text-zinc-100">
            음악 파일을 드래그하거나 선택하세요
          </h3>
          <p className="text-sm text-zinc-400 mt-1.5 max-w-md">
            MP3, WAV, M4A, OGG, FLAC 오디오 또는 MIDI(.mid) 파일을 업로드하면 자동으로 음높이와
            리듬을 분석해 오선 악보를 그려줍니다.
          </p>
          <div className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold text-sm transition shadow-lg shadow-amber-500/20">
            <Upload className="w-4 h-4" />
            파일 선택하기
          </div>
        </div>

        {/* Live Microphone Recording card */}
        <div className="lg:col-span-5 rounded-2xl bg-[#181a22] border border-white/10 p-7 flex flex-col items-center justify-center text-center">
          <div
            className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-4 border transition ${
              isRecording
                ? 'bg-rose-500/25 border-rose-400/60 shadow-[0_0_24px_rgba(244,63,94,0.35)]'
                : 'bg-rose-500/10 border-rose-500/25'
            }`}
          >
            <Mic className={`w-7 h-7 ${isRecording ? 'text-rose-300' : 'text-rose-400'}`} />
          </div>
          <h3 className="text-lg font-semibold text-zinc-100">직접 연주하거나 허밍하기</h3>
          <p className="text-sm text-zinc-400 mt-1.5">
            노래, 휘파람, 피아노·기타 소리를 마이크로 녹음하면 즉시 악보로 채보됩니다.
          </p>

          {isRecording ? (
            <div className="mt-5 w-full space-y-3">
              <div className="flex items-center justify-between text-xs px-3 py-2 rounded-lg bg-black/30 border border-white/10">
                <span className="text-rose-300 font-mono font-semibold">
                  ● REC {recordSec.toFixed(1)}s
                </span>
                <span className="text-amber-300 font-medium">감지 음: {liveNoteLabel}</span>
              </div>
              <div className="h-2 w-full rounded-full bg-zinc-800 overflow-hidden">
                <div
                  style={{ width: `${Math.max(4, micLevel * 100)}%` }}
                  className="h-full bg-gradient-to-r from-amber-400 to-rose-500 transition-all duration-75"
                />
              </div>
              <button
                type="button"
                onClick={stopRecording}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold text-sm transition cursor-pointer"
              >
                <Square className="w-4 h-4 fill-current" />
                녹음 완료 및 악보 변환
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={isAnalyzing}
              onClick={startRecording}
              className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-500/35 font-semibold text-sm transition disabled:opacity-50 cursor-pointer"
            >
              <Mic className="w-4 h-4" />
              마이크 녹음 시작
            </button>
          )}
          {micError && <p className="mt-3 text-xs text-rose-400">{micError}</p>}
        </div>
      </div>

      {/* Built-in Demo Audio Tracks */}
      <div className="rounded-2xl bg-[#181a22]/80 border border-white/10 p-5">
        <div className="flex items-center gap-2 mb-3.5">
          <Sparkles className="w-4 h-4 text-amber-400" />
          <span className="text-sm font-semibold text-zinc-200">
            샘플 음악으로 바로 체험해 보기
          </span>
          <span className="text-xs text-zinc-500">
            (실제 피아노 오디오를 합성한 뒤 음높이 분석 엔진으로 채보합니다)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {DEMO_SAMPLES.map((sample) => (
            <button
              key={sample.id}
              type="button"
              disabled={isAnalyzing || isRecording}
              onClick={() => onSampleSelected(sample)}
              className="group text-left p-3.5 rounded-xl bg-[#12141b] hover:bg-[#1e212c] border border-white/8 hover:border-amber-400/40 transition disabled:opacity-50 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-zinc-100 group-hover:text-amber-300 transition">
                  {sample.title}
                </span>
                <Music2 className="w-4 h-4 text-zinc-500 group-hover:text-amber-400 shrink-0 transition" />
              </div>
              <p className="text-xs text-zinc-400 mt-1">{sample.subtitle}</p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
