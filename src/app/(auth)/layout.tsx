import * as React from "react";
import Link from "next/link";
import { ArrowRight, BadgeCheck, Building2, ShieldCheck, Sparkles } from "lucide-react";
import { Logo } from "@/components/shared/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_10%_10%,rgba(212,170,92,.12),transparent_26%),linear-gradient(145deg,#f4f3eb_0%,#f8faf8_48%,#edf4ef_100%)] p-2 sm:p-4">
      <main className="mx-auto grid min-h-[calc(100vh-1rem)] max-w-[1440px] overflow-hidden rounded-[1.8rem] border border-emerald-950/10 bg-background shadow-[0_32px_100px_-44px_rgba(8,38,31,.42)] sm:min-h-[calc(100vh-2rem)] lg:grid-cols-[1.04fr_.96fr]">
        <section className="relative hidden min-h-full overflow-hidden bg-[radial-gradient(ellipse_at_82%_12%,rgba(225,177,94,.25),transparent_28%),linear-gradient(145deg,#102b27_0%,#17483c_56%,#1d3b34_100%)] p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14">
          <div aria-hidden className="pointer-events-none absolute -right-28 -top-24 h-[30rem] w-[30rem] rounded-full border border-white/10" />
          <div aria-hidden className="pointer-events-none absolute -right-10 top-20 h-72 w-72 rounded-full border border-white/10" />
          <div aria-hidden className="pointer-events-none absolute bottom-12 left-8 h-40 w-64 rounded-full bg-amber-300/10 blur-3xl" />
          <Link href="/" aria-label="NetLodge home" className="relative inline-flex w-fit rounded-xl bg-white/95 px-4 py-2.5 shadow-sm"><Logo /></Link>
          <div className="relative max-w-xl space-y-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[.2em] text-emerald-50"><Sparkles className="h-3.5 w-3.5 text-amber-200" /> A better way to find your place</div>
            <div className="space-y-4">
              <h1 className="font-display text-5xl font-bold leading-[1.04] tracking-[-.045em] xl:text-6xl">Find a place to <span className="text-amber-200">belong.</span></h1>
              <p className="max-w-lg text-base leading-8 text-emerald-50/75">Discover accommodation, connect with property teams and manage every step through one considered experience.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-white/15 bg-white/[.07] p-4"><Building2 className="h-5 w-5 text-amber-200" /><p className="mt-3 text-sm font-semibold">Spaces that fit</p><p className="mt-1 text-xs leading-5 text-emerald-50/65">Explore listings around the places that matter to you.</p></div>
              <div className="rounded-2xl border border-white/15 bg-white/[.07] p-4"><ShieldCheck className="h-5 w-5 text-amber-200" /><p className="mt-3 text-sm font-semibold">A clearer journey</p><p className="mt-1 text-xs leading-5 text-emerald-50/65">Keep bookings, conversations and account activity together.</p></div>
            </div>
          </div>
          <div className="relative flex items-center justify-between gap-4 border-t border-white/15 pt-5 text-xs text-emerald-50/60"><span>NetLodge · Accommodation, connected.</span><span className="inline-flex items-center gap-1.5"><BadgeCheck className="h-3.5 w-3.5 text-amber-200" /> One connected workspace</span></div>
        </section>

        <section className="relative flex min-w-0 flex-col justify-center px-4 py-8 sm:px-8 sm:py-10 lg:px-10 xl:px-16">
          <div className="mb-8 flex items-center justify-between lg:hidden">
            <Link href="/" aria-label="NetLodge home" className="rounded-lg bg-background px-3 py-2 shadow-sm"><Logo /></Link>
            <Link href="/" className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition hover:text-foreground">Home <ArrowRight className="h-3.5 w-3.5" /></Link>
          </div>
          <div className="mx-auto w-full max-w-md">{children}</div>
          <div className="mx-auto mt-8 flex w-full max-w-md items-center justify-between gap-3 text-xs text-muted-foreground"><span>Secure account access</span><Link href="/" className="font-medium transition hover:text-foreground">Explore NetLodge</Link></div>
        </section>
      </main>
    </div>
  );
}
