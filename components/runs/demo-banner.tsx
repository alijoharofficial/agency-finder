import { KeyRound } from "lucide-react";
import Link from "next/link";

export function DemoBanner() {
  return (
    <div role="status" className="mb-6 flex flex-col gap-3 rounded-2xl border border-warning/30 bg-warning/8 p-4 sm:flex-row sm:items-center">
      <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-warning/15 text-warning">
        <KeyRound className="size-5" aria-hidden />
      </div>
      <div className="flex-1 text-sm">
        <p className="font-semibold">Google Places API key not connected — demo mode</p>
        <p className="text-muted-foreground">
          Runs use ~25 sample Kuala Lumpur agencies so you can try the full flow. Add <code className="rounded bg-muted px-1 py-0.5 text-xs">GOOGLE_PLACES_API_KEY</code> to go live.
        </p>
      </div>
      <Link href="/settings" className="text-sm font-medium text-link underline-offset-4 hover:underline">
        Open settings →
      </Link>
    </div>
  );
}
