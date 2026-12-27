import type { Metadata } from "next";
import { HistoryList } from "@/components/runs/history-list";

export const metadata: Metadata = { title: "History" };

export default function HistoryPage() {
  return <HistoryList />;
}
