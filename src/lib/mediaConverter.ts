export interface ConvertedMediaResult {
  url: string;
  originalBytes: number;
  convertedBytes: number;
  mimeType: string;
  durationMs: number;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca data media.'));
    reader.readAsDataURL(blob);
  });
}

export async function convertAndUploadImageWebP(
  file: File,
  idToken: string,
  maxDimension = 1080,
  quality = 0.82
): Promise<ConvertedMediaResult> {
  const start = performance.now();
  const bitmap = await createImageBitmap(file);

  let targetW = bitmap.width;
  let targetH = bitmap.height;
  if (targetW > maxDimension || targetH > maxDimension) {
    if (targetW >= targetH) {
      targetH = Math.round((targetH * maxDimension) / targetW);
      targetW = maxDimension;
    } else {
      targetW = Math.round((targetW * maxDimension) / targetH);
      targetH = maxDimension;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Browser tidak mendukung Canvas 2D untuk konversi WebP.');
  }

  ctx.drawImage(bitmap, 0, 0, targetW, targetH);
  bitmap.close();

  const webpBlob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((blob) => resolve(blob), 'image/webp', quality)
  );

  if (!webpBlob) {
    throw new Error('Konversi gambar ke WebP gagal.');
  }

  const base64Data = await blobToBase64(webpBlob);
  const resp = await fetch('/api/media/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: 'image/webp',
      base64Data,
    }),
  });

  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Gagal mengunggah gambar WebP.');
  }

  const data = (await resp.json()) as { url: string; bytes: number; mimeType: string };
  return {
    url: data.url,
    originalBytes: file.size,
    convertedBytes: data.bytes,
    mimeType: data.mimeType,
    durationMs: Math.round(performance.now() - start),
  };
}

export async function convertAndUploadVideoWebM(
  file: File,
  idToken: string,
  onProgress?: (pct: number) => void
): Promise<ConvertedMediaResult> {
  const start = performance.now();
  onProgress?.(5);

  // Check if browser supports MediaRecorder with WebM
  const preferredTypes = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const supportedType = preferredTypes.find((t) =>
    typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)
  );

  let uploadBlob: Blob = file;
  let uploadMime = file.type || 'video/mp4';

  if (supportedType && file.size > 1.5 * 1024 * 1024) {
    try {
      uploadBlob = await transcodeVideoToWebM(file, supportedType, onProgress);
      uploadMime = 'video/webm';
    } catch {
      // Fallback to direct upload if browser blocks canvas stream capture
      if (file.size > 14 * 1024 * 1024) {
        throw new Error('Video terlalu besar (>14MB) dan browser tidak mendukung transcoding WebM otomatis.');
      }
    }
  } else if (supportedType && file.type !== 'video/webm') {
    try {
      uploadBlob = await transcodeVideoToWebM(file, supportedType, onProgress);
      uploadMime = 'video/webm';
    } catch {
      uploadBlob = file;
    }
  }

  onProgress?.(85);
  const base64Data = await blobToBase64(uploadBlob);
  const resp = await fetch('/api/media/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: uploadMime.startsWith('video/webm') ? 'video/webm' : 'video/mp4',
      base64Data,
    }),
  });

  if (!resp.ok) {
    const err = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Gagal mengunggah video produk.');
  }

  onProgress?.(100);
  const data = (await resp.json()) as { url: string; bytes: number; mimeType: string };
  return {
    url: data.url,
    originalBytes: file.size,
    convertedBytes: data.bytes,
    mimeType: data.mimeType,
    durationMs: Math.round(performance.now() - start),
  };
}

function transcodeVideoToWebM(
  file: File,
  mimeType: string,
  onProgress?: (pct: number) => void
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    const objectUrl = URL.createObjectURL(file);
    video.src = objectUrl;
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';

    video.onloadedmetadata = () => {
      const maxW = 720;
      const scale = video.videoWidth > maxW ? maxW / video.videoWidth : 1;
      const w = Math.max(2, Math.round((video.videoWidth * scale) / 2) * 2);
      const h = Math.max(2, Math.round((video.videoHeight * scale) / 2) * 2);

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Canvas context tidak tersedia.'));
        return;
      }

      const stream = canvas.captureStream(24);
      const recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: 950_000,
      });

      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(new Blob(chunks, { type: 'video/webm' }));
      };

      recorder.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Gagal merekam video WebM.'));
      };

      const maxDurationSec = Math.min(video.duration || 15, 15);
      let rafId = 0;

      const drawFrame = () => {
        if (video.paused || video.ended || video.currentTime >= maxDurationSec) {
          cancelAnimationFrame(rafId);
          if (recorder.state === 'recording') {
            recorder.stop();
          }
          video.pause();
          return;
        }
        ctx.drawImage(video, 0, 0, w, h);
        const pct = Math.min(80, 10 + Math.round((video.currentTime / maxDurationSec) * 70));
        onProgress?.(pct);
        rafId = requestAnimationFrame(drawFrame);
      };

      recorder.start(250);
      video.play().then(() => {
        drawFrame();
      }).catch((err) => {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      });
    };

    video.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Format video tidak dapat dibaca browser.'));
    };
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
