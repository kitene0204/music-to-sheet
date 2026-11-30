import { metric } from '@vercel/functions';
import {
  resolveYouTubeAudio,
  YouTubeExtractionError,
} from '../server/youtubeExtractor';

const MAX_STREAM_BYTES = 4_300_000; // Keep within Vercel's 4.5 MB response limit

export async function GET(request: Request): Promise<Response> {
  const startedAt = performance.now();
  let outcome = 'error';

  try {
    const reqUrl = new URL(request.url);
    const rawUrl = reqUrl.searchParams.get('url') ?? '';

    const extracted = await resolveYouTubeAudio(rawUrl);

    // Fetch audio bytes from YouTube CDN (capped to MAX_STREAM_BYTES if contentLength exceeds limit)
    const headers: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
    };

    if (!extracted.contentLength || extracted.contentLength > MAX_STREAM_BYTES) {
      headers['Range'] = `bytes=0-${MAX_STREAM_BYTES - 1}`;
    }

    const upstream = await fetch(extracted.streamUrl, { headers });

    if (!upstream.ok && upstream.status !== 206) {
      outcome = 'blocked';
      metric('youtube_audio.requests', 1, { outcome });
      return Response.json(
        {
          code: 'YOUTUBE_BLOCKED',
          error: `유튜브 오디오 스트림 응답 오류(HTTP ${upstream.status}). 아래 내장 플레이어의 '탭 오디오 캡처'를 이용해 주세요.`,
          videoId: extracted.videoId,
          title: extracted.title,
        },
        { status: 502 }
      );
    }

    const audioBuffer = await upstream.arrayBuffer();
    if (audioBuffer.byteLength === 0) {
      outcome = 'blocked';
      metric('youtube_audio.requests', 1, { outcome });
      return Response.json(
        {
          code: 'YOUTUBE_BLOCKED',
          error: '유튜브에서 빈 오디오가 반환되었습니다. 탭 오디오 캡처를 이용해 주세요.',
          videoId: extracted.videoId,
          title: extracted.title,
        },
        { status: 502 }
      );
    }

    outcome = 'success';
    metric('youtube_audio.requests', 1, { outcome });
    metric('youtube_audio.bytes', audioBuffer.byteLength, { outcome });

    return new Response(audioBuffer, {
      status: 200,
      headers: {
        'Content-Type': extracted.mimeType || 'audio/mp4',
        'X-Video-Id': extracted.videoId,
        'X-Video-Title': encodeURIComponent(extracted.title),
        'X-Video-Author': encodeURIComponent(extracted.author),
        'X-Video-Duration': String(extracted.durationSec),
        'Cache-Control': 'public, max-age=300',
      },
    });
  } catch (err) {
    if (err instanceof YouTubeExtractionError) {
      outcome = err.code.toLowerCase();
      metric('youtube_audio.requests', 1, { outcome });
      return Response.json(
        {
          code: err.code,
          error: err.message,
        },
        { status: err.status }
      );
    }

    outcome = 'error';
    metric('youtube_audio.requests', 1, { outcome });
    return Response.json(
      {
        code: 'YOUTUBE_BLOCKED',
        error:
          err instanceof Error
            ? `유튜브 오디오 처리 중 오류: ${err.message}`
            : '유튜브 오디오를 불러올 수 없습니다.',
      },
      { status: 500 }
    );
  } finally {
    metric('youtube_audio.duration_ms', performance.now() - startedAt, { outcome });
  }
}
