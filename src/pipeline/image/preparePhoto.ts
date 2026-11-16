// Turns a photo straight off the phone into the two images we store: a working copy and a thumbnail.
//
// Why not just store the file as-is?
//
// 1. Rotation. Phones don't actually rotate the pixels when you hold the phone sideways; they save the
//    pixels sideways plus a note in the file's metadata (the "EXIF orientation" tag) saying "rotate me
//    90° when you display this". Browsers obey that note when *showing* an <img>, but OCR reads raw
//    pixels and would see sideways text. Redrawing the image onto a canvas bakes the rotation into the
//    pixels, so every later step sees the page upright.
//
// 2. Size. A 12-megapixel photo is far more than OCR needs, slower to process, and iPhones limit how
//    big a canvas can be. We cap the long side at MAX_SIDE pixels (see below for why that number).
//
// 3. Thumbnails. The library grid would otherwise decode a full photo for every tiny card.

/**
 * Long side of the stored working image, in pixels.
 *
 * A full-page photo at 3200 px tall gives lines of body text roughly 30–40 px tall, which is
 * comfortably in Tesseract's sweet spot. Going much lower starts to blur small print; going higher
 * mostly costs storage and time. If OCR testing in milestone 3 shows it needs more detail, raise this.
 */
const MAX_SIDE = 3200;
const THUMBNAIL_MAX_SIDE = 400;

export interface PreparedPhoto {
  image: Blob;
  thumbnail: Blob;
  width: number;
  height: number;
}

export async function preparePhoto(file: Blob): Promise<PreparedPhoto> {
  const img = await loadImage(file);
  const full = await resizeToJpeg(img, MAX_SIDE, 0.9);
  const thumbnail = await resizeToJpeg(img, THUMBNAIL_MAX_SIDE, 0.75);
  return { image: full.blob, thumbnail: thumbnail.blob, width: full.width, height: full.height };
}

/** Decodes the file using the browser's own image decoder (which also applies EXIF rotation). */
function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(
        new Error(
          'This photo couldn’t be opened. If it’s an iPhone HEIC photo, upload it from the iPhone itself ' +
            '(Safari converts it automatically) or export it as JPEG first.',
        ),
      );
    };
    img.src = url;
  });
}

/** Draws the image onto a canvas no bigger than maxSide on its longest edge, and saves it as JPEG. */
function resizeToJpeg(
  img: HTMLImageElement,
  maxSide: number,
  quality: number,
): Promise<{ blob: Blob; width: number; height: number }> {
  // naturalWidth/Height are the size *after* EXIF rotation, so a portrait photo reports as portrait.
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.round(img.naturalWidth * scale);
  const height = Math.round(img.naturalHeight * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Could not create a canvas to process the photo.'));

  ctx.fillStyle = '#fff'; // JPEG has no transparency; fill first so transparent images don't turn black
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve({ blob, width, height }) : reject(new Error('Could not save the photo.'))),
      'image/jpeg',
      quality,
    );
  });
}
