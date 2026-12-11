"use client";

import { useRef, useState } from "react";
import { Camera, Check, FileUp, RotateCcw } from "lucide-react";
import { compressImage } from "@/lib/image-compression";
import { buttonClasses } from "@/components/ui/button";
import type { ContactDraft } from "@/lib/contact-draft";
import type { ScanCardResult } from "@/app/actions/scan-business-card";
import type { ImportVCardResult } from "@/app/actions/import-vcard";

type Step =
  | { name: "idle" }
  | { name: "awaiting-back"; front: File; frontPreviewUrl: string }
  | { name: "scanning" }
  | { name: "vcard" };

// The scan/import actions are passed in rather than imported directly —
// the system CRM and the business portal each have their own pair (system
// resolves a company against the shared Company table, the partner-scoped
// ones against PartnerCompany), so this component stays reusable across
// both by staying agnostic to which one it's driving.
export function ContactQuickImport({
  onImported,
  scanAction,
  importAction,
}: {
  onImported: (draft: ContactDraft) => void;
  scanAction: (formData: FormData) => Promise<ScanCardResult>;
  importAction: (formData: FormData) => Promise<ImportVCardResult>;
}) {
  const frontInputRef = useRef<HTMLInputElement>(null);
  const backInputRef = useRef<HTMLInputElement>(null);
  const vcardInputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>({ name: "idle" });
  const [error, setError] = useState<string | null>(null);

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

  const busy = step.name === "scanning" || step.name === "vcard";

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <input
          ref={frontInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFront}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => frontInputRef.current?.click()}
          disabled={busy || step.name === "awaiting-back"}
          className={buttonClasses("secondary", "sm")}
        >
          <Camera className="h-4 w-4" />
          {step.name === "scanning" ? "Reading card…" : "Scan a business card"}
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
          disabled={busy || step.name === "awaiting-back"}
          className={buttonClasses("secondary", "sm")}
        >
          <FileUp className="h-4 w-4" />
          {step.name === "vcard" ? "Reading file…" : "Import a vCard (.vcf)"}
        </button>
      </div>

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
                ref={backInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleBack}
                className="hidden"
              />
              <button type="button" onClick={() => backInputRef.current?.click()} className={buttonClasses("secondary", "sm")}>
                <Camera className="h-4 w-4" />
                Add back photo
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
