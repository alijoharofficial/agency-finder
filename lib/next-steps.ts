import "server-only";
import type { NextStepsByTool } from "@/lib/api-types";
import { getProfile, saveProfile } from "@/lib/jobs/store";
import { getStore } from "@/lib/storage";

// Job Finder's steps stay where they always were (the Job Finder profile); the other two tools get a new key.
const KEY = "dashboard:next-steps";

export const DEFAULT_NEXT_STEPS: Omit<NextStepsByTool, "jobs"> = {
  agencies: ["Search a new area", "Find decision makers", "Export agencies"],
  property: ["Search Phoenix-area agents", "Check licences on AZRE", "Mark agents Ready", "Export Ready agents"],
};

export async function getNextSteps(): Promise<NextStepsByTool> {
  const [saved, profile] = await Promise.all([getStore().getJson<Partial<NextStepsByTool>>(KEY), getProfile()]);
  return {
    agencies: saved?.agencies ?? DEFAULT_NEXT_STEPS.agencies,
    jobs: profile.nextSteps,
    property: saved?.property ?? DEFAULT_NEXT_STEPS.property,
  };
}

export async function saveNextSteps(tool: keyof NextStepsByTool, steps: string[]): Promise<void> {
  if (tool === "jobs") {
    const profile = await getProfile();
    await saveProfile({ ...profile, nextSteps: steps });
    return;
  }
  const store = getStore();
  const saved = (await store.getJson<Partial<NextStepsByTool>>(KEY)) ?? {};
  await store.setJson(KEY, { ...saved, [tool]: steps });
}
