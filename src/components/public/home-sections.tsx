"use client";

import * as React from "react";
import Link from "next/link";
import { SafeImage } from "@/components/shared/safe-image";
import {
  Search,
  ShieldCheck,
  BadgeCheck,
  DoorOpen,
  Building2,
  GraduationCap,
  Lock,
  Star,
  HeartHandshake,
  Wallet,
  CalendarCheck,
  ArrowRight,
  HelpCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { VerificationBadge } from "@/components/shared/status-badges";
import type { VerificationStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { PropertyCardAdapter } from "@/components/public/property-card-adapter";
import { SectionHeading } from "@/components/shared/page-components";
import { useI18n } from "@/lib/i18n/context";
import type { PropertyWithRelations } from "@/lib/supabase/property-service";

export function HomeFeaturedViewButton({ href }: { href: string }) {
  const { t } = useI18n();
  return (
    <Button asChild size="sm" variant="outline" className="ml-auto shrink-0">
      <Link href={href}>{t("home.featuredProperty.view")}</Link>
    </Button>
  );
}

// ─── Categories section ──────────────────────────────────────────────
const CATEGORY_DEFS = [
  { key: "home.categories.selfContain", icon: DoorOpen, href: "/search?unitTypes=self_contain" },
  { key: "home.categories.singleRoom", icon: Building2, href: "/search?unitTypes=single_room" },
  { key: "home.categories.sharedRoom", icon: GraduationCap, href: "/search?unitTypes=shared_room" },
  { key: "home.categories.bedSpace", icon: DoorOpen, href: "/search?unitTypes=bed_space" },
  { key: "home.categories.apartment", icon: Building2, href: "/search?unitTypes=apartment" },
  { key: "home.categories.studio", icon: Building2, href: "/search?unitTypes=studio" },
] as const;

export function HomeCategoriesSection() {
  const { t } = useI18n();
  return (
    <section className="border-y border-border bg-card/30">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <SectionHeading
          eyebrow={t("home.categories.eyebrow")}
          title={t("home.categories.title")}
          description={t("home.categories.subtitle")}
        />
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {CATEGORY_DEFS.map((cat) => (
            <Link
              key={cat.key}
              href={cat.href}
              className="group rounded-xl border border-border bg-background p-4 text-center transition-all hover:border-primary/40 hover:bg-primary/5 hover:shadow-sm"
            >
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                <cat.icon className="h-5 w-5" aria-hidden />
              </div>
              <p className="mt-2 text-sm font-medium">{t(cat.key as any)}</p>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

// ─── Trust & verification section ────────────────────────────────────
export function HomeTrustSection() {
  const { t } = useI18n();
  const trustSteps = [
    { step: "01", title: t("home.trust.step1.title"), desc: t("home.trust.step1.desc") },
    { step: "02", title: t("home.trust.step2.title"), desc: t("home.trust.step2.desc") },
  ];
  return (
    <section className="border-y border-border bg-card/30">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
          <div className="space-y-5">
            <Badge variant="outline" className="gap-1.5 border-success/30 bg-success/5 text-success">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
              {t("home.trust.eyebrow")}
            </Badge>
            <h2 className="font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">
              {t("home.trust.title")}
            </h2>
            <p className="text-muted-foreground text-pretty">
              {t("home.trust.subtitle")}
            </p>
            <ul className="space-y-3">
              {trustSteps.map((s) => (
                <li key={s.step} className="flex gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-primary/30 bg-primary/5 text-xs font-bold text-primary">
                    {s.step}
                  </span>
                  <div>
                    <p className="font-medium">{s.title}</p>
                    <p className="text-sm text-muted-foreground text-pretty">{s.desc}</p>
                  </div>
                </li>
              ))}
            </ul>
            <Button asChild variant="outline">
              <Link href="/safety">
                {t("nav.safety")}
                <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
              </Link>
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {/* Reuse the four benefits as supporting cards */}
            {[
              { icon: ShieldCheck, title: t("home.benefits.verifiedListing.title"), desc: t("home.benefits.verifiedListing.desc") },
              { icon: DoorOpen, title: t("home.benefits.bookActualRoom.title"), desc: t("home.benefits.bookActualRoom.desc") },
              { icon: CalendarCheck, title: t("home.benefits.holdBeforePay.title"), desc: t("home.benefits.holdBeforePay.desc") },
              { icon: Wallet, title: t("home.benefits.transparentPricing.title"), desc: t("home.benefits.transparentPricing.desc") },
            ].map((b) => (
              <Card key={b.title} className="h-full">
                <CardContent className="space-y-2 p-5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <b.icon className="h-4 w-4" aria-hidden />
                  </div>
                  <p className="font-display font-semibold">{b.title}</p>
                  <p className="text-sm text-muted-foreground text-pretty">{b.desc}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

// ─── FAQs section ────────────────────────────────────────────────────
export function HomeFaqsSection() {
  const { t } = useI18n();
  const faqs = [
    { q: t("home.faqs.q1"), a: t("home.faqs.a1") },
    { q: t("home.faqs.q2"), a: t("home.faqs.a2") },
    { q: t("home.faqs.q3"), a: t("home.faqs.a3") },
    { q: t("home.faqs.q4"), a: t("home.faqs.a4") },
    { q: t("home.faqs.q5"), a: t("home.faqs.a5") },
    { q: t("home.faqs.q6"), a: t("home.faqs.a6") },
  ];
  return (
    <section className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:px-8">
      <SectionHeading
        eyebrow={t("home.faqs.eyebrow")}
        title={t("home.faqs.title")}
        description={t("home.faqs.subtitle")}
      />
      <Accordion type="single" collapsible className="mt-6">
        {faqs.map((faq, i) => (
          <AccordionItem key={i} value={`item-${i}`}>
            <AccordionTrigger className="text-left text-base font-medium">
              {faq.q}
            </AccordionTrigger>
            <AccordionContent className="text-muted-foreground text-pretty">
              {faq.a}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button asChild variant="outline">
          <Link href="/help">
            <HelpCircle className="mr-2 h-4 w-4" aria-hidden />
            {t("nav.help")}
          </Link>
        </Button>
        <Button asChild>
          <Link href="/contact">{t("footer.contactUs")}</Link>
        </Button>
      </div>
    </section>
  );
}

// ─── Final CTA section ───────────────────────────────────────────────
export function HomeFinalCtaSection() {
  const { t } = useI18n();
  return (
    <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
      <Card className="overflow-hidden border-primary/30 bg-primary text-primary-foreground">
        <CardContent className="flex flex-col items-start gap-5 p-6 sm:p-10 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <h2 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              {t("home.howItWorksCta.title")}
            </h2>
            <p className="max-w-xl text-primary-foreground/80 text-pretty">
              {t("home.howItWorksCta.description")}
            </p>
          </div>
          <div className="flex gap-3">
            <Button asChild size="lg" variant="secondary">
              <Link href="/search">
                <Search className="mr-2 h-4 w-4" aria-hidden />
                {t("home.howItWorksCta.browse")}
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="border-primary-foreground/30 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground">
              <Link href="/how-it-works">{t("home.howItWorksCta.howItWorks")}</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}

// ─── Campus coverage & ecosystem marquee ────────────────────────────
type University = {
  id: string;
  name: string;
  short_name: string;
  slug: string;
  city: string;
  state: string;
  total_listings: number;
};

const PLATFORM_PROVIDERS = [
  { name: "Paystack", detail: "Payments", mark: "paystack" },
  { name: "Supabase", detail: "Database & authentication", mark: "supabase" },
  { name: "Vercel", detail: "Platform hosting", mark: "vercel" },
] as const;

function CampusMark({ label }: { label: string }) {
  return (
    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/[0.07] font-display text-sm font-extrabold tracking-tight text-primary">
      {label.slice(0, 7)}
    </span>
  );
}

export function HomeWhereWeAreSection({ universities }: { universities: University[] }) {
  const { t } = useI18n();
  const campusCopies = [...universities, ...universities];
  const providerCopies = [...PLATFORM_PROVIDERS, ...PLATFORM_PROVIDERS];

  return (
    <section className="overflow-hidden border-y border-border bg-card/20">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
              {t("home.whereWeAre.eyebrow")}
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold tracking-tight sm:text-3xl">
              {t("home.whereWeAre.title")}
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Discover the campuses and communities where students can find accommodation through NetLodge.
            </p>
          </div>
          <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
            <Link href="/universities">
              {t("home.whereWeAre.viewAll")}
              <ArrowRight className="ml-1 h-4 w-4" aria-hidden />
            </Link>
          </Button>
        </div>

        {universities.length > 0 ? (
          <div className="nl-marquee" aria-label="Universities and campuses served by NetLodge">
            <div className="nl-marquee-track">
              {campusCopies.map((u, index) => (
                <Link
                  key={`${u.id}-${index}`}
                  href={`/universities/${u.slug}`}
                  tabIndex={index >= universities.length ? -1 : undefined}
                  aria-hidden={index >= universities.length ? true : undefined}
                  className="group flex min-w-[245px] items-center gap-3 rounded-2xl border border-border/80 bg-background/90 px-4 py-3 shadow-sm transition-colors hover:border-primary/40 hover:bg-primary/[0.035]"
                >
                  <CampusMark label={u.short_name || u.name} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-foreground">{u.name}</span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">{u.city}{u.state ? `, ${u.state}` : ""}</span>
                  </span>
                  <ArrowRight className="ml-auto h-4 w-4 shrink-0 text-muted-foreground opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100" aria-hidden />
                </Link>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-border bg-background/70 px-5 py-6 text-sm text-muted-foreground">
            Our campus directory is being updated. Check back soon for the latest coverage.
          </div>
        )}

        <div className="mt-10 grid gap-5 border-t border-border/70 pt-8 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
          <div className="min-w-0">
            <div className="mb-4">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                Technology & payment providers
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                The services that help power secure payments and a reliable NetLodge experience.
              </p>
            </div>
            <div className="nl-marquee nl-marquee--reverse" aria-label="Technology and payment providers">
              <div className="nl-marquee-track">
                {providerCopies.map((provider, index) => (
                  <div
                    key={`${provider.name}-${index}`}
                    aria-hidden={index >= PLATFORM_PROVIDERS.length ? true : undefined}
                    className="flex min-w-[190px] items-center gap-3 rounded-xl border border-border/70 bg-background px-4 py-3"
                  >
                    <span className={cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[11px] font-black tracking-tight",
                      provider.mark === "paystack" && "bg-[#00C3F7]/10 text-[#087FA5]",
                      provider.mark === "supabase" && "bg-[#3ECF8E]/10 text-[#16865B]",
                      provider.mark === "vercel" && "bg-foreground/5 text-foreground",
                    )}>
                      {provider.mark === "paystack" ? "P" : provider.mark === "supabase" ? "S" : "▲"}
                    </span>
                    <span>
                      <span className="block text-sm font-bold text-foreground">{provider.name}</span>
                      <span className="block text-xs text-muted-foreground">{provider.detail}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2 rounded-2xl border border-primary/20 bg-primary/[0.045] p-4 sm:flex-row sm:items-center md:max-w-[320px] md:flex-col md:items-start">
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-foreground">Want to work with us?</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Universities, student communities and accommodation partners are welcome.
              </p>
            </div>
            <Button asChild size="sm" className="shrink-0">
              <Link href="/contact">Become a partner <ArrowRight className="ml-1 h-3.5 w-3.5" aria-hidden /></Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

// ─── Featured property badge (used inside the home page hero overlay) ─
export function HomeFeaturedPropertyBadge({ status }: { status: string }) {
  const normalized: VerificationStatus =
    status === "approved" || status === "pending" || status === "under_review" ||
    status === "in_review" || status === "rejected" || status === "resubmission_required" ||
    status === "expired" || status === "not_submitted" || status === "unverified"
      ? status
      : "unverified";
  return <VerificationBadge status={normalized} />;
}

// ─── Sponsored premium placements ───────────────────────────────────
export function HomeSponsoredBadge() {
  const { t } = useI18n();
  return (
    <Badge variant="secondary" className="text-[10px] uppercase tracking-wider">
      {t("home.featured.sponsored")}
    </Badge>
  );
}

export function HomeFeaturedSection({ properties }: { properties: PropertyWithRelations[] }) {
  const { t } = useI18n();
  if (properties.length === 0) return null;
  return (
    <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
      <SectionHeading
        eyebrow={t("home.featured.eyebrow")}
        title={t("home.featured.title")}
        description={t("home.featured.description")}
      />
      <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {properties.map((p) => (
          <div key={p.id} className="relative rounded-2xl border border-border bg-card p-2 shadow-sm transition-shadow hover:shadow-lg">
            <div className="mb-2 flex items-center justify-between px-2 pt-1">
              <HomeSponsoredBadge />
              <span className="text-[10px] text-muted-foreground">{t("home.featured.placement")}</span>
            </div>
            <PropertyCardAdapter property={p} />
          </div>
        ))}
      </div>
    </section>
  );
}

// ─── Student benefits section (4 cards) ──────────────────────────────
export function HomeStudentBenefitsSection() {
  const { t } = useI18n();
  const cards = [
    { icon: GraduationCap, title: t("home.studentBenefits.builtForCampus.title"), text: t("home.studentBenefits.builtForCampus.desc") },
    { icon: Lock, title: t("home.studentBenefits.safeHolds.title"), text: t("home.studentBenefits.safeHolds.desc") },
    { icon: Star, title: t("home.studentBenefits.honestListings.title"), text: t("home.studentBenefits.honestListings.desc") },
    { icon: HeartHandshake, title: t("home.studentBenefits.realSupport.title"), text: t("home.studentBenefits.realSupport.desc") },
  ];
  return (
    <section className="border-y border-border bg-card/30">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <SectionHeading
          eyebrow={t("home.studentBenefits.eyebrow")}
          title={t("home.studentBenefits.title")}
          description={t("home.studentBenefits.description")}
        />
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((b) => (
            <Card key={b.title} className="h-full">
              <CardContent className="space-y-2 p-5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                  <b.icon className="h-4 w-4" aria-hidden />
                </div>
                <p className="font-display font-semibold">{b.title}</p>
                <p className="text-sm text-muted-foreground text-pretty">{b.text}</p>
              </CardContent>
            </Card>
          ))}
        </div>
        <div className="mt-6">
          <Button asChild>
            <Link href="/register">
              {t("home.studentBenefits.createAccount")}
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
}

// ─── Landlord CTA section ────────────────────────────────────────────
export function HomeLandlordCtaSection() {
  const { t } = useI18n();
  const features = [
    t("home.landlordCta.feature1"),
    t("home.landlordCta.feature2"),
    t("home.landlordCta.feature3"),
    t("home.landlordCta.feature4"),
  ];
  return (
    <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
      <Card className="overflow-hidden border-primary/20 bg-gradient-to-br from-primary/5 via-card to-accent/20">
        <CardContent className="grid gap-8 p-6 sm:p-10 lg:grid-cols-2 lg:items-center">
          <div className="space-y-5">
            <Badge variant="outline" className="gap-1.5 border-primary/30 bg-primary/5 text-primary">
              <Building2 className="h-3.5 w-3.5" aria-hidden />
              {t("home.landlordCta.eyebrow")}
            </Badge>
            <h2 className="font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">
              {t("home.landlordCta.title")}
            </h2>
            <p className="text-muted-foreground text-pretty">
              {t("home.landlordCta.description")}
            </p>
            <ul className="space-y-2 text-sm">
              {features.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-3">
              <Button asChild>
                <Link href="/register">
                  {t("home.landlordCta.startListing")}
                  <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/how-it-works#landlords">{t("home.landlordCta.guide")}</Link>
              </Button>
            </div>
          </div>
          <div
            className="relative aspect-[4/3] overflow-hidden rounded-[1.75rem] bg-[#d7d0c2] shadow-[0_28px_70px_-38px_rgba(20,45,34,.55)]"
            role="img"
            aria-label="Bright, contemporary residential interior"
            style={{ backgroundImage: "linear-gradient(0deg, rgba(12,34,25,.42), transparent 55%), url('https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?auto=format&fit=crop&w=1400&q=85')", backgroundSize: "cover", backgroundPosition: "center" }}
          >
            <div className="absolute bottom-5 left-5 right-5 text-white sm:bottom-7 sm:left-7">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/75">For property owners</p>
              <p className="mt-2 max-w-[15ch] font-display text-2xl font-semibold leading-tight sm:text-3xl">Put your property in the right hands.</p>
            </div>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}

// ─── How it works CTA section ────────────────────────────────────────
export function HomeHowItWorksCtaSection({
  hasTestimonials,
}: {
  hasTestimonials?: boolean;
}) {
  const { t } = useI18n();
  return (
    <section
      className={cn(
        "border-y border-border bg-card/30",
        hasTestimonials && "border-t-0",
      )}
    >
      <div className="mx-auto max-w-4xl px-4 py-16 text-center sm:px-6 lg:px-8">
        <h2 className="font-display text-2xl font-bold tracking-tight text-balance sm:text-3xl">
          {t("home.howItWorksCta.title")}
        </h2>
        <p className="mt-3 text-base text-muted-foreground text-pretty">
          {t("home.howItWorksCta.description")}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button asChild size="lg">
            <Link href="/search">
              <Search className="mr-2 h-4 w-4" aria-hidden />
              {t("home.howItWorksCta.browse")}
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href="/how-it-works">{t("home.howItWorksCta.howItWorks")}</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}

// ─── Testimonials section ────────────────────────────────────────────
type Testimonial = {
  id: string;
  quote: string;
  rating: number | null;
  authorName: string;
  authorRole: string | null;
  authorUniversity: string | null;
  authorLevel: string | null;
};

export function HomeTestimonialsSection({ testimonials }: { testimonials: Testimonial[] }) {
  const { t } = useI18n();
  if (!testimonials || testimonials.length === 0) return null;
  return (
    <section className="border-y border-border bg-card/30">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <SectionHeading
          eyebrow={t("home.testimonials.eyebrow")}
          title={t("home.testimonials.title")}
          description={t("home.testimonials.description")}
        />
        <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {testimonials.map((tm) => (
            <Card key={tm.id} className="flex flex-col">
              <CardContent className="flex flex-1 flex-col gap-3 p-5">
                {tm.rating && (
                  <div className="flex gap-0.5" aria-label={`${tm.rating} out of 5 stars`}>
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        className={cn("h-4 w-4", i < tm.rating! ? "fill-primary text-primary" : "text-muted-foreground/30")}
                        aria-hidden
                      />
                    ))}
                  </div>
                )}
                <blockquote className="flex-1 text-sm leading-relaxed text-pretty">
                  &ldquo;{tm.quote}&rdquo;
                </blockquote>
                <div className="space-y-0.5 border-t border-border pt-3">
                  <p className="text-sm font-semibold">{tm.authorName}</p>
                  <p className="text-xs text-muted-foreground">
                    {tm.authorRole === "student" && tm.authorUniversity
                      ? `${tm.authorRole}, ${tm.authorUniversity}${tm.authorLevel ? ` · ${tm.authorLevel}` : ""}`
                      : tm.authorRole === "landlord"
                        ? tm.authorRole
                        : tm.authorRole === "parent"
                          ? tm.authorRole
                          : tm.authorRole ?? ""}
                  </p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </section>
  );
}
