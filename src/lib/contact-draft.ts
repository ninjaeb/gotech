import type { CompanyOption } from "@/lib/companies";

// Shared shape for a not-yet-saved Contact pulled from a quick-import
// source (a scanned business card, an imported vCard) — fed into
// ContactForm's `prefill` prop so the user can review/edit before saving,
// the same way both sources end up producing.
//
// `company` carries both id and name (not just id) because it may be a
// company that didn't exist until this exact request created it — the
// name lets the client merge it into its already-rendered company list,
// which was fetched before that company existed.
export type ContactDraft = {
  firstName: string;
  lastName: string;
  title: string;
  email: string;
  phone: string;
  company: CompanyOption | null;
  // The scanned card itself (front/back), as data: URLs — set only when the
  // draft came from scanBusinessCard/scanPartnerBusinessCard and a photo
  // was actually captured (never from a vCard import, which has no card
  // photo to carry). ContactForm/PartnerContactForm pass these straight
  // through to the create action so the card is saved onto the contact,
  // not just read for its text and discarded.
  businessCardFrontUrl?: string;
  businessCardBackUrl?: string;
  // Set only when a back photo was captured and the scan found something
  // worth keeping on it (e.g. a list of services) — never from a vCard
  // import. Pre-filled into the Notes field, same as the other fields
  // above, so the user reviews/edits it before saving rather than it being
  // silently written in.
  notes?: string;
};
