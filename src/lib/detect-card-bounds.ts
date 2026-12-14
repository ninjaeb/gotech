// Lightweight stand-in for real edge detection: finds the bounding box of
// whatever visually stands out from the photo's background (the business
// card, on whatever surface it was photographed on) by comparing each
// pixel against the color sampled from a thin border around the whole
// photo. Good enough to pre-position the interactive crop dialog's box so
// most photos need little or no manual adjustment, without pulling in a
// real computer-vision library for it.

// Downscaled analysis size — large enough to find the card's edges,
// small enough that scanning every pixel stays instant.
const ANALYSIS_MAX_DIMENSION = 320;
// How far a pixel's color has to be from the sampled background average
// before it counts as part of the card rather than the background it's
// sitting on.
const COLOR_DISTANCE_THRESHOLD = 42;
// A row/column counts as "content" once at least this fraction of its
// pixels differ enough from the background.
const CONTENT_FRACTION_THRESHOLD = 0.12;
// Thin margin (fraction of each dimension) sampled to estimate the
// background color — assumes the very edge of the photo is background,
// not card, which holds for the vast majority of card photos.
const BACKGROUND_MARGIN = 0.04;
// Breathing room added around the detected box so a tightly-fit edge
// detection doesn't shave a sliver off the card itself.
const PADDING_FRACTION = 0.03;

export interface DetectedBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load the selected image."));
    img.src = url;
  });
}

function colorDistance(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

// Returns the detected card bounds as percentages (0-100) of the full
// image, already stretched to `targetAspect` — ready to hand straight to
// react-easy-crop's `initialCroppedAreaPercentages`. Returns null when
// nothing clearly stands out from the background (the card already fills
// the frame, or there isn't enough contrast to tell), so the caller can
// fall back to treating the whole photo as the card, same as before this
// detection existed.
export async function detectCardBounds(imageUrl: string, targetAspect: number): Promise<DetectedBounds | null> {
  let img: HTMLImageElement;
  try {
    img = await loadImage(imageUrl);
  } catch {
    return null;
  }

  const scale = Math.min(1, ANALYSIS_MAX_DIMENSION / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, width, height);

  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, width, height).data;
  } catch {
    return null;
  }

  function pixelAt(x: number, y: number): [number, number, number] {
    const i = (y * width + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  }

  const marginX = Math.max(1, Math.round(width * BACKGROUND_MARGIN));
  const marginY = Math.max(1, Math.round(height * BACKGROUND_MARGIN));

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  for (let x = 0; x < width; x++) {
    for (const y of [marginY - 1, height - marginY]) {
      if (y < 0 || y >= height) continue;
      const [r, g, b] = pixelAt(x, y);
      sumR += r;
      sumG += g;
      sumB += b;
      count++;
    }
  }
  for (let y = 0; y < height; y++) {
    for (const x of [marginX - 1, width - marginX]) {
      if (x < 0 || x >= width) continue;
      const [r, g, b] = pixelAt(x, y);
      sumR += r;
      sumG += g;
      sumB += b;
      count++;
    }
  }
  if (count === 0) return null;
  const bgR = sumR / count;
  const bgG = sumG / count;
  const bgB = sumB / count;

  function isContentPixel(x: number, y: number): boolean {
    const [r, g, b] = pixelAt(x, y);
    return colorDistance(r, g, b, bgR, bgG, bgB) > COLOR_DISTANCE_THRESHOLD;
  }
  function columnContentFraction(x: number): number {
    let hits = 0;
    for (let y = 0; y < height; y++) if (isContentPixel(x, y)) hits++;
    return hits / height;
  }
  function rowContentFraction(y: number): number {
    let hits = 0;
    for (let x = 0; x < width; x++) if (isContentPixel(x, y)) hits++;
    return hits / width;
  }

  let left = 0;
  while (left < width && columnContentFraction(left) < CONTENT_FRACTION_THRESHOLD) left++;
  let right = width - 1;
  while (right > left && columnContentFraction(right) < CONTENT_FRACTION_THRESHOLD) right--;
  let top = 0;
  while (top < height && rowContentFraction(top) < CONTENT_FRACTION_THRESHOLD) top++;
  let bottom = height - 1;
  while (bottom > top && rowContentFraction(bottom) < CONTENT_FRACTION_THRESHOLD) bottom--;

  const boxWidth = right - left;
  const boxHeight = bottom - top;
  if (boxWidth <= 0 || boxHeight <= 0) return null;

  const coverage = (boxWidth * boxHeight) / (width * height);
  // Nothing useful to trim (card already fills the frame) or detection
  // picked up noise rather than a real subject — fall back either way.
  if (coverage > 0.95 || coverage < 0.08) return null;

  const fullLeft = left / scale;
  const fullTop = top / scale;
  const fullRight = (right + 1) / scale;
  const fullBottom = (bottom + 1) / scale;

  const padX = (fullRight - fullLeft) * PADDING_FRACTION;
  const padY = (fullBottom - fullTop) * PADDING_FRACTION;
  let x0 = Math.max(0, fullLeft - padX);
  let y0 = Math.max(0, fullTop - padY);
  let x1 = Math.min(img.width, fullRight + padX);
  let y1 = Math.min(img.height, fullBottom + padY);

  // Stretch the shorter side out to match the card's aspect ratio,
  // centered on the detected box, rather than cropping into it further.
  const currentAspect = (x1 - x0) / (y1 - y0);
  if (currentAspect > targetAspect) {
    const neededHeight = (x1 - x0) / targetAspect;
    const extra = (neededHeight - (y1 - y0)) / 2;
    y0 = Math.max(0, y0 - extra);
    y1 = Math.min(img.height, y1 + extra);
  } else if (currentAspect < targetAspect) {
    const neededWidth = (y1 - y0) * targetAspect;
    const extra = (neededWidth - (x1 - x0)) / 2;
    x0 = Math.max(0, x0 - extra);
    x1 = Math.min(img.width, x1 + extra);
  }

  return {
    x: (x0 / img.width) * 100,
    y: (y0 / img.height) * 100,
    width: ((x1 - x0) / img.width) * 100,
    height: ((y1 - y0) / img.height) * 100,
  };
}
