import { test } from "node:test";
import assert from "node:assert/strict";
import {
  amountInWords,
  csvField,
  detectUploadType,
  formatVoucherNumber,
  sequenceKeyForYear,
  sumItemCents,
  MAX_UPLOAD_BYTES,
} from "../src/lib/payment-vouchers/format";

test("voucher numbers are PV-YYYY-NNN, padded to 3 and growing past 999", () => {
  assert.equal(formatVoucherNumber(2027, 1), "PV-2027-001");
  assert.equal(formatVoucherNumber(2027, 42), "PV-2027-042");
  assert.equal(formatVoucherNumber(2027, 1234), "PV-2027-1234");
  assert.equal(sequenceKeyForYear(2027), "PV-2027");
});

test("amount in words, Malaysian voucher style", () => {
  assert.equal(amountInWords(0), "Ringgit Malaysia Zero Only");
  assert.equal(amountInWords(100), "Ringgit Malaysia One Only");
  assert.equal(amountInWords(1), "Ringgit Malaysia Zero and Cents One Only");
  assert.equal(amountInWords(125030), "Ringgit Malaysia One Thousand Two Hundred Fifty and Cents Thirty Only");
  assert.equal(amountInWords(930000), "Ringgit Malaysia Nine Thousand Three Hundred Only");
  assert.equal(amountInWords(2660000), "Ringgit Malaysia Twenty-Six Thousand Six Hundred Only");
  assert.equal(amountInWords(100000099), "Ringgit Malaysia One Million and Cents Ninety-Nine Only");
  assert.equal(amountInWords(1101500), "Ringgit Malaysia Eleven Thousand Fifteen Only");
  assert.equal(amountInWords(999999999999), "Ringgit Malaysia Nine Billion Nine Hundred Ninety-Nine Million Nine Hundred Ninety-Nine Thousand Nine Hundred Ninety-Nine and Cents Ninety-Nine Only");
  assert.throws(() => amountInWords(-1));
  assert.throws(() => amountInWords(1.5));
});

test("line items sum in cents with no float drift", () => {
  assert.equal(sumItemCents(["0.10", "0.20"]), 30);
  assert.equal(sumItemCents(["1500", "2,500.50".replace(",", "")]), 400050);
  assert.equal(sumItemCents([]), 0);
});

test("CSV fields are quoted and formula-injection safe", () => {
  assert.equal(csvField("plain"), "plain");
  assert.equal(csvField('a "quote", here'), '"a ""quote"", here"');
  assert.equal(csvField("line\nbreak"), '"line\nbreak"');
  assert.equal(csvField("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvField("+60123"), "'+60123");
  assert.equal(csvField("-5"), "'-5");
  assert.equal(csvField("@x"), "'@x");
  assert.equal(csvField(null), "");
  assert.equal(csvField(12.5), "12.5");
});

test("uploads are recognised by their bytes, not their name", () => {
  const pdf = Buffer.from("%PDF-1.7\n...");
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
  const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);
  const html = Buffer.from("<html><script>alert(1)</script>");
  assert.equal(detectUploadType(pdf), "application/pdf");
  assert.equal(detectUploadType(png), "image/png");
  assert.equal(detectUploadType(jpg), "image/jpeg");
  assert.equal(detectUploadType(webp), "image/webp");
  assert.equal(detectUploadType(html), null);
  assert.equal(detectUploadType(Buffer.alloc(0)), null);
  assert.equal(MAX_UPLOAD_BYTES, 5 * 1024 * 1024);
});
