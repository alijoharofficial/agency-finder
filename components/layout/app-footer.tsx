import { Tech24Mark } from "./brand";

export function AppFooter() {
  return (
    <footer className="border-t">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:px-6">
        <p>
          Resource Pitcher · by <Tech24Mark className="text-foreground" />
        </p>
        <p className="font-medium">
          <span className="text-gradient">Find the teams that need you, and pitch yourself.</span>
        </p>
      </div>
    </footer>
  );
}
