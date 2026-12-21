"use client";
import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";
import type { RadiusMapProps } from "./radius-map-inner";

// Leaflet touches `window`, so it only renders in the browser.
export const RadiusMap = dynamic<RadiusMapProps>(() => import("./radius-map-inner"), {
  ssr: false,
  loading: () => <Skeleton className="h-full w-full rounded-2xl" />,
});

export type { MapPoint, RadiusMapProps } from "./radius-map-inner";
