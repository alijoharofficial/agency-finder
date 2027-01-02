import type { Metadata } from "next";
import { DncView } from "@/components/dnc/dnc-view";

export const metadata: Metadata = { title: "Do Not Contact" };

export default function DoNotContactPage() {
  return <DncView />;
}
