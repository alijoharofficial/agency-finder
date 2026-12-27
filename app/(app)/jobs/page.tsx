import type { Metadata } from "next";
import { JobsHome } from "@/components/jobs/jobs-home";

export const metadata: Metadata = { title: "Job Finder" };

export default function JobsPage() {
  return <JobsHome />;
}
