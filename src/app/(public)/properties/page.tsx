import type { Metadata } from "next";
import { PropertiesPage } from "./properties-page";

export const metadata: Metadata = {
  title: "Browse published properties",
  description:
    "Browse published student accommodation listings on NetLodge. Filter by university, search by area, check each listing's verification status, and compare available rooms.",
  alternates: { canonical: "/properties" },
  openGraph: {
    title: "Browse published properties · NetLodge",
    description:
      "Browse published student accommodation listings on NetLodge. Filter by university, check each listing's verification status, and compare available rooms.",
    url: "/properties",
  },
};

export default function Page() {
  return <PropertiesPage />;
}
