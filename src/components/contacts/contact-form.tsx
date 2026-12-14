"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Camera, ChevronDown, Image as ImageIcon } from "lucide-react";
import type { Company, Contact } from "@/generated/prisma/client";
import type { ContactFormState } from "@/app/actions/contacts";
import type { ContactDraft } from "@/lib/contact-draft";
import { Button, buttonClasses } from "@/components/ui/button";
import { FieldGroup, Input, Select, Textarea } from "@/components/ui/field";
import { Combobox } from "@/components/ui/combobox";
import { compressImage, formatBytes } from "@/lib/image-compression";
import { BusinessCardCropDialog, cardAspectForDimensions } from "@/components/contacts/business-card-crop-dialog";
import { detectCardBounds, type DetectedBounds } from "@/lib/detect-card-bounds";
import { LIFECYCLE_STAGES, LIFECYCLE_STAGE_LABELS } from "@/lib/labels";
import { PHONE_FORMAT_HINT } from "@/lib/phone";

// Below this, compressing wouldn't meaningfully shrink the file — not worth
// the (small but non-zero) delay of decoding and re-encoding on selection.
const COMPRESS_ABOVE_BYTES = 800 * 1024;

// "image/*" (not a specific MIME list) is what gets mobile browsers to
// offer a camera option in the native picker sheet alongside the gallery.
const BUSINESS_CARD_ACCEPT = "image/*";

function readImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error("Could not read the selected image."));
    img.src = url;
  });
}

// One side (front or back) of the business-card fields below. Self-contained
// since the parent form only cares about the field names it submits, not
// this field's internal crop/removed state. currentUrl is whichever of
// contact.businessCardFrontUrl / prefill.businessCardFrontUrl applies —
// carried forward as the field's starting value so a scanned draft or an
// existing photo survives the round trip unless the user replaces or
// removes it. Picking a new photo (via either menu option below) opens
// BusinessCardCropDialog on it rather than using it as-is, so the user
// lines the crop box up with the actual card and sees the result before
// it becomes the submitted value — the picked file itself is never
// submitted directly, only the cropped data: URL that comes back from the
// dialog, the same way resolveImageField already accepts a carried-forward
// one.
function BusinessCardPhotoField({
  label,
  dataUrlFieldName,
  removeFieldName,
  currentUrl,
}: {
  label: string;
  dataUrlFieldName: string;
  removeFieldName: string;
  currentUrl?: string;
}) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [carriedUrl, setCarriedUrl] = useState<string | undefined>(currentUrl);
  const [cropSource, setCropSource] = useState<{ url: string; aspect: number; initialArea: DetectedBounds | null } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [menuOpen]);

  async function handlePick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    const url = URL.createObjectURL(file);
    try {
      const { width, height } = await readImageDimensions(url);
      const aspect = cardAspectForDimensions(width, height);
      const initialArea = await detectCardBounds(url, aspect);
      setCropSource({ url, aspect, initialArea });
    } catch {
      URL.revokeObjectURL(url);
      setError("Couldn't read that photo — try a different file.");
    }
  }

  function handleCropCancel() {
    if (cropSource) URL.revokeObjectURL(cropSource.url);
    setCropSource(null);
  }

  function handleCropApply(dataUrl: string) {
    if (cropSource) URL.revokeObjectURL(cropSource.url);
    setCropSource(null);
    setRemoved(false);
    setCarriedUrl(dataUrl);
  }

  const displayUrl = carriedUrl && !removed ? carriedUrl : undefined;

  return (
    <div className="flex items-start gap-3">
      {displayUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- data: URL preview, not an optimizable asset
        <img
          src={displayUrl}
          alt=""
          className="h-16 w-24 shrink-0 rounded-md border border-slate-200 object-cover dark:border-neutral-700"
        />
      )}
      <div className="flex-1 space-y-2">
        <p className="text-xs font-medium text-slate-600 dark:text-slate-400">{label}</p>
        {displayUrl && <input type="hidden" name={dataUrlFieldName} value={displayUrl} readOnly />}
        <input
          ref={cameraInputRef}
          type="file"
          accept={BUSINESS_CARD_ACCEPT}
          capture="environment"
          onChange={handlePick}
          className="hidden"
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept={BUSINESS_CARD_ACCEPT}
          onChange={handlePick}
          className="hidden"
        />
        <div ref={menuRef} className="relative inline-block">
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            className={buttonClasses("secondary", "sm")}
          >
            <Camera className="h-4 w-4" />
            Take a photo or choose one
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          {menuOpen && (
            <div className="absolute left-0 top-full z-10 mt-1 w-48 rounded-md border border-slate-200 bg-white py-1 shadow-lg dark:border-neutral-700 dark:bg-neutral-900">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  cameraInputRef.current?.click();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-neutral-800"
              >
                <Camera className="h-4 w-4" />
                Take a photo
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  galleryInputRef.current?.click();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-neutral-800"
              >
                <ImageIcon className="h-4 w-4" />
                Choose from gallery
              </button>
            </div>
          )}
        </div>
        {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
        {currentUrl && (
          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              name={removeFieldName}
              checked={removed}
              onChange={(event) => setRemoved(event.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Remove {label.toLowerCase()}
          </label>
        )}
      </div>
      {cropSource && (
        <BusinessCardCropDialog
          imageUrl={cropSource.url}
          aspect={cropSource.aspect}
          initialArea={cropSource.initialArea}
          onCancel={handleCropCancel}
          onApply={handleCropApply}
        />
      )}
    </div>
  );
}

export function ContactForm({
  action,
  contact,
  companies,
  defaultCompanyId,
  prefill,
  submitLabel = "Save contact",
}: {
  action: (prevState: ContactFormState, formData: FormData) => Promise<ContactFormState>;
  contact?: Contact;
  companies: Pick<Company, "id" | "name">[];
  defaultCompanyId?: string;
  // Draft values for a new (unsaved) contact — e.g. from a scanned business
  // card. Ignored once `contact` is set, since editing an existing row
  // should never silently reintroduce stale draft data.
  prefill?: ContactDraft;
  submitLabel?: string;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [photoStatus, setPhotoStatus] = useState<string | null>(null);
  const values = state?.values;

  async function handlePhotoChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !file.type.startsWith("image/") || file.size <= COMPRESS_ABOVE_BYTES) {
      setPhotoStatus(null);
      return;
    }
    setPhotoStatus("Compressing…");
    const compressed = await compressImage(file);
    if (compressed === file) {
      setPhotoStatus(null);
      return;
    }
    const transfer = new DataTransfer();
    transfer.items.add(compressed);
    event.target.files = transfer.files;
    setPhotoStatus(`Compressed from ${formatBytes(file.size)} to ${formatBytes(compressed.size)}.`);
  }

  return (
    <form action={formAction} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldGroup label="First name" htmlFor="firstName" required>
          <Input
            id="firstName"
            name="firstName"
            required
            defaultValue={values?.firstName ?? contact?.firstName ?? prefill?.firstName}
          />
        </FieldGroup>
        <FieldGroup label="Last name" htmlFor="lastName">
          <Input
            id="lastName"
            name="lastName"
            defaultValue={values?.lastName ?? contact?.lastName ?? prefill?.lastName ?? ""}
          />
        </FieldGroup>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FieldGroup label="Email" htmlFor="email">
          <Input
            id="email"
            name="email"
            type="email"
            defaultValue={values?.email ?? contact?.email ?? prefill?.email ?? ""}
            placeholder="jane@acme.com"
          />
        </FieldGroup>
        <FieldGroup label="Phone" htmlFor="phone">
          <Input
            id="phone"
            name="phone"
            defaultValue={values?.phone ?? contact?.phone ?? prefill?.phone ?? ""}
            placeholder="+60 12 345 6789"
          />
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{PHONE_FORMAT_HINT}</p>
        </FieldGroup>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FieldGroup label="Job title" htmlFor="title">
          <Input
            id="title"
            name="title"
            defaultValue={values?.title ?? contact?.title ?? prefill?.title ?? ""}
            placeholder="VP of Sales"
          />
        </FieldGroup>
        <FieldGroup label="Company" htmlFor="companyId">
          <Combobox
            id="companyId"
            name="companyId"
            defaultValue={values?.companyId ?? contact?.companyId ?? defaultCompanyId ?? ""}
            placeholder="No company"
            options={[
              { value: "", label: "No company" },
              ...companies.map((company) => ({ value: company.id, label: company.name })),
            ]}
          />
        </FieldGroup>
      </div>

      <FieldGroup label="Lifecycle stage" htmlFor="lifecycleStage">
        <Select
          id="lifecycleStage"
          name="lifecycleStage"
          defaultValue={values?.lifecycleStage ?? contact?.lifecycleStage ?? ""}
        >
          <option value="">Unclassified</option>
          {LIFECYCLE_STAGES.map((stage) => (
            <option key={stage} value={stage}>
              {LIFECYCLE_STAGE_LABELS[stage]}
            </option>
          ))}
        </Select>
      </FieldGroup>

      <FieldGroup label="Photo" htmlFor="photo">
        <div className="flex items-center gap-4">
          {contact?.photoUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- data: URL, not an optimizable remote/static asset
            <img
              src={contact.photoUrl}
              alt=""
              className="h-14 w-14 shrink-0 rounded-full object-cover"
            />
          )}
          <div className="flex-1 space-y-2">
            <input
              id="photo"
              name="photo"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={handlePhotoChange}
              className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-slate-700 hover:file:bg-slate-200 dark:text-slate-400 dark:file:bg-neutral-800 dark:file:text-slate-200 dark:hover:file:bg-neutral-700"
            />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              JPEG, PNG, WebP, or GIF. Larger images are resized and
              compressed automatically.
            </p>
            {photoStatus && (
              <p className="text-xs text-slate-500 dark:text-slate-400">{photoStatus}</p>
            )}
            {contact?.photoUrl && (
              <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  name="removePhoto"
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Remove current photo
              </label>
            )}
          </div>
        </div>
      </FieldGroup>

      <FieldGroup label="Business card" htmlFor="businessCardFrontPhoto">
        <div className="space-y-3">
          <BusinessCardPhotoField
            label="Front"
            dataUrlFieldName="businessCardFrontUrl"
            removeFieldName="removeBusinessCardFront"
            currentUrl={contact?.businessCardFrontUrl ?? prefill?.businessCardFrontUrl ?? undefined}
          />
          <BusinessCardPhotoField
            label="Back"
            dataUrlFieldName="businessCardBackUrl"
            removeFieldName="removeBusinessCardBack"
            currentUrl={contact?.businessCardBackUrl ?? prefill?.businessCardBackUrl ?? undefined}
          />
        </div>
      </FieldGroup>

      <FieldGroup label="Notes" htmlFor="notes">
        <Textarea
          id="notes"
          name="notes"
          rows={4}
          defaultValue={values?.notes ?? contact?.notes ?? prefill?.notes ?? ""}
          placeholder="Anything worth remembering about this contact…"
        />
      </FieldGroup>

      {state?.error && (
        <p className="text-sm text-rose-600 dark:text-rose-400">{state.error}</p>
      )}

      <div className="flex justify-end gap-2 pt-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
