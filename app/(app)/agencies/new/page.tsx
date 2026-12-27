import type { Metadata } from "next";
import { NewSearchForm } from "@/components/search/new-search-form";

export const metadata: Metadata = { title: "New search" };

export default function NewSearchPage() {
  return <NewSearchForm />;
}
