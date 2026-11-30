import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {
  downloadYouTubeAudioBytes,
  resolveYouTubeAudio,
  YouTubeExtractionError,
} from './api/_youtubeExtractor';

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
          const { bytes, isPartial } = await downloadYouTubeAudioBytes(extracted);

          res.statusCode = 200;
          res.setHeader('Content-Type', extracted.mimeType || 'audio/mp4');
          res.setHeader('X-Video-Id', extracted.videoId);
          res.setHeader('X-Video-Title', encodeURIComponent(extracted.title));
          res.setHeader('X-Video-Author', encodeURIComponent(extracted.author));
          res.setHeader('X-Video-Duration', String(extracted.durationSec));
          res.setHeader('X-Audio-Partial', isPartial ? '1' : '0');
          res.end(Buffer.from(bytes));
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
