import { metric } from '@vercel/functions';
import {
  downloadYouTubeAudioBytes,
  resolveYouTubeAudio,
  YouTubeExtractionError,
} from './_youtubeExtractor.js';

export async function GET(request: Request): Promise<Response> {
  const startedAt = performance.now();
  let outcome = 'error';

  try {
    const reqUrl = new URL(request.url);
    const rawUrl = reqUrl.searchParams.get('url') ?? '';

    const extracted = await resolveYouTubeAudio(rawUrl);
    const { bytes, isPartial } = await downloadYouTubeAudioBytes(extracted);

    outcome = 'success';
    metric('youtube_audio.requests', 1, { outcome });
    metric('youtube_audio.bytes', bytes.byteLength, { outcome });

    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': extracted.mimeType || 'audio/mp4',
        'X-Video-Id': extracted.videoId,
        'X-Video-Title': encodeURIComponent(extracted.title),
        'X-Video-Author': encodeURIComponent(extracted.author),
        'X-Video-Duration': String(extracted.durationSec),
        'X-Audio-Partial': isPartial ? '1' : '0',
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
