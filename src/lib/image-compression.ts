// Client-side only (canvas/createImageBitmap aren't available server-side).
// Keeps uploaded photos well under the server's size cap without asking the
// user to resize anything themselves first — phone photos routinely run
// several MB, well past what an avatar actually needs.
const MAX_DIMENSION = 1600;
const JPEG_QUALITY = 0.82;

export function formatBytes(bytes: number) {
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

// Resizes to fit within MAX_DIMENSION and re-encodes as JPEG. Falls back to
// returning the original file untouched if the browser can't decode it
// (e.g. HEIC, which createImageBitmap doesn't support in most browsers) or
// if compressing didn't actually shrink it — the server's own validation is
// still the real backstop either way.
export async function compressImage(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
    );
    if (!blob || blob.size >= file.size) return file;

    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

// A business card is a fixed, well-known aspect ratio, so center-cropping a
// photo of one to that ratio trims the excess background a phone shot
// almost always includes around the card — no real edge detection needed.
// 1.6 splits the difference between the US standard (3.5:2 = 1.75) and the
// ISO/EU standard (85:55 ≈ 1.55); orientation (landscape vs portrait) is
// read off the photo itself so a card held either way still gets cropped
// to it, not squashed into the wrong one.
const CARD_ASPECT_RATIO = 1.6;

// Crops to the business-card aspect ratio, then resizes/re-encodes exactly
// like compressImage. Falls back to the original file if it can't be
// decoded (e.g. HEIC) — same backstop as compressImage.
export async function cropAndCompressBusinessCard(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file);
    const targetRatio = bitmap.width >= bitmap.height ? CARD_ASPECT_RATIO : 1 / CARD_ASPECT_RATIO;
    const currentRatio = bitmap.width / bitmap.height;

    let sx = 0;
    let sy = 0;
    let sWidth = bitmap.width;
    let sHeight = bitmap.height;
    if (currentRatio > targetRatio) {
      sWidth = Math.round(bitmap.height * targetRatio);
      sx = Math.round((bitmap.width - sWidth) / 2);
    } else if (currentRatio < targetRatio) {
      sHeight = Math.round(bitmap.width / targetRatio);
      sy = Math.round((bitmap.height - sHeight) / 2);
    }

    const scale = Math.min(1, MAX_DIMENSION / Math.max(sWidth, sHeight));
    const width = Math.round(sWidth * scale);
    const height = Math.round(sHeight * scale);

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, sx, sy, sWidth, sHeight, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
    );
    if (!blob) return file;

    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}
