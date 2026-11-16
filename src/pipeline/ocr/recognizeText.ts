// Runs Tesseract OCR on a page photo, entirely in the browser.
//
// Tesseract runs in a Web Worker: a separate background thread. Reading a page takes several seconds of
// heavy computation; on the main thread that would freeze the screen (no scrolling, no button presses)
// until it finished. In a worker, the screen stays responsive and can show a progress bar.
import type { OcrWord } from '../../types/models';
import { convertTesseractOutput, type TesseractBlock } from './convertTesseractOutput';

/** Saved with each result, so pages read by an older engine can be found and re-read later. */
export const OCR_ENGINE = 'tesseract.js 7 · fra 4.0.0_best_int';

export interface OcrProgress {
  label: string; // human-readable step, e.g. "Reading text"
  fraction: number; // 0–1 within that step
}

// Our self-hosted copies of Tesseract's files (copied by scripts/copyTesseractFiles.mjs).
// They must be full URLs: the worker resolves paths from its own location, not from this page's.
const filesUrl = (path: string) => new URL(`/tesseract/${path}`, window.location.origin).href;

// What Tesseract reports while it works → what we show. The first three only take noticeable time the
// very first run, while the engine and French data download; after that they come from the cache.
const STEP_LABELS: Record<string, string> = {
  'loading tesseract core': 'Loading the OCR engine',
  'initializing tesseract': 'Starting the OCR engine',
  'loading language traineddata': 'Loading French language data',
  'initializing api': 'Starting the OCR engine',
  'recognizing text': 'Reading text',
};

// One worker for the whole session, created the first time it's needed. Starting a worker costs
// seconds (loading ~4 MB of engine + language data), so we reuse it rather than starting one per page.
type TesseractWorker = Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>;
let workerPromise: Promise<TesseractWorker> | null = null;
let reportProgress: ((progress: OcrProgress) => void) | null = null;

function getWorker(): Promise<TesseractWorker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      // Loaded on demand ("dynamic import"), so opening the app doesn't download any OCR code —
      // only pressing "Read text" does.
      const { createWorker, OEM } = await import('tesseract.js');
      return createWorker('fra', OEM.LSTM_ONLY, {
        workerPath: filesUrl('worker.min.js'),
        corePath: filesUrl('core'),
        langPath: filesUrl('lang'),
        logger: (message: { status: string; progress: number }) => {
          reportProgress?.({ label: STEP_LABELS[message.status] ?? 'Working', fraction: message.progress });
        },
      });
    })();
    // If startup fails (e.g. offline before the files were ever cached), forget the broken worker
    // so the next attempt starts fresh instead of failing forever.
    workerPromise.catch(() => {
      workerPromise = null;
    });
  }
  return workerPromise;
}

/** Reads all the text on a page photo and returns each word with its position. */
export async function recognizeText(
  pageId: string,
  image: Blob,
  onProgress?: (progress: OcrProgress) => void,
): Promise<OcrWord[]> {
  reportProgress = onProgress ?? null;
  try {
    const worker = await getWorker();
    // Third argument: which output formats to produce. `blocks` is the detailed structure with
    // word positions; by default Tesseract.js only returns plain text.
    const { data } = await worker.recognize(image, {}, { blocks: true, text: false });
    return convertTesseractOutput(pageId, (data.blocks ?? []) as unknown as TesseractBlock[]);
  } finally {
    reportProgress = null;
  }
}
