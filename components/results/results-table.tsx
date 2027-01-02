"use client";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Inbox,
  MapPinned,
  Search,
  Star,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { defaultSort } from "@/lib/pipeline/clean";
import { downloadUrl } from "@/lib/client";
import { leadScore } from "@/lib/enrich/score";
import type { Agency, DmEmailStatus, EmailInfo, EmailType, LeadStatus } from "@/lib/types";
import { LEAD_STATUS_LABEL, LEAD_STATUSES } from "@/lib/types";
import { cn, hostname } from "@/lib/utils";
import { DncNote } from "@/components/dnc/dnc-note";

type SortKey = "default" | "name" | "distance" | "rating" | "reviews" | "score";
type SortDir = "asc" | "desc";

const PAGE = 100;

export function ResultsTable({
  runId,
  places,
  statuses,
  onStatusChange,
  live,
  scanning,
}: {
  runId: string;
  places: Agency[];
  statuses: Record<string, LeadStatus>;
  onStatusChange: (placeId: string, status: LeadStatus) => void;
  live?: boolean;
  /** A website scan is in progress (main run or "Scan emails"). */
  scanning?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"email" | "noEmail">("email");
  const [emailType, setEmailType] = useState<"all" | EmailType>("all");
  const [minRating, setMinRating] = useState(0);
  const [maxDistance, setMaxDistance] = useState(0);
  const [statusFilter, setStatusFilter] = useState<"all" | LeadStatus>("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "default", dir: "asc" });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [verifiedExport, setVerifiedExport] = useState(false);
  const [hasDmEmail, setHasDmEmail] = useState(false);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [minScore, setMinScore] = useState(0);
  const [limit, setLimit] = useState(PAGE);

  const withEmailCount = useMemo(() => places.filter((p) => p.emails.length > 0).length, [places]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = places.filter((p) => {
      // Main list: rows with a valid email. The rest only under the "No email" view.
      if (view === "email" ? !p.emails.length : p.emails.length > 0) return false;
      if (emailType !== "all" && !p.emails.some((e) => e.type === emailType)) return false;
      if (minRating && (p.rating ?? 0) < minRating) return false;
      if (maxDistance && p.distanceKm > maxDistance) return false;
      if (statusFilter !== "all" && (statuses[p.placeId] ?? "new") !== statusFilter) return false;
      if (hasDmEmail && !p.dm?.email) return false;
      if (verifiedOnly && p.dm?.status !== "verified") return false;
      if (minScore && leadScore(p) < minScore) return false;
      if (q) {
        const hay = `${p.name} ${p.address} ${p.website ?? ""} ${p.emails.map((e) => e.address).join(" ")} ${p.phone ?? ""} ${p.dm?.name ?? ""} ${p.dm?.title ?? ""} ${p.dm?.email ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const dir = sort.dir === "asc" ? 1 : -1;
    const cmp: Record<SortKey, (a: Agency, b: Agency) => number> = {
      default: defaultSort,
      name: (a, b) => a.name.localeCompare(b.name) * dir,
      distance: (a, b) => (a.distanceKm - b.distanceKm) * dir,
      rating: (a, b) => ((a.rating ?? 0) - (b.rating ?? 0)) * dir,
      reviews: (a, b) => ((a.reviewCount ?? 0) - (b.reviewCount ?? 0)) * dir,
      score: (a, b) => (leadScore(a) - leadScore(b)) * dir,
    };
    return out.sort(cmp[sort.key]);
  }, [places, query, view, emailType, minRating, maxDistance, statusFilter, statuses, sort, hasDmEmail, verifiedOnly, minScore]);

  const visible = filtered.slice(0, limit);
  const allVisibleSelected = visible.length > 0 && visible.every((p) => selected.has(p.placeId));
  const someSelected = visible.some((p) => selected.has(p.placeId));
  const filtersActive = Boolean(query || emailType !== "all" || minRating || maxDistance || statusFilter !== "all" || hasDmEmail || verifiedOnly || minScore);

  function toggleSort(key: SortKey) {
    setSort((s) =>
      s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" || key === "distance" ? "asc" : "desc" },
    );
  }

  function toggleAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) visible.forEach((p) => next.delete(p.placeId));
      else visible.forEach((p) => next.add(p.placeId));
      return next;
    });
  }

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function resetFilters() {
    setQuery("");
    setEmailType("all");
    setMinRating(0);
    setMaxDistance(0);
    setStatusFilter("all");
    setHasDmEmail(false);
    setVerifiedOnly(false);
    setMinScore(0);
  }

  const selectedIds = [...selected];
  const exportOpts = { view, verifiedOnly: verifiedExport, ids: selectedIds.length ? selectedIds : undefined };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, address, email, website…" className="pl-9" aria-label="Search results" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 lg:flex">
          <Select aria-label="Email type" value={emailType} onChange={(e) => setEmailType(e.target.value as typeof emailType)} className="lg:w-40">
            <option value="all">Any email type</option>
            <option value="same-domain">Same-domain</option>
            <option value="free-mail">Free-mail</option>
            <option value="other">Other</option>
          </Select>
          <Select aria-label="Minimum rating" value={minRating} onChange={(e) => setMinRating(Number(e.target.value))} className="lg:w-32">
            <option value={0}>Any rating</option>
            <option value={3.5}>3.5+ ★</option>
            <option value={4}>4.0+ ★</option>
            <option value={4.5}>4.5+ ★</option>
          </Select>
          <Select aria-label="Maximum distance" value={maxDistance} onChange={(e) => setMaxDistance(Number(e.target.value))} className="lg:w-32">
            <option value={0}>Any distance</option>
            {[2, 5, 10, 15, 25].map((d) => (
              <option key={d} value={d}>
                ≤ {d} km
              </option>
            ))}
          </Select>
          <Select aria-label="Minimum lead score" value={minScore} onChange={(e) => setMinScore(Number(e.target.value))} className="lg:w-36">
            <option value={0}>Any lead score</option>
            {[40, 50, 60, 70, 80].map((v) => (
              <option key={v} value={v}>
                Score ≥ {v}
              </option>
            ))}
          </Select>
          <Select aria-label="Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)} className="lg:w-36">
            <option value="all">Any status</option>
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {LEAD_STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div role="tablist" aria-label="Email" className="inline-flex rounded-xl border bg-muted/40 p-1 text-sm">
          {(
            [
              ["email", `With email (${withEmailCount})`],
              ["noEmail", `No email (${places.length - withEmailCount})`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              role="tab"
              type="button"
              aria-selected={view === k}
              onClick={() => setView(k)}
              className={cn("rounded-lg px-3 py-1 font-medium transition-colors", view === k ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <Switch id="has-dm" checked={hasDmEmail} onCheckedChange={setHasDmEmail} />
          <Label htmlFor="has-dm">Has decision-maker email</Label>
        </div>
        <div className="flex items-center gap-2">
          <Switch id="verified-only" checked={verifiedOnly} onCheckedChange={setVerifiedOnly} />
          <Label htmlFor="verified-only">Verified only</Label>
        </div>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          Showing <strong className="text-foreground">{filtered.length}</strong> of {places.length}
          {selected.size > 0 && (
            <>
              {" "}
              · <strong className="text-foreground">{selected.size}</strong> selected{" "}
              <button className="text-link underline-offset-2 hover:underline" onClick={() => setSelected(new Set())}>
                clear
              </button>
            </>
          )}
        </p>
        {filtersActive && (
          <Button variant="ghost" size="sm" onClick={resetFilters}>
            <X /> Reset filters
          </Button>
        )}
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <div className="flex items-center gap-2 pr-2">
            <Checkbox id="verified-export" checked={verifiedExport} onCheckedChange={(v) => setVerifiedExport(v === true)} />
            <Label htmlFor="verified-export" className="text-sm font-normal">
              Verified decision-makers only
            </Label>
          </div>
          <Button asChild size="sm" variant="default">
            <a href={downloadUrl(runId, "xlsx", exportOpts)} download onClick={() => toast.success("Preparing Excel export…")}>
              <FileSpreadsheet /> Excel{selected.size ? ` (${selected.size})` : ""}
            </a>
          </Button>
          <Button asChild size="sm" variant="outline">
            <a href={downloadUrl(runId, "csv", exportOpts)} download>
              <FileText /> CSV{selected.size ? ` (${selected.size})` : ""}
            </a>
          </Button>
          <DncNote tool="agencies" runId={runId} />
        </div>
      </div>

      {places.length === 0 ? (
        <div className="rounded-2xl border border-dashed">
          <EmptyState
            icon={live ? Search : Inbox}
            title={live ? "Results will appear here" : "No agencies in this run"}
            description={live ? "Agencies show up as soon as the first searches return." : "Try a larger radius, different keywords, or turn off “Skip agencies from previous runs”."}
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed">
          <EmptyState icon={Search} title="No matches" description="No rows match the current filters." action={<Button variant="outline" onClick={resetFilters}>Reset filters</Button>} />
        </div>
      ) : (
        <>
          {/* Desktop / tablet table */}
          <div className="hidden overflow-x-auto rounded-2xl border bg-card md:block">
            <table className="w-full min-w-[2300px] text-sm">
              <caption className="sr-only">Agencies found</caption>
              <thead className="sticky top-0 z-10 bg-muted/70 text-left text-xs uppercase tracking-wide text-muted-foreground backdrop-blur">
                <tr>
                  <th scope="col" className="w-10 px-3 py-3">
                    <Checkbox
                      aria-label="Select all visible rows"
                      checked={allVisibleSelected ? true : someSelected ? "indeterminate" : false}
                      onCheckedChange={toggleAll}
                    />
                  </th>
                  <SortTh label="Agency" k="name" sort={sort} onSort={toggleSort} />
                  <th scope="col" className="px-3 py-3 font-medium">Address</th>
                  <SortTh label="Dist." k="distance" sort={sort} onSort={toggleSort} className="text-right" />
                  <th scope="col" className="px-3 py-3 font-medium">Phone</th>
                  <th scope="col" className="px-3 py-3 font-medium">Website</th>
                  <th scope="col" className="px-3 py-3 font-medium">Email(s)</th>
                  <th scope="col" className="px-3 py-3 font-medium">Type</th>
                  <SortTh label="Score" k="score" sort={sort} onSort={toggleSort} className="text-right" />
                  <th scope="col" className="px-3 py-3 font-medium">Contact name</th>
                  <th scope="col" className="px-3 py-3 font-medium">Title</th>
                  <th scope="col" className="px-3 py-3 font-medium">LinkedIn</th>
                  <th scope="col" className="px-3 py-3 font-medium">Decision-maker email</th>
                  <th scope="col" className="px-3 py-3 font-medium">Email status</th>
                  <th scope="col" className="px-3 py-3 font-medium">Source</th>
                  <th scope="col" className="px-3 py-3 font-medium">Generic email</th>
                  <th scope="col" className="px-3 py-3 font-medium">Social</th>
                  <SortTh label="Rating" k="rating" sort={sort} onSort={toggleSort} className="text-right" />
                  <SortTh label="Reviews" k="reviews" sort={sort} onSort={toggleSort} className="text-right" />
                  <th scope="col" className="px-3 py-3 font-medium">Map</th>
                  <th scope="col" className="px-3 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                <AnimatePresence initial={false}>
                  {visible.map((p) => (
                    <motion.tr
                      key={p.placeId}
                      layout="position"
                      initial={{ opacity: 0, backgroundColor: "rgba(0,194,255,0.10)" }}
                      animate={{ opacity: 1, backgroundColor: "rgba(0,194,255,0)" }}
                      transition={{ duration: 0.8 }}
                      className={cn("group transition-colors hover:!bg-muted/50", selected.has(p.placeId) && "!bg-brand-accent/5")}
                    >
                      <td className="px-3 py-3 align-top">
                        <Checkbox aria-label={`Select ${p.name}`} checked={selected.has(p.placeId)} onCheckedChange={() => toggleOne(p.placeId)} />
                      </td>
                      <td className="max-w-[220px] px-3 py-3 align-top">
                        <p className="font-medium leading-snug">{p.name}</p>
                        <ScanNote p={p} />
                      </td>
                      <td className="max-w-[240px] px-3 py-3 align-top text-muted-foreground">
                        <p className="line-clamp-2" title={p.address}>
                          {p.address}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-right align-top tabular-nums">{p.distanceKm.toFixed(1)}</td>
                      <td className="whitespace-nowrap px-3 py-3 align-top">
                        {p.phone ? (
                          <a className="hover:text-link" href={`tel:${p.intlPhone ?? p.phone}`}>
                            {p.phone}
                          </a>
                        ) : (
                          <Dash />
                        )}
                      </td>
                      <td className="max-w-[180px] px-3 py-3 align-top">
                        {p.website ? (
                          <a href={p.website} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 text-link hover:underline">
                            <span className="truncate">{hostname(p.website)}</span>
                            <ExternalLink className="size-3 shrink-0" aria-hidden />
                          </a>
                        ) : (
                          <Dash />
                        )}
                      </td>
                      <td className="px-3 py-3 align-top">
                        <EmailList p={p} scanning={Boolean(scanning)} />
                      </td>
                      <td className="px-3 py-3 align-top">
                        <EmailTypeBadge emails={p.emails} />
                      </td>
                      <td className="px-3 py-3 text-right align-top">
                        <ScoreChip score={leadScore(p)} />
                      </td>
                      <td className="max-w-[180px] px-3 py-3 align-top font-medium">{p.dm?.name ?? <Dash />}</td>
                      <td className="max-w-[180px] px-3 py-3 align-top text-muted-foreground">{p.dm?.title ?? <Dash />}</td>
                      <td className="px-3 py-3 align-top">
                        {p.dm?.linkedin ? (
                          <a
                            href={p.dm.linkedin}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="grid size-6 place-items-center rounded-md bg-[#0a66c2] text-[10px] font-bold text-white transition-transform hover:scale-110"
                            aria-label={`LinkedIn of ${p.dm.name ?? p.name}`}
                            title={p.dm.linkedin.includes("/company/") ? "Company page" : "Person profile"}
                          >
                            in
                          </a>
                        ) : (
                          <Dash />
                        )}
                      </td>
                      <td className="px-3 py-3 align-top">{p.dm?.email ? <CopyEmail email={p.dm.email} /> : <Dash />}</td>
                      <td className="px-3 py-3 align-top">{p.dm ? <DmStatusBadge status={p.dm.status} title={p.dm.steps.join("\n")} /> : <Dash />}</td>
                      <td className="px-3 py-3 align-top text-xs capitalize text-muted-foreground">{p.dm?.source ?? <Dash />}</td>
                      <td className="px-3 py-3 align-top">{p.dm?.genericEmail ? <CopyEmail email={p.dm.genericEmail} /> : <Dash />}</td>
                      <td className="px-3 py-3 align-top">
                        <Socials p={p} />
                      </td>
                      <td className="px-3 py-3 text-right align-top tabular-nums">
                        {p.rating ? (
                          <span className="inline-flex items-center gap-1">
                            {p.rating.toFixed(1)} <Star className="size-3 fill-warning text-warning" aria-hidden />
                          </span>
                        ) : (
                          <Dash />
                        )}
                      </td>
                      <td className="px-3 py-3 text-right align-top tabular-nums">{p.reviewCount ?? <Dash />}</td>
                      <td className="px-3 py-3 align-top">
                        {p.mapsUrl ? (
                          <a href={p.mapsUrl} target="_blank" rel="noopener noreferrer" className="inline-grid size-8 place-items-center rounded-lg hover:bg-muted" aria-label={`Open ${p.name} in Google Maps`}>
                            <MapPinned className="size-4 text-link" />
                          </a>
                        ) : (
                          <Dash />
                        )}
                      </td>
                      <td className="px-3 py-3 align-top">
                        <StatusSelect value={statuses[p.placeId] ?? "new"} onChange={(s) => onStatusChange(p.placeId, s)} name={p.name} />
                      </td>
                    </motion.tr>
                  ))}
                </AnimatePresence>
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <ul className="space-y-3 md:hidden">
            {visible.map((p) => (
              <motion.li key={p.placeId} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={cn("rounded-2xl border bg-card p-4", selected.has(p.placeId) && "border-ring/50")}>
                <div className="flex items-start gap-3">
                  <Checkbox className="mt-1" aria-label={`Select ${p.name}`} checked={selected.has(p.placeId)} onCheckedChange={() => toggleOne(p.placeId)} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-medium leading-snug">{p.name}</p>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{p.distanceKm.toFixed(1)} km</span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{p.address}</p>
                    <div className="mt-3 space-y-2">
                      <EmailList p={p} scanning={Boolean(scanning)} />
                      {p.dm?.name && (
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-medium">{p.dm.name}</span>
                          {p.dm.title && <span className="text-muted-foreground">{p.dm.title}</span>}
                          {p.dm.email && <CopyEmail email={p.dm.email} />}
                          <DmStatusBadge status={p.dm.status} />
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <ScoreChip score={leadScore(p)} />
                        <EmailTypeBadge emails={p.emails} />
                        {p.rating && (
                          <span className="inline-flex items-center gap-1">
                            {p.rating.toFixed(1)} <Star className="size-3 fill-warning text-warning" aria-hidden /> ({p.reviewCount ?? 0})
                          </span>
                        )}
                        {p.phone && (
                          <a href={`tel:${p.intlPhone ?? p.phone}`} className="text-link">
                            {p.phone}
                          </a>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {p.website && (
                          <a href={p.website} target="_blank" rel="noopener noreferrer" className="truncate text-sm text-link">
                            {hostname(p.website)}
                          </a>
                        )}
                        <Socials p={p} />
                        {p.mapsUrl && (
                          <a href={p.mapsUrl} target="_blank" rel="noopener noreferrer" aria-label="Google Maps" className="ml-auto">
                            <MapPinned className="size-4 text-link" />
                          </a>
                        )}
                      </div>
                      <StatusSelect value={statuses[p.placeId] ?? "new"} onChange={(s) => onStatusChange(p.placeId, s)} name={p.name} />
                    </div>
                  </div>
                </div>
              </motion.li>
            ))}
          </ul>

          {filtered.length > limit && (
            <div className="flex justify-center">
              <Button variant="outline" onClick={() => setLimit((l) => l + PAGE)}>
                Show more ({filtered.length - limit} remaining)
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SortTh({
  label,
  k,
  sort,
  onSort,
  className,
}: {
  label: string;
  k: SortKey;
  sort: { key: SortKey; dir: SortDir };
  onSort: (k: SortKey) => void;
  className?: string;
}) {
  const active = sort.key === k;
  const Icon = active ? (sort.dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th scope="col" className={cn("px-3 py-3 font-medium", className)} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button onClick={() => onSort(k)} className={cn("inline-flex items-center gap-1 rounded uppercase hover:text-foreground", active && "text-foreground")}>
        {label}
        <Icon className="size-3" aria-hidden />
      </button>
    </th>
  );
}

const Dash = () => <span className="text-muted-foreground/60">—</span>;

/** Why there is no email, shown in place of the address list. */
function noEmailReason(p: Agency, scanning: boolean): { text: string; tone: "muted" | "warn" | "info" } {
  if (!p.website) return { text: "No website", tone: "muted" };
  if (p.scan === "pending") return scanning ? { text: "Waiting for scan…", tone: "info" } : { text: "Not scanned — use “Scan emails”", tone: "info" };
  const reason = p.rejectedEmails?.length ? `email rejected: ${p.rejectedEmails[0].address} — ${p.rejectedEmails[0].reason}` : (p.site?.reason ?? p.scanNote ?? (p.scan === "done" ? "no email on site" : "site unreachable"));
  return { text: reason.charAt(0).toUpperCase() + reason.slice(1), tone: p.scan === "done" ? "muted" : "warn" };
}

function EmailList({ p, scanning }: { p: Agency; scanning: boolean }) {
  const emails: EmailInfo[] = p.emails;
  if (!emails.length) {
    const r = noEmailReason(p, scanning);
    const pages = p.site?.pagesChecked.length;
    return (
      <span
        className={cn("text-xs", r.tone === "warn" ? "text-warning" : r.tone === "info" ? "text-link" : "text-muted-foreground")}
        title={pages ? `${pages} page(s) checked${p.site?.httpStatus ? ` · HTTP ${p.site.httpStatus}` : ""}` : undefined}
      >
        {r.text}
        {pages ? <span className="text-muted-foreground/70"> · {pages}p</span> : null}
      </span>
    );
  }
  return (
    <ul className="space-y-1">
      {emails.slice(0, 4).map((e) => (
        <li key={e.address}>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(e.address);
                toast.success(`Copied ${e.address}`);
              } catch {
                toast.error("Couldn't access the clipboard");
              }
            }}
            className={cn(
              "group/email inline-flex max-w-[240px] items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left font-mono text-xs transition-colors hover:bg-brand-accent/10",
              e.mxValid === false && "text-danger line-through decoration-danger/50",
            )}
            title={e.mxValid === false ? "Domain has no mail server (MX)" : "Click to copy"}
          >
            <span className="truncate">{e.address}</span>
            <Copy className="size-3 shrink-0 opacity-0 transition-opacity group-hover/email:opacity-100" aria-hidden />
          </button>
        </li>
      ))}
      {emails.length > 4 && <li className="px-1.5 text-xs text-muted-foreground">+{emails.length - 4} more</li>}
    </ul>
  );
}

function CopyEmail({ email }: { email: string }) {
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(email);
          toast.success(`Copied ${email}`);
        } catch {
          toast.error("Couldn't access the clipboard");
        }
      }}
      className="group/email inline-flex max-w-[240px] items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left font-mono text-xs transition-colors hover:bg-brand-accent/10"
      title="Click to copy"
    >
      <span className="truncate">{email}</span>
      <Copy className="size-3 shrink-0 opacity-0 transition-opacity group-hover/email:opacity-100" aria-hidden />
    </button>
  );
}

const DM_STATUS: Record<DmEmailStatus, { label: string; variant: "success" | "accent" | "warning" | "outline" | "danger" }> = {
  verified: { label: "Verified", variant: "success" },
  likely: { label: "Likely", variant: "accent" },
  unverified_guess: { label: "Unverified guess", variant: "warning" },
  generic: { label: "Generic", variant: "outline" },
  none: { label: "None", variant: "danger" },
};

function DmStatusBadge({ status, title }: { status: DmEmailStatus; title?: string }) {
  const m = DM_STATUS[status];
  return (
    <Badge variant={m.variant} title={title}>
      {m.label}
    </Badge>
  );
}

function ScoreChip({ score }: { score: number }) {
  const tone = score >= 70 ? "bg-success/12 text-success" : score >= 45 ? "bg-brand-accent/15 text-link" : "bg-muted text-muted-foreground";
  return (
    <span className={cn("inline-flex min-w-9 justify-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums", tone)} title="Lead score (0–100)">
      {score}
    </span>
  );
}

const TYPE_META: Record<EmailType, { label: string; variant: "success" | "warning" | "outline" }> = {
  "same-domain": { label: "Same-domain", variant: "success" },
  "free-mail": { label: "Free-mail", variant: "warning" },
  other: { label: "Other", variant: "outline" },
};

function EmailTypeBadge({ emails }: { emails: EmailInfo[] }) {
  const e = emails[0];
  if (!e) return <Dash />;
  const meta = TYPE_META[e.type];
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Badge variant={meta.variant}>{meta.label}</Badge>
      {e.mxValid === false && <Badge variant="danger">No MX</Badge>}
    </span>
  );
}

function ScanNote({ p }: { p: Agency }) {
  if (p.scan === "blocked") return <p className="mt-0.5 text-xs text-warning">Scan blocked: {p.scanNote ?? "robots.txt"}</p>;
  if (p.scan === "failed") return <p className="mt-0.5 text-xs text-muted-foreground">{p.scanNote ?? "Site unreachable"}</p>;
  return null;
}

function Socials({ p }: { p: Agency }) {
  const items = [
    { href: p.socials.linkedin, label: "LinkedIn", glyph: "in", cls: "bg-[#0a66c2]" },
    { href: p.socials.facebook, label: "Facebook", glyph: "f", cls: "bg-[#1877f2]" },
    { href: p.socials.instagram, label: "Instagram", glyph: "ig", cls: "bg-gradient-to-br from-[#f58529] via-[#dd2a7b] to-[#8134af]" },
  ].filter((i) => i.href);
  if (!items.length) return <Dash />;
  return (
    <span className="inline-flex gap-1">
      {items.map((i) => (
        <a
          key={i.label}
          href={i.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${p.name} on ${i.label}`}
          title={i.label}
          className={cn("grid size-6 place-items-center rounded-md text-[10px] font-bold text-white transition-transform hover:scale-110", i.cls)}
        >
          {i.glyph}
        </a>
      ))}
    </span>
  );
}

const STATUS_STYLE: Record<LeadStatus, string> = {
  new: "",
  sent: "[&_select]:border-brand-accent/50 [&_select]:bg-brand-accent/8",
  replied: "[&_select]:border-success/50 [&_select]:bg-success/8",
  not_interested: "[&_select]:border-danger/40 [&_select]:bg-danger/5 [&_select]:text-muted-foreground",
};

function StatusSelect({ value, onChange, name }: { value: LeadStatus; onChange: (s: LeadStatus) => void; name: string }) {
  return (
    <Select
      aria-label={`Status for ${name}`}
      value={value}
      onChange={(e) => onChange(e.target.value as LeadStatus)}
      className={cn("w-36 [&_select]:h-8 [&_select]:text-xs", STATUS_STYLE[value])}
    >
      {LEAD_STATUSES.map((s) => (
        <option key={s} value={s}>
          {LEAD_STATUS_LABEL[s]}
        </option>
      ))}
    </Select>
  );
}
