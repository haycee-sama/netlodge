# Landlord inventory, property verification, referrals and discovery — execution plan

Branch: `feature/agent-delegated-operations`

## Product rules

### 1. Bulk room inventory
- A landlord can configure floors and room counts in one guided workflow.
- Each floor has a display label, integer level, optional description, and one or more rooms.
- Room numbering supports a prefix and starting number (for example, A-101 to A-112); manually edited names remain possible.
- Each floor has its own room count, prefix and starting number. Shared room defaults (type, capacity, rent, caution fee, legal fee and availability) apply across the batch; rooms can be edited individually after creation.
- A landlord can review a generated preview, edit individual room names/details, and submit once.
- The server validates all input and creates floors + rooms in one database transaction. Duplicate floor levels, duplicate room names, invalid amounts, and over-limit batches fail without partial writes.
- Existing rooms remain valid with no floor assignment until the landlord optionally organizes them.
- Initial limits: 20 floors, up to 100 rooms per floor, and 500 rooms per request; the server remains authoritative.
- Inventory creation does not publish a property or bypass verification.

### 2. Landlord and property verification
- Landlord identity is a one-time user-level case. Once approved, it is not re-requested for each property unless an authorized reviewer flags it for re-verification, the identity document expires, or fraud/compliance review requires it.
- Every property has its own verification case, its own required evidence set, its own document decisions, and its own review history.
- Property A approval never grants Property B approval.
- Property-level evidence is reviewed document by document. A rejected title/ownership, authority-to-let, utility/address, or other required property document gets a specific reason and only that evidence type can be replaced.
- A property cannot be published or publicly discovered unless its own property case is approved, its property listing status is published, and it satisfies all listing completeness rules.
- Identity approval is an eligibility prerequisite for property submission, not a substitute for property evidence.
- Agents can assist only within an active property delegation and cannot approve verification, claim ownership, or control landlord payouts/refunds.

### 3. Referrals — foundation only; reward policy remains configurable
- Student, landlord and agent accounts each receive one stable code and a shareable registration link.
- Attribution is immutable: one referred account can have at most one referrer. Self-referrals and attempts to overwrite an existing attribution are rejected.
- Capture the referral code before signup and bind it to the newly created profile after account creation, server-side.
- The referral dashboard shows the referred account, attribution date, signup state, and only the first qualifying successful booking.
- A qualifying booking is determined by the authoritative booking/payment lifecycle (payment confirmed and booking reaches the successful/confirmed state), not checkout initiation, a temporary hold, a failed payment, or a cancelled booking.
- Only the first qualifying booking per referred user is exposed as the referral conversion. Later bookings/renewals are not additional referral conversions and do not generate additional referral claims.
- Persist first qualifying booking ID/time as an immutable one-time conversion record with a unique constraint on referred user. Preserve the raw booking history for finance/audit but do not count subsequent bookings in referral conversion metrics.
- Reward calculation, rate (including the proposed 10%), eligibility threshold, reward type, and claim/payout rules remain disabled/configurable until product policy is decided. No automatic 10% commission or price reward is promised or accrued by this foundation.
- A referred user should be shown with privacy-safe identity (name/initials or masked email as policy allows); no unnecessary UUID or private profile data.

### 4. Search, property and room discovery
- Public search returns only published properties with that property's own approved verification status and only active, non-deleted, available units belonging to those properties.
- Never infer property approval from landlord identity approval or another property.
- Search filters must be server-side and consistent across pagination: location/university/neighbourhood, room type, price range, capacity, facilities, availability and sort order.
- Search UI: mobile-first filter sheet, visible active-filter chips, clear-all, result count, sort control, skeletons, useful empty/error states, and accessible keyboard/screen-reader labels.
- Property detail: image gallery, location context without exposing private exact address, verified status, property overview, facilities, room availability grouped by floor, and clear pricing/booking CTA.
- Room detail: responsive media gallery, concise facts, transparent price/fee breakdown, availability and terms, accessible booking action, and sticky mobile booking summary where appropriate.
- Preserve existing SEO metadata, canonical URLs, privacy boundaries, and existing booking/payment behavior.

## Delivery sequence and acceptance gates

1. **Inventory foundation (in progress):** floors table, unit-to-floor relation, atomic bulk RPC, API route, UI generator, preview and tests.
2. **Property verification:** audit and harden one-time landlord identity vs per-property evidence, reviewer APIs, applicant UI, approval/publication gate, and property-specific regression tests.
3. **Referral attribution:** audit signup capture, unique attribution, first successful booking qualification, dashboard API/UI for all three roles, and no later booking double-counting. Keep reward policy disabled.
4. **Discovery UX:** audit public search query and detail data contracts; improve mobile layouts, loading/empty/error states, filter correctness and public verification gates.
5. **Verification:** fresh migration replay, typecheck/lint/unit tests, authenticated TEST HTTP tests for landlord/agent/student/reviewer, and mobile/browser QA when preview deployment is available.

## Safety / rollout
- Do not run migrations against Production during this work.
- Do not deploy Vercel unless explicitly requested.
- Do not convert old properties to verified or expose them because their landlord is identity-verified.
- Do not issue or accrue referral rewards before the reward model is approved.
- Any legacy property with no property-specific approved case remains private until that property's own evidence is reviewed.


## Implementation status — 11 December 2026

### Implemented and applied to NetLodge TEST
- First-class `floors` table and `units.floor_id` composite property/floor relationship.
- Atomic bulk inventory RPC and landlord API; authenticated caller/RLS enforcement; duplicate level/name checks; maximum 20 floors, 100 rooms per floor and 500 rooms per request.
- Landlord bulk-inventory dialog with per-floor count/prefix/starting number and shared pricing/type/availability defaults.
- Landlord identity evidence separated from property evidence. Property cases require that property's proof of ownership or authority to let and proof of address.
- Property evidence upload, per-document review/rejection reason and targeted replacement flow.
- Explicit landlord publish action after that property's own verification approval and listing-completeness checks.
- Public RLS for properties, floors and units checks the property's own latest approved verification case; public units are available and non-deleted only.
- Referral links and referral attribution for Student, Landlord and Agent dashboards; registration passes the referral code as signup metadata and the auth trigger resolves it server-side.
- One immutable first-booking event per referred user, only after a confirmed booking and provider-verified successful payment. Later bookings cannot create another event. Referral rows are locked after the event so the undecided reward policy does not accrue the existing 10% path.
- Mobile search filters use a bottom sheet; property detail groups available rooms by floor; room detail has mobile booking controls.

### TEST observations
- The new migrations are present in the NetLodge TEST migration ledger. Production has not been changed.
- Current TEST data has no floor/room-floor assignments, referral records, first-booking events, or approved property cases to use as live end-to-end fixtures.
- Six legacy properties have a stored `published` status while their verification status is not approved. Public RLS currently excludes them because their own latest approved property case is missing; they must remain hidden until each property's evidence is reviewed. Do not bulk-mark them verified.
- TEST smoke checks exercised the bulk inventory RPC and property-case preparation in rollback-only transactions. An unauthorised Student was denied inventory creation.

### Still required before this work can be called release-ready
1. Obtain a completed CI run for the latest branch head. Earlier runs were cancelled while the branch was receiving follow-up commits; one earlier run exposed TypeScript errors, which have since been addressed.
2. Run authenticated HTTP acceptance with populated TEST fixtures for multiple floors, maximum/invalid batches, duplicate names/levels, atomic rollback, landlord identity approval, Property A approved while Property B remains hidden, document rejection/replacement/resubmission, and explicit publication.
3. Exercise referral signup attribution for all three roles and prove first paid booking is counted once, while a second booking in a later academic year does not add another event. Include invalid/self-referral and attribution overwrite attempts.
4. Browser-test search, property detail, room detail and landlord bulk inventory on mobile and desktop. The current Vercel preview build quota has prevented a fresh preview for this branch, so these screens have not been certified in a live browser in this task.
5. Verify legacy property rows and old referral records individually before any production rollout.

No reward rate, threshold, reward type or claim/payout rule is activated by this foundation. No Production migration, Vercel deployment, merge or real-money activity was performed.
