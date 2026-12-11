"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireSalesAction } from "@/lib/auth/dal";
import { ALLOWED_PHOTO_TYPES, MAX_PHOTO_BYTES, photoDataUrl, resolveImageField } from "@/lib/photo";
import { isValidPhoneFormat, normalizePhone, PHONE_FORMAT_HINT } from "@/lib/phone";
import { toTitleCase } from "@/lib/names";
import { LIFECYCLE_STAGES } from "@/lib/labels";
import type { LifecycleStage } from "@/generated/prisma/client";

const contactSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required"),
  lastName: z.string().trim().optional(),
  email: z.string().trim().optional(),
  phone: z
    .string()
    .trim()
    .optional()
    .refine((value) => !value || isValidPhoneFormat(value), { message: PHONE_FORMAT_HINT }),
  title: z.string().trim().optional(),
  companyId: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  lifecycleStage: z.string().trim().optional(),
});

// Returns {} to leave photoUrl untouched, { photoUrl: null } to clear it, or
// { photoUrl: <data URL> } to set a new one — spread directly into the
// create/update data so "no change" doesn't require a separate code path.
async function parseContactPhoto(formData: FormData): Promise<{ photoUrl?: string | null }> {
  const file = formData.get("photo");
  if (file instanceof File && file.size > 0) {
    if (!ALLOWED_PHOTO_TYPES.has(file.type)) {
      throw new Error("Photo must be a JPEG, PNG, WebP, or GIF image.");
    }
    if (file.size > MAX_PHOTO_BYTES) {
      throw new Error("Photo must be under 3MB.");
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    return { photoUrl: photoDataUrl(buffer, file.type) };
  }
  if (formData.get("removePhoto") === "on") {
    return { photoUrl: null };
  }
  return {};
}

// Same {}/null/value convention as parseContactPhoto above, one call per
// side of the card. The front field doubles as a scanned-card photo (data:
// URL carried in from ContactQuickImport's draft) or a direct upload/replace
// on the edit form; same for the back.
async function parseBusinessCard(formData: FormData): Promise<{
  businessCardFrontUrl?: string | null;
  businessCardBackUrl?: string | null;
}> {
  const front = await resolveImageField(
    formData,
    "Business card (front)",
    "businessCardFrontPhoto",
    "businessCardFrontUrl",
    "removeBusinessCardFront",
  );
  const back = await resolveImageField(
    formData,
    "Business card (back)",
    "businessCardBackPhoto",
    "businessCardBackUrl",
    "removeBusinessCardBack",
  );
  return {
    ...("value" in front ? { businessCardFrontUrl: front.value } : {}),
    ...("value" in back ? { businessCardBackUrl: back.value } : {}),
  };
}

// React resets uncontrolled fields to their defaultValue once a form action
// finishes — including on a validation error. Echoing the just-submitted
// strings back in error state (used as defaultValue) is what makes that
// reset land on what the user typed instead of wiping the form.
export type ContactFormValues = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  title: string;
  companyId: string;
  notes: string;
  lifecycleStage: string;
};

function stringField(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function extractContactFormValues(formData: FormData): ContactFormValues {
  return {
    firstName: stringField(formData, "firstName"),
    lastName: stringField(formData, "lastName"),
    email: stringField(formData, "email"),
    phone: stringField(formData, "phone"),
    title: stringField(formData, "title"),
    companyId: stringField(formData, "companyId"),
    notes: stringField(formData, "notes"),
    lifecycleStage: stringField(formData, "lifecycleStage"),
  };
}

function parseContactForm(formData: FormData) {
  const parsed = contactSchema.safeParse({
    firstName: formData.get("firstName"),
    lastName: formData.get("lastName"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    title: formData.get("title"),
    companyId: formData.get("companyId"),
    notes: formData.get("notes"),
    lifecycleStage: formData.get("lifecycleStage"),
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid contact data");
  }
  const data = parsed.data;
  return {
    firstName: toTitleCase(data.firstName),
    lastName: data.lastName ? toTitleCase(data.lastName) : null,
    email: data.email || null,
    phone: data.phone ? normalizePhone(data.phone) : null,
    title: data.title || null,
    companyId: data.companyId || null,
    notes: data.notes || null,
    lifecycleStage: (data.lifecycleStage || null) as LifecycleStage | null,
  };
}

export type ContactFormState = { error: string; values: ContactFormValues } | undefined;

export async function createContact(
  _prevState: ContactFormState,
  formData: FormData,
): Promise<ContactFormState> {
  await requireSalesAction();
  let data: ReturnType<typeof parseContactForm>;
  let photo: Awaited<ReturnType<typeof parseContactPhoto>>;
  let businessCard: Awaited<ReturnType<typeof parseBusinessCard>>;
  try {
    data = parseContactForm(formData);
    photo = await parseContactPhoto(formData);
    businessCard = await parseBusinessCard(formData);
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Something went wrong.",
      values: extractContactFormValues(formData),
    };
  }
  const contact = await db.contact.create({ data: { ...data, ...photo, ...businessCard } });
  revalidatePath("/system/contacts");
  revalidatePath("/system");
  if (data.companyId) revalidatePath(`/system/companies/${data.companyId}`);
  redirect(`/system/contacts/${contact.id}`);
}

export async function updateContact(
  id: string,
  _prevState: ContactFormState,
  formData: FormData,
): Promise<ContactFormState> {
  await requireSalesAction();
  let data: ReturnType<typeof parseContactForm>;
  let photo: Awaited<ReturnType<typeof parseContactPhoto>>;
  let businessCard: Awaited<ReturnType<typeof parseBusinessCard>>;
  try {
    data = parseContactForm(formData);
    photo = await parseContactPhoto(formData);
    businessCard = await parseBusinessCard(formData);
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Something went wrong.",
      values: extractContactFormValues(formData),
    };
  }
  const previous = await db.contact.findUnique({
    where: { id },
    select: { companyId: true },
  });
  await db.contact.update({ where: { id }, data: { ...data, ...photo, ...businessCard } });
  revalidatePath("/system/contacts");
  revalidatePath(`/system/contacts/${id}`);
  if (previous?.companyId) revalidatePath(`/system/companies/${previous.companyId}`);
  if (data.companyId) revalidatePath(`/system/companies/${data.companyId}`);
  redirect(`/system/contacts/${id}`);
}

export async function changeContactLifecycleStage(
  id: string,
  stage: string,
): Promise<{ error: string } | undefined> {
  await requireSalesAction();
  const value = stage === "" ? null : (stage as LifecycleStage);
  if (value !== null && !LIFECYCLE_STAGES.includes(value)) {
    return { error: "Not a valid stage." };
  }
  await db.contact.update({ where: { id }, data: { lifecycleStage: value } });
  revalidatePath("/system/contacts");
  revalidatePath(`/system/contacts/${id}`);
  revalidatePath("/system");
}

const MAX_TAG_LENGTH = 40;

// Finds an existing Tag by name first — MySQL's default collation on that
// column is case-insensitive, so this already matches "VIP" against an
// existing "vip" — and only creates a new row when nothing matches, so the
// same label always collapses onto one Tag no matter who typed it or in
// what case.
export async function addContactTag(
  contactId: string,
  rawName: string,
): Promise<{ error: string } | undefined> {
  await requireSalesAction();
  const name = rawName.trim();
  if (!name) return { error: "Enter a tag name." };
  if (name.length > MAX_TAG_LENGTH) return { error: `Keep tags under ${MAX_TAG_LENGTH} characters.` };

  // create() can still race another request creating the exact same new
  // tag name at the same instant — Tag.name is uniquely constrained, so the
  // loser's insert throws rather than silently duplicating; falling back to
  // a lookup picks up the winner's row instead of failing the request.
  const existing = await db.tag.findFirst({ where: { name } });
  const tag = existing ?? (await db.tag.create({ data: { name } }).catch(() => db.tag.findFirstOrThrow({ where: { name } })));
  await db.contactTag.upsert({
    where: { contactId_tagId: { contactId, tagId: tag.id } },
    create: { contactId, tagId: tag.id },
    update: {},
  });

  revalidatePath("/system/contacts");
  revalidatePath(`/system/contacts/${contactId}`);
}

export async function removeContactTag(contactId: string, tagId: string): Promise<void> {
  await requireSalesAction();
  await db.contactTag.deleteMany({ where: { contactId, tagId } });
  revalidatePath("/system/contacts");
  revalidatePath(`/system/contacts/${contactId}`);
}

export async function linkExistingContact(companyId: string, formData: FormData) {
  await requireSalesAction();
  const contactId = formData.get("contactId");
  if (typeof contactId !== "string" || !contactId) return;
  const previous = await db.contact.findUnique({
    where: { id: contactId },
    select: { companyId: true },
  });
  await db.contact.update({ where: { id: contactId }, data: { companyId } });
  revalidatePath("/system/contacts");
  revalidatePath(`/system/contacts/${contactId}`);
  revalidatePath(`/system/companies/${companyId}`);
  if (previous?.companyId) revalidatePath(`/system/companies/${previous.companyId}`);
}

export async function deleteContact(id: string, formData: FormData) {
  void formData;
  await requireSalesAction();
  const contact = await db.contact.delete({ where: { id } });
  revalidatePath("/system/contacts");
  revalidatePath("/system/deals");
  revalidatePath("/system");
  if (contact.companyId) revalidatePath(`/system/companies/${contact.companyId}`);
  redirect("/system/contacts");
}
