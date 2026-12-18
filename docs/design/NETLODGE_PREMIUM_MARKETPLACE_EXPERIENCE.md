# NetLodge Premium Marketplace Experience

## Product direction

**Premium Nigerian Living** — an internationally competitive Nigerian accommodation marketplace. The interface should feel editorial, trustworthy, warm and contemporary; it must not look like an Airbnb, Sonder, Booking.com or Amber clone.

The four references are design inputs, not templates:
- Airbnb: immersive property media, clear discovery, map/list exploration, calm interaction patterns.
- Sonder: curated visual storytelling, neighbourhood context, quality signals and useful details surfaced early.
- Booking.com: high-utility filters, clear inventory/room selection, explicit pricing and low-friction booking.
- Amber: student-first search, university discovery, verified inventory and student confidence.

## NetLodge visual identity

- Core palette: deep forest/emerald, warm ivory, ink, muted stone and restrained brass/amber.
- Use the existing NetLodge mark and wordmark. Do not redraw or distort the logo.
- Editorial display typography for major headlines; highly legible sans-serif for controls, pricing and dense information.
- Large authentic Nigerian accommodation photography; avoid generic stock travel imagery and overused gradients.
- Rounded geometry should be consistent and restrained. Use generous whitespace, clear hierarchy and strong contrast.
- Premium means clarity and quality, not excessive glass effects, shadows, badges or animation.
- Currency and financial values are NGN; retain kobo-safe backend pricing and format values consistently.

## Navigation architecture

Create a responsive public-site navigation system with:
- Desktop: compact sticky header; brand at left; primary destinations (Find a place, Universities, How it works); contextual secondary links (Safety, Help); right-side List your property and account actions.
- Search entry should be prominent without making every nav item compete with it.
- Active route indication, keyboard focus, escape-to-close and accessible mobile menu.
- Mobile: compact header plus a clear, thumb-friendly navigation treatment; avoid duplicating every desktop link in a crowded bar.
- Authenticated users retain role-aware dashboard destinations and sign-out behavior.
- Do not introduce a Manager role or alter authorization rules.

## Homepage

Rebuild the public landing page as a complete marketplace entry point:
1. Editorial hero with a confident student-housing promise and a visually distinctive Nigerian property image composition.
2. Search module that makes location/university, neighbourhood, accommodation type and budget easy to start with; advanced criteria remain discoverable.
3. University/city discovery with useful location context.
4. Curated and sponsored properties with clear sponsorship disclosure; only eligible verified inventory is presented as bookable.
5. Accommodation-type discovery.
6. Trust and verification explanation, including what is actually checked.
7. Student journey and landlord acquisition pathways.
8. Helpful FAQ and concise footer.

Do not fabricate listing counts, ratings, reviews, verification claims or availability. Preserve existing server-side homepage data and premium-placement rules.

## Search and discovery

- Keep list and map views, URL-backed filters, pagination, university/neighbourhood filtering and current data services.
- Improve hierarchy: persistent search summary, visible active filter chips, clear result count, sort control and responsive filter drawer/sidebar.
- Add relevant filters only when backed by existing data (budget, unit type, facilities, university, neighbourhood, verified status if query supports it).
- Search results should prioritize useful property facts: image, name, neighbourhood, distance/proximity where data exists, verification state, available room count and rent from.
- Keep empty, loading, stale-results and error states distinct and helpful.
- Do not imply map precision or distances unsupported by the stored data.

## Property and room details

Build on the premium detail work already on the feature branch:
- Property: immersive responsive gallery, strong identity/location, verification explanation, neighbourhood context, facilities, reviews only when genuine, available rooms grouped by floor and clear next action.
- Room: actual room media, capacity and layout, facilities, furnishing, occupancy rules, availability, booking terms and complete NGN cost breakdown.
- Keep room/property availability authoritative on the server. Keep booking, payment, fee calculation, ownership and access checks unchanged.
- Never display a room as bookable when it is unavailable, unverified or otherwise ineligible.

## Motion, loading and interaction

Create a recognizable NetLodge motion language rather than copying another brand's loader:
- Reuse the existing NetLodge mark and loader concepts; refine timing and context-specific sizing.
- Initial route transitions: restrained mark reveal or subtle progress indicator; avoid delaying content behind decorative splash screens.
- Search: skeleton cards matching final geometry, lightweight filter drawer transitions and clear pending state.
- Gallery: responsive image transitions, accessible lightbox controls, swipe on touch, keyboard navigation and reduced-motion support.
- Cards: subtle image zoom/lift on hover only where appropriate; preserve touch usability.
- Buttons: clear pressed, focus, pending and disabled states; never fake success.
- Respect prefers-reduced-motion globally. No flashing, forced parallax or long animations.
- Avoid layout shift: reserve image dimensions and skeleton geometry.

## Quality and accessibility gates

- Mobile-first at 360px and above; verify tablet and wide desktop.
- WCAG-conscious contrast, semantic landmarks, visible focus, labels, keyboard access and reduced motion.
- Keep server components/server-side data fetching where currently used; avoid moving private data to the client.
- No new dependency unless a clear gap exists and compatibility is checked.
- Preserve translations/i18n, theme behavior, SEO metadata, canonical URLs and existing route contracts.
- No migrations or changes to booking/payment/authorization logic as part of this visual redesign.
- Run typecheck, lint, targeted tests and production build; inspect preview at mobile and desktop before considering the work complete.

## Delivery approach

1. Navigation and shared visual/motion foundations.
2. Homepage redesign.
3. Search and discovery redesign.
4. Property and room detail alignment.
5. Responsive/accessibility/performance polish and regression testing.

Work on a feature branch and preview only. Keep the pull request draft until exact-head checks and visual review pass. Do not merge or deploy to Production without explicit approval.
