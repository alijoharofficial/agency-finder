"use client";
import { ArrowDown, ArrowUp, Ban, ChevronDown, ChevronRight, Download, ExternalLink, Search } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, useApi } from "@/lib/client";
import { AZ_LICENCE_LOOKUP, PROPERTY_STATUSES, type EmailType, type PropertyAgentRow, type PropertyStatus } from "@/lib/property/types";
import { cn } from "@/lib/utils";

type SortKey = "score" | "name" | "city" | "status" | "foundAt";
type Patch = Partial<Pick<PropertyAgentRow, "status" | "licenceChecked" | "listingSeen" | "notes">>;
type Tab = "run" | "all";

const agentLabel = (a: PropertyAgentRow) => a.agentName ?? a.siteName ?? "";
const short = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
const pagePath = (url: string) => {
  try {
    const u = new URL(url);
    return u.pathname === "/" ? "home page" : u.pathname.replace(/\/$/, "");
  } catch {
    return url;
  }
};

/** Agents with a checked email: "New this run" (one search) or "All saved agents". Rows without an email are never shown. */
export function AgentsTable({ version, runId, running }: { version: number; runId?: string; running?: boolean }) {
  const [tab, setTab] = useState<Tab>(runId ? "run" : "all");
  const url = tab === "run" && runId ? `/api/property-agents/agents?runId=${encodeURIComponent(runId)}` : "/api/property-agents/agents";
  const { data, error, reload, setData } = useApi<{ agents: PropertyAgentRow[] }>(url);
  const [q, setQ] = useState("");
  const [city, setCity] = useState("");
  const [minScore, setMinScore] = useState(0);
  const [type, setType] = useState<"" | EmailType>("");
  const [status, setStatus] = useState<"" | PropertyStatus>("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "score", dir: -1 });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [bulk, setBulk] = useState<PropertyStatus>("Reviewed");
  const [dnc, setDnc] = useState<number | null>(null);

  // A new search switches to its own tab.
  useEffect(() => {
    if (!runId) return;
    const t = setTimeout(() => setTab("run"));
    return () => clearTimeout(t);
  }, [runId]);

  useEffect(() => {
    if (version > 0) reload();
  }, [version, reload]);

  const agents = useMemo(() => data?.agents ?? [], [data]);
  useEffect(() => {
    let live = true;
    const qs = tab === "run" && runId ? `&runId=${encodeURIComponent(runId)}` : "";
    apiFetch<{ removed: number }>(`/api/dnc/preview?tool=property&scope=all${qs}`)
      .then((r) => live && setDnc(r.removed))
      .catch(() => live && setDnc(null));
    return () => {
      live = false;
    };
  }, [agents, tab, runId]);

  const cities = useMemo(() => [...new Set(agents.map((a) => a.city))].sort(), [agents]);
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = agents.filter(
      (a) =>
        (!city || a.city === city) &&
        a.score >= minScore &&
        (!type || a.emailType === type) &&
        (!status || a.status === status) &&
        (!needle || [a.agentName, a.siteName, a.brokerage, a.email, a.website, a.notes, a.city].some((v) => v?.toLowerCase().includes(needle))),
    );
    const val = (a: PropertyAgentRow): string | number =>
      sort.key === "score" ? a.score : sort.key === "name" ? agentLabel(a).toLowerCase() : sort.key === "city" ? a.city : sort.key === "status" ? PROPERTY_STATUSES.indexOf(a.status) : a.foundAt;
    return [...list].sort((x, y) => (val(x) > val(y) ? 1 : val(x) < val(y) ? -1 : 0) * sort.dir);
  }, [agents, q, city, minScore, type, status, sort]);

  async function patch(ids: string[], p: Patch) {
    const prev = data;
    setData((d) => (d ? { agents: d.agents.map((a) => (ids.includes(a.placeId) ? { ...a, ...p } : a)) } : d));
    try {
      await apiFetch("/api/property-agents/agents", { method: "PATCH", body: JSON.stringify({ ids, patch: p }) });
      return true;
    } catch (e) {
      setData(prev);
      toast.error((e as Error).message);
      return false;
    }
  }

  async function applyBulk() {
    const ids = [...selected];
    if (await patch(ids, { status: bulk })) {
      toast.success(`${ids.length} agent${ids.length === 1 ? "" : "s"} set to ${bulk}`);
      setSelected(new Set());
    }
  }

  const allShown = rows.length > 0 && rows.every((r) => selected.has(r.placeId));
  const sortBtn = (key: SortKey, label: string) => (
    <button
      type="button"
      className="inline-flex items-center gap-1 font-medium hover:text-foreground"
      onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((-s.dir) as 1 | -1) : key === "score" || key === "foundAt" ? -1 : 1 }))}
      aria-label={`Sort by ${label}`}
    >
      {label}
      {sort.key === key && (sort.dir === 1 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
    </button>
  );

  const exportHref = tab === "run" && runId ? `/api/property-agents/export?scope=run&runId=${encodeURIComponent(runId)}` : "/api/property-agents/export?scope=all";

  return (
    <Card className="mt-4">
      <CardHeader className="flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-3">
          <div role="tablist" aria-label="Which agents" className="inline-flex rounded-xl border bg-muted/40 p-1 text-sm">
            {(
              [
                ["run", "New this run"],
                ["all", "All saved agents"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                role="tab"
                type="button"
                aria-selected={tab === k}
                disabled={k === "run" && !runId}
                onClick={() => {
                  setTab(k);
                  setSelected(new Set());
                  setOpen(null);
                }}
                className={cn("rounded-lg px-3 py-1.5 font-medium transition-colors disabled:opacity-50", tab === k ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}
              >
                {label}
                {tab === k && data ? ` (${agents.length})` : ""}
              </button>
            ))}
          </div>
          <div>
            <CardTitle className="sr-only">{tab === "run" ? "New this run" : "All saved agents"}</CardTitle>
            <CardDescription>
              Every agent here has an email published on their own website ({"format and domain checked"}). Licence checked and Listing seen are yours to tick —{" "}
              <a href={AZ_LICENCE_LOOKUP} target="_blank" rel="noreferrer" className="text-link underline-offset-4 hover:underline">
                check the licence on AZRE
              </a>
              .
            </CardDescription>
          </div>
        </div>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <Button asChild variant="accent" size="sm">
            <a href={exportHref} download onClick={(e) => !agents.length && (e.preventDefault(), toast.error("No agents with email to export here yet."))}>
              <Download /> Export {tab === "run" ? "new this run" : "all saved"} ({Math.max(0, agents.length - (dnc ?? 0))})
            </a>
          </Button>
          {dnc !== null && dnc > 0 && (
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <Ban className="size-3" /> Do Not Contact removes {dnc} from this export
            </p>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, brokerage, email, notes…" aria-label="Search agents" className="pl-9" />
          </div>
          <Select value={city} onChange={(e) => setCity(e.target.value)} aria-label="Filter by city">
            <option value="">All cities</option>
            {cities.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
          <Select value={String(minScore)} onChange={(e) => setMinScore(Number(e.target.value))} aria-label="Minimum score">
            {[0, 25, 50, 70, 85].map((n) => (
              <option key={n} value={n}>
                {n ? `Score ${n}+` : "Any score"}
              </option>
            ))}
          </Select>
          <div className="grid grid-cols-2 gap-3 sm:col-span-2">
            <Select value={type} onChange={(e) => setType(e.target.value as "" | EmailType)} aria-label="Email type">
              <option value="">Any email type</option>
              <option>Personal</option>
              <option>Team</option>
              <option>Office</option>
            </Select>
            <Select value={status} onChange={(e) => setStatus(e.target.value as "" | PropertyStatus)} aria-label="Filter by status">
              <option value="">All statuses</option>
              {PROPERTY_STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </Select>
          </div>
        </div>

        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/40 p-2 text-sm">
            <span className="px-1 font-medium">{selected.size} selected</span>
            <Select value={bulk} onChange={(e) => setBulk(e.target.value as PropertyStatus)} aria-label="New status" className="w-44">
              {PROPERTY_STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </Select>
            <Button size="sm" onClick={applyBulk}>
              Set status
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
          </div>
        )}

        {error ? (
          <p className="rounded-xl border border-danger/30 bg-danger/8 p-4 text-sm text-danger">Could not load agents: {error}</p>
        ) : !data ? (
          <Skeleton className="h-64 rounded-xl" />
        ) : agents.length === 0 ? (
          <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            {tab === "run" ? (running ? "Checking websites — agents with a usable email appear here as they are found." : "This search found no new agents with email.") : "No agents with email saved yet — run a search above."}
          </p>
        ) : (
          <div className="-mx-6 overflow-x-auto px-6 pb-2" tabIndex={0} aria-label="Agents table (scrolls sideways)">
            <table className="w-full min-w-[1320px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="w-8 py-2">
                    <Checkbox
                      aria-label="Select all shown"
                      checked={allShown}
                      onCheckedChange={(v) => setSelected(v === true ? new Set([...selected, ...rows.map((r) => r.placeId)]) : new Set([...selected].filter((id) => !rows.some((r) => r.placeId === id))))}
                    />
                  </th>
                  <th className="py-2 pr-3">{sortBtn("name", "Agent")}</th>
                  <th className="py-2 pr-3">Brokerage</th>
                  <th className="py-2 pr-3">{sortBtn("city", "City")}</th>
                  <th className="py-2 pr-3">Email</th>
                  <th className="py-2 pr-3">Email type</th>
                  <th className="py-2 pr-3">Email source page</th>
                  <th className="py-2 pr-3">Office phone</th>
                  <th className="py-2 pr-3">Website</th>
                  <th className="py-2 pr-3">{sortBtn("score", "Score")}</th>
                  <th className="py-2 pr-3">Licence checked</th>
                  <th className="py-2 pr-3">Listing seen</th>
                  <th className="py-2 pr-3">{sortBtn("status", "Status")}</th>
                  <th className="py-2">Notes</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => {
                  const isOpen = open === a.placeId;
                  const label = agentLabel(a);
                  return (
                    <Fragment key={a.placeId}>
                      <tr className={cn("border-b align-top transition-colors hover:bg-muted/30", isOpen && "bg-muted/30", a.doNotContact && "opacity-60")}>
                        <td className="py-2.5">
                          <Checkbox
                            aria-label={`Select ${label || a.email}`}
                            checked={selected.has(a.placeId)}
                            onCheckedChange={(v) => {
                              const next = new Set(selected);
                              if (v === true) next.add(a.placeId);
                              else next.delete(a.placeId);
                              setSelected(next);
                            }}
                          />
                        </td>
                        <td className="max-w-56 py-2.5 pr-3">
                          <button type="button" className="flex items-start gap-1 text-left font-medium hover:text-link" onClick={() => setOpen(isOpen ? null : a.placeId)} aria-expanded={isOpen}>
                            {isOpen ? <ChevronDown className="mt-0.5 size-4 shrink-0" /> : <ChevronRight className="mt-0.5 size-4 shrink-0" />}
                            <span>
                              {label || <span className="font-normal text-muted-foreground">No name on the website</span>}
                              {a.agentName && a.siteName && a.siteName !== a.agentName && <span className="block text-xs font-normal text-muted-foreground">{a.siteName}</span>}
                            </span>
                          </button>
                          <div className="ml-5 mt-1 flex flex-wrap gap-1">
                            {a.review && <Badge variant="warning">Review</Badge>}
                            {a.doNotContact && <Badge variant="danger">Do not contact</Badge>}
                            {a.demo && <Badge variant="outline">Demo</Badge>}
                            {a.legacy && <Badge variant="outline">Earlier search</Badge>}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 text-muted-foreground">{a.brokerage ?? ""}</td>
                        <td className="py-2.5 pr-3">{a.city}</td>
                        <td className="max-w-52 break-all py-2.5 pr-3">
                          <a href={`mailto:${a.email}`} className="text-link hover:underline">
                            {a.email}
                          </a>
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge variant={a.emailType === "Personal" ? "success" : a.emailType === "Team" ? "accent" : "outline"}>{a.emailType}</Badge>
                        </td>
                        <td className="max-w-40 truncate py-2.5 pr-3">
                          {/^https?:\/\//.test(a.emailPage) ? (
                            <a href={a.emailPage} target="_blank" rel="noreferrer" className="text-link hover:underline" title={a.emailPage}>
                              {pagePath(a.emailPage)}
                            </a>
                          ) : (
                            <span className="text-muted-foreground">{a.emailPage}</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap py-2.5 pr-3">{a.phone ?? ""}</td>
                        <td className="max-w-44 truncate py-2.5 pr-3">
                          <a href={a.website} target="_blank" rel="noreferrer" className="text-link hover:underline" title={a.website}>
                            {short(a.website)}
                          </a>
                        </td>
                        <td className="py-2.5 pr-3">
                          <ScorePill score={a.score} />
                        </td>
                        <td className="py-2.5 pr-3">
                          <Checkbox aria-label={`Licence checked for ${label || a.email}`} checked={a.licenceChecked} onCheckedChange={(v) => patch([a.placeId], { licenceChecked: v === true })} />
                        </td>
                        <td className="py-2.5 pr-3">
                          <Checkbox aria-label={`Listing seen for ${label || a.email}`} checked={a.listingSeen} onCheckedChange={(v) => patch([a.placeId], { listingSeen: v === true })} />
                        </td>
                        <td className="py-2.5 pr-3">
                          <Select value={a.status} onChange={(e) => patch([a.placeId], { status: e.target.value as PropertyStatus })} aria-label={`Status for ${label || a.email}`} className="w-36 min-w-36">
                            {PROPERTY_STATUSES.map((s) => (
                              <option key={s}>{s}</option>
                            ))}
                          </Select>
                        </td>
                        <td className="max-w-48 truncate py-2.5 text-muted-foreground" title={a.notes}>
                          {a.notes}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="border-b bg-muted/20">
                          <td colSpan={14} className="p-4">
                            <AgentDetail a={a} onPatch={(p) => patch([a.placeId], p)} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            {rows.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No agents match these filters.</p>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ScorePill({ score }: { score: number }) {
  return (
    <span className={cn("inline-flex min-w-10 justify-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums", score >= 70 ? "bg-success/12 text-success" : score >= 45 ? "bg-warning/12 text-warning" : "bg-muted text-muted-foreground")}>
      {score}
    </span>
  );
}

function AgentDetail({ a, onPatch }: { a: PropertyAgentRow; onPatch: (p: Patch) => Promise<boolean> }) {
  const [notes, setNotes] = useState(a.notes);
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div>
        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Score {a.score} / 100</h4>
        <ul className="space-y-1.5 text-sm">
          {a.scoreLines.map((l) => (
            <li key={l.label} className="flex gap-2">
              <span className={cn("w-12 shrink-0 text-right font-mono tabular-nums", l.points ? "text-success" : "text-muted-foreground")}>
                +{l.points}/{l.max}
              </span>
              <span>
                <span className="font-medium">{l.label}</span> <span className="text-muted-foreground">— {l.reason}</span>
              </span>
            </li>
          ))}
        </ul>
        {a.review && <p className="mt-2 rounded-lg border border-warning/30 bg-warning/8 p-2 text-xs">Review: {a.reviewReason}</p>}
      </div>
      <div className="space-y-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Email</h4>
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="break-all">{a.email}</span>
          <Badge variant="outline">{a.emailType}</Badge>
          <Badge variant="success">{a.emailCheck}</Badge>
        </p>
        <p className="text-xs text-muted-foreground">
          Published on{" "}
          {/^https?:\/\//.test(a.emailPage) ? (
            <a href={a.emailPage} target="_blank" rel="noreferrer" className="text-link hover:underline">
              {short(a.emailPage)}
            </a>
          ) : (
            a.emailPage
          )}
          . “Format and domain checked” means the address is well formed and its domain receives mail — not that the mailbox exists.
        </p>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <dt>Name on the website</dt>
          <dd>{a.agentName ?? "—"}</dd>
          <dt>Site name</dt>
          <dd>{a.siteName ?? "—"}</dd>
          <dt>Home search / IDX</dt>
          <dd>{a.homeSearch ? "Yes" : "No"}</dd>
          <dt>Lead form</dt>
          <dd>{a.leadForm ? "Yes" : "No"}</dd>
          <dt>Agents listed</dt>
          <dd>{a.agentsListed}</dd>
          <dt>Found with</dt>
          <dd>
            “{a.term}” in {a.city}
          </dd>
        </dl>
        <Button asChild size="sm" variant="ghost">
          <a href={a.website} target="_blank" rel="noreferrer">
            <ExternalLink /> Open website to check the listing
          </a>
        </Button>
      </div>
      <div className="space-y-2">
        <Label htmlFor={`notes-${a.placeId}`}>Notes</Label>
        <textarea
          id={`notes-${a.placeId}`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={5}
          maxLength={2000}
          className="w-full rounded-xl border bg-background px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button size="sm" onClick={async () => (await onPatch({ notes })) && toast.success("Notes saved")} disabled={notes === a.notes}>
          Save notes
        </Button>
      </div>
    </div>
  );
}
