import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { profileSchema } from "@/lib/jobs/schemas";
import { getProfile, saveProfile } from "@/lib/jobs/store";
import { DEFAULT_PROFILE } from "@/lib/jobs/types";

export const GET = handle(async () => NextResponse.json({ ok: true, profile: await getProfile(), defaults: DEFAULT_PROFILE }));

export const PUT = handle(async (req: Request) => {
  const profile = profileSchema.parse(await req.json().catch(() => ({})));
  await saveProfile(profile);
  return NextResponse.json({ ok: true, profile });
});
