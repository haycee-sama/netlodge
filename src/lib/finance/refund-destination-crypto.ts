import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function getKey(): Buffer {
  const encoded = process.env.REFUND_DESTINATION_ENCRYPTION_KEY;
  if (!encoded) throw new Error("Refund destination encryption is not configured");
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new Error("REFUND_DESTINATION_ENCRYPTION_KEY must be a base64-encoded 32-byte key");
  return key;
}

export function encryptRefundAccountNumber(accountNumber: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getKey(), nonce);
  const ciphertext = Buffer.concat([cipher.update(accountNumber, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("hex"),
    nonce: nonce.toString("hex"),
    authTag: cipher.getAuthTag().toString("hex"),
    last4: accountNumber.slice(-4),
  };
}

export function decryptRefundAccountNumber(input: { ciphertext: string; nonce: string; authTag: string }): string {
  const decipher = createDecipheriv("aes-256-gcm", getKey(), Buffer.from(input.nonce, "hex"));
  decipher.setAuthTag(Buffer.from(input.authTag, "hex"));
  return Buffer.concat([decipher.update(Buffer.from(input.ciphertext, "hex")), decipher.final()]).toString("utf8");
}
