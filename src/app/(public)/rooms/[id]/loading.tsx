import { NetLodgeLoader } from "@/components/shared/netlodge-loader";
import { Skeleton } from "@/components/ui/skeleton";

export default function RoomDetailLoading() {
  return (
    <div className="mx-auto max-w-[88rem] px-4 py-8 sm:px-6 lg:px-10" aria-label="Loading room details">
      <div className="mb-6 flex items-center gap-3">
        <NetLodgeLoader size={30} variant="orbit" label="Loading room" />
        <p className="text-sm font-medium text-muted-foreground">Getting the room ready</p>
      </div>
      <div className="grid gap-3 md:grid-cols-5">
        <Skeleton className="aspect-[4/3] rounded-2xl md:col-span-3 md:row-span-2" />
        <Skeleton className="aspect-[4/3] rounded-2xl md:col-span-2" />
        <Skeleton className="aspect-[4/3] rounded-2xl md:col-span-2" />
      </div>
      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <Skeleton className="h-9 w-2/3" />
          <Skeleton className="h-5 w-1/3" />
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-40 w-full rounded-2xl" />
        </div>
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
    </div>
  );
}
