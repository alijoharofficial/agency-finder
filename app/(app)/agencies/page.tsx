import type { Metadata } from "next";
import { AgencyOverview } from "@/components/dashboard/agency-overview";

export const metadata: Metadata = { title: "Agency Finder" };

export default function AgenciesPage() {
  return <AgencyOverview />;
}
