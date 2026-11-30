import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileCode2,
  FileMusic,
  Loader2,
  Music,
  Pause,
  Play,
  Printer,
  Square,
  Volume2,
  AudioLines,
  Home,
} from 'lucide-react';
import type { AnalysisResult, ScoreNote, TranscriptionSettings } from './types/music';
import { transcribeAudioBuffer } from './engine/audioTranscription';
import { sliceAudioBuffer } from './engine/audioUtils';
import { parseMidiFile } from './engine/midiParser';
import { buildEngravedScore, type TimeRange } from './engine/quantizer';
import { DEMO_SAMPLES, synthesizeSampleAudioBuffer, type SampleSpec } from './engine/samples';
import {
  exportToMidiBytes,
  exportToMusicXml,
  triggerFileDownload,
} from './engine/exporters';
import { MusicPlaybackEngine, type PlaybackSource } from './engine/playback';
import { SheetMusicView, type NoteLabelMode } from './components/SheetMusicView';
import { WaveformPianoRoll } from './components/WaveformPianoRoll';
import { InputSourcePanel } from './components/InputSourcePanel';
import { ControlPanel } from './components/ControlPanel';

const DEFAULT_SETTINGS: TranscriptionSettings = {
  mode: 'melody',
  bpm: 'auto',
  timeSignature: '4/4',
  keySignature: 'auto',
  clefMode: 'auto',
  quantization: 8,
  sensitivity: 0.6,
  minNoteMs: 75,
  transpose: 0,
};

export default function App() {
  const [settings, setSettings] = useState<TranscriptionSettings>(DEFAULT_SETTINGS);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [range, setRange] = useState<TimeRange>({ startSec: 0, endSec: 0 });
  const [customTitle, setCustomTitle] = useState<string>('');
  const [noteLabelMode, setNoteLabelMode] = useState<NoteLabelMode>('none');

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSource, setPlaybackSource] = useState<PlaybackSource>('score');
  const [currentTimeSec, setCurrentTimeSec] = useState(0);

  const playbackRef = useRef<MusicPlaybackEngine | null>(null);
  const svgContainerRef = useRef<HTMLDivElement | null>(null);
  const reanalyzeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const engine = new MusicPlaybackEngine();
    playbackRef.current = engine;
    return () => {
      engine.dispose();
      playbackRef.current = null;
    };
  }, []);

  const stopPlayback = useCallback(() => {
    playbackRef.current?.stop();
    setIsPlaying(false);
    setCurrentTimeSec(0);
  }, []);

  // Build engraved score whenever analysis, range, or engraving settings change
  const engravedScore = useMemo(() => {
    if (!analysis) return null;
    const isTrimmed =
      range.endSec > range.startSec &&
      (range.startSec > 0.05 || range.endSec < analysis.durationSec - 0.15);
    const score = buildEngravedScore(analysis, settings, isTrimmed ? range : undefined);
    if (customTitle.trim()) {
      score.title = customTitle.trim();
    }
    return score;
  }, [analysis, settings, range, customTitle]);

  const runAudioTranscription = useCallback(
    (
      buffer: AudioBuffer,
      title: string,
      sourceType: AnalysisResult['sourceType'],
      targetSettings: TranscriptionSettings,
      preserveRange?: TimeRange
    ) => {
      stopPlayback();
      setIsAnalyzing(true);
      setErrorMsg(null);
      setStatusMessage(`"${title}" 오디오 음높이 및 리듬을 분석하는 중...`);

      // Yield a frame so spinner renders smoothly before DSP compute
      window.setTimeout(() => {
        try {
          const result = transcribeAudioBuffer(buffer, title, sourceType, targetSettings);
          setAnalysis(result);
          setRange(
            preserveRange
              ? {
                  startSec: Math.max(0, Math.min(result.durationSec - 1, preserveRange.startSec)),
                  endSec: Math.min(
                    result.durationSec,
                    Math.max(preserveRange.startSec + 1, preserveRange.endSec)
                  ),
                }
              : { startSec: 0, endSec: result.durationSec }
          );
          setCustomTitle(result.title);
          setPlaybackSource('score');
          setStatusMessage(null);
        } catch (err) {
          console.error(err);
          setErrorMsg(
            err instanceof Error ? err.message : '오디오 분석 중 오류가 발생했습니다.'
          );
        } finally {
          setIsAnalyzing(false);
        }
      }, 35);
    },
    [stopPlayback]
  );

  const handleFileSelected = useCallback(
    async (file: File) => {
      stopPlayback();
      setErrorMsg(null);
      setIsAnalyzing(true);
      setStatusMessage(`"${file.name}" 파일을 불러오는 중...`);

      try {
        const arrayBuffer = await file.arrayBuffer();
        const isMidi = /\.(mid|midi)$/i.test(file.name);

        if (isMidi) {
          const midiResult = parseMidiFile(arrayBuffer, file.name);
          setAnalysis(midiResult);
          setRange({ startSec: 0, endSec: midiResult.durationSec });
          setCustomTitle(midiResult.title);
          setSettings((prev) => ({
            ...prev,
            bpm: 'auto',
            keySignature: 'auto',
            clefMode: 'auto',
            transpose: 0,
          }));
          setPlaybackSource('score');
          setIsAnalyzing(false);
          setStatusMessage(null);
          return;
        }

        // Decode audio file via Web Audio API
        const audioCtx = new AudioContext();
        let decoded: AudioBuffer;
        try {
          decoded = await audioCtx.decodeAudioData(arrayBuffer);
        } finally {
          void audioCtx.close();
        }

        const cleanTitle = file.name.replace(/\.[^.]+$/, '');
        const nextSettings: TranscriptionSettings = {
          ...settings,
          bpm: 'auto',
          keySignature: 'auto',
          transpose: 0,
        };
        setSettings(nextSettings);
        runAudioTranscription(decoded, cleanTitle, 'audio', nextSettings);
      } catch (err) {
        console.error(err);
        setIsAnalyzing(false);
        setStatusMessage(null);
        setErrorMsg(
          '오디오 또는 MIDI 파일을 읽을 수 없습니다. 지원 형식(MP3, WAV, M4A, OGG, FLAC, MID)인지 확인해 주세요.'
        );
      }
    },
    [runAudioTranscription, settings, stopPlayback]
  );

  const handleRecordedAudio = useCallback(
    (buffer: AudioBuffer, title: string) => {
      const nextSettings: TranscriptionSettings = {
        ...DEFAULT_SETTINGS,
        mode: 'melody',
        sensitivity: 0.65,
      };
      setSettings(nextSettings);
      runAudioTranscription(buffer, title, 'mic', nextSettings);
    },
    [runAudioTranscription]
  );

  const handleYouTubeAudio = useCallback(
    (buffer: AudioBuffer, title: string) => {
      const nextSettings: TranscriptionSettings = {
        ...DEFAULT_SETTINGS,
        mode: 'melody',
        bpm: 'auto',
        keySignature: 'auto',
        clefMode: 'auto',
        sensitivity: 0.6,
      };
      setSettings(nextSettings);
      runAudioTranscription(buffer, title, 'audio', nextSettings);
    },
    [runAudioTranscription]
  );

  const handleSampleSelected = useCallback(
    (sample: SampleSpec) => {
      stopPlayback();
      setIsAnalyzing(true);
      setErrorMsg(null);
      setStatusMessage(`"${sample.title}" 샘플 오디오 합성 및 악보 채보 중...`);

      window.setTimeout(() => {
        try {
          const buffer = synthesizeSampleAudioBuffer(sample);
          const nextSettings: TranscriptionSettings = {
            ...DEFAULT_SETTINGS,
            mode: sample.recommendedMode,
            bpm: sample.bpm,
            timeSignature: sample.timeSignature,
            keySignature: sample.keySignature,
            clefMode: sample.recommendedClef,
            quantization: 8,
            sensitivity: 0.6,
            minNoteMs: 70,
          };
          setSettings(nextSettings);
          const result = transcribeAudioBuffer(buffer, sample.title, 'sample', nextSettings);
          setAnalysis(result);
          setRange({ startSec: 0, endSec: result.durationSec });
          setCustomTitle(sample.title);
          setPlaybackSource('score');
        } catch (err) {
          console.error(err);
          setErrorMsg('샘플 생성 중 오류가 발생했습니다.');
        } finally {
          setIsAnalyzing(false);
          setStatusMessage(null);
        }
      }, 35);
    },
    [stopPlayback]
  );

  const handleSettingsChange = useCallback(
    (patch: Partial<TranscriptionSettings>, needsReanalyze = false) => {
      stopPlayback();
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        if (needsReanalyze && analysis?.audioBuffer) {
          if (reanalyzeTimerRef.current !== null) {
            window.clearTimeout(reanalyzeTimerRef.current);
          }
          const buf = analysis.audioBuffer;
          const title = customTitle || analysis.title;
          const sourceType = analysis.sourceType;
          reanalyzeTimerRef.current = window.setTimeout(() => {
            runAudioTranscription(buf, title, sourceType, next, range);
          }, 180);
        }
        return next;
      });
    },
    [analysis, customTitle, range, runAudioTranscription, stopPlayback]
  );

  const handleRangeChange = useCallback(
    (startSec: number, endSec: number) => {
      stopPlayback();
      setRange({ startSec, endSec });
    },
    [stopPlayback]
  );

  const handleResetRange = useCallback(() => {
    if (!analysis) return;
    stopPlayback();
    setRange({ startSec: 0, endSec: analysis.durationSec });
  }, [analysis, stopPlayback]);

  const handleReanalyzeRange = useCallback(() => {
    if (!analysis?.audioBuffer) return;
    const { startSec, endSec } = range;
    if (endSec - startSec < 0.8) return;

    stopPlayback();
    setIsAnalyzing(true);
    setErrorMsg(null);
    setStatusMessage(
      `선택 구간(${startSec.toFixed(1)}초 ~ ${endSec.toFixed(1)}초)을 정밀 재분석하는 중...`
    );

    window.setTimeout(() => {
      try {
        const slicedBuf = sliceAudioBuffer(analysis.audioBuffer!, startSec, endSec - startSec);
        const segResult = transcribeAudioBuffer(
          slicedBuf,
          analysis.title,
          analysis.sourceType,
          settings
        );

        // Shift segment notes back to absolute song timestamps and merge cleanly
        const shiftedSegmentNotes = segResult.notes.map((n, idx) => ({
          ...n,
          id: `seg-${Math.round(startSec * 10)}-${idx}`,
          startSec: n.startSec + startSec,
          endSec: Math.min(endSec, n.endSec + startSec),
        }));

        const outsideNotes = analysis.notes.filter(
          (n) => n.endSec <= startSec + 0.02 || n.startSec >= endSec - 0.02
        );
        const mergedNotes = [...outsideNotes, ...shiftedSegmentNotes].sort(
          (a, b) => a.startSec - b.startSec || a.midi - b.midi
        );

        setAnalysis((prev) =>
          prev
            ? {
                ...prev,
                detectedBpm: segResult.detectedBpm,
                detectedKey: segResult.detectedKey,
                notes: mergedNotes,
              }
            : prev
        );
      } catch (err) {
        console.error(err);
        setErrorMsg('선택 구간 재분석 중 오류가 발생했습니다.');
      } finally {
        setIsAnalyzing(false);
        setStatusMessage(null);
      }
    }, 35);
  }, [analysis, range, settings, stopPlayback]);

  const handleResetSettings = useCallback(() => {
    stopPlayback();
    setSettings(DEFAULT_SETTINGS);
    setNoteLabelMode('none');
    if (analysis?.audioBuffer) {
      runAudioTranscription(
        analysis.audioBuffer,
        customTitle || analysis.title,
        analysis.sourceType,
        DEFAULT_SETTINGS
      );
    }
  }, [analysis, customTitle, runAudioTranscription, stopPlayback]);

  const startPlaybackFrom = useCallback(
    (startSec: number, sourceOverride?: PlaybackSource) => {
      const engine = playbackRef.current;
      if (!engine || !engravedScore) return;

      const src = sourceOverride ?? playbackSource;
      const onProgress = (sec: number, playing: boolean) => {
        setCurrentTimeSec(sec);
        setIsPlaying(playing);
      };

      if (src === 'original' && analysis?.audioBuffer) {
        engine.playAudioBuffer(
          analysis.audioBuffer,
          startSec,
          onProgress,
          range.startSec,
          range.endSec
        );
      } else {
        engine.playScore(engravedScore, startSec, onProgress);
      }
      setIsPlaying(true);
    },
    [analysis, engravedScore, playbackSource, range]
  );

  const handleTogglePlay = useCallback(() => {
    if (isPlaying) {
      playbackRef.current?.stop();
      setIsPlaying(false);
    } else {
      const resumeAt =
        engravedScore && currentTimeSec >= engravedScore.totalDurationSec - 0.1
          ? 0
          : currentTimeSec;
      startPlaybackFrom(resumeAt);
    }
  }, [currentTimeSec, engravedScore, isPlaying, startPlaybackFrom]);

  const handleSeek = useCallback(
    (sec: number) => {
      setCurrentTimeSec(sec);
      if (isPlaying) {
        startPlaybackFrom(sec);
      }
    },
    [isPlaying, startPlaybackFrom]
  );

  const handleSwitchPlaybackSource = useCallback(
    (src: PlaybackSource) => {
      setPlaybackSource(src);
      if (isPlaying) {
        startPlaybackFrom(currentTimeSec, src);
      }
    },
    [currentTimeSec, isPlaying, startPlaybackFrom]
  );

  const handleNoteClick = useCallback((note: ScoreNote) => {
    if (note.isRest || note.pitches.length === 0) return;
    playbackRef.current?.previewNotes(note.pitches, 0.55);
  }, []);

  // Export handlers
  const handleExportSvg = () => {
    const svg = svgContainerRef.current?.querySelector('svg');
    if (!svg || !engravedScore) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('style', 'background:#fbf8f1;');
    const serializer = new XMLSerializer();
    const raw = serializer.serializeToString(clone);
    const blob = new Blob([raw], { type: 'image/svg+xml;charset=utf-8' });
    triggerFileDownload(blob, `${engravedScore.title || 'sheet-music'}.svg`);
  };

  const handleExportMusicXml = () => {
    if (!engravedScore) return;
    const xml = exportToMusicXml(engravedScore);
    const blob = new Blob([xml], { type: 'application/vnd.recordare.musicxml+xml;charset=utf-8' });
    triggerFileDownload(blob, `${engravedScore.title || 'sheet-music'}.musicxml`);
  };

  const handleExportMidi = () => {
    if (!engravedScore) return;
    const bytes = exportToMidiBytes(engravedScore);
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'audio/midi' });
    triggerFileDownload(blob, `${engravedScore.title || 'sheet-music'}.mid`);
  };

  const handlePrintPdf = () => {
    window.print();
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#111318] text-[#f2efe9]">
      {/* Top Studio Header */}
      <header className="no-print sticky top-0 z-30 backdrop-blur-xl bg-[#111318]/85 border-b border-white/8">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                stopPlayback();
                setAnalysis(null);
                setErrorMsg(null);
              }}
              className="flex items-center gap-2.5 text-left group cursor-pointer"
            >
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-300 to-amber-500 text-zinc-950 flex items-center justify-center shadow-lg shadow-amber-500/20">
                <Music className="w-5 h-5 stroke-[2.4]" />
              </div>
              <div>
                <div className="flex items-baseline gap-2">
                  <span className="font-display text-xl tracking-wide text-white leading-none">
                    ScoreCraft
                  </span>
                  <span className="text-[11px] font-medium text-amber-300/90 hidden sm:inline">
                    음악 → 악보 자동 채보
                  </span>
                </div>
              </div>
            </button>
          </div>

          {analysis && (
            <div className="flex items-center gap-2">
              <InputSourcePanel
                isAnalyzing={isAnalyzing}
                onFileSelected={handleFileSelected}
                onRecordedAudio={handleRecordedAudio}
                onYouTubeAudio={handleYouTubeAudio}
                onSampleSelected={handleSampleSelected}
                compact
              />
              <button
                type="button"
                onClick={() => {
                  stopPlayback();
                  setAnalysis(null);
                }}
                className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-zinc-100 hover:bg-white/8 transition cursor-pointer"
              >
                <Home className="w-3.5 h-3.5" />
                처음으로
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {/* Global Status / Error Banner */}
        {isAnalyzing && (
          <div className="no-print mb-6 rounded-xl bg-amber-500/12 border border-amber-400/30 px-4 py-3 flex items-center gap-3 text-sm text-amber-200">
            <Loader2 className="w-4 h-4 animate-spin text-amber-400 shrink-0" />
            <span>{statusMessage ?? '음악을 분석하여 악보로 변환하는 중입니다...'}</span>
          </div>
        )}

        {errorMsg && (
          <div className="no-print mb-6 rounded-xl bg-rose-500/12 border border-rose-400/35 px-4 py-3 text-sm text-rose-200 flex items-center justify-between gap-4">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-xs text-rose-300 hover:text-white underline cursor-pointer"
            >
              닫기
            </button>
          </div>
        )}

        {!analysis || !engravedScore ? (
          /* Landing / Upload Workspace */
          <div className="max-w-5xl mx-auto space-y-8 pt-2 sm:pt-6">
            <div className="text-center space-y-3 max-w-2xl mx-auto">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/10 border border-amber-400/25 text-amber-300 text-xs font-medium">
                <AudioLines className="w-3.5 h-3.5" />
                브라우저 실시간 DSP 음높이 분석 · VexFlow 오선 악보 엔진
              </div>
              <h1 className="font-serif-kr text-3xl sm:text-5xl font-bold tracking-tight text-white leading-tight">
                음악을 들려주면,
                <br />
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-amber-400 to-orange-300">
                  바로 악보를 그려드립니다
                </span>
              </h1>
              <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
                유튜브 링크를 붙여넣거나 MP3·WAV·MIDI 파일을 올리고 마이크로 직접 연주·허밍하세요.
                음높이, 템포, 조표, 리듬을 자동으로 분석해 오선 악보로 만들고 피아노로 다시 들으며
                PDF·MusicXML·MIDI로 저장할 수 있습니다.
              </p>
            </div>

            <InputSourcePanel
              isAnalyzing={isAnalyzing}
              onFileSelected={handleFileSelected}
              onRecordedAudio={handleRecordedAudio}
              onYouTubeAudio={handleYouTubeAudio}
              onSampleSelected={handleSampleSelected}
            />

            {/* Feature highlights */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              {[
                {
                  title: '단선율 & 다성부 채보',
                  desc: 'YIN 고정밀 피치 알고리즘으로 보컬·악기 멜로디를 정교하게 추출하고, 화음 모드로 피아노 반주까지 분석합니다.',
                },
                {
                  title: '실시간 편집 & A/B 비교 재생',
                  desc: 'BPM·박자·조표·음자리표·조옮김을 바꾸면 악보가 즉시 재구성되며, 원본 오디오와 채보 악보를 번갈아 들어볼 수 있습니다.',
                },
                {
                  title: '표준 악보 포맷 내보내기',
                  desc: '인쇄용 PDF, 벡터 SVG, MuseScore/Finale 호환 MusicXML, 그리고 MIDI 파일까지 원클릭으로 다운로드하세요.',
                },
              ].map((feat) => (
                <div
                  key={feat.title}
                  className="rounded-xl bg-[#161820] border border-white/8 p-4 space-y-1.5"
                >
                  <h3 className="text-sm font-semibold text-zinc-100">{feat.title}</h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">{feat.desc}</p>
                </div>
              ))}
            </div>
          </div>
        ) : (
          /* Active Transcription Studio */
          <div className="space-y-5">
            {/* Transport & Export Bar */}
            <div className="no-print rounded-2xl bg-[#181a22] border border-white/10 p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
              {/* Left: Playback controls */}
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold text-sm shadow-lg shadow-amber-500/20 transition cursor-pointer"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="w-4 h-4 fill-current" />
                      일시정지
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-current" />
                      재생
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={stopPlayback}
                  className="p-2 rounded-xl bg-white/6 hover:bg-white/12 text-zinc-300 border border-white/10 transition cursor-pointer"
                  title="정지 및 처음으로"
                >
                  <Square className="w-4 h-4 fill-current" />
                </button>

                {/* Playback source toggle: Sheet Piano vs Original Audio */}
                {analysis.audioBuffer && (
                  <div className="inline-flex items-center bg-[#111318] p-1 rounded-xl border border-white/10">
                    <button
                      type="button"
                      onClick={() => handleSwitchPlaybackSource('score')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition cursor-pointer ${
                        playbackSource === 'score'
                          ? 'bg-white/14 text-amber-200'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      악보 피아노
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchPlaybackSource('original')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition cursor-pointer ${
                        playbackSource === 'original'
                          ? 'bg-white/14 text-amber-200'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <AudioLines className="w-3.5 h-3.5" />
                      원본 오디오
                    </button>
                  </div>
                )}

                {/* Editable title input */}
                <input
                  type="text"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="악보 제목 입력"
                  aria-label="악보 제목"
                  className="hidden xl:block ml-2 w-56 rounded-lg bg-[#111318] border border-white/10 px-3 py-1.5 text-xs text-zinc-100 focus:outline-none focus:border-amber-400"
                />
              </div>

              {/* Right: Export Actions */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrintPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/8 hover:bg-white/15 text-zinc-100 border border-white/10 transition cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-amber-300" />
                  PDF / 인쇄
                </button>
                <button
                  type="button"
                  onClick={handleExportSvg}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/8 hover:bg-white/15 text-zinc-100 border border-white/10 transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-300" />
                  SVG
                </button>
                <button
                  type="button"
                  onClick={handleExportMusicXml}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/8 hover:bg-white/15 text-zinc-100 border border-white/10 transition cursor-pointer"
                >
                  <FileCode2 className="w-3.5 h-3.5 text-sky-300" />
                  MusicXML
                </button>
                <button
                  type="button"
                  onClick={handleExportMidi}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/8 hover:bg-white/15 text-zinc-100 border border-white/10 transition cursor-pointer"
                >
                  <FileMusic className="w-3.5 h-3.5 text-violet-300" />
                  MIDI
                </button>
              </div>
            </div>

            {/* Waveform & Pitch Roll with Segment Range Selector */}
            <div className="no-print">
              <WaveformPianoRoll
                analysis={analysis}
                currentTimeSec={currentTimeSec}
                totalDurationSec={engravedScore.totalDurationSec}
                transpose={settings.transpose}
                rangeStartSec={range.startSec}
                rangeEndSec={range.endSec}
                isAnalyzing={isAnalyzing}
                onRangeChange={handleRangeChange}
                onResetRange={handleResetRange}
                onReanalyzeRange={handleReanalyzeRange}
                onSeek={handleSeek}
              />
            </div>

            {/* Main Studio Grid: Sheet Music + Settings Sidebar */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-9 space-y-4">
                <SheetMusicView
                  score={engravedScore}
                  currentTimeSec={currentTimeSec}
                  isPlaying={isPlaying}
                  noteLabelMode={noteLabelMode}
                  onNoteClick={handleNoteClick}
                  svgContainerRef={svgContainerRef}
                />

                {/* Quick sample switcher */}
                <div className="no-print flex flex-wrap items-center gap-2 pt-1 text-xs text-zinc-400">
                  <span className="text-zinc-500">다른 샘플 체험:</span>
                  {DEMO_SAMPLES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      disabled={isAnalyzing}
                      onClick={() => handleSampleSelected(s)}
                      className={`px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                        analysis.title === s.title
                          ? 'bg-amber-400/15 border-amber-400/40 text-amber-200'
                          : 'bg-[#181a22] border-white/8 text-zinc-300 hover:border-white/25'
                      }`}
                    >
                      {s.title.split(' (')[0]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="no-print lg:col-span-3 lg:sticky lg:top-20">
                <ControlPanel
                  settings={settings}
                  detectedBpm={analysis.detectedBpm}
                  detectedKey={analysis.detectedKey}
                  hasAudioBuffer={Boolean(analysis.audioBuffer)}
                  noteLabelMode={noteLabelMode}
                  onNoteLabelModeChange={setNoteLabelMode}
                  onChange={handleSettingsChange}
                  onReset={handleResetSettings}
                />
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
