/**
 * Extract YouTube 11-char video ID on the client for instant preview & validation.
 */
export function parseYouTubeUrlClient(input: string): {
  videoId: string | null;
  startSec: number;
} {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return { videoId: trimmed, startSec: 0 };
  }

  let videoId: string | null = null;
  let startSec = 0;

  try {
    const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = url.hostname.replace(/^www\./, '').replace(/^m\./, '');

    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0];
      if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) videoId = id;
    } else if (
      host === 'youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) {
        videoId = v;
      } else {
        const parts = url.pathname.split('/').filter(Boolean);
        if (
          parts.length >= 2 &&
          (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') &&
          /^[a-zA-Z0-9_-]{11}$/.test(parts[1])
        ) {
          videoId = parts[1];
        }
      }
    }

    // Parse optional timestamp query param (?t=45 or ?t=1m20s or ?start=30)
    const tParam = url.searchParams.get('t') ?? url.searchParams.get('start');
    if (tParam) {
      if (/^\d+$/.test(tParam)) {
        startSec = Number(tParam);
      } else {
        const mMatch = tParam.match(/(\d+)m/);
        const sMatch = tParam.match(/(\d+)s/);
        startSec = (mMatch ? Number(mMatch[1]) * 60 : 0) + (sMatch ? Number(sMatch[1]) : 0);
      }
    }
  } catch {
    return { videoId: null, startSec: 0 };
  }

  return { videoId, startSec };
}

/**
 * Slice an AudioBuffer to `[startSec, startSec + maxDurationSec]` cleanly.
 * If startSec is 0 and maxDurationSec covers the full buffer, returns the original buffer.
 */
export function sliceAudioBuffer(
  buffer: AudioBuffer,
  startSec: number,
  maxDurationSec: number | null
): AudioBuffer {
  const safeStart = Math.max(0, Math.min(buffer.duration - 0.5, startSec));
  const targetEnd =
    maxDurationSec && maxDurationSec > 0
      ? Math.min(buffer.duration, safeStart + maxDurationSec)
      : buffer.duration;

  if (safeStart <= 0.01 && targetEnd >= buffer.duration - 0.05) {
    return buffer;
  }

  const sr = buffer.sampleRate;
  const startSample = Math.floor(safeStart * sr);
  const endSample = Math.max(startSample + Math.floor(sr * 0.5), Math.floor(targetEnd * sr));
  const newLength = Math.min(buffer.length - startSample, endSample - startSample);

  const offline = new OfflineAudioContext(buffer.numberOfChannels, newLength, sr);
  const sliced = offline.createBuffer(buffer.numberOfChannels, newLength, sr);

  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = sliced.getChannelData(ch);
    dst.set(src.subarray(startSample, startSample + newLength));
  }

  return sliced;
}
