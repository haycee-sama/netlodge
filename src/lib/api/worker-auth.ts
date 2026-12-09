import { timingSafeEqual } from "node:crypto";

/**
 * Authenticate the private notification worker.
 *
 * WORKER_SECRET is deliberately separate from SUPABASE_SECRET_KEY: the
 * database service credential must never double as an HTTP bearer secret.
 */
export function authenticateWorkerRequest(request: Request): boolean {
  const expected = process.env.WORKER_SECRET;
  const supplied = request.headers.get("x-worker-secret") ?? "";
  if (!expected || !supplied) return false;

  const expectedBytes = Buffer.from(expected, "utf8");
  const suppliedBytes = Buffer.from(supplied, "utf8");
  return suppliedBytes.length === expectedBytes.length &&
    timingSafeEqual(suppliedBytes, expectedBytes);
}
