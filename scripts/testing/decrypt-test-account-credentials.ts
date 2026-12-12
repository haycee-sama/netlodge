import { createDecipheriv, createHash } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.test.local" });

const keyText = process.env.NETLODGE_TEST_CREDENTIALS_ENCRYPTION_KEY;
const input = process.argv[2];

if (!keyText || keyText.length < 32) {
  throw new Error(
    "Set NETLODGE_TEST_CREDENTIALS_ENCRYPTION_KEY in .env.test.local (same value as the GitHub TEST environment secret).",
  );
}
if (!input) {
  throw new Error(
    "Usage: bun run test:decrypt-accounts -- .local/netlodge-test-accounts-<timestamp>.json.enc",
  );
}

const envelope = JSON.parse(readFileSync(resolve(input), "utf8")) as {
  algorithm: string;
  keyDerivation: string;
  iv: string;
  authTag: string;
  ciphertext: string;
};

if (
  envelope.algorithm !== "aes-256-gcm" ||
  envelope.keyDerivation !== "sha256"
) {
  throw new Error("Unsupported or invalid credential envelope.");
}

const key = createHash("sha256").update(keyText, "utf8").digest();
const decipher = createDecipheriv(
  "aes-256-gcm",
  key,
  Buffer.from(envelope.iv, "base64"),
);
decipher.setAuthTag(Buffer.from(envelope.authTag, "base64"));

const plaintext = Buffer.concat([
  decipher.update(Buffer.from(envelope.ciphertext, "base64")),
  decipher.final(),
]);
const payload = JSON.parse(plaintext.toString("utf8")) as {
  environment: string;
  projectRef: string;
  accounts: unknown[];
};

if (
  payload.environment !== "TEST ONLY" ||
  payload.projectRef !== "mmepornkpjfuvsmbzrlg"
) {
  throw new Error("Decrypted file is not for the approved TEST project.");
}

const directory = resolve(".local");
mkdirSync(directory, { recursive: true, mode: 0o700 });
const output = resolve(directory, "netlodge-test-accounts-decrypted.json");
writeFileSync(output, plaintext, { mode: 0o600, flag: "wx" });
chmodSync(output, 0o600);

console.info(`Decrypted ${payload.accounts.length} TEST account credentials to ${output}`);
console.info("Keep this file private and delete it securely after use.");
