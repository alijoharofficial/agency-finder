import { Tech24Mark } from "./brand";

export function AppFooter() {
  return (
    <footer className="border-t">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:px-6">
        <p>
          TECH24 Agency Finder · by <Tech24Mark className="text-foreground" />
        </p>
        <p className="font-medium">
          <span className="text-gradient">Connecting to the world</span>
        </p>
      </div>
    </footer>
  );
}
