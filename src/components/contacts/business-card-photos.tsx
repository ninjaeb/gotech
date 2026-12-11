"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";

// Click-to-zoom display for a contact's scanned business card (front and/or
// back) — same overlay pattern as ContactAvatarZoom, generalized to a
// non-circular image and an optional second side. Presentational only (no
// data fetching), so shared between the system CRM and Business Portal
// detail pages even though their Contact/PartnerContact backends are kept
// separate.
export function BusinessCardPhotos({
  frontUrl,
  backUrl,
  name,
}: {
  frontUrl?: string | null;
  backUrl?: string | null;
  name: string;
}) {
  if (!frontUrl && !backUrl) return null;
  return (
    <div className="flex flex-wrap gap-3">
      {frontUrl && <BusinessCardThumb url={frontUrl} label="Front" name={name} />}
      {backUrl && <BusinessCardThumb url={backUrl} label="Back" name={name} />}
    </div>
  );
}

function BusinessCardThumb({ url, label, name }: { url: string; label: string; name: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex flex-col items-center gap-1"
        aria-label={`View larger ${label.toLowerCase()} of ${name}'s business card`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- data: URL, not an optimizable remote/static asset */}
        <img
          src={url}
          alt={`${label} of ${name}'s business card`}
          className="h-20 w-32 cursor-zoom-in rounded-md border border-slate-200 object-cover transition group-hover:opacity-90 dark:border-neutral-700"
        />
        <span className="text-xs text-slate-500 dark:text-slate-400">{label}</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6"
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={`${label} of ${name}'s business card`}
        >
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="absolute right-4 top-4 rounded-full p-2 text-white/80 hover:bg-white/10 hover:text-white"
            aria-label="Close"
          >
            <X className="h-6 w-6" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element -- data: URL, not an optimizable remote/static asset */}
          <img
            src={url}
            alt={`${label} of ${name}'s business card`}
            className="max-h-[85vh] max-w-[90vw] rounded-lg object-contain shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}
    </>
  );
}
