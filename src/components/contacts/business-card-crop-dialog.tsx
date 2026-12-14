"use client";

import { useEffect, useState } from "react";
import Cropper, { type Area, type Point } from "react-easy-crop";
import { X } from "lucide-react";
import { cropImage } from "@/lib/crop-image";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/field";
import { cn } from "@/lib/utils";

// Business cards are a fixed, well-known shape — closer to this than a
// square avatar or logo — so the crop box defaults to it rather than a
// free rectangle. 1.6 splits the difference between the US standard
// (3.5:2 = 1.75) and the ISO/EU standard (85:55 ≈ 1.55).
const CARD_ASPECT_RATIO = 1.6;

type Orientation = "landscape" | "portrait";

// Output is capped well above what a business card photo needs to look
// sharp on screen, same reasoning as MAX_DIMENSION in image-compression.ts.
const OUTPUT_WIDTH = 1400;
const OUTPUT_QUALITY = 0.85;

// Shown right after a photo is picked for a business card Front/Back field
// (see BusinessCardPhotoField in contact-form.tsx / partner-contact-form.tsx)
// — lets the user drag/zoom the actual photo to line the crop box up with
// the real card edges, and see exactly what will be kept before committing
// to it. The crop box's own orientation (most cards are landscape, hence
// the default) is independent of how the photo itself was held — a
// portrait phone photo can still contain a landscape card — so it's a
// toggle the user picks, not something guessed from the photo's
// dimensions. Cancelling leaves the field untouched; Apply hands back the
// finished JPEG as a data: URL, the same shape a carried-forward business
// card photo already rides in.
export function BusinessCardCropDialog({
  imageUrl,
  onCancel,
  onApply,
}: {
  imageUrl: string;
  onCancel: () => void;
  onApply: (dataUrl: string) => void;
}) {
  const [orientation, setOrientation] = useState<Orientation>("landscape");
  const aspect = orientation === "landscape" ? CARD_ASPECT_RATIO : 1 / CARD_ASPECT_RATIO;
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onCancel();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onCancel]);

  async function handleApply() {
    if (!croppedAreaPixels) return;
    setApplying(true);
    setError(null);
    try {
      const outputHeight = Math.round(OUTPUT_WIDTH / aspect);
      const dataUrl = await cropImage(imageUrl, croppedAreaPixels, rotation, {
        width: OUTPUT_WIDTH,
        height: outputHeight,
        mimeType: "image/jpeg",
        quality: OUTPUT_QUALITY,
      });
      onApply(dataUrl);
    } catch {
      setError("Couldn't crop that image — try a different file.");
      setApplying(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Crop business card photo"
    >
      <div className="w-full max-w-md rounded-lg bg-white p-4 shadow-2xl dark:bg-neutral-900">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Crop to the card</h2>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-neutral-800 dark:hover:text-slate-300"
            aria-label="Cancel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
          Drag and zoom so the box covers just the card, then apply.
        </p>

        <div className="mb-3 flex items-center gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400">Card shape:</span>
          <div className="inline-flex overflow-hidden rounded-md border border-slate-200 dark:border-neutral-700">
            {(["landscape", "portrait"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setOrientation(option)}
                className={cn(
                  "px-2.5 py-1 capitalize",
                  orientation === option
                    ? "bg-led text-led-ink"
                    : "bg-white text-slate-600 hover:bg-slate-50 dark:bg-neutral-900 dark:text-slate-300 dark:hover:bg-neutral-800",
                )}
              >
                {option}
              </button>
            ))}
          </div>
        </div>

        <div className="relative h-72 w-full overflow-hidden rounded-md bg-slate-900 sm:h-80">
          <Cropper
            image={imageUrl}
            crop={crop}
            zoom={zoom}
            rotation={rotation}
            aspect={aspect}
            cropShape="rect"
            showGrid
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onRotationChange={setRotation}
            onCropComplete={(_area, pixels) => setCroppedAreaPixels(pixels)}
          />
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <Label htmlFor="card-crop-zoom" className="mb-1 text-xs">
              Zoom
            </Label>
            <input
              id="card-crop-zoom"
              type="range"
              min={1}
              max={3}
              step={0.01}
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
              className="w-full accent-led"
            />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <Label htmlFor="card-crop-rotation" className="mb-0 text-xs">
                Rotate
              </Label>
              {rotation !== 0 && (
                <button
                  type="button"
                  onClick={() => setRotation(0)}
                  className="text-xs text-petrol hover:underline dark:text-petrol-light"
                >
                  Reset
                </button>
              )}
            </div>
            <input
              id="card-crop-rotation"
              type="range"
              min={0}
              max={360}
              step={1}
              value={rotation}
              onChange={(event) => setRotation(Number(event.target.value))}
              className="w-full accent-led"
            />
          </div>
        </div>

        {error && <p className="mt-3 text-sm text-rose-600 dark:text-rose-400">{error}</p>}

        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onCancel} disabled={applying}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleApply}
            disabled={applying || !croppedAreaPixels}
            className="bg-led text-led-ink hover:bg-led-hover active:bg-led-active focus-visible:ring-led"
          >
            {applying ? "Applying…" : "Apply"}
          </Button>
        </div>
      </div>
    </div>
  );
}
