"use client";
import { ArrowDown, ArrowUp, Ban, ChevronDown, ChevronRight, Download, ExternalLink, Loader2, MailSearch, RefreshCw, Search } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, useApi } from "@/lib/client";
import { AZ_LICENCE_LOOKUP, PROPERTY_STATUSES, type PropertyAgentRow, type PropertyStatus } from "@/lib/property/types";
import { cn } from "@/lib/utils";

type SortKey = "score" | "name" | "city" | "status" | "foundAt";
type Patch = Partial<Pick<PropertyAgentRow, "status" | "licenceChecked" | "listingSeen" | "notes">>;

interface FindPlan {
  possible: boolean;
  reason?: string;
  domain?: string;
  agentName?: string;
  hunter: { configured: boolean; used: number; limit: number; left: number; cost: string; unavailable?: string };
  snov: { configured: boolean; used: number; limit: number; left: number; cost: string; unavailable?: string; willRun: boolean };
}


export function AgentsTable({ version }: { version: number }) {
  const { data, error, reload, setData } = useApi<{ agents: PropertyAgentRow[] }>("/api/property-agents/agents");
  const [q, setQ] = useState("");
  const [city, setCity] = useState("");
  const [minScore, setMinScore] = useState(0);
  const [hasEmail, setHasEmail] = useState<"" | "yes" | "no">("");
  const [status, setStatus] = useState<"" | PropertyStatus>("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "score", dir: -1 });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [bulk, setBulk] = useState<PropertyStatus>("Reviewed");
  const [dnc, setDnc] = useState<{ ready: number; all: number } | null>(null);

  useEffect(() => {
    if (version > 0) reload();
  }, [version, reload]);

  const agents = useMemo(() => data?.agents ?? [], [data]);
  useEffect(() => {
    let live = true;
    Promise.all([
      apiFetch<{ removed: number }>("/api/dnc/preview?tool=property&scope=ready"),
      apiFetch<{ removed: number }>("/api/dnc/preview?tool=property&scope=all"),
    ])
      .then(([r, a]) => live && setDnc({ ready: r.removed, all: a.removed }))
      .catch(() => live && setDnc(null));
    return () => {
      live = false;
    };
  }, [agents]);

  const cities = useMemo(() => [...new Set(agents.map((a) => a.city))].sort(), [agents]);
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = agents.filter(
      (a) =>
        (!city || a.city === city) &&
        a.score >= minScore &&
        (!hasEmail || (hasEmail === "yes" ? Boolean(a.email) : !a.email)) &&
        (!status || a.status === status) &&
        (!needle || [a.name, a.agentName, a.brokerage, a.email, a.website, a.notes, a.city].some((v) => v?.toLowerCase().includes(needle))),
    );
    const val = (a: PropertyAgentRow): string | number =>
      sort.key === "score" ? a.score : sort.key === "name" ? (a.agentName ?? a.name).toLowerCase() : sort.key === "city" ? a.city : sort.key === "status" ? PROPERTY_STATUSES.indexOf(a.status) : a.foundAt;
    return [...list].sort((x, y) => (val(x) > val(y) ? 1 : val(x) < val(y) ? -1 : 0) * sort.dir);
  }, [agents, q, city, minScore, hasEmail, status, sort]);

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

  const replaceAgent = (a: Partial<PropertyAgentRow> & { placeId: string }) => {
    setData((d) => (d ? { agents: d.agents.map((x) => (x.placeId === a.placeId ? { ...x, ...a } : x)) } : d));
    reload();
  };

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

  const readyCount = agents.filter((a) => a.status === "Ready").length;

  return (
    <Card className="mt-4">
      <CardHeader className="flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle>Agents ({agents.length})</CardTitle>
          <CardDescription>
            Click a row for score reasons, email sources and notes. Licence checked and Listing seen are yours to tick —{" "}
            <a href={AZ_LICENCE_LOOKUP} target="_blank" rel="noreferrer" className="text-link underline-offset-4 hover:underline">
              check the licence on AZRE
            </a>
            .
          </CardDescription>
        </div>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="accent" size="sm">
              <a href="/api/property-agents/export?scope=ready" download onClick={(e) => !readyCount && (e.preventDefault(), toast.error('No agents are "Ready" yet — set a status first.'))}>
                <Download /> Export Ready ({readyCount})
              </a>
            </Button>
            <Button asChild variant="outline" size="sm">
              <a href="/api/property-agents/export?scope=all" download>
                <Download /> Export all
              </a>
            </Button>
          </div>
          {dnc && (dnc.ready > 0 || dnc.all > 0) && (
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <Ban className="size-3" /> Do Not Contact removes {dnc.ready} from Ready · {dnc.all} from all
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
            <Select value={hasEmail} onChange={(e) => setHasEmail(e.target.value as "" | "yes" | "no")} aria-label="Has email">
              <option value="">Email: any</option>
              <option value="yes">Has email</option>
              <option value="no">No email</option>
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
          <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No agents saved yet — run a search above.</p>
        ) : (
          <div className="-mx-6 overflow-x-auto px-6 pb-2" tabIndex={0} aria-label="Agents table (scrolls sideways)">
            <table className="w-full min-w-[1240px] text-sm">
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
                  <th className="py-2 pr-3">Source</th>
                  <th className="py-2 pr-3">Office phone</th>
                  <th className="py-2 pr-3">Website</th>
                  <th className="py-2 pr-3">{sortBtn("score", "Score")}</th>
                  <th className="py-2 pr-3">Licence</th>
                  <th className="py-2 pr-3">Listing</th>
                  <th className="py-2 pr-3">{sortBtn("status", "Status")}</th>
                  <th className="py-2">Notes</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => {
                  const isOpen = open === a.placeId;
                  return (
                    <Fragment key={a.placeId}>
                      <tr className={cn("border-b align-top transition-colors hover:bg-muted/30", isOpen && "bg-muted/30", a.doNotContact && "opacity-60")}>
                        <td className="py-2.5">
                          <Checkbox
                            aria-label={`Select ${a.agentName ?? a.name}`}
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
                              {a.agentName ?? a.name}
                              {a.agentName && <span className="block text-xs font-normal text-muted-foreground">{a.name}</span>}
                            </span>
                          </button>
                          <div className="ml-5 mt-1 flex flex-wrap gap-1">
                            {a.review && <Badge variant="warning">Review</Badge>}
                            {a.doNotContact && <Badge variant="danger">Do not contact</Badge>}
                            {a.demo && <Badge variant="outline">Demo</Badge>}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 text-muted-foreground">{a.brokerage ?? ""}</td>
                        <td className="py-2.5 pr-3">{a.city}</td>
                        <td className="max-w-52 break-all py-2.5 pr-3">{a.email ? <a href={`mailto:${a.email}`} className="text-link hover:underline">{a.email}</a> : ""}</td>
                        <td className="py-2.5 pr-3 text-muted-foreground">{a.emailSource ?? ""}</td>
                        <td className="whitespace-nowrap py-2.5 pr-3">{a.phone ?? ""}</td>
                        <td className="max-w-44 truncate py-2.5 pr-3">
                          {a.website ? (
                            <a href={a.website} target="_blank" rel="noreferrer" className="text-link hover:underline">
                              {a.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
                            </a>
                          ) : (
                            ""
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          <ScorePill score={a.score} />
                        </td>
                        <td className="py-2.5 pr-3">
                          <Checkbox aria-label={`Licence checked for ${a.agentName ?? a.name}`} checked={a.licenceChecked} onCheckedChange={(v) => patch([a.placeId], { licenceChecked: v === true })} />
                        </td>
                        <td className="py-2.5 pr-3">
                          <Checkbox aria-label={`Listing seen for ${a.agentName ?? a.name}`} checked={a.listingSeen} onCheckedChange={(v) => patch([a.placeId], { listingSeen: v === true })} />
                        </td>
                        <td className="py-2.5 pr-3">
                          <Select value={a.status} onChange={(e) => patch([a.placeId], { status: e.target.value as PropertyStatus })} aria-label={`Status for ${a.agentName ?? a.name}`} className="w-36 min-w-36">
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
                          <td colSpan={13} className="p-4">
                            <AgentDetail a={a} onPatch={(p) => patch([a.placeId], p)} onChanged={replaceAgent} />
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

function AgentDetail({ a, onPatch, onChanged }: { a: PropertyAgentRow; onPatch: (p: Patch) => Promise<boolean>; onChanged: (a: PropertyAgentRow) => void }) {
  const [notes, setNotes] = useState(a.notes);
  const [plan, setPlan] = useState<FindPlan | null>(null);
  const [finding, setFinding] = useState(false);
  const [scanning, setScanning] = useState(false);
  const id = encodeURIComponent(a.placeId);

  async function openFind() {
    try {
      const { plan } = await apiFetch<{ plan: FindPlan }>(`/api/property-agents/agents/${id}/find-email`);
      setPlan(plan);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  async function find() {
    setFinding(true);
    try {
      const r = await apiFetch<{ agent: PropertyAgentRow; message: string }>(`/api/property-agents/agents/${id}/find-email`, { method: "POST", body: JSON.stringify({ confirmed: true }) });
      toast.success(r.message);
      setPlan(null);
      onChanged(r.agent);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setFinding(false);
    }
  }
  async function rescan() {
    setScanning(true);
    try {
      const r = await apiFetch<{ agent: PropertyAgentRow }>(`/api/property-agents/agents/${id}/rescan`, { method: "POST" });
      toast.success("Website checked again");
      onChanged(r.agent);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setScanning(false);
    }
  }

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
        <div>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Emails ({a.emails.length})</h4>
          {a.emails.length ? (
            <ul className="space-y-1 text-sm">
              {a.emails.map((e) => (
                <li key={e.address} className="flex flex-wrap items-center gap-2">
                  <span className="break-all">{e.address}</span>
                  <Badge variant={e.source === "Website" ? "success" : "violet"}>{e.source}</Badge>
                  {e.detail && e.source !== "Website" && <span className="text-xs text-muted-foreground">{e.detail}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">None published on the website. Nothing is guessed.</p>
          )}
          {a.providerTried && (
            <p className="mt-1 text-xs text-muted-foreground">
              Hunter: {a.providerTried.hunter ?? "not tried"} · Snov.io: {a.providerTried.snov ?? "not tried"}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {!a.emails.length && (
            <Button size="sm" variant="outline" onClick={openFind}>
              <MailSearch /> Find email
            </Button>
          )}
          {a.website && (
            <Button size="sm" variant="ghost" onClick={rescan} disabled={scanning}>
              {scanning ? <Loader2 className="animate-spin" /> : <RefreshCw />} Check website again
            </Button>
          )}
          {a.mapsUrl && (
            <Button asChild size="sm" variant="ghost">
              <a href={a.mapsUrl} target="_blank" rel="noreferrer">
                <ExternalLink /> Google Maps
              </a>
            </Button>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <dt>Home search / IDX</dt>
          <dd>{a.site.scanned ? (a.site.homeSearch ? "Yes" : "No") : "Not checked"}</dd>
          <dt>Lead form</dt>
          <dd>{a.site.scanned ? (a.site.leadForm ? "Yes" : "No") : "Not checked"}</dd>
          <dt>Agents listed</dt>
          <dd>{a.site.agentsListed}</dd>
          <dt>Address</dt>
          <dd>{a.address ?? ""}</dd>
          {a.site.note && (
            <>
              <dt>Website note</dt>
              <dd>{a.site.note}</dd>
            </>
          )}
        </dl>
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

      <Dialog open={plan !== null} onOpenChange={(o) => !o && setPlan(null)}>
        <DialogContent title="Find email with Hunter, then Snov.io" description={a.agentName ?? a.name}>
          {plan && (
            <div className="space-y-3 text-sm">
              {!plan.possible ? (
                <p className="rounded-xl border border-warning/30 bg-warning/8 p-3">{plan.reason}</p>
              ) : (
                <>
                  <p>
                    Domain: <strong>{plan.domain}</strong>. Only emails found on this domain are kept — never a guessed pattern.
                  </p>
                  <CreditRow name="Hunter" p={plan.hunter} runs />
                  <CreditRow name="Snov.io" p={plan.snov} runs={plan.snov.willRun} skipNote={plan.snov.willRun ? undefined : "Skipped — no agent name was published on the website."} />
                </>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <DialogClose asChild>
                  <Button variant="outline">Cancel</Button>
                </DialogClose>
                <Button variant="accent" onClick={find} disabled={!plan.possible || finding || (!plan.hunter.configured && !plan.snov.configured)}>
                  {finding && <Loader2 className="animate-spin" />} Use credits and search
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CreditRow({ name, p, runs, skipNote }: { name: string; p: FindPlan["hunter"]; runs: boolean; skipNote?: string }) {
  return (
    <div className="rounded-xl border bg-muted/30 p-3">
      <p className="font-medium">
        {name}: {p.configured ? `${p.used} of ${p.limit} used this month (${p.left} left)` : "not connected"}
      </p>
      <p className="text-xs text-muted-foreground">{!p.configured ? "Add its key in Vercel to use it." : p.unavailable ? `Unavailable: ${p.unavailable}` : skipNote ?? `Costs ${p.cost}.`}</p>
      {!runs && p.configured && !skipNote && <p className="text-xs text-muted-foreground">Will not run.</p>}
    </div>
  );
}
