# NetLodge interaction, media and loading standards

These rules apply across student, landlord, agent and admin workspaces and the public marketplace.

## Action and navigation decisions

| User intent | Preferred interaction | Navigation rule |
|---|---|---|
| Inspect a document or photo | Compact inline preview; activate to open an accessible full-screen viewer | Never navigate away just to inspect media |
| Expand details, show filters, or reveal optional information | Inline expansion, popover, sheet or dialog | Keep the current route |
| Copy a link, code or reference | Copy in place with a brief success/error toast | Never redirect |
| Toggle a favourite, bookmark or setting | Update the control in place with optimistic/pending feedback where safe | Stay on the current page |
| Confirm a consequential or destructive action | Focus-managed confirmation dialog; explain the consequence | Stay on the current page |
| Complete a multi-step task such as booking or onboarding | Keep the task in its flow; preserve entered intent across authentication | Redirect only at an actual auth boundary, then return to the validated same-origin destination |
| Open a distinct resource or workspace | Navigate to its canonical route | Use a clear link or action label |
| Complete a task whose next step is another resource | Show success, then navigate to the next useful page | Redirect only when it advances the workflow |

Avoid redirecting after ordinary actions, failed requests, previews, copying, or simple state changes. A successful booking may navigate to the bookings area because that is the next task; failed booking attempts must retain the confirmation context so the user can retry.

## Authentication return paths

- Use `authHref()` when a public action requires sign-in or registration.
- Preserve the intended same-origin path and relevant query parameters (for example the room ID, booking intent and selected check-in date).
- Use `safeReturnTo()` at the destination boundary; reject absolute URLs, protocol-relative URLs, backslashes and auth-loop paths.
- Registration carries the validated destination into the email-verification callback. After authentication, return to the original task rather than always sending the user to a generic dashboard.
- Never accept a client-supplied external return URL.

## Media preview behavior

- Show a small preview in the context where the document or image belongs.
- Fetch private signed URLs only after the user requests a preview; do not expose storage paths.
- Opening a preview uses an accessible dialog/lightbox, keeps the underlying page context, and provides an obvious close action.
- Images use `object-contain` in the full-screen viewer so the original content is not cropped. PDFs use an embedded viewer where supported. Unknown formats get a safe open-document fallback.
- Keep gallery navigation available above the image expand target. Do not use `window.open` for routine private document inspection.

## Loading indicator sizing

Use the smallest indicator that accurately describes the loading scope:

| Scope | Size | Preferred treatment |
|---|---:|---|
| Icon-only button / tiny inline action | 12–16 px (`xs`) | Replace the action icon; disable only that control |
| Button / compact row | 16–20 px (`sm`) | Keep the label visible where space allows |
| Card, panel or section fetch | 24 px (`md`) | Center within that panel; keep the rest of the page usable |
| Authentication and verification waits | 16–20 px (`sm`) | Use the shared compact `LoadingIndicator`; avoid oversized branded loaders for these routine waits |
| Full-page initial load or route transition | 36–40 px (`lg`) | Use a branded/skeleton page shell only when the whole route is unavailable |

Prefer skeletons for predictable content layouts and spinners for indeterminate actions. Do not cover an entire page when one card or button is loading. Every loading state must have an accessible status label, prevent duplicate submission for the affected action, and return to an actionable error/retry state on failure.

## Accessibility and resilience

- Dialogs must have a title/description, keyboard close behavior, focus management and a visible close control.
- Buttons must communicate their action; icon-only controls need accessible labels.
- Preserve user-entered form state on recoverable failures.
- Keep server authorization authoritative. A hidden or disabled client control is not an authorization boundary.
