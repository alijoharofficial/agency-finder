"use client";
import { Ban, Loader2, Plus, Search, Trash2, Upload } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { formatMyDate } from "@/components/dashboard/home";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, useApi } from "@/lib/client";
import type { DncEntry } from "@/lib/dnc";

interface AddResult {
  added: number;
  duplicates: number;
  total: number;
  invalid: string[];
  invalidCount?: number;
}

export function DncView() {
  const { data, error, reload } = useApi<{ entries: DncEntry[] }>("/api/dnc");
  const [values, setValues] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const fileRef = useRef<HTMLInputElement>(null);

  const entries = useMemo(() => [...(data?.entries ?? [])].sort((a, b) => b.addedAt - a.addedAt), [data]);
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return n ? entries.filter((e) => e.value.includes(n) || e.reason.toLowerCase().includes(n)) : entries;
  }, [entries, q]);

  const report = (r: AddResult, what: string) => {
    const bad = r.invalidCount ?? r.invalid.length;
    toast.success(`${what}: ${r.added} added${r.duplicates ? `, ${r.duplicates} already on the list` : ""}${bad ? `, ${bad} not an email or domain` : ""}.`);
  };

  async function add() {
    const list = values.split(/[\n,;]+/).map((v) => v.trim()).filter(Boolean);
    if (!list.length) return;
    setBusy(true);
    try {
      const r = await apiFetch<AddResult>("/api/dnc", { method: "POST", body: JSON.stringify({ values: list, reason }) });
      report(r, "Saved");
      setValues("");
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function importCsv(file: File) {
    if (file.size > 2_000_000) return toast.error("CSV is larger than 2 MB.");
    setBusy(true);
    try {
      const csv = await file.text();
      const r = await apiFetch<AddResult>("/api/dnc/import", { method: "POST", body: JSON.stringify({ csv, reason }) });
      report(r, `Imported ${file.name}`);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function remove(ids: string[]) {
    if (!ids.length || !confirm(`Remove ${ids.length} entr${ids.length === 1 ? "y" : "ies"} from Do Not Contact? They can appear in exports again.`)) return;
    try {
      const r = await apiFetch<{ removed: number }>("/api/dnc", { method: "DELETE", body: JSON.stringify({ ids }) });
      toast.success(`${r.removed} removed`);
      setSelected(new Set());
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <>
      <PageHeader
        title="Do Not Contact"
        description="One list for Agency Finder, Job Finder and Property Agent Finder. Every new export leaves out matching emails and domains (subdomains included) and says how many were removed."
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Plus className="size-4 text-link" /> Add
            </CardTitle>
            <CardDescription>Emails or domains, one per line or separated by commas. A website address becomes its domain.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <textarea
              aria-label="Emails or domains"
              value={values}
              onChange={(e) => setValues(e.target.value)}
              rows={4}
              placeholder={"jane@example.com\nexample-realty.com"}
              className="w-full rounded-xl border bg-background px-3 py-2 font-mono text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-56 flex-1 space-y-1.5">
                <Label htmlFor="dnc-reason">Reason</Label>
                <Input id="dnc-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Asked not to be contacted" maxLength={200} />
              </div>
              <Button variant="accent" onClick={add} disabled={busy || !values.trim()}>
                {busy ? <Loader2 className="animate-spin" /> : <Ban />} Add to list
              </Button>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Upload className="size-4 text-link" /> Import CSV
            </CardTitle>
            <CardDescription>First column: email or domain. Optional second column: reason (otherwise the reason on the left is used). A header row is skipped.</CardDescription>
          </CardHeader>
          <CardContent>
            <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" className="sr-only" id="dnc-csv" onChange={(e) => e.target.files?.[0] && importCsv(e.target.files[0])} />
            <Button asChild variant="outline" disabled={busy}>
              <label htmlFor="dnc-csv" className="cursor-pointer">
                <Upload /> Choose CSV file
              </label>
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>List ({entries.length})</CardTitle>
            <CardDescription>Removing an entry does not change files you already downloaded.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search list" className="w-56 pl-9" />
            </div>
            {selected.size > 0 && (
              <Button variant="destructive" size="sm" className="h-10" onClick={() => remove([...selected])}>
                <Trash2 /> Remove {selected.size}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {error ? (
            <p className="rounded-xl border border-danger/30 bg-danger/8 p-4 text-sm text-danger">Could not load: {error}</p>
          ) : !data ? (
            <Skeleton className="h-40 rounded-xl" />
          ) : entries.length === 0 ? (
            <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">The list is empty — nothing is removed from exports.</p>
          ) : (
            <div className="-mx-6 overflow-x-auto px-6">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="w-8 py-2">
                      <Checkbox
                        aria-label="Select all shown"
                        checked={shown.length > 0 && shown.every((e) => selected.has(e.id))}
                        onCheckedChange={(v) => setSelected(v === true ? new Set(shown.map((e) => e.id)) : new Set())}
                      />
                    </th>
                    <th className="py-2 pr-3">Email or domain</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3">Reason</th>
                    <th className="py-2 pr-3">Added</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((e) => (
                    <tr key={e.id} className="border-b">
                      <td className="py-2">
                        <Checkbox
                          aria-label={`Select ${e.value}`}
                          checked={selected.has(e.id)}
                          onCheckedChange={(v) => {
                            const next = new Set(selected);
                            if (v === true) next.add(e.id);
                            else next.delete(e.id);
                            setSelected(next);
                          }}
                        />
                      </td>
                      <td className="break-all py-2 pr-3 font-mono">{e.value}</td>
                      <td className="py-2 pr-3">
                        <Badge variant={e.kind === "email" ? "accent" : "violet"}>{e.kind === "email" ? "Email" : "Domain"}</Badge>
                      </td>
                      <td className="py-2 pr-3 text-muted-foreground">
                        {e.reason}
                        {e.source === "csv" && <span className="ml-1 text-xs">(CSV)</span>}
                      </td>
                      <td className="whitespace-nowrap py-2 pr-3 text-muted-foreground">{formatMyDate(e.addedAt)}</td>
                      <td className="py-2 text-right">
                        <Button size="icon-sm" variant="ghost" aria-label={`Remove ${e.value}`} onClick={() => remove([e.id])}>
                          <Trash2 />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );
}
