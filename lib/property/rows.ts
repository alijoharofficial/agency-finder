import "server-only";
import { dncMatch, type DncIndex } from "@/lib/dnc";
import { bestEmail } from "./score";
import { getUserFields, listAgents, userFieldsFor } from "./store";
import type { PropertyAgentRow } from "./types";

/** Every saved agent with your own fields and its Do Not Contact match. */
export async function getAgentRows(dnc: DncIndex): Promise<PropertyAgentRow[]> {
  const [agents, user] = await Promise.all([listAgents(), getUserFields()]);
  return agents.map((a) => {
    const best = bestEmail(a.emails);
    return {
      ...a,
      ...userFieldsFor(user, a.placeId),
      email: best?.address,
      emailSource: best?.source,
      doNotContact: Boolean(dncMatch(dnc, { emails: a.emails.map((e) => e.address), websites: a.sharedSite ? [] : [a.website] })),
    };
  });
}
