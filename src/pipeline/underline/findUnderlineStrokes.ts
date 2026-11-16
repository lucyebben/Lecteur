// The app's way in to underline detection: starts a background worker, hands it the photo and the OCR
// words, and waits for the strokes it finds.
import type { OcrWord } from '../../types/models';
import type { DetectionResult } from './detectUnderlines';

export { UNDERLINE_ALGORITHM } from './detectUnderlines';

type WorkerReply = { ok: true; result: DetectionResult } | { ok: false; error: string };

export function findUnderlineStrokes(image: Blob, words: OcrWord[]): Promise<DetectionResult> {
  return new Promise((resolve, reject) => {
    // `new URL(..., import.meta.url)` is how Vite knows to bundle this file as a separate worker script.
    const worker = new Worker(new URL('./underlineWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      worker.terminate(); // one job per worker: it only takes a moment to start, and frees its memory after
      if (event.data.ok) resolve(event.data.result);
      else reject(new Error(event.data.error));
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || 'Underline detection crashed.'));
    };
    worker.postMessage({ image, words });
  });
}
