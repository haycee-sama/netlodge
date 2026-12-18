import { createHmac, timingSafeEqual } from "node:crypto";

function decodeSignature(signature: string, expectedLength: number): Buffer[] {
  const candidates: Buffer[] = [];
  if (/^[a-f0-9]{128}$/i.test(signature)) candidates.push(Buffer.from(signature, "hex"));
  const base64 = Buffer.from(signature, "base64");
  if (base64.length === expectedLength) candidates.push(base64);
  return candidates;
}

/** Termii signs the exact raw JSON body with HMAC-SHA512. */
export function verifyTermiiWebhookSignature(rawBody: string, signature: string, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac("sha512", secret).update(rawBody, "utf8").digest();
  return decodeSignature(signature.trim(), expected.length).some((candidate) =>
    candidate.length === expected.length && timingSafeEqual(expected, candidate),
  );
}
