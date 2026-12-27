"use client";
import { motion } from "framer-motion";
import { AlertTriangle, Crosshair, Loader2, MousePointerClick, Play, ShieldCheck, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { RadiusMap } from "@/components/map/radius-map";
import { PageHeader } from "@/components/page-header";
import { DemoBanner } from "@/components/runs/demo-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { CreateRunResponse, StatusResponse } from "@/lib/api-types";
import { apiFetch, useApi } from "@/lib/client";
import { generateGrid, isValidLatLng, milesToKm, parseLatLng } from "@/lib/places/geo";
import { DEFAULT_CENTER, DEFAULT_KEYWORDS, type LatLng } from "@/lib/types";
import { cn } from "@/lib/utils";
import { KeywordChips } from "./keyword-chips";

export function NewSearchForm() {
  const router = useRouter();
  const { data: status } = useApi<StatusResponse>("/api/status");

  const [center, setCenter] = useState<LatLng>(DEFAULT_CENTER);
  const [latText, setLatText] = useState(String(DEFAULT_CENTER.lat));
  const [lngText, setLngText] = useState(String(DEFAULT_CENTER.lng));
  const [radiusMiles, setRadiusMiles] = useState(10);
  const [keywords, setKeywords] = useState<string[]>(DEFAULT_KEYWORDS);
  const [scanWebsites, setScanWebsites] = useState(true);
  const [skipPrevious, setSkipPrevious] = useState(true);
  const [maxPages, setMaxPages] = useState(1);
  const [cellKm, setCellKm] = useState(3);
  const [submitting, setSubmitting] = useState(false);

  const radiusKm = milesToKm(radiusMiles);
  const cells = useMemo(() => generateGrid(center, radiusKm, cellKm), [center, radiusKm, cellKm]);
  const requests = cells.length * keywords.length * maxPages;

  const demo = status?.demoMode ?? false;
  const quota = status?.quota;
  const overRun = !demo && quota ? requests > quota.maxPerRun : false;
  const overMonth = !demo && quota ? requests > quota.remainingMonth : false;
  const freeRemaining = quota ? Math.max(0, quota.freeMonthly - quota.usedThisMonth) : 0;
  const beyondFree = !demo && quota ? requests > freeRemaining : false;
  const blocked = overRun || overMonth || keywords.length === 0;

  function setCenterBoth(c: LatLng) {
    setCenter(c);
    setLatText(String(c.lat));
    setLngText(String(c.lng));
  }

  function onLatChange(v: string) {
    const pasted = parseLatLng(v);
    if (pasted && /[,;\s]/.test(v.trim())) {
      setCenterBoth(pasted);
      toast.success("Centre set from pasted coordinates");
      return;
    }
    setLatText(v);
    const lat = Number(v);
    if (isValidLatLng(lat, center.lng) && v.trim() !== "") setCenter({ ...center, lat });
  }

  function onLngChange(v: string) {
    const pasted = parseLatLng(v);
    if (pasted && /[,;\s]/.test(v.trim())) {
      setCenterBoth(pasted);
      return;
    }
    setLngText(v);
    const lng = Number(v);
    if (isValidLatLng(center.lat, lng) && v.trim() !== "") setCenter({ ...center, lng });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (blocked) return;
    setSubmitting(true);
    try {
      const { run } = await apiFetch<CreateRunResponse>("/api/runs", {
        method: "POST",
        body: JSON.stringify({ center, radiusMiles, keywords, scanWebsites, skipPrevious, maxPages, cellKm }),
      });
      toast.success(run.demo ? "Demo run started" : "Run started");
      router.push(`/agencies/${run.id}`);
    } catch (err) {
      toast.error((err as Error).message);
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <PageHeader
        title="New search"
        description="Set the area and keywords. Nothing is requested from Google until you press Run."
      />
      {demo && <DemoBanner />}

      <div className="grid gap-5 lg:grid-cols-5">
        {/* Map */}
        <Card className="overflow-hidden lg:col-span-3">
          <div className="relative h-[360px] sm:h-[460px] lg:h-full lg:min-h-[560px]">
            <RadiusMap center={center} radiusKm={radiusKm} cells={cells} onCenterChange={setCenterBoth} className="h-full w-full" />
            <div className="pointer-events-none absolute right-3 top-3 z-[500] flex flex-wrap justify-end gap-2">
              <Badge className="pointer-events-auto bg-card/90 shadow-sm backdrop-blur">
                <MousePointerClick /> Click the map to set the centre
              </Badge>
              <Badge className="bg-card/90 shadow-sm backdrop-blur">
                {cells.length} cells · {radiusMiles} mi ({radiusKm.toFixed(1)} km)
              </Badge>
            </div>
          </div>
        </Card>

        {/* Controls */}
        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Crosshair className="size-4 text-link" aria-hidden /> Area
              </CardTitle>
              <CardDescription>Paste “3.1390, 101.6869” into either box.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="lat">Latitude</Label>
                  <Input id="lat" inputMode="decimal" value={latText} onChange={(e) => onLatChange(e.target.value)} aria-invalid={!isValidLatLng(Number(latText), 0)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lng">Longitude</Label>
                  <Input id="lng" inputMode="decimal" value={lngText} onChange={(e) => onLngChange(e.target.value)} aria-invalid={!isValidLatLng(0, Number(lngText))} />
                </div>
              </div>
              <Button type="button" variant="link" size="sm" className="h-auto" onClick={() => setCenterBoth(DEFAULT_CENTER)}>
                Reset to Kuala Lumpur city centre
              </Button>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label id="radius-label">Radius</Label>
                  <span className="text-sm font-semibold tabular-nums">
                    {radiusMiles} mi <span className="font-normal text-muted-foreground">/ {radiusKm.toFixed(1)} km</span>
                  </span>
                </div>
                <Slider
                  min={1}
                  max={25}
                  step={1}
                  value={[radiusMiles]}
                  onValueChange={([v]) => setRadiusMiles(v)}
                  aria-labelledby="radius-label"
                  aria-label="Radius in miles"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Keywords</CardTitle>
              <CardDescription>Each keyword is searched in every grid cell.</CardDescription>
            </CardHeader>
            <CardContent>
              <KeywordChips value={keywords} onChange={setKeywords} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Options</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <ToggleRow id="scan" label="Scan websites for emails" desc="Visits each agency site (≤5 pages, respects robots.txt)." checked={scanWebsites} onChange={setScanWebsites} />
              <ToggleRow id="skip" label="Skip agencies from previous runs" desc="Only show places you haven't seen before." checked={skipPrevious} onChange={setSkipPrevious} />
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="space-y-1.5">
                  <Label htmlFor="pages">Max pages per query</Label>
                  <Select id="pages" value={maxPages} onChange={(e) => setMaxPages(Number(e.target.value))}>
                    <option value={1}>1 page (20 results)</option>
                    <option value={2}>2 pages (40)</option>
                    <option value={3}>3 pages (60)</option>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cell">Cell size</Label>
                  <Select id="cell" value={cellKm} onChange={(e) => setCellKm(Number(e.target.value))}>
                    <option value={2}>2 km (dense)</option>
                    <option value={3}>3 km (default)</option>
                    <option value={4}>4 km</option>
                    <option value={5}>5 km (cheaper)</option>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Cost preview */}
          <motion.div layout>
            <Card className={cn("overflow-hidden", blocked && keywords.length ? "border-danger/40" : "border-brand-accent/30")}>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2">
                  <ShieldCheck className="size-4 text-link" aria-hidden /> Cost preview
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  {cells.length} cells × {keywords.length} keywords × {maxPages} page{maxPages > 1 ? "s" : ""} =
                </p>
                <p className="text-3xl font-semibold tabular-nums">
                  {requests} <span className="text-base font-normal text-muted-foreground">API requests (max){demo ? " — not used in demo" : ""}</span>
                </p>
                {demo ? (
                  <p className="flex items-center gap-2 text-sm text-highlight">
                    <Sparkles className="size-4" aria-hidden /> Demo mode — no Google requests are made.
                  </p>
                ) : quota ? (
                  <dl className="grid grid-cols-2 gap-2 text-sm">
                    <Stat label="Per-run cap" value={quota.maxPerRun} bad={overRun} />
                    <Stat label="Left this month" value={quota.remainingMonth} bad={overMonth} />
                    <Stat label="Free tier left" value={freeRemaining} warn={beyondFree} />
                    <Stat label="Used this month" value={quota.usedThisMonth} />
                  </dl>
                ) : (
                  <p className="text-sm text-muted-foreground">Loading quota…</p>
                )}
                {(overRun || overMonth) && (
                  <p role="alert" className="flex gap-2 rounded-xl bg-danger/10 p-3 text-sm text-danger">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {overRun
                      ? `Exceeds MAX_REQUESTS_PER_RUN (${quota?.maxPerRun}). Reduce radius, keywords or pages, or use bigger cells.`
                      : `Exceeds the monthly cap — only ${quota?.remainingMonth} requests left this month.`}
                  </p>
                )}
                {!overRun && !overMonth && beyondFree && (
                  <p className="flex gap-2 rounded-xl bg-warning/10 p-3 text-sm text-warning">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> May go beyond Google&apos;s free monthly allowance (billable).
                  </p>
                )}
                <Button type="submit" variant="accent" size="lg" className="w-full" disabled={blocked || submitting}>
                  {submitting ? <Loader2 className="animate-spin" /> : <Play />}
                  {submitting ? "Starting…" : demo ? "Run demo" : "Run search"}
                </Button>
              </CardContent>
            </Card>
          </motion.div>
        </div>
      </div>
    </form>
  );
}

function Stat({ label, value, bad, warn }: { label: string; value: number; bad?: boolean; warn?: boolean }) {
  return (
    <div className={cn("rounded-xl border p-2.5", bad && "border-danger/40 bg-danger/5", warn && "border-warning/40 bg-warning/5")}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("font-semibold tabular-nums", bad && "text-danger", warn && "text-warning")}>{value}</dd>
    </div>
  );
}

function ToggleRow({ id, label, desc, checked, onChange }: { id: string; label: string; desc: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <Label htmlFor={id}>{label}</Label>
        <p className="mt-1 text-xs text-muted-foreground">{desc}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
