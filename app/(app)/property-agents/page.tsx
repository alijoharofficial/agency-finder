import type { Metadata } from "next";
import { PropertyHome } from "@/components/property/property-home";

export const metadata: Metadata = { title: "Property Agent Finder" };

export default function PropertyAgentsPage() {
  return <PropertyHome />;
}
