// Shared between the manual photo-upload form (src/app/actions/contacts.ts)
// and CSV import's fetch-by-URL path (src/app/actions/contact-import.ts) —
// "use server" files may only export async functions, so these constants
// live here rather than in either action file.

// Server Actions cap the whole request body at 5mb (next.config.ts) and
// base64 inflates size by ~4/3, so 3mb raw (~4mb encoded) leaves headroom
// for the rest of the form. Comfortably covers a typical phone photo.
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
export const ALLOWED_PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export function photoDataUrl(buffer: Buffer, contentType: string): string {
  return `data:${contentType};base64,${buffer.toString("base64")}`;
}

const DATA_URL_PATTERN = /^data:image\/(jpeg|png|webp|gif);base64,[a-zA-Z0-9+/]+=*$/;
// A data: URL runs about 4/3 the size of the bytes it encodes, plus the
// short "data:image/...;base64," prefix — this only needs to be in the
// right ballpark, not exact, since it's just ruling out something far
// outside what an actual compressed photo looks like.
const MAX_DATA_URL_LENGTH = Math.ceil((MAX_PHOTO_BYTES * 4) / 3) + 64;

// Resolves one image field from a form submission that can set it three
// different ways: a freshly uploaded file (the common case — validated the
// same way as any other photo upload), an already-encoded data: URL
// carried forward in a hidden field (e.g. a business card photo a scan
// action already captured earlier in the same create flow — re-validated
// here regardless of where it came from, since a form field is never
// trusted input just because this app's own server produced the value a
// moment ago), or a "remove" checkbox. Returns {} to leave the field
// untouched, { value: null } to clear it, or { value: <data: URL> } to set
// it — spread directly into the create/update data, same convention as
// parseContactPhoto in src/app/actions/contacts.ts.
export async function resolveImageField(
  formData: FormData,
  label: string,
  fileField: string,
  dataUrlField: string,
  removeField: string,
): Promise<{ value?: string | null }> {
  const file = formData.get(fileField);
  if (file instanceof File && file.size > 0) {
    if (!ALLOWED_PHOTO_TYPES.has(file.type)) {
      throw new Error(`${label} must be a JPEG, PNG, WebP, or GIF image.`);
    }
    if (file.size > MAX_PHOTO_BYTES) {
      throw new Error(`${label} must be under 3MB.`);
    }
    return { value: photoDataUrl(Buffer.from(await file.arrayBuffer()), file.type) };
  }

  const dataUrl = formData.get(dataUrlField);
  if (typeof dataUrl === "string" && dataUrl) {
    if (dataUrl.length > MAX_DATA_URL_LENGTH || !DATA_URL_PATTERN.test(dataUrl)) {
      throw new Error(`That ${label.toLowerCase()} wasn't recognized — try scanning the card again.`);
    }
    return { value: dataUrl };
  }

  if (formData.get(removeField) === "on") return { value: null };
  return {};
}
