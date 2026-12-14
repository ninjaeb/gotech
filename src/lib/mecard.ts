import type { ParsedVCard } from "@/lib/vcard";

// MECARD is the QR payload format most "digital business card" generators
// and feature-phone contact apps emit directly (as opposed to a full vCard
// or a link to a hosted page) — see importDigitalCard in
// src/app/actions/import-digital-card.ts. Returns the same shape parseVCards
// does so both sources can be handled identically once parsed.
//
// Format: MECARD:N:Last,First;ORG:...;TEL:...;EMAIL:...;ADR:...;NOTE:...;;
// Fields are ";"-separated key:value pairs, escaped with a leading "\" for
// a literal "\", ",", ";" or ":" — same escaping idea as vCard, just a
// different outer delimiter. N conventionally joins Last,First with a
// comma, not vCard's semicolon.
function splitMeCardFields(body: string): string[] {
  const fields: string[] = [];
  let current = "";
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "\\" && i + 1 < body.length) {
      current += body[i + 1];
      i++;
      continue;
    }
    if (ch === ";") {
      fields.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) fields.push(current);
  return fields;
}

export function parseMeCard(text: string): ParsedVCard[] {
  const match = text.match(/MECARD:([\s\S]*)/i);
  if (!match) return [];

  let firstName = "";
  let lastName = "";
  let title = "";
  let companyName = "";
  let email = "";
  let phone = "";
  let companyAddress = "";
  let notes = "";

  for (const field of splitMeCardFields(match[1])) {
    const colonIndex = field.indexOf(":");
    if (colonIndex === -1) continue;
    const key = field.slice(0, colonIndex).trim().toUpperCase();
    const value = field.slice(colonIndex + 1).trim();
    if (!value) continue;

    switch (key) {
      case "N": {
        const [last, first] = value.split(",");
        if (first?.trim()) firstName = first.trim();
        if (last?.trim()) lastName = last.trim();
        break;
      }
      case "ORG":
        companyName = value;
        break;
      case "TITLE":
        title = value;
        break;
      case "EMAIL":
        if (!email) email = value;
        break;
      case "TEL":
        if (!phone) phone = value;
        break;
      case "ADR":
        if (!companyAddress) {
          companyAddress = value
            .split(",")
            .map((part) => part.trim())
            .filter(Boolean)
            .join(", ");
        }
        break;
      case "NOTE":
        if (!notes) notes = value;
        break;
    }
  }

  if (!firstName && !lastName) return [];
  return [{ firstName, lastName, title, companyName, email, phone, companyPhone: "", companyAddress, notes }];
}
