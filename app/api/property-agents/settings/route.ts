import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { propertySettingsSchema } from "@/lib/property/schemas";
import { getPropertySettings, savePropertySettings } from "@/lib/property/store";
import { DEFAULT_PROPERTY_SETTINGS } from "@/lib/property/types";

export const GET = handle(async () => NextResponse.json({ ok: true, settings: await getPropertySettings(), defaults: DEFAULT_PROPERTY_SETTINGS }));

export const PUT = handle(async (req: Request) => {
  const s = propertySettingsSchema.parse(await req.json().catch(() => ({})));
  await savePropertySettings(s);
  return NextResponse.json({ ok: true, settings: s });
});
