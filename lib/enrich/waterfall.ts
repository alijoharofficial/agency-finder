// Decision-maker waterfall for one agency. Provider calls are injected (see job.ts), so this
// file holds only the decision logic — unit tested with fakes.
import { baseDomain, genericRank, hostOf, isGenericEmail } from "@/lib/crawler/extract";
import { applyPattern, isDecisionMakerTitle, titleRank } from "@/lib/crawler/people";
import type { Agency, DecisionMaker, DmEmailStatus, DmSource, EmailPattern } from "@/lib/types";
import type { FoundEmail, HunterDomainResult } from "./providers/hunter";
import type { SerperPerson } from "./providers/serper";

export interface WaterfallDeps {
  /** Each returns null when skipped (no key, no credits, unavailable, cached miss) or nothing found. */
  serper?: (agencyName: string) => Promise<SerperPerson[] | null>;
  hunterFinder?: (domain: string, name: string) => Promise<FoundEmail | null>;
  hunterDomain?: (domain: string) => Promise<HunterDomainResult | null>;
  snovFinder?: (domain: string, name: string) => Promise<FoundEmail | null>;
  mx: (domain: string) => Promise<boolean | null>;
  /** Steps add notes here (skips, errors, cache hits). */
  note: (msg: string) => void;
}

interface Candidate {
  email: string;
  status: DmEmailStatus;
  source: DmSource;
  providerStatus?: string;
}

const RANK: Record<DmEmailStatus, number> = { verified: 0, likely: 1, unverified_guess: 2, generic: 3, none: 4 };

/** Map a provider's verification status to ours; null = invalid, discard. */
export function mapProviderStatus(status: string | undefined, score?: number): DmEmailStatus | null {
  const s = (status ?? "").toLowerCase();
  if (/^(?:valid|deliverable|verified)$/.test(s)) return "verified";
  if (/not.?valid|invalid|undeliverable|disposable/.test(s)) return null;
  if (/accept.?all|catch.?all|risky|greylist/.test(s)) return "likely";
  if (score !== undefined) return score >= 70 ? "likely" : "unverified_guess";
  return s ? "likely" : "unverified_guess";
}

/** The agency's email domain: same-domain emails first, else the website's registrable domain. */
export function agencyDomain(a: Agency): string | undefined {
  const own = a.emails.find((e) => e.type === "same-domain");
  if (own) return own.address.split("@")[1];
  const host = a.website ? hostOf(a.website) : null;
  return host ? baseDomain(host) : undefined;
}

/** Best generic inbox: same-domain role addresses first (hello@/contact@ before info@/admin@). */
export function bestGenericEmail(a: Agency): string | undefined {
  const usable = a.emails.filter((e) => e.mxValid !== false);
  const generic = usable.filter((e) => isGenericEmail(e.address));
  const pool = generic.length ? generic : usable.filter((e) => e.type !== "same-domain" || isGenericEmail(e.address));
  return [...pool]
    .sort((x, y) => Number(x.type !== "same-domain") - Number(y.type !== "same-domain") || genericRank(x.address) - genericRank(y.address))
    .map((e) => e.address)[0];
}

/**
 * Waterfall: website → Serper → Hunter → Snov.io → pattern guess → generic fallback.
 * Stops as soon as a verified decision-maker email is found.
 */
export async function enrichAgency(a: Agency, deps: WaterfallDeps): Promise<DecisionMaker> {
  const steps: string[] = [];
  const note = (m: string) => {
    steps.push(m);
    deps.note(m);
  };
  const domain = agencyDomain(a);
  const generic = bestGenericEmail(a);
  let pattern: EmailPattern | undefined = a.site?.pattern;
  let person: { name: string; title?: string; linkedin?: string } | undefined;
  let best: Candidate | undefined;
  let personSource: DmSource | undefined;

  const offer = async (c: Candidate): Promise<boolean> => {
    const d = c.email.split("@")[1];
    const mx = await deps.mx(d);
    if (mx === false) {
      note(`${c.source}: ${c.email} dropped — domain has no mail server`);
      return false;
    }
    if (!best || RANK[c.status] < RANK[best.status]) best = c;
    return best.status === "verified";
  };

  const done = (): DecisionMaker => ({
    name: person?.name,
    title: person?.title,
    linkedin: person?.linkedin ?? a.socials.linkedin,
    email: best?.email,
    status: best ? best.status : generic ? "generic" : "none",
    source: best?.source ?? (generic ? "generic" : personSource),
    providerStatus: best?.providerStatus,
    mxValid: best ? true : generic ? (a.emails.find((e) => e.address === generic)?.mxValid ?? null) : undefined,
    genericEmail: generic,
    pattern,
    steps,
    enrichedAt: Date.now(),
  });

  // 1. FREE — website: named decision-makers, their published emails, the inferred pattern.
  const team = (a.people ?? []).filter((p) => isDecisionMakerTitle(p.title)).sort((x, y) => titleRank(x.title) - titleRank(y.title));
  if (team.length) {
    person = { name: team[0].name, title: team[0].title };
    personSource = "website";
    const published = team.find((p) => p.email);
    note(`website: ${team.length} decision-maker(s) named${pattern ? `, pattern ${pattern}` : ""}`);
    if (published?.email) {
      person = { name: published.name, title: published.title };
      if (await offer({ email: published.email, status: "verified", source: "website", providerStatus: "published on company website" })) return done();
    }
  } else {
    note(`website: no decision-maker named${a.scan === "pending" ? " (site not scanned)" : ""}`);
  }

  // 2. FREE — Serper search of LinkedIn results (only when the website gave no name).
  if (!person && deps.serper) {
    const found = await deps.serper(a.name);
    if (found?.length) {
      person = { name: found[0].name, title: found[0].title, linkedin: found[0].linkedin };
      personSource = "serper";
      note(`serper: ${found[0].name} — ${found[0].title}`);
    } else if (found) note("serper: no matching LinkedIn profile");
  }

  if (!domain) {
    note("no company domain — email lookups skipped");
    return done();
  }

  // 3. CREDIT — Hunter: Email Finder with a name, else one filtered Domain Search.
  if (person && deps.hunterFinder) {
    const r = await deps.hunterFinder(domain, person.name);
    if (r?.email) {
      const status = mapProviderStatus(r.status, r.score);
      if (status) {
        if (!person.linkedin && r.linkedin) person.linkedin = r.linkedin;
        note(`hunter: ${r.email} (${r.status ?? "no status"}${r.score !== undefined ? `, score ${r.score}` : ""})`);
        if (await offer({ email: r.email, status, source: "hunter", providerStatus: r.status })) return done();
      } else note(`hunter: ${r.email} is invalid`);
    } else if (r === null) note("hunter: no email found");
  } else if (!person && deps.hunterDomain) {
    const r = await deps.hunterDomain(domain);
    if (r) {
      pattern ??= r.pattern;
      const senior = r.people
        .filter((p) => p.name && !isGenericEmail(p.email))
        .sort((x, y) => titleRank(x.title ?? "") - titleRank(y.title ?? ""))[0];
      note(`hunter: domain search — ${r.people.length} people${r.pattern ? `, pattern ${r.pattern}` : ""}`);
      if (senior) {
        person = { name: senior.name!, title: senior.title, linkedin: senior.linkedin };
        personSource = "hunter";
        const status = mapProviderStatus(senior.status, senior.score);
        if (status && (await offer({ email: senior.email, status, source: "hunter", providerStatus: senior.status }))) return done();
      }
    }
  }

  // 4. CREDIT — Snov.io email finder by name.
  if (person && deps.snovFinder && (!best || best.status !== "verified")) {
    const r = await deps.snovFinder(domain, person.name);
    if (r?.email) {
      const status = mapProviderStatus(r.status);
      note(`snov: ${r.email} (${r.status ?? "no status"})`);
      if (status && (await offer({ email: r.email, status, source: "snov", providerStatus: r.status }))) return done();
    } else if (r === null) note("snov: no email found");
  }

  // 5. FREE — pattern guess from the company's email format.
  if (person && !best && pattern) {
    const guess = applyPattern(pattern, person.name, domain);
    if (guess) {
      note(`pattern: ${guess} from ${pattern}`);
      await offer({ email: guess, status: "unverified_guess", source: "pattern" });
    }
  } else if (person && !best && !pattern) {
    note("pattern: unknown company email format");
  }

  // 6. Fallback: best generic inbox + LinkedIn (done() fills these in).
  if (!best) note(generic ? `fallback: generic ${generic}` : "fallback: no email available");
  return done();
}
