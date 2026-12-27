import type { Metadata } from "next";
import { JobRunView } from "@/components/jobs/job-run-view";

export const metadata: Metadata = { title: "Job Finder run" };

export default async function JobRunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <JobRunView key={id} id={id} />;
}
