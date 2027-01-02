import "server-only";
import { dncMatch, type DncIndex } from "@/lib/dnc";
import { emailType, validFormat } from "./email-check";
import { bestEmail } from "./score";
import { getUserFields, listLegacyAgents, listSavedAgents, userFieldsFor } from "./store";
import { EMAIL_CHECK_LABEL, type LegacyAgent, type PropertyAgentRow, type SavedAgent } from "./types";

/** An agent saved by the earlier version, shown only when it has an email (kept until its run expires). */
function fromLegacy(a: LegacyAgent): SavedAgent | null {
  const best = bestEmail(a.emails.filter((e) => validFormat(e.address)));
  if (!best || !a.website) return null;
  return {
    placeId: a.placeId,
    agentName: a.agentName,
    siteName: a.name,
    brokerage: a.brokerage,
    city: a.city,
    state: a.state,
    term: a.term,
    email: best.address,
    emailType: emailType(best.address, { agentName: a.agentName, siteName: a.name }),
    emailPage: best.source === "Website" ? (best.detail ?? a.website) : `${best.source}`,
    emailCheck: EMAIL_CHECK_LABEL,
    phone: a.phone,
    website: a.website,
    siteKey: a.siteKey ?? a.website,
    homeSearch: a.site.homeSearch,
    leadForm: a.site.leadForm,
    agentsListed: a.site.agentsListed,
    pages: a.site.pages,
    review: a.review,
    reviewReason: a.reviewReason,
    score: a.score,
    scoreLines: a.scoreLines,
    foundAt: a.foundAt,
    runId: a.runId,
    demo: a.demo,
    legacy: true,
  };
}

/** Every saved agent WITH an email, your own fields and its Do Not Contact match. Rows without an email are never returned. */
export async function getAgentRows(dnc: DncIndex, opts: { runId?: string } = {}): Promise<PropertyAgentRow[]> {
  const [saved, legacy, user] = await Promise.all([listSavedAgents(), opts.runId ? Promise.resolve([]) : listLegacyAgents(), getUserFields()]);
  const ids = new Set(saved.map((a) => a.placeId));
  const emails = new Set(saved.map((a) => a.email));
  const all: SavedAgent[] = [...saved];
  for (const l of legacy) {
    const a = fromLegacy(l);
    if (!a || ids.has(a.placeId) || emails.has(a.email)) continue;
    ids.add(a.placeId);
    emails.add(a.email);
    all.push(a);
  }
  return all
    .filter((a) => a.email && (!opts.runId || a.runId === opts.runId))
    .map((a) => ({
      ...a,
      ...userFieldsFor(user, a.placeId),
      doNotContact: Boolean(dncMatch(dnc, { emails: [a.email], websites: [a.website] })),
    }));
}
