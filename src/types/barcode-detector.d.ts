// Minimal ambient type for the Shape Detection API's BarcodeDetector — not
// yet part of TypeScript's bundled DOM lib. Only the shape this app
// actually uses (see src/lib/qr-decode.ts). Supported by Chrome/Edge and
// Safari 17+; feature-detected at the call site rather than assumed.
// https://developer.mozilla.org/en-US/docs/Web/API/BarcodeDetector
interface DetectedBarcode {
  rawValue: string;
}

declare class BarcodeDetector {
  constructor(options?: { formats?: string[] });
  detect(image: Blob | ImageBitmapSource): Promise<DetectedBarcode[]>;
}

interface Window {
  BarcodeDetector?: typeof BarcodeDetector;
}
