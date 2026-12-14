"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { Camera, Check, FileUp, Image as ImageIcon, Link as LinkIcon, QrCode, RotateCcw } from "lucide-react";
import { compressImage } from "@/lib/image-compression";
import { decodeQrFromImage, isQrDetectionSupported } from "@/lib/qr-decode";
import { buttonClasses } from "@/components/ui/button";
import type { ContactDraft } from "@/lib/contact-draft";
import type { ScanCardResult } from "@/app/actions/scan-business-card";
import type { ImportVCardResult } from "@/app/actions/import-vcard";
import type { ImportDigitalCardResult } from "@/app/actions/import-digital-card";

// Stable module-level references for useSyncExternalStore below — the
// Shape Detection API's availability never changes after the page loads,
// so there's nothing to actually subscribe to; this just reads the right
// snapshot for the server (always unsupported) vs. the client, without the
// hydration mismatch a plain `isQrDetectionSupported()` default would cause.
function subscribeToNothing() {
  return () => {};
}
function getServerQrSupported() {
  return false;
}

type Step =
  | { name: "idle" }
  | { name: "awaiting-back"; front: File; frontPreviewUrl: string }
  | { name: "scanning" }
  | { name: "vcard" }
  | { name: "digital-card"; label: string };

// The scan/import actions are passed in rather than imported directly —
// the system CRM and the business portal each have their own set (system
// resolves a company against the shared Company table, the partner-scoped
// ones against PartnerCompany), so this component stays reusable across
// both by staying agnostic to which one it's driving.
export function ContactQuickImport({
  onImported,
  scanAction,
  importAction,
  digitalCardAction,
}: {
  onImported: (draft: ContactDraft) => void;
  scanAction: (formData: FormData) => Promise<ScanCardResult>;
  importAction: (formData: FormData) => Promise<ImportVCardResult>;
  digitalCardAction: (formData: FormData) => Promise<ImportDigitalCardResult>;
}) {
  const frontCameraInputRef = useRef<HTMLInputElement>(null);
  const frontGalleryInputRef = useRef<HTMLInputElement>(null);
  const backCameraInputRef = useRef<HTMLInputElement>(null);
  const backGalleryInputRef = useRef<HTMLInputElement>(null);
  const vcardInputRef = useRef<HTMLInputElement>(null);
  const qrCameraInputRef = useRef<HTMLInputElement>(null);
  const qrGalleryInputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>({ name: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [linkValue, setLinkValue] = useState("");
  const qrSupported = useSyncExternalStore(subscribeToNothing, isQrDetectionSupported, getServerQrSupported);

  function reset() {
    if (step.name === "awaiting-back") URL.revokeObjectURL(step.frontPreviewUrl);
    setStep({ name: "idle" });
  }

  async function runScan(front: File, back: File | null) {
    setStep({ name: "scanning" });
    setError(null);
    const formData = new FormData();
    formData.set("photo", front);
    if (back) formData.set("photoBack", back);
    const result = await scanAction(formData);
    if (result.status === "error") {
      setError(result.message);
      reset();
      return;
    }
    reset();
    onImported(result.data);
  }

  // Shared by both front inputs below — they only differ in whether the
  // input forces the camera open (see `capture` on the input itself), not
  // in what happens once a file comes back.
  async function handleFront(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    const compressed = file.type.startsWith("image/") ? await compressImage(file) : file;
    // The back is a separate, deliberate step rather than a second <input
    // multiple> selection — a camera capture input only ever hands back one
    // shot per tap on mobile, so asking for both at once wouldn't work
    // there anyway. This also doubles as a review moment: the front is
    // scanned for its contact details immediately, and the back (most
    // cards have nothing printed on it worth keeping) is only kept if the
    // user actually wants it.
    setStep({ name: "awaiting-back", front: compressed, frontPreviewUrl: URL.createObjectURL(compressed) });
  }

  // Shared by both back inputs, same reasoning as handleFront above.
  async function handleBack(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || step.name !== "awaiting-back") return;

    const compressed = file.type.startsWith("image/") ? await compressImage(file) : file;
    await runScan(step.front, compressed);
  }

  async function handleVCard(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setStep({ name: "vcard" });
    setError(null);
    const formData = new FormData();
    formData.set("file", file);
    const result = await importAction(formData);
    if (result.status === "error") {
      setError(result.message);
      setStep({ name: "idle" });
      return;
    }
    setStep({ name: "idle" });
    onImported(result.data);
  }

  async function runDigitalCard(text: string, label: string) {
    setStep({ name: "digital-card", label });
    setError(null);
    const formData = new FormData();
    formData.set("text", text);
    const result = await digitalCardAction(formData);
    if (result.status === "error") {
      setError(result.message);
      setStep({ name: "idle" });
      return;
    }
    setLinkValue("");
    setStep({ name: "idle" });
    onImported(result.data);
  }

  function handleLinkSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = linkValue.trim();
    if (!trimmed) return;
    void runDigitalCard(trimmed, "Looking up that link…");
  }

  // Shared by both QR inputs below, same camera/gallery split as the card
  // photos above. Decoded entirely client-side (see src/lib/qr-decode.ts) —
  // only the decoded text, never the photo itself, is sent on to the server.
  async function handleQrPhoto(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    setStep({ name: "digital-card", label: "Reading QR code…" });
    const text = await decodeQrFromImage(file);
    if (!text) {
      setError("Couldn't find a QR code in that photo — try again with it centered and in focus, or paste the link below instead.");
      setStep({ name: "idle" });
      return;
    }
    await runDigitalCard(text, "Looking up that code…");
  }

  const busy = step.name === "scanning" || step.name === "vcard" || step.name === "digital-card";
  const frontDisabled = busy || step.name === "awaiting-back";

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {/* Two separate inputs rather than one relying on the device's
        native chooser to offer both — `capture` here forces the camera
        open directly (a plain tap-to-scan path); the gallery input below
        has no `capture`, so it goes straight to the photo library/file
        picker instead of also showing a camera option a user who already
        tapped "Choose a photo" doesn't want. */}
        <input
          ref={frontCameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFront}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => frontCameraInputRef.current?.click()}
          disabled={frontDisabled}
          className={buttonClasses("secondary", "sm")}
        >
          <Camera className="h-4 w-4" />
          Take a photo
        </button>

        <input
          ref={frontGalleryInputRef}
          type="file"
          accept="image/*"
          onChange={handleFront}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => frontGalleryInputRef.current?.click()}
          disabled={frontDisabled}
          className={buttonClasses("secondary", "sm")}
        >
          <ImageIcon className="h-4 w-4" />
          Choose a photo
        </button>

        <input
          ref={vcardInputRef}
          type="file"
          accept=".vcf,text/vcard,text/x-vcard"
          onChange={handleVCard}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => vcardInputRef.current?.click()}
          disabled={frontDisabled}
          className={buttonClasses("secondary", "sm")}
        >
          <FileUp className="h-4 w-4" />
          {step.name === "vcard" ? "Reading file…" : "Import a vCard (.vcf)"}
        </button>

        {qrSupported && (
          <>
            <input
              ref={qrCameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleQrPhoto}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => qrCameraInputRef.current?.click()}
              disabled={frontDisabled}
              className={buttonClasses("secondary", "sm")}
            >
              <QrCode className="h-4 w-4" />
              Scan a QR code
            </button>

            <input
              ref={qrGalleryInputRef}
              type="file"
              accept="image/*"
              onChange={handleQrPhoto}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => qrGalleryInputRef.current?.click()}
              disabled={frontDisabled}
              className={buttonClasses("secondary", "sm")}
            >
              <ImageIcon className="h-4 w-4" />
              Choose a QR photo
            </button>
          </>
        )}
      </div>

      <form onSubmit={handleLinkSubmit} className="mt-2 flex flex-wrap items-center gap-2">
        <label htmlFor="digital-card-link" className="sr-only">
          Link to a digital business card
        </label>
        <input
          id="digital-card-link"
          type="text"
          inputMode="url"
          value={linkValue}
          onChange={(event) => setLinkValue(event.target.value)}
          disabled={frontDisabled}
          placeholder="Or paste a link to their digital card…"
          className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 disabled:opacity-60 dark:border-neutral-700 dark:bg-neutral-900 dark:text-slate-100"
        />
        <button
          type="submit"
          disabled={frontDisabled || !linkValue.trim()}
          className={buttonClasses("secondary", "sm")}
        >
          <LinkIcon className="h-4 w-4" />
          Look up
        </button>
      </form>

      {step.name === "scanning" && (
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Reading card…</p>
      )}

      {step.name === "digital-card" && (
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{step.label}</p>
      )}

      {step.name === "awaiting-back" && (
        <div className="mt-3 flex items-center gap-3 rounded-md border border-slate-200 p-3 dark:border-neutral-800">
          {/* eslint-disable-next-line @next/next/no-img-element -- a transient blob: preview, not an optimizable asset */}
          <img
            src={step.frontPreviewUrl}
            alt="Front of the scanned business card"
            className="h-14 w-20 shrink-0 rounded-md border border-slate-200 object-cover dark:border-neutral-700"
          />
          <div className="flex-1 space-y-2">
            <p className="text-sm text-slate-700 dark:text-slate-300">Front captured. Add a photo of the back?</p>
            <div className="flex flex-wrap gap-2">
              <input
                ref={backCameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleBack}
                className="hidden"
              />
              <button type="button" onClick={() => backCameraInputRef.current?.click()} className={buttonClasses("secondary", "sm")}>
                <Camera className="h-4 w-4" />
                Take a photo
              </button>
              <input
                ref={backGalleryInputRef}
                type="file"
                accept="image/*"
                onChange={handleBack}
                className="hidden"
              />
              <button type="button" onClick={() => backGalleryInputRef.current?.click()} className={buttonClasses("secondary", "sm")}>
                <ImageIcon className="h-4 w-4" />
                Choose a photo
              </button>
              <button type="button" onClick={() => runScan(step.front, null)} className={buttonClasses("secondary", "sm")}>
                <Check className="h-4 w-4" />
                No back — scan now
              </button>
              <button
                type="button"
                onClick={reset}
                className={buttonClasses("ghost", "sm")}
              >
                <RotateCcw className="h-4 w-4" />
                Retake
              </button>
            </div>
          </div>
        </div>
      )}

      {error && <p className="mt-2 text-sm text-rose-600 dark:text-rose-400">{error}</p>}
    </div>
  );
}
