import { NetLodgeLoader } from "@/components/shared/netlodge-loader";

export default function Loading() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <NetLodgeLoader variant="full" message="Finding your place…" />
    </div>
  );
}
