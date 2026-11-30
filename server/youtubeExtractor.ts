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

/**
 * Extract an 11-character YouTube video ID from any standard YouTube URL or raw ID.
 */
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
const PREFERRED_MAX_BYTES = 4_200_000; // Stay safely under Vercel's 4.5MB response limit

interface CandidateFormat {
  mime_type?: string;
  bitrate?: number;
  content_length?: number;
  has_audio?: boolean;
  has_video?: boolean;
  url?: string;
  decipher: (player: unknown) => Promise<string> | string;
}

/**
 * Resolve metadata and a direct downloadable audio-only URL for a YouTube video.
 * Tries multiple Innertube clients (IOS -> ANDROID -> TV_EMBEDDED -> WEB) for resilience.
 */
export async function resolveYouTubeAudio(rawInput: string): Promise<ExtractedYouTubeAudio> {
  const videoId = extractYouTubeVideoId(rawInput);
  if (!videoId) {
    throw new YouTubeExtractionError(
      '올바른 유튜브 링크가 아닙니다. (예: https://www.youtube.com/watch?v=...)',
      400,
      'INVALID_URL'
    );
  }

  const yt = await Innertube.create({ retrieve_player: true });
  const clients = ['IOS', 'ANDROID', 'TV_EMBEDDED', 'WEB'] as const;

  let lastReason = '';

  for (const client of clients) {
    try {
      const info = await yt.getBasicInfo(videoId, { client });
      const status = info.playability_status?.status;
      if (status && status !== 'OK') {
        lastReason = info.playability_status?.reason ?? status;
        continue;
      }

      const durationSec = Number(info.basic_info?.duration ?? 0);
      if (durationSec > MAX_DURATION_SEC) {
        throw new YouTubeExtractionError(
          `영상이 너무 깁니다(${Math.round(durationSec / 60)}분). 15분 이하 영상 링크를 사용하거나 아래 '유튜브 탭 오디오 캡처'로 원하는 구간만 바로 채보해 보세요.`,
          413,
          'TOO_LONG'
        );
      }

      const adaptive = (info.streaming_data?.adaptive_formats ?? []) as unknown as CandidateFormat[];
      const audioFormats = adaptive.filter((f) => f.has_audio && !f.has_video);
      if (audioFormats.length === 0) {
        lastReason = 'No audio-only adaptive formats returned';
        continue;
      }

      // Prefer audio/mp4 (AAC, universally supported by Web Audio decodeAudioData), then audio/webm
      const mp4Formats = audioFormats.filter((f) => (f.mime_type ?? '').includes('audio/mp4'));
      const pool = mp4Formats.length > 0 ? mp4Formats : audioFormats;

      // Pick highest bitrate that fits cleanly under PREFERRED_MAX_BYTES, else smallest available
      const sortedDesc = [...pool].sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
      const underLimit = sortedDesc.find(
        (f) => f.content_length && f.content_length <= PREFERRED_MAX_BYTES
      );
      const chosen = underLimit ?? sortedDesc[sortedDesc.length - 1];

      const streamUrl = await chosen.decipher(yt.session.player);
      if (!streamUrl) {
        lastReason = 'Could not decipher audio URL';
        continue;
      }

      const rawMime = (chosen.mime_type ?? 'audio/mp4').split(';')[0].trim();

      return {
        videoId,
        title: info.basic_info?.title || `YouTube (${videoId})`,
        author: info.basic_info?.author || '',
        durationSec,
        mimeType: rawMime,
        contentLength: chosen.content_length ?? null,
        streamUrl,
      };
    } catch (err) {
      if (err instanceof YouTubeExtractionError) throw err;
      lastReason = err instanceof Error ? err.message : String(err);
    }
  }

  throw new YouTubeExtractionError(
    `유튜브 서버에서 자동 오디오 추출을 제한했습니다(${lastReason || '접근 제한'}). 아래 내장 플레이어에서 재생하며 '탭 오디오 캡처'를 사용하면 바로 채보할 수 있습니다.`,
    403,
    'YOUTUBE_BLOCKED'
  );
}
