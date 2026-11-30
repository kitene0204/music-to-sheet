import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {
  resolveYouTubeAudio,
  YouTubeExtractionError,
} from './server/youtubeExtractor';

const MAX_DEV_BYTES = 8_000_000;

/**
 * Local Vite dev middleware that mirrors the Vercel Function `/api/youtube-audio`
 * so `npm run dev` supports YouTube URL transcription seamlessly.
 */
function localYouTubeApiPlugin(): Plugin {
  return {
    name: 'local-youtube-audio-api',
    configureServer(server) {
      server.middlewares.use('/api/youtube-audio', async (req, res) => {
        try {
          const url = new URL(req.url ?? '', 'http://localhost');
          const rawUrl = url.searchParams.get('url') ?? '';
          const extracted = await resolveYouTubeAudio(rawUrl);

          const headers: Record<string, string> = {
            'User-Agent':
              'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
          };
          if (!extracted.contentLength || extracted.contentLength > MAX_DEV_BYTES) {
            headers['Range'] = `bytes=0-${MAX_DEV_BYTES - 1}`;
          }

          const upstream = await fetch(extracted.streamUrl, { headers });
          if (!upstream.ok && upstream.status !== 206) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                code: 'YOUTUBE_BLOCKED',
                error: `유튜브 오디오 스트림 응답 오류(HTTP ${upstream.status}). 탭 오디오 캡처를 이용해 주세요.`,
                videoId: extracted.videoId,
                title: extracted.title,
              })
            );
            return;
          }

          const buf = Buffer.from(await upstream.arrayBuffer());
          res.statusCode = 200;
          res.setHeader('Content-Type', extracted.mimeType || 'audio/mp4');
          res.setHeader('X-Video-Id', extracted.videoId);
          res.setHeader('X-Video-Title', encodeURIComponent(extracted.title));
          res.setHeader('X-Video-Author', encodeURIComponent(extracted.author));
          res.setHeader('X-Video-Duration', String(extracted.durationSec));
          res.end(buf);
        } catch (err) {
          const status = err instanceof YouTubeExtractionError ? err.status : 500;
          const code = err instanceof YouTubeExtractionError ? err.code : 'YOUTUBE_BLOCKED';
          const message =
            err instanceof Error ? err.message : '유튜브 오디오를 불러오지 못했습니다.';
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ code, error: message }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localYouTubeApiPlugin()],
});
