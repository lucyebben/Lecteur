// Runs underline detection on a background thread (a Web Worker), so the screen stays responsive while
// a few million pixels are processed. The main thread sends { image, words }; we send back the result.
//
// Workers can't touch the page, but they *can* decode images and read pixels with OffscreenCanvas — a
// canvas that isn't on screen.
import type { OcrWord } from '../../types/models';
import { detectUnderlines, type GrayImage } from './detectUnderlines';

self.onmessage = async (event: MessageEvent<{ image: Blob; words: OcrWord[] }>) => {
  try {
    const gray = await toGray(event.data.image);
    self.postMessage({ ok: true, result: detectUnderlines(gray, event.data.words) });
  } catch (error) {
    self.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) });
  }
};

/** Decodes the photo and converts it to grayscale (one brightness value per pixel). */
async function toGray(image: Blob): Promise<GrayImage> {
  const bitmap = await createImageBitmap(image);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not read the photo’s pixels.');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();

  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const data = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0, p = 0; p < data.length; i += 4, p++) {
    // Standard brightness formula: our eyes are most sensitive to green, least to blue.
    data[p] = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114 + 500) / 1000;
  }
  return { width: canvas.width, height: canvas.height, data };
}
