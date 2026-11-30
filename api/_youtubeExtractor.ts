import { Innertube } from 'youtubei.js';

export interface ExtractedYouTubeAudio {
  videoId: string;
  title: string;
  author: string;
  durationSec: number;
  mimeType: string;
  contentLength: number | null;
  streamUrl: string;
}

export class YouTubeExtractionError extends Error {
  public readonly status: number;
  public readonly code: 'INVALID_URL' | 'TOO_LONG' | 'YOUTUBE_BLOCKED' | 'NO_AUDIO_STREAM';

  constructor(
    message: string,
    status: number,
    code: 'INVALID_URL' | 'TOO_LONG' | 'YOUTUBE_BLOCKED' | 'NO_AUDIO_STREAM'
  ) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = url.hostname.replace(/^www\./, '').replace(/^m\./, '');

    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }

    if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
      const vParam = url.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) {
        return vParam;
      }
      const parts = url.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') &&
        /^[a-zA-Z0-9_-]{11}$/.test(parts[1])
      ) {
        return parts[1];
      }
    }
  } catch {
    return null;
  }

  return null;
}

const MAX_DURATION_SEC = 900; // 15 minutes
const SAFE_CHUNK_BYTES = 262_144; // 256 KB (YouTube IOS CDN allows cleanly; ~40s of HE-AAC audio with intact moov box)

interface CandidateFormat {
  mime_type?: string;
  bitrate?: number;
  content_length?: number;
  has_audio?: boolean;
  has_video?: boolean;
  url?: string;
}

// Cache lightweight Innertube instance (retrieve_player: false avoids downloading 2MB player JS)
let cachedYtPromise: Promise<Innertube> | null = null;

function getInnertube(): Promise<Innertube> {
  if (!cachedYtPromise) {
    cachedYtPromise = Innertube.create({ retrieve_player: false }).catch((err) => {
      cachedYtPromise = null;
      throw err;
    });
  }
  return cachedYtPromise;
}

export async function resolveYouTubeAudio(rawInput: string): Promise<ExtractedYouTubeAudio> {
  const videoId = extractYouTubeVideoId(rawInput);
  if (!videoId) {
    throw new YouTubeExtractionError(
      '올바른 유튜브 링크가 아닙니다. (예: https://www.youtube.com/watch?v=...)',
      400,
      'INVALID_URL'
    );
  }

  const yt = await getInnertube();

  try {
    const info = await yt.getBasicInfo(videoId, { client: 'IOS' });
    const status = info.playability_status?.status;
    const reason = info.playability_status?.reason ?? '';

    if (status && status !== 'OK') {
      throw new YouTubeExtractionError(
        `유튜브 정책상 클라우드 서버 IP의 자동 추출이 제한되었습니다(${reason || status}). 아래 내장 플레이어의 '탭 오디오 캡처'를 사용하면 바로 채보할 수 있습니다.`,
        403,
        'YOUTUBE_BLOCKED'
      );
    }

    const durationSec = Number(info.basic_info?.duration ?? 0);
    if (durationSec > MAX_DURATION_SEC) {
      throw new YouTubeExtractionError(
        `영상이 너무 깁니다(${Math.round(durationSec / 60)}분). 15분 이하 영상 링크를 사용하거나 아래 '탭 오디오 캡처'로 원하는 구간만 바로 채보해 보세요.`,
        413,
        'TOO_LONG'
      );
    }

    const adaptive = (info.streaming_data?.adaptive_formats ?? []) as unknown as CandidateFormat[];
    const audioFormats = adaptive.filter((f) => f.has_audio && !f.has_video && Boolean(f.url));
    if (audioFormats.length === 0) {
      throw new YouTubeExtractionError(
        '이 영상에서 추출 가능한 오디오 스트림을 찾지 못했습니다. 아래 내장 플레이어의 탭 오디오 캡처를 이용해 주세요.',
        403,
        'YOUTUBE_BLOCKED'
      );
    }

    // Prefer compact audio/mp4 (HE-AAC fits ~40-45s into 256KB cleanly and decodes fast in Web Audio API)
    const mp4Formats = audioFormats.filter((f) => (f.mime_type ?? '').includes('audio/mp4'));
    const pool = mp4Formats.length > 0 ? mp4Formats : audioFormats;
    const sortedAsc = [...pool].sort(
      (a, b) => (a.content_length ?? a.bitrate ?? Infinity) - (b.content_length ?? b.bitrate ?? Infinity)
    );
    const chosen = sortedAsc[0];

    const rawMime = (chosen.mime_type ?? 'audio/mp4').split(';')[0].trim();

    return {
      videoId,
      title: info.basic_info?.title || `YouTube (${videoId})`,
      author: info.basic_info?.author || '',
      durationSec,
      mimeType: rawMime,
      contentLength: chosen.content_length ?? null,
      streamUrl: chosen.url!,
    };
  } catch (err) {
    if (err instanceof YouTubeExtractionError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    throw new YouTubeExtractionError(
      `유튜브 오디오 정보를 가져오지 못했습니다(${msg}). 아래 내장 플레이어의 '탭 오디오 캡처'를 이용해 주세요.`,
      403,
      'YOUTUBE_BLOCKED'
    );
  }
}

/**
 * Download audio bytes cleanly from the resolved YouTube CDN URL.
 * Uses full fetch for small tracks (<= 256KB) and falls back cleanly to a 256KB Range fetch
 * (~40-45s of compact HE-AAC with intact MP4 moov header) when CDN restricts larger single fetches.
 */
export async function downloadYouTubeAudioBytes(
  extracted: ExtractedYouTubeAudio
): Promise<{ bytes: ArrayBuffer; isPartial: boolean }> {
  const len = extracted.contentLength;

  if (len && len <= SAFE_CHUNK_BYTES) {
    const res = await fetch(extracted.streamUrl, {
      headers: { Range: `bytes=0-${len - 1}` },
    });
    if (res.ok || res.status === 206) {
      const bytes = await res.arrayBuffer();
      if (bytes.byteLength > 0) return { bytes, isPartial: false };
    }
  }

  // Fetch initial 256KB range (YouTube IOS CDN reliably serves 206 Partial Content for <= 256KB)
  const endByte = len ? Math.min(len - 1, SAFE_CHUNK_BYTES - 1) : SAFE_CHUNK_BYTES - 1;
  const res = await fetch(extracted.streamUrl, {
    headers: { Range: `bytes=0-${endByte}` },
  });

  if (!res.ok && res.status !== 206) {
    throw new YouTubeExtractionError(
      `유튜브 오디오 스트림 응답 오류(HTTP ${res.status}). 아래 내장 플레이어의 '탭 오디오 캡처'를 이용해 주세요.`,
      502,
      'YOUTUBE_BLOCKED'
    );
  }

  const bytes = await res.arrayBuffer();
  if (bytes.byteLength === 0) {
    throw new YouTubeExtractionError(
      '유튜브에서 빈 오디오가 반환되었습니다. 탭 오디오 캡처를 이용해 주세요.',
      502,
      'YOUTUBE_BLOCKED'
    );
  }

  const isPartial = Boolean(len && bytes.byteLength < len);
  return { bytes, isPartial };
}
