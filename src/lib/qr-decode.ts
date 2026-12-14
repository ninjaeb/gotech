// Client-side only — the Shape Detection API's BarcodeDetector reads a QR
// code straight out of an image file, so this needs no decoding library of
// our own (see src/types/barcode-detector.d.ts for its ambient type).
// Supported by Chrome/Edge and Safari 17+, not by every browser — callers
// check isQrDetectionSupported first so the UI can hide the "Scan a QR
// code" option where it isn't available, rather than offering a button
// that would silently fail.
export function isQrDetectionSupported(): boolean {
  return typeof window !== "undefined" && "BarcodeDetector" in window;
}

export async function decodeQrFromImage(file: File): Promise<string | null> {
  if (!isQrDetectionSupported()) return null;
  try {
    const detector = new BarcodeDetector({ formats: ["qr_code"] });
    const results = await detector.detect(file);
    return results[0]?.rawValue?.trim() || null;
  } catch {
    return null;
  }
}
