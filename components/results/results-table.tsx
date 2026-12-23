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
import type { Agency, EmailInfo, EmailType, LeadStatus } from "@/lib/types";
import { LEAD_STATUS_LABEL, LEAD_STATUSES } from "@/lib/types";
import { cn, hostname } from "@/lib/utils";

type SortKey = "default" | "name" | "distance" | "rating" | "reviews";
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
  const [hasEmail, setHasEmail] = useState(false);
  const [emailType, setEmailType] = useState<"all" | EmailType>("all");
  const [minRating, setMinRating] = useState(0);
  const [maxDistance, setMaxDistance] = useState(0);
  const [statusFilter, setStatusFilter] = useState<"all" | LeadStatus>("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "default", dir: "asc" });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [onlyEmailExport, setOnlyEmailExport] = useState(false);
  const [limit, setLimit] = useState(PAGE);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = places.filter((p) => {
      if (hasEmail && !p.emails.length) return false;
      if (emailType !== "all" && !p.emails.some((e) => e.type === emailType)) return false;
      if (minRating && (p.rating ?? 0) < minRating) return false;
      if (maxDistance && p.distanceKm > maxDistance) return false;
      if (statusFilter !== "all" && (statuses[p.placeId] ?? "new") !== statusFilter) return false;
      if (q) {
        const hay = `${p.name} ${p.address} ${p.website ?? ""} ${p.emails.map((e) => e.address).join(" ")} ${p.phone ?? ""}`.toLowerCase();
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
    };
    return out.sort(cmp[sort.key]);
  }, [places, query, hasEmail, emailType, minRating, maxDistance, statusFilter, statuses, sort]);

  const visible = filtered.slice(0, limit);
  const allVisibleSelected = visible.length > 0 && visible.every((p) => selected.has(p.placeId));
  const someSelected = visible.some((p) => selected.has(p.placeId));
  const filtersActive = Boolean(query || hasEmail || emailType !== "all" || minRating || maxDistance || statusFilter !== "all");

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
    setHasEmail(false);
    setEmailType("all");
    setMinRating(0);
    setMaxDistance(0);
    setStatusFilter("all");
  }

  const selectedIds = [...selected];
  const exportOpts = { onlyEmail: onlyEmailExport, ids: selectedIds.length ? selectedIds : undefined };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, address, email, website…" className="pl-9" aria-label="Search results" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:flex">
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
        <div className="flex items-center gap-2">
          <Switch id="has-email" checked={hasEmail} onCheckedChange={setHasEmail} />
          <Label htmlFor="has-email">Has email</Label>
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
            <Checkbox id="only-email" checked={onlyEmailExport} onCheckedChange={(v) => setOnlyEmailExport(v === true)} />
            <Label htmlFor="only-email" className="text-sm font-normal">
              Export only rows with email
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
            <table className="w-full min-w-[1400px] text-sm">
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
                      <div className="flex flex-wrap items-center gap-2 text-xs">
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
  const reason = p.site?.reason ?? p.scanNote ?? (p.scan === "done" ? "no email on site" : "site unreachable");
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
