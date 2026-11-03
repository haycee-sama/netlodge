import { NetLodgeLoader } from "@/components/shared/netlodge-loader";

export default function LoaderDemoPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-8 p-8">
      <h1 className="text-2xl font-bold">NetLodge Loader Demo</h1>
      <p className="text-sm text-muted-foreground">All sizes, all states. Check with prefers-reduced-motion enabled.</p>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Sizes</h2>
        <div className="flex flex-wrap items-end gap-8 rounded-lg border p-6">
          <div className="flex flex-col items-center gap-2">
            <NetLodgeLoader size={24} label="Loading" />
            <span className="text-xs text-muted-foreground">24px (button)</span>
          </div>
          <div className="flex flex-col items-center gap-2">
            <NetLodgeLoader size={48} label="Loading" />
            <span className="text-xs text-muted-foreground">48px (card)</span>
          </div>
          <div className="flex flex-col items-center gap-2">
            <NetLodgeLoader size={96} label="Loading" />
            <span className="text-xs text-muted-foreground">96px (page)</span>
          </div>
          <div className="flex flex-col items-center gap-2">
            <NetLodgeLoader size={200} label="Loading" />
            <span className="text-xs text-muted-foreground">200px (splash)</span>
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Static (reduced-motion fallback)</h2>
        <div className="flex items-center gap-8 rounded-lg border p-6">
          <NetLodgeLoader size={48} static label="Loading" />
          <NetLodgeLoader size={96} static label="Loading" />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Fullscreen</h2>
        <div className="rounded-lg border p-6">
          <p className="text-sm text-muted-foreground">Fullscreen overlay renders on a semi-transparent background.</p>
        </div>
      </section>
    </div>
  );
}
