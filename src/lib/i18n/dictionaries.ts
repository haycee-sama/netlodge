// ─── NetLodge translation dictionaries ───────────────────────────────
// Keys are grouped by domain (nav, footer, hero, home, search, properties,
// propertyDetail, roomDetail, universities, howItWorks, safety, help,
// contact, auth, booking, common).
//
// Translation rules:
//   1. Translate meaning, not words. Use natural idioms in each language.
//   2. Keep brand names (NetLodge, Paystack, UNILAG, UNN) untranslated.
//   3. Keep common Nigerian tech terms (Wi-Fi, CCTV, Dashboard, Email)
//      either untranslated or in their widely-used local form.
//   4. Placeholders like {n}, {shortName}, {x}, {y} must be preserved.

export type Locale = "en" | "ig" | "yo" | "ha";

export const LOCALES: { value: Locale; label: string; nativeLabel: string }[] = [
  { value: "en", label: "English", nativeLabel: "English" },
  { value: "ig", label: "Igbo", nativeLabel: "Igbo" },
  { value: "yo", label: "Yoruba", nativeLabel: "Yorùbá" },
  { value: "ha", label: "Hausa", nativeLabel: "Hausa" },
];

export type TranslationKey =
  // Navigation
  | "nav.search"
  | "nav.universities"
  | "nav.properties"
  | "nav.howItWorks"
  | "nav.safety"
  | "nav.help"
  | "nav.signIn"
  | "nav.getStarted"
  | "nav.dashboard"
  | "nav.signOut"
  | "nav.viewSite"
  | "nav.goToDashboard"
  | "nav.signedInAs"
  | "nav.settings"
  | "nav.signingOut"
  | "nav.openMenu"
  | "nav.closeMenu"
  | "nav.navigationMenu"
  | "nav.primaryNav"
  | "roomDetail.bookingFailed"
  | "roomDetail.couldNotCreateBooking"
  | "roomDetail.signInRealAccount"
  | "roomDetail.dragToLook"
  | "roomDetail.video"
  | "roomDetail.tour360"
  | "propertyDetail.couldNotStartConversation"
  | "propertyDetail.couldNotUpdateSaved"
  | "propertyDetail.removedFromSaved"
  | "universityDetail.neighbourhoods.title"
  | "universityDetail.properties.title"
  | "universityDetail.properties.empty.desc"
  | "hero.servingArea"
  | "hero.stats.availableRooms"
  | "hero.search.advancedFilters"
  | "hero.search.searchButton"
  | "legal.eyebrow"
  | "legal.cookies.title"
  | "legal.cookies.description"
  | "legal.privacy.title"
  | "legal.privacy.description"
  | "legal.terms.title"
  | "legal.terms.description"
  | "propertyDetail.floors"
  | "propertyDetail.totalUnits"
  | "propertyDetail.availableUnits"
  | "propertyDetail.breadcrumb"
  | "propertyDetail.home"
  | "propertyDetail.eachUnitBookable"
  | "propertyDetail.buildingWideFacilities"
  | "propertyDetail.addressSharedAfterBooking"
  | "roomDetail.bookingTerms"
  | "roomDetail.unitCurrently"
  | "roomDetail.furnishing"
  | "roomDetail.noPhotos.title"
  | "roomDetail.noPhotos.desc"
  | "roomDetail.capacity"
  | "roomDetail.size"
  | "roomDetail.person"
  | "roomDetail.people"
  | "roomDetail.previous"
  | "roomDetail.next"
  | "error.title"
  | "error.description"
  | "error.retry"
  | "hero.search.ariaLabel"
  | "hero.search.placeholder"
  | "hero.search.budget"
  | "common.unit"
  | "nav.agent.assignments"
  | "nav.agent.bankDetails"
  | "nav.agent.commissions"
  | "nav.agent.dashboard"
  | "nav.agent.enquiries"
  | "nav.agent.notifications"
  | "nav.agent.profile"
  | "nav.agent.payouts"
  | "nav.agent.verification"
  | "nav.agent.bookings"
  | "nav.agent.messages"
  | "nav.agent.support"
  | "nav.agent.properties"
  | "nav.agent.referrals"
  | "nav.agent.settings"
  | "nav.financeAdmin.auditTrail"
  | "nav.financeAdmin.bankAccounts"
  | "nav.financeAdmin.commissionList"
  | "nav.financeAdmin.commissions"
  | "nav.financeAdmin.disputes"
  | "nav.financeAdmin.journal"
  | "nav.financeAdmin.modifications"
  | "nav.financeAdmin.payments"
  | "nav.financeAdmin.payouts"
  | "nav.financeAdmin.reconciliation"
  | "nav.financeAdmin.refunds"
  | "nav.financeAdmin.reports"
  | "nav.financeAdmin.transactions"
  | "nav.group.account"
  | "nav.group.configuration"
  | "nav.group.marketplaceOversight"
  | "nav.group.operations"
  | "nav.group.platform"
  | "nav.group.submissions"
  | "nav.group.trustSystem"
  | "nav.group.workspace"
  | "nav.landlord.availability"
  | "nav.landlord.bookings"
  | "nav.landlord.dashboard"
  | "nav.landlord.getStarted"
  | "nav.landlord.notifications"
  | "nav.landlord.payouts"
  | "nav.landlord.pricing"
  | "nav.landlord.profile"
  | "nav.landlord.properties"
  | "nav.landlord.reports"
  | "nav.landlord.settings"
  | "nav.landlord.staff"
  | "nav.landlord.bankDetails"
  | "nav.landlord.messages"
  | "nav.landlord.reviews"
  | "nav.landlord.support"
  | "nav.landlord.referrals"
  | "nav.landlord.transactions"
  | "nav.landlord.verification"
  | "nav.student.bookings"
  | "nav.student.dashboard"
  | "nav.student.findAccommodation"
  | "nav.student.kyc"
  | "nav.student.messages"
  | "nav.student.maintenance"
  | "nav.student.notifications"
  | "nav.student.payments"
  | "nav.student.profile"
  | "nav.student.refunds"
  | "nav.student.referrals"
  | "nav.student.saved"
  | "nav.student.security"
  | "nav.student.settings"
  | "nav.student.support"
  | "nav.superAdmin.announcements"
  | "nav.superAdmin.loginEvents"
  | "nav.superAdmin.loginAlerts"
  | "nav.superAdmin.fraudDetection"
  | "nav.superAdmin.smsLog"
  | "nav.superAdmin.analyticsOverview"
  | "nav.superAdmin.feeConfig"
  | "nav.superAdmin.dsar"
  | "nav.superAdmin.verificationOverview"
  | "nav.superAdmin.financeOverview"
  | "nav.superAdmin.supportOverview"
  | "nav.superAdmin.verificationEscalations"
  | "nav.superAdmin.supportEscalations"
  | "nav.superAdmin.landlordReviews"
  | "nav.superAdmin.propertyReviews"
  | "nav.superAdmin.auditLogs"
  | "nav.superAdmin.commissions"
  | "nav.superAdmin.facilities"
  | "nav.superAdmin.finance"
  | "nav.superAdmin.integrations"
  | "nav.superAdmin.locations"
  | "nav.superAdmin.overview"
  | "nav.superAdmin.rolesPermissions"
  | "nav.superAdmin.security"
  | "nav.superAdmin.staff"
  | "nav.superAdmin.support"
  | "nav.superAdmin.systemHealth"
  | "nav.superAdmin.testimonials"
  | "nav.superAdmin.universities"
  | "nav.superAdmin.users"
  | "nav.superAdmin.verifications"
  | "nav.supportStaff.conversations"
  | "nav.supportStaff.customers"
  | "nav.supportStaff.escalations"
  | "nav.supportStaff.knowledgeBase"
  | "nav.supportStaff.reports"
  | "nav.supportStaff.tickets"
  | "nav.verificationOfficer.decisionHistory"
  | "nav.verificationOfficer.escalations"
  | "nav.verificationOfficer.landlords"
  | "nav.verificationOfficer.properties"
  | "nav.verificationOfficer.reviewQueue"
  | "nav.verificationOfficer.roomEvidence"
  | "nav.verificationOfficer.studentKyc"
  | "shell.dashboard"
  | "shell.mainNav"
  | "shell.openMenu"
  | "shell.profile"
  | "shell.settings"
  | "shell.signOut"
  | "shell.signingOut"
  | "shell.viewSite"
  | "common.maintenance.booking"
  | "common.maintenance.cat.appliance"
  | "common.maintenance.cat.cleanliness"
  | "common.maintenance.cat.electrical"
  | "common.maintenance.cat.other"
  | "common.maintenance.cat.pestControl"
  | "common.maintenance.cat.plumbing"
  | "common.maintenance.cat.security"
  | "common.maintenance.cat.structural"
  | "common.maintenance.category"
  | "common.maintenance.couldNotLoad"
  | "common.maintenance.couldNotSubmit"
  | "common.maintenance.couldNotUpdate"
  | "common.maintenance.descLandlord"
  | "common.maintenance.descStudent"
  | "common.maintenance.descriptionLabel"
  | "common.maintenance.descriptionPlaceholder"
  | "common.maintenance.eyebrowLandlord"
  | "common.maintenance.eyebrowStudent"
  | "common.maintenance.fillRequired"
  | "common.maintenance.markResolved"
  | "common.maintenance.markedAs"
  | "common.maintenance.newRequest"
  | "common.maintenance.noRequests.descLandlord"
  | "common.maintenance.noRequests.descStudentHasBooking"
  | "common.maintenance.noRequests.descStudentNoBooking"
  | "common.maintenance.noRequests.title"
  | "common.maintenance.prio.high"
  | "common.maintenance.prio.low"
  | "common.maintenance.prio.medium"
  | "common.maintenance.prio.urgent"
  | "common.maintenance.priority"
  | "common.maintenance.reportIssueDesc"
  | "common.maintenance.reportIssueTitle"
  | "common.maintenance.requestSubmittedDesc"
  | "common.maintenance.requestSubmittedTitle"
  | "common.maintenance.resolution"
  | "common.maintenance.resolutionNotesPrompt"
  | "common.maintenance.resolvedAt"
  | "common.maintenance.selectBooking"
  | "common.maintenance.selectValidBooking"
  | "common.maintenance.startWorking"
  | "common.maintenance.submitRequest"
  | "common.maintenance.title"
  | "common.maintenance.titleLabel"
  | "common.maintenance.titlePlaceholder"
  | "common.maintenance.urgent"
  | "common.messaging.conversations"
  | "common.messaging.couldNotLoadConversations"
  | "common.messaging.couldNotLoadMessages"
  | "common.messaging.couldNotSend"
  | "common.messaging.descLandlord"
  | "common.messaging.descStudent"
  | "common.messaging.eyebrow"
  | "common.messaging.noConversations"
  | "common.messaging.noMessagesYet"
  | "common.messaging.selectConversation.desc"
  | "common.messaging.selectConversation.title"
  | "common.messaging.signInPrompt"
  | "common.messaging.title"
  | "common.messaging.typePlaceholder"
  | "common.notifications.allCaughtUp"
  | "common.notifications.allMarkedRead"
  | "common.notifications.couldNotMarkAll"
  | "common.notifications.couldNotMarkRead"
  | "common.notifications.eyebrow"
  | "common.notifications.markAllRead"
  | "common.notifications.markAsRead"
  | "common.notifications.new"
  | "common.notifications.noNotifications.desc"
  | "common.notifications.noNotifications.title"
  | "common.notifications.signInPrompt"
  | "common.notifications.title"
  | "common.notifications.unreadDesc.plural"
  | "common.notifications.unreadDesc.singular"
  | "common.notifications.view"
  | "common.profile.bio"
  | "common.profile.bioPlaceholder"
  | "common.profile.couldNotLoad"
  | "common.profile.couldNotSave"
  | "common.profile.description"
  | "common.profile.email"
  | "common.profile.emailHelp"
  | "common.profile.eyebrow"
  | "common.profile.firstName"
  | "common.profile.lastName"
  | "common.profile.phone"
  | "common.profile.saveChanges"
  | "common.profile.saved"
  | "common.profile.saving"
  | "common.profile.signInPrompt"
  | "common.profile.title"
  | "common.settings.account"
  | "common.settings.appearance"
  | "common.settings.colourTheme"
  | "common.settings.colourThemeDesc"
  | "common.settings.couldNotLoadPrefs"
  | "common.settings.currency"
  | "common.settings.currencyNgn"
  | "common.settings.description"
  | "common.settings.eyebrow"
  | "common.settings.language"
  | "common.settings.locale"
  | "common.settings.notif.digestDesc"
  | "common.settings.notif.digestLabel"
  | "common.settings.notif.emailDesc"
  | "common.settings.notif.emailLabel"
  | "common.settings.notif.pushDesc"
  | "common.settings.notif.pushLabel"
  | "common.settings.notif.smsDesc"
  | "common.settings.notif.smsLabel"
  | "common.settings.notif.urgentDesc"
  | "common.settings.notif.urgentLabel"
  | "common.settings.notifications"
  | "common.settings.role"
  | "common.settings.title"
  | "landlord.bookings.description"
  | "landlord.bookings.eyebrow"
  | "landlord.bookings.noBookings.desc"
  | "landlord.bookings.noBookings.title"
  | "landlord.bookings.signInPrompt"
  | "landlord.bookings.title"
  | "landlord.dashboard.activity"
  | "landlord.dashboard.addProperty"
  | "landlord.dashboard.addPropertyDesc"
  | "landlord.dashboard.allProperties"
  | "landlord.dashboard.available"
  | "landlord.dashboard.checkVerification"
  | "landlord.dashboard.couldNotLoad"
  | "landlord.dashboard.description"
  | "landlord.dashboard.due"
  | "landlord.dashboard.eyebrow"
  | "landlord.dashboard.manageRooms"
  | "landlord.dashboard.needsAttention"
  | "landlord.dashboard.noBookings.desc"
  | "landlord.dashboard.noBookings.title"
  | "landlord.dashboard.noPendingPayments"
  | "landlord.dashboard.noProperties.desc"
  | "landlord.dashboard.noProperties.title"
  | "landlord.dashboard.occupancy"
  | "landlord.dashboard.occupancyHint"
  | "landlord.dashboard.occupancyLabel"
  | "landlord.dashboard.occupied"
  | "landlord.dashboard.payoutsDesc"
  | "landlord.dashboard.pendingBooking.plural"
  | "landlord.dashboard.pendingBooking.singular"
  | "landlord.dashboard.pendingRevenue"
  | "landlord.dashboard.pendingRevenueHint"
  | "landlord.dashboard.pendingVerification.plural"
  | "landlord.dashboard.pendingVerification.singular"
  | "landlord.dashboard.portfolio"
  | "landlord.dashboard.quickActions"
  | "landlord.dashboard.recentBookings"
  | "landlord.dashboard.revenueHint.plural"
  | "landlord.dashboard.revenueHint.singular"
  | "landlord.dashboard.signInPrompt"
  | "landlord.dashboard.title"
  | "landlord.dashboard.total"
  | "landlord.dashboard.totalRevenue"
  | "landlord.dashboard.totalUnits"
  | "landlord.dashboard.transactionsDesc"
  | "landlord.dashboard.unitsHint.plural"
  | "landlord.dashboard.unitsHint.singular"
  | "landlord.dashboard.verificationDescAllVerified"
  | "landlord.dashboard.verificationDescPending"
  | "landlord.dashboard.viewAll"
  | "landlord.dashboard.viewBookings"
  | "landlord.dashboard.yourProperties"
  | "landlord.payouts.bank"
  | "landlord.payouts.description"
  | "landlord.payouts.eyebrow"
  | "landlord.payouts.fee"
  | "landlord.payouts.gross"
  | "landlord.payouts.grossVolume"
  | "landlord.payouts.inProgress"
  | "landlord.payouts.noPayouts.desc"
  | "landlord.payouts.noPayouts.title"
  | "landlord.payouts.pending"
  | "landlord.payouts.platformFees"
  | "landlord.payouts.scheduled"
  | "landlord.payouts.settled"
  | "landlord.payouts.settledAt"
  | "landlord.payouts.settledCount.plural"
  | "landlord.payouts.settledCount.singular"
  | "landlord.payouts.signInPrompt"
  | "landlord.payouts.title"
  | "landlord.profile.businessDetails"
  | "landlord.profile.businessName"
  | "landlord.profile.businessNamePlaceholder"
  | "landlord.profile.description"
  | "landlord.profile.displayName"
  | "landlord.profile.landlordBadge"
  | "landlord.profile.officeAddress"
  | "landlord.profile.officeAddressPlaceholder"
  | "landlord.profile.rcNumber"
  | "landlord.profile.rcNumberPlaceholder"
  | "landlord.profile.saveProfile"
  | "landlord.profile.title"
  | "landlord.properties.available"
  | "landlord.properties.couldNotLoad"
  | "landlord.properties.description"
  | "landlord.properties.eyebrow"
  | "landlord.properties.noProperties.desc"
  | "landlord.properties.noProperties.title"
  | "landlord.properties.searchPlaceholder"
  | "landlord.properties.signInPrompt"
  | "landlord.properties.title"
  | "landlord.properties.units"
  | "landlord.settings.dark"
  | "landlord.settings.description"
  | "landlord.settings.light"
  | "landlord.settings.notif.digestDesc"
  | "landlord.settings.notif.emailDesc"
  | "landlord.settings.notif.pushDesc"
  | "landlord.settings.system"
  | "landlord.transactions.couldNotLoad"
  | "landlord.transactions.description"
  | "landlord.transactions.exportCsv"
  | "landlord.transactions.eyebrow"
  | "landlord.transactions.grossReceived"
  | "landlord.transactions.netBeforeFee"
  | "landlord.transactions.noTransactions.desc"
  | "landlord.transactions.noTransactions.title"
  | "landlord.transactions.paymentFees"
  | "landlord.transactions.receipt"
  | "landlord.transactions.receiptPdf"
  | "landlord.transactions.signInPrompt"
  | "landlord.transactions.title"
  | "shell.couldNotSignOut"
  | "shell.couldNotSignOutDesc"
  | "student.bookings.bookedAt"
  | "student.bookings.checkIn"
  | "student.bookings.checkOut"
  | "student.bookings.couldNotLoad"
  | "student.bookings.description"
  | "student.bookings.eyebrow"
  | "student.bookings.noBookings.desc"
  | "student.bookings.paidInFull"
  | "student.bookings.signInPrompt"
  | "student.bookings.title"
  | "student.dashboard.activeBookings"
  | "student.dashboard.allSettled"
  | "student.dashboard.awaitingPayment"
  | "student.dashboard.bookingAwaiting.plural"
  | "student.dashboard.bookingAwaiting.singular"
  | "student.dashboard.bookingAwaitingDesc.plural"
  | "student.dashboard.bookingAwaitingDesc.singular"
  | "student.dashboard.browseProperties"
  | "student.dashboard.completeProfile"
  | "student.dashboard.completeProfileAction"
  | "student.dashboard.completeProfileDesc"
  | "student.dashboard.couldNotLoad"
  | "student.dashboard.eyebrow"
  | "student.dashboard.getSupport"
  | "student.dashboard.holdExpired"
  | "student.dashboard.new"
  | "student.dashboard.noBookings.desc"
  | "student.dashboard.noBookings.title"
  | "student.dashboard.outstanding"
  | "student.dashboard.paid"
  | "student.dashboard.payNow"
  | "student.dashboard.paymentHistory"
  | "student.dashboard.recentBookings"
  | "student.dashboard.recentNotifications"
  | "student.dashboard.recentPayments"
  | "student.dashboard.savedProperties"
  | "student.dashboard.searchAccommodation"
  | "student.dashboard.signInPrompt"
  | "student.dashboard.title"
  | "student.dashboard.totalPaid"
  | "student.dashboard.viewAll"
  | "student.dashboard.welcome"
  | "student.dashboard.welcomeDesc"
  | "student.payments.awaiting"
  | "student.payments.backendVerified"
  | "student.payments.bookingRef"
  | "student.payments.couldNotLoad"
  | "student.payments.description"
  | "student.payments.downloadReceipt"
  | "student.payments.fee"
  | "student.payments.gateway"
  | "student.payments.noPayments.desc"
  | "student.payments.noPayments.title"
  | "student.payments.paidThisYear"
  | "student.payments.pendingPayments"
  | "student.payments.reason"
  | "student.payments.signInPrompt"
  | "student.payments.successfulPayments.plural"
  | "student.payments.successfulPayments.singular"
  | "student.payments.title"
  | "student.saved.couldNotRemove"
  | "student.saved.description"
  | "student.saved.eyebrow"
  | "student.saved.noSaved.desc"
  | "student.saved.noSaved.title"
  | "student.saved.priceOnRequest"
  | "student.saved.remove"
  | "student.saved.removedToast"
  | "student.saved.savedAt"
  | "student.saved.signInPrompt"
  | "student.saved.title"
  // Footer
  | "footer.discover"
  | "footer.trustSafety"
  | "footer.forLandlords"
  | "footer.support"
  | "footer.searchAccommodation"
  | "footer.verification"
  | "footer.bookingSafety"
  | "footer.reportListing"
  | "footer.privacyPolicy"
  | "footer.listAProperty"
  | "footer.landlordGuide"
  | "footer.termsOfService"
  | "footer.helpCentre"
  | "footer.contactUs"
  | "footer.cookiePolicy"
  | "footer.description"
  | "footer.copyright"
  | "footer.verificationNote"
  // Hero
  | "hero.titlePrefix"
  | "hero.titleHighlight"
  | "hero.titleSuffix"
  | "hero.findYourKind"
  | "hero.popularUniversities"
  | "hero.howItWorks"
  | "hero.browseAll"
  | "hero.viewAll"
  | "hero.title"
  | "hero.subtitle"
  | "hero.browse"
  | "hero.listProperty"
  | "hero.stats.verifiedProperties"
  | "hero.stats.availableRooms"
  | "hero.stats.universities"
  // Homepage sections
  | "home.whereWeAre.eyebrow"
  | "home.whereWeAre.title"
  | "home.whereWeAre.viewAll"
  | "home.whereWeAre.verified"
  | "home.whereWeAre.pending"
  | "home.whereWeAre.listings"
  | "home.categories.eyebrow"
  | "home.categories.title"
  | "home.categories.subtitle"
  | "home.categories.selfContain"
  | "home.categories.singleRoom"
  | "home.categories.sharedRoom"
  | "home.categories.bedSpace"
  | "home.categories.apartment"
  | "home.categories.studio"
  | "home.benefits.eyebrow"
  | "home.benefits.title"
  | "home.benefits.subtitle"
  | "home.benefits.verifiedListing.title"
  | "home.benefits.verifiedListing.desc"
  | "home.benefits.bookActualRoom.title"
  | "home.benefits.bookActualRoom.desc"
  | "home.benefits.holdBeforePay.title"
  | "home.benefits.holdBeforePay.desc"
  | "home.benefits.transparentPricing.title"
  | "home.benefits.transparentPricing.desc"
  | "home.faqs.eyebrow"
  | "home.faqs.title"
  | "home.faqs.subtitle"
  | "home.faqs.q1"
  | "home.faqs.a1"
  | "home.faqs.q2"
  | "home.faqs.a2"
  | "home.faqs.q3"
  | "home.faqs.a3"
  | "home.faqs.q4"
  | "home.faqs.a4"
  | "home.faqs.q5"
  | "home.faqs.a5"
  | "home.faqs.q6"
  | "home.faqs.a6"
  | "home.trust.eyebrow"
  | "home.trust.title"
  | "home.trust.subtitle"
  | "home.trust.step1.title"
  | "home.trust.step1.desc"
  | "home.trust.step2.title"
  | "home.trust.step2.desc"
  | "home.featuredProperty.view"
  | "home.featured.eyebrow"
  | "home.featured.title"
  | "home.featured.description"
  | "home.featured.viewAll"
  | "home.featured.emptyState"
  | "home.featured.sponsored"
  | "home.featured.placement"
  | "home.fresh.eyebrow"
  | "home.fresh.title"
  | "home.fresh.description"
  | "home.fresh.ariaLabel"
  | "home.studentBenefits.eyebrow"
  | "home.studentBenefits.title"
  | "home.studentBenefits.description"
  | "home.studentBenefits.builtForCampus.title"
  | "home.studentBenefits.builtForCampus.desc"
  | "home.studentBenefits.safeHolds.title"
  | "home.studentBenefits.safeHolds.desc"
  | "home.studentBenefits.honestListings.title"
  | "home.studentBenefits.honestListings.desc"
  | "home.studentBenefits.realSupport.title"
  | "home.studentBenefits.realSupport.desc"
  | "home.studentBenefits.createAccount"
  | "home.landlordCta.eyebrow"
  | "home.landlordCta.title"
  | "home.landlordCta.description"
  | "home.landlordCta.feature1"
  | "home.landlordCta.feature2"
  | "home.landlordCta.feature3"
  | "home.landlordCta.feature4"
  | "home.landlordCta.startListing"
  | "home.landlordCta.guide"
  | "home.howItWorksCta.title"
  | "home.howItWorksCta.description"
  | "home.howItWorksCta.browse"
  | "home.howItWorksCta.howItWorks"
  | "home.testimonials.eyebrow"
  | "home.testimonials.title"
  | "home.testimonials.description"
  // Search page
  | "search.eyebrow"
  | "search.title"
  | "search.description"
  | "search.placeholder"
  | "search.sortBy"
  | "search.sortRelevance"
  | "search.sortPriceAsc"
  | "search.sortPriceDesc"
  | "search.sortNewest"
  | "search.university"
  | "search.anyUniversity"
  | "search.neighbourhood"
  | "search.anyNeighbourhood"
  | "search.annualRent"
  | "search.min"
  | "search.max"
  | "search.unitType"
  | "search.facilities"
  | "search.resetAll"
  | "search.filters"
  | "search.activeCount"
  | "search.searching"
  | "search.resultsCount"
  | "search.pagination"
  | "search.filterByUniversity"
  | "search.filterByNeighbourhood"
  | "search.minAnnualRent"
  | "search.maxAnnualRent"
  | "search.searchProperties"
  | "search.sortProperties"
  | "search.unavailable.title"
  | "search.unavailable.description"
  | "search.retry"
  | "search.previousResults"
  | "propertyDetail.loading"
  | "propertyDetail.viewImage"
  | "propertyDetail.unitImage"
  | "roomDetail.loading"
  | "roomDetail.videoAlt"
  | "roomDetail.panoramaAlt"
  | "roomDetail.photoAlt"
  | "roomDetail.expandPhoto"
  | "roomDetail.viewMedia"
  | "roomDetail.fullScreenPreview"
  | "theme.light"
  | "theme.dark"
  | "theme.system"
  | "theme.ariaLabel"
  | "theme.nextMode"
  | "language.ariaLabel"
  | "language.menuLabel"
  | "properties.error.description"
  | "properties.loading"
  | "properties.updating"
  | "properties.previousResults"
  | "search.resultSingular"
  | "search.clearFilters"
  | "search.listView"
  | "search.mapView"
  | "search.noMatches.title"
  | "search.noMatches.description"
  // Properties list page
  | "properties.eyebrow"
  | "properties.title"
  | "properties.description"
  | "properties.placeholder"
  | "properties.allUniversities"
  | "properties.error.title"
  | "properties.retry"
  | "properties.empty.title"
  | "properties.empty.description"
  | "properties.showing"
  | "properties.previous"
  | "properties.next"
  | "properties.pageOf"
  | "properties.landlordCta.prefix"
  | "properties.landlordCta.action"
  // Property detail page
  | "propertyDetail.notFound.title"
  | "propertyDetail.notFound.description"
  | "propertyDetail.aboutProperty"
  | "propertyDetail.facilities"
  | "propertyDetail.floorsAndRooms"
  | "propertyDetail.location"
  | "propertyDetail.reviews"
  | "propertyDetail.availableRooms"
  | "propertyDetail.fromPrice"
  | "propertyDetail.viewRooms"
  | "propertyDetail.viewRoom"
  | "propertyDetail.browseRooms"
  | "propertyDetail.noRooms.title"
  | "propertyDetail.noRooms.description"
  | "propertyDetail.similarProperties"
  | "propertyDetail.save"
  | "propertyDetail.saved"
  | "propertyDetail.verified"
  | "propertyDetail.pending"
  | "propertyDetail.priceFrom"
  | "propertyDetail.listingsCount"
  | "propertyDetail.contactLandlord"
  | "propertyDetail.viewProperty"
  // Room detail page
  | "roomDetail.notFound.title"
  | "roomDetail.notFound.description"
  | "roomDetail.aboutRoom"
  | "roomDetail.facilities"
  | "roomDetail.pricingBreakdown"
  | "roomDetail.baseRent"
  | "roomDetail.serviceFee"
  | "roomDetail.cautionDeposit"
  | "roomDetail.additionalCharges"
  | "roomDetail.total"
  | "roomDetail.rentalPeriod"
  | "roomDetail.checkInDate"
  | "roomDetail.selectCheckIn"
  | "roomDetail.acceptTerms"
  | "roomDetail.placeHold"
  | "roomDetail.confirmHold"
  | "roomDetail.holdPlaced.title"
  | "roomDetail.holdPlaced.description"
  | "roomDetail.signUpToBook"
  | "roomDetail.pricingUnavailable"
  | "roomDetail.gallery"
  | "roomDetail.roomType"
  | "roomDetail.status"
  | "roomDetail.available"
  | "roomDetail.booked"
  | "roomDetail.held"
  | "roomDetail.landlord"
  | "roomDetail.viewProperty"
  | "roomDetail.bedrooms"
  | "roomDetail.bathrooms"
  | "roomDetail.area"
  | "roomDetail.backToProperty"
  // Universities list page
  | "universities.eyebrow"
  | "universities.title"
  | "universities.description"
  | "universities.error"
  | "universities.empty"
  | "universities.listingsCount"
  | "universities.comingSoon.eyebrow"
  | "universities.comingSoon.title"
  | "universities.comingSoon.description"
  | "universities.comingSoon.soon"
  | "universities.requestCampus.prefix"
  | "universities.requestCampus.action"
  | "universities.requestCampus.suffix"
  // University detail page
  | "universityDetail.listingsCount"
  | "universityDetail.neighbourhoods.eyebrow"
  | "universityDetail.neighbourhoods.description"
  | "universityDetail.neighbourhoods.empty"
  | "universityDetail.neighbourhoods.priceVaries"
  | "universityDetail.neighbourhoods.typicalPerYear"
  | "universityDetail.properties.eyebrow"
  | "universityDetail.properties.viewAll"
  | "universityDetail.properties.empty.title"
  | "universityDetail.properties.empty.action"
  | "universityDetail.related.eyebrow"
  | "universityDetail.related.title"
  // How it works page
  | "howItWorks.eyebrow"
  | "howItWorks.title"
  | "howItWorks.description"
  | "howItWorks.students.eyebrow"
  | "howItWorks.students.title"
  | "howItWorks.students.description"
  | "howItWorks.students.search.title"
  | "howItWorks.students.search.desc"
  | "howItWorks.students.inspect.title"
  | "howItWorks.students.inspect.desc"
  | "howItWorks.students.hold.title"
  | "howItWorks.students.hold.desc"
  | "howItWorks.students.pay.title"
  | "howItWorks.students.pay.desc"
  | "howItWorks.students.moveIn.title"
  | "howItWorks.students.moveIn.desc"
  | "howItWorks.students.startSearch"
  | "howItWorks.landlords.eyebrow"
  | "howItWorks.landlords.title"
  | "howItWorks.landlords.description"
  | "howItWorks.landlords.verified.title"
  | "howItWorks.landlords.verified.desc"
  | "howItWorks.landlords.listProperty.title"
  | "howItWorks.landlords.listProperty.desc"
  | "howItWorks.landlords.organiseRooms.title"
  | "howItWorks.landlords.organiseRooms.desc"
  | "howItWorks.landlords.assignStaff.title"
  | "howItWorks.landlords.assignStaff.desc"
  | "howItWorks.landlords.getPaid.title"
  | "howItWorks.landlords.getPaid.desc"
  | "howItWorks.landlords.startListing"
  | "howItWorks.booking.eyebrow"
  | "howItWorks.booking.title"
  | "howItWorks.booking.description"
  | "howItWorks.booking.step1"
  | "howItWorks.booking.step2"
  | "howItWorks.booking.step3"
  | "howItWorks.booking.step4"
  | "howItWorks.booking.step5"
  | "howItWorks.booking.step6"
  | "howItWorks.booking.step7"
  | "howItWorks.booking.step8"
  | "howItWorks.booking.disclaimer"
  // Safety page
  | "safety.eyebrow"
  | "safety.title"
  | "safety.description"
  | "safety.landlordVerification.eyebrow"
  | "safety.landlordVerification.title"
  | "safety.landlordVerification.description"
  | "safety.verification.identity.title"
  | "safety.verification.identity.desc"
  | "safety.verification.ownership.title"
  | "safety.verification.ownership.desc"
  | "safety.bookingSafety.eyebrow"
  | "safety.bookingSafety.title"
  | "safety.bookingSafety.description"
  | "safety.bookingSafety.fundsHeld"
  | "safety.bookingSafety.backendVerifies"
  | "safety.bookingSafety.cautionTracked"
  | "safety.bookingSafety.payoutsAfterConfirm"
  | "safety.bookingSafety.refundsProcessed"
  | "safety.bookingSafety.auditTrail"
  | "safety.tips.eyebrow"
  | "safety.tips.title"
  | "safety.tips.description"
  | "safety.tips.tip1"
  | "safety.tips.tip2"
  | "safety.tips.tip3"
  | "safety.tips.tip4"
  | "safety.tips.tip5"
  | "safety.report.eyebrow"
  | "safety.report.title"
  | "safety.report.description"
  | "safety.report.action"
  | "safety.refund.title"
  | "safety.refund.description"
  | "safety.refund.viewTerms"
  // Help centre page
  | "help.eyebrow"
  | "help.title"
  | "help.description"
  | "help.searchPlaceholder"
  | "help.searchLabel"
  | "help.categories.eyebrow"
  | "help.categories.title"
  | "help.categories.findingAccommodation.title"
  | "help.categories.findingAccommodation.desc"
  | "help.categories.bookings.title"
  | "help.categories.bookings.desc"
  | "help.categories.payments.title"
  | "help.categories.payments.desc"
  | "help.categories.verification.title"
  | "help.categories.verification.desc"
  | "help.categories.listing.title"
  | "help.categories.listing.desc"
  | "help.categories.account.title"
  | "help.categories.account.desc"
  | "help.faqs.eyebrow"
  | "help.faqs.title"
  | "help.faqs.finding.q1" | "help.faqs.finding.a1"
  | "help.faqs.finding.q2" | "help.faqs.finding.a2"
  | "help.faqs.finding.q3" | "help.faqs.finding.a3"
  | "help.faqs.bookings.q1" | "help.faqs.bookings.a1"
  | "help.faqs.bookings.q2" | "help.faqs.bookings.a2"
  | "help.faqs.bookings.q3" | "help.faqs.bookings.a3"
  | "help.faqs.payments.q1" | "help.faqs.payments.a1"
  | "help.faqs.payments.q2" | "help.faqs.payments.a2"
  | "help.faqs.payments.q3" | "help.faqs.payments.a3"
  | "help.faqs.listing.q1" | "help.faqs.listing.a1"
  | "help.faqs.listing.q2" | "help.faqs.listing.a2"
  | "help.faqs.listing.q3" | "help.faqs.listing.a3"
  | "help.contactCta.title"
  | "help.contactCta.description"
  | "help.contactCta.action"
  // Contact page
  | "contact.eyebrow"
  | "contact.title"
  | "contact.description"
  | "contact.form.yourName"
  | "contact.form.email"
  | "contact.form.category"
  | "contact.form.subject"
  | "contact.form.message"
  | "contact.form.messagePlaceholder"
  | "contact.form.send"
  | "contact.form.sending"
  | "contact.form.categoryGeneral"
  | "contact.form.categoryPress"
  | "contact.form.categoryPartnership"
  | "contact.form.categorySupport"
  | "contact.form.categorySafety"
  | "contact.success.title"
  | "contact.success.description"
  | "contact.success.sendAnother"
  | "contact.sidebar.otherWays"
  | "contact.sidebar.responseTimes"
  | "contact.sidebar.generalEnquiries"
  | "contact.sidebar.supportTickets"
  | "contact.sidebar.safetyReports"
  | "contact.sidebar.contactDetailsPending"
  | "contact.toast.success.title"
  | "contact.toast.success.description"
  | "contact.toast.error.title"
  // Common UI
  | "common.loading"
  | "common.save"
  | "common.cancel"
  | "common.retry"
  | "common.back"
  | "common.viewAll"
  | "common.signIn"
  | "common.signUp"
  // Booking
  | "booking.placeHold"
  | "booking.checkIn"
  | "booking.rentalPeriod"
  | "booking.acceptTerms"
  | "booking.confirmHold"
  | "booking.holdPlaced"
  | "booking.signUpToBook"
  // Auth
  | "auth.welcomeBack"
  | "auth.signInToContinue"
  | "auth.createAccount"
  | "auth.forgotPassword"
  | "auth.email"
  | "auth.password"
  | "auth.signIn"
  | "auth.register"
  | "auth.rememberMe"
  | "auth.noAccount"
  | "auth.createOne"
  | "auth.signingIn"
  | "auth.invalidCredentials";

export type Translations = Record<TranslationKey, string>;

// ─── English ──────────────────────────────────────────────────────────
const en: Translations = {
  "nav.search": "Search",
  "theme.light": "Light",
  "theme.dark": "Dark",
  "theme.system": "System",
  "theme.ariaLabel": "Theme: {mode}. Click to change.",
  "theme.nextMode": "Next: {mode}",
  "language.ariaLabel": "Language: {language}. Click to change.",
  "language.menuLabel": "Choose language",
  "nav.universities": "Universities",
  "nav.properties": "Properties",
  "nav.howItWorks": "How it works",
  "nav.safety": "Safety",
  "nav.help": "Help",
  "nav.signIn": "Sign in",
  "nav.getStarted": "Get started",
  "nav.dashboard": "Dashboard",
  "nav.signOut": "Sign out",
  "nav.viewSite": "View site",
  "nav.goToDashboard": "Go to dashboard",
  "nav.signedInAs": "Signed in as",
  "nav.settings": "Settings",
  "nav.signingOut": "Signing out…",
  "nav.openMenu": "Open menu",
  "nav.closeMenu": "Close menu",
  "nav.navigationMenu": "Navigation menu",
  "nav.primaryNav": "Primary",
  "footer.discover": "Discover",
  "footer.trustSafety": "Trust & safety",
  "footer.forLandlords": "For landlords",
  "footer.support": "Support",
  "footer.searchAccommodation": "Search accommodation",
  "footer.verification": "Verification",
  "footer.bookingSafety": "Booking safety",
  "footer.reportListing": "Report a listing",
  "footer.privacyPolicy": "Privacy policy",
  "footer.listAProperty": "List a property",
  "footer.landlordGuide": "Landlord guide",
  "footer.termsOfService": "Terms of service",
  "footer.helpCentre": "Help centre",
  "footer.contactUs": "Contact us",
  "footer.cookiePolicy": "Cookie policy",
  "footer.description": "NetLodge is a marketplace for student accommodation around Nigerian universities — compare rooms, not just buildings.",
  "footer.copyright": "Built for Nigerian students.",
  "footer.verificationNote": "Landlord documents can be submitted for review. Check the verification status shown on each listing and inspect the room before paying.",
  "hero.titlePrefix": "Find",
  "hero.titleHighlight": "student accommodation",
  "hero.titleSuffix": "in Nigeria.",
  "hero.findYourKind": "Find your kind of space",
  "hero.popularUniversities": "Popular universities",
  "hero.howItWorks": "How it works",
  "hero.browseAll": "Browse all",
  "hero.viewAll": "View all",
  "hero.title": "Find your verified student home in Nigeria.",
  "hero.subtitle": "NetLodge is the marketplace for student accommodation around Nigerian universities. Browse individual rooms, inspect facilities, and book the actual unit you'll live in — not just the building it sits in.",
  "hero.browse": "Browse accommodation",
  "hero.listProperty": "List your property",
  "hero.stats.verifiedProperties": "Published properties",
  "hero.stats.availableRooms": "Available rooms",
  "hero.stats.universities": "Universities",
  "home.whereWeAre.eyebrow": "Where you'll find us",
  "home.whereWeAre.title": "Campuses we serve",
  "home.whereWeAre.viewAll": "All campuses",
  "home.whereWeAre.verified": "Verified",
  "home.whereWeAre.pending": "Pending verification",
  "home.whereWeAre.listings": "verified listings",
  "home.categories.eyebrow": "Browse by room type",
  "home.categories.title": "Pick a space that fits your life",
  "home.categories.subtitle": "From self-contain to shared rooms, every option is a real unit you can inspect and book.",
  "home.categories.selfContain": "Self-contain",
  "home.categories.singleRoom": "Single room",
  "home.categories.sharedRoom": "Shared room",
  "home.categories.bedSpace": "Bed space",
  "home.categories.apartment": "Apartment",
  "home.categories.studio": "Studio",
  "home.benefits.eyebrow": "Why NetLodge",
  "home.benefits.title": "Built for student accommodation",
  "home.benefits.subtitle": "Compare room details and availability, review listing information, and pay through a backend-confirmed checkout.",
  "home.benefits.verifiedListing.title": "Landlord document checks",
  "home.benefits.verifiedListing.desc": "Landlords can submit a government-issued ID and property-ownership evidence for review. Check each property's verification status and arrange a viewing before paying.",
  "home.benefits.bookActualRoom.title": "Book the actual room",
  "home.benefits.bookActualRoom.desc": "We treat each rentable unit — room, self-contain, or apartment — as its own bookable entity. Inspect the unit, not just the building.",
  "home.benefits.holdBeforePay.title": "Hold before you pay",
  "home.benefits.holdBeforePay.desc": "Place a temporary hold on a room while you arrange payment. Holds are server-controlled — no risk of double-booking.",
  "home.benefits.transparentPricing.title": "Transparent pricing",
  "home.benefits.transparentPricing.desc": "See rent, service charges, caution deposit and platform fees upfront. No hidden agent fees, no surprise levies.",
  "home.faqs.eyebrow": "Frequently asked",
  "home.faqs.title": "Questions, answered",
  "home.faqs.subtitle": "Everything students and landlords ask before they book or list.",
  "home.faqs.q1": "How do I know a listing is real?",
  "home.faqs.a1": "Landlords can submit a government-issued ID and property-ownership evidence for account review. Each property has a separate verification status. Document review does not replace your own inspection of the room or facilities.",
  "home.faqs.q2": "Am I booking a room or a building?",
  "home.faqs.a2": "You book a specific rentable unit — that might be a self-contain, a single room, a bed space, or an entire apartment. Each unit has its own identifier, photos, facilities, price and availability.",
  "home.faqs.q3": "How does payment work?",
  "home.faqs.a3": "Once you initiate a booking, you receive a temporary hold and a Paystack payment link. Your booking is only confirmed after the backend confirms payment. We never declare a payment successful from the browser.",
  "home.faqs.q4": "Can I add several rooms to one property?",
  "home.faqs.a4": "You can add bookable rooms or apartments individually to each property. Each unit has its own name, type, capacity, rent and fees. Bulk creation is not currently available.",
  "home.faqs.q5": "Which universities are supported?",
  "home.faqs.a5": "We've launched with UNILAG, Akoka, Yaba, Bariga and Somolu. Additional universities are being added — you can request your campus via the contact form.",
  "home.faqs.q6": "Can I list a property I manage for someone else?",
  "home.faqs.a6": "Yes, with the owner's permission. The owner can assign you as an Agent and choose the tasks you can handle. Agents can manage delegated property operations but cannot change ownership, control landlord payouts or refunds, or approve verification.",
  "home.trust.eyebrow": "Trust & safety",
  "home.trust.title": "Landlord document checks",
  "home.trust.subtitle": "We review a landlord's government-issued ID and property-ownership documents when submitted. This does not certify the property's condition or replace an in-person viewing.",
  "home.trust.step1.title": "Identity verification",
  "home.trust.step1.desc": "Landlords submit government-issued ID (NIN, driver's licence, or international passport).",
  "home.trust.step2.title": "Property ownership review",
  "home.trust.step2.desc": "The landlord submits ownership evidence, such as a Certificate of Occupancy, deed or survey plan.",
  "home.featuredProperty.view": "View",
  "home.featured.eyebrow": "Sponsored accommodation",
  "home.featured.title": "Premium placements",
  "home.featured.description": "Featured accommodation from verified properties. Sponsored listings appear here while their placement is active.",
  "home.featured.viewAll": "All properties",
  "home.featured.emptyState": "Premium placements will appear here when available.",
  "home.featured.sponsored": "Sponsored",
  "home.featured.placement": "Premium placement",
  "home.fresh.eyebrow": "Fresh on NetLodge",
  "home.fresh.title": "Recently added rooms",
  "home.fresh.description": "Browse the latest published listings.",
  "home.fresh.ariaLabel": "Recently added properties",
  "home.studentBenefits.eyebrow": "For students",
  "home.studentBenefits.title": "Why students choose NetLodge",
  "home.studentBenefits.description": "A marketplace built around how Nigerian students actually search for and secure accommodation.",
  "home.studentBenefits.builtForCampus.title": "Built for your campus",
  "home.studentBenefits.builtForCampus.desc": "Filter by university, neighbourhood and walking distance to class.",
  "home.studentBenefits.safeHolds.title": "Safe holds",
  "home.studentBenefits.safeHolds.desc": "A server-controlled hold reserves a room while you arrange payment.",
  "home.studentBenefits.honestListings.title": "Honest listings",
  "home.studentBenefits.honestListings.desc": "Review unit details, availability and photos before booking. Check the specific room and facilities before you pay.",
  "home.studentBenefits.realSupport.title": "Real support",
  "home.studentBenefits.realSupport.desc": "Open a ticket from your dashboard and a human gets back to you.",
  "home.studentBenefits.createAccount": "Create your student account",
  "home.landlordCta.eyebrow": "For landlords",
  "home.landlordCta.title": "List your property. Manage your rooms.",
  "home.landlordCta.description": "Manage your properties, add bookable units, set rent and fees for each unit, track bookings and request payouts from your dashboard.",
  "home.landlordCta.feature1": "Create a property draft, then add its details and photos",
  "home.landlordCta.feature2": "Set rent and fees for each bookable unit",
  "home.landlordCta.feature3": "Add rooms and apartments individually to each property",
  "home.landlordCta.feature4": "Track bookings, transactions and payout requests",
  "home.landlordCta.startListing": "Start listing",
  "home.landlordCta.guide": "Landlord guide",
  "home.howItWorksCta.title": "Ready to find your student home?",
  "home.howItWorksCta.description": "Browse published listings, check each property's current verification status, compare room details and photos, and book the specific unit you choose.",
  "home.howItWorksCta.browse": "Browse accommodation",
  "home.howItWorksCta.howItWorks": "How it works",
  "home.testimonials.eyebrow": "From the NetLodge community",
  "home.testimonials.title": "What students and landlords say",
  "home.testimonials.description": "Stories shared by students and landlords who use NetLodge.",
  "search.eyebrow": "Search",
  "search.title": "Find your accommodation",
  "search.description": "Filter by university, neighbourhood, budget, unit type and facilities.",
  "search.placeholder": "Property name, area, or keyword",
  "search.sortBy": "Sort by",
  "search.sortRelevance": "Relevance",
  "search.sortPriceAsc": "Price: low to high",
  "search.sortPriceDesc": "Price: high to low",
  "search.sortNewest": "Newest",
  "search.university": "University",
  "search.anyUniversity": "Any university",
  "search.neighbourhood": "Neighbourhood",
  "search.anyNeighbourhood": "Any neighbourhood",
  "search.annualRent": "Annual rent (NGN)",
  "search.min": "Min",
  "search.max": "Max",
  "search.unitType": "Unit type",
  "search.facilities": "Facilities",
  "search.resetAll": "Reset all filters",
  "search.filters": "Filters",
  "search.activeCount": "{n} active",
  "search.searching": "Searching…",
  "search.resultsCount": "{n} results",
  "search.pagination": "Search result pages",
  "search.filterByUniversity": "Filter by university",
  "search.filterByNeighbourhood": "Filter by neighbourhood",
  "search.minAnnualRent": "Minimum annual rent",
  "search.maxAnnualRent": "Maximum annual rent",
  "search.searchProperties": "Search properties",
  "search.sortProperties": "Sort properties",
  "search.unavailable.title": "Search is temporarily unavailable",
  "search.unavailable.description": "Please try again shortly.",
  "search.retry": "Try again",
  "search.previousResults": "Showing previous results because the latest search failed.",
  "search.resultSingular": "{n} result",
  "search.clearFilters": "Clear filters",
  "search.listView": "List view",
  "search.mapView": "Map view",
  "search.noMatches.title": "No matches found",
  "search.noMatches.description": "Try widening your filters — remove a budget cap, expand your neighbourhood, or change your unit type.",
  "properties.eyebrow": "Property directory",
  "properties.title": "Browse published properties",
  "properties.description": "Browse published accommodation listings. Compare room details, availability, location and prices. Check each property's verification status and confirm the exact room and viewing arrangements with the landlord before paying.",
  "properties.placeholder": "Search by name, area, or keyword…",
  "properties.allUniversities": "All universities",
  "properties.error.title": "Could not load properties",
  "properties.error.description": "Please refresh or try again shortly.",
  "properties.loading": "Loading properties",
  "properties.updating": "Updating results…",
  "properties.previousResults": "Showing the last successful results because the latest request failed.",
  "properties.retry": "Retry",
  "properties.empty.title": "No properties found",
  "properties.empty.description": "Try adjusting your search or check back soon as landlords list new properties.",
  "properties.showing": "Showing {x} of {y} properties",
  "properties.previous": "Previous",
  "properties.next": "Next",
  "properties.pageOf": "Page {x} of {y}",
  "properties.landlordCta.prefix": "Are you a landlord with rooms to fill?",
  "properties.landlordCta.action": "List your property",
  "propertyDetail.notFound.title": "Property not found",
  "propertyDetail.loading": "Loading property details",
  "propertyDetail.viewImage": "View image {x} of {y}",
  "propertyDetail.unitImage": "Unit {x}",
  "roomDetail.loading": "Loading room details",
  "roomDetail.videoAlt": "Unit {x} — video",
  "roomDetail.panoramaAlt": "Unit {x} — 360° view",
  "roomDetail.photoAlt": "Unit {x} photo {y}",
  "roomDetail.expandPhoto": "Expand photo {x} of {y}",
  "roomDetail.viewMedia": "View {x} {y}",
  "roomDetail.fullScreenPreview": "Full-screen property photo preview",
  "propertyDetail.notFound.description": "This property may have been removed or is not publicly listed.",
  "propertyDetail.aboutProperty": "About this property",
  "propertyDetail.facilities": "Facilities",
  "propertyDetail.floorsAndRooms": "Floors & rooms",
  "propertyDetail.location": "Location",
  "propertyDetail.reviews": "Reviews",
  "propertyDetail.availableRooms": "Available rooms",
  "propertyDetail.fromPrice": "From",
  "propertyDetail.viewRooms": "View rooms",
  "propertyDetail.viewRoom": "View room",
  "propertyDetail.browseRooms": "Browse rooms",
  "propertyDetail.noRooms.title": "No rooms available",
  "propertyDetail.noRooms.description": "All rooms in this property are currently booked or held. Check back soon.",
  "propertyDetail.similarProperties": "Similar properties",
  "propertyDetail.save": "Save",
  "propertyDetail.saved": "Saved",
  "propertyDetail.verified": "Verified",
  "propertyDetail.pending": "Pending verification",
  "propertyDetail.priceFrom": "Price from",
  "propertyDetail.listingsCount": "{n} listings",
  "propertyDetail.contactLandlord": "Contact landlord",
  "propertyDetail.viewProperty": "View property",
  "roomDetail.notFound.title": "Room not found",
  "roomDetail.notFound.description": "This room may have been removed or is not publicly listed.",
  "roomDetail.aboutRoom": "About this room",
  "roomDetail.facilities": "Facilities",
  "roomDetail.pricingBreakdown": "Pricing breakdown",
  "roomDetail.baseRent": "Base rent",
  "roomDetail.serviceFee": "Service fee",
  "roomDetail.cautionDeposit": "Caution deposit",
  "roomDetail.additionalCharges": "Additional charges",
  "roomDetail.total": "Total",
  "roomDetail.rentalPeriod": "Rental period",
  "roomDetail.checkInDate": "Check-in date",
  "roomDetail.selectCheckIn": "Select a check-in date",
  "roomDetail.acceptTerms": "I accept the booking terms and understand that the room is held temporarily while payment is pending, until the expiry time shown.",
  "roomDetail.placeHold": "Place hold & continue",
  "roomDetail.confirmHold": "Confirm hold",
  "roomDetail.holdPlaced.title": "Hold placed",
  "roomDetail.holdPlaced.description": "Your room is temporarily reserved. Complete payment before the hold expires to confirm the booking.",
  "roomDetail.signUpToBook": "Only students can book accommodation",
  "roomDetail.pricingUnavailable": "Pricing unavailable",
  "roomDetail.gallery": "Gallery",
  "roomDetail.roomType": "Room type",
  "roomDetail.status": "Status",
  "roomDetail.available": "Available",
  "roomDetail.booked": "Booked",
  "roomDetail.held": "Held",
  "roomDetail.landlord": "Landlord",
  "roomDetail.viewProperty": "View property",
  "roomDetail.bedrooms": "Bedrooms",
  "roomDetail.bathrooms": "Bathrooms",
  "roomDetail.area": "Area",
  "roomDetail.backToProperty": "Back to property",
  "universities.eyebrow": "Browse by campus",
  "universities.title": "Universities on NetLodge",
  "universities.description": "Find student accommodation around Nigeria's leading universities. Tap a campus to see nearby neighbourhoods and published listings.",
  "universities.error": "Could not load universities. Please try again later.",
  "universities.empty": "No universities are listed yet. Check back soon.",
  "universities.listingsCount": "{n} listings",
  "universities.comingSoon.eyebrow": "Coming soon",
  "universities.comingSoon.title": "More campuses, every term",
  "universities.comingSoon.description": "NetLodge launches with UNILAG and surrounding areas. These universities are next on our roadmap — request yours via the contact form.",
  "universities.comingSoon.soon": "soon",
  "universities.requestCampus.prefix": "Don't see your campus?",
  "universities.requestCampus.action": "Request it",
  "universities.requestCampus.suffix": "— we prioritise campuses with the most requests.",
  "universityDetail.listingsCount": "{n} listings",
  "universityDetail.neighbourhoods.eyebrow": "Popular neighbourhoods",
  "universityDetail.neighbourhoods.description": "Each neighbourhood has its own character, price range and walking distance to campus.",
  "universityDetail.neighbourhoods.empty": "No neighbourhoods listed yet.",
  "universityDetail.neighbourhoods.priceVaries": "Price varies",
  "universityDetail.neighbourhoods.typicalPerYear": "/yr typical",
  "universityDetail.properties.eyebrow": "Published listings",
  "universityDetail.properties.viewAll": "View all",
  "universityDetail.properties.empty.title": "No published listings yet",
  "universityDetail.properties.empty.action": "Get notified",
  "universityDetail.related.eyebrow": "Explore",
  "universityDetail.related.title": "Other universities",
  "howItWorks.eyebrow": "How it works",
  "howItWorks.title": "From search to move-in, in five steps",
  "howItWorks.description": "NetLodge makes student accommodation easier to find, compare and book — for students and landlords alike.",
  "howItWorks.students.eyebrow": "For students",
  "howItWorks.students.title": "Find and book your room",
  "howItWorks.students.description": "You book the actual rentable unit, not just the building. Each unit has its own photos, facilities and price.",
  "howItWorks.students.search.title": "Search",
  "howItWorks.students.search.desc": "Filter by university, neighbourhood, budget, unit type and facilities.",
  "howItWorks.students.inspect.title": "Inspect the unit",
  "howItWorks.students.inspect.desc": "Each room has its own photos, facilities and booking terms — not just the building.",
  "howItWorks.students.hold.title": "Place a hold",
  "howItWorks.students.hold.desc": "A server-controlled hold temporarily reserves the selected room while you arrange payment. Check your booking for the expiry time.",
  "howItWorks.students.pay.title": "Pay securely",
  "howItWorks.students.pay.desc": "Pay through Paystack. Your booking is only confirmed after the backend confirms payment.",
  "howItWorks.students.moveIn.title": "Move in",
  "howItWorks.students.moveIn.desc": "After payment is confirmed, use your booking details and NetLodge messages to coordinate move-in with the landlord.",
  "howItWorks.students.startSearch": "Start your search",
  "howItWorks.landlords.eyebrow": "For landlords",
  "howItWorks.landlords.title": "List, organise, and earn",
  "howItWorks.landlords.description": "Manage your properties, add bookable units, set unit prices, track bookings and request payouts from one dashboard.",
  "howItWorks.landlords.verified.title": "Verify your landlord account",
  "howItWorks.landlords.verified.desc": "Submit a government-issued ID and property-ownership evidence for landlord account review. Each property has its own verification status; check it before booking.",
  "howItWorks.landlords.listProperty.title": "List your property",
  "howItWorks.landlords.listProperty.desc": "Create a property draft, then add its location, description, facilities and photos before submitting it for verification.",
  "howItWorks.landlords.organiseRooms.title": "Organise rooms",
  "howItWorks.landlords.organiseRooms.desc": "Create each bookable room or apartment and set its name, type, capacity, rent and applicable fees.",
  "howItWorks.landlords.assignStaff.title": "Assign staff",
  "howItWorks.landlords.assignStaff.desc": "Assign Agents to properties and choose the tasks they can handle. Their access stays limited to the permissions you grant.",
  "howItWorks.landlords.getPaid.title": "Get paid",
  "howItWorks.landlords.getPaid.desc": "Submit a payout request from your available balance. Finance reviews payout requests before funds are transferred.",
  "howItWorks.landlords.startListing": "Start listing",
  "howItWorks.booking.eyebrow": "Booking & payment integrity",
  "howItWorks.booking.title": "Why the backend — not the browser — decides.",
  "howItWorks.booking.description": "A secure booking flow has eight steps. The frontend renders each step, but only the backend can transition between them. Here's what happens behind the scenes when you book a room.",
  "howItWorks.booking.step1": "Room availability check (server-side, atomic)",
  "howItWorks.booking.step2": "Temporary hold with expiry (server-controlled)",
  "howItWorks.booking.step3": "Booking creation (server-issued reference)",
  "howItWorks.booking.step4": "Payment initiation (Paystack link)",
  "howItWorks.booking.step5": "Trusted payment confirmation (Paystack webhook → backend)",
  "howItWorks.booking.step6": "Booking confirmation (server flips status)",
  "howItWorks.booking.step7": "Payment reconciliation (fees, refunds, ledger)",
  "howItWorks.booking.step8": "Refund and payout tracking (server-settled)",
  "howItWorks.booking.disclaimer": "The frontend may display a payment as \"initiated\" but never as \"successful\" without a backend-confirmed status.",
  "safety.eyebrow": "Trust & safety",
  "safety.title": "How NetLodge keeps students safe",
  "safety.description": "Landlords can submit identity and property-ownership documents for review. Each property has a separate verification status, and the listing shows its current status. This document review is not an on-site inspection. Payments are confirmed by our backend after Paystack verification.",
  "safety.landlordVerification.eyebrow": "Landlord verification",
  "safety.landlordVerification.title": "Landlord document review",
  "safety.landlordVerification.description": "This review checks submitted identity and ownership documents. It does not certify a property's condition or replace an in-person viewing.",
  "safety.verification.identity.title": "Identity verification",
  "safety.verification.identity.desc": "Government-issued ID — NIN, driver's licence, or international passport.",
  "safety.verification.ownership.title": "Property ownership evidence",
  "safety.verification.ownership.desc": "Certificate of Occupancy, deed or survey plan.",
  "safety.bookingSafety.eyebrow": "Booking safety",
  "safety.bookingSafety.title": "Payment protection, end-to-end",
  "safety.bookingSafety.description": "Paystack processes payments and our backend verifies each payment before a booking is confirmed. Landlord payouts are handled separately after booking and financial checks.",
  "safety.bookingSafety.fundsHeld": "A temporary server-controlled hold reserves the selected unit while you complete payment.",
  "safety.bookingSafety.backendVerifies": "Backend verifies every payment via Paystack webhook",
  "safety.bookingSafety.cautionTracked": "Refundable caution deposit tracked separately",
  "safety.bookingSafety.payoutsAfterConfirm": "Payout requests are reviewed after booking confirmation and financial reconciliation.",
  "safety.bookingSafety.refundsProcessed": "Eligible refund requests are reviewed before the payment provider processes them.",
  "safety.bookingSafety.auditTrail": "Full audit trail of every transaction",
  "safety.tips.eyebrow": "Stay sharp",
  "safety.tips.title": "Safety tips for students",
  "safety.tips.description": "Even with verification, common-sense checks protect you further.",
  "safety.tips.tip1": "Always inspect the individual room before paying — not just the building.",
  "safety.tips.tip2": "Never pay outside NetLodge. Off-platform payments forfeit our protections.",
  "safety.tips.tip3": "Use the in-app messaging system to keep a written record of every agreement.",
  "safety.tips.tip4": "Take photos of the room on move-in day and share them with your landlord.",
  "safety.tips.tip5": "Report any listing that asks for off-platform payment immediately.",
  "safety.report.eyebrow": "Report a listing",
  "safety.report.title": "Spot something off?",
  "safety.report.description": "If a listing asks for off-platform payment, misrepresents the unit or behaves suspiciously, report it through our contact form. Our team reviews reports and follows up where needed.",
  "safety.report.action": "Report a listing",
  "safety.refund.title": "Refund policy (summary)",
  "safety.refund.description": "A booking may be cancelled only when its status and the applicable rules allow it. Cancelling does not automatically refund a successful payment. Submit an eligible refund request for review; approved refunds are sent to the verified destination supplied for that request. Timing depends on the payment provider and receiving bank. Caution deposits are handled under the tenancy agreement, subject to documented deductions. See our {terms} for details.",
  "safety.refund.viewTerms": "terms of service",
  "help.eyebrow": "Help centre",
  "help.title": "How can we help?",
  "help.description": "Browse by category, search our FAQs, or contact our team. Most questions are answered below.",
  "help.searchPlaceholder": "Search for help articles…",
  "help.searchLabel": "Search help articles",
  "help.categories.eyebrow": "Browse by category",
  "help.categories.title": "Popular topics",
  "help.categories.findingAccommodation.title": "Finding accommodation",
  "help.categories.findingAccommodation.desc": "Search, filters, and saved properties.",
  "help.categories.bookings.title": "Bookings",
  "help.categories.bookings.desc": "Holds, confirmations, cancellations.",
  "help.categories.payments.title": "Payments & refunds",
  "help.categories.payments.desc": "Paystack, refunds, caution deposits.",
  "help.categories.verification.title": "Verification & safety",
  "help.categories.verification.desc": "How we verify, how to stay safe.",
  "help.categories.listing.title": "Listing a property",
  "help.categories.listing.desc": "Property setup, rooms and pricing.",
  "help.categories.account.title": "Account & profile",
  "help.categories.account.desc": "Profile, security, roles.",
  "help.faqs.eyebrow": "Frequently asked",
  "help.faqs.title": "Browse all FAQs",
  "help.faqs.finding.q1": "How do I search for accommodation near my university?",
  "help.faqs.finding.a1": "Use the homepage search or the /search page. Filter by university, neighbourhood, budget, unit type and facilities. Results synchronise to the URL so you can bookmark or share a search.",
  "help.faqs.finding.q2": "Can I save properties to view later?",
  "help.faqs.finding.a2": "Yes. Sign in as a student, open any property, and tap the heart icon. Saved properties appear in /student/favourites.",
  "help.faqs.finding.q3": "Are the photos of the actual room?",
  "help.faqs.finding.a3": "Where possible, yes. If a photo is representative rather than of the specific unit, it is labelled clearly on the room page.",
  "help.faqs.bookings.q1": "What is a temporary hold?",
  "help.faqs.bookings.a1": "A server-controlled hold temporarily reserves the selected room while you arrange payment. The expiry time is shown with your booking; complete payment before it expires.",
  "help.faqs.bookings.q2": "When is my booking confirmed?",
  "help.faqs.bookings.a2": "Your booking is confirmed only after our backend confirms payment from Paystack. The frontend may show 'payment initiated' but never 'successful' without backend confirmation.",
  "help.faqs.bookings.q3": "Can I cancel a booking?",
  "help.faqs.bookings.a3": "Cancelling a booking does not automatically refund a successful payment. Refund eligibility depends on the booking status and applicable terms. Submit a refund request for an eligible successful payment; it will be reviewed before processing.",
  "help.faqs.payments.q1": "How do I pay?",
  "help.faqs.payments.a1": "All payments go through Paystack. After initiating a booking you'll see a Paystack link in your dashboard. We do not accept payments outside the platform.",
  "help.faqs.payments.q2": "When is my caution deposit refunded?",
  "help.faqs.payments.a2": "Caution deposits are handled under your tenancy agreement, including any documented deductions. If a refund is due, submit a refund request. The destination and timing depend on the verified details, payment provider and receiving bank.",
  "help.faqs.payments.q3": "What if a payment fails?",
  "help.faqs.payments.a3": "If a payment attempt fails or is still processing, check its status before trying again. Do not start another payment while the first attempt is pending. If your account was debited but the booking is not confirmed, contact support with your payment reference.",
  "help.faqs.listing.q1": "How long does verification take?",
  "help.faqs.listing.a1": "Review time varies with the documents submitted and any follow-up needed. We will notify you when the review is complete or if more information is required.",
  "help.faqs.listing.q2": "How do I add rooms to a property?",
  "help.faqs.listing.a2": "Open the property and add each room or apartment from the Units section. Each unit has its own name, type, capacity, rent and applicable fees.",
  "help.faqs.listing.q3": "Can I assign an Agent?",
  "help.faqs.listing.a3": "Yes. Open Staff in your Landlord workspace, assign an Agent to a property, and choose the permissions for that assignment. Agents can use only the access you grant.",
  "help.contactCta.title": "Still need help?",
  "help.contactCta.description": "Our support team responds within one business day.",
  "help.contactCta.action": "Contact support",
  "contact.eyebrow": "Contact us",
  "contact.title": "Get in touch",
  "contact.description": "Questions, partnership enquiries, safety reports — we read every message. Expect a response within one business day.",
  "contact.form.yourName": "Your name",
  "contact.form.email": "Email",
  "contact.form.category": "Category",
  "contact.form.subject": "Subject",
  "contact.form.message": "Message",
  "contact.form.messagePlaceholder": "Tell us how we can help…",
  "contact.form.send": "Send message",
  "contact.form.sending": "Sending…",
  "contact.form.categoryGeneral": "General enquiry",
  "contact.form.categoryPress": "Press",
  "contact.form.categoryPartnership": "Partnership",
  "contact.form.categorySupport": "Support",
  "contact.form.categorySafety": "Safety report",
  "contact.success.title": "Message sent",
  "contact.success.description": "Thanks for reaching out. We'll reply to your email within one business day.",
  "contact.success.sendAnother": "Send another message",
  "contact.sidebar.otherWays": "Other ways to reach us",
  "contact.sidebar.responseTimes": "Response times",
  "contact.sidebar.generalEnquiries": "General enquiries: 1 business day",
  "contact.sidebar.supportTickets": "Support tickets: 4 hours",
  "contact.sidebar.safetyReports": "Safety reports: 2 hours",
  "contact.sidebar.contactDetailsPending": "Contact details will be displayed here once configured. For now, use the form above — we respond within one business day.",
  "contact.toast.success.title": "Message sent",
  "contact.toast.success.description": "Our team will respond within one business day.",
  "contact.toast.error.title": "Could not send message",
  "common.loading": "Loading…",
  "common.save": "Save",
  "common.cancel": "Cancel",
  "common.retry": "Retry",
  "common.back": "Back",
  "common.viewAll": "View all",
  "common.signIn": "Sign in",
  "common.signUp": "Sign up",
  "booking.placeHold": "Place hold & continue",
  "booking.checkIn": "Check-in date",
  "booking.rentalPeriod": "Rental period",
  "booking.acceptTerms": "I accept the booking terms and understand that the room is held temporarily while payment is pending, until the expiry time shown.",
  "booking.confirmHold": "Confirm hold",
  "booking.holdPlaced": "Hold placed",
  "booking.signUpToBook": "Only students can book accommodation",
  "auth.welcomeBack": "Welcome back",
  "auth.signInToContinue": "Sign in to your NetLodge account to continue.",
  "auth.createAccount": "Create your account",
  "auth.forgotPassword": "Forgot password?",
  "auth.email": "Email",
  "auth.password": "Password",
  "auth.signIn": "Sign in",
  "auth.register": "Create account",
  "auth.rememberMe": "Remember me on this device",
  "auth.noAccount": "Don't have an account?",
  "auth.createOne": "Create one",
  "auth.signingIn": "Signing in…",
  "auth.invalidCredentials": "Invalid email or password.",
  "common.maintenance.booking": "Related booking",
  "common.maintenance.cat.appliance": "Appliance",
  "common.maintenance.cat.cleanliness": "Cleanliness",
  "common.maintenance.cat.electrical": "Electrical",
  "common.maintenance.cat.other": "Other",
  "common.maintenance.cat.pestControl": "Pest control",
  "common.maintenance.cat.plumbing": "Plumbing",
  "common.maintenance.cat.security": "Security",
  "common.maintenance.cat.structural": "Structural",
  "common.maintenance.category": "Category",
  "common.maintenance.couldNotLoad": "Could not load maintenance requests",
  "common.maintenance.couldNotSubmit": "Could not submit request",
  "common.maintenance.couldNotUpdate": "Could not update request",
  "common.maintenance.descLandlord": "Track and resolve maintenance requests from your tenants.",
  "common.maintenance.descStudent": "Report issues with your room and track their resolution.",
  "common.maintenance.descriptionLabel": "Description",
  "common.maintenance.descriptionPlaceholder": "Describe the issue in detail…",
  "common.maintenance.eyebrowLandlord": "Maintenance requests",
  "common.maintenance.eyebrowStudent": "Maintenance",
  "common.maintenance.fillRequired": "Please fill in all required fields",
  "common.maintenance.markResolved": "Mark as resolved",
  "common.maintenance.markedAs": "Marked as {status}",
  "common.maintenance.newRequest": "New request",
  "common.maintenance.noRequests.descLandlord": "No maintenance requests from your tenants yet.",
  "common.maintenance.noRequests.descStudentHasBooking": "No maintenance requests yet. Report an issue if something needs fixing.",
  "common.maintenance.noRequests.descStudentNoBooking": "You need an active booking to report a maintenance issue.",
  "common.maintenance.noRequests.title": "No maintenance requests",
  "common.maintenance.prio.high": "High",
  "common.maintenance.prio.low": "Low",
  "common.maintenance.prio.medium": "Medium",
  "common.maintenance.prio.urgent": "Urgent",
  "common.maintenance.priority": "Priority",
  "common.maintenance.reportIssueDesc": "Tell us what's wrong and we'll get it sorted.",
  "common.maintenance.reportIssueTitle": "Report an issue",
  "common.maintenance.requestSubmittedDesc": "Your maintenance request has been submitted. We'll be in touch soon.",
  "common.maintenance.requestSubmittedTitle": "Request submitted",
  "common.maintenance.resolution": "Resolution",
  "common.maintenance.resolutionNotesPrompt": "Add resolution notes (visible to the student)",
  "common.maintenance.resolvedAt": "Resolved on",
  "common.maintenance.selectBooking": "Select a booking",
  "common.maintenance.selectValidBooking": "Please select a valid booking",
  "common.maintenance.startWorking": "Start working on it",
  "common.maintenance.submitRequest": "Submit request",
  "common.maintenance.title": "Maintenance requests",
  "common.maintenance.titleLabel": "Title",
  "common.maintenance.titlePlaceholder": "e.g. Leaking tap in bathroom",
  "common.maintenance.urgent": "Urgent",
  "common.messaging.conversations": "Conversations",
  "common.messaging.couldNotLoadConversations": "Could not load conversations",
  "common.messaging.couldNotLoadMessages": "Could not load messages",
  "common.messaging.couldNotSend": "Could not send message",
  "common.messaging.descLandlord": "Chat with your tenants about bookings and maintenance.",
  "common.messaging.descStudent": "Chat with your landlord about your booking or room.",
  "common.messaging.eyebrow": "Messages",
  "common.messaging.noConversations": "No conversations yet",
  "common.messaging.noMessagesYet": "No messages yet",
  "common.messaging.selectConversation.desc": "Choose a conversation from the list to view messages.",
  "common.messaging.selectConversation.title": "Select a conversation",
  "common.messaging.signInPrompt": "Sign in to view your messages.",
  "common.messaging.title": "Messages",
  "common.messaging.typePlaceholder": "Type a message…",
  "common.notifications.allCaughtUp": "You're all caught up",
  "common.notifications.allMarkedRead": "All notifications marked as read",
  "common.notifications.couldNotMarkAll": "Could not mark all as read",
  "common.notifications.couldNotMarkRead": "Could not mark as read",
  "common.notifications.eyebrow": "Notifications",
  "common.notifications.markAllRead": "Mark all as read",
  "common.notifications.markAsRead": "Mark as read",
  "common.notifications.new": "New",
  "common.notifications.noNotifications.desc": "You'll see notifications here when there's activity on your account.",
  "common.notifications.noNotifications.title": "No notifications",
  "common.notifications.signInPrompt": "Sign in to view your notifications.",
  "common.notifications.title": "Notifications",
  "common.notifications.unreadDesc.plural": "You have {n} unread notifications",
  "common.notifications.unreadDesc.singular": "You have {n} unread notification",
  "common.notifications.view": "View",
  "common.profile.bio": "Bio",
  "common.profile.bioPlaceholder": "Tell us a bit about yourself…",
  "common.profile.couldNotLoad": "Could not load profile",
  "common.profile.couldNotSave": "Could not save profile",
  "common.profile.description": "Manage your personal information.",
  "common.profile.email": "Email",
  "common.profile.emailHelp": "Used for notifications and account recovery.",
  "common.profile.eyebrow": "Profile",
  "common.profile.firstName": "First name",
  "common.profile.lastName": "Last name",
  "common.profile.phone": "Phone",
  "common.profile.saveChanges": "Save changes",
  "common.profile.saved": "Profile saved",
  "common.profile.saving": "Saving…",
  "common.profile.signInPrompt": "Sign in to view your profile.",
  "common.profile.title": "Profile",
  "common.settings.account": "Account",
  "common.settings.appearance": "Appearance",
  "common.settings.colourTheme": "Colour theme",
  "common.settings.colourThemeDesc": "Choose light or dark mode, or follow your system.",
  "common.settings.couldNotLoadPrefs": "Could not load preferences",
  "common.settings.currency": "Currency",
  "common.settings.currencyNgn": "Nigerian Naira (₦)",
  "common.settings.description": "Manage your account settings and preferences.",
  "common.settings.eyebrow": "Settings",
  "common.settings.language": "Language",
  "common.settings.locale": "Display language",
  "common.settings.notif.digestDesc": "Receive a weekly summary.",
  "common.settings.notif.digestLabel": "Weekly digest",
  "common.settings.notif.emailDesc": "Receive notifications by email.",
  "common.settings.notif.emailLabel": "Email notifications",
  "common.settings.notif.pushDesc": "Receive push notifications.",
  "common.settings.notif.pushLabel": "Push notifications",
  "common.settings.notif.smsDesc": "Receive notifications by SMS.",
  "common.settings.notif.smsLabel": "SMS notifications",
  "common.settings.notif.urgentDesc": "Only receive urgent notifications.",
  "common.settings.notif.urgentLabel": "Urgent only",
  "common.settings.notifications": "Notifications",
  "common.settings.role": "Role",
  "common.settings.title": "Settings",
  "landlord.bookings.description": "Track all bookings across your properties.",
  "landlord.bookings.eyebrow": "Bookings",
  "landlord.bookings.noBookings.desc": "Bookings will appear here once students start booking your rooms.",
  "landlord.bookings.noBookings.title": "No bookings yet",
  "landlord.bookings.signInPrompt": "Sign in to view your bookings.",
  "landlord.bookings.title": "Bookings",
  "landlord.dashboard.activity": "Recent activity",
  "landlord.dashboard.addProperty": "Add property",
  "landlord.dashboard.addPropertyDesc": "Create a property draft, then add its details, photos and bookable units.",
  "landlord.dashboard.allProperties": "All properties",
  "landlord.dashboard.available": "Available",
  "landlord.dashboard.checkVerification": "Check verification",
  "landlord.dashboard.couldNotLoad": "Could not load dashboard data",
  "landlord.dashboard.description": "Monitor your portfolio, bookings, revenue, and verification status.",
  "landlord.dashboard.due": "Due",
  "landlord.dashboard.eyebrow": "Dashboard",
  "landlord.dashboard.manageRooms": "Manage rooms",
  "landlord.dashboard.needsAttention": "Needs attention",
  "landlord.dashboard.noBookings.desc": "Bookings will appear here once students start booking your rooms.",
  "landlord.dashboard.noBookings.title": "No bookings yet",
  "landlord.dashboard.noPendingPayments": "No pending payments",
  "landlord.dashboard.noProperties.desc": "Add your first property to start receiving bookings.",
  "landlord.dashboard.noProperties.title": "No properties yet",
  "landlord.dashboard.occupancy": "Occupancy",
  "landlord.dashboard.occupancyHint": "{x} of {y} units occupied",
  "landlord.dashboard.occupancyLabel": "Occupied",
  "landlord.dashboard.occupied": "Occupied",
  "landlord.dashboard.payoutsDesc": "Track your payouts",
  "landlord.dashboard.pendingBooking.plural": "{n} pending bookings",
  "landlord.dashboard.pendingBooking.singular": "{n} pending booking",
  "landlord.dashboard.pendingRevenue": "Pending revenue",
  "landlord.dashboard.pendingRevenueHint": "From bookings awaiting payment",
  "landlord.dashboard.pendingVerification.plural": "{n} properties pending verification",
  "landlord.dashboard.pendingVerification.singular": "{n} property pending verification",
  "landlord.dashboard.portfolio": "Portfolio",
  "landlord.dashboard.quickActions": "Quick actions",
  "landlord.dashboard.recentBookings": "Recent bookings",
  "landlord.dashboard.revenueHint.plural": "From {n} bookings",
  "landlord.dashboard.revenueHint.singular": "From {n} booking",
  "landlord.dashboard.signInPrompt": "Sign in to view your landlord dashboard.",
  "landlord.dashboard.title": "Landlord dashboard",
  "landlord.dashboard.total": "Total",
  "landlord.dashboard.totalRevenue": "Total revenue",
  "landlord.dashboard.totalUnits": "Total units",
  "landlord.dashboard.transactionsDesc": "View all your transactions",
  "landlord.dashboard.unitsHint.plural": "{n} units",
  "landlord.dashboard.unitsHint.singular": "{n} unit",
  "landlord.dashboard.verificationDescAllVerified": "All your properties are verified.",
  "landlord.dashboard.verificationDescPending": "Some properties are still pending verification.",
  "landlord.dashboard.viewAll": "View all",
  "landlord.dashboard.viewBookings": "View bookings",
  "landlord.dashboard.yourProperties": "Your properties",
  "landlord.payouts.bank": "Bank",
  "landlord.payouts.description": "Track your payouts and settlement history.",
  "landlord.payouts.eyebrow": "Payouts",
  "landlord.payouts.fee": "Platform fee",
  "landlord.payouts.gross": "Gross",
  "landlord.payouts.grossVolume": "Gross volume",
  "landlord.payouts.inProgress": "In progress",
  "landlord.payouts.noPayouts.desc": "Your payouts will appear here once bookings are confirmed and settled.",
  "landlord.payouts.noPayouts.title": "No payouts yet",
  "landlord.payouts.pending": "Pending",
  "landlord.payouts.platformFees": "Platform fees",
  "landlord.payouts.scheduled": "Scheduled",
  "landlord.payouts.settled": "Settled",
  "landlord.payouts.settledAt": "Settled on",
  "landlord.payouts.settledCount.plural": "{n} settled payouts",
  "landlord.payouts.settledCount.singular": "{n} settled payout",
  "landlord.payouts.signInPrompt": "Sign in to view your payouts.",
  "landlord.payouts.title": "Payouts",
  "landlord.profile.businessDetails": "Business details",
  "landlord.profile.businessName": "Business name",
  "landlord.profile.businessNamePlaceholder": "e.g. Akoka Properties Ltd.",
  "landlord.profile.description": "Manage your landlord profile and business details.",
  "landlord.profile.displayName": "Display name",
  "landlord.profile.landlordBadge": "Landlord",
  "landlord.profile.officeAddress": "Office address",
  "landlord.profile.officeAddressPlaceholder": "e.g. 12 Allen Avenue, Ikeja",
  "landlord.profile.rcNumber": "RC number",
  "landlord.profile.rcNumberPlaceholder": "e.g. RC1234567",
  "landlord.profile.saveProfile": "Save profile",
  "landlord.profile.title": "Landlord profile",
  "landlord.properties.available": "Available",
  "landlord.properties.couldNotLoad": "Could not load properties",
  "landlord.properties.description": "Manage your properties, listing details and bookable units.",
  "landlord.properties.eyebrow": "Properties",
  "landlord.properties.noProperties.desc": "Add your first property to start receiving bookings.",
  "landlord.properties.noProperties.title": "No properties yet",
  "landlord.properties.searchPlaceholder": "Search by name or area…",
  "landlord.properties.signInPrompt": "Sign in to view your properties.",
  "landlord.properties.title": "Your properties",
  "landlord.properties.units": "Units",
  "landlord.settings.dark": "Dark",
  "landlord.settings.description": "Manage your landlord preferences.",
  "landlord.settings.light": "Light",
  "landlord.settings.notif.digestDesc": "Receive a weekly summary of activity.",
  "landlord.settings.notif.emailDesc": "Receive booking and payment notifications by email.",
  "landlord.settings.notif.pushDesc": "Receive push notifications in your browser.",
  "landlord.settings.system": "System",
  "landlord.transactions.couldNotLoad": "Could not load transactions",
  "landlord.transactions.description": "Every transaction across your properties, with receipts.",
  "landlord.transactions.exportCsv": "Export CSV",
  "landlord.transactions.eyebrow": "Transactions",
  "landlord.transactions.grossReceived": "Gross received",
  "landlord.transactions.netBeforeFee": "Net before platform fee",
  "landlord.transactions.noTransactions.desc": "Transactions will appear here once you start receiving bookings.",
  "landlord.transactions.noTransactions.title": "No transactions yet",
  "landlord.transactions.paymentFees": "Payment fees",
  "landlord.transactions.receipt": "Receipt",
  "landlord.transactions.receiptPdf": "Receipt (PDF)",
  "landlord.transactions.signInPrompt": "Sign in to view your transactions.",
  "landlord.transactions.title": "Transactions",
  "shell.couldNotSignOut": "Could not sign out",
  "shell.couldNotSignOutDesc": "Please check your connection and try again.",
  "student.bookings.bookedAt": "Booked on",
  "student.bookings.checkIn": "Check-in",
  "student.bookings.checkOut": "Check-out",
  "student.bookings.couldNotLoad": "Could not load bookings",
  "student.bookings.description": "Track your active bookings, holds, and payment status.",
  "student.bookings.eyebrow": "Bookings",
  "student.bookings.noBookings.desc": "You haven't booked any rooms yet. Browse properties to get started.",
  "student.bookings.paidInFull": "Paid in full",
  "student.bookings.signInPrompt": "Sign in to view your bookings.",
  "student.bookings.title": "Your bookings",
  "student.dashboard.activeBookings": "Active bookings",
  "student.dashboard.allSettled": "All settled",
  "student.dashboard.awaitingPayment": "Awaiting payment",
  "student.dashboard.bookingAwaiting.plural": "{n} bookings awaiting payment",
  "student.dashboard.bookingAwaiting.singular": "{n} booking awaiting payment",
  "student.dashboard.bookingAwaitingDesc.plural": "Complete payment to confirm your holds before they expire.",
  "student.dashboard.bookingAwaitingDesc.singular": "Complete payment to confirm your hold before it expires.",
  "student.dashboard.browseProperties": "Browse properties",
  "student.dashboard.completeProfile": "Complete your student profile to start booking",
  "student.dashboard.completeProfileAction": "Complete profile",
  "student.dashboard.completeProfileDesc": "Add your university, matric number, and emergency contact. This takes 2 minutes.",
  "student.dashboard.couldNotLoad": "Could not load: {items}. Please refresh.",
  "student.dashboard.eyebrow": "Dashboard",
  "student.dashboard.getSupport": "Get support",
  "student.dashboard.holdExpired": "Hold expired",
  "student.dashboard.new": "New",
  "student.dashboard.noBookings.desc": "Browse properties and place a hold to start your first booking.",
  "student.dashboard.noBookings.title": "No bookings yet",
  "student.dashboard.outstanding": "Outstanding",
  "student.dashboard.paid": "Paid",
  "student.dashboard.payNow": "Pay now",
  "student.dashboard.paymentHistory": "Payment history",
  "student.dashboard.recentBookings": "Recent bookings",
  "student.dashboard.recentNotifications": "Recent notifications",
  "student.dashboard.recentPayments": "Recent payments",
  "student.dashboard.savedProperties": "Saved properties",
  "student.dashboard.searchAccommodation": "Search accommodation",
  "student.dashboard.signInPrompt": "Sign in with a real account to view your dashboard.",
  "student.dashboard.title": "Student dashboard",
  "student.dashboard.totalPaid": "Total paid",
  "student.dashboard.viewAll": "View all",
  "student.dashboard.welcome": "Welcome, {name}",
  "student.dashboard.welcomeDesc": "Manage your bookings, payments, saved properties, and support tickets.",
  "student.payments.awaiting": "Awaiting confirmation",
  "student.payments.backendVerified": "Backend verified",
  "student.payments.bookingRef": "Booking ref",
  "student.payments.couldNotLoad": "Could not load payments",
  "student.payments.description": "Every payment you've made through NetLodge, with downloadable receipts.",
  "student.payments.downloadReceipt": "Download receipt",
  "student.payments.fee": "Fee",
  "student.payments.gateway": "Gateway",
  "student.payments.noPayments.desc": "Your payments will appear here once you start booking rooms.",
  "student.payments.noPayments.title": "No payments yet",
  "student.payments.paidThisYear": "Paid this year",
  "student.payments.pendingPayments": "Pending payments",
  "student.payments.reason": "Reason",
  "student.payments.signInPrompt": "Sign in to view your payment history.",
  "student.payments.successfulPayments.plural": "{n} successful payments",
  "student.payments.successfulPayments.singular": "{n} successful payment",
  "student.payments.title": "Payment history",
  "student.saved.couldNotRemove": "Could not remove",
  "student.saved.description": "Properties you've saved to revisit later.",
  "student.saved.eyebrow": "Saved",
  "student.saved.noSaved.desc": "Tap the heart icon on any property to save it here.",
  "student.saved.noSaved.title": "No saved properties",
  "student.saved.priceOnRequest": "Price on request",
  "student.saved.remove": "Remove",
  "student.saved.removedToast": "Removed from saved",
  "student.saved.savedAt": "Saved on",
  "student.saved.signInPrompt": "Sign in to view your saved properties.",
  "student.saved.title": "Saved properties",

  "common.unit": "Unit",
  "nav.agent.assignments": "Assignments",
  "nav.agent.bankDetails": "Payout references",
  "nav.agent.commissions": "Commissions",
  "nav.agent.dashboard": "Dashboard",
  "nav.agent.enquiries": "Enquiries",
  "nav.agent.notifications": "Notifications",
  "nav.agent.profile": "Profile",
  "nav.agent.payouts": "Payouts",
  "nav.agent.verification": "Verification",
  "nav.agent.bookings": "Bookings",
  "nav.agent.messages": "Messages",
  "nav.agent.support": "Support",
  "nav.agent.properties": "Properties",
  "nav.agent.referrals": "Referrals",
  "nav.agent.settings": "Settings",
  "nav.financeAdmin.auditTrail": "Audit trail",
  "nav.financeAdmin.commissions": "Commissions",
  "nav.financeAdmin.commissionList": "Commission list",
  "nav.financeAdmin.disputes": "Disputes",
  "nav.financeAdmin.journal": "Journal",
  "nav.financeAdmin.modifications": "Modifications",
  "nav.financeAdmin.payments": "Payments",
  "nav.financeAdmin.payouts": "Payouts",
  "nav.financeAdmin.bankAccounts": "Bank accounts",
  "nav.financeAdmin.reconciliation": "Reconciliation",
  "nav.financeAdmin.refunds": "Refunds",
  "nav.financeAdmin.reports": "Reports",
  "nav.financeAdmin.transactions": "Transactions",
  "nav.group.account": "Account",
  "nav.group.configuration": "Configuration",
  "nav.group.marketplaceOversight": "Marketplace oversight",
  "nav.group.operations": "Operations",
  "nav.group.platform": "Platform",
  "nav.group.submissions": "Submissions",
  "nav.group.trustSystem": "Trust & system",
  "nav.group.workspace": "Workspace",
  "nav.landlord.availability": "Availability",
  "nav.landlord.bookings": "Bookings",
  "nav.landlord.dashboard": "Dashboard",
  "nav.landlord.getStarted": "Get started",
  "nav.landlord.notifications": "Notifications",
  "nav.landlord.payouts": "Payouts",
  "nav.landlord.pricing": "Pricing",
  "nav.landlord.profile": "Profile",
  "nav.landlord.properties": "Properties",
  "nav.landlord.reports": "Reports",
  "nav.landlord.settings": "Settings",
  "nav.landlord.staff": "Agents",
  "nav.landlord.bankDetails": "Payout references",
  "nav.landlord.messages": "Messages",
  "nav.landlord.reviews": "Reviews",
  "nav.landlord.support": "Support",
  "nav.landlord.referrals": "Refer friends",
  "nav.landlord.transactions": "Transactions",
  "nav.landlord.verification": "Verification",
  "nav.student.bookings": "Bookings",
  "nav.student.referrals": "Refer friends",
    "nav.student.kyc": "Verification",
    "nav.student.messages": "Messages",
    "nav.student.maintenance": "Maintenance",
  "nav.student.dashboard": "Dashboard",
  "nav.student.findAccommodation": "Find accommodation",
  "nav.student.notifications": "Notifications",
  "nav.student.payments": "Payments",
  "nav.student.profile": "Profile",
  "nav.student.refunds": "Refunds",
  "nav.student.saved": "Saved",
  "nav.student.security": "Security",
  "nav.student.settings": "Settings",
  "nav.student.support": "Support",
  "nav.superAdmin.announcements": "Announcements",
"nav.superAdmin.loginEvents": "Login events",
"nav.superAdmin.loginAlerts": "Login alerts",
"nav.superAdmin.fraudDetection": "Fraud detection",
"nav.superAdmin.smsLog": "SMS log",
"nav.superAdmin.analyticsOverview": "Analytics overview",
"nav.superAdmin.feeConfig": "Fee configuration",
"nav.superAdmin.dsar": "DSAR requests",
"nav.superAdmin.verificationOverview": "Verification overview",
"nav.superAdmin.financeOverview": "Finance overview",
"nav.superAdmin.supportOverview": "Support overview",
"nav.superAdmin.verificationEscalations": "Verification escalations",
"nav.superAdmin.supportEscalations": "Support escalations",
"nav.superAdmin.landlordReviews": "Landlord reviews",
"nav.superAdmin.propertyReviews": "Property reviews",
  "nav.superAdmin.auditLogs": "Audit logs",
  "nav.superAdmin.commissions": "Commissions",
  "nav.superAdmin.facilities": "Facilities",
  "nav.superAdmin.finance": "Finance",
  "nav.superAdmin.integrations": "Integrations",
  "nav.superAdmin.locations": "Locations",
  "nav.superAdmin.overview": "Overview",
  "nav.superAdmin.rolesPermissions": "Roles & permissions",
  "nav.superAdmin.security": "Security",
  "nav.superAdmin.staff": "Staff",
  "nav.superAdmin.support": "Support",
  "nav.superAdmin.systemHealth": "System health",
  "nav.superAdmin.testimonials": "Testimonials",
  "nav.superAdmin.universities": "Universities",
  "nav.superAdmin.users": "Users",
  "nav.superAdmin.verifications": "Verifications",
  "nav.supportStaff.conversations": "Conversations",
  "nav.supportStaff.customers": "Customers",
  "nav.supportStaff.escalations": "Escalations",
  "nav.supportStaff.knowledgeBase": "Knowledge base",
  "nav.supportStaff.reports": "Reports",
  "nav.supportStaff.tickets": "Tickets",
  "nav.verificationOfficer.decisionHistory": "Decision history",
  "nav.verificationOfficer.escalations": "Escalations",
  "nav.verificationOfficer.landlords": "Landlords",
  "nav.verificationOfficer.properties": "Properties",
  "nav.verificationOfficer.reviewQueue": "Review queue",
  "nav.verificationOfficer.roomEvidence": "Room evidence",
  "nav.verificationOfficer.studentKyc": "Student KYC",
  "shell.dashboard": "Dashboard",
  "shell.mainNav": "Main navigation",
  "shell.openMenu": "Open menu",
  "shell.profile": "Profile",
  "shell.settings": "Settings",
  "shell.signOut": "Sign out",
  "shell.signingOut": "Signing out…",
  "shell.viewSite": "View site",

  "legal.eyebrow": "Legal",
  "legal.cookies.title": "Cookie Policy",
  "legal.cookies.description": "How and why NetLodge uses cookies and similar technologies.",
  "legal.privacy.title": "Privacy Policy",
  "legal.privacy.description": "How NetLodge collects, uses, and protects your personal data.",
  "legal.terms.title": "Terms of Service",
  "legal.terms.description": "The terms and conditions for using NetLodge.",
  "propertyDetail.floors": "Floors",
  "propertyDetail.totalUnits": "Total units",
  "propertyDetail.availableUnits": "Available",
  "propertyDetail.breadcrumb": "Breadcrumb",
  "propertyDetail.home": "Home",
  "propertyDetail.eachUnitBookable": "Each unit below is its own bookable entity with its own photos, facilities, and price. Click a unit to see its full image gallery and booking terms.",
  "propertyDetail.buildingWideFacilities": "These are building-wide facilities shared across all units. In-unit facilities are listed on each individual room page.",
  "propertyDetail.addressSharedAfterBooking": "The listing shows the public location. Confirm the exact address and viewing arrangements with the landlord before you pay.",
  "roomDetail.bookingTerms": "Booking terms",
  "roomDetail.unitCurrently": "This unit is currently",
  "roomDetail.furnishing": "Furnishing",
  "roomDetail.noPhotos.title": "No photos available for this unit yet",
  "roomDetail.noPhotos.desc": "Ask the landlord to upload photos, or schedule a visit.",
  "roomDetail.capacity": "Capacity",
  "roomDetail.size": "Size",
  "roomDetail.person": "person",
  "roomDetail.people": "people",
  "roomDetail.previous": "Previous",
  "roomDetail.next": "Next",
  "error.title": "Something went wrong",
  "error.description": "An unexpected error occurred. Please try again.",
  "error.retry": "Try again",
  "hero.search.ariaLabel": "Search accommodation",
  "hero.search.placeholder": "Property name, area, or keyword",
  "hero.search.budget": "Budget",

  "hero.search.advancedFilters": "Advanced filters",
  "hero.search.searchButton": "Search",

  "hero.servingArea": "Now serving UNILAG, Akoka, Yaba, Bariga & Somolu",

  "universityDetail.neighbourhoods.title": "Where students live around {shortName}",
  "universityDetail.properties.title": "Accommodation around {shortName}",
  "universityDetail.properties.empty.desc": "We're onboarding landlords around {shortName}. Check back soon or sign up to be notified.",

  "roomDetail.bookingFailed": "Booking failed",
  "roomDetail.couldNotCreateBooking": "Could not create booking",
  "roomDetail.signInRealAccount": "Please sign in with a real account to book this room.",
  "roomDetail.dragToLook": "Drag to look around",
  "roomDetail.video": "Video",
  "roomDetail.tour360": "360° Tour",
  "propertyDetail.couldNotStartConversation": "Could not start conversation",
  "propertyDetail.couldNotUpdateSaved": "Could not update saved properties",
  "propertyDetail.removedFromSaved": "Removed from saved",

};

// ─── Igbo ─────────────────────────────────────────────────────────────
const ig: Translations = {
  "nav.search": "Chọọ",
  "theme.light": "Ìhè",
  "theme.dark": "Ọchịchịrị",
  "theme.system": "Sistemụ",
  "theme.ariaLabel": "Ụdị ngosi: {mode}. Pịa ka ịgbanwe.",
  "theme.nextMode": "Ọzọ: {mode}",
  "language.ariaLabel": "Asụsụ: {language}. Pịa ka ịgbanwe.",
  "language.menuLabel": "Họrọ asụsụ",
  "nav.universities": "Mahadum",
  "nav.properties": "Ụlọ obibi",
  "nav.howItWorks": "Otu o si arụ ọrụ",
  "nav.safety": "Nchebe",
  "nav.help": "Enyemaka",
  "nav.signIn": "Banye",
  "nav.getStarted": "Malite",
  "nav.dashboard": "Dashbọọdụ",
  "nav.student.referrals": "Kpọọ ndị enyi",
  "nav.signOut": "Pụọ",
  "nav.viewSite": "Lee saịtị",
  "nav.goToDashboard": "Gaa na dashbọọdụ",
  "nav.signedInAs": "Ị banyere dịka",
  "nav.settings": "Ntọala",
  "nav.signingOut": "Na-apụ…",
  "nav.openMenu": "Mepee menu",
  "nav.closeMenu": "Mechie menu",
  "nav.navigationMenu": "Nchịkọta ụzọ",
  "nav.primaryNav": "Isi ụzọ",
  "footer.discover": "Chọpụta",
  "footer.trustSafety": "Ntụkwasị obi na nchekwa",
  "footer.forLandlords": "Maka ndị nwe ụlọ",
  "footer.support": "Nkwado",
  "footer.searchAccommodation": "Chọọ ebe obibi",
  "footer.verification": "Nyocha na nkwenye",
  "footer.bookingSafety": "Nchekwa ndoputa",
  "footer.reportListing": "Kọọ ụlọ e depụtara",
  "footer.privacyPolicy": "Iwu nzuzo",
  "footer.listAProperty": "Depụta ụlọ gị",
  "footer.landlordGuide": "Nduzi ndị nwe ụlọ",
  "footer.termsOfService": "Usoro ojiji",
  "footer.helpCentre": "Ebe enyemaka",
  "footer.contactUs": "Kpọtụrụ anyị",
  "footer.cookiePolicy": "Iwu kuki",
  "footer.description": "NetLodge bụ ahịa ebe obibi ụmụ akwụkwọ n'akụkụ mahadum dị iche iche na Naịjirịa — tụnyere ọnụ ụlọ, ọ bụghị naanị ụlọ dum.",
  "footer.copyright": "E mepụtara ya maka ụmụ akwụkwọ Naịjirịa.",
  "footer.verificationNote": "Enwere ike iziga akwụkwọ onye nwe ụlọ maka nyocha. Lelee ọnọdụ nyocha dị na ndepụta ọ bụla ma nyochaa ọnụ ụlọ tupu ịkwụ ụgwọ.",
  "hero.titlePrefix": "Chọta",
  "hero.titleHighlight": "ebe obibi ụmụ akwụkwọ",
  "hero.titleSuffix": "na Naịjirịa.",
  "hero.findYourKind": "Chọta ụdị ebe obibi dabara gị",
  "hero.popularUniversities": "Mahadum a ma ama",
  "hero.howItWorks": "Otu ọ na-arụ ọrụ",
  "hero.browseAll": "Chọọ niile",
  "hero.viewAll": "Hụ niile",
  "hero.title": "Chọta ebe obibi ụmụ akwụkwọ a nyochara na Naịjirịa.",
  "hero.subtitle": "NetLodge na-enyere ụmụ akwụkwọ aka ịchọta ebe obibi n'akụkụ mahadum dị iche iche na Naịjirịa. Lelee ọnụ ụlọ nke ọ bụla, nyochaa ihe ndị dị n'ime ya, ma debe kpọmkwem ọnụ ụlọ ị ga-ebi.",
  "hero.browse": "Chọọ ebe obibi",
  "hero.listProperty": "Depụta ụlọ gị",
  "hero.stats.verifiedProperties": "Ụlọ ndị e bipụtara",
  "hero.stats.availableRooms": "Ọnụ ụlọ ndị dị",
  "hero.stats.universities": "Mahadum",
  "home.whereWeAre.eyebrow": "Ebe ị ga-ahụ anyị",
  "home.whereWeAre.title": "Mahadum na mpaghara anyị na-eje ozi",
  "home.whereWeAre.viewAll": "Mahadum niile",
  "home.whereWeAre.verified": "A nyochara",
  "home.whereWeAre.pending": "Ka a na-enyocha",
  "home.whereWeAre.listings": "ndepụta ụlọ a nyochara",
  "home.categories.eyebrow": "Chọọ site n'ụdị ọnụ ụlọ",
  "home.categories.title": "Họrọ ebe obibi dabara n'ụdị ndụ gị",
  "home.categories.subtitle": "Site na self-contain ruo n'ọnụ ụlọ a na-ekerịta, nhọrọ ọ bụla bụ ezigbo ebe obibi ị nwere ike ilele ma debe.",
  "home.categories.selfContain": "Self-contain",
  "home.categories.singleRoom": "Ọnụ ụlọ nkeonwe",
  "home.categories.sharedRoom": "Ọnụ ụlọ a na-ekerịta",
  "home.categories.bedSpace": "Ebe akwa",
  "home.categories.apartment": "Apatiment",
  "home.categories.studio": "Studio",
  "home.benefits.eyebrow": "Ihe mere ị ga-eji họrọ NetLodge",
  "home.benefits.title": "E wuru ya maka ebe obibi ụmụ akwụkwọ",
  "home.benefits.subtitle": "Tụnyere nkọwa ọnụ ụlọ na nnweta ya, nyochaa ozi ndepụta, ma kwụọ ụgwọ site na checkout nke backend kwadoro.",
  "home.benefits.verifiedListing.title": "Nyocha akwụkwọ onye nwe ụlọ",
  "home.benefits.verifiedListing.desc": "Ndị nwe ụlọ nwere ike iziga ID gọọmentị na ihe akaebe ikike ụlọ maka nyocha. Lelee ọnọdụ nyocha nke ụlọ ọ bụla ma hazie ịhụ ya tupu ịkwụ ụgwọ.",
  "home.benefits.bookActualRoom.title": "Debe kpọmkwem ọnụ ụlọ ị họọrọ",
  "home.benefits.bookActualRoom.desc": "A na-ewere ọnụ ụlọ ọ bụla a pụrụ ịgbazite—gụnyere self-contain na apartment—dịka ebe obibi dị iche nke nwere ike inwe ndoputa nke ya. Lelee ọnụ ụlọ ahụ n'onwe ya, ọ bụghị naanị ụlọ ahụ dum.",
  "home.benefits.holdBeforePay.title": "Debe ọnụ ụlọ nwa oge tupu ịkwụ ụgwọ",
  "home.benefits.holdBeforePay.desc": "Ị nwere ike ijide ọnụ ụlọ nwa oge ka ị na-akwadebe ịkwụ ụgwọ. Sistemụ NetLodge na-achịkwa njide a iji gbochie mmadụ abụọ idebe otu ọnụ ụlọ.",
  "home.benefits.transparentPricing.title": "Ọnụahịa doro anya",
  "home.benefits.transparentPricing.desc": "Lee ụgwọ ụlọ, ụgwọ ọrụ, ego nkwụnye nchekwa na ụgwọ ikpo okwu tupu ịkwụ ụgwọ. Enweghị ụgwọ onye nnọchi anya zoro ezo ma ọ bụ ụgwọ a na-atụghị anya ya.",
  "home.faqs.eyebrow": "Ajụjụ a na-ajụkarị",
  "home.faqs.title": "Azịza nye ajụjụ ndị a na-ajụkarị",
  "home.faqs.subtitle": "Ihe ụmụ akwụkwọ na ndị nwe ụlọ na-ajụ tupu ha edobe ma ọ bụ depụta ụlọ.",
  "home.faqs.q1": "Kedu ka m ga-esi mara na ụlọ e depụtara bụ ezigbo ụlọ?",
  "home.faqs.a1": "Ndị nwe ụlọ nwere ike iziga ID gọọmentị na ihe akaebe ikike ụlọ maka nyocha akaụntụ. Ụlọ ọ bụla nwere ọnọdụ nyocha nke ya. Nyocha akwụkwọ anaghị dochie anya nyocha nke gị banyere ọnụ ụlọ ma ọ bụ akụrụngwa ya.",
  "home.faqs.q2": "A na m edebe ọnụ ụlọ ka ọ bụ ụlọ dum?",
  "home.faqs.a2": "Ị na-edeba otu ọnụ ụlọ a nwere ike idebe — nke nwere ike ịbụ self-contain, ọnụ ụlọ nkeonwe, ohere akwa, ma ọ bụ apatiment dum. Ọnụ ụlọ ọ bụla nwere njirimara ya, foto, ụlọ ọrụ, ọnụahịa na ịdị adị ya.",
  "home.faqs.q3": "Kedu ka ịkwụ ụgwọ si arụ ọrụ?",
  "home.faqs.a3": "Ozugbo ị malitere idebe akwụkwọ, ị ga-enweta njide nwa oge na njikọ ịkwụ ụgwọ Paystack. A na-akwado idebe akwụkwọ gị naanị mgbe backend kwadoro ịkwụ ụgwọ. Anyị anaghị ewepụta ịkwụ ụgwọ dị ka nke gara nke ọma site na bọsa.",
  "home.faqs.q4": "M enwere ike itinye ọtụtụ ọnụ ụlọ n'otu ụlọ?",
  "home.faqs.a4": "Ị nwere ike itinye ọnụ ụlọ ma ọ bụ apartment n'otu n'otu n'ụlọ ọ bụla. Unit ọ bụla nwere aha, ụdị, ikike mmadụ, ụgwọ ụlọ na ụgwọ ndị ọzọ. Enweghị bulk creation ugbu a.",
  "home.faqs.q5": "Kedu mahadum ndị a na-akwado?",
  "home.faqs.a5": "Anyị malitere na UNILAG, Akoka, Yaba, Bariga na Somolu. A na-ewelite mahadum ndị ọzọ — ị nwere ike ịrịọ mahadum gị site na fọmị mpịakọta.",
  "home.faqs.q6": "M nwere ike idepụta ụlọ m na-elekọta maka onye ọzọ?",
  "home.faqs.a6": "Ee, ma ọ bụrụ na onye nwe ụlọ nyere gị ikike. Onye nwe ụlọ nwere ike kenye gị dịka Agent ma họrọ ọrụ ị ga-arụ. Agent nwere ike ijikwa ọrụ ụlọ e kenyere ya, mana ọ gaghị agbanwe onye nwe ụlọ, jikwaa ego onye nwe ụlọ ma ọ bụ nkwụghachi, ma ọ bụ kwado nyocha.",
  "home.trust.eyebrow": "Ndịnwe na nchebe",
  "home.trust.title": "Nyocha akwụkwọ onye nwe ụlọ",
  "home.trust.subtitle": "Anyị na-enyocha ID gọọmentị na akwụkwọ ikike ụlọ onye nwe ụlọ mgbe o tinyere ha. Nke a anaghị akwado ọnọdụ ụlọ ahụ ma ọ bụ dochie anya ịhụ ụlọ n'onwe gị.",
  "home.trust.step1.title": "Nyocha njirimara",
  "home.trust.step1.desc": "Ndị nwe ụlọ na-ebufe ID gọọmentị (NIN, ikike ịnya ụgbọala, ma ọ bụ paspọtụ mba ụwa).",
  "home.trust.step2.title": "Nyocha akwụkwọ ikike ụlọ",
  "home.trust.step2.desc": "Onye nwe ụlọ na-etinye ihe akaebe ikike ụlọ dịka Certificate of Occupancy, deed ma ọ bụ survey plan.",
  "home.featuredProperty.view": "Lee",
  "home.featured.eyebrow": "Ebe obibi a kwadoro",
  "home.featured.title": "Ebe mgbasa ozi pụrụ iche",
  "home.featured.description": "Ụlọ obibi ndị e nyochara nke ọma ka a na-egosi ebe a dịka mgbasa ozi mgbe oge mgbasa ozi ha ka dị.",
  "home.featured.viewAll": "Ụlọ niile",
  "home.featured.emptyState": "Ebe mgbasa ozi pụrụ iche ga-apụta ebe a mgbe ha dị.",
  "home.featured.sponsored": "Mgbasa ozi",
  "home.featured.placement": "Ebe mgbasa ozi pụrụ iche",
  "home.fresh.eyebrow": "Ọhụrụ na NetLodge",
  "home.fresh.title": "Ọnụ ụlọ e depụtara nso nso a",
  "home.fresh.description": "Chọgharịa ndepụta ụlọ ndị e bipụtara ọhụrụ.",
  "home.fresh.ariaLabel": "Ụlọ e depụtara nso nso a",
  "home.studentBenefits.eyebrow": "Maka ụmụ akwụkwọ",
  "home.studentBenefits.title": "Gịnị mere ụmụ akwụkwọ ji ahọrọ NetLodge",
  "home.studentBenefits.description": "Ahịa e mepụtara gburugburu otu ụmụ akwụkwọ Naịjirịa si achọ ma nweta ebe obibi.",
  "home.studentBenefits.builtForCampus.title": "E mepụtara maka mahadum gị",
  "home.studentBenefits.builtForCampus.desc": "Họrọ site na mahadum, mpaghara na anya ịga klas.",
  "home.studentBenefits.safeHolds.title": "Njide dị nchebe",
  "home.studentBenefits.safeHolds.desc": "Njide nke sava na-achịkwa na-edobe ọnụ ụlọ ka ị na-ahazi ịkwụ ụgwọ.",
  "home.studentBenefits.honestListings.title": "Edemede eziokwu",
  "home.studentBenefits.honestListings.desc": "Lelee nkọwa ọnụ ụlọ, nnweta ya na foto tupu idebe ya. Lelee ọnụ ụlọ na akụrụngwa ya kpọmkwem tupu ịkwụ ụgwọ.",
  "home.studentBenefits.realSupport.title": "Nkwado dị adị",
  "home.studentBenefits.realSupport.desc": "Mepee tiketi site na dashbọọdụ gị ma mmadụ ga-azaghachi gị.",
  "home.studentBenefits.createAccount": "Mepụta akaụntụ ụmụ akwụkwọ gị",
  "home.landlordCta.eyebrow": "Maka ndị nwe ụlọ",
  "home.landlordCta.title": "Depụta ụlọ gị. Jikwaa ọnụ ụlọ gị.",
  "home.landlordCta.description": "Jikwaa ụlọ gị, tinye units ndị a pụrụ idebe, debe ụgwọ ụlọ na ụgwọ ndị ọzọ maka unit ọ bụla, soro bookings ma rịọ payouts site na dashboard gị.",
  "home.landlordCta.feature1": "Mepụta draft ụlọ, wee tinye nkọwa na foto ya",
  "home.landlordCta.feature2": "Debe ụgwọ ụlọ na ụgwọ ndị ọzọ maka unit ọ bụla",
  "home.landlordCta.feature3": "Tinye ọnụ ụlọ na apartment n'otu n'otu n'ụlọ ọ bụla",
  "home.landlordCta.feature4": "Soro bookings, azụmahịa na arịrịọ payout",
  "home.landlordCta.startListing": "Malite idepụta",
  "home.landlordCta.guide": "Nduzi onye nwe ụlọ",
  "home.howItWorksCta.title": "Ijí chọta ebe obibi ụmụ akwụkwọ?",
  "home.howItWorksCta.description": "Chọgharịa ndepụta ụlọ ndị e bipụtara, lelee ọnọdụ nyocha nke ụlọ ọ bụla, tụnyere nkọwa na foto ọnụ ụlọ, ma debe unit ị họọrọ.",
  "home.howItWorksCta.browse": "Chọọ ebe obibi",
  "home.howItWorksCta.howItWorks": "Otu ọ na-arụ ọrụ",
  "home.testimonials.eyebrow": "Site n'obodo NetLodge",
  "home.testimonials.title": "Ihe ụmụ akwụkwọ na ndị nwe ụlọ na-ekwu",
  "home.testimonials.description": "Akụkọ ụmụ akwụkwọ na ndị nwe ụlọ na-eji NetLodge kesara.",
  "search.eyebrow": "Chọọ ebe obibi",
  "search.title": "Chọta ebe obibi kwesịrị gị",
  "search.description": "Họrọ mahadum, mpaghara, oke ego, ụdị ọnụ ụlọ na ihe ndị dị n'ime ya iji chọta ebe obibi dabara gị.",
  "search.placeholder": "Aha ụlọ, mpaghara, ma ọ bụ okwu",
  "search.sortBy": "Hazie site na",
  "search.sortRelevance": "Ndị kacha dabara",
  "search.sortPriceAsc": "Ọnụahịa: site na nke kacha ala ruo nke kacha elu",
  "search.sortPriceDesc": "Ọnụahịa: site na nke kacha elu ruo nke kacha ala",
  "search.sortNewest": "Ọhụrụ",
  "search.university": "Mahadum",
  "search.anyUniversity": "Mahadum ọ bụla",
  "search.neighbourhood": "Mpaghara",
  "search.anyNeighbourhood": "Mpaghara ọ bụla",
  "search.annualRent": "Ụgwọ ụlọ kwa afọ (NGN)",
  "search.min": "Ala",
  "search.max": "Elu",
  "search.unitType": "Ụdị ọnụ ụlọ",
  "search.facilities": "Ihe ndị dị n'ime ụlọ",
  "search.resetAll": "Kpochapụ nhọrọ niile",
  "search.filters": "Nhọrọ",
  "search.activeCount": "Nhọrọ {n} dị ugbu a",
  "search.searching": "A na-achọ…",
  "search.resultsCount": "Ahụrụ ebe obibi {n}",
  "search.pagination": "Ibe nsonaazụ ọchụchọ",
  "search.filterByUniversity": "Họrọ mahadum",
  "search.filterByNeighbourhood": "Họrọ agbata obi",
  "search.minAnnualRent": "Ego mgbazinye kwa afọ kacha nta",
  "search.maxAnnualRent": "Ego mgbazinye kwa afọ kacha elu",
  "search.searchProperties": "Chọọ ebe obibi",
  "search.sortProperties": "Hazie ebe obibi",
  "search.unavailable.title": "Ọchụchọ adịghị ugbu a",
  "search.unavailable.description": "Biko nwaa ọzọ n'oge na-adịghị anya.",
  "search.retry": "Nwaa ọzọ",
  "search.previousResults": "A na-egosi nsonaazụ gara aga n'ihi na ọchụchọ ọhụrụ ahụ adaghị.",
  "search.resultSingular": "Ahụrụ ebe obibi {n}",
  "search.clearFilters": "Kpochapụ ihe nzacha",
  "search.listView": "Ndepụta",
  "search.mapView": "Maapụ",
  "search.noMatches.title": "Ahụghị ebe obibi dabara na nhọrọ gị",
  "search.noMatches.description": "Gbalịa ịgbanwe oke ego, gbasaa mpaghara ị na-achọ, ma ọ bụ họrọ ụdị ọnụ ụlọ ọzọ.",
  "properties.eyebrow": "Ndepụta ụlọ",
  "properties.title": "Chọgharịa ụlọ ndị e bipụtara",
  "properties.description": "Chọgharịa ndepụta ebe obibi ndị e bipụtara. Tụnyere nkọwa ọnụ ụlọ, nnweta, ebe ọ dị na ọnụahịa. Lelee ọnọdụ nyocha ụlọ ọ bụla ma kwenye ọnụ ụlọ na oge ịhụ ya na onye nwe ụlọ tupu ịkwụ ụgwọ.",
  "properties.placeholder": "Chọọ site na aha, mpaghara, ma ọ bụ okwu…",
  "properties.allUniversities": "Mahadum niile",
  "properties.error.title": "Enweghị ike ibu ụlọ",
  "properties.error.description": "Biko mee ka ibe a dị ọhụrụ ma ọ bụ nwaa ọzọ n'oge na-adịghị anya.",
  "properties.loading": "Na-ebu ebe obibi",
  "properties.updating": "A na-emelite nsonaazụ…",
  "properties.previousResults": "A na-egosi nsonaazụ ikpeazụ gara nke ọma n'ihi na arịrịọ ọhụrụ ahụ adaghị.",
  "properties.retry": "Nwaa ọzọ",
  "properties.empty.title": "Ọ dịghị ụlọ a chọtara",
  "properties.empty.description": "Gbalịa ịgbanwe chọọchọ gị ma ọ bụ leeghachi anya ka ndị nwe ụlọ na-edepụta ụlọ ọhụrụ.",
  "properties.showing": "Na-egosi {x} nke {y} ụlọ",
  "properties.previous": "Tupu",
  "properties.next": "Na-esote",
  "properties.pageOf": "Peeji {x} nke {y}",
  "properties.landlordCta.prefix": "Ị bụ onye nwe ụlọ nwere ọnụ ụlọ iji tinye?",
  "properties.landlordCta.action": "Depụta ụlọ gị",
  "propertyDetail.notFound.title": "Ahụghị ụlọ a",
  "propertyDetail.loading": "Na-ebu nkọwa ebe obibi",
  "propertyDetail.viewImage": "Lee onyonyo {x} n'ime {y}",
  "propertyDetail.unitImage": "Ime ụlọ {x}",
  "roomDetail.loading": "Na-ebu nkọwa ọnụ ụlọ",
  "roomDetail.videoAlt": "Ime ụlọ {x} — vidiyo",
  "roomDetail.panoramaAlt": "Ime ụlọ {x} — nlele 360°",
  "roomDetail.photoAlt": "Foto ime ụlọ {x}, nke {y}",
  "roomDetail.expandPhoto": "Mepee foto {x} n'ime {y}",
  "roomDetail.viewMedia": "Lee {x} {y}",
  "roomDetail.fullScreenPreview": "Nlele foto ebe obibi n'uju ihuenyo",
  "propertyDetail.notFound.description": "O nwere ike ịbụ na e wepụla ụlọ a na ndepụta ọha ma ọ bụ na ọ dịkwaghị maka ịgbazite.",
  "propertyDetail.aboutProperty": "Maka ụlọ a",
  "propertyDetail.facilities": "Ihe ndị dị n'ụlọ",
  "propertyDetail.floorsAndRooms": "Ala ụlọ na ọnụ ụlọ",
  "propertyDetail.location": "Ebe ọ dị",
  "propertyDetail.reviews": "Nyocha ndị ahịa",
  "propertyDetail.availableRooms": "Ọnụ ụlọ ndị dị",
  "propertyDetail.fromPrice": "Site na",
  "propertyDetail.viewRooms": "Lee ọnụ ụlọ",
  "propertyDetail.viewRoom": "Lee ọnụ ụlọ",
  "propertyDetail.browseRooms": "Pịa ọnụ ụlọ",
  "propertyDetail.noRooms.title": "Enweghị ọnụ ụlọ dị ugbu a",
  "propertyDetail.noRooms.description": "Edebere ma ọ bụ jidere ọnụ ụlọ niile dị n'ụlọ a. Biko lelee ọzọ ma emechaa.",
  "propertyDetail.similarProperties": "Ụlọ ndị yiri ya",
  "propertyDetail.save": "Chekwaa",
  "propertyDetail.saved": "E chekwala",
  "propertyDetail.verified": "E nyochala ma kwado ya",
  "propertyDetail.pending": "A ka na-enyocha ya",
  "propertyDetail.priceFrom": "Ọnụahịa site na",
  "propertyDetail.listingsCount": "{n} edemede",
  "propertyDetail.contactLandlord": "Kpọtụrụ onye nwe ụlọ",
  "propertyDetail.viewProperty": "Lee ụlọ",
  "roomDetail.notFound.title": "Ọnụ ụlọ a na-ahụtaghi",
  "roomDetail.notFound.description": "Ọnụ ụlọ a nwere ike ịbụ ebe ewepụrụ ma ọ bụ na-edepụta n'ihu ọha.",
  "roomDetail.aboutRoom": "Maka ọnụ ụlọ a",
  "roomDetail.facilities": "Ụlọ ọrụ",
  "roomDetail.pricingBreakdown": "Nkọwa ụgwọ niile",
  "roomDetail.baseRent": "Ụgwọ ụlọ bụ isi",
  "roomDetail.serviceFee": "Ụgwọ ọrụ",
  "roomDetail.cautionDeposit": "Ego nkwụnye nchekwa",
  "roomDetail.additionalCharges": "Ụgwọ ndị ọzọ",
  "roomDetail.total": "Ngụkọta",
  "roomDetail.rentalPeriod": "Oge mgbazinye",
  "roomDetail.checkInDate": "Ụbọchị ị ga-abata",
  "roomDetail.selectCheckIn": "Họrọ ụbọchị ị ga-abata",
  "roomDetail.acceptTerms": "Anabatara m usoro booking ma ghọta na a na-edobe ọnụ ụlọ nwa oge ka ịkwụ ụgwọ na-echere, ruo oge njide ga-agwụ nke egosiri.",
  "roomDetail.placeHold": "Jide ọnụ ụlọ a ma gaa n'ihu",
  "roomDetail.confirmHold": "Kwenye njide ọnụ ụlọ",
  "roomDetail.holdPlaced.title": "E jidere ọnụ ụlọ ahụ",
  "roomDetail.holdPlaced.description": "Edobela ọnụ ụlọ gị nwa oge. Mezue ịkwụ ụgwọ tupu njide agwụ iji kwado booking.",
  "roomDetail.signUpToBook": "Ọ bụ naanị ụmụ akwụkwọ nwere ike idebe ebe obibi",
  "roomDetail.pricingUnavailable": "Enweghị ozi ọnụahịa ugbu a",
  "roomDetail.gallery": "Foto",
  "roomDetail.roomType": "Ụdị ọnụ ụlọ",
  "roomDetail.status": "Ọnọdụ",
  "roomDetail.available": "Ọ dị",
  "roomDetail.booked": "Edewela",
  "roomDetail.held": "A jidela",
  "roomDetail.landlord": "Onye nwe ụlọ",
  "roomDetail.viewProperty": "Lee ụlọ",
  "roomDetail.bedrooms": "Ọnụ ụlọ ihi ụra",
  "roomDetail.bathrooms": "Ọnụ ụlọ ịsa ahụ",
  "roomDetail.area": "Ebe",
  "roomDetail.backToProperty": "Laghachi na ụlọ",
  "universities.eyebrow": "Họrọ site na mahadum",
  "universities.title": "Mahadum dị na NetLodge",
  "universities.description": "Chọta ebe obibi ụmụ akwụkwọ n'akụkụ mahadum ndị dị na Naịjirịa. Pịa mahadum iji hụ agbataobi na ndepụta ụlọ ndị e bipụtara.",
  "universities.error": "Enweghị ike ibu mahadum. Biko nwaa ọzọ ma emechaa.",
  "universities.empty": "Ọ dịghị mahadum edepụtara. Leeghachi anya n'oge na-adịghị anya.",
  "universities.listingsCount": "{n} edemede",
  "universities.comingSoon.eyebrow": "Na-abịa n'oge na-adịghị anya",
  "universities.comingSoon.title": "Mahadum ọzọ kwa oge",
  "universities.comingSoon.description": "NetLodge malitere na UNILAG na mpaghara gbara ya gburugburu. Mahadum ndị a sochiri na atụmatụ anyị — rịọ nke gị site na fọmị mpịakọta.",
  "universities.comingSoon.soon": "n'oge na-adịghị anya",
  "universities.requestCampus.prefix": "Ị hụghị mahadum gị?",
  "universities.requestCampus.action": "Rịọ ya",
  "universities.requestCampus.suffix": "— anyị na-ebute mahadum ndị nwere ọtụtụ arịrịọ ụzọ.",
  "universityDetail.listingsCount": "{n} edemede",
  "universityDetail.neighbourhoods.eyebrow": "Mpaghara a ma ama",
  "universityDetail.neighbourhoods.description": "Mpaghara ọ bụla nwere àgwà ya, ọnụahịa ya na anya ịga mahadum.",
  "universityDetail.neighbourhoods.empty": "Ọ dịghị mpaghara edepụtara.",
  "universityDetail.neighbourhoods.priceVaries": "Ọnụahịa dị iche iche",
  "universityDetail.neighbourhoods.typicalPerYear": "/afọ ihe atụ",
  "universityDetail.properties.eyebrow": "Ndepụta ụlọ ndị e bipụtara",
  "universityDetail.properties.viewAll": "Hụ niile",
  "universityDetail.properties.empty.title": "Enweghị ndepụta ụlọ e bipụtara ugbu a",
  "universityDetail.properties.empty.action": "Jee ozi",
  "universityDetail.related.eyebrow": "Chọpụta",
  "universityDetail.related.title": "Mahadum ndị ọzọ",
  "howItWorks.eyebrow": "Otu ọ na-arụ ọrụ",
  "howItWorks.title": "Site na chọọchọ ruo nbata, n'ime awa ise",
  "howItWorks.description": "NetLodge na-eme ka ọ dị mfe ịchọta, tụnyere ma debe ebe obibi ụmụ akwụkwọ — maka ụmụ akwụkwọ na ndị nwe ụlọ.",
  "howItWorks.students.eyebrow": "Maka ụmụ akwụkwọ",
  "howItWorks.students.title": "Chọta ma debe ọnụ ụlọ gị",
  "howItWorks.students.description": "Ị na-edeba ọnụ ụlọ ahụ kpọmkwem, ọ bụghị naanị ụlọ. Ọnụ ụlọ ọ bụla nwere foto, ụlọ ọrụ na ọnụahịa ya.",
  "howItWorks.students.search.title": "Chọọ",
  "howItWorks.students.search.desc": "Họrọ site na mahadum, mpaghara, mmefu ego, ụdị ọnụ ụlọ na ụlọ ọrụ.",
  "howItWorks.students.inspect.title": "Lee ọnụ ụlọ ahụ",
  "howItWorks.students.inspect.desc": "Ọnụ ụlọ ọ bụla nwere foto, ụlọ ọrụ na usoro ntinye akwụkwọ ya — ọ bụghị naanị ụlọ.",
  "howItWorks.students.hold.title": "Jide ebe",
  "howItWorks.students.hold.desc": "Njide nwa oge nke sava na-achịkwa na-edobe ọnụ ụlọ ị họọrọ ka ị na-ahazi ịkwụ ụgwọ. Lelee booking gị maka oge njide ga-agwụ.",
  "howItWorks.students.pay.title": "Kwụọ ụgwọ n'ụzọ dị nchebe",
  "howItWorks.students.pay.desc": "Kwụọ site na Paystack. A na-akwado idebe akwụkwọ gị naanị mgbe backend kwadoro ịkwụ ụgwọ.",
  "howItWorks.students.moveIn.title": "Bata n'ụlọ",
  "howItWorks.students.moveIn.desc": "Mgbe akwadoro ịkwụ ụgwọ, jiri nkọwa booking gị na ozi NetLodge hazie ụbọchị ị ga-abanye na onye nwe ụlọ.",
  "howItWorks.students.startSearch": "Malite chọọchọ gị",
  "howItWorks.landlords.eyebrow": "Maka ndị nwe ụlọ",
  "howItWorks.landlords.title": "Depụta, hazie, ma nweta ego",
  "howItWorks.landlords.description": "Jikwaa ụlọ gị, tinye units ndị a pụrụ idebe, debe ọnụahịa ha, soro bookings ma rịọ payout site n'otu dashboard.",
  "howItWorks.landlords.verified.title": "Nyochaa akaụntụ onye nwe ụlọ gị",
  "howItWorks.landlords.verified.desc": "Nyefee ID gọọmentị na ihe akaebe ikike ụlọ maka nyocha akaụntụ onye nwe ụlọ. Ụlọ ọ bụla nwere ọnọdụ nyocha nke ya; lelee ya tupu booking.",
  "howItWorks.landlords.listProperty.title": "Depụta ụlọ gị",
  "howItWorks.landlords.listProperty.desc": "Mepụta draft ụlọ, wee tinye ebe ọ dị, nkọwa, akụrụngwa na foto tupu iziga ya maka nyocha.",
  "howItWorks.landlords.organiseRooms.title": "Hazie ọnụ ụlọ",
  "howItWorks.landlords.organiseRooms.desc": "Mepụta ọnụ ụlọ ma ọ bụ apartment nke ọ bụla, debe aha ya, ụdị ya, ikike mmadụ, ụgwọ ụlọ na ụgwọ ndị metụtara ya.",
  "howItWorks.landlords.assignStaff.title": "Kenye ndị ọrụ",
  "howItWorks.landlords.assignStaff.desc": "Kenye Agents n'ụlọ ma họrọ ọrụ ha ga-arụ. Nnweta ha ga-anọ naanị n'ime ikike i nyere ha.",
  "howItWorks.landlords.getPaid.title": "Nweta ego",
  "howItWorks.landlords.getPaid.desc": "Nyefee arịrịọ payout site na ego dị gị. Ndị ọrụ ego na-enyocha arịrịọ payout tupu ebufee ego.",
  "howItWorks.landlords.startListing": "Malite idepụta",
  "howItWorks.booking.eyebrow": "Njikwa idebe akwụkwọ na ịkwụ ụgwọ",
  "howItWorks.booking.title": "Gịnị mere backend ji kpebie — ọ bụghị bọsa.",
  "howItWorks.booking.description": "Usoro idebe akwụkwọ nwere awa asatọ. Frontend na-egosi awa ọ bụla, mana naanị backend nwere ike ịgafe n'etiti ha. Nke a ka na-eme n'azụ ihe mgbe ị na-edeba ọnụ ụlọ.",
  "howItWorks.booking.step1": "Nyocha ịdị adị ọnụ ụlọ (n'akụkụ sava, atomic)",
  "howItWorks.booking.step2": "Njide nwa oge nwere ịkwụsị (nke sava na-achịkwa)",
  "howItWorks.booking.step3": "Mepụta idebe akwụkwọ (nhụta sava nyere)",
  "howItWorks.booking.step4": "Malite ịkwụ ụgwọ (njikọ Paystack)",
  "howItWorks.booking.step5": "Nkwado ịkwụ ụgwọ a pụrụ ịdabere na ya (Paystack webhook → backend)",
  "howItWorks.booking.step6": "Nkwado idebe akwụkwọ (sava na-atụgharị ọnọdụ)",
  "howItWorks.booking.step7": "Nhazi ịkwụ ụgwọ (ụgwọ, ndị a lọghachiri, akwụkwọ ego)",
  "howItWorks.booking.step8": "Ịdekọ ndị a lọghachiri na ịkwụ ụgwọ (sava mezuru)",
  "howItWorks.booking.disclaimer": "Frontend nwere ike igosi ịkwụ ụgwọ dị ka \"malitere\" mana ọ nweghị mgbe ọ ga-egosi ya dị ka \"nke gara nke ọma\" na-enweghị ọnọdụ backend kwadoro.",
  "safety.eyebrow": "Ndịnwe na nchebe",
  "safety.title": "Olee otu NetLodge si na-echebe ụmụ akwụkwọ",
  "safety.description": " Ndị nwe ụlọ nwere ike iziga akwụkwọ njirimara na ikike ụlọ maka nyocha. Ụlọ ọ bụla nwere ọnọdụ nyocha nke ya, a na-egosikwa ọnọdụ ahụ na ndepụta. Nyocha akwụkwọ a abụghị nyocha n'ebe ahụ. Backend anyị na-akwado ịkwụ ụgwọ mgbe Paystack nyochara ya.",
  "safety.landlordVerification.eyebrow": "Nyocha onye nwe ụlọ",
  "safety.landlordVerification.title": "Nyocha akwụkwọ onye nwe ụlọ",
  "safety.landlordVerification.description": "Nyocha a na-enyocha akwụkwọ njirimara na ikike e tinyere. Ọ naghị akwado ọnọdụ ụlọ ma ọ bụ dochie anya ịhụ ụlọ n'onwe gị.",
  "safety.verification.identity.title": "Nyocha njimarị",
  "safety.verification.identity.desc": "ID gọọmentị — NIN, ikike ịnya ụgbọala, ma ọ bụ paspọtụ mba ụwa.",
  "safety.verification.ownership.title": "Ihe akaebe ikike ụlọ",
  "safety.verification.ownership.desc": "Certificate of Occupancy, deed ma ọ bụ survey plan.",
  "safety.bookingSafety.eyebrow": "Nchebe ntinye akwụkwọ",
  "safety.bookingSafety.title": "Nchedo ịkwụ ụgwọ, site na mmalite ruo njedebe",
  "safety.bookingSafety.description": "Paystack na-ahazi ịkwụ ụgwọ, backend anyị na-enyocha ịkwụ ụgwọ ọ bụla tupu akwado booking. A na-ahazi payout ndị nwe ụlọ iche mgbe booking na nyocha ego gasịrị.",
  "safety.bookingSafety.fundsHeld": "Njide nwa oge nke sava na-achịkwa na-edobe ọnụ ụlọ ị họọrọ ka ị na-akwụ ụgwọ.",
  "safety.bookingSafety.backendVerifies": "Backend na-enyocha ịkwụ ụgwọ ọ bụla site na Paystack webhook",
  "safety.bookingSafety.cautionTracked": "Ego njide a pụrụ ịlọghachi na-edozi n'ọzọ",
  "safety.bookingSafety.payoutsAfterConfirm": "A na-enyocha arịrịọ payout mgbe akwadoro booking ma mechaa nyocha ego.",
  "safety.bookingSafety.refundsProcessed": "A na-enyocha arịrịọ refund ndị tozuru oke tupu onye na-enye ịkwụ ụgwọ hazie ha.",
  "safety.bookingSafety.auditTrail": "Akụkọ nyocha zuru ezu maka azụmahịa ọ bụla",
  "safety.tips.eyebrow": "Nọrọ ma chee echiche",
  "safety.tips.title": "Ndụmọdụ nchebe maka ụmụ akwụkwọ",
  "safety.tips.description": "Ọbụna na nyocha, nyocha uche dị mma na-echebe gị karịa.",
  "safety.tips.tip1": "Lee ọnụ ụlọ ahụ tupu ị kwụọ ụgwọ — ọ bụghị naanị ụlọ.",
  "safety.tips.tip2": "Ekwela ịkwụ ụgwọ na mpụga NetLodge. Ịkwụ ụgwọ na mpụga na-efunahụ gị nchedo anyị.",
  "safety.tips.tip3": "Jiri usoro ozi dị na app mee ka ederede nke nkwekọrịta ọ bụla dị.",
  "safety.tips.tip4": "Were foto nke ọnụ ụlọ n'ụbọchị nbata ma kesaa ha na onye nwe ụlọ.",
  "safety.tips.tip5": "Bido edemede ọ bụla na-arịọ ịkwụ ụgwọ na mpụga ozugbo.",
  "safety.report.eyebrow": "Bido edemede",
  "safety.report.title": "Hụrụ ihe na-adịghị mma?",
  "safety.report.description": "Ọ bụrụ na ndepụta chọrọ ịkwụ ụgwọ n'èzí NetLodge, kọwaa ọnụ ụlọ n'ụzọ na-ezighị ezi ma ọ bụ mee ihe na-enyo enyo, kọọ ya site na contact form anyị. Ndị otu anyị ga-enyocha akụkọ ma soro ya mgbe ọ dị mkpa.",
  "safety.report.action": "Bido edemede",
  "safety.refund.title": "Iwu ndị a lọghachiri (nchịkọta)",
  "safety.refund.description": "Enwere ike ịkagbu booking naanị mgbe ọnọdụ ya na iwu dị mkpa kwere. Ịkagbu booking anaghị eweghachi ego ịkwụ ụgwọ gara nke ọma ozugbo. Nyefee arịrịọ refund tozuru oke maka nyocha; a na-eziga refund akwadoro na akaụntụ enyochara nke e nyere maka arịrịọ ahụ. Oge ya dabere na Paystack na ụlọ akụ nnata. A na-ahazi caution deposit dịka nkwekọrịta tenancy na mwepụ mmebi e dekọrọ si dị. Lee {terms} maka nkọwa.",
  "safety.refund.viewTerms": "usoro ọrụ",
  "help.eyebrow": "Ebe enyemaka",
  "help.title": "Kedu otu anyị ga-esi nyere gị aka?",
  "help.description": "Pịa site na ụdị, chọọ FAQs anyị, ma ọ bụ kpọtụrụ ndị ọrụ anyị. A zaro ajụjụ ọtụtụ n'okpuru.",
  "help.searchPlaceholder": "Chọọ maka edemede enyemaka…",
  "help.searchLabel": "Chọọ edemede enyemaka",
  "help.categories.eyebrow": "Pịa site na ụdị",
  "help.categories.title": "Isiokwu a ma ama",
  "help.categories.findingAccommodation.title": "Ịchọta ebe obibi",
  "help.categories.findingAccommodation.desc": "Chọọchọ, nhọrọ, na ụlọ echekwara.",
  "help.categories.bookings.title": "Idebe akwụkwọ",
  "help.categories.bookings.desc": "Njide, nkwado, ikagbu.",
  "help.categories.payments.title": "Ịkwụ ụgwọ na ndị a lọghachiri",
  "help.categories.payments.desc": "Paystack, ndị a lọghachiri, ego njide.",
  "help.categories.verification.title": "Nyocha na nchebe",
  "help.categories.verification.desc": "Olee otu anyị si enyocha, otu ị ga-esi nọrọ na nchebe.",
  "help.categories.listing.title": "Ịdepụta ụlọ",
  "help.categories.listing.desc": "Ịtọlite ụlọ, ọnụ ụlọ na ọnụahịa.",
  "help.categories.account.title": "Akaụntụ na profaịlụ",
  "help.categories.account.desc": "Profaịlụ, nchebe, ọrụ.",
  "help.faqs.eyebrow": "Ajụjụ a na-ajụkarị",
  "help.faqs.title": "Pịa FAQs niile",
  "help.faqs.finding.q1": "Olee otu m ga-esi chọọ ebe obibi nso mahadum m?",
  "help.faqs.finding.a1": "Jiri chọọchọ peeji mbụ ma ọ bụ peeji /search. Họrọ site na mahadum, mpaghara, mmefu ego, ụdị ọnụ ụlọ na ụlọ ọrụ. Nsonaazụ na-adaba na URL ka ị nwee ike ịbanye ma ọ bụ kesaa chọọchọ.",
  "help.faqs.finding.q2": "M nwere ike ichekwaa ụlọ iji lee ma emechaa?",
  "help.faqs.finding.a2": "Ee. Banye dị ka nwa akwụkwọ, mepee ụlọ ọ bụla, ma pịa akara obi. Ụlọ echekwara na-apụta na /student/favourites.",
  "help.faqs.finding.q3": "Foto ndị ahụ bụ nke ọnụ ụlọ ahụ kpọmkwem?",
  "help.faqs.finding.a3": "Ebe o kwere omume, ee. Ọ bụrụ na foto bụ nke a na-anọchite anya kama nke ọnụ ụlọ ahụ, a na-akara ya nke ọma na peeji ọnụ ụlọ.",
  "help.faqs.bookings.q1": "Gịnị bụ njide nwa oge?",
  "help.faqs.bookings.a1": "Njide nwa oge nke sava na-achịkwa na-edobe ọnụ ụlọ ị họọrọ ka ị na-ahazi ịkwụ ụgwọ. A na-egosi oge njide ga-agwụ na booking gị; mezue ịkwụ ụgwọ tupu oge ahụ agwụ.",
  "help.faqs.bookings.q2": "Mgbe a ga-akwado idebe akwụkwọ m?",
  "help.faqs.bookings.a2": "A na-akwado idebe akwụkwọ gị naanị mgbe backend anyị kwadoro ịkwụ ụgwọ site na Paystack. Frontend nwere ike igosi 'malitere ịkwụ ụgwọ' mana ọ nweghị mgbe ọ ga-egosi 'nke gara nke ọma' na-enweghị nkwado backend.",
  "help.faqs.bookings.q3": "M nwere ike ikagbu idebe akwụkwọ?",
  "help.faqs.bookings.a3": "Ịkagbu booking anaghị eweghachi ego ịkwụ ụgwọ gara nke ọma ozugbo. Ịtozu oke maka refund dabere na ọnọdụ booking na usoro dị mkpa. Nyefee arịrịọ refund maka ịkwụ ụgwọ gara nke ọma nke tozuru oke; a ga-enyocha ya tupu nhazi.",
  "help.faqs.payments.q1": "Olee otu m ga-esi kwụọ ụgwọ?",
  "help.faqs.payments.a1": "Ịkwụ ụgwọ niile na-agafe Paystack. Mgbe ị malitesịrị idebe akwụkwọ ị ga-ahụ njikọ Paystack na dashbọọdụ gị. Anyị anaghị anabata ịkwụ ụgwọ na mpụga saịtị.",
  "help.faqs.payments.q2": "Mgbe a ga-alọghachi ego njide m?",
  "help.faqs.payments.a2": "A na-ahazi caution deposit dịka nkwekọrịta tenancy gị si dị, gụnyere mwepụ mmebi e dekọrọ. Ọ bụrụ na refund kwesịrị, nyefee arịrịọ refund. Ebe a ga-eziga ya na oge ọ ga-ewe dabere na nkọwa enyochara, onye na-enye ịkwụ ụgwọ na ụlọ akụ nnata.",
  "help.faqs.payments.q3": "Gịnị ma ọ bụrụ na ịkwụ ụgwọ daa?",
  "help.faqs.payments.a3": "Ọ bụrụ na ịkwụ ụgwọ dara ma ọ bụ ka na-ahazi ya, lelee ọnọdụ ya tupu ịnwaa ọzọ. Ebidola ịkwụ ụgwọ ọzọ mgbe nke mbụ ka na-echere. Ọ bụrụ na e wepụrụ ego n'akaụntụ gị mana booking akwadoghị, kpọtụrụ support ma nye payment reference gị.",
  "help.faqs.listing.q1": "Olee ogologo oge nyocha na-ewe?",
  "help.faqs.listing.a1": "Oge nyocha na-adabere n'akwụkwọ e tinyere na ozi ọzọ achọrọ. Anyị ga-agwa gị mgbe nyocha gwụchara ma ọ bụ mgbe achọrọ ozi ọzọ.",
  "help.faqs.listing.q2": "How zan etinye ọnụ ụlọ n'ụlọ?",
  "help.faqs.listing.a2": "Mepee ụlọ ahụ ma tinye ọnụ ụlọ ma ọ bụ apartment nke ọ bụla na ngalaba Units. Unit ọ bụla nwere aha, ụdị, ikike mmadụ, ụgwọ ụlọ na ụgwọ ndị metụtara ya.",
  "help.faqs.listing.q3": "Enwere m ike kenye Agent?",
  "help.faqs.listing.a3": "Ee. Mepee Staff na Landlord workspace gị, kenye Agent n'ụlọ, ma họrọ ikike maka ọrụ ahụ. Agent nwere ike iji naanị ohere i nyere ya.",
  "help.contactCta.title": "Ọ ka mkpa enyemaka?",
  "help.contactCta.description": "Ndị ọrụ nkwado anyị na-azaghachi n'ime ụbọchị ọrụ otu.",
  "help.contactCta.action": "Kpọtụrụ nkwado",
  "contact.eyebrow": "Kpọtụrụ anyị",
  "contact.title": "Kpọtụrụ anyị",
  "contact.description": "Ajụjụ, ajụjụ njikọ aka, akụkọ nchebe — anyị na-agụ ozi ọ bụla. Chere nloghachi n'ime ụbọchị ọrụ otu.",
  "contact.form.yourName": "Aha gị",
  "contact.form.email": "Email",
  "contact.form.category": "Ụdị",
  "contact.form.subject": "Isiokwu",
  "contact.form.message": "Ozi",
  "contact.form.messagePlaceholder": "Gwa anyị otu anyị ga-esi nyere gị aka…",
  "contact.form.send": "Zipu ozi",
  "contact.form.sending": "Na-eziga…",
  "contact.form.categoryGeneral": "Ajụjụ izugbe",
  "contact.form.categoryPress": "Mgbasa ozi",
  "contact.form.categoryPartnership": "Njikọ aka",
  "contact.form.categorySupport": "Nkwado",
  "contact.form.categorySafety": "Akụkọ nchebe",
  "contact.success.title": "E zipula ozi",
  "contact.success.description": "Daalụ maka ịkpọtụrụ anyị. Anyị ga-azaghachi email gị n'ime ụbọchị ọrụ otu.",
  "contact.success.sendAnother": "Zipu ozi ọzọ",
  "contact.sidebar.otherWays": "Ụzọ ndị ọzọ iji ruo anyị",
  "contact.sidebar.responseTimes": "Oge nloghachi",
  "contact.sidebar.generalEnquiries": "Ajụjụ izugbe: ụbọchị ọrụ 1",
  "contact.sidebar.supportTickets": "Tiket nkwado: awa 4",
  "contact.sidebar.safetyReports": "Akụkọ nchebe: awa 2",
  "contact.sidebar.contactDetailsPending": "Ebe a ga-egosipụta nkọwa kọntaktị ozugbo ahaziri ya. Ugbua, jiri fọmị dị n'elu — anyị na-azaghachi n'ime ụbọchị ọrụ otu.",
  "contact.toast.success.title": "E zipula ozi",
  "contact.toast.success.description": "Ndị ọrụ anyị ga-azaghachi n'ime ụbọchị ọrụ otu.",
  "contact.toast.error.title": "Enweghị ike zipu ozi",
  "common.loading": "Na-ebu…",
  "common.save": "Chekwaa",
  "common.cancel": "Kagbuo",
  "common.retry": "Nwaa ọzọ",
  "common.back": "Laghachi",
  "common.viewAll": "Hụ niile",
  "common.signIn": "Banye",
  "common.signUp": "Debanye aha",
  "booking.placeHold": "Jide ebe ma gaa n'ihu",
  "booking.checkIn": "Ụbọchị nbata",
  "booking.rentalPeriod": "Oge mgbazitere",
  "booking.acceptTerms": "Anabatara m usoro booking ma ghọta na a na-edobe ọnụ ụlọ nwa oge ka ịkwụ ụgwọ na-echere, ruo oge njide ga-agwụ nke egosiri.",
  "booking.confirmHold": "Kwenye ijide",
  "booking.holdPlaced": "E jidela ebe ahụ",
  "booking.signUpToBook": "Naanị ụmụ akwụkwọ nwere ike itinye akwụkwọ",
  "auth.welcomeBack": "Nnọọ ọzọ",
  "auth.signInToContinue": "Banye n'akaụntụ NetLodge gị ka ịga n'ihu.",
  "auth.createAccount": "Mepụta akaụntụ gị",
  "auth.forgotPassword": "Chefuo okwuntughe?",
  "auth.email": "Email",
  "auth.password": "Okwuntughe",
  "auth.signIn": "Banye",
  "auth.register": "Mepụta akaụntụ",
  "auth.rememberMe": "Cheta m na ngwaọrụ a",
  "auth.noAccount": "Ị nweghị akaụntụ?",
  "auth.createOne": "Mepụta otu",
  "auth.signingIn": "Na-abanye…",
  "auth.invalidCredentials": "Email ma ọ bụ okwuntughe na-ezighị ezi.",
  "common.maintenance.booking": "Related booking",
  "common.maintenance.cat.appliance": "Appliance",
  "common.maintenance.cat.cleanliness": "Cleanliness",
  "common.maintenance.cat.electrical": "Electrical",
  "common.maintenance.cat.other": "Other",
  "common.maintenance.cat.pestControl": "Pest control",
  "common.maintenance.cat.plumbing": "Plumbing",
  "common.maintenance.cat.security": "Security",
  "common.maintenance.cat.structural": "Structural",
  "common.maintenance.category": "Category",
  "common.maintenance.couldNotLoad": "Could not load maintenance requests",
  "common.maintenance.couldNotSubmit": "Could not submit request",
  "common.maintenance.couldNotUpdate": "Could not update request",
  "common.maintenance.descLandlord": "Track and resolve maintenance requests from your tenants.",
  "common.maintenance.descStudent": "Report issues with your room and track their resolution.",
  "common.maintenance.descriptionLabel": "Description",
  "common.maintenance.descriptionPlaceholder": "Describe the issue in detail…",
  "common.maintenance.eyebrowLandlord": "Maintenance requests",
  "common.maintenance.eyebrowStudent": "Maintenance",
  "common.maintenance.fillRequired": "Please fill in all required fields",
  "common.maintenance.markResolved": "Mark as resolved",
  "common.maintenance.markedAs": "Marked as {status}",
  "common.maintenance.newRequest": "New request",
  "common.maintenance.noRequests.descLandlord": "No maintenance requests from your tenants yet.",
  "common.maintenance.noRequests.descStudentHasBooking": "No maintenance requests yet. Report an issue if something needs fixing.",
  "common.maintenance.noRequests.descStudentNoBooking": "You need an active booking to report a maintenance issue.",
  "common.maintenance.noRequests.title": "No maintenance requests",
  "common.maintenance.prio.high": "High",
  "common.maintenance.prio.low": "Low",
  "common.maintenance.prio.medium": "Medium",
  "common.maintenance.prio.urgent": "Urgent",
  "common.maintenance.priority": "Priority",
  "common.maintenance.reportIssueDesc": "Tell us what's wrong and we'll get it sorted.",
  "common.maintenance.reportIssueTitle": "Report an issue",
  "common.maintenance.requestSubmittedDesc": "Your maintenance request has been submitted. We'll be in touch soon.",
  "common.maintenance.requestSubmittedTitle": "Request submitted",
  "common.maintenance.resolution": "Resolution",
  "common.maintenance.resolutionNotesPrompt": "Add resolution notes (visible to the student)",
  "common.maintenance.resolvedAt": "Resolved on",
  "common.maintenance.selectBooking": "Select a booking",
  "common.maintenance.selectValidBooking": "Please select a valid booking",
  "common.maintenance.startWorking": "Start working on it",
  "common.maintenance.submitRequest": "Submit request",
  "common.maintenance.title": "Maintenance requests",
  "common.maintenance.titleLabel": "Title",
  "common.maintenance.titlePlaceholder": "e.g. Leaking tap in bathroom",
  "common.maintenance.urgent": "Urgent",
  "common.messaging.conversations": "Conversations",
  "common.messaging.couldNotLoadConversations": "Could not load conversations",
  "common.messaging.couldNotLoadMessages": "Could not load messages",
  "common.messaging.couldNotSend": "Could not send message",
  "common.messaging.descLandlord": "Chat with your tenants about bookings and maintenance.",
  "common.messaging.descStudent": "Chat with your landlord about your booking or room.",
  "common.messaging.eyebrow": "Messages",
  "common.messaging.noConversations": "No conversations yet",
  "common.messaging.noMessagesYet": "No messages yet",
  "common.messaging.selectConversation.desc": "Choose a conversation from the list to view messages.",
  "common.messaging.selectConversation.title": "Select a conversation",
  "common.messaging.signInPrompt": "Sign in to view your messages.",
  "common.messaging.title": "Messages",
  "common.messaging.typePlaceholder": "Type a message…",
  "common.notifications.allCaughtUp": "You're all caught up",
  "common.notifications.allMarkedRead": "All notifications marked as read",
  "common.notifications.couldNotMarkAll": "Could not mark all as read",
  "common.notifications.couldNotMarkRead": "Could not mark as read",
  "common.notifications.eyebrow": "Notifications",
  "common.notifications.markAllRead": "Mark all as read",
  "common.notifications.markAsRead": "Mark as read",
  "common.notifications.new": "New",
  "common.notifications.noNotifications.desc": "You'll see notifications here when there's activity on your account.",
  "common.notifications.noNotifications.title": "No notifications",
  "common.notifications.signInPrompt": "Sign in to view your notifications.",
  "common.notifications.title": "Notifications",
  "common.notifications.unreadDesc.plural": "You have {n} unread notifications",
  "common.notifications.unreadDesc.singular": "You have {n} unread notification",
  "common.notifications.view": "View",
  "common.profile.bio": "Bio",
  "common.profile.bioPlaceholder": "Tell us a bit about yourself…",
  "common.profile.couldNotLoad": "Could not load profile",
  "common.profile.couldNotSave": "Could not save profile",
  "common.profile.description": "Manage your personal information.",
  "common.profile.email": "Email",
  "common.profile.emailHelp": "Used for notifications and account recovery.",
  "common.profile.eyebrow": "Profile",
  "common.profile.firstName": "First name",
  "common.profile.lastName": "Last name",
  "common.profile.phone": "Phone",
  "common.profile.saveChanges": "Save changes",
  "common.profile.saved": "Profile saved",
  "common.profile.saving": "Saving…",
  "common.profile.signInPrompt": "Sign in to view your profile.",
  "common.profile.title": "Profile",
  "common.settings.account": "Account",
  "common.settings.appearance": "Appearance",
  "common.settings.colourTheme": "Colour theme",
  "common.settings.colourThemeDesc": "Choose light or dark mode, or follow your system.",
  "common.settings.couldNotLoadPrefs": "Could not load preferences",
  "common.settings.currency": "Currency",
  "common.settings.currencyNgn": "Nigerian Naira (₦)",
  "common.settings.description": "Manage your account settings and preferences.",
  "common.settings.eyebrow": "Settings",
  "common.settings.language": "Language",
  "common.settings.locale": "Display language",
  "common.settings.notif.digestDesc": "Receive a weekly summary.",
  "common.settings.notif.digestLabel": "Weekly digest",
  "common.settings.notif.emailDesc": "Receive notifications by email.",
  "common.settings.notif.emailLabel": "Email notifications",
  "common.settings.notif.pushDesc": "Receive push notifications.",
  "common.settings.notif.pushLabel": "Push notifications",
  "common.settings.notif.smsDesc": "Receive notifications by SMS.",
  "common.settings.notif.smsLabel": "SMS notifications",
  "common.settings.notif.urgentDesc": "Only receive urgent notifications.",
  "common.settings.notif.urgentLabel": "Urgent only",
  "common.settings.notifications": "Notifications",
  "common.settings.role": "Role",
  "common.settings.title": "Settings",
  "landlord.bookings.description": "Track all bookings across your properties.",
  "landlord.bookings.eyebrow": "Bookings",
  "landlord.bookings.noBookings.desc": "Bookings will appear here once students start booking your rooms.",
  "landlord.bookings.noBookings.title": "No bookings yet",
  "landlord.bookings.signInPrompt": "Sign in to view your bookings.",
  "landlord.bookings.title": "Bookings",
  "landlord.dashboard.activity": "Recent activity",
  "landlord.dashboard.addProperty": "Add property",
  "landlord.dashboard.addPropertyDesc": "Mepụta draft ụlọ, wee tinye nkọwa ya, foto na units ndị a pụrụ idebe.",
  "landlord.dashboard.allProperties": "All properties",
  "landlord.dashboard.available": "Available",
  "landlord.dashboard.checkVerification": "Check verification",
  "landlord.dashboard.couldNotLoad": "Could not load dashboard data",
  "landlord.dashboard.description": "Monitor your portfolio, bookings, revenue, and verification status.",
  "landlord.dashboard.due": "Due",
  "landlord.dashboard.eyebrow": "Dashboard",
  "landlord.dashboard.manageRooms": "Manage rooms",
  "landlord.dashboard.needsAttention": "Needs attention",
  "landlord.dashboard.noBookings.desc": "Bookings will appear here once students start booking your rooms.",
  "landlord.dashboard.noBookings.title": "No bookings yet",
  "landlord.dashboard.noPendingPayments": "No pending payments",
  "landlord.dashboard.noProperties.desc": "Add your first property to start receiving bookings.",
  "landlord.dashboard.noProperties.title": "No properties yet",
  "landlord.dashboard.occupancy": "Occupancy",
  "landlord.dashboard.occupancyHint": "{x} of {y} units occupied",
  "landlord.dashboard.occupancyLabel": "Occupied",
  "landlord.dashboard.occupied": "Occupied",
  "landlord.dashboard.payoutsDesc": "Track your payouts",
  "landlord.dashboard.pendingBooking.plural": "{n} pending bookings",
  "landlord.dashboard.pendingBooking.singular": "{n} pending booking",
  "landlord.dashboard.pendingRevenue": "Pending revenue",
  "landlord.dashboard.pendingRevenueHint": "From bookings awaiting payment",
  "landlord.dashboard.pendingVerification.plural": "{n} properties pending verification",
  "landlord.dashboard.pendingVerification.singular": "{n} property pending verification",
  "landlord.dashboard.portfolio": "Portfolio",
  "landlord.dashboard.quickActions": "Quick actions",
  "landlord.dashboard.recentBookings": "Recent bookings",
  "landlord.dashboard.revenueHint.plural": "From {n} bookings",
  "landlord.dashboard.revenueHint.singular": "From {n} booking",
  "landlord.dashboard.signInPrompt": "Sign in to view your landlord dashboard.",
  "landlord.dashboard.title": "Landlord dashboard",
  "landlord.dashboard.total": "Total",
  "landlord.dashboard.totalRevenue": "Total revenue",
  "landlord.dashboard.totalUnits": "Total units",
  "landlord.dashboard.transactionsDesc": "View all your transactions",
  "landlord.dashboard.unitsHint.plural": "{n} units",
  "landlord.dashboard.unitsHint.singular": "{n} unit",
  "landlord.dashboard.verificationDescAllVerified": "All your properties are verified.",
  "landlord.dashboard.verificationDescPending": "Some properties are still pending verification.",
  "landlord.dashboard.viewAll": "View all",
  "landlord.dashboard.viewBookings": "View bookings",
  "landlord.dashboard.yourProperties": "Your properties",
  "landlord.payouts.bank": "Bank",
  "landlord.payouts.description": "Track your payouts and settlement history.",
  "landlord.payouts.eyebrow": "Payouts",
  "landlord.payouts.fee": "Platform fee",
  "landlord.payouts.gross": "Gross",
  "landlord.payouts.grossVolume": "Gross volume",
  "landlord.payouts.inProgress": "In progress",
  "landlord.payouts.noPayouts.desc": "Your payouts will appear here once bookings are confirmed and settled.",
  "landlord.payouts.noPayouts.title": "No payouts yet",
  "landlord.payouts.pending": "Pending",
  "landlord.payouts.platformFees": "Platform fees",
  "landlord.payouts.scheduled": "Scheduled",
  "landlord.payouts.settled": "Settled",
  "landlord.payouts.settledAt": "Settled on",
  "landlord.payouts.settledCount.plural": "{n} settled payouts",
  "landlord.payouts.settledCount.singular": "{n} settled payout",
  "landlord.payouts.signInPrompt": "Sign in to view your payouts.",
  "landlord.payouts.title": "Payouts",
  "landlord.profile.businessDetails": "Business details",
  "landlord.profile.businessName": "Business name",
  "landlord.profile.businessNamePlaceholder": "e.g. Akoka Properties Ltd.",
  "landlord.profile.description": "Manage your landlord profile and business details.",
  "landlord.profile.displayName": "Display name",
  "landlord.profile.landlordBadge": "Landlord",
  "landlord.profile.officeAddress": "Office address",
  "landlord.profile.officeAddressPlaceholder": "e.g. 12 Allen Avenue, Ikeja",
  "landlord.profile.rcNumber": "RC number",
  "landlord.profile.rcNumberPlaceholder": "e.g. RC1234567",
  "landlord.profile.saveProfile": "Save profile",
  "landlord.profile.title": "Landlord profile",
  "landlord.properties.available": "Available",
  "landlord.properties.couldNotLoad": "Could not load properties",
  "landlord.properties.description": "Jikwaa ụlọ gị, nkọwa ndepụta na units ndị a pụrụ idebe.",
  "landlord.properties.eyebrow": "Properties",
  "landlord.properties.noProperties.desc": "Add your first property to start receiving bookings.",
  "landlord.properties.noProperties.title": "No properties yet",
  "landlord.properties.searchPlaceholder": "Search by name or area…",
  "landlord.properties.signInPrompt": "Sign in to view your properties.",
  "landlord.properties.title": "Your properties",
  "landlord.properties.units": "Units",
  "landlord.settings.dark": "Dark",
  "landlord.settings.description": "Manage your landlord preferences.",
  "landlord.settings.light": "Light",
  "landlord.settings.notif.digestDesc": "Receive a weekly summary of activity.",
  "landlord.settings.notif.emailDesc": "Receive booking and payment notifications by email.",
  "landlord.settings.notif.pushDesc": "Receive push notifications in your browser.",
  "landlord.settings.system": "System",
  "landlord.transactions.couldNotLoad": "Could not load transactions",
  "landlord.transactions.description": "Every transaction across your properties, with receipts.",
  "landlord.transactions.exportCsv": "Export CSV",
  "landlord.transactions.eyebrow": "Transactions",
  "landlord.transactions.grossReceived": "Gross received",
  "landlord.transactions.netBeforeFee": "Net before platform fee",
  "landlord.transactions.noTransactions.desc": "Transactions will appear here once you start receiving bookings.",
  "landlord.transactions.noTransactions.title": "No transactions yet",
  "landlord.transactions.paymentFees": "Payment fees",
  "landlord.transactions.receipt": "Receipt",
  "landlord.transactions.receiptPdf": "Receipt (PDF)",
  "landlord.transactions.signInPrompt": "Sign in to view your transactions.",
  "landlord.transactions.title": "Transactions",
  "shell.couldNotSignOut": "Could not sign out",
  "shell.couldNotSignOutDesc": "Please check your connection and try again.",
  "student.bookings.bookedAt": "Booked on",
  "student.bookings.checkIn": "Check-in",
  "student.bookings.checkOut": "Check-out",
  "student.bookings.couldNotLoad": "Could not load bookings",
  "student.bookings.description": "Track your active bookings, holds, and payment status.",
  "student.bookings.eyebrow": "Bookings",
  "student.bookings.noBookings.desc": "You haven't booked any rooms yet. Browse properties to get started.",
  "student.bookings.paidInFull": "Paid in full",
  "student.bookings.signInPrompt": "Sign in to view your bookings.",
  "student.bookings.title": "Your bookings",
  "student.dashboard.activeBookings": "Active bookings",
  "student.dashboard.allSettled": "All settled",
  "student.dashboard.awaitingPayment": "Awaiting payment",
  "student.dashboard.bookingAwaiting.plural": "{n} bookings awaiting payment",
  "student.dashboard.bookingAwaiting.singular": "{n} booking awaiting payment",
  "student.dashboard.bookingAwaitingDesc.plural": "Complete payment to confirm your holds before they expire.",
  "student.dashboard.bookingAwaitingDesc.singular": "Complete payment to confirm your hold before it expires.",
  "student.dashboard.browseProperties": "Browse properties",
  "student.dashboard.completeProfile": "Complete your student profile to start booking",
  "student.dashboard.completeProfileAction": "Complete profile",
  "student.dashboard.completeProfileDesc": "Add your university, matric number, and emergency contact. This takes 2 minutes.",
  "student.dashboard.couldNotLoad": "Could not load: {items}. Please refresh.",
  "student.dashboard.eyebrow": "Dashboard",
  "student.dashboard.getSupport": "Get support",
  "student.dashboard.holdExpired": "Hold expired",
  "student.dashboard.new": "New",
  "student.dashboard.noBookings.desc": "Browse properties and place a hold to start your first booking.",
  "student.dashboard.noBookings.title": "No bookings yet",
  "student.dashboard.outstanding": "Outstanding",
  "student.dashboard.paid": "Paid",
  "student.dashboard.payNow": "Pay now",
  "student.dashboard.paymentHistory": "Payment history",
  "student.dashboard.recentBookings": "Recent bookings",
  "student.dashboard.recentNotifications": "Recent notifications",
  "student.dashboard.recentPayments": "Recent payments",
  "student.dashboard.savedProperties": "Saved properties",
  "student.dashboard.searchAccommodation": "Search accommodation",
  "student.dashboard.signInPrompt": "Sign in with a real account to view your dashboard.",
  "student.dashboard.title": "Student dashboard",
  "student.dashboard.totalPaid": "Total paid",
  "student.dashboard.viewAll": "View all",
  "student.dashboard.welcome": "Welcome, {name}",
  "student.dashboard.welcomeDesc": "Manage your bookings, payments, saved properties, and support tickets.",
  "student.payments.awaiting": "Awaiting confirmation",
  "student.payments.backendVerified": "Backend verified",
  "student.payments.bookingRef": "Booking ref",
  "student.payments.couldNotLoad": "Could not load payments",
  "student.payments.description": "Every payment you've made through NetLodge, with downloadable receipts.",
  "student.payments.downloadReceipt": "Download receipt",
  "student.payments.fee": "Fee",
  "student.payments.gateway": "Gateway",
  "student.payments.noPayments.desc": "Your payments will appear here once you start booking rooms.",
  "student.payments.noPayments.title": "No payments yet",
  "student.payments.paidThisYear": "Paid this year",
  "student.payments.pendingPayments": "Pending payments",
  "student.payments.reason": "Reason",
  "student.payments.signInPrompt": "Sign in to view your payment history.",
  "student.payments.successfulPayments.plural": "{n} successful payments",
  "student.payments.successfulPayments.singular": "{n} successful payment",
  "student.payments.title": "Payment history",
  "student.saved.couldNotRemove": "Could not remove",
  "student.saved.description": "Properties you've saved to revisit later.",
  "student.saved.eyebrow": "Saved",
  "student.saved.noSaved.desc": "Tap the heart icon on any property to save it here.",
  "student.saved.noSaved.title": "No saved properties",
  "student.saved.priceOnRequest": "Price on request",
  "student.saved.remove": "Remove",
  "student.saved.removedToast": "Removed from saved",
  "student.saved.savedAt": "Saved on",
  "student.saved.signInPrompt": "Sign in to view your saved properties.",
  "student.saved.title": "Saved properties",

  "common.unit": "Unit",
  "nav.agent.assignments": "Assignments",
  "nav.agent.bankDetails": "Payout references",
  "nav.agent.commissions": "Commissions",
  "nav.agent.dashboard": "Dashboard",
  "nav.agent.enquiries": "Enquiries",
  "nav.agent.notifications": "Notifications",
  "nav.agent.profile": "Profile",
  "nav.agent.payouts": "Payouts",
  "nav.agent.verification": "Verification",
  "nav.agent.bookings": "Bookings",
  "nav.agent.messages": "Messages",
  "nav.agent.support": "Support",
  "nav.agent.properties": "Properties",
  "nav.agent.referrals": "Referrals",
  "nav.agent.settings": "Settings",
  "nav.financeAdmin.auditTrail": "Audit trail",
  "nav.financeAdmin.commissions": "Commissions",
  "nav.financeAdmin.commissionList": "Commission list",
  "nav.financeAdmin.disputes": "Disputes",
  "nav.financeAdmin.journal": "Journal",
  "nav.financeAdmin.modifications": "Modifications",
  "nav.financeAdmin.payments": "Payments",
  "nav.financeAdmin.payouts": "Payouts",
  "nav.financeAdmin.bankAccounts": "Bank accounts",
  "nav.financeAdmin.reconciliation": "Reconciliation",
  "nav.financeAdmin.refunds": "Refunds",
  "nav.financeAdmin.reports": "Reports",
  "nav.financeAdmin.transactions": "Transactions",
  "nav.group.account": "Account",
  "nav.group.configuration": "Configuration",
  "nav.group.marketplaceOversight": "Marketplace oversight",
  "nav.group.operations": "Operations",
  "nav.group.platform": "Platform",
  "nav.group.submissions": "Submissions",
  "nav.group.trustSystem": "Trust & system",
  "nav.group.workspace": "Workspace",
  "nav.landlord.availability": "Availability",
  "nav.landlord.bookings": "Bookings",
  "nav.landlord.dashboard": "Dashboard",
  "nav.landlord.getStarted": "Get started",
  "nav.landlord.notifications": "Notifications",
  "nav.landlord.payouts": "Payouts",
  "nav.landlord.pricing": "Pricing",
  "nav.landlord.profile": "Profile",
  "nav.landlord.properties": "Properties",
  "nav.landlord.reports": "Reports",
  "nav.landlord.settings": "Settings",
  "nav.landlord.staff": "Agents",
  "nav.landlord.bankDetails": "Payout references",
  "nav.landlord.messages": "Messages",
  "nav.landlord.reviews": "Reviews",
  "nav.landlord.support": "Support",
  "nav.landlord.referrals": "Refer friends",
  "nav.landlord.transactions": "Transactions",
  "nav.landlord.verification": "Verification",
  "nav.student.bookings": "Bookings",
    "nav.student.kyc": "Nnyocha",
    "nav.student.messages": "Ozi",
    "nav.student.maintenance": "Nledo",
  "nav.student.dashboard": "Dashboard",
  "nav.student.findAccommodation": "Find accommodation",
  "nav.student.notifications": "Notifications",
  "nav.student.payments": "Payments",
  "nav.student.profile": "Profile",
  "nav.student.refunds": "Refunds",
  "nav.student.saved": "Saved",
  "nav.student.security": "Security",
  "nav.student.settings": "Settings",
  "nav.student.support": "Support",
  "nav.superAdmin.announcements": "Announcements",
"nav.superAdmin.loginEvents": "Login events",
"nav.superAdmin.loginAlerts": "Login alerts",
"nav.superAdmin.fraudDetection": "Fraud detection",
"nav.superAdmin.smsLog": "SMS log",
"nav.superAdmin.analyticsOverview": "Analytics overview",
"nav.superAdmin.feeConfig": "Fee configuration",
"nav.superAdmin.dsar": "DSAR requests",
"nav.superAdmin.verificationOverview": "Verification overview",
"nav.superAdmin.financeOverview": "Finance overview",
"nav.superAdmin.supportOverview": "Support overview",
"nav.superAdmin.verificationEscalations": "Verification escalations",
"nav.superAdmin.supportEscalations": "Support escalations",
"nav.superAdmin.landlordReviews": "Landlord reviews",
"nav.superAdmin.propertyReviews": "Property reviews",
  "nav.superAdmin.auditLogs": "Audit logs",
  "nav.superAdmin.commissions": "Commissions",
  "nav.superAdmin.facilities": "Facilities",
  "nav.superAdmin.finance": "Finance",
  "nav.superAdmin.integrations": "Integrations",
  "nav.superAdmin.locations": "Locations",
  "nav.superAdmin.overview": "Overview",
  "nav.superAdmin.rolesPermissions": "Roles & permissions",
  "nav.superAdmin.security": "Security",
  "nav.superAdmin.staff": "Staff",
  "nav.superAdmin.support": "Support",
  "nav.superAdmin.systemHealth": "System health",
  "nav.superAdmin.testimonials": "Testimonials",
  "nav.superAdmin.universities": "Universities",
  "nav.superAdmin.users": "Users",
  "nav.superAdmin.verifications": "Verifications",
  "nav.supportStaff.conversations": "Conversations",
  "nav.supportStaff.customers": "Customers",
  "nav.supportStaff.escalations": "Escalations",
  "nav.supportStaff.knowledgeBase": "Knowledge base",
  "nav.supportStaff.reports": "Reports",
  "nav.supportStaff.tickets": "Tickets",
  "nav.verificationOfficer.decisionHistory": "Decision history",
  "nav.verificationOfficer.escalations": "Escalations",
  "nav.verificationOfficer.landlords": "Landlords",
  "nav.verificationOfficer.properties": "Properties",
  "nav.verificationOfficer.reviewQueue": "Review queue",
  "nav.verificationOfficer.roomEvidence": "Room evidence",
  "nav.verificationOfficer.studentKyc": "Student KYC",
  "shell.dashboard": "Dashboard",
  "shell.mainNav": "Main navigation",
  "shell.openMenu": "Open menu",
  "shell.profile": "Profile",
  "shell.settings": "Settings",
  "shell.signOut": "Sign out",
  "shell.signingOut": "Signing out…",
  "shell.viewSite": "View site",

  "legal.eyebrow": "Iwu",
  "legal.cookies.title": "Iwu Cookie",
  "legal.cookies.description": "Otu NetLodge si eji cookie na teknụzụ yiri ya.",
  "legal.privacy.title": "Iwu Nzuzo",
  "legal.privacy.description": "Otu NetLodge si anakọta, jiri ma chekwaa data gị.",
  "legal.terms.title": "Usoro Ọrụ",
  "legal.terms.description": "Usoro na ọnọdụ iji NetLodge.",
  "propertyDetail.floors": "Ala",
  "propertyDetail.totalUnits": "Mkpokọta nkeji",
  "propertyDetail.availableUnits": "Dị",
  "propertyDetail.breadcrumb": "Njem",
  "propertyDetail.home": "Ụlọ",
  "propertyDetail.eachUnitBookable": "Nkeji ọ bụla dị n'okpuru bụ ihe dị iche nke nwere ike idebe, nwere foto, ụlọ ọrụ, na ọnụahịa nke ya. Pịa nkeji iji hụ foto niile na usoro ntinye akwụkwọ.",
  "propertyDetail.buildingWideFacilities": "Ndị a bụ ụlọ ọrụ ụlọ niile a na-kekọrịta n'ofe nkeji niile. A depụtara ụlọ ọrụ nkeji n'otu ọnụ ụlọ ọ bụla.",
  "propertyDetail.addressSharedAfterBooking": "Ndepụta ahụ na-egosi ebe ụlọ dị n'ozuzu. Kwenye adreesị zuru ezu na oge ị ga-ele ụlọ anya na onye nwe ụlọ tupu ịkwụ ụgwọ.",
  "roomDetail.bookingTerms": "Usoro ntinye akwụkwọ",
  "roomDetail.unitCurrently": "Nkeji a dị ugbua",
  "roomDetail.furnishing": "Ihe e ji mee",
  "roomDetail.noPhotos.title": "Ọ dịghị foto maka nkeji a ugbua",
  "roomDetail.noPhotos.desc": "Rịọ onye nwe ụlọ ka ọ budata foto, ma ọ bụ hazie nlele.",
  "roomDetail.capacity": "Ikike",
  "roomDetail.size": "Nha",
  "roomDetail.person": "mmadụ",
  "roomDetail.people": "ndị mmadụ",
  "roomDetail.previous": "Tupu",
  "roomDetail.next": "Na-esote",
  "error.title": "Ihe ezighị ezi mere",
  "error.description": "Nsogbu amaghị ama mere. Biko nwaa ọzọ.",
  "error.retry": "Nwaa ọzọ",
  "hero.search.ariaLabel": "Chọọ ebe obibi",
  "hero.search.placeholder": "Aha ụlọ, mpaghara, ma ọ bụ okwu",
  "hero.search.budget": "Mmefu ego",

  "hero.search.advancedFilters": "Nhọrọọzọ",
  "hero.search.searchButton": "Chọọ",

  "hero.servingArea": "Na-eje ozi UNILAG, Akoka, Yaba, Bariga & Somolu",

  "universityDetail.neighbourhoods.title": "Mpaghara obibi ụmụ akwụkwọ dị nso na {shortName}",
  "universityDetail.properties.title": "Ebe obibi dị nso na {shortName}",
  "universityDetail.properties.empty.desc": "Anyị na-agbakwunye ụlọ ndị ọzọ dị nso na {shortName}. Biko lelee ọzọ ma emechaa ma ọ bụ debanye aha ka anyị wee gwa gị mgbe ha dị.",

  "roomDetail.bookingFailed": "Ntinye akwụkwọ dara",
  "roomDetail.couldNotCreateBooking": "Enweghị ike ịmepụta ntinye akwụkwọ",
  "roomDetail.signInRealAccount": "Biko banye na akaụntụ dị adị iji dee ọnụ ụlọ a.",
  "roomDetail.dragToLook": "Pụga iji lelee gburugburu",
  "roomDetail.video": "Vidiyo",
  "roomDetail.tour360": "Nlele 360°",
  "propertyDetail.couldNotStartConversation": "Enweghị ike ịmalite mkparịtaụka",
  "propertyDetail.couldNotUpdateSaved": "Enweghị ike imelite ụlọ echekwara",
  "propertyDetail.removedFromSaved": "E wepụrụ na nke echekwara",

};

// ─── Yoruba ───────────────────────────────────────────────────────────
const yo: Translations = {
  "nav.search": "Wáwá",
  "theme.light": "Ìmọ́lẹ̀",
  "theme.dark": "Òkùnkùn",
  "theme.system": "Ètò ẹ̀rọ",
  "theme.ariaLabel": "Àwọ̀ ìfihàn: {mode}. Tẹ̀ láti yí i padà.",
  "theme.nextMode": "Èyí tó kàn: {mode}",
  "language.ariaLabel": "Èdè: {language}. Tẹ̀ láti yí i padà.",
  "language.menuLabel": "Yan èdè",
  "nav.universities": "Yunifásítì",
  "nav.properties": "Àwọn ilé gbígbé",
  "nav.howItWorks": "Bí ó ṣe ń ṣiṣẹ́",
  "nav.safety": "Ààbọ̀",
  "nav.help": "Ìrànwọ́",
  "nav.signIn": "Wọlé",
  "nav.getStarted": "Bẹ̀rẹ̀",
  "nav.dashboard": "Dashbọọdù",
  "nav.student.referrals": "Pe àwọn ọ̀rẹ́",
  "nav.signOut": "Jáde",
  "nav.viewSite": "Wo wẹ́bùsáìtì",
  "nav.goToDashboard": "Lọ sí dashbọọdù",
  "nav.signedInAs": "O ti wọlé gẹ́gẹ́ bí",
  "nav.settings": "Ètò",
  "nav.signingOut": "Ń jáde…",
  "nav.openMenu": "Sí menu",
  "nav.closeMenu": "Tí menu",
  "nav.navigationMenu": "Àkójọ ọ̀nà ìrìnàjò",
  "nav.primaryNav": "Àkójọ àkọ́kọ́",
  "footer.discover": "Ṣàwárí",
  "footer.trustSafety": "Ìgbẹ́kẹ̀lé àti ààbò",
  "footer.forLandlords": "Fún àwọn oní ilé",
  "footer.support": "Ìtìlẹ́yìn",
  "footer.searchAccommodation": "Wá ibùgbé",
  "footer.verification": "Ìjẹ́rìí àti àyẹ̀wò",
  "footer.bookingSafety": "Ààbò ìforúkọsílẹ̀ ibùgbé",
  "footer.reportListing": "Fi ìròyìn ilé tí a polówó sílẹ̀",
  "footer.privacyPolicy": "Ìlànà àṣírí",
  "footer.listAProperty": "Fi ilé rẹ sílẹ̀ fún ayálégbé",
  "footer.landlordGuide": "Ìmọ̀ràn fún oní ilé",
  "footer.termsOfService": "Àwọn òfin lílo iṣẹ́",
  "footer.helpCentre": "Ibi ìrànwọ́",
  "footer.contactUs": "Kàn sí wa",
  "footer.cookiePolicy": "Ìlànà kuki",
  "footer.description": "NetLodge jẹ́ ọjà fún ibùgbé àwọn akẹ́kọ̀ọ́ ní àyíká àwọn yunifásítì Nàìjíríà — fi àwọn yàrá wé ara wọn, kì í ṣe àwọn ilé ńlá nìkan.",
  "footer.copyright": "A ṣẹ̀dá rẹ̀ fún àwọn akẹ́kọ̀ọ́ Nàìjíríà.",
  "footer.verificationNote": "A lè fi àwọn ìwé onílé sílẹ̀ fún àyẹ̀wò. Ṣàyẹ̀wò ipò ìfìmọ̀lẹ̀ tó hàn lórí ìpolówó kọ̀ọ̀kan, kí o sì wo yàrá kí o tó sanwó.",
  "hero.titlePrefix": "Wá",
  "hero.titleHighlight": "ibùgbé àwọn akẹ́kọ̀ọ́",
  "hero.titleSuffix": "ní Nàìjíríà.",
  "hero.findYourKind": "Wá irú ibùgbé tó bá àìní rẹ mu",
  "hero.popularUniversities": "Àwọn yunifásítì tí wọ́n gbajúmọ̀",
  "hero.howItWorks": "Bí ó ṣe ń ṣiṣẹ́",
  "hero.browseAll": "Wá gbogbo rẹ̀",
  "hero.viewAll": "Gbogbo rẹ̀",
  "hero.title": "Rí ibùgbé akẹ́kọ̀ọ́ tí a fìmọ̀lẹ̀ ní Nàìjíríà.",
  "hero.subtitle": "NetLodge jẹ́ ọ̀nà fún àwọn akẹ́kọ̀ọ́ láti rí ibùgbé ní àyíká àwọn yunifásítì Nàìjíríà. Ṣàyẹ̀wò àwọn yàrá kọ̀ọ̀kan, wo ohun èlò tó wà nínú wọn, kí o sì ṣe ìforúkọsílẹ̀ fún yàrá pàtó tí ìwọ yóò gbé.",
  "hero.browse": "Ṣàwárí ibùgbé",
  "hero.listProperty": "Fi ilé rẹ sílẹ̀ fún ayálégbé",
  "hero.stats.verifiedProperties": "Àwọn ilé tí a tẹ̀ jáde",
  "hero.stats.availableRooms": "Àwọn yàrá tó ṣì wà",
  "hero.stats.universities": "Yunifásítì",
  "home.whereWeAre.eyebrow": "Ibi tí o máa rí wa",
  "home.whereWeAre.title": "Àwọn ilé-ẹ̀kọ́ gíga tí a ń pèsè iṣẹ́ fún",
  "home.whereWeAre.viewAll": "Gbogbo yunifásítì",
  "home.whereWeAre.verified": "A fìmọ̀lẹ̀",
  "home.whereWeAre.pending": "A ń yẹ̀wò",
  "home.whereWeAre.listings": "àwọn ilé tí a fìdí rẹ̀ múlẹ̀",
  "home.categories.eyebrow": "Ṣàwárí nípa irú yàrá",
  "home.categories.title": "Yan ibùgbé tó bá ìgbésí ayé rẹ mu",
  "home.categories.subtitle": "Láti ilé alágbàáyé (self-contain) dé yàrá tí ọ̀pọ̀ ènìyàn ń pín, gbogbo àṣàyàn jẹ́ ibùgbé gidi tí o lè yẹ̀ wò, tí o sì lè ṣe ìforúkọsílẹ̀ fún.",
  "home.categories.selfContain": "Self-contain",
  "home.categories.singleRoom": "Yàrá ẹni kan",
  "home.categories.sharedRoom": "Yàrá tí a ń pín pọ̀",
  "home.categories.bedSpace": "Ibi ìsùn",
  "home.categories.apartment": "Apatimenti",
  "home.categories.studio": "Stúdíò",
  "home.benefits.eyebrow": "Ìdí tí NetLodge fi yàtọ̀",
  "home.benefits.title": "A ṣe é fún ibùgbé àwọn akẹ́kọ̀ọ́",
  "home.benefits.subtitle": "Fi àlàyé yàrá àti wíwà rẹ̀ wé ara wọn, ṣàyẹ̀wò ìsọfúnni ìpolówó, kí o sì sanwó nípasẹ̀ checkout tí backend ti fìdí rẹ̀ múlẹ̀.",
  "home.benefits.verifiedListing.title": "Àyẹ̀wò àwọn ìwé onílé",
  "home.benefits.verifiedListing.desc": "Àwọn onílé lè fi ìwé ìdánimọ̀ ìjọba àti ẹ̀rí ìní ohun-ìní sílẹ̀ fún àyẹ̀wò. Ṣàyẹ̀wò ipò ìfìmọ̀lẹ̀ ohun-ìní kọ̀ọ̀kan, kí o sì ṣètò láti lọ wo ó kí o tó sanwó.",
  "home.benefits.bookActualRoom.title": "Ṣe ìforúkọsílẹ̀ fún yàrá gangan tí o fẹ́",
  "home.benefits.bookActualRoom.desc": "A ka gbogbo yàrá tí a lè yá—pẹ̀lú self-contain àti apartment—sí ibùgbé ọ̀tọ̀ọ̀tọ̀ tí a lè ṣe ìforúkọsílẹ̀ fún. Ṣàyẹ̀wò yàrá náà fúnra rẹ, kì í ṣe ilé ńlá náà nìkan.",
  "home.benefits.holdBeforePay.title": "Fi yàrá pamọ́ fún ìgbà díẹ̀ kí o tó sanwó",
  "home.benefits.holdBeforePay.desc": "O lè fi yàrá pamọ́ fún ìgbà díẹ̀ nígbà tí o bá ń ṣètò owó ìsanwó. Ètò NetLodge ló ń ṣàkóso ìfipamọ́ yìí kí ènìyàn méjì má bàa gba yàrá kan náà.",
  "home.benefits.transparentPricing.title": "Owó tí ó ṣe kedere",
  "home.benefits.transparentPricing.desc": "Wo owó ilé, owó iṣẹ́, owó ààbò àti owó iṣẹ́ pèpéle kí o tó sanwó. Kò sí owó aṣojú tí a fi pamọ́ tàbí owó àfikún tí o kò retí.",
  "home.faqs.eyebrow": "Àwọn ìbéèrè wọ́n máa ń pè",
  "home.faqs.title": "Àwọn ìbéèrè tí a sábà máa ń béèrè àti ìdáhùn wọn",
  "home.faqs.subtitle": "Gbogbo ohun tí akẹ́kọ̀ọ́ àti oní ilé ń pè kí wọ́n tó gbé tàbí foríṣọ́.",
  "home.faqs.q1": "Báwo ni mo ṣe lè mọ̀ pé ilé tí a polówó jẹ́ gidi?",
  "home.faqs.a1": "Àwọn onílé lè fi ìwé ìdánimọ̀ ìjọba àti ẹ̀rí ìní ohun-ìní sílẹ̀ fún àyẹ̀wò àkọọ́lẹ̀. Ohun-ìní kọ̀ọ̀kan ní ipò ìfìmọ̀lẹ̀ tirẹ̀. Àyẹ̀wò ìwé kò rọ́pò àyẹ̀wò tirẹ̀ fún yàrá àti àwọn ohun èlò rẹ̀.",
  "home.faqs.q2": "Ṣé yàrá kan ni mo ń ṣe ìforúkọsílẹ̀ fún, àbí gbogbo ilé ni?",
  "home.faqs.a2": "O ń gbé yálà kan pàtó — ó lè jẹ́ self-contain, yálà ìkan, ohun-ifihan ibùsun, tàbí apatimenti pátá. Yálà kọ̀ọ̀kan ní ìdánimọ̀ rẹ̀, àwòrán, ohun èlò, owó àti ìbáḿpàdé rẹ̀.",
  "home.faqs.q3": "Báwo ni ìsanwó ṣe ń ṣiṣẹ́?",
  "home.faqs.a3": "Lẹ́yìn tí o bá ti bẹ̀rẹ̀ ìdásílẹ̀ ìforíṣọ́, ó máa rí ìdínà̀ ìgbà díẹ̀ àti ọ̀nà ìjápọ̀ Paystack. A ń fìmọ̀ ìdásílẹ̀ rẹ lẹ́yìn tí backend bá ti fìmọ̀ owó rẹ. A kì í sọ pé owó ti yẹ gẹ́gẹ́ bí èyí tí à ń fojú wò.",
  "home.faqs.q4": "Ṣé mo lè fi ọ̀pọ̀ yàrá kún ohun-ìní kan?",
  "home.faqs.a4": "O lè fi àwọn yàrá tàbí apartment tí a lè ṣe ìforúkọsílẹ̀ kún ohun-ìní kọ̀ọ̀kan lọ́kọ̀ọ̀kan. Unit kọ̀ọ̀kan ní orúkọ, irú, agbára ènìyàn, owó yálà àti àwọn owó mìíràn. A kò tíì ní bulk creation.",
  "home.faqs.q5": "Àwọn yunifásítì wo ni a ń ṣàkíyèsí?",
  "home.faqs.a5": "A ti bẹ̀rẹ̀ pẹ̀lú UNILAG, Akoka, Yaba, Bariga àti Somolu. A ń ṣàfikún àwọn yunifásítì míràn — o lè béèrè fún yunifásítì rẹ lórí fọ́ọ̀mù ìkànṣe.",
  "home.faqs.q6": "Ṣe mo lè foríṣọ́ ilé tí mo ń ṣàkóso fún ènìyàn míràn?",
  "home.faqs.a6": "Bẹ́ẹ̀ni, bí onílé bá fún ọ ní àṣẹ. Onílé lè yan ọ́ gẹ́gẹ́ bí Agent, kí ó sì yan àwọn iṣẹ́ tí o lè ṣe. Agent lè ṣàkóso iṣẹ́ ohun-ìní tí a yàn fún un, ṣùgbọ́n kò lè yí onílé padà, ṣàkóso owó ìsanwó tàbí ìpadà owó onílé, tàbí fọwọ́ sí ìfìmọ̀lẹ̀.",
  "home.trust.eyebrow": "Ìgbẹ́kẹ̀lé àti ààbọ̀",
  "home.trust.title": "Àyẹ̀wò àwọn ìwé onílé",
  "home.trust.subtitle": "A ń yẹ ìwé ìdánimọ̀ ìjọba àti àwọn ìwé ẹ̀rí ìní onílé wò nígbà tí wọ́n bá fi wọ́n sílẹ̀. Èyí kò jẹ́rìí sí ipò ohun-ìní náà, kò sì rọ́pò wíwo rẹ̀ fúnra rẹ.",
  "home.trust.step1.title": "Ìdánimọ̀",
  "home.trust.step1.desc": "Àwọn oní ilé ń fi ìwé ìdánimọ̀ Ìjọba (NIN, ìwé ìjábọ̀ ọkọ̀, tàbí pásípọ́̀tì òkè-èkó).",
  "home.trust.step2.title": "Àyẹ̀wò ẹ̀rí ìní ohun-ìní",
  "home.trust.step2.desc": "Onílé fi ẹ̀rí ìní ohun-ìní sílẹ̀, bíi Certificate of Occupancy, deed tàbí survey plan.",
  "home.featuredProperty.view": "Wo",
  "home.featured.eyebrow": "Àwọn ibùgbé tí a ṣe ìpolówó fún",
  "home.featured.title": "Àwọn ibi ìpolówó pàtàkì",
  "home.featured.description": "Àwọn ibùgbé tí a ti fìdí rẹ̀ múlẹ̀ ni a ń fi hàn gẹ́gẹ́ bí ìpolówó níbí nígbà tí àkókò ìpolówó wọn bá ṣì ń lọ.",
  "home.featured.viewAll": "Gbogbo àwọn ilé",
  "home.featured.emptyState": "Àwọn ibi ìpolówó pàtàkì yóò hàn níbí nígbà tí wọ́n bá wà.",
  "home.featured.sponsored": "Ìpolówó",
  "home.featured.placement": "Ibi ìpolówó pàtàkì",
  "home.fresh.eyebrow": "Tuntun lórí NetLodge",
  "home.fresh.title": "Àwọn yálà tuntun",
  "home.fresh.description": "Ṣàwárí àwọn ìpolówó tuntun tí a tẹ̀ jáde.",
  "home.fresh.ariaLabel": "Àwọn ilé tuntun",
  "home.studentBenefits.eyebrow": "Fún àwọn akẹ́kọ̀ọ́",
  "home.studentBenefits.title": "Èyíkéjì àwọn akẹ́kọ̀ọ́ fi yan NetLodge",
  "home.studentBenefits.description": "Ọjà tí a ṣẹ̀dá nípa bí àwọn akẹ́kọ̀ọ́ Nàìjíríà ṣe ń wá àti gba ibùgbé.",
  "home.studentBenefits.builtForCampus.title": "A ṣẹ̀dá rẹ̀ fún yunifásítì rẹ",
  "home.studentBenefits.builtForCampus.desc": "Yan gẹ́gẹ́ bí yunifásítì, agbègbè àti ìgèékò láti gun sí klásì.",
  "home.studentBenefits.safeHolds.title": "Ìdínà̀ ààbọ̀",
  "home.studentBenefits.safeHolds.desc": "Ìdínà̀ tí sẹ́fà ń ṣàkóso ń pa yálà mọ́ nígbà tí o ń ṣètò owó.",
  "home.studentBenefits.honestListings.title": "Àwọn ìpolówọ́ òótọ́",
  "home.studentBenefits.honestListings.desc": "Ṣàyẹ̀wò àlàyé yàrá, wíwà rẹ̀ àti àwọn fọ́tò kí o tó ṣe ìforúkọsílẹ̀. Ṣàyẹ̀wò yàrá pàtó àti àwọn ohun èlò rẹ̀ kí o tó sanwó.",
  "home.studentBenefits.realSupport.title": "Ìtìlẹ́yìn òótọ́",
  "home.studentBenefits.realSupport.desc": "Ṣí tíkẹ̀ẹ̀tì láti inú dashbọọdù rẹ kí ènìyàn ó dáhùn ọ́.",
  "home.studentBenefits.createAccount": "Ṣẹ̀dá àkáǹtì akẹ́kọ̀ọ́ rẹ",
  "home.landlordCta.eyebrow": "Fún àwọn oní ilé",
  "home.landlordCta.title": "Fi ohun-ìní rẹ sílẹ̀. Ṣàkóso àwọn yàrá rẹ.",
  "home.landlordCta.description": "Ṣàkóso àwọn ohun-ìní rẹ, fi àwọn unit tí a lè ṣe ìforúkọsílẹ̀ kún un, ṣètò owó yálà àti àwọn owó mìíràn fún unit kọ̀ọ̀kan, tọpinpin ìforúkọsílẹ̀ àti béèrè fún ìsanwó láti dashboard rẹ.",
  "home.landlordCta.feature1": "Ṣẹ̀dá àkọsílẹ̀ ohun-ìní, lẹ́yìn náà fi àlàyé àti fọ́tò rẹ̀ kún un",
  "home.landlordCta.feature2": "Ṣètò owó yálà àti àwọn owó mìíràn fún unit kọ̀ọ̀kan",
  "home.landlordCta.feature3": "Fi àwọn yàrá àti apartment kún ohun-ìní kọ̀ọ̀kan lọ́kọ̀ọ̀kan",
  "home.landlordCta.feature4": "Tọpinpin ìforúkọsílẹ̀, ìṣòwò àti àwọn ìbéèrè ìsanwó",
  "home.landlordCta.startListing": "Bẹ̀rẹ̀ ìforíṣọ́",
  "home.landlordCta.guide": "Ìmọ̀ràn oní ilé",
  "home.howItWorksCta.title": "Ṣé o ti ṣetán láti rí ibùgbé akẹ́kọ̀ọ́ rẹ?",
  "home.howItWorksCta.description": "Ṣàwárí àwọn ìpolówó tí a tẹ̀ jáde, ṣàyẹ̀wò ipò ìfìmọ̀lẹ̀ ohun-ìní kọ̀ọ̀kan, fi àlàyé àti fọ́tò yàrá wé ara wọn, kí o sì ṣe ìforúkọsílẹ̀ fún unit tí o yàn.",
  "home.howItWorksCta.browse": "Wá ibùgbé",
  "home.howItWorksCta.howItWorks": "Bí ó ṣe ń ṣiṣẹ́",
  "home.testimonials.eyebrow": "Láti inú ìdájọ́ NetLodge",
  "home.testimonials.title": "Ìrò àwọn akẹ́kọ̀ọ́ àti àwọn oní ilé",
  "home.testimonials.description": "Àwọn ìtàn tí àwọn akẹ́kọ̀ọ́ àti onílé tó ń lo NetLodge pín.",
  "search.eyebrow": "Ṣàwárí ibùgbé",
  "search.title": "Wá ibùgbé tó bá àìní rẹ mu",
  "search.description": "Yan yunifásítì, agbègbè, ìwọ̀n owó, irú yàrá àti àwọn ohun èlò tó wà nínú rẹ̀ láti rí ibùgbé tó bá àìní rẹ mu.",
  "search.placeholder": "Orúkọ ilé, agbègbè, tàbí ọ̀rọ̀-ọ̀ṣùwọ̀n",
  "search.sortBy": "Tò lẹ́sẹ̀sẹ̀ gẹ́gẹ́ bí",
  "search.sortRelevance": "Èyí tó bá ìwá rẹ mu jù",
  "search.sortPriceAsc": "Owó: láti èyí tó rẹlẹ̀ jù sí èyí tó ga jù",
  "search.sortPriceDesc": "Owó: láti èyí tó ga jù sí èyí tó rẹlẹ̀ jù",
  "search.sortNewest": "Tuntun",
  "search.university": "Yunifásítì",
  "search.anyUniversity": "Gbogbo yunifásítì",
  "search.neighbourhood": "Agbègbè",
  "search.anyNeighbourhood": "Gbogbo agbègbè",
  "search.annualRent": "Owó yíyá ọdọọdún (NGN)",
  "search.min": "Kékeré",
  "search.max": "Tòótò",
  "search.unitType": "Irúfẹ́ yálà",
  "search.facilities": "Àwọn ohun èlò inú ilé",
  "search.resetAll": "Pa gbogbo àṣàyàn rẹ́",
  "search.filters": "Àwọn ìyàn",
  "search.activeCount": "Àṣàyàn {n} ló ṣiṣẹ́",
  "search.searching": "A ń wá…",
  "search.resultsCount": "A rí ibùgbé {n}",
  "search.pagination": "Àwọn ojú ìwé àbájáde ìwárí",
  "search.filterByUniversity": "Yan yunifásítì",
  "search.filterByNeighbourhood": "Yan àgbègbè",
  "search.minAnnualRent": "Owó ìyálọ́dún tó kéré jù",
  "search.maxAnnualRent": "Owó ìyálọ́dún tó pọ̀ jù",
  "search.searchProperties": "Wa àwọn ilé",
  "search.sortProperties": "Ṣètò àwọn ilé",
  "search.unavailable.title": "Ìwárí kò sí lọ́wọ́lọ́wọ́",
  "search.unavailable.description": "Jọ̀wọ́ tún gbìyànjú lẹ́yìn díẹ̀.",
  "search.retry": "Tun gbiyanju",
  "search.previousResults": "A ń fi àwọn àbájáde tó kọjá hàn nítorí pé ìwárí tuntun kò ṣiṣẹ́.",
  "search.resultSingular": "A rí ibùgbé {n}",
  "search.clearFilters": "Pa àwọn àlẹ̀mọ́ rẹ́",
  "search.listView": "Àkójọpọ̀",
  "search.mapView": "Máàpù",
  "search.noMatches.title": "A kò rí ibùgbé tó bá àwọn àṣàyàn rẹ mu",
  "search.noMatches.description": "Gbìyànjú láti ṣàtúnṣe ìwọ̀n owó rẹ, mú agbègbè ìwádìí rẹ gbòòrò sí i, tàbí yan irú yàrá míì.",
  "properties.eyebrow": "Àkójọpọ̀ ilé",
  "properties.title": "Ṣàwárí àwọn ohun-ìní tí a tẹ̀ jáde",
  "properties.description": "Ṣàwárí àwọn ìpolówó ibùgbé tí a tẹ̀ jáde. Fi àlàyé yàrá, wíwà rẹ̀, ibi àti owó wé ara wọn. Ṣàyẹ̀wò ipò ìfìmọ̀lẹ̀ ohun-ìní kọ̀ọ̀kan, kí o sì jẹ́rìí sí yàrá àti ìgbà wíwo rẹ̀ pẹ̀lú onílé kí o tó sanwó.",
  "properties.placeholder": "Wá pẹ̀lú orúkọ, agbègbè, tàbí ọ̀rọ̀-ọ̀ṣùwọ̀n…",
  "properties.allUniversities": "Gbogbo yunifásítì",
  "properties.error.title": "Kò lè gbé àwọn ilé",
  "properties.error.description": "Jọ̀wọ́ tún ojú-ìwé náà ṣe tàbí tún gbìyànjú lẹ́yìn díẹ̀.",
  "properties.loading": "A ń ṣí àwọn ilé",
  "properties.updating": "A ń ṣe àtúnṣe àbájáde…",
  "properties.previousResults": "A ń fi àwọn àbájáde tó ṣiṣẹ́ tẹ́lẹ̀ hàn nítorí pé ìbéèrè tuntun kò ṣiṣẹ́.",
  "properties.retry": "Gbiyànjú lẹ́ẹ̀kansi",
  "properties.empty.title": "Kò sí àwọn ilé tí a rí",
  "properties.empty.description": "Gbiyànjú láti yí ìwádìí rẹ padà tàbí yẹ àwọn ilé tuntun tí àwọn oní ilé ti foríṣọ́ wò.",
  "properties.showing": "Ń ṣàfihàn {x} nínú {y} ilé",
  "properties.previous": "Ẹ̀yìn",
  "properties.next": "Èyí tó ń bọ̀",
  "properties.pageOf": "Ojúewé {x} nínú {y}",
  "properties.landlordCta.prefix": "Ṣe o jẹ́ oní ilé pẹ̀lú àwọn yálà láti foríṣọ́?",
  "properties.landlordCta.action": "Foríṣọ́ ilé rẹ",
  "propertyDetail.notFound.title": "A kò rí ilé yìí",
  "propertyDetail.loading": "A ń ṣí àlàyé ilé",
  "propertyDetail.viewImage": "Wo àwòrán {x} nínú {y}",
  "propertyDetail.unitImage": "Yàrá {x}",
  "roomDetail.loading": "A ń ṣí àlàyé yàrá",
  "roomDetail.videoAlt": "Yàrá {x} — fídíò",
  "roomDetail.panoramaAlt": "Yàrá {x} — ìwò 360°",
  "roomDetail.photoAlt": "Àwòrán yàrá {x}, {y}",
  "roomDetail.expandPhoto": "Tẹ àwòrán {x} nínú {y} láti mú un tóbi",
  "roomDetail.viewMedia": "Wo {x} {y}",
  "roomDetail.fullScreenPreview": "Àyẹ̀wò àwòrán ilé ní gbogbo ojú-ìbòjú",
  "propertyDetail.notFound.description": "Ó ṣeé ṣe kí a ti yọ ilé yìí kúrò nínú àkójọ gbogbogbò tàbí kí ó má ṣe sí fún yíyá mọ́.",
  "propertyDetail.aboutProperty": "Nípa ilé yìí",
  "propertyDetail.facilities": "Àwọn ohun èlò ilé",
  "propertyDetail.floorsAndRooms": "Àwọn ilẹ̀ àti àwọn yàrá",
  "propertyDetail.location": "Ibi tí ilé náà wà",
  "propertyDetail.reviews": "Àwọn àtúnyẹ̀wò",
  "propertyDetail.availableRooms": "Àwọn yàrá tó ṣì wà",
  "propertyDetail.fromPrice": "Láti",
  "propertyDetail.viewRooms": "Wo àwọn yàrá",
  "propertyDetail.viewRoom": "Wo yálà",
  "propertyDetail.browseRooms": "Wo àwọn yálà",
  "propertyDetail.noRooms.title": "Kò sí yàrá tó ṣì wà lọ́wọ́lọ́wọ́",
  "propertyDetail.noRooms.description": "A ti ṣe ìforúkọsílẹ̀ tàbí fi gbogbo àwọn yàrá ilé yìí pamọ́ fún àwọn ènìyàn mìíràn. Jọ̀wọ́ tún wò ó lẹ́yìn ìgbà díẹ̀.",
  "propertyDetail.similarProperties": "Àwọn ilé mìíràn tó jọ èyí",
  "propertyDetail.save": "Fi pamọ́",
  "propertyDetail.saved": "A ti fi pamọ́",
  "propertyDetail.verified": "A ti ṣàyẹ̀wò, a sì ti fìdí rẹ̀ múlẹ̀",
  "propertyDetail.pending": "À ń ṣàyẹ̀wò rẹ̀ lọ́wọ́lọ́wọ́",
  "propertyDetail.priceFrom": "Owó láti",
  "propertyDetail.listingsCount": "{n} ìpolówọ́",
  "propertyDetail.contactLandlord": "Kàn sí onílé",
  "propertyDetail.viewProperty": "Wo ilé",
  "roomDetail.notFound.title": "A kò rí yálà",
  "roomDetail.notFound.description": "Yálà yìí lè jẹ́ ti a ti yọ tàbí kò wà fún gbogbo gbòò.",
  "roomDetail.aboutRoom": "Nípa yàrá yìí",
  "roomDetail.facilities": "Àwọn ohun èlò",
  "roomDetail.pricingBreakdown": "Àlàyé gbogbo owó",
  "roomDetail.baseRent": "Owó yíyá àkọ́kọ́",
  "roomDetail.serviceFee": "Owó iṣẹ́",
  "roomDetail.cautionDeposit": "Owó ìdógò ààbò",
  "roomDetail.additionalCharges": "Àwọn owó àfikún",
  "roomDetail.total": "Àpapọ̀",
  "roomDetail.rentalPeriod": "Àkókò yíyá",
  "roomDetail.checkInDate": "Ọjọ́ tí o máa wọlé",
  "roomDetail.selectCheckIn": "Yan ọjọ́ tí o máa wọlé",
  "roomDetail.acceptTerms": "Mo gba àwọn òfin ìforúkọsílẹ̀, mo sì lóye pé a ó pa yàrá mọ́ fún ìgbà díẹ̀ nígbà tí ìsanwó ṣì ń dúró, títí dé àkókò ìparí tí a fi hàn.",
  "roomDetail.placeHold": "Fi yàrá pamọ́, kí o sì tẹ̀síwájú",
  "roomDetail.confirmHold": "Jẹ́rìí ìfipamọ́ yàrá",
  "roomDetail.holdPlaced.title": "A ti fi yàrá náà pamọ́ fún ọ",
  "roomDetail.holdPlaced.description": "A ti fi yàrá rẹ pamọ́ fún ìgbà díẹ̀. Parí ìsanwó kí àkókò ìdádúró tó parí láti fìdí ìforúkọsílẹ̀ múlẹ̀.",
  "roomDetail.signUpToBook": "Àwọn akẹ́kọ̀ọ́ nìkan ló lè ṣe ìforúkọsílẹ̀ fún ibùgbé",
  "roomDetail.pricingUnavailable": "A kò tíì rí ìsọfúnni nípa owó",
  "roomDetail.gallery": "Àwọn àwòrán",
  "roomDetail.roomType": "Irúfẹ́ yálà",
  "roomDetail.status": "Ipò",
  "roomDetail.available": "Ó ṣì wà",
  "roomDetail.booked": "A ti gbé",
  "roomDetail.held": "A ti di",
  "roomDetail.landlord": "Oní ilé",
  "roomDetail.viewProperty": "Wo ilé",
  "roomDetail.bedrooms": "Àwọn yálà ìsun",
  "roomDetail.bathrooms": "Àwọn yálà ìwọ̀",
  "roomDetail.area": "Agbègbè",
  "roomDetail.backToProperty": "Padà sí ilé",
  "universities.eyebrow": "Yan gẹ́gẹ́ bí yunifásítì",
  "universities.title": "Àwọn yunifásítì lórí NetLodge",
  "universities.description": "Rí ibùgbé àwọn akẹ́kọ̀ọ́ ní àyíká àwọn yunifásítì pàtàkì Nàìjíríà. Tẹ yunifásítì kan láti rí àwọn agbègbè tó wà nítòsí àti àwọn ìpolówó tí a tẹ̀ jáde.",
  "universities.error": "Kò lè gbé àwọn yunifásítì. Jọ̀wọ́ gbiyànjú lẹ́ẹ̀kansi lẹ́yìn ìgbà díẹ̀.",
  "universities.empty": "Kò sí àwọn yunifásítì tì a tò. Yẹ àwọn èyí tuntun wò lẹ́ẹ̀kansi.",
  "universities.listingsCount": "{n} ìpolówọ́",
  "universities.comingSoon.eyebrow": "Ń bọ̀ láìpẹ́",
  "universities.comingSoon.title": "Àwọn yunifásítì míràn, lóríṣiríṣi",
  "universities.comingSoon.description": "NetLodge bẹ̀rẹ̀ pẹ̀lú UNILAG àti àwọn agbègbè rẹ̀. Àwọn yunifásítì wọ̀nyí jẹ́ èyí tó ń bọ̀ nínú ìlànà wa — béèrè fún ti rẹ lórí fọ́ọ̀mù ìkànṣe.",
  "universities.comingSoon.soon": "láìpẹ́",
  "universities.requestCampus.prefix": "Ṣe o rí i yunifásítì rẹ?",
  "universities.requestCampus.action": "Béèrè fún rẹ̀",
  "universities.requestCampus.suffix": "— a ń gbé àwọn yunifásítì pẹ̀lú ìbèèrè pọ̀ọ̀pọ̀ọ̀ sí iwájú.",
  "universityDetail.listingsCount": "{n} ìpolówọ́",
  "universityDetail.neighbourhoods.eyebrow": "Àwọn agbègbè tí wọ́n gbajúmọ̀",
  "universityDetail.neighbourhoods.description": "Agbègbè kọ̀ọ̀kan ní ìhùuwọn rẹ̀, owó rẹ̀ àti ìgèékò láti gun yunifásítì.",
  "universityDetail.neighbourhoods.empty": "Kò sí àwọn agbègbè tì a tò.",
  "universityDetail.neighbourhoods.priceVaries": "Owó yípadà",
  "universityDetail.neighbourhoods.typicalPerYear": "/ọdún ìpele",
  "universityDetail.properties.eyebrow": "Àwọn ìpolówó tí a tẹ̀ jáde",
  "universityDetail.properties.viewAll": "Gbogbo rẹ̀",
  "universityDetail.properties.empty.title": "Kò tíì sí ìpolówó tí a tẹ̀ jáde",
  "universityDetail.properties.empty.action": "Sọ fún wa",
  "universityDetail.related.eyebrow": "Ṣàwáwá",
  "universityDetail.related.title": "Àwọn yunifásítì míràn",
  "howItWorks.eyebrow": "Bí ó ṣe ń ṣiṣẹ́",
  "howItWorks.title": "Láti ìwádìí títí dé ìwọlé, nínú ìgbà márùn-ún",
  "howItWorks.description": "NetLodge mú kí ó rọrùn láti rí, fi wé ara wọn, àti ṣe ìforúkọsílẹ̀ fún ibùgbé akẹ́kọ̀ọ́ — fún akẹ́kọ̀ọ́ àti onílé.",
  "howItWorks.students.eyebrow": "Fún àwọn akẹ́kọ̀ọ́",
  "howItWorks.students.title": "Rí àti gbé yálà rẹ",
  "howItWorks.students.description": "O ń gbé yálà òótọ́ náà, kì í ṣe ilé pàtàkì nìkan. Yálà kọ̀ọ̀kan ní àwọn àwòrán, ohun èlò àti owó rẹ̀.",
  "howItWorks.students.search.title": "Wáwá",
  "howItWorks.students.search.desc": "Yan gẹ́gẹ́ bí yunifásítì, agbègbè, owó, irúfẹ́ yálà àti àwọn ohun èlò.",
  "howItWorks.students.inspect.title": "Yẹ̀ wò yálà náà",
  "howItWorks.students.inspect.desc": "Yálà kọ̀ọ̀kan ní àwọn àwòrán, ohun èlò àti àdéhùn ìdásílẹ̀ rẹ̀ — kì í ṣe ilé pàtàkì nìkan.",
  "howItWorks.students.hold.title": "Di ibùgbé",
  "howItWorks.students.hold.desc": "Ìdádúró ìgbà díẹ̀ tí server ń ṣàkóso ń pa yàrá tí o yàn mọ́ nígbà tí o ń ṣètò ìsanwó. Ṣàyẹ̀wò ìforúkọsílẹ̀ rẹ fún àkókò ìparí.",
  "howItWorks.students.pay.title": "San owó ní ọ̀nà ààbọ̀",
  "howItWorks.students.pay.desc": "San owó pẹ̀lú Paystack. A ń fìmọ́ ìdásílẹ̀ rẹ lẹ́yìn tí backend bá fìmọ́ owó rẹ.",
  "howItWorks.students.moveIn.title": "Wọ inú",
  "howItWorks.students.moveIn.desc": "Lẹ́yìn tí a bá fìdí ìsanwó múlẹ̀, lo àlàyé ìforúkọsílẹ̀ rẹ àti ìfiránṣẹ́ NetLodge láti ṣètò ìgbà tí o máa wọlé pẹ̀lú onílé.",
  "howItWorks.students.startSearch": "Bẹ̀rẹ̀ ìwádìí rẹ",
  "howItWorks.landlords.eyebrow": "Fún àwọn oní ilé",
  "howItWorks.landlords.title": "Foríṣọ́, ṣètò, kí o sì gba owó",
  "howItWorks.landlords.description": "Ṣàkóso àwọn ohun-ìní rẹ, fi àwọn unit tí a lè ṣe ìforúkọsílẹ̀ kún un, ṣètò owó wọn, tọpinpin ìforúkọsílẹ̀ àti béèrè fún ìsanwó láti dashboard kan.",
  "howItWorks.landlords.verified.title": "Jẹ́rìí sí àkọọ́lẹ̀ onílé rẹ",
  "howItWorks.landlords.verified.desc": "Fi ìwé ìdánimọ̀ ìjọba àti ẹ̀rí ìní ohun-ìní sílẹ̀ fún àyẹ̀wò àkọọ́lẹ̀ onílé. Ohun-ìní kọ̀ọ̀kan ní ipò ìfìmọ̀lẹ̀ tirẹ̀; ṣàyẹ̀wò rẹ̀ kí o tó ṣe ìforúkọsílẹ̀.",
  "howItWorks.landlords.listProperty.title": "Foríṣọ́ ilé rẹ",
  "howItWorks.landlords.listProperty.desc": "Ṣẹ̀dá àkọsílẹ̀ ohun-ìní, lẹ́yìn náà fi ibi rẹ̀, àpèjúwe, àwọn ohun èlò àti fọ́tò kún un kí o tó fi ránṣẹ́ fún àyẹ̀wò.",
  "howItWorks.landlords.organiseRooms.title": "Ṣètò àwọn yálà",
  "howItWorks.landlords.organiseRooms.desc": "Ṣẹ̀dá yàrá tàbí apartment kọ̀ọ̀kan, kí o sì ṣètò orúkọ rẹ̀, irú rẹ̀, agbára ènìyàn, owó yálà àti àwọn owó tó kan.",
  "howItWorks.landlords.assignStaff.title": "Yàn àwọn ohun èlò",
  "howItWorks.landlords.assignStaff.desc": "Yan Agent sí àwọn ohun-ìní, kí o sì yan iṣẹ́ tí wọ́n lè ṣe. Ìwọlé wọn yóò dúró láàárín àṣẹ tí o fún wọn.",
  "howItWorks.landlords.getPaid.title": "Gba owó",
  "howItWorks.landlords.getPaid.desc": "Fi ìbéèrè ìsanwó sílẹ̀ láti inú owó tó wà fún ọ. Ẹgbẹ́ ìnáwó máa ń yẹ àwọn ìbéèrè wò kí owó tó jáde.",
  "howItWorks.landlords.startListing": "Bẹ̀rẹ̀ ìforíṣọ́",
  "howItWorks.booking.eyebrow": "Ìdásílẹ̀ àti ìmúdójú owó",
  "howItWorks.booking.title": "Èyíkéjì backend — kì í ṣe birausa — ló ń pinnu.",
  "howItWorks.booking.description": "Ìlànà ìdásílẹ̀ ààbọ̀ ní ìgbà mẹ́jọ. Frontend ń ṣàfihàn ìgbà kọ̀ọ̀kan, ṣùgbọ́n backend nìkan ló lè padà láàrín wọn. Èyí ní ó ń ṣẹlẹ̀ lẹ́yìn ìrànwọ́ nígbà tí o ń gbé yálà.",
  "howItWorks.booking.step1": "Ìyẹ̀wò ìbáḿpàdé yálà (láti inú sẹ́fà, atomic)",
  "howItWorks.booking.step2": "Ìdínà̀ ìgbà díẹ̀ pẹ̀lú ìparí (sẹ́fà ló ń ṣàkóso)",
  "howItWorks.booking.step3": "Ṣíṣẹ̀dá ìdásílẹ̀ (sẹ́fà ló fún ìtọ́kasí)",
  "howItWorks.booking.step4": "Bẹ̀rẹ̀ ìjápọ̀ owó (Paystack link)",
  "howItWorks.booking.step5": "Ìfìmọ̀ owó òótọ́ (Paystack webhook → backend)",
  "howItWorks.booking.step6": "Ìfìmọ́ ìdásílẹ̀ (sẹ́fà ló yípo ipo padà)",
  "howItWorks.booking.step7": "Àtúnṣe owó (àwọn owó, àtúnṣe, ìdámọ̀rà)",
  "howItWorks.booking.step8": "Ìtọ́ka àtúnṣe owó àti ìdásílẹ̀ owó (sẹ́fà parí)",
  "howItWorks.booking.disclaimer": "Frontend lè ṣàfihàn owó gẹ́gẹ́ bí \"a ti bẹ̀rẹ̀\" ṣùgbọ́n kò lè ríi gẹ́gẹ́ bí \"ti yẹ\" láìsí ipo backend tó fìmọ̀.",
  "safety.eyebrow": "Ìgbẹ́kẹ̀lé àti ààbọ̀",
  "safety.title": "Báwo NetLodge ṣe ń dáàbọ̀ àwọn akẹ́kọ̀ọ́",
  "safety.description": "Àwọn onílé lè fi ìwé ìdánimọ̀ àti ẹ̀rí ìní ohun-ìní sílẹ̀ fún àyẹ̀wò. Ohun-ìní kọ̀ọ̀kan ní ipò ìfìmọ̀lẹ̀ tirẹ̀, a sì ń fi ipò náà hàn lórí ìpolówó. Àyẹ̀wò ìwé yìí kì í ṣe àyẹ̀wò ní ojúlé. Backend wa máa ń fìdí ìsanwó múlẹ̀ lẹ́yìn ìmúdájú Paystack.",
  "safety.landlordVerification.eyebrow": "Ìyẹ̀wò oní ilé",
  "safety.landlordVerification.title": "Àyẹ̀wò àwọn ìwé onílé",
  "safety.landlordVerification.description": "Àyẹ̀wò yìí ń ṣàyẹ̀wò àwọn ìwé ìdánimọ̀ àti ẹ̀rí ìní tí a fi sílẹ̀. Kò jẹ́rìí sí ipò ohun-ìní tàbí rọ́pò wíwo rẹ̀ fúnra rẹ.",
  "safety.verification.identity.title": "Ìdánimọ̀",
  "safety.verification.identity.desc": "Ìwé ìdánimọ̀ Ìjọba — NIN, ìwé ìjábọ̀ ọkọ̀, tàbí pásípọ́̀tì òkè-èkó.",
  "safety.verification.ownership.title": "Ẹ̀rí ìní ohun-ìní",
  "safety.verification.ownership.desc": "Certificate of Occupancy, deed tàbí survey plan.",
  "safety.bookingSafety.eyebrow": "Ààbọ̀ ìdásílẹ̀",
  "safety.bookingSafety.title": "Ìdààbọ̀ owó, láti ìbẹ̀rẹ̀ títí dé ìparí",
  "safety.bookingSafety.description": "Paystack ló ń ṣe ìsanwó, backend wa sì ń fìdí ìsanwó kọ̀ọ̀kan múlẹ̀ kí ìforúkọsílẹ̀ tó dájú. A máa ń ṣàkóso ìsanwó onílé lọ́tọ̀ lẹ́yìn ìforúkọsílẹ̀ àti àyẹ̀wò owó.",
  "safety.bookingSafety.fundsHeld": "Ìdádúró ìgbà díẹ̀ tí server ń ṣàkóso ń pa yàrá tí o yàn mọ́ nígbà tí o ń parí ìsanwó.",
  "safety.bookingSafety.backendVerifies": "Backend ń yẹ gbogbo owó wò pẹ̀lú Paystack webhook",
  "safety.bookingSafety.cautionTracked": "A ń tọ̀ owó ìdínà̀ tì a lè da pada tọ̀ka ìyàtọ̀",
  "safety.bookingSafety.payoutsAfterConfirm": "A ń yẹ àwọn ìbéèrè ìsanwó wò lẹ́yìn ìmúdájú ìforúkọsílẹ̀ àti ìṣètò owó.",
  "safety.bookingSafety.refundsProcessed": "A ń yẹ àwọn ìbéèrè ìpadà owó tó yẹ wò kí olùpèsè ìsanwó tó ṣe ìlànà wọn.",
  "safety.bookingSafety.auditTrail": "Ìtàn àyẹ̀wò àkójọpọ̀ fún gbogbo ìdásílẹ̀",
  "safety.tips.eyebrow": "Sọ ara rẹ mọ́",
  "safety.tips.title": "Àwọn ìmọ̀ràn ààbọ̀ fún àwọn akẹ́kọ̀ọ́",
  "safety.tips.description": "Bí ó tilẹ̀ jẹ́ pé a ti fìmọ̀lẹ̀, àwọn ìdájọ́ òye ń ṣàfẹ̀yìn rẹ síwájú.",
  "safety.tips.tip1": "Yẹ̀ wò yálà náà kí o tó san owó — kì í ṣe ilé pàtàkì nìkan.",
  "safety.tips.tip2": "Má ṣe san owó kíkàn níta NetLodge. Owó níta pẹpọ̀ mú àwọn ààbọ̀ wa nínú iṣẹ́.",
  "safety.tips.tip3": "Lo ìlànà ìfíránṣẹ́ láti inú app láti fi ìwé ìgboyà gbogbo àdéhùn sílẹ̀.",
  "safety.tips.tip4": "Mú àwọn àwòrán yálà ní ọjọ́ ìwọlé kí o sì pín wọn pẹ̀lú oní ilé rẹ.",
  "safety.tips.tip5": "Fìtẹ́ ìpolówọ́ kọ̀ọ̀kan tí ó ń béèrè fún owó níta pẹpọ̀ lásìkò.",
  "safety.report.eyebrow": "Fìtẹ́ ìpolówọ́",
  "safety.report.title": "Rí ohun míràn?",
  "safety.report.description": "Tí ìpolówó bá béèrè fún owó níta NetLodge, bá ṣàpèjúwe yàrá lọ́nà tí kò tọ́, tàbí bá hùwà àníyàn, fi ránṣẹ́ nípasẹ̀ fọ́ọ̀mù ìkànṣe wa. Ẹgbẹ́ wa yóò yẹ àwọn ìròyìn wò, yóò sì tẹ̀lé e bí ó bá yẹ.",
  "safety.report.action": "Fìtẹ́ ìpolówọ́",
  "safety.refund.title": "Ìlànà àtúnṣe owó (àkójọpọ̀)",
  "safety.refund.description": "A lè fagilé ìforúkọsílẹ̀ nìkan nígbà tí ipò rẹ̀ àti àwọn òfin tó kan bá gba. Fífagilé kò túmọ̀ sí pé owó ìsanwó tó ṣàṣeyọrí yóò padà lẹ́sẹ̀kẹsẹ̀. Fi ìbéèrè ìpadà owó tó yẹ sílẹ̀ fún àyẹ̀wò; a máa fi owó tí a fọwọ́ sí ránṣẹ́ sí àkọọ́lẹ̀ tí a ti jẹ́rìí fún ìbéèrè náà. Àkókò rẹ̀ dá lórí olùpèsè ìsanwó àti báǹkì tó ń gbà á. A máa ṣe ìtọ́jú caution deposit gẹ́gẹ́ bí àdéhùn ayálégbé, pẹ̀lú àwọn ìyọkúrò tí a kọ sílẹ̀. Wo {terms} wa fún àlàyé.",
  "safety.refund.viewTerms": "ìlànà iṣẹ́",
  "help.eyebrow": "Ibi ìrànwọ́",
  "help.title": "Báwo ni a ṣe lè ran ọ́ lọ́wọ́?",
  "help.description": "Yan gẹ́gẹ́ bí ẹ̀ka, wá àwọn FAQs wa, tàbí kàn sí àwọn ọmọ ẹgbẹ́ wa. Gbogbo àwọn ìbéèrè ni a ti dá wọ́n lọ́rọ̀ ní ìsàlẹ̀.",
  "help.searchPlaceholder": "Wá fún àwọn ìwé ìrànwọ́…",
  "help.searchLabel": "Wá àwọn ìwé ìrànwọ́",
  "help.categories.eyebrow": "Yan gẹ́gẹ́ bí ẹ̀ka",
  "help.categories.title": "Àwọn akóle gbajúmọ̀",
  "help.categories.findingAccommodation.title": "Ìrí ibùgbé",
  "help.categories.findingAccommodation.desc": "Wáwá, àwọn ìyàn, àti àwọn ilé tí a fi pamọ́.",
  "help.categories.bookings.title": "Àwọn ìdásílẹ̀",
  "help.categories.bookings.desc": "Ìdínà̀, ìfìmọ̀, ìfagìyì.",
  "help.categories.payments.title": "Àwọn owó àti àtúnṣe",
  "help.categories.payments.desc": "Paystack, àtúnṣe, àwọn owó ìdínà̀.",
  "help.categories.verification.title": "Ìfìmọ̀lẹ̀ àti ààbọ̀",
  "help.categories.verification.desc": "Báwo a ṣe ń fìmọ̀, báwo o ṣe lè wà ní ààbọ̀.",
  "help.categories.listing.title": "Ìforíṣọ́ ilé",
  "help.categories.listing.desc": "Ìṣètò ohun-ìní, àwọn yàrá àti owó.",
  "help.categories.account.title": "Àkántì àti profáìlì",
  "help.categories.account.desc": "Profáìlì, ààbọ̀, àwọn ipò.",
  "help.faqs.eyebrow": "Àwọn ìbéèrè wọ́n máa ń pè",
  "help.faqs.title": "Wo gbogbo àwọn FAQs",
  "help.faqs.finding.q1": "Báwo ni mo ṣe ń wá ibùgbé ní ibi yunifásítì mi?",
  "help.faqs.finding.a1": "Lo ìwádìí ojúewé àkọ́kọ́ tàbí ojúewé /search. Yan gẹ́gẹ́ bí yunifásítì, agbègbè, owó, irúfẹ́ yálà àti àwọn ohun èlò. Àwọn èsì wà ní ìbámu pẹ̀lú URL kí o lè fi pamọ́ tàbí pín ìwádìí.",
  "help.faqs.finding.q2": "Ṣe mo lè fi àwọn ilé pamọ́ láti yẹ̀ wò lẹ́yìn ìgbà díẹ̀?",
  "help.faqs.finding.a2": "Bẹ́ẹ̀ni. Wọlé gẹ́gẹ́ bí akẹ́kọ̀ọ́, wo ilé kọ̀ọ̀kan, kí o tẹ àmì ọkàn. Àwọn ilé tí a fi pamọ́ wà ní /student/favourites.",
  "help.faqs.finding.q3": "Ṣe àwọn àwòrán jẹ́ ti yálà òótọ́ náà?",
  "help.faqs.finding.a3": "Níbi tí ó bá yẹ, bẹ́ẹ̀ni. Tí àwòrán bá jẹ́ èyí tí a ń lo gẹ́gẹ́ bí àpejúwe kì í ṣe ti yálà pàtó, a máa kọ bí ó ti rí ní ojúewé yálà.",
  "help.faqs.bookings.q1": "Kí ni ìdínà̀ ìgbà díẹ̀?",
  "help.faqs.bookings.a1": "Ìdádúró ìgbà díẹ̀ tí server ń ṣàkóso ń pa yàrá tí o yàn mọ́ nígbà tí o ń ṣètò ìsanwó. A máa fi àkókò ìparí hàn nínú ìforúkọsílẹ̀ rẹ; parí ìsanwó kí ó tó parí.",
  "help.faqs.bookings.q2": "Nígbà wo ni a ń fìmọ́ ìdásílẹ̀ mi?",
  "help.faqs.bookings.a2": "A ń fìmọ́ ìdásílẹ̀ rẹ lẹ́yìn tí backend wa bá ti fìmọ́ owó láti Paystack. Frontend lè ṣàfihàn 'a ti bẹ̀rẹ̀ owó' ṣùgbọ́n kò lè rí 'ti yẹ' láìsí ìfìmọ̀ backend.",
  "help.faqs.bookings.q3": "Ṣe mo lè fagìlẹ̀ ìdásílẹ̀?",
  "help.faqs.bookings.a3": "Fífagilé ìforúkọsílẹ̀ kò dá owó ìsanwó tó ṣàṣeyọrí padà lẹ́sẹ̀kẹsẹ̀. Ẹ̀tọ́ ìpadà owó dá lórí ipò ìforúkọsílẹ̀ àti àwọn òfin tó kan. Fi ìbéèrè ìpadà owó fún ìsanwó tó yẹ sílẹ̀; a ó yẹ̀ ẹ́ wò kí a tó ṣe é.",
  "help.faqs.payments.q1": "Báwo ni mo ṣe ń san owó?",
  "help.faqs.payments.a1": "Gbogbo owó ń ṣàwọlé Paystack. Lẹ́yìn tí o bá ti bẹ̀rẹ̀ ìdásílẹ̀, ó máa rí ọ̀nà ìjápọ̀ Paystack nínú dashbọọdù rẹ. A kò gbà owó níta pẹpọ̀.",
  "help.faqs.payments.q2": "Nígbà wo ni a ń ṣe àtúnṣe owó ìdínà̀ mi?",
  "help.faqs.payments.a2": "A ń ṣe ìtọ́jú caution deposit gẹ́gẹ́ bí àdéhùn ayálégbé rẹ, pẹ̀lú àwọn ìyọkúrò tí a kọ sílẹ̀. Tí ìpadà owó bá yẹ, fi ìbéèrè sílẹ̀. Ibi tí a ó ti fi ránṣẹ́ àti àkókò rẹ̀ dá lórí àwọn àlàyé tí a jẹ́rìí sí, olùpèsè ìsanwó àti báǹkì tó ń gbà á.",
  "help.faqs.payments.q3": "Kí ni ó máa ṣélè tí owó bá kùtù?",
  "help.faqs.payments.a3": "Tí ìgbìyànjú ìsanwó bá kùnà tàbí tí ó ṣì ń ṣiṣẹ́, ṣàyẹ̀wò ipò rẹ̀ kí o tó tún gbìyànjú. Má ṣe bẹ̀rẹ̀ ìsanwó mìíràn nígbà tí èyí àkọ́kọ́ ṣì ń dúró. Tí a bá ti yọ owó kúrò nínú àkọọ́lẹ̀ rẹ ṣùgbọ́n tí ìforúkọsílẹ̀ kò tíì dájú, kàn sí support pẹ̀lú payment reference rẹ.",
  "help.faqs.listing.q1": "Báwo ni ìyẹ̀wò ṣe ń gba ìgbà?",
  "help.faqs.listing.a1": "Àkókò àyẹ̀wò yàtọ̀ síra àwọn ìwé tí a fi sílẹ̀ àti ìtẹ̀lé tó lè nílò. A ó sọ fún ọ nígbà tí àyẹ̀wò bá parí tàbí tí a bá nílò ìsọfúnni síi.",
  "help.faqs.listing.q2": "Báwo ni mo ṣe lè fi àwọn yàrá kún ohun-ìní kan?",
  "help.faqs.listing.a2": "Ṣí ohun-ìní náà, kí o sì fi yàrá tàbí apartment kọ̀ọ̀kan kún un láti apá Units. Unit kọ̀ọ̀kan ní orúkọ, irú, agbára ènìyàn, owó yálà àti àwọn owó tó kan.",
  "help.faqs.listing.q3": "Ṣé mo lè yan Agent?",
  "help.faqs.listing.a3": "Bẹ́ẹ̀ni. Ṣí Staff nínú ibi iṣẹ́ Landlord rẹ, yan Agent sí ohun-ìní kan, kí o sì yan àṣẹ fún iṣẹ́ náà. Agent lè lo ìwọlé tí o fún un nìkan.",
  "help.contactCta.title": "Ṣe o tì nílò ìrànwọ́?",
  "help.contactCta.description": "Àwọn ọmọ ẹgbẹ́ ìtìlẹ́yìn wa máa dáhùn nínú ọjọ́ iṣẹ́ kan.",
  "help.contactCta.action": "Kàn sí ìtìlẹ́yìn",
  "contact.eyebrow": "Kàn sí wa",
  "contact.title": "Kàn sí wa",
  "contact.description": "Àwọn ìbéèrè, àwọn ìbèèrè ìdásílẹ̀ ìbámu, àwọn ìfitẹ́ ààbọ̀ — a ń kà gbogbo ìfíránṣẹ́. Retí ìdáhùn nínú ọjọ́ iṣẹ́ kan.",
  "contact.form.yourName": "Orúkọ rẹ",
  "contact.form.email": "Ímeèlì",
  "contact.form.category": "Ẹ̀ka",
  "contact.form.subject": "Akóle",
  "contact.form.message": "Ìfíránṣẹ́",
  "contact.form.messagePlaceholder": "Sọ fún wa báwo a ṣe lè ran ọ́ lọ́wọ́…",
  "contact.form.send": "Fìrànṣẹ́",
  "contact.form.sending": "Ń fìrànṣẹ́…",
  "contact.form.categoryGeneral": "Ìbéèrè gbogbo",
  "contact.form.categoryPress": "Ìròyìn",
  "contact.form.categoryPartnership": "Ìdásílẹ̀ ìbámu",
  "contact.form.categorySupport": "Ìtìlẹ́yìn",
  "contact.form.categorySafety": "Ìfitẹ́ ààbọ̀",
  "contact.success.title": "A ti fìrànṣẹ́",
  "contact.success.description": "Ọ̀ṣẹ́ fún ìkéde. A máa dáhùn ímeèlì rẹ nínú ọjọ́ iṣẹ́ kan.",
  "contact.success.sendAnother": "Fìrànṣẹ́ òmíràn",
  "contact.sidebar.otherWays": "Àwọn ọ̀nà míràn láti kàn sí wa",
  "contact.sidebar.responseTimes": "Àwọn àkókò ìdáhùn",
  "contact.sidebar.generalEnquiries": "Àwọn ìbéèrè gbogbo: ọjọ́ iṣẹ́ 1",
  "contact.sidebar.supportTickets": "Àwọn tíkẹ̀ẹ̀tì ìtìlẹ́yìn: wákàtí 4",
  "contact.sidebar.safetyReports": "Àwọn ìfitẹ́ ààbọ̀: wákàtí 2",
  "contact.sidebar.contactDetailsPending": "A máa ṣàfihàn àwọn ìmọ̀ràn ìkànṣe níbí látigba tí a bá ti ṣètò. Fún èyí́ tòò, lo fọ́ọ̀mù tó wà lókù — a ń dáhùn nínú ọjọ́ iṣẹ́ kan.",
  "contact.toast.success.title": "A ti fìrànṣẹ́",
  "contact.toast.success.description": "Àwọn ọmọ ẹgbẹ́ wa máa dáhùn nínú ọjọ́ iṣẹ́ kan.",
  "contact.toast.error.title": "Kò lè fìrànṣẹ́",
  "common.loading": "Ń ròyìn…",
  "common.save": "Fi pamọ́",
  "common.cancel": "Parẹ́",
  "common.retry": "Gbiyẹnu",
  "common.back": "Padà sẹ́yìn",
  "common.viewAll": "Gbogbo rẹ̀",
  "common.signIn": "Wọlé",
  "common.signUp": "Forúkọ sílẹ̀",
  "booking.placeHold": "Di ibùgbé kí o tèwọ́",
  "booking.checkIn": "Déètí ìwọlé",
  "booking.rentalPeriod": "Àkókò yíyà",
  "booking.acceptTerms": "Mo gba àwọn òfin ìforúkọsílẹ̀, mo sì lóye pé a ó pa yàrá mọ́ fún ìgbà díẹ̀ nígbà tí ìsanwó ṣì ń dúró, títí dé àkókò ìparí tí a fi hàn.",
  "booking.confirmHold": "Fọwọ́sí ìdídì",
  "booking.holdPlaced": "A ti di ibùgbé rẹ",
  "booking.signUpToBook": "Àwọn akẹ́kọ̀ọ́ nìkan ni wọ́n le gbé ibùgbé",
  "auth.welcomeBack": "Káàbọ̀",
  "auth.signInToContinue": "Wọlé sínú àkáǹtì NetLodge rẹ láti tẹ̀síwájú.",
  "auth.createAccount": "Ṣẹ̀dá àkáǹtì rẹ",
  "auth.forgotPassword": "Gbagbe ọ̀rọ̀-ìpamọ́?",
  "auth.email": "Ímeèlì",
  "auth.password": "Ọ̀rọ̀-ìpamọ́",
  "auth.signIn": "Wọlé",
  "auth.register": "Ṣẹ̀dá àkáǹtì",
  "auth.rememberMe": "Rántí mi lórí èrò yìí",
  "auth.noAccount": "Ṣé o ní àkáǹtì?",
  "auth.createOne": "Ṣẹ̀dá ọ̀kan",
  "auth.signingIn": "Ń wọlé…",
  "auth.invalidCredentials": "Ímeèlì tàbí ọ̀rọ̀-ìpamọ́ àìtó.",
  "common.maintenance.booking": "Related booking",
  "common.maintenance.cat.appliance": "Appliance",
  "common.maintenance.cat.cleanliness": "Cleanliness",
  "common.maintenance.cat.electrical": "Electrical",
  "common.maintenance.cat.other": "Other",
  "common.maintenance.cat.pestControl": "Pest control",
  "common.maintenance.cat.plumbing": "Plumbing",
  "common.maintenance.cat.security": "Security",
  "common.maintenance.cat.structural": "Structural",
  "common.maintenance.category": "Category",
  "common.maintenance.couldNotLoad": "Could not load maintenance requests",
  "common.maintenance.couldNotSubmit": "Could not submit request",
  "common.maintenance.couldNotUpdate": "Could not update request",
  "common.maintenance.descLandlord": "Track and resolve maintenance requests from your tenants.",
  "common.maintenance.descStudent": "Report issues with your room and track their resolution.",
  "common.maintenance.descriptionLabel": "Description",
  "common.maintenance.descriptionPlaceholder": "Describe the issue in detail…",
  "common.maintenance.eyebrowLandlord": "Maintenance requests",
  "common.maintenance.eyebrowStudent": "Maintenance",
  "common.maintenance.fillRequired": "Please fill in all required fields",
  "common.maintenance.markResolved": "Mark as resolved",
  "common.maintenance.markedAs": "Marked as {status}",
  "common.maintenance.newRequest": "New request",
  "common.maintenance.noRequests.descLandlord": "No maintenance requests from your tenants yet.",
  "common.maintenance.noRequests.descStudentHasBooking": "No maintenance requests yet. Report an issue if something needs fixing.",
  "common.maintenance.noRequests.descStudentNoBooking": "You need an active booking to report a maintenance issue.",
  "common.maintenance.noRequests.title": "No maintenance requests",
  "common.maintenance.prio.high": "High",
  "common.maintenance.prio.low": "Low",
  "common.maintenance.prio.medium": "Medium",
  "common.maintenance.prio.urgent": "Urgent",
  "common.maintenance.priority": "Priority",
  "common.maintenance.reportIssueDesc": "Tell us what's wrong and we'll get it sorted.",
  "common.maintenance.reportIssueTitle": "Report an issue",
  "common.maintenance.requestSubmittedDesc": "Your maintenance request has been submitted. We'll be in touch soon.",
  "common.maintenance.requestSubmittedTitle": "Request submitted",
  "common.maintenance.resolution": "Resolution",
  "common.maintenance.resolutionNotesPrompt": "Add resolution notes (visible to the student)",
  "common.maintenance.resolvedAt": "Resolved on",
  "common.maintenance.selectBooking": "Select a booking",
  "common.maintenance.selectValidBooking": "Please select a valid booking",
  "common.maintenance.startWorking": "Start working on it",
  "common.maintenance.submitRequest": "Submit request",
  "common.maintenance.title": "Maintenance requests",
  "common.maintenance.titleLabel": "Title",
  "common.maintenance.titlePlaceholder": "e.g. Leaking tap in bathroom",
  "common.maintenance.urgent": "Urgent",
  "common.messaging.conversations": "Conversations",
  "common.messaging.couldNotLoadConversations": "Could not load conversations",
  "common.messaging.couldNotLoadMessages": "Could not load messages",
  "common.messaging.couldNotSend": "Could not send message",
  "common.messaging.descLandlord": "Chat with your tenants about bookings and maintenance.",
  "common.messaging.descStudent": "Chat with your landlord about your booking or room.",
  "common.messaging.eyebrow": "Messages",
  "common.messaging.noConversations": "No conversations yet",
  "common.messaging.noMessagesYet": "No messages yet",
  "common.messaging.selectConversation.desc": "Choose a conversation from the list to view messages.",
  "common.messaging.selectConversation.title": "Select a conversation",
  "common.messaging.signInPrompt": "Sign in to view your messages.",
  "common.messaging.title": "Messages",
  "common.messaging.typePlaceholder": "Type a message…",
  "common.notifications.allCaughtUp": "You're all caught up",
  "common.notifications.allMarkedRead": "All notifications marked as read",
  "common.notifications.couldNotMarkAll": "Could not mark all as read",
  "common.notifications.couldNotMarkRead": "Could not mark as read",
  "common.notifications.eyebrow": "Notifications",
  "common.notifications.markAllRead": "Mark all as read",
  "common.notifications.markAsRead": "Mark as read",
  "common.notifications.new": "New",
  "common.notifications.noNotifications.desc": "You'll see notifications here when there's activity on your account.",
  "common.notifications.noNotifications.title": "No notifications",
  "common.notifications.signInPrompt": "Sign in to view your notifications.",
  "common.notifications.title": "Notifications",
  "common.notifications.unreadDesc.plural": "You have {n} unread notifications",
  "common.notifications.unreadDesc.singular": "You have {n} unread notification",
  "common.notifications.view": "View",
  "common.profile.bio": "Bio",
  "common.profile.bioPlaceholder": "Tell us a bit about yourself…",
  "common.profile.couldNotLoad": "Could not load profile",
  "common.profile.couldNotSave": "Could not save profile",
  "common.profile.description": "Manage your personal information.",
  "common.profile.email": "Email",
  "common.profile.emailHelp": "Used for notifications and account recovery.",
  "common.profile.eyebrow": "Profile",
  "common.profile.firstName": "First name",
  "common.profile.lastName": "Last name",
  "common.profile.phone": "Phone",
  "common.profile.saveChanges": "Save changes",
  "common.profile.saved": "Profile saved",
  "common.profile.saving": "Saving…",
  "common.profile.signInPrompt": "Sign in to view your profile.",
  "common.profile.title": "Profile",
  "common.settings.account": "Account",
  "common.settings.appearance": "Appearance",
  "common.settings.colourTheme": "Colour theme",
  "common.settings.colourThemeDesc": "Choose light or dark mode, or follow your system.",
  "common.settings.couldNotLoadPrefs": "Could not load preferences",
  "common.settings.currency": "Currency",
  "common.settings.currencyNgn": "Nigerian Naira (₦)",
  "common.settings.description": "Manage your account settings and preferences.",
  "common.settings.eyebrow": "Settings",
  "common.settings.language": "Language",
  "common.settings.locale": "Display language",
  "common.settings.notif.digestDesc": "Receive a weekly summary.",
  "common.settings.notif.digestLabel": "Weekly digest",
  "common.settings.notif.emailDesc": "Receive notifications by email.",
  "common.settings.notif.emailLabel": "Email notifications",
  "common.settings.notif.pushDesc": "Receive push notifications.",
  "common.settings.notif.pushLabel": "Push notifications",
  "common.settings.notif.smsDesc": "Receive notifications by SMS.",
  "common.settings.notif.smsLabel": "SMS notifications",
  "common.settings.notif.urgentDesc": "Only receive urgent notifications.",
  "common.settings.notif.urgentLabel": "Urgent only",
  "common.settings.notifications": "Notifications",
  "common.settings.role": "Role",
  "common.settings.title": "Settings",
  "landlord.bookings.description": "Track all bookings across your properties.",
  "landlord.bookings.eyebrow": "Bookings",
  "landlord.bookings.noBookings.desc": "Bookings will appear here once students start booking your rooms.",
  "landlord.bookings.noBookings.title": "No bookings yet",
  "landlord.bookings.signInPrompt": "Sign in to view your bookings.",
  "landlord.bookings.title": "Bookings",
  "landlord.dashboard.activity": "Recent activity",
  "landlord.dashboard.addProperty": "Add property",
  "landlord.dashboard.addPropertyDesc": "Ṣẹ̀dá àkọsílẹ̀ ohun-ìní, lẹ́yìn náà fi àlàyé, fọ́tò àti àwọn unit tí a lè ṣe ìforúkọsílẹ̀ kún un.",
  "landlord.dashboard.allProperties": "All properties",
  "landlord.dashboard.available": "Available",
  "landlord.dashboard.checkVerification": "Check verification",
  "landlord.dashboard.couldNotLoad": "Could not load dashboard data",
  "landlord.dashboard.description": "Monitor your portfolio, bookings, revenue, and verification status.",
  "landlord.dashboard.due": "Due",
  "landlord.dashboard.eyebrow": "Dashboard",
  "landlord.dashboard.manageRooms": "Manage rooms",
  "landlord.dashboard.needsAttention": "Needs attention",
  "landlord.dashboard.noBookings.desc": "Bookings will appear here once students start booking your rooms.",
  "landlord.dashboard.noBookings.title": "No bookings yet",
  "landlord.dashboard.noPendingPayments": "No pending payments",
  "landlord.dashboard.noProperties.desc": "Add your first property to start receiving bookings.",
  "landlord.dashboard.noProperties.title": "No properties yet",
  "landlord.dashboard.occupancy": "Occupancy",
  "landlord.dashboard.occupancyHint": "{x} of {y} units occupied",
  "landlord.dashboard.occupancyLabel": "Occupied",
  "landlord.dashboard.occupied": "Occupied",
  "landlord.dashboard.payoutsDesc": "Track your payouts",
  "landlord.dashboard.pendingBooking.plural": "{n} pending bookings",
  "landlord.dashboard.pendingBooking.singular": "{n} pending booking",
  "landlord.dashboard.pendingRevenue": "Pending revenue",
  "landlord.dashboard.pendingRevenueHint": "From bookings awaiting payment",
  "landlord.dashboard.pendingVerification.plural": "{n} properties pending verification",
  "landlord.dashboard.pendingVerification.singular": "{n} property pending verification",
  "landlord.dashboard.portfolio": "Portfolio",
  "landlord.dashboard.quickActions": "Quick actions",
  "landlord.dashboard.recentBookings": "Recent bookings",
  "landlord.dashboard.revenueHint.plural": "From {n} bookings",
  "landlord.dashboard.revenueHint.singular": "From {n} booking",
  "landlord.dashboard.signInPrompt": "Sign in to view your landlord dashboard.",
  "landlord.dashboard.title": "Landlord dashboard",
  "landlord.dashboard.total": "Total",
  "landlord.dashboard.totalRevenue": "Total revenue",
  "landlord.dashboard.totalUnits": "Total units",
  "landlord.dashboard.transactionsDesc": "View all your transactions",
  "landlord.dashboard.unitsHint.plural": "{n} units",
  "landlord.dashboard.unitsHint.singular": "{n} unit",
  "landlord.dashboard.verificationDescAllVerified": "All your properties are verified.",
  "landlord.dashboard.verificationDescPending": "Some properties are still pending verification.",
  "landlord.dashboard.viewAll": "View all",
  "landlord.dashboard.viewBookings": "View bookings",
  "landlord.dashboard.yourProperties": "Your properties",
  "landlord.payouts.bank": "Bank",
  "landlord.payouts.description": "Track your payouts and settlement history.",
  "landlord.payouts.eyebrow": "Payouts",
  "landlord.payouts.fee": "Platform fee",
  "landlord.payouts.gross": "Gross",
  "landlord.payouts.grossVolume": "Gross volume",
  "landlord.payouts.inProgress": "In progress",
  "landlord.payouts.noPayouts.desc": "Your payouts will appear here once bookings are confirmed and settled.",
  "landlord.payouts.noPayouts.title": "No payouts yet",
  "landlord.payouts.pending": "Pending",
  "landlord.payouts.platformFees": "Platform fees",
  "landlord.payouts.scheduled": "Scheduled",
  "landlord.payouts.settled": "Settled",
  "landlord.payouts.settledAt": "Settled on",
  "landlord.payouts.settledCount.plural": "{n} settled payouts",
  "landlord.payouts.settledCount.singular": "{n} settled payout",
  "landlord.payouts.signInPrompt": "Sign in to view your payouts.",
  "landlord.payouts.title": "Payouts",
  "landlord.profile.businessDetails": "Business details",
  "landlord.profile.businessName": "Business name",
  "landlord.profile.businessNamePlaceholder": "e.g. Akoka Properties Ltd.",
  "landlord.profile.description": "Manage your landlord profile and business details.",
  "landlord.profile.displayName": "Display name",
  "landlord.profile.landlordBadge": "Landlord",
  "landlord.profile.officeAddress": "Office address",
  "landlord.profile.officeAddressPlaceholder": "e.g. 12 Allen Avenue, Ikeja",
  "landlord.profile.rcNumber": "RC number",
  "landlord.profile.rcNumberPlaceholder": "e.g. RC1234567",
  "landlord.profile.saveProfile": "Save profile",
  "landlord.profile.title": "Landlord profile",
  "landlord.properties.available": "Available",
  "landlord.properties.couldNotLoad": "Could not load properties",
  "landlord.properties.description": "Ṣàkóso àwọn ohun-ìní rẹ, àlàyé ìpolówó àti àwọn unit tí a lè ṣe ìforúkọsílẹ̀.",
  "landlord.properties.eyebrow": "Properties",
  "landlord.properties.noProperties.desc": "Add your first property to start receiving bookings.",
  "landlord.properties.noProperties.title": "No properties yet",
  "landlord.properties.searchPlaceholder": "Search by name or area…",
  "landlord.properties.signInPrompt": "Sign in to view your properties.",
  "landlord.properties.title": "Your properties",
  "landlord.properties.units": "Units",
  "landlord.settings.dark": "Dark",
  "landlord.settings.description": "Manage your landlord preferences.",
  "landlord.settings.light": "Light",
  "landlord.settings.notif.digestDesc": "Receive a weekly summary of activity.",
  "landlord.settings.notif.emailDesc": "Receive booking and payment notifications by email.",
  "landlord.settings.notif.pushDesc": "Receive push notifications in your browser.",
  "landlord.settings.system": "System",
  "landlord.transactions.couldNotLoad": "Could not load transactions",
  "landlord.transactions.description": "Every transaction across your properties, with receipts.",
  "landlord.transactions.exportCsv": "Export CSV",
  "landlord.transactions.eyebrow": "Transactions",
  "landlord.transactions.grossReceived": "Gross received",
  "landlord.transactions.netBeforeFee": "Net before platform fee",
  "landlord.transactions.noTransactions.desc": "Transactions will appear here once you start receiving bookings.",
  "landlord.transactions.noTransactions.title": "No transactions yet",
  "landlord.transactions.paymentFees": "Payment fees",
  "landlord.transactions.receipt": "Receipt",
  "landlord.transactions.receiptPdf": "Receipt (PDF)",
  "landlord.transactions.signInPrompt": "Sign in to view your transactions.",
  "landlord.transactions.title": "Transactions",
  "shell.couldNotSignOut": "Could not sign out",
  "shell.couldNotSignOutDesc": "Please check your connection and try again.",
  "student.bookings.bookedAt": "Booked on",
  "student.bookings.checkIn": "Check-in",
  "student.bookings.checkOut": "Check-out",
  "student.bookings.couldNotLoad": "Could not load bookings",
  "student.bookings.description": "Track your active bookings, holds, and payment status.",
  "student.bookings.eyebrow": "Bookings",
  "student.bookings.noBookings.desc": "You haven't booked any rooms yet. Browse properties to get started.",
  "student.bookings.paidInFull": "Paid in full",
  "student.bookings.signInPrompt": "Sign in to view your bookings.",
  "student.bookings.title": "Your bookings",
  "student.dashboard.activeBookings": "Active bookings",
  "student.dashboard.allSettled": "All settled",
  "student.dashboard.awaitingPayment": "Awaiting payment",
  "student.dashboard.bookingAwaiting.plural": "{n} bookings awaiting payment",
  "student.dashboard.bookingAwaiting.singular": "{n} booking awaiting payment",
  "student.dashboard.bookingAwaitingDesc.plural": "Complete payment to confirm your holds before they expire.",
  "student.dashboard.bookingAwaitingDesc.singular": "Complete payment to confirm your hold before it expires.",
  "student.dashboard.browseProperties": "Browse properties",
  "student.dashboard.completeProfile": "Complete your student profile to start booking",
  "student.dashboard.completeProfileAction": "Complete profile",
  "student.dashboard.completeProfileDesc": "Add your university, matric number, and emergency contact. This takes 2 minutes.",
  "student.dashboard.couldNotLoad": "Could not load: {items}. Please refresh.",
  "student.dashboard.eyebrow": "Dashboard",
  "student.dashboard.getSupport": "Get support",
  "student.dashboard.holdExpired": "Hold expired",
  "student.dashboard.new": "New",
  "student.dashboard.noBookings.desc": "Browse properties and place a hold to start your first booking.",
  "student.dashboard.noBookings.title": "No bookings yet",
  "student.dashboard.outstanding": "Outstanding",
  "student.dashboard.paid": "Paid",
  "student.dashboard.payNow": "Pay now",
  "student.dashboard.paymentHistory": "Payment history",
  "student.dashboard.recentBookings": "Recent bookings",
  "student.dashboard.recentNotifications": "Recent notifications",
  "student.dashboard.recentPayments": "Recent payments",
  "student.dashboard.savedProperties": "Saved properties",
  "student.dashboard.searchAccommodation": "Search accommodation",
  "student.dashboard.signInPrompt": "Sign in with a real account to view your dashboard.",
  "student.dashboard.title": "Student dashboard",
  "student.dashboard.totalPaid": "Total paid",
  "student.dashboard.viewAll": "View all",
  "student.dashboard.welcome": "Welcome, {name}",
  "student.dashboard.welcomeDesc": "Manage your bookings, payments, saved properties, and support tickets.",
  "student.payments.awaiting": "Awaiting confirmation",
  "student.payments.backendVerified": "Backend verified",
  "student.payments.bookingRef": "Booking ref",
  "student.payments.couldNotLoad": "Could not load payments",
  "student.payments.description": "Every payment you've made through NetLodge, with downloadable receipts.",
  "student.payments.downloadReceipt": "Download receipt",
  "student.payments.fee": "Fee",
  "student.payments.gateway": "Gateway",
  "student.payments.noPayments.desc": "Your payments will appear here once you start booking rooms.",
  "student.payments.noPayments.title": "No payments yet",
  "student.payments.paidThisYear": "Paid this year",
  "student.payments.pendingPayments": "Pending payments",
  "student.payments.reason": "Reason",
  "student.payments.signInPrompt": "Sign in to view your payment history.",
  "student.payments.successfulPayments.plural": "{n} successful payments",
  "student.payments.successfulPayments.singular": "{n} successful payment",
  "student.payments.title": "Payment history",
  "student.saved.couldNotRemove": "Could not remove",
  "student.saved.description": "Properties you've saved to revisit later.",
  "student.saved.eyebrow": "Saved",
  "student.saved.noSaved.desc": "Tap the heart icon on any property to save it here.",
  "student.saved.noSaved.title": "No saved properties",
  "student.saved.priceOnRequest": "Price on request",
  "student.saved.remove": "Remove",
  "student.saved.removedToast": "Removed from saved",
  "student.saved.savedAt": "Saved on",
  "student.saved.signInPrompt": "Sign in to view your saved properties.",
  "student.saved.title": "Saved properties",

  "common.unit": "Unit",
  "nav.agent.assignments": "Assignments",
  "nav.agent.bankDetails": "Payout references",
  "nav.agent.commissions": "Commissions",
  "nav.agent.dashboard": "Dashboard",
  "nav.agent.enquiries": "Enquiries",
  "nav.agent.notifications": "Notifications",
  "nav.agent.profile": "Profile",
  "nav.agent.payouts": "Payouts",
  "nav.agent.verification": "Verification",
  "nav.agent.bookings": "Bookings",
  "nav.agent.messages": "Messages",
  "nav.agent.support": "Support",
  "nav.agent.properties": "Properties",
  "nav.agent.referrals": "Referrals",
  "nav.agent.settings": "Settings",
  "nav.financeAdmin.auditTrail": "Audit trail",
  "nav.financeAdmin.commissions": "Commissions",
  "nav.financeAdmin.commissionList": "Commission list",
  "nav.financeAdmin.disputes": "Disputes",
  "nav.financeAdmin.journal": "Journal",
  "nav.financeAdmin.modifications": "Modifications",
  "nav.financeAdmin.payments": "Payments",
  "nav.financeAdmin.payouts": "Payouts",
  "nav.financeAdmin.bankAccounts": "Bank accounts",
  "nav.financeAdmin.reconciliation": "Reconciliation",
  "nav.financeAdmin.refunds": "Refunds",
  "nav.financeAdmin.reports": "Reports",
  "nav.financeAdmin.transactions": "Transactions",
  "nav.group.account": "Account",
  "nav.group.configuration": "Configuration",
  "nav.group.marketplaceOversight": "Marketplace oversight",
  "nav.group.operations": "Operations",
  "nav.group.platform": "Platform",
  "nav.group.submissions": "Submissions",
  "nav.group.trustSystem": "Trust & system",
  "nav.group.workspace": "Workspace",
  "nav.landlord.availability": "Availability",
  "nav.landlord.bookings": "Bookings",
  "nav.landlord.dashboard": "Dashboard",
  "nav.landlord.getStarted": "Get started",
  "nav.landlord.notifications": "Notifications",
  "nav.landlord.payouts": "Payouts",
  "nav.landlord.pricing": "Pricing",
  "nav.landlord.profile": "Profile",
  "nav.landlord.properties": "Properties",
  "nav.landlord.reports": "Reports",
  "nav.landlord.settings": "Settings",
  "nav.landlord.staff": "Agents",
  "nav.landlord.bankDetails": "Payout references",
  "nav.landlord.messages": "Messages",
  "nav.landlord.reviews": "Reviews",
  "nav.landlord.support": "Support",
  "nav.landlord.referrals": "Refer friends",
  "nav.landlord.transactions": "Transactions",
  "nav.landlord.verification": "Verification",
  "nav.student.bookings": "Bookings",
    "nav.student.kyc": "Ìdánilẹ́kọ̀ọ́",
    "nav.student.messages": "Àwọn ìfírọ́ṣẹ́",
    "nav.student.maintenance": "Àtúnṣe",
  "nav.student.dashboard": "Dashboard",
  "nav.student.findAccommodation": "Find accommodation",
  "nav.student.notifications": "Notifications",
  "nav.student.payments": "Payments",
  "nav.student.profile": "Profile",
  "nav.student.refunds": "Refunds",
  "nav.student.saved": "Saved",
  "nav.student.security": "Security",
  "nav.student.settings": "Settings",
  "nav.student.support": "Support",
  "nav.superAdmin.announcements": "Announcements",
"nav.superAdmin.loginEvents": "Login events",
"nav.superAdmin.loginAlerts": "Login alerts",
"nav.superAdmin.fraudDetection": "Fraud detection",
"nav.superAdmin.smsLog": "SMS log",
"nav.superAdmin.analyticsOverview": "Analytics overview",
"nav.superAdmin.feeConfig": "Fee configuration",
"nav.superAdmin.dsar": "DSAR requests",
"nav.superAdmin.verificationOverview": "Verification overview",
"nav.superAdmin.financeOverview": "Finance overview",
"nav.superAdmin.supportOverview": "Support overview",
"nav.superAdmin.verificationEscalations": "Verification escalations",
"nav.superAdmin.supportEscalations": "Support escalations",
"nav.superAdmin.landlordReviews": "Landlord reviews",
"nav.superAdmin.propertyReviews": "Property reviews",
  "nav.superAdmin.auditLogs": "Audit logs",
  "nav.superAdmin.commissions": "Commissions",
  "nav.superAdmin.facilities": "Facilities",
  "nav.superAdmin.finance": "Finance",
  "nav.superAdmin.integrations": "Integrations",
  "nav.superAdmin.locations": "Locations",
  "nav.superAdmin.overview": "Overview",
  "nav.superAdmin.rolesPermissions": "Roles & permissions",
  "nav.superAdmin.security": "Security",
  "nav.superAdmin.staff": "Staff",
  "nav.superAdmin.support": "Support",
  "nav.superAdmin.systemHealth": "System health",
  "nav.superAdmin.testimonials": "Testimonials",
  "nav.superAdmin.universities": "Universities",
  "nav.superAdmin.users": "Users",
  "nav.superAdmin.verifications": "Verifications",
  "nav.supportStaff.conversations": "Conversations",
  "nav.supportStaff.customers": "Customers",
  "nav.supportStaff.escalations": "Escalations",
  "nav.supportStaff.knowledgeBase": "Knowledge base",
  "nav.supportStaff.reports": "Reports",
  "nav.supportStaff.tickets": "Tickets",
  "nav.verificationOfficer.decisionHistory": "Decision history",
  "nav.verificationOfficer.escalations": "Escalations",
  "nav.verificationOfficer.landlords": "Landlords",
  "nav.verificationOfficer.properties": "Properties",
  "nav.verificationOfficer.reviewQueue": "Review queue",
  "nav.verificationOfficer.roomEvidence": "Room evidence",
  "nav.verificationOfficer.studentKyc": "Student KYC",
  "shell.dashboard": "Dashboard",
  "shell.mainNav": "Main navigation",
  "shell.openMenu": "Open menu",
  "shell.profile": "Profile",
  "shell.settings": "Settings",
  "shell.signOut": "Sign out",
  "shell.signingOut": "Signing out…",
  "shell.viewSite": "View site",

  "legal.eyebrow": "Ìlànà òfin",
  "legal.cookies.title": "Ìlànà Cookie",
  "legal.cookies.description": "Bí NetLodge ṣe ń lo cookie àti àwọn ohun èlò tó jọ mọ́.",
  "legal.privacy.title": "Ìlànà Ìkọ́kọ́",
  "legal.privacy.description": "Bí NetLodge ṣe ń kó, ń lo, àti ń dáàbọ̀ àwọn dátà rẹ.",
  "legal.terms.title": "Ìlànà Iṣẹ́",
  "legal.terms.description": "Àwọn ìlànà àti àwọn ọ̀rọ̀ fún ìlò NetLodge.",
  "propertyDetail.floors": "Àwọn òkè",
  "propertyDetail.totalUnits": "Gbogbo àwọn nkeji",
  "propertyDetail.availableUnits": "Wà",
  "propertyDetail.breadcrumb": "Ìtọ́sọ́nà",
  "propertyDetail.home": "Ilé",
  "propertyDetail.eachUnitBookable": "Nkeji kọ̀ọ̀kan ní ìsàlẹ̀ jẹ́ ohun ìṣọ̀kan tì a lè gbé, pẹ̀lú àwọn àwòrán, ohun èlò, àti owó rẹ̀. Tẹ nkeji kan láti wo gbogbo àwọn àwòrán àti àdéhùn ìdásílẹ̀.",
  "propertyDetail.buildingWideFacilities": "Àwọn wọ̀nyí jẹ́ ohun èlò ilé gbogbo tì a ń pín káàkiri gbogbo àwọn nkeji. A ṣàfihàn àwọn ohun èlò inú nkeji lórí ojúewé yálà kọ̀ọ̀kan.",
  "propertyDetail.addressSharedAfterBooking": "Ìpolówó náà ń fi ibi gbogbogbò tí ilé wà hàn. Jẹ́rìí adírẹ́ẹ̀sì pípé àti bí o ṣe lè lọ wo ilé pẹ̀lú onílé kí o tó sanwó.",
  "roomDetail.bookingTerms": "Àdéhùn ìdásílẹ̀",
  "roomDetail.unitCurrently": "Nkeji yìí wà báyìí",
  "roomDetail.furnishing": "Ohun èlò",
  "roomDetail.noPhotos.title": "Kò sí àwọn àwòrán fún nkeji yìí báyìí",
  "roomDetail.noPhotos.desc": "Bẹ́ oní ilé kí ó gbé àwọn àwòrán, tàbí ṣètò ìyẹ̀wò.",
  "roomDetail.capacity": "Agbára",
  "roomDetail.size": "Iwọn",
  "roomDetail.person": "ènìyàn",
  "roomDetail.people": "àwọn ènìyàn",
  "roomDetail.previous": "Ẹ̀yìn",
  "roomDetail.next": "Èyí tó ń bọ̀",
  "error.title": "Nkan ṣẹlẹ̀ tó kò tọ́",
  "error.description": "Àṣìṣe kan ṣẹlẹ̀. Jọ̀wọ́ gbiyànjú lẹ́ẹ̀kansi.",
  "error.retry": "Gbiyànjú lẹ́ẹ̀kansi",
  "hero.search.ariaLabel": "Wá ibùgbé",
  "hero.search.placeholder": "Orúkọ ilé, agbègbè, tàbí ọ̀rọ̀-ọ̀ṣùwọ̀n",
  "hero.search.budget": "Owó ìpín",

  "hero.search.advancedFilters": "Àwọn ìyàn tó wúlò",
  "hero.search.searchButton": "Wáwá",

  "hero.servingArea": "A ń ṣiṣẹ́ UNILAG, Akoka, Yaba, Bariga àti Somolu",

  "universityDetail.neighbourhoods.title": "Àwọn agbègbè tí àwọn akẹ́kọ̀ọ́ ń gbé nítòsí {shortName}",
  "universityDetail.properties.title": "Àwọn ibùgbé nítòsí {shortName}",
  "universityDetail.properties.empty.desc": "A ń fi àwọn ilé míì kún un ní àyíká {shortName}. Jọ̀wọ́ tún wò ó lẹ́yìn ìgbà díẹ̀, tàbí forúkọ sílẹ̀ kí a lè fi ìròyìn ránṣẹ́ sí ọ nígbà tí wọ́n bá wà.",

  "roomDetail.bookingFailed": "Ìdásílẹ̀ kùtù",
  "roomDetail.couldNotCreateBooking": "Kò lè ṣẹ̀dá ìdásílẹ̀",
  "roomDetail.signInRealAccount": "Jọ̀wọ́ wọlé pẹ̀lú àkáǹtì òótọ́ láti gbé yálà yìí.",
  "roomDetail.dragToLook": "Di láti yẹ̀ ká",
  "roomDetail.video": "Fídíò",
  "roomDetail.tour360": "Ìyẹ̀wò 360°",
  "propertyDetail.couldNotStartConversation": "Kò lè bẹ̀rẹ̀ ìbáṣọrọ̀",
  "propertyDetail.couldNotUpdateSaved": "Kò lè ṣàtúnṣe àwọn ilé tí a fi pamọ́",
  "propertyDetail.removedFromSaved": "A ti yọ kúrò nínú àwọn tí a fi pamọ́",

};

// ─── Hausa ────────────────────────────────────────────────────────────
const ha: Translations = {
  "nav.search": "Nema",
  "theme.light": "Haske",
  "theme.dark": "Duhu",
  "theme.system": "Tsarin na'ura",
  "theme.ariaLabel": "Jigon nuni: {mode}. Danna don canzawa.",
  "theme.nextMode": "Na gaba: {mode}",
  "language.ariaLabel": "Harshe: {language}. Danna don canzawa.",
  "language.menuLabel": "Zaɓi harshe",
  "nav.universities": "Jami'o'i",
  "nav.properties": "Gidajen zama",
  "nav.howItWorks": "Yadda tsarin yake aiki",
  "nav.safety": "Tsaro",
  "nav.help": "Taimako",
  "nav.signIn": "Shiga",
  "nav.getStarted": "Fara",
  "nav.dashboard": "Dashboard",
  "nav.student.referrals": "Gayyato abokai",
  "nav.signOut": "Fita",
  "nav.viewSite": "Duba shafin",
  "nav.goToDashboard": "Tafi dashboard",
  "nav.signedInAs": "An shiga da asusun",
  "nav.settings": "Saituna",
  "nav.signingOut": "Ana fita…",
  "nav.openMenu": "Bude menu",
  "nav.closeMenu": "Rufe menu",
  "nav.navigationMenu": "Jerin hanyoyin kewaya shafi",
  "nav.primaryNav": "Babban menu",
  "footer.discover": "Bincika",
  "footer.trustSafety": "Amincewa da tsaro",
  "footer.forLandlords": "Don masu gida",
  "footer.support": "Taimako",
  "footer.searchAccommodation": "Nemo masauki",
  "footer.verification": "Tabbatarwa da tantancewa",
  "footer.bookingSafety": "Tsaron yin ajiyar masauki",
  "footer.reportListing": "Kai rahoton tallan gida",
  "footer.privacyPolicy": "Manufar sirri",
  "footer.listAProperty": "Sanya gidanka a shafin",
  "footer.landlordGuide": "Jagorar mai gida",
  "footer.termsOfService": "Sharuɗɗan amfani da sabis",
  "footer.helpCentre": "Cibiyar taimako",
  "footer.contactUs": "Tuntuɓe mu",
  "footer.cookiePolicy": "Manufar kukis",
  "footer.description": "NetLodge kasuwa ce ta masaukin ɗalibai kusa da jami'o'in Najeriya — kwatanta dakuna, ba gine-gine kawai ba.",
  "footer.copyright": "An gina shi don daliban Najeriya.",
  "footer.verificationNote": "Ana iya gabatar da takardun mai gida domin dubawa. Duba matsayin tantancewa da aka nuna a kowane listing, kuma ka duba ɗakin kafin biya.",
  "hero.titlePrefix": "Nemo",
  "hero.titleHighlight": "masaukin ɗalibai",
  "hero.titleSuffix": "a Najeriya.",
  "hero.findYourKind": "Nemo masaukin da ya dace da bukatunka",
  "hero.popularUniversities": "Jami'o'i masu shahara",
  "hero.howItWorks": "Yadda ake aiki",
  "hero.browseAll": "Bincika duka",
  "hero.viewAll": "Duba duka",
  "hero.title": "Nemo gidan dalibi da aka tabbatar a Najeriya.",
  "hero.subtitle": "NetLodge dandali ne da ke taimaka wa ɗalibai samun masauki a kusa da jami'o'in Najeriya. Ka duba kowane ɗaki daban, ka binciki kayan cikinsa, sannan ka yi ajiyar ainihin ɗakin da za ka zauna a ciki.",
  "hero.browse": "Bincika masauki",
  "hero.listProperty": "Sanya gidanka a shafin",
  "hero.stats.verifiedProperties": "Gidajen da aka wallafa",
  "hero.stats.availableRooms": "Dakunan da suke akwai",
  "hero.stats.universities": "Jami'o'i",
  "home.whereWeAre.eyebrow": "Inda za ka same mu",
  "home.whereWeAre.title": "Jami'o'in da muke yi wa hidima",
  "home.whereWeAre.viewAll": "Dukkan jami'o'i",
  "home.whereWeAre.verified": "An tabbatar",
  "home.whereWeAre.pending": "Ana tabbatarwa",
  "home.whereWeAre.listings": "jerin gidaje da aka tantance",
  "home.categories.eyebrow": "Bincika bisa nau'in ɗaki",
  "home.categories.title": "Zaɓi masaukin da ya dace da rayuwarka",
  "home.categories.subtitle": "Daga self-contain zuwa ɗakunan da mutane ke rabawa, kowane zaɓi masauki ne na gaske da za ka iya dubawa da yin ajiyarsa.",
  "home.categories.selfContain": "Self-contain",
  "home.categories.singleRoom": "Ɗaki na mutum ɗaya",
  "home.categories.sharedRoom": "Ɗakin da ake rabawa",
  "home.categories.bedSpace": "Wurin kwanciya",
  "home.categories.apartment": "Apartment",
  "home.categories.studio": "Studio",
  "home.benefits.eyebrow": "Me ya sa za ka zaɓi NetLodge",
  "home.benefits.title": "An tsara shi domin masaukin ɗalibai",
  "home.benefits.subtitle": "Kwatanta bayanan ɗaki da samuwarsa, duba bayanan listing, sannan ka biya ta checkout da backend ya tabbatar.",
  "home.benefits.verifiedListing.title": "Duban takardun mai gida",
  "home.benefits.verifiedListing.desc": "Masu gida na iya gabatar da ID na gwamnati da shaidar mallakar kadara domin dubawa. Duba matsayin tantancewar kowace kadara kuma shirya ziyara kafin biya.",
  "home.benefits.bookActualRoom.title": "Yi ajiyar ainihin ɗakin da ka zaɓa",
  "home.benefits.bookActualRoom.desc": "Muna ɗaukar kowane ɗakin haya—ciki har da self-contain da apartment—a matsayin masauki mai zaman kansa da za a iya yin ajiyarsa. Ka duba ɗakin kansa, ba ginin kawai ba.",
  "home.benefits.holdBeforePay.title": "Riƙe ɗaki na ɗan lokaci kafin ka biya",
  "home.benefits.holdBeforePay.desc": "Za ka iya riƙe ɗaki na ɗan lokaci yayin da kake shirin biyan kuɗi. Tsarin NetLodge ne ke kula da wannan riƙewa domin kada mutane biyu su yi ajiyar ɗaki guda.",
  "home.benefits.transparentPricing.title": "Farashi a bayyane",
  "home.benefits.transparentPricing.desc": "Ka ga kuɗin haya, kuɗin sabis, kuɗin ajiya na tsaro da kuɗin dandali tun farko. Babu kuɗin wakili na ɓoye ko ƙarin kuɗin da ba ka zata ba.",
  "home.faqs.eyebrow": "Tambayoyin da ake yawan yi",
  "home.faqs.title": "Amsoshin tambayoyin da ake yawan yi",
  "home.faqs.subtitle": "Duk abin da dalibai da masu gida ke tambaya kafin su booking ko listing.",
  "home.faqs.q1": "Ta yaya zan tabbatar cewa gidan da aka tallata na gaske ne?",
  "home.faqs.a1": "Masu gida na iya gabatar da ID na gwamnati da shaidar mallaka domin duba asusu. Kowace kadara tana da nata matsayin tantancewa. Duba takardu ba ya maye gurbin duba ɗaki da kayan cikinsa da kanka.",
  "home.faqs.q2": "Ɗaki nake yin ajiyarsa ko kuma ginin gaba ɗaya?",
  "home.faqs.a2": "Kana yin booking na wani daki na musamman — wanda zai iya zama self-contain, daki guda, wurin kwana, ko apartment gaba ɗaya. Kowane daki yana da ID nasa, hotuna, kayan aiki, fara, da samunwa.",
  "home.faqs.q3": "Yaya tsarin biyan kuɗi yake aiki?",
  "home.faqs.a3": "Da zarar ka fara booking, zaka sami rike na ɗan lokaci da hanyar biya ta Paystack. Ana tabbatar da booking ka ne kawai bayan backend ta tabbatar da biya. Ba mu taɓa furta cewa biya ta yi nasara daga birausa ba.",
  "home.faqs.q4": "Zan iya ƙara dakuna da yawa a cikin kadara ɗaya?",
  "home.faqs.a4": "Za ka iya ƙara dakuna ko apartments ɗaya bayan ɗaya a kowace kadara. Kowane unit yana da suna, nau'i, ƙarfin mutane, haya da kuɗaɗe. Ba a samar da bulk creation a yanzu ba.",
  "home.faqs.q5": "Wanne jami'o'i ne ake tallafawa?",
  "home.faqs.a5": "Mun fara da UNILAG, Akoka, Yaba, Bariga da Somolu. Ana ƙara wasu jami'o'i — zaka iya neman jami'ar ka ta hanyar fom ɗin tuntuɓar.",
  "home.faqs.q6": "Zan iya listing gida da nake kula da shi don wani?",
  "home.faqs.a6": "Eh, idan mai gida ya ba ka izini. Mai gidan zai iya naɗa ka a matsayin Agent kuma ya zaɓi ayyukan da za ka gudanar. Agent zai iya kula da ayyukan kadarar da aka ba shi, amma ba zai canza mallaka ba, ko kula da kuɗin mai gida ko refunds, ko amince da tabbatarwa.",
  "home.trust.eyebrow": "Amincewa da tsaro",
  "home.trust.title": "Duban takardun mai gida",
  "home.trust.subtitle": "Muna duba ID na gwamnati da takardun mallakar mai gida idan ya gabatar da su. Wannan ba ya tabbatar da yanayin kadarar ko maye gurbin ziyartar ta da kanka.",
  "home.trust.step1.title": "Tabbatar da asali",
  "home.trust.step1.desc": "Masu gida suna gabatar da ID na gwamnati (NIN, lasisin tuki, ko fasport na duniya).",
  "home.trust.step2.title": "Duban shaidar mallakar kadara",
  "home.trust.step2.desc": "Mai gida yana gabatar da shaidar mallaka kamar Certificate of Occupancy, deed ko survey plan.",
  "home.featuredProperty.view": "Duba",
  "home.featured.eyebrow": "Gidajen da aka tallata",
  "home.featured.title": "Wuraren tallata na musamman",
  "home.featured.description": "Ana nuna gidajen da aka tantance a nan a matsayin tallace-tallace yayin da lokacin tallan yake aiki.",
  "home.featured.viewAll": "Dukkan gidaje",
  "home.featured.emptyState": "Wuraren tallata na musamman za su bayyana nan idan akwai su.",
  "home.featured.sponsored": "Tallata",
  "home.featured.placement": "Wurin tallata na musamman",
  "home.fresh.eyebrow": "Sababi akan NetLodge",
  "home.fresh.title": "Dakuna da aka ƙara kwanan nan",
  "home.fresh.description": "Duba sabbin listings da aka wallafa.",
  "home.fresh.ariaLabel": "Gidajen da aka ƙara kwanan nan",
  "home.studentBenefits.eyebrow": "Don dalibai",
  "home.studentBenefits.title": "Me ya sa dalibai suka zaɓi NetLodge",
  "home.studentBenefits.description": "Kasuwa da aka gina bisa yadda daliban Najeriya ke neman da kuma samun masauki.",
  "home.studentBenefits.builtForCampus.title": "An gina shi don jami'ar ka",
  "home.studentBenefits.builtForCampus.desc": "Zaɓa ta jami'a, unguwa, da nisan tafiya zuwa aji.",
  "home.studentBenefits.safeHolds.title": "Rike mai tsaro",
  "home.studentBenefits.safeHolds.desc": "Rike da server ke kula da shi yana ajiye daki yayin da kake shirya biya.",
  "home.studentBenefits.honestListings.title": "Listings na gaskiya",
  "home.studentBenefits.honestListings.desc": "Duba bayanan ɗaki, samuwarsa da hotuna kafin booking. Ka duba ainihin ɗakin da kayan cikinsa kafin ka biya.",
  "home.studentBenefits.realSupport.title": "Taimako na gaske",
  "home.studentBenefits.realSupport.desc": "Bude tikiti daga dashboard ɗinka kuma mutum zai mayar maka martani.",
  "home.studentBenefits.createAccount": "Ƙirƙiri asusun dalibin ka",
  "home.landlordCta.eyebrow": "Don masu gida",
  "home.landlordCta.title": "Wallafa kadararka. Sarrafa dakunanka.",
  "home.landlordCta.description": "Sarrafa kadarorinka, ƙara units da za a iya yin booking, saita haya da kuɗaɗe ga kowane unit, bibiyi bookings kuma nemi payouts daga dashboard ɗinka.",
  "home.landlordCta.feature1": "Ƙirƙiri draft na kadara, sannan ka ƙara bayanai da hotunanta",
  "home.landlordCta.feature2": "Saita haya da kuɗaɗe ga kowane unit da ake iya yin booking",
  "home.landlordCta.feature3": "Ƙara dakuna da apartments ɗaya bayan ɗaya a kowace kadara",
  "home.landlordCta.feature4": "Bibiyi bookings, ma'amaloli da buƙatun payout",
  "home.landlordCta.startListing": "Fara listing",
  "home.landlordCta.guide": "Jagorar mai gida",
  "home.howItWorksCta.title": "Shin ka shirya don neman gidan dalibin ka?",
  "home.howItWorksCta.description": "Nemo listings da aka wallafa, duba matsayin tantancewar kowace kadara, kwatanta bayanan dakuna da hotuna, sannan ka yi booking ɗin unit ɗin da ka zaɓa.",
  "home.howItWorksCta.browse": "Nemo masauki",
  "home.howItWorksCta.howItWorks": "Yadda ake aiki",
  "home.testimonials.eyebrow": "Daga al'ummar NetLodge",
  "home.testimonials.title": "Abin da dalibai da masu gida ke faɗa",
  "home.testimonials.description": "Labaran da ɗalibai da masu gida masu amfani da NetLodge suka raba.",
  "search.eyebrow": "Bincika masauki",
  "search.title": "Nemo masaukin da ya dace da bukatunka",
  "search.description": "Zaɓi jami'a, unguwa, iyakar kasafin kuɗi, nau'in ɗaki da kayan more rayuwa domin nemo masaukin da ya dace da kai.",
  "search.placeholder": "Sunan gida, unguwa, ko kalma",
  "search.sortBy": "Jera bisa",
  "search.sortRelevance": "Wanda ya fi dacewa da nema",
  "search.sortPriceAsc": "Farashi: daga mafi arha zuwa mafi tsada",
  "search.sortPriceDesc": "Farashi: daga mafi tsada zuwa mafi arha",
  "search.sortNewest": "Sababi",
  "search.university": "Jami'a",
  "search.anyUniversity": "Duk jami'o'i",
  "search.neighbourhood": "Unguwa",
  "search.anyNeighbourhood": "Duk unguwanni",
  "search.annualRent": "Kuɗin haya na shekara (NGN)",
  "search.min": "Ƙasa",
  "search.max": "Sama",
  "search.unitType": "Nau'in daki",
  "search.facilities": "Kayan more rayuwa",
  "search.resetAll": "Share duk zaɓuɓɓuka",
  "search.filters": "Zaɓuɓɓuka",
  "search.activeCount": "Zaɓuɓɓuka {n} suna aiki",
  "search.searching": "Ana nema…",
  "search.resultsCount": "An samu masauki {n}",
  "search.pagination": "Shafukan sakamakon bincike",
  "search.filterByUniversity": "Tace ta jami'a",
  "search.filterByNeighbourhood": "Tace ta unguwa",
  "search.minAnnualRent": "Mafi ƙarancin kuɗin haya na shekara",
  "search.maxAnnualRent": "Mafi yawan kuɗin haya na shekara",
  "search.searchProperties": "Nemi gidaje",
  "search.sortProperties": "Tsara gidaje",
  "search.unavailable.title": "Bincike baya samuwa a yanzu",
  "search.unavailable.description": "Da fatan za a sake gwadawa nan ba da jimawa ba.",
  "search.retry": "Sake gwadawa",
  "search.previousResults": "Ana nuna sakamakon baya saboda sabon binciken bai yi nasara ba.",
  "search.resultSingular": "An samu masauki {n}",
  "search.clearFilters": "Share matatun nema",
  "search.listView": "Jeri",
  "search.mapView": "Taswira",
  "search.noMatches.title": "Ba a sami masaukin da ya dace da zaɓuɓɓukanka ba",
  "search.noMatches.description": "Gwada sauya iyakar kasafin kuɗinka, faɗaɗa yankin nema, ko zaɓi wani nau'in ɗaki.",
  "properties.eyebrow": "Jerin gidaje",
  "properties.title": "Nemo kadarorin da aka wallafa",
  "properties.description": "Nemo listings na masauki da aka wallafa. Kwatanta bayanan ɗaki, samuwa, wuri da farashi. Duba matsayin tantancewar kowace kadara kuma tabbatar da ainihin ɗaki da lokacin ziyara tare da mai gida kafin biya.",
  "properties.placeholder": "Nema ta suna, unguwa, ko kalma…",
  "properties.allUniversities": "Dukkan jami'o'i",
  "properties.error.title": "Ba za a iya loda gidaje ba",
  "properties.error.description": "Da fatan ka sabunta shafin ko sake gwadawa nan ba da jimawa ba.",
  "properties.loading": "Ana loda masaukai",
  "properties.updating": "Ana sabunta sakamako…",
  "properties.previousResults": "Ana nuna sakamakon da ya yi nasara a baya saboda sabon buƙatar bai yi nasara ba.",
  "properties.retry": "Sake gwadawa",
  "properties.empty.title": "Ba a samu wani gida ba",
  "properties.empty.description": "Gwada daidaita neman ka ko sake dubawa yayin da masu gida ke saka sababbin gidaje.",
  "properties.showing": "Ana nuna {x} daga cikin {y} gidaje",
  "properties.previous": "Da gab",
  "properties.next": "Na gaba",
  "properties.pageOf": "Shafi {x} na {y}",
  "properties.landlordCta.prefix": "Shin mai gida ne kana da dakuna don saka?",
  "properties.landlordCta.action": "Saka dukiyar ka",
  "propertyDetail.notFound.title": "Ba a sami wannan gidan ba",
  "propertyDetail.loading": "Ana loda bayanan masauki",
  "propertyDetail.viewImage": "Duba hoto {x} cikin {y}",
  "propertyDetail.unitImage": "Ɗaki {x}",
  "roomDetail.loading": "Ana loda bayanan ɗaki",
  "roomDetail.videoAlt": "Ɗaki {x} — bidiyo",
  "roomDetail.panoramaAlt": "Ɗaki {x} — kallon 360°",
  "roomDetail.photoAlt": "Hoton ɗaki {x}, na {y}",
  "roomDetail.expandPhoto": "Faɗaɗa hoto {x} cikin {y}",
  "roomDetail.viewMedia": "Duba {x} {y}",
  "roomDetail.fullScreenPreview": "Duban hoton masauki a cikakken allo",
  "propertyDetail.notFound.description": "Mai yiwuwa an cire wannan gidan daga jerin jama'a ko kuma ba ya samuwa don haya a yanzu.",
  "propertyDetail.aboutProperty": "Game da wannan gida",
  "propertyDetail.facilities": "Kayan more rayuwar gidan",
  "propertyDetail.floorsAndRooms": "Benaye da dakuna",
  "propertyDetail.location": "Inda yake",
  "propertyDetail.reviews": "Ra'ayoyin masu amfani",
  "propertyDetail.availableRooms": "Dakunan da suke akwai",
  "propertyDetail.fromPrice": "Daga",
  "propertyDetail.viewRooms": "Duba dakuna",
  "propertyDetail.viewRoom": "Duba daki",
  "propertyDetail.browseRooms": "Dubba dakuna",
  "propertyDetail.noRooms.title": "Babu ɗakin da yake akwai a yanzu",
  "propertyDetail.noRooms.description": "An riga an yi ajiyar dukkan dakunan wannan gida ko an riƙe su na ɗan lokaci. Ka sake dubawa nan gaba kaɗan.",
  "propertyDetail.similarProperties": "Wasu gidaje masu kama da wannan",
  "propertyDetail.save": "Ajiye",
  "propertyDetail.saved": "An ajiye",
  "propertyDetail.verified": "An tantance kuma an tabbatar",
  "propertyDetail.pending": "Ana kan tantancewa",
  "propertyDetail.priceFrom": "Fara daga",
  "propertyDetail.listingsCount": "{n} listings",
  "propertyDetail.contactLandlord": "Tuntuɓi mai gida",
  "propertyDetail.viewProperty": "Duba gida",
  "roomDetail.notFound.title": "Ba a samu daki ba",
  "roomDetail.notFound.description": "Wannan dakin ana iya cewa an cire shi ko ba ya cikin jerin jama'a.",
  "roomDetail.aboutRoom": "Game da wannan ɗaki",
  "roomDetail.facilities": "Kayan aiki",
  "roomDetail.pricingBreakdown": "Cikakken bayani kan kuɗaɗe",
  "roomDetail.baseRent": "Asalin kuɗin haya",
  "roomDetail.serviceFee": "Kudin sabis",
  "roomDetail.cautionDeposit": "Kuɗin ajiya na tsaro",
  "roomDetail.additionalCharges": "Ƙarin kuɗaɗe",
  "roomDetail.total": "Jimilla",
  "roomDetail.rentalPeriod": "Tsawon lokacin haya",
  "roomDetail.checkInDate": "Ranar shiga",
  "roomDetail.selectCheckIn": "Zaɓi ranar shiga",
  "roomDetail.acceptTerms": "Na amince da sharuɗɗan booking kuma na fahimci cewa za a riƙe ɗakin na ɗan lokaci yayin jiran biya, har zuwa lokacin ƙarewar da aka nuna.",
  "roomDetail.placeHold": "Riƙe ɗakin sannan ka ci gaba",
  "roomDetail.confirmHold": "Tabbatar da riƙe ɗakin",
  "roomDetail.holdPlaced.title": "An riƙe maka ɗakin",
  "roomDetail.holdPlaced.description": "An riƙe maka ɗakin na ɗan lokaci. Kammala biya kafin riƙon ya ƙare domin tabbatar da booking.",
  "roomDetail.signUpToBook": "Dalibai kaɗai ne za su iya yin ajiyar masauki",
  "roomDetail.pricingUnavailable": "Ba a samu bayanin farashi ba a yanzu",
  "roomDetail.gallery": "Hotuna",
  "roomDetail.roomType": "Nau'in daki",
  "roomDetail.status": "Matsayi",
  "roomDetail.available": "Yana nan a buɗe",
  "roomDetail.booked": "An booking",
  "roomDetail.held": "An rike",
  "roomDetail.landlord": "Mai gida",
  "roomDetail.viewProperty": "Duba gida",
  "roomDetail.bedrooms": "Dakuna",
  "roomDetail.bathrooms": "Dakin wanka",
  "roomDetail.area": "Wuri",
  "roomDetail.backToProperty": "Koma ga gida",
  "universities.eyebrow": "Zaɓa ta jami'a",
  "universities.title": "Jami'o'i akan NetLodge",
  "universities.description": "Nemo masaukin ɗalibai kusa da manyan jami'o'in Najeriya. Danna jami'a domin ganin unguwannin kusa da listings da aka wallafa.",
  "universities.error": "Ba za a iya loda jami'o'i ba. Da fatan sake gwadawa daga baya.",
  "universities.empty": "Babu jami'o'i da aka jera a yanzu. sake dubawa baya kaɗan.",
  "universities.listingsCount": "{n} listings",
  "universities.comingSoon.eyebrow": "Zo baya kaɗan",
  "universities.comingSoon.title": "Karawa jami'o'i kowane lokaci",
  "universities.comingSoon.description": "NetLodge ya fara da UNILAG da yankunan da ke kewaye. Wadannan jami'o'i suna gaba a tsarinmu — nemi naka ta hanyar fom ɗin tuntuɓar.",
  "universities.comingSoon.soon": "ba daɗe ba",
  "universities.requestCampus.prefix": "Ba ka ga jami'ar ka ba?",
  "universities.requestCampus.action": "Nemi ta",
  "universities.requestCampus.suffix": "— muna fifita jami'o'i masu yawan buƙatun.",
  "universityDetail.listingsCount": "{n} listings",
  "universityDetail.neighbourhoods.eyebrow": "Unguwanni masu shahara",
  "universityDetail.neighbourhoods.description": "Kowane unguwa tana da yanayinta, fararta, da nisan tafiya zuwa jami'a.",
  "universityDetail.neighbourhoods.empty": "Babu unguwanni da aka jera.",
  "universityDetail.neighbourhoods.priceVaries": "Fara ta bambanta",
  "universityDetail.neighbourhoods.typicalPerYear": "/shekara ta yau da kullun",
  "universityDetail.properties.eyebrow": "Listings da aka wallafa",
  "universityDetail.properties.viewAll": "Duba duka",
  "universityDetail.properties.empty.title": "Babu listings da aka wallafa tukuna",
  "universityDetail.properties.empty.action": "Faɗa mana",
  "universityDetail.related.eyebrow": "Binciko",
  "universityDetail.related.title": "Wasu jami'o'i",
  "howItWorks.eyebrow": "Yadda ake aiki",
  "howItWorks.title": "Daga nema zuwa shiga, cikin matakai biyar",
  "howItWorks.description": "NetLodge yana sauƙaƙa nemo, kwatantawa da yin booking na masaukin ɗalibai — ga ɗalibai da masu gida.",
  "howItWorks.students.eyebrow": "Don dalibai",
  "howItWorks.students.title": "Nemo kuma book dakinka",
  "howItWorks.students.description": "Kana yin booking na dakin da kansa, ba gini kawai. Kowane daki yana da hotunansa, kayan aikin sa, da fararsa.",
  "howItWorks.students.search.title": "Nema",
  "howItWorks.students.search.desc": "Zaɓa ta jami'a, unguwa, kasafin kuɗi, nau'in daki, da kayan aiki.",
  "howItWorks.students.inspect.title": "Duba dakin",
  "howItWorks.students.inspect.desc": "Kowane daki yana da hotunansa, kayan aikin sa, da sharuɗɗan booking — ba gini kawai.",
  "howItWorks.students.hold.title": "Rike masauki",
  "howItWorks.students.hold.desc": "Riƙon wucin gadi da server ke sarrafawa yana ajiye ɗakin da ka zaɓa yayin da kake shirya biya. Duba booking ɗinka don lokacin ƙarewa.",
  "howItWorks.students.pay.title": "Biya cikin tsaro",
  "howItWorks.students.pay.desc": "Biya ta Paystack. Ana tabbatar da booking ka ne kawai bayan backend ta tabbatar da biya.",
  "howItWorks.students.moveIn.title": "Shiga cikin gida",
  "howItWorks.students.moveIn.desc": "Bayan an tabbatar da biya, yi amfani da bayanan booking ɗinka da saƙonnin NetLodge domin tsara shigar gida tare da mai gida.",
  "howItWorks.students.startSearch": "Fara neman ka",
  "howItWorks.landlords.eyebrow": "Don masu gida",
  "howItWorks.landlords.title": "Listing, tsara, kuma samu kuɗi",
  "howItWorks.landlords.description": "Sarrafa kadarorinka, ƙara units da za a iya yin booking, saita farashinsu, bibiyi bookings kuma nemi payout daga dashboard ɗaya.",
  "howItWorks.landlords.verified.title": "Tabbatar da asusun mai gidanka",
  "howItWorks.landlords.verified.desc": "Gabatar da ID na gwamnati da shaidar mallakar kadara domin duba asusun mai gida. Kowace kadara tana da nata matsayin tantancewa; duba shi kafin booking.",
  "howItWorks.landlords.listProperty.title": "Saka dukiyar ka",
  "howItWorks.landlords.listProperty.desc": "Ƙirƙiri draft na kadara, sannan ka ƙara wurinta, bayaninta, kayan aiki da hotuna kafin ka aika don tabbatarwa.",
  "howItWorks.landlords.organiseRooms.title": "Tsara dakuna",
  "howItWorks.landlords.organiseRooms.desc": "Ƙirƙiri kowane ɗaki ko apartment da za a iya yin booking, sannan ka saita sunansa, nau'insa, ƙarfin mutane, haya da kuɗaɗen da suka dace.",
  "howItWorks.landlords.assignStaff.title": "Naɗa ma'aikata",
  "howItWorks.landlords.assignStaff.desc": "Naɗa Agents ga kadarori kuma zaɓi ayyukan da za su iya yi. Iyakokin damar su za su bi izinin da ka ba su.",
  "howItWorks.landlords.getPaid.title": "Sami kuɗi",
  "howItWorks.landlords.getPaid.desc": "Gabatar da buƙatar payout daga ma'aunin kuɗin da ke akwai. Sashen kuɗi na duba buƙatun kafin a tura kuɗi.",
  "howItWorks.landlords.startListing": "Fara listing",
  "howItWorks.booking.eyebrow": "Tsaron booking da biya",
  "howItWorks.booking.title": "Me ya sa backend — ba birausa — ke yanke hukunci.",
  "howItWorks.booking.description": "Tsari na booking mai amintacce yana da matakai takwas. Frontend yana nuna kowanne mataki, amma backend kawai zai iya canzawa tsakanin su. Ga abin da ke faruwa a baya lokacin da kake book daki.",
  "howItWorks.booking.step1": "Dubawa na samun daki (server-side, atomic)",
  "howItWorks.booking.step2": "Rike na ɗan lokaci tare da ƙarewa (server-controlled)",
  "howItWorks.booking.step3": "Ƙirƙirar booking (server-issued reference)",
  "howItWorks.booking.step4": "Fara biya (Paystack link)",
  "howItWorks.booking.step5": "Tabbatar da biya mai aminci (Paystack webhook → backend)",
  "howItWorks.booking.step6": "Tabbatar da booking (server yana canza matsayi)",
  "howItWorks.booking.step7": "Reconciliation na biya (kuɗi, refunds, ledger)",
  "howItWorks.booking.step8": "Tabbatar da refunds da payouts (server-settled)",
  "howItWorks.booking.disclaimer": "Frontend na iya nuna biya a matsayin \"an fara\" amma ba zai taɓa nuna shi a matsayin \"mai nasara\" ba tare da tabbatarwa daga backend ba.",
  "safety.eyebrow": "Amincewa da tsaro",
  "safety.title": "Yadda NetLodge ke kare dalibai",
  "safety.description": "Masu gida na iya gabatar da takardun shaida da mallakar kadara domin dubawa. Kowace kadara tana da nata matsayin tantancewa, kuma listing yana nuna matsayinta na yanzu. Wannan duba takardu ba ziyarar dubawa a wurin ba ce. Backend ɗinmu yana tabbatar da biya bayan tantancewar Paystack.",
  "safety.landlordVerification.eyebrow": "Tabbatar da mai gida",
  "safety.landlordVerification.title": "Duban takardun mai gida",
  "safety.landlordVerification.description": "Wannan dubawa tana binciken takardun shaida da mallaka da aka gabatar. Ba ta tabbatar da yanayin kadara ko maye gurbin ziyara da kanka.",
  "safety.verification.identity.title": "Tabbatar da asali",
  "safety.verification.identity.desc": "ID na gwamnati — NIN, lasisin tuki, ko fasport na duniya.",
  "safety.verification.ownership.title": "Shaidar mallakar kadara",
  "safety.verification.ownership.desc": "Certificate of Occupancy, deed ko survey plan.",
  "safety.bookingSafety.eyebrow": "Tsaron booking",
  "safety.bookingSafety.title": "Kariyar biya, daga farko zuwa ƙarshe",
  "safety.bookingSafety.description": "Paystack ne ke sarrafa biya, backend ɗinmu yana tabbatar da kowace biya kafin a tabbatar da booking. Ana kula da payout na masu gida daban bayan booking da binciken kuɗi.",
  "safety.bookingSafety.fundsHeld": "Riƙon wucin gadi da server ke sarrafawa yana ajiye ɗakin da ka zaɓa yayin da kake kammala biya.",
  "safety.bookingSafety.backendVerifies": "Backend tana tabbatar da kowane biya ta hanyar Paystack webhook",
  "safety.bookingSafety.cautionTracked": "Ana bin diddigin kudin tsaro wanda ake mayarwa daban",
  "safety.bookingSafety.payoutsAfterConfirm": "Ana duba buƙatun payout bayan an tabbatar da booking kuma an daidaita bayanan kuɗi.",
  "safety.bookingSafety.refundsProcessed": "Ana duba buƙatun refund da suka cancanta kafin mai sarrafa biya ya aiwatar da su.",
  "safety.bookingSafety.auditTrail": "Cikakken tarihin audit na kowane ma'amala",
  "safety.tips.eyebrow": "Kasance cikin wayi",
  "safety.tips.title": "Shawarwarin tsaro don dalibai",
  "safety.tips.description": "Ko da tare da tabbatarwa, binciken gabaɗaya na kare ka ƙari.",
  "safety.tips.tip1": "Kullum duba dakin kafin ka biya — ba gini kawai.",
  "safety.tips.tip2": "Kar ka biya ta wajen NetLodge. Biya a wajen platform tana rasa kariyon mu.",
  "safety.tips.tip3": "Yi amfani da tsarin saƙon da ke app don rubuta duk wata yarjejeniya.",
  "safety.tips.tip4": "Ɗauki hotunan daki a ranar shiga ka kuma ka raba su da mai gidinga.",
  "safety.tips.tip5": "Ba da rahoton kowane listing da ke neman biya a wajen platform nan da nan.",
  "safety.report.eyebrow": "Bayar da rahoton listing",
  "safety.report.title": "Ga wani abu ba daidai ba?",
  "safety.report.description": "Idan listing na neman biyan kuɗi a wajen NetLodge, ya ɓata bayanin ɗaki ko yana da halin zargi, kai rahoto ta fom ɗin tuntuɓarmu. Tawagarmu za ta duba rahoton kuma ta bi diddigi idan ya dace.",
  "safety.report.action": "Bayar da rahoton listing",
  "safety.refund.title": "Manufar refund (taƙaitaccen)",
  "safety.refund.description": "Ana iya soke booking ne kawai idan matsayinsa da ƙa'idodin da suka dace sun yarda. Soke booking ba ya mayar da kuɗin nasarar biya kai tsaye. Gabatar da buƙatar refund da ta cancanta domin dubawa; ana tura refund da aka amince da shi zuwa asusun da aka tabbatar da aka bayar don wannan buƙatar. Lokaci ya danganta da mai sarrafa biya da bankin da zai karɓa. Ana kula da caution deposit bisa yarjejeniyar haya, tare da cire kuɗin lalacewa da aka rubuta. Duba {terms} don cikakken bayani.",
  "safety.refund.viewTerms": "sharuɗɗan sabis",
  "help.eyebrow": "Cibiyar taimako",
  "help.title": "Ta yaya za mu taimake ka?",
  "help.description": "Zaɓa ta sashe, nemi FAQs mu, ko tuntuɓi tawagar mu. Yawancin tambayoyin an amsa su a ƙasa.",
  "help.searchPlaceholder": "Nemi labaran taimako…",
  "help.searchLabel": "Nemi labaran taimako",
  "help.categories.eyebrow": "Zaɓa ta sashe",
  "help.categories.title": "Mashahuran batutuwa",
  "help.categories.findingAccommodation.title": "Neman masauki",
  "help.categories.findingAccommodation.desc": "Nema, filters, da gidajen da aka adana.",
  "help.categories.bookings.title": "Bookings",
  "help.categories.bookings.desc": "Rike, tabbatarwa, soke.",
  "help.categories.payments.title": "Biya da refunds",
  "help.categories.payments.desc": "Paystack, refunds, kudin tsaro.",
  "help.categories.verification.title": "Tabbatarwa da tsaro",
  "help.categories.verification.desc": "Yadda muke tabbatarwa, yadda za ka kasance cikin tsaro.",
  "help.categories.listing.title": "Listing gida",
  "help.categories.listing.desc": "Saita kadara, dakuna da farashi.",
  "help.categories.account.title": "Asusu da bayanin martaba",
  "help.categories.account.desc": "Bayanin martaba, tsaro, ayyuka.",
  "help.faqs.eyebrow": "Tambayoyin da ake yawan yi",
  "help.faqs.title": "Duba dukkan FAQs",
  "help.faqs.finding.q1": "Ta yaya zan nemi masauki kusa da jami'ata ta?",
  "help.faqs.finding.a1": "Yi amfani da neman shafi na farko ko shafin /search. Zaɓa ta jami'a, unguwa, kasafin kuɗi, nau'in daki, da kayan aiki. Sakamako yana aiki da URL don ka iya adana ko raba neman.",
  "help.faqs.finding.q2": "Zan iya adana gidaje don dubawa daga baya?",
  "help.faqs.finding.a2": "Ee. Shiga a matsayin dalibi, buɗe kowane gida, ka kuma danna alamar zuciya. Adana gidaje suna fitowa a /student/favourites.",
  "help.faqs.finding.q3": "Hotunan na dakin da kansa ne?",
  "help.faqs.finding.a3": "Idan zai yiwu, ee. Idan hoton mai wakiltar ne maimakon dakin, ana bayyana hakan a bayyane a shafin daki.",
  "help.faqs.bookings.q1": "Me ne rike na ɗan lokaci?",
  "help.faqs.bookings.a1": "Riƙon wucin gadi da server ke sarrafawa yana ajiye ɗakin da ka zaɓa yayin da kake shirya biya. Ana nuna lokacin ƙarewar riƙon a booking ɗinka; kammala biya kafin ya ƙare.",
  "help.faqs.bookings.q2": "Lokacin da ake tabbatar da booking ta?",
  "help.faqs.bookings.a2": "Ana tabbatar da booking ka bayan backend mu ta tabbatar da biya daga Paystack. Frontend na iya nuna 'an fara biya' amma ba zai taɓa nuna 'mai nasara' ba tare da tabbatarwa daga backend ba.",
  "help.faqs.bookings.q3": "Zan iya soke booking?",
  "help.faqs.bookings.a3": "Soke booking ba ya mayar da kuɗin nasarar biya kai tsaye. Cancantar refund ta danganta da matsayin booking da sharuɗɗan da suka dace. Gabatar da buƙatar refund don biyan da ya cancanta; za a duba ta kafin aiwatarwa.",
  "help.faqs.payments.q1": "Ta yaya zan biya?",
  "help.faqs.payments.a1": "Dukkan biya suna wucewa ta Paystack. Bayan ka fara booking zaka ga link na Paystack a dashboard ɗinka. Ba mu karɓi biya a wajen platform ba.",
  "help.faqs.payments.q2": "Lokacin da ake mayar da kudin tsaro na?",
  "help.faqs.payments.a2": "Ana kula da caution deposit bisa yarjejeniyar hayarka, tare da duk wani cire kuɗin lalacewa da aka rubuta. Idan refund ya dace, gabatar da buƙatar refund. Inda za a tura shi da lokacin zai danganta da bayanan da aka tabbatar, mai sarrafa biya da bankin da zai karɓa.",
  "help.faqs.payments.q3": "Me idan biya ta gaza?",
  "help.faqs.payments.a3": "Idan ƙoƙarin biya ya gaza ko yana kan aiki, duba matsayinsa kafin ka sake gwadawa. Kada ka fara wata biya yayin da ta farko ke jiran amsa. Idan an cire kuɗi daga asusunka amma ba a tabbatar da booking ba, tuntuɓi support da payment reference ɗinka.",
  "help.faqs.listing.q1": "Lokacin da tabbatarwa ke ɗauka?",
  "help.faqs.listing.a1": "Lokacin dubawa yana bambanta bisa takardun da aka gabatar da ƙarin bayani da ake buƙata. Za mu sanar da kai idan an gama dubawa ko ana buƙatar ƙarin bayani.",
  "help.faqs.listing.q2": "Ta yaya zan ƙara dakuna a cikin kadara?",
  "help.faqs.listing.a2": "Buɗe kadarar sannan ka ƙara kowane ɗaki ko apartment daga sashen Units. Kowane unit yana da suna, nau'i, ƙarfin mutane, haya da kuɗaɗen da suka dace.",
  "help.faqs.listing.q3": "Zan iya naɗa Agent?",
  "help.faqs.listing.a3": "Eh. Buɗe Staff a cikin Landlord workspace, naɗa Agent ga kadara, sannan ka zaɓi izinin aikin. Agent zai iya amfani da damar da ka ba shi kawai.",
  "help.contactCta.title": "Har yanzu kana buƙatar taimako?",
  "help.contactCta.description": "Tawagar taimakon mu tana amsawa cikin kwana na aiki ɗaya.",
  "help.contactCta.action": "Tuntuɓi taimako",
  "contact.eyebrow": "Tuntuɓe mu",
  "contact.title": "Tuntuɓe mu",
  "contact.description": "Tambayoyi, buƙatun haɗin gwiwa, rahotannin tsaro — muna karanta kowane saƙo. Yi tsammanin amsa cikin kwana na aiki ɗaya.",
  "contact.form.yourName": "Sunan ka",
  "contact.form.email": "Imel",
  "contact.form.category": "Rukuni",
  "contact.form.subject": "Batun",
  "contact.form.message": "Saƙo",
  "contact.form.messagePlaceholder": "Faɗa mu yadda za mu taimake ka…",
  "contact.form.send": "Aika saƙo",
  "contact.form.sending": "Ana aika…",
  "contact.form.categoryGeneral": "Janar tambaya",
  "contact.form.categoryPress": "Labarai",
  "contact.form.categoryPartnership": "Haɗin gwiwa",
  "contact.form.categorySupport": "Taimako",
  "contact.form.categorySafety": "Rahoton tsaro",
  "contact.success.title": "An aika saƙon",
  "contact.success.description": "Godiyar da ka tuntuɓe mu. Za mu amsa imel ɗinka cikin kwana na aiki ɗaya.",
  "contact.success.sendAnother": "Aika wani saƙo",
  "contact.sidebar.otherWays": "Sauran hanyoyin tuntuɓar mu",
  "contact.sidebar.responseTimes": "Lokutan amsawa",
  "contact.sidebar.generalEnquiries": "Janar tambayoyi: kwana na aiki 1",
  "contact.sidebar.supportTickets": "Tikitocin taimako: awanni 4",
  "contact.sidebar.safetyReports": "Rahotannin tsaro: awanni 2",
  "contact.sidebar.contactDetailsPending": "Za a nuna cikakkun bayanan tuntuɓar nan da lokacin da ake saita su. A yanzu, yi amfani da fom ɗin da ke sama — muna amsawa cikin kwana na aiki ɗaya.",
  "contact.toast.success.title": "An aika saƙon",
  "contact.toast.success.description": "Tawagar mu za ta amsa cikin kwana na aiki ɗaya.",
  "contact.toast.error.title": "Ba za a iya aikawa saƙo ba",
  "common.loading": "Ana loda…",
  "common.save": "Ajiye",
  "common.cancel": "Soke",
  "common.retry": "Sake gwadawa",
  "common.back": "Koma baya",
  "common.viewAll": "Duba duka",
  "common.signIn": "Shiga",
  "common.signUp": "Yi rajista",
  "booking.placeHold": "Rike masauki kuma ci gaba",
  "booking.checkIn": "Kwanan shiga",
  "booking.rentalPeriod": "Tsawon lokacin haya",
  "booking.acceptTerms": "Na amince da sharuɗɗan booking kuma na fahimci cewa za a riƙe ɗakin na ɗan lokaci yayin jiran biya, har zuwa lokacin ƙarewar da aka nuna.",
  "booking.confirmHold": "Tabbatar da rike",
  "booking.holdPlaced": "An rike masauki",
  "booking.signUpToBook": "Dalibai kawai za su iya yin booking",
  "auth.welcomeBack": "Sannu da dawowa",
  "auth.signInToContinue": "Shiga asusun NetLodge din ka don ci gaba.",
  "auth.createAccount": "Ƙirƙiri asusunka",
  "auth.forgotPassword": "Ka manta kalmar sirri?",
  "auth.email": "Imel",
  "auth.password": "Kalmar sirri",
  "auth.signIn": "Shiga",
  "auth.register": "Ƙirƙiri asusun",
  "auth.rememberMe": "Ka tuna ni a wannan na'urar",
  "auth.noAccount": "Babu asusunka?",
  "auth.createOne": "Ƙirƙiri ɗaya",
  "auth.signingIn": "Ana shiga…",
  "auth.invalidCredentials": "Imel ko kalmar sirri ba daidai ba.",
  "common.maintenance.booking": "Related booking",
  "common.maintenance.cat.appliance": "Appliance",
  "common.maintenance.cat.cleanliness": "Cleanliness",
  "common.maintenance.cat.electrical": "Electrical",
  "common.maintenance.cat.other": "Other",
  "common.maintenance.cat.pestControl": "Pest control",
  "common.maintenance.cat.plumbing": "Plumbing",
  "common.maintenance.cat.security": "Security",
  "common.maintenance.cat.structural": "Structural",
  "common.maintenance.category": "Category",
  "common.maintenance.couldNotLoad": "Could not load maintenance requests",
  "common.maintenance.couldNotSubmit": "Could not submit request",
  "common.maintenance.couldNotUpdate": "Could not update request",
  "common.maintenance.descLandlord": "Track and resolve maintenance requests from your tenants.",
  "common.maintenance.descStudent": "Report issues with your room and track their resolution.",
  "common.maintenance.descriptionLabel": "Description",
  "common.maintenance.descriptionPlaceholder": "Describe the issue in detail…",
  "common.maintenance.eyebrowLandlord": "Maintenance requests",
  "common.maintenance.eyebrowStudent": "Maintenance",
  "common.maintenance.fillRequired": "Please fill in all required fields",
  "common.maintenance.markResolved": "Mark as resolved",
  "common.maintenance.markedAs": "Marked as {status}",
  "common.maintenance.newRequest": "New request",
  "common.maintenance.noRequests.descLandlord": "No maintenance requests from your tenants yet.",
  "common.maintenance.noRequests.descStudentHasBooking": "No maintenance requests yet. Report an issue if something needs fixing.",
  "common.maintenance.noRequests.descStudentNoBooking": "You need an active booking to report a maintenance issue.",
  "common.maintenance.noRequests.title": "No maintenance requests",
  "common.maintenance.prio.high": "High",
  "common.maintenance.prio.low": "Low",
  "common.maintenance.prio.medium": "Medium",
  "common.maintenance.prio.urgent": "Urgent",
  "common.maintenance.priority": "Priority",
  "common.maintenance.reportIssueDesc": "Tell us what's wrong and we'll get it sorted.",
  "common.maintenance.reportIssueTitle": "Report an issue",
  "common.maintenance.requestSubmittedDesc": "Your maintenance request has been submitted. We'll be in touch soon.",
  "common.maintenance.requestSubmittedTitle": "Request submitted",
  "common.maintenance.resolution": "Resolution",
  "common.maintenance.resolutionNotesPrompt": "Add resolution notes (visible to the student)",
  "common.maintenance.resolvedAt": "Resolved on",
  "common.maintenance.selectBooking": "Select a booking",
  "common.maintenance.selectValidBooking": "Please select a valid booking",
  "common.maintenance.startWorking": "Start working on it",
  "common.maintenance.submitRequest": "Submit request",
  "common.maintenance.title": "Maintenance requests",
  "common.maintenance.titleLabel": "Title",
  "common.maintenance.titlePlaceholder": "e.g. Leaking tap in bathroom",
  "common.maintenance.urgent": "Urgent",
  "common.messaging.conversations": "Conversations",
  "common.messaging.couldNotLoadConversations": "Could not load conversations",
  "common.messaging.couldNotLoadMessages": "Could not load messages",
  "common.messaging.couldNotSend": "Could not send message",
  "common.messaging.descLandlord": "Chat with your tenants about bookings and maintenance.",
  "common.messaging.descStudent": "Chat with your landlord about your booking or room.",
  "common.messaging.eyebrow": "Messages",
  "common.messaging.noConversations": "No conversations yet",
  "common.messaging.noMessagesYet": "No messages yet",
  "common.messaging.selectConversation.desc": "Choose a conversation from the list to view messages.",
  "common.messaging.selectConversation.title": "Select a conversation",
  "common.messaging.signInPrompt": "Sign in to view your messages.",
  "common.messaging.title": "Messages",
  "common.messaging.typePlaceholder": "Type a message…",
  "common.notifications.allCaughtUp": "You're all caught up",
  "common.notifications.allMarkedRead": "All notifications marked as read",
  "common.notifications.couldNotMarkAll": "Could not mark all as read",
  "common.notifications.couldNotMarkRead": "Could not mark as read",
  "common.notifications.eyebrow": "Notifications",
  "common.notifications.markAllRead": "Mark all as read",
  "common.notifications.markAsRead": "Mark as read",
  "common.notifications.new": "New",
  "common.notifications.noNotifications.desc": "You'll see notifications here when there's activity on your account.",
  "common.notifications.noNotifications.title": "No notifications",
  "common.notifications.signInPrompt": "Sign in to view your notifications.",
  "common.notifications.title": "Notifications",
  "common.notifications.unreadDesc.plural": "You have {n} unread notifications",
  "common.notifications.unreadDesc.singular": "You have {n} unread notification",
  "common.notifications.view": "View",
  "common.profile.bio": "Bio",
  "common.profile.bioPlaceholder": "Tell us a bit about yourself…",
  "common.profile.couldNotLoad": "Could not load profile",
  "common.profile.couldNotSave": "Could not save profile",
  "common.profile.description": "Manage your personal information.",
  "common.profile.email": "Email",
  "common.profile.emailHelp": "Used for notifications and account recovery.",
  "common.profile.eyebrow": "Profile",
  "common.profile.firstName": "First name",
  "common.profile.lastName": "Last name",
  "common.profile.phone": "Phone",
  "common.profile.saveChanges": "Save changes",
  "common.profile.saved": "Profile saved",
  "common.profile.saving": "Saving…",
  "common.profile.signInPrompt": "Sign in to view your profile.",
  "common.profile.title": "Profile",
  "common.settings.account": "Account",
  "common.settings.appearance": "Appearance",
  "common.settings.colourTheme": "Colour theme",
  "common.settings.colourThemeDesc": "Choose light or dark mode, or follow your system.",
  "common.settings.couldNotLoadPrefs": "Could not load preferences",
  "common.settings.currency": "Currency",
  "common.settings.currencyNgn": "Nigerian Naira (₦)",
  "common.settings.description": "Manage your account settings and preferences.",
  "common.settings.eyebrow": "Settings",
  "common.settings.language": "Language",
  "common.settings.locale": "Display language",
  "common.settings.notif.digestDesc": "Receive a weekly summary.",
  "common.settings.notif.digestLabel": "Weekly digest",
  "common.settings.notif.emailDesc": "Receive notifications by email.",
  "common.settings.notif.emailLabel": "Email notifications",
  "common.settings.notif.pushDesc": "Receive push notifications.",
  "common.settings.notif.pushLabel": "Push notifications",
  "common.settings.notif.smsDesc": "Receive notifications by SMS.",
  "common.settings.notif.smsLabel": "SMS notifications",
  "common.settings.notif.urgentDesc": "Only receive urgent notifications.",
  "common.settings.notif.urgentLabel": "Urgent only",
  "common.settings.notifications": "Notifications",
  "common.settings.role": "Role",
  "common.settings.title": "Settings",
  "landlord.bookings.description": "Track all bookings across your properties.",
  "landlord.bookings.eyebrow": "Bookings",
  "landlord.bookings.noBookings.desc": "Bookings will appear here once students start booking your rooms.",
  "landlord.bookings.noBookings.title": "No bookings yet",
  "landlord.bookings.signInPrompt": "Sign in to view your bookings.",
  "landlord.bookings.title": "Bookings",
  "landlord.dashboard.activity": "Recent activity",
  "landlord.dashboard.addProperty": "Add property",
  "landlord.dashboard.addPropertyDesc": "Ƙirƙiri draft na kadara, sannan ka ƙara bayananta, hotuna da units da za a iya yin booking.",
  "landlord.dashboard.allProperties": "All properties",
  "landlord.dashboard.available": "Available",
  "landlord.dashboard.checkVerification": "Check verification",
  "landlord.dashboard.couldNotLoad": "Could not load dashboard data",
  "landlord.dashboard.description": "Monitor your portfolio, bookings, revenue, and verification status.",
  "landlord.dashboard.due": "Due",
  "landlord.dashboard.eyebrow": "Dashboard",
  "landlord.dashboard.manageRooms": "Manage rooms",
  "landlord.dashboard.needsAttention": "Needs attention",
  "landlord.dashboard.noBookings.desc": "Bookings will appear here once students start booking your rooms.",
  "landlord.dashboard.noBookings.title": "No bookings yet",
  "landlord.dashboard.noPendingPayments": "No pending payments",
  "landlord.dashboard.noProperties.desc": "Add your first property to start receiving bookings.",
  "landlord.dashboard.noProperties.title": "No properties yet",
  "landlord.dashboard.occupancy": "Occupancy",
  "landlord.dashboard.occupancyHint": "{x} of {y} units occupied",
  "landlord.dashboard.occupancyLabel": "Occupied",
  "landlord.dashboard.occupied": "Occupied",
  "landlord.dashboard.payoutsDesc": "Track your payouts",
  "landlord.dashboard.pendingBooking.plural": "{n} pending bookings",
  "landlord.dashboard.pendingBooking.singular": "{n} pending booking",
  "landlord.dashboard.pendingRevenue": "Pending revenue",
  "landlord.dashboard.pendingRevenueHint": "From bookings awaiting payment",
  "landlord.dashboard.pendingVerification.plural": "{n} properties pending verification",
  "landlord.dashboard.pendingVerification.singular": "{n} property pending verification",
  "landlord.dashboard.portfolio": "Portfolio",
  "landlord.dashboard.quickActions": "Quick actions",
  "landlord.dashboard.recentBookings": "Recent bookings",
  "landlord.dashboard.revenueHint.plural": "From {n} bookings",
  "landlord.dashboard.revenueHint.singular": "From {n} booking",
  "landlord.dashboard.signInPrompt": "Sign in to view your landlord dashboard.",
  "landlord.dashboard.title": "Landlord dashboard",
  "landlord.dashboard.total": "Total",
  "landlord.dashboard.totalRevenue": "Total revenue",
  "landlord.dashboard.totalUnits": "Total units",
  "landlord.dashboard.transactionsDesc": "View all your transactions",
  "landlord.dashboard.unitsHint.plural": "{n} units",
  "landlord.dashboard.unitsHint.singular": "{n} unit",
  "landlord.dashboard.verificationDescAllVerified": "All your properties are verified.",
  "landlord.dashboard.verificationDescPending": "Some properties are still pending verification.",
  "landlord.dashboard.viewAll": "View all",
  "landlord.dashboard.viewBookings": "View bookings",
  "landlord.dashboard.yourProperties": "Your properties",
  "landlord.payouts.bank": "Bank",
  "landlord.payouts.description": "Track your payouts and settlement history.",
  "landlord.payouts.eyebrow": "Payouts",
  "landlord.payouts.fee": "Platform fee",
  "landlord.payouts.gross": "Gross",
  "landlord.payouts.grossVolume": "Gross volume",
  "landlord.payouts.inProgress": "In progress",
  "landlord.payouts.noPayouts.desc": "Your payouts will appear here once bookings are confirmed and settled.",
  "landlord.payouts.noPayouts.title": "No payouts yet",
  "landlord.payouts.pending": "Pending",
  "landlord.payouts.platformFees": "Platform fees",
  "landlord.payouts.scheduled": "Scheduled",
  "landlord.payouts.settled": "Settled",
  "landlord.payouts.settledAt": "Settled on",
  "landlord.payouts.settledCount.plural": "{n} settled payouts",
  "landlord.payouts.settledCount.singular": "{n} settled payout",
  "landlord.payouts.signInPrompt": "Sign in to view your payouts.",
  "landlord.payouts.title": "Payouts",
  "landlord.profile.businessDetails": "Business details",
  "landlord.profile.businessName": "Business name",
  "landlord.profile.businessNamePlaceholder": "e.g. Akoka Properties Ltd.",
  "landlord.profile.description": "Manage your landlord profile and business details.",
  "landlord.profile.displayName": "Display name",
  "landlord.profile.landlordBadge": "Landlord",
  "landlord.profile.officeAddress": "Office address",
  "landlord.profile.officeAddressPlaceholder": "e.g. 12 Allen Avenue, Ikeja",
  "landlord.profile.rcNumber": "RC number",
  "landlord.profile.rcNumberPlaceholder": "e.g. RC1234567",
  "landlord.profile.saveProfile": "Save profile",
  "landlord.profile.title": "Landlord profile",
  "landlord.properties.available": "Available",
  "landlord.properties.couldNotLoad": "Could not load properties",
  "landlord.properties.description": "Sarrafa kadarorinka, bayanan listing da units da za a iya yin booking.",
  "landlord.properties.eyebrow": "Properties",
  "landlord.properties.noProperties.desc": "Add your first property to start receiving bookings.",
  "landlord.properties.noProperties.title": "No properties yet",
  "landlord.properties.searchPlaceholder": "Search by name or area…",
  "landlord.properties.signInPrompt": "Sign in to view your properties.",
  "landlord.properties.title": "Your properties",
  "landlord.properties.units": "Units",
  "landlord.settings.dark": "Dark",
  "landlord.settings.description": "Manage your landlord preferences.",
  "landlord.settings.light": "Light",
  "landlord.settings.notif.digestDesc": "Receive a weekly summary of activity.",
  "landlord.settings.notif.emailDesc": "Receive booking and payment notifications by email.",
  "landlord.settings.notif.pushDesc": "Receive push notifications in your browser.",
  "landlord.settings.system": "System",
  "landlord.transactions.couldNotLoad": "Could not load transactions",
  "landlord.transactions.description": "Every transaction across your properties, with receipts.",
  "landlord.transactions.exportCsv": "Export CSV",
  "landlord.transactions.eyebrow": "Transactions",
  "landlord.transactions.grossReceived": "Gross received",
  "landlord.transactions.netBeforeFee": "Net before platform fee",
  "landlord.transactions.noTransactions.desc": "Transactions will appear here once you start receiving bookings.",
  "landlord.transactions.noTransactions.title": "No transactions yet",
  "landlord.transactions.paymentFees": "Payment fees",
  "landlord.transactions.receipt": "Receipt",
  "landlord.transactions.receiptPdf": "Receipt (PDF)",
  "landlord.transactions.signInPrompt": "Sign in to view your transactions.",
  "landlord.transactions.title": "Transactions",
  "shell.couldNotSignOut": "Could not sign out",
  "shell.couldNotSignOutDesc": "Please check your connection and try again.",
  "student.bookings.bookedAt": "Booked on",
  "student.bookings.checkIn": "Check-in",
  "student.bookings.checkOut": "Check-out",
  "student.bookings.couldNotLoad": "Could not load bookings",
  "student.bookings.description": "Track your active bookings, holds, and payment status.",
  "student.bookings.eyebrow": "Bookings",
  "student.bookings.noBookings.desc": "You haven't booked any rooms yet. Browse properties to get started.",
  "student.bookings.paidInFull": "Paid in full",
  "student.bookings.signInPrompt": "Sign in to view your bookings.",
  "student.bookings.title": "Your bookings",
  "student.dashboard.activeBookings": "Active bookings",
  "student.dashboard.allSettled": "All settled",
  "student.dashboard.awaitingPayment": "Awaiting payment",
  "student.dashboard.bookingAwaiting.plural": "{n} bookings awaiting payment",
  "student.dashboard.bookingAwaiting.singular": "{n} booking awaiting payment",
  "student.dashboard.bookingAwaitingDesc.plural": "Complete payment to confirm your holds before they expire.",
  "student.dashboard.bookingAwaitingDesc.singular": "Complete payment to confirm your hold before it expires.",
  "student.dashboard.browseProperties": "Browse properties",
  "student.dashboard.completeProfile": "Complete your student profile to start booking",
  "student.dashboard.completeProfileAction": "Complete profile",
  "student.dashboard.completeProfileDesc": "Add your university, matric number, and emergency contact. This takes 2 minutes.",
  "student.dashboard.couldNotLoad": "Could not load: {items}. Please refresh.",
  "student.dashboard.eyebrow": "Dashboard",
  "student.dashboard.getSupport": "Get support",
  "student.dashboard.holdExpired": "Hold expired",
  "student.dashboard.new": "New",
  "student.dashboard.noBookings.desc": "Browse properties and place a hold to start your first booking.",
  "student.dashboard.noBookings.title": "No bookings yet",
  "student.dashboard.outstanding": "Outstanding",
  "student.dashboard.paid": "Paid",
  "student.dashboard.payNow": "Pay now",
  "student.dashboard.paymentHistory": "Payment history",
  "student.dashboard.recentBookings": "Recent bookings",
  "student.dashboard.recentNotifications": "Recent notifications",
  "student.dashboard.recentPayments": "Recent payments",
  "student.dashboard.savedProperties": "Saved properties",
  "student.dashboard.searchAccommodation": "Search accommodation",
  "student.dashboard.signInPrompt": "Sign in with a real account to view your dashboard.",
  "student.dashboard.title": "Student dashboard",
  "student.dashboard.totalPaid": "Total paid",
  "student.dashboard.viewAll": "View all",
  "student.dashboard.welcome": "Welcome, {name}",
  "student.dashboard.welcomeDesc": "Manage your bookings, payments, saved properties, and support tickets.",
  "student.payments.awaiting": "Awaiting confirmation",
  "student.payments.backendVerified": "Backend verified",
  "student.payments.bookingRef": "Booking ref",
  "student.payments.couldNotLoad": "Could not load payments",
  "student.payments.description": "Every payment you've made through NetLodge, with downloadable receipts.",
  "student.payments.downloadReceipt": "Download receipt",
  "student.payments.fee": "Fee",
  "student.payments.gateway": "Gateway",
  "student.payments.noPayments.desc": "Your payments will appear here once you start booking rooms.",
  "student.payments.noPayments.title": "No payments yet",
  "student.payments.paidThisYear": "Paid this year",
  "student.payments.pendingPayments": "Pending payments",
  "student.payments.reason": "Reason",
  "student.payments.signInPrompt": "Sign in to view your payment history.",
  "student.payments.successfulPayments.plural": "{n} successful payments",
  "student.payments.successfulPayments.singular": "{n} successful payment",
  "student.payments.title": "Payment history",
  "student.saved.couldNotRemove": "Could not remove",
  "student.saved.description": "Properties you've saved to revisit later.",
  "student.saved.eyebrow": "Saved",
  "student.saved.noSaved.desc": "Tap the heart icon on any property to save it here.",
  "student.saved.noSaved.title": "No saved properties",
  "student.saved.priceOnRequest": "Price on request",
  "student.saved.remove": "Remove",
  "student.saved.removedToast": "Removed from saved",
  "student.saved.savedAt": "Saved on",
  "student.saved.signInPrompt": "Sign in to view your saved properties.",
  "student.saved.title": "Saved properties",

  "common.unit": "Unit",
  "nav.agent.assignments": "Assignments",
  "nav.agent.bankDetails": "Payout references",
  "nav.agent.commissions": "Commissions",
  "nav.agent.dashboard": "Dashboard",
  "nav.agent.enquiries": "Enquiries",
  "nav.agent.notifications": "Notifications",
  "nav.agent.profile": "Profile",
  "nav.agent.payouts": "Payouts",
  "nav.agent.verification": "Verification",
  "nav.agent.bookings": "Bookings",
  "nav.agent.messages": "Messages",
  "nav.agent.support": "Support",
  "nav.agent.properties": "Properties",
  "nav.agent.referrals": "Referrals",
  "nav.agent.settings": "Settings",
  "nav.financeAdmin.auditTrail": "Audit trail",
  "nav.financeAdmin.commissions": "Commissions",
  "nav.financeAdmin.commissionList": "Commission list",
  "nav.financeAdmin.disputes": "Disputes",
  "nav.financeAdmin.journal": "Journal",
  "nav.financeAdmin.modifications": "Modifications",
  "nav.financeAdmin.payments": "Payments",
  "nav.financeAdmin.payouts": "Payouts",
  "nav.financeAdmin.bankAccounts": "Bank accounts",
  "nav.financeAdmin.reconciliation": "Reconciliation",
  "nav.financeAdmin.refunds": "Refunds",
  "nav.financeAdmin.reports": "Reports",
  "nav.financeAdmin.transactions": "Transactions",
  "nav.group.account": "Account",
  "nav.group.configuration": "Configuration",
  "nav.group.marketplaceOversight": "Marketplace oversight",
  "nav.group.operations": "Operations",
  "nav.group.platform": "Platform",
  "nav.group.submissions": "Submissions",
  "nav.group.trustSystem": "Trust & system",
  "nav.group.workspace": "Workspace",
  "nav.landlord.availability": "Availability",
  "nav.landlord.bookings": "Bookings",
  "nav.landlord.dashboard": "Dashboard",
  "nav.landlord.getStarted": "Get started",
  "nav.landlord.notifications": "Notifications",
  "nav.landlord.payouts": "Payouts",
  "nav.landlord.pricing": "Pricing",
  "nav.landlord.profile": "Profile",
  "nav.landlord.properties": "Properties",
  "nav.landlord.reports": "Reports",
  "nav.landlord.settings": "Settings",
  "nav.landlord.staff": "Agents",
  "nav.landlord.bankDetails": "Payout references",
  "nav.landlord.messages": "Messages",
  "nav.landlord.reviews": "Reviews",
  "nav.landlord.support": "Support",
  "nav.landlord.referrals": "Refer friends",
  "nav.landlord.transactions": "Transactions",
  "nav.landlord.verification": "Verification",
  "nav.student.bookings": "Bookings",
    "nav.student.kyc": "Tabbatarwa",
    "nav.student.messages": "Saƙonnin",
    "nav.student.maintenance": "Kula",
  "nav.student.dashboard": "Dashboard",
  "nav.student.findAccommodation": "Find accommodation",
  "nav.student.notifications": "Notifications",
  "nav.student.payments": "Payments",
  "nav.student.profile": "Profile",
  "nav.student.refunds": "Refunds",
  "nav.student.saved": "Saved",
  "nav.student.security": "Security",
  "nav.student.settings": "Settings",
  "nav.student.support": "Support",
  "nav.superAdmin.announcements": "Announcements",
"nav.superAdmin.loginEvents": "Login events",
"nav.superAdmin.loginAlerts": "Login alerts",
"nav.superAdmin.fraudDetection": "Fraud detection",
"nav.superAdmin.smsLog": "SMS log",
"nav.superAdmin.analyticsOverview": "Analytics overview",
"nav.superAdmin.feeConfig": "Fee configuration",
"nav.superAdmin.dsar": "DSAR requests",
"nav.superAdmin.verificationOverview": "Verification overview",
"nav.superAdmin.financeOverview": "Finance overview",
"nav.superAdmin.supportOverview": "Support overview",
"nav.superAdmin.verificationEscalations": "Verification escalations",
"nav.superAdmin.supportEscalations": "Support escalations",
"nav.superAdmin.landlordReviews": "Landlord reviews",
"nav.superAdmin.propertyReviews": "Property reviews",
  "nav.superAdmin.auditLogs": "Audit logs",
  "nav.superAdmin.commissions": "Commissions",
  "nav.superAdmin.facilities": "Facilities",
  "nav.superAdmin.finance": "Finance",
  "nav.superAdmin.integrations": "Integrations",
  "nav.superAdmin.locations": "Locations",
  "nav.superAdmin.overview": "Overview",
  "nav.superAdmin.rolesPermissions": "Roles & permissions",
  "nav.superAdmin.security": "Security",
  "nav.superAdmin.staff": "Staff",
  "nav.superAdmin.support": "Support",
  "nav.superAdmin.systemHealth": "System health",
  "nav.superAdmin.testimonials": "Testimonials",
  "nav.superAdmin.universities": "Universities",
  "nav.superAdmin.users": "Users",
  "nav.superAdmin.verifications": "Verifications",
  "nav.supportStaff.conversations": "Conversations",
  "nav.supportStaff.customers": "Customers",
  "nav.supportStaff.escalations": "Escalations",
  "nav.supportStaff.knowledgeBase": "Knowledge base",
  "nav.supportStaff.reports": "Reports",
  "nav.supportStaff.tickets": "Tickets",
  "nav.verificationOfficer.decisionHistory": "Decision history",
  "nav.verificationOfficer.escalations": "Escalations",
  "nav.verificationOfficer.landlords": "Landlords",
  "nav.verificationOfficer.properties": "Properties",
  "nav.verificationOfficer.reviewQueue": "Review queue",
  "nav.verificationOfficer.roomEvidence": "Room evidence",
  "nav.verificationOfficer.studentKyc": "Student KYC",
  "shell.dashboard": "Dashboard",
  "shell.mainNav": "Main navigation",
  "shell.openMenu": "Open menu",
  "shell.profile": "Profile",
  "shell.settings": "Settings",
  "shell.signOut": "Sign out",
  "shell.signingOut": "Signing out…",
  "shell.viewSite": "View site",

  "legal.eyebrow": "Doka",
  "legal.cookies.title": "Manufar Cookie",
  "legal.cookies.description": "Yadda NetLodge ke amfani da cookie da irin fasahohin.",
  "legal.privacy.title": "Manufar Keɓantawa",
  "legal.privacy.description": "Yadda NetLodge ke tattara, amfani, da kare bayanan ka.",
  "legal.terms.title": "Sharuɗɗan Sabis",
  "legal.terms.description": "Sharuɗɗa da ƙa'idojin amfani da NetLodge.",
  "propertyDetail.floors": "Benaye",
  "propertyDetail.totalUnits": "Jimillar nkeji",
  "propertyDetail.availableUnits": "Samarwa",
  "propertyDetail.breadcrumb": "Kewayawa",
  "propertyDetail.home": "Gida",
  "propertyDetail.eachUnitBookable": "Kowane nkeji da ke ƙasa abu ne na musamman da za a iya booking, tare da hotunansa, kayan aikin sa, da fararsa. Danna nkeji don duba duk hotuna da sharuɗɗan booking.",
  "propertyDetail.buildingWideFacilities": "Waɗannan kayan aikin gida ne waɗanda ake raba waɗanda ke cikin dukkan nkeji. An jera kayan aikin cikin nkeji akan kowane shafin daki.",
  "propertyDetail.addressSharedAfterBooking": "Listing ɗin yana nuna wurin da kadara take a taƙaice. Tabbatar da cikakken adireshi da lokacin duba gida tare da mai gida kafin ka biya.",
  "roomDetail.bookingTerms": "Sharuɗɗan booking",
  "roomDetail.unitCurrently": "Wannan nkeji yanzu",
  "roomDetail.furnishing": "Kayan daki",
  "roomDetail.noPhotos.title": "Babu hotuna don wannan nkeji yanzu",
  "roomDetail.noPhotos.desc": "Nemi mai gida ya sauke hotuna, ko tsara ziyara.",
  "roomDetail.capacity": "Karɓa",
  "roomDetail.size": "Girman",
  "roomDetail.person": "mutum",
  "roomDetail.people": "mutane",
  "roomDetail.previous": "Da gab",
  "roomDetail.next": "Na gaba",
  "error.title": "Wani abu ya same ba daidai ba",
  "error.description": "Kuskure ya same. Da fatan sake gwadawa.",
  "error.retry": "Sake gwadawa",
  "hero.search.ariaLabel": "Nemo masauki",
  "hero.search.placeholder": "Sunan gida, unguwa, ko kalma",
  "hero.search.budget": "Kasafin",

  "hero.search.advancedFilters": "Zaɓuɓɓuka na musamman",
  "hero.search.searchButton": "Nema",

  "hero.servingArea": "Muna aiki a UNILAG, Akoka, Yaba, Bariga da Somolu",

  "universityDetail.neighbourhoods.title": "Unguwannin da ɗalibai ke zama kusa da {shortName}",
  "universityDetail.properties.title": "Masauki kusa da {shortName}",
  "universityDetail.properties.empty.desc": "Muna ƙara wasu gidaje kusa da {shortName}. Ka sake dubawa nan gaba kaɗan ko ka yi rajista domin mu sanar da kai idan sun samu.",

  "roomDetail.bookingFailed": "Booking ya kasa",
  "roomDetail.couldNotCreateBooking": "Ba za a iya kirƙirar booking ba",
  "roomDetail.signInRealAccount": "Da fatan shiga da asusu na gaska don booking wannan dakin.",
  "roomDetail.dragToLook": "Ja da duba kewaye",
  "roomDetail.video": "Bidiyo",
  "roomDetail.tour360": "Ziyara 360°",
  "propertyDetail.couldNotStartConversation": "Ba za a iya fara magana ba",
  "propertyDetail.couldNotUpdateSaved": "Ba za a iya sabunta gidajen da aka ajiye ba",
  "propertyDetail.removedFromSaved": "An cire daga cikin ajiye",

};

export const dictionaries: Record<Locale, Translations> = { en, ig, yo, ha };
export { en, ig, yo, ha };
