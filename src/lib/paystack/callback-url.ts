/**
 * Build the Paystack return URL for the current deployment.
 *
 * Preview transactions must return to the Preview deployment that initiated
 * them, even when NEXT_PUBLIC_SITE_URL points at the production domain.
 * Local development falls back to the incoming request origin.
 */
export function getPaymentCallbackUrl(
  requestUrl: string,
  bookingId: string,
  env: { VERCEL_ENV?: string; VERCEL_URL?: string; NEXT_PUBLIC_SITE_URL?: string } = {
    VERCEL_ENV: process.env.VERCEL_ENV,
    VERCEL_URL: process.env.VERCEL_URL,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  },
): string {
  const previewOrigin =
    env.VERCEL_ENV === "preview" && env.VERCEL_URL
      ? `https://${env.VERCEL_URL}`
      : null;
  const configuredOrigin = env.NEXT_PUBLIC_SITE_URL
    ? new URL(env.NEXT_PUBLIC_SITE_URL).origin
    : null;
  const requestOrigin = new URL(requestUrl).origin;
  const origin = previewOrigin ?? configuredOrigin ?? requestOrigin;

  return new URL(`/student/bookings/${encodeURIComponent(bookingId)}/payment/callback`, origin).toString();
}
