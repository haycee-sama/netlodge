import type { Metadata } from "next";
import { LoaderLab } from "@/components/shared/loader-lab";

export const metadata: Metadata = {
  title: "Loader Lab | NetLodge",
  description: "Explore experimental NetLodge loading animations and spinner concepts.",
  robots: { index: false, follow: false },
};

export default function LoaderLabPage() {
  return <LoaderLab />;
}
