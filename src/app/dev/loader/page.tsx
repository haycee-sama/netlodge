import { NetLodgeLoader } from "@/components/shared/netlodge-loader";

export default function LoaderDemoPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-10 p-8">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold">NetLodge Loader — Option C (Orbit)</h1>
        <p className="text-sm text-muted-foreground max-w-2xl">
          The NetLodge mark sits centered and static while a thin emerald arc orbits around it
          in a continuous 1.4-second rotation. Default variant for all loading states.
          Compare with the other two variants below.
        </p>
      </header>

      {/* ─── Option C (default) — orbit ─── */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Option C — Orbit (default)</h2>
          <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
            Active
          </span>
        </div>
        <div className="flex flex-wrap items-end gap-8 rounded-lg border bg-card p-8">
          {[
            { size: 24, label: "24px (button)" },
            { size: 48, label: "48px (card)" },
            { size: 96, label: "96px (page)" },
            { size: 200, label: "200px (splash)" },
          ].map(({ size, label }) => (
            <div key={size} className="flex flex-col items-center gap-2">
              <NetLodgeLoader size={size} variant="orbit" label="Loading" />
              <span className="text-xs text-muted-foreground">{label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* ─── Option D — breathe ─── */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Option D — Breathe (previous default)</h2>
        <div className="flex flex-wrap items-end gap-8 rounded-lg border bg-card p-8">
          {[
            { size: 24, label: "24px" },
            { size: 48, label: "48px" },
            { size: 96, label: "96px" },
          ].map(({ size, label }) => (
            <div key={size} className="flex flex-col items-center gap-2">
              <NetLodgeLoader size={size} variant="breathe" label="Loading" />
              <span className="text-xs text-muted-foreground">{label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* ─── Bonus — draw ─── */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Draw — N strokes animate</h2>
        <div className="flex flex-wrap items-end gap-8 rounded-lg border bg-card p-8">
          {[
            { size: 48, label: "48px" },
            { size: 96, label: "96px" },
            { size: 160, label: "160px" },
          ].map(({ size, label }) => (
            <div key={size} className="flex flex-col items-center gap-2">
              <NetLodgeLoader size={size} variant="draw" label="Loading" useFullMark={false} />
              <span className="text-xs text-muted-foreground">{label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* ─── Static (reduced-motion fallback) ─── */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Static (reduced-motion fallback)</h2>
        <div className="flex flex-wrap items-center gap-8 rounded-lg border bg-card p-8">
          <div className="flex flex-col items-center gap-2">
            <NetLodgeLoader size={48} variant="orbit" static label="Loading" />
            <span className="text-xs text-muted-foreground">orbit · static</span>
          </div>
          <div className="flex flex-col items-center gap-2">
            <NetLodgeLoader size={96} variant="orbit" static label="Loading" />
            <span className="text-xs text-muted-foreground">orbit · static</span>
          </div>
          <div className="flex flex-col items-center gap-2">
            <NetLodgeLoader size={48} variant="breathe" static label="Loading" />
            <span className="text-xs text-muted-foreground">breathe · static</span>
          </div>
        </div>
      </section>

      {/* ─── On a coloured surface ─── */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">On brand surfaces</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-wrap items-center gap-6 rounded-lg bg-primary p-8">
            <NetLodgeLoader size={48} variant="orbit" label="Loading" />
            <NetLodgeLoader size={96} variant="orbit" label="Loading" />
            <span className="self-start text-xs text-primary-foreground/80">Primary emerald</span>
          </div>
          <div className="flex flex-wrap items-center gap-6 rounded-lg bg-foreground p-8">
            <NetLodgeLoader size={48} variant="orbit" label="Loading" />
            <NetLodgeLoader size={96} variant="orbit" label="Loading" />
            <span className="self-start text-xs text-background/80">Foreground / dark</span>
          </div>
        </div>
      </section>
    </div>
  );
}
