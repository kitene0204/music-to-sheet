import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Youtube,
  Loader2,
  Radio,
  Square,
  AlertCircle,
  Clock,
  Sparkles,
} from 'lucide-react';
import { parseYouTubeUrlClient, sliceAudioBuffer } from '../engine/audioUtils';

interface YouTubeInputPanelProps {
  isAnalyzing: boolean;
  onAudioReady: (buffer: AudioBuffer, title: string) => void;
  compactModalMode?: boolean;
  onDone?: () => void;
}

type ClipPreset = '45' | '90' | 'full';

export const YouTubeInputPanel: React.FC<YouTubeInputPanelProps> = ({
  isAnalyzing,
  onAudioReady,
  compactModalMode = false,
  onDone,
}) => {
  const [urlInput, setUrlInput] = useState('');
  const [clipPreset, setClipPreset] = useState<ClipPreset>('45');
  const [startSecInput, setStartSecInput] = useState('0');
  const [endSecInput, setEndSecInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showTabCaptureFallback, setShowTabCaptureFallback] = useState(false);
  const [fallbackTitle, setFallbackTitle] = useState<string>('');

  // Tab audio capture state (browser-side fallback when YouTube blocks server IP)
  const [isCapturing, setIsCapturing] = useState(false);
  const [captureSec, setCaptureSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const parsed = parseYouTubeUrlClient(urlInput);

  // Auto-sync startSec if pasted YouTube URL contains ?t=XX
  useEffect(() => {
    if (parsed.startSec > 0) {
      setStartSecInput(String(parsed.startSec));
    }
  }, [parsed.startSec]);

  const cleanupCapture = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setIsCapturing(false);
  }, []);

  useEffect(() => {
    return () => cleanupCapture();
  }, [cleanupCapture]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim() || isLoading || isAnalyzing) return;

    if (!parsed.videoId) {
      setErrorMsg('올바른 유튜브 링크를 입력해 주세요. (예: https://youtu.be/... 또는 youtube.com/watch?v=...)');
      return;
    }

    setErrorMsg(null);
    setShowTabCaptureFallback(false);
    setIsLoading(true);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 10000);

    try {
      const response = await fetch(
        `/api/youtube-audio?url=${encodeURIComponent(urlInput.trim())}`,
        { signal: controller.signal }
      );
      window.clearTimeout(timeoutId);

      if (!response.ok) {
        let errData: { code?: string; error?: string; title?: string } = {};
        try {
          errData = await response.json();
        } catch {
          // ignore non-json error
        }
        setErrorMsg(
          errData.error ?? `유튜브 오디오를 불러오지 못했습니다. (HTTP ${response.status})`
        );
        if (errData.code === 'YOUTUBE_BLOCKED' || errData.code === 'TOO_LONG') {
          setFallbackTitle(errData.title || `YouTube (${parsed.videoId})`);
          setShowTabCaptureFallback(true);
        }
        setIsLoading(false);
        return;
      }

      const titleHeader = response.headers.get('X-Video-Title');
      const title = titleHeader ? decodeURIComponent(titleHeader) : `YouTube (${parsed.videoId})`;

      const arrayBuffer = await response.arrayBuffer();
      const audioCtx = new AudioContext();
      let decoded: AudioBuffer;
      try {
        decoded = await audioCtx.decodeAudioData(arrayBuffer);
      } finally {
        void audioCtx.close();
      }

      const startSec = Math.max(0, Number(startSecInput) || 0);
      const parsedEnd = endSecInput.trim() !== '' ? Number(endSecInput) : NaN;
      const maxDur =
        Number.isFinite(parsedEnd) && parsedEnd > startSec
          ? parsedEnd - startSec
          : clipPreset === 'full'
            ? null
            : Number(clipPreset);
      const finalBuffer = sliceAudioBuffer(decoded, startSec, maxDur);

      setIsLoading(false);
      onAudioReady(finalBuffer, title);
      onDone?.();
    } catch (err) {
      window.clearTimeout(timeoutId);
      console.error('YouTube fetch error:', err);
      setIsLoading(false);
      const isTimeout = err instanceof DOMException && err.name === 'AbortError';
      setErrorMsg(
        isTimeout
          ? '유튜브 응답이 지연되어 중단되었습니다. 아래 내장 플레이어의 탭 오디오 캡처를 사용하면 기다리지 않고 바로 채보할 수 있습니다.'
          : '유튜브 오디오를 가져오는 중 오류가 발생했습니다. 아래 내장 플레이어의 탭 오디오 캡처를 사용해 보세요.'
      );
      setFallbackTitle(`YouTube (${parsed.videoId})`);
      setShowTabCaptureFallback(true);
    }
  };

  const startTabCapture = async () => {
    setErrorMsg(null);
    try {
      const displayMediaOptions = {
        video: true,
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        preferCurrentTab: true,
      } as DisplayMediaStreamOptions & { preferCurrentTab?: boolean };

      const stream = await navigator.mediaDevices.getDisplayMedia(displayMediaOptions);
      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        stream.getTracks().forEach((t) => t.stop());
        setErrorMsg(
          '오디오 트랙이 공유되지 않았습니다. 브라우저 팝업에서 "탭 오디오도 공유" 체크박스를 켜고 다시 시도해 주세요.'
        );
        return;
      }

      streamRef.current = stream;
      const audioOnlyStream = new MediaStream(audioTracks);
      chunksRef.current = [];

      const recorder = new MediaRecorder(audioOnlyStream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        cleanupCapture();
        try {
          const buf = await blob.arrayBuffer();
          const ctx = new AudioContext();
          const decoded = await ctx.decodeAudioData(buf);
          void ctx.close();
          onAudioReady(decoded, fallbackTitle || `YouTube (${parsed.videoId ?? '캡처'})`);
          onDone?.();
        } catch {
          setErrorMsg('캡처된 오디오를 디코딩하지 못했습니다. 최소 2초 이상 재생 후 완료해 주세요.');
        }
      };

      // Stop gracefully if user clicks browser's built-in "Stop sharing" banner
      audioTracks[0].onended = () => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      };

      recorder.start();
      setCaptureSec(0);
      setIsCapturing(true);
      const started = Date.now();
      timerRef.current = window.setInterval(() => {
        setCaptureSec((Date.now() - started) / 1000);
      }, 100);
    } catch {
      cleanupCapture();
      setErrorMsg('탭 오디오 캡처가 취소되었거나 현재 브라우저에서 지원되지 않습니다.');
    }
  };

  const stopTabCapture = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupCapture();
    }
  };

  return (
    <div
      className={
        compactModalMode
          ? 'space-y-4'
          : 'rounded-2xl bg-[#181a22] border border-white/10 p-5 sm:p-6 space-y-4'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center">
            <Youtube className="w-4 h-4 text-red-400" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-semibold text-zinc-100">
              유튜브 링크로 악보 만들기
            </h3>
            <p className="text-xs text-zinc-400">
              YouTube / YouTube Music / Shorts 링크를 붙여넣으면 오디오를 추출해 자동 채보합니다.
            </p>
          </div>
        </div>

        {parsed.videoId && !showTabCaptureFallback && (
          <button
            type="button"
            onClick={() => {
              setFallbackTitle(`YouTube (${parsed.videoId})`);
              setShowTabCaptureFallback(true);
            }}
            className="text-xs text-zinc-400 hover:text-amber-300 underline transition cursor-pointer"
          >
            직접 재생하며 구간 캡처
          </button>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={urlInput}
            onChange={(e) => {
              setUrlInput(e.target.value);
              setErrorMsg(null);
            }}
            placeholder="https://www.youtube.com/watch?v=... 또는 https://youtu.be/..."
            aria-label="유튜브 링크 입력"
            className="flex-1 rounded-xl bg-[#111318] border border-white/12 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400 transition"
          />
          <button
            type="submit"
            disabled={isLoading || isAnalyzing || !urlInput.trim()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-red-500 hover:bg-red-400 disabled:opacity-50 text-white font-semibold text-sm shadow-lg shadow-red-900/30 transition shrink-0 cursor-pointer"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                오디오 추출 중...
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                유튜브 채보하기
              </>
            )}
          </button>
        </div>

        {/* Clip duration & start offset options */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-zinc-400">
          <div className="flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-zinc-500" />
            <span>분석 구간:</span>
            <div className="inline-flex bg-[#111318] p-0.5 rounded-lg border border-white/10">
              {(
                [
                  { id: '45', label: '45초 (권장)' },
                  { id: '90', label: '90초' },
                  { id: 'full', label: '전체' },
                ] as Array<{ id: ClipPreset; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setClipPreset(opt.id)}
                  className={`px-2 py-0.5 rounded-md transition cursor-pointer ${
                    clipPreset === opt.id
                      ? 'bg-white/15 text-amber-200 font-medium'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <label htmlFor="yt-start-sec">구간(초):</label>
            <input
              id="yt-start-sec"
              type="number"
              min={0}
              max={900}
              value={startSecInput}
              onChange={(e) => setStartSecInput(e.target.value)}
              className="w-16 rounded-lg bg-[#111318] border border-white/10 px-2 py-0.5 text-xs text-zinc-100 font-mono focus:outline-none focus:border-amber-400"
            />
            <span className="text-zinc-500">~</span>
            <input
              id="yt-end-sec"
              type="number"
              min={1}
              max={900}
              placeholder="자동"
              value={endSecInput}
              onChange={(e) => setEndSecInput(e.target.value)}
              aria-label="끝 시간(초)"
              className="w-16 rounded-lg bg-[#111318] border border-white/10 px-2 py-0.5 text-xs text-zinc-100 placeholder:text-zinc-500 font-mono focus:outline-none focus:border-amber-400"
            />
            <span className="text-zinc-500">초</span>
          </div>

          <span className="text-[11px] text-zinc-500">
            피아노 커버·어쿠스틱 연주·단선율 영상일수록 악보가 깔끔하게 추출됩니다.
          </span>
        </div>
      </form>

      {errorMsg && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Embedded YouTube Player + Digital Tab Audio Capture Fallback */}
      {showTabCaptureFallback && parsed.videoId && (
        <div className="rounded-xl bg-[#111318] border border-white/10 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-zinc-100">
                내장 플레이어 · 브라우저 탭 오디오 직접 캡처
              </h4>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                1) 아래 버튼 클릭 후 현재 탭을 선택(&ldquo;탭 오디오도 공유&rdquo; 체크) → 2) 영상을
                재생 → 3) 원하는 구간이 끝나면 캡처 완료를 누르세요.
              </p>
            </div>

            {!isCapturing ? (
              <button
                type="button"
                onClick={startTabCapture}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold text-xs transition cursor-pointer"
              >
                <Radio className="w-3.5 h-3.5" />
                탭 오디오 캡처 시작
              </button>
            ) : (
              <button
                type="button"
                onClick={stopTabCapture}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs animate-pulse cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" />
                캡처 중 {captureSec.toFixed(1)}s · 완료 및 악보 변환
              </button>
            )}
          </div>

          <div className="aspect-video w-full max-w-xl mx-auto rounded-lg overflow-hidden border border-white/10 bg-black">
            <iframe
              src={`https://www.youtube.com/embed/${parsed.videoId}?start=${Math.max(
                0,
                Number(startSecInput) || 0
              )}`}
              title="YouTube Player"
              className="w-full h-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </div>
        </div>
      )}
    </div>
  );
};
