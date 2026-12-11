"use server";

import { z } from "zod";
import type { ChatCompletionContentPart } from "openai/resources/chat/completions";
import { callAi, isAiConfigured } from "@/lib/ai/client";
import { deriveCompanyDomain } from "@/lib/companies";
import { findOrCreatePartnerCompanyByName } from "@/lib/partner-companies";
import type { ContactDraft } from "@/lib/contact-draft";
import { requirePartnerAction } from "@/lib/auth/dal";

// Same prompt/schema/flow as scanBusinessCard (src/app/actions/scan-business-card.ts),
// duplicated rather than shared because the two write to different tables
// under different auth — a partner's card scan must only ever match/create
// their own PartnerCompany rows, never the system-wide Company table.
const SYSTEM_PROMPT =
  "You transcribe business card photos into structured contact data. Only use text actually visible on the card — never invent or guess a name, number, company, or service that isn't legible. Leave a field as an empty string if it isn't present or you can't read it confidently. You may receive a second image: the back of the same card. Only read it for backServices — never use it for the other fields, which always come from the front.";
const MAX_FILE_SIZE = 5 * 1024 * 1024; // matches next.config.ts serverActions.bodySizeLimit

const CardSchema = z.object({
  firstName: z.string().describe("The person's first name as printed on the card. Empty string if not legible or not present."),
  lastName: z.string().describe("The person's last name as printed on the card. Empty string if not legible or not present."),
  title: z.string().describe("Job title, if printed on the card. Empty string otherwise."),
  companyName: z.string().describe("Company or organization name, if printed on the card. Empty string otherwise."),
  email: z.string().describe("Email address, if printed on the card. Empty string otherwise."),
  phone: z
    .string()
    .describe(
      "The best single phone number to reach them on, if printed on the card (prefer mobile over office/fax if more than one is present). Empty string otherwise.",
    ),
  companyPhone: z
    .string()
    .describe(
      "The company's own office/switchboard number, if printed and distinguishable from the person's own mobile number above. Empty string otherwise.",
    ),
  companyAddress: z
    .string()
    .describe("The company's postal/office address, if printed on the card. Empty string otherwise."),
  companyWebsite: z
    .string()
    .describe("The company's website, if printed on the card (e.g. www.acme.com). Empty string otherwise."),
  backServices: z
    .string()
    .describe(
      "A short summary of the services/products/offerings listed on the back of the card, if a second (back) image was provided and it lists any — e.g. 'Web design, SEO, and social media management'. Empty string if no second image was provided, or it has nothing like this printed on it.",
    ),
});

export type ScanCardResult = { status: "ok"; data: ContactDraft } | { status: "error"; message: string };

export async function scanPartnerBusinessCard(formData: FormData): Promise<ScanCardResult> {
  const partner = await requirePartnerAction();
  if (!isAiConfigured()) {
    return { status: "error", message: "AI features aren't configured — set OPENROUTER_API_KEY to enable them." };
  }

  const file = formData.get("photo");
  if (!(file instanceof File) || file.size === 0) {
    return { status: "error", message: "Choose a photo of the business card." };
  }
  if (!file.type.startsWith("image/")) {
    return { status: "error", message: "That doesn't look like an image." };
  }
  if (file.size > MAX_FILE_SIZE) {
    return { status: "error", message: "That photo is too large (max 5MB)." };
  }

  // The back is optional. Validated the same way as the front so a bad back
  // photo fails loudly rather than silently not getting saved — and, unlike
  // before, it's also sent to the AI call below so any services/products
  // printed on it can be pulled into the contact's notes.
  const backFileRaw = formData.get("photoBack");
  const backFile = backFileRaw instanceof File && backFileRaw.size > 0 ? backFileRaw : null;
  if (backFile) {
    if (!backFile.type.startsWith("image/")) {
      return { status: "error", message: "The back photo doesn't look like an image." };
    }
    if (backFile.size > MAX_FILE_SIZE) {
      return { status: "error", message: "The back photo is too large (max 5MB)." };
    }
  }

  const base64 = Buffer.from(await file.arrayBuffer()).toString("base64");
  const backBase64 = backFile ? Buffer.from(await backFile.arrayBuffer()).toString("base64") : null;
  const content: ChatCompletionContentPart[] = [
    { type: "text", text: "This is a photo of a business card. Read it and extract the person's contact details." },
    { type: "image_url", image_url: { url: `data:${file.type};base64,${base64}` } },
  ];
  if (backFile && backBase64) {
    content.push(
      { type: "text", text: "This second image is the back of the same business card." },
      { type: "image_url", image_url: { url: `data:${backFile.type};base64,${backBase64}` } },
    );
  }
  const result = await callAi(CardSchema, SYSTEM_PROMPT, content);
  if (result.status !== "ok") {
    return { status: "error", message: result.message };
  }
  const parsed = result.data;

  if (!parsed.firstName && !parsed.lastName) {
    return {
      status: "error",
      message: "Couldn't make out a name on that card — try a clearer photo, or enter the details manually below.",
    };
  }

  // Prefer the card's own printed website over guessing from the contact's
  // email domain — a business card sometimes lists a personal-looking
  // email (e.g. a founder's Gmail) alongside a real company site.
  const website = parsed.companyWebsite.trim() || (parsed.email ? deriveCompanyDomain(parsed.email) : null);
  const company = await findOrCreatePartnerCompanyByName(partner.id, parsed.companyName, {
    website,
    phone: parsed.companyPhone,
    address: parsed.companyAddress,
  });

  return {
    status: "ok",
    data: {
      firstName: parsed.firstName,
      lastName: parsed.lastName,
      title: parsed.title,
      email: parsed.email,
      phone: parsed.phone,
      company,
      ...(parsed.backServices ? { notes: `Services (from card back): ${parsed.backServices}` } : {}),
      businessCardFrontUrl: `data:${file.type};base64,${base64}`,
      ...(backFile && backBase64 ? { businessCardBackUrl: `data:${backFile.type};base64,${backBase64}` } : {}),
    },
  };
}
