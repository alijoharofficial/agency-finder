import { offsetKm } from "@/lib/places/geo";
import type { RawPlace } from "@/lib/pipeline/clean";
import type { EmailInfo, LatLng, Person, SiteInfo, Socials } from "@/lib/types";

/**
 * Fictional Kuala Lumpur agencies for demo mode (no API key).
 * Positions are offsets from the chosen centre so the demo works anywhere.
 * Domains use the reserved-looking ".demo" TLD so nothing real is contacted.
 */
interface DemoAgency {
  slug: string;
  name: string;
  area: string;
  dx: number;
  dy: number;
  rating: number;
  reviews: number;
  website: boolean;
  emails: { local: string; domain?: string; mx?: boolean }[];
  socials: (keyof Socials)[];
  closed?: boolean;
}

/** Fictional people on demo "team pages": [name, title, personal email local part?] */
const DEMO_PEOPLE: Record<string, [string, string, string?][]> = {
  brightpixel: [["Aisyah Rahman", "Founder & CEO", "aisyah.rahman"], ["Jason Ong", "Head of Performance", "jason.ong"]],
  nadisocial: [["Daniel Lim", "Managing Director"]],
  rimbamedia: [["Arif Ismail", "Director"]],
  growthkl: [["Kavitha Nair", "Head of Growth", "kavitha"]],
  keris: [["Faizal Hassan", "Co-founder", "faizal.hassan"], ["Wei Jie Tan", "Head of Digital"]],
  tigabrand: [["Mei Ling Tan", "Creative Director"]],
  kopiandclicks: [["Hafiz Kamal", "Founder"]],
  datamatik: [["Priya Menon", "CEO"]],
};
const DEMO_FORM_ONLY = new Set(["lanternad", "viralbudaya", "mamakmedia"]);
const DEMO_HIRING = new Set(["nadisocial", "brightpixel", "keris", "growthkl", "kopiandclicks"]);

const D: DemoAgency[] = [
  { slug: "brightpixel", name: "BrightPixel Digital", area: "Jalan Ampang, KLCC", dx: 0.8, dy: 0.4, rating: 4.9, reviews: 212, website: true, emails: [{ local: "hello" }, { local: "projects" }], socials: ["linkedin", "facebook", "instagram"] },
  { slug: "kancilcreative", name: "Kancil Creative Studio", area: "Bangsar South", dx: -4.1, dy: -3.8, rating: 4.7, reviews: 98, website: true, emails: [{ local: "studio" }], socials: ["instagram", "facebook"] },
  { slug: "rimbamedia", name: "Rimba Media Sdn Bhd", area: "Mont Kiara", dx: -4.8, dy: 5.2, rating: 4.6, reviews: 154, website: true, emails: [{ local: "enquiry" }], socials: ["linkedin"] },
  { slug: "petalingads", name: "Petaling Ads Co.", area: "Petaling Jaya, SS2", dx: -9.6, dy: 0.9, rating: 4.4, reviews: 61, website: true, emails: [{ local: "petalingads.my", domain: "gmail.com" }], socials: ["facebook"] },
  { slug: "nadisocial", name: "Nadi Social Agency", area: "Bukit Bintang", dx: 0.9, dy: -0.6, rating: 4.8, reviews: 305, website: true, emails: [{ local: "hi" }, { local: "careers" }], socials: ["instagram", "linkedin", "facebook"] },
  { slug: "searchmerdeka", name: "Merdeka SEO Lab", area: "Cheras", dx: 3.9, dy: -4.6, rating: 4.3, reviews: 47, website: true, emails: [{ local: "audit" }], socials: ["linkedin"] },
  { slug: "tigabrand", name: "Tiga Branding House", area: "Damansara Heights", dx: -3.6, dy: 1.1, rating: 4.9, reviews: 129, website: true, emails: [{ local: "talk" }], socials: ["instagram", "linkedin"] },
  { slug: "growthkl", name: "GrowthKL Performance", area: "TTDI", dx: -6.4, dy: 2.3, rating: 4.5, reviews: 88, website: true, emails: [{ local: "growth" }, { local: "billing", domain: "growthkl-accounts.demo", mx: false }], socials: ["linkedin", "facebook"] },
  { slug: "pemasaranpintar", name: "Agensi Pemasaran Pintar", area: "Setapak", dx: 2.1, dy: 6.0, rating: 4.2, reviews: 33, website: true, emails: [{ local: "pemasaranpintar", domain: "yahoo.com" }], socials: ["facebook"] },
  { slug: "lanternad", name: "Lantern Advertising", area: "Chow Kit", dx: 0.2, dy: 1.9, rating: 4.1, reviews: 25, website: true, emails: [], socials: ["facebook"] },
  { slug: "orkidmarketing", name: "Orkid Marketing Collective", area: "Sri Hartamas", dx: -5.2, dy: 4.0, rating: 4.8, reviews: 176, website: true, emails: [{ local: "bonjour" }], socials: ["instagram"] },
  { slug: "jalanjalan", name: "JalanJalan Media", area: "Brickfields", dx: -1.5, dy: -1.9, rating: 4.0, reviews: 19, website: true, emails: [{ local: "jalanjalan.media", domain: "hotmail.com" }], socials: [] },
  { slug: "datamatik", name: "Datamatik Analytics & Ads", area: "Mid Valley", dx: -2.7, dy: -3.1, rating: 4.6, reviews: 72, website: true, emails: [{ local: "sales" }], socials: ["linkedin"] },
  { slug: "kopiandclicks", name: "Kopi & Clicks", area: "Taman Tun Dr Ismail", dx: -7.1, dy: 3.0, rating: 4.9, reviews: 241, website: true, emails: [{ local: "order" }, { local: "partner", domain: "clickpartners.demo" }], socials: ["instagram", "facebook"] },
  { slug: "naga", name: "Naga Creative Network", area: "Kepong", dx: -4.0, dy: 9.1, rating: 3.9, reviews: 14, website: false, emails: [], socials: [] },
  { slug: "pixelpantai", name: "Pixel Pantai Studio", area: "Ampang Jaya", dx: 6.3, dy: 1.2, rating: 4.7, reviews: 58, website: true, emails: [{ local: "studio" }], socials: ["instagram"] },
  { slug: "viralbudaya", name: "Viral Budaya Social", area: "Wangsa Maju", dx: 4.8, dy: 5.4, rating: 4.5, reviews: 66, website: true, emails: [], socials: ["instagram", "facebook"] },
  { slug: "sunwaymarketing", name: "Southway Marketing Partners", area: "Subang Jaya", dx: -14.2, dy: -6.0, rating: 4.4, reviews: 103, website: true, emails: [{ local: "contact" }], socials: ["linkedin"] },
  { slug: "rumahiklan", name: "Rumah Iklan Kreatif", area: "Titiwangsa", dx: 1.2, dy: 3.6, rating: 4.3, reviews: 41, website: true, emails: [{ local: "iklan" }], socials: ["facebook"] },
  { slug: "keris", name: "Keris Performance Marketing", area: "Bandar Utama", dx: -11.3, dy: 2.4, rating: 4.8, reviews: 189, website: true, emails: [{ local: "team" }, { local: "keris.pm", domain: "gmail.com" }], socials: ["linkedin", "instagram"] },
  { slug: "seriwordsmith", name: "Seri Wordsmith Content", area: "Puchong", dx: -6.9, dy: -13.1, rating: 4.6, reviews: 39, website: true, emails: [{ local: "write" }], socials: ["linkedin"] },
  { slug: "mamakmedia", name: "Mamak Media Lab", area: "Sentul", dx: -0.6, dy: 4.4, rating: 4.2, reviews: 52, website: true, emails: [], socials: [] },
  { slug: "oldtownbrand", name: "Old Town Brand Works", area: "Petaling Street", dx: 0.1, dy: -0.4, rating: 4.0, reviews: 9, website: true, emails: [{ local: "info" }], socials: ["facebook"], closed: true },
  { slug: "klcube", name: "KL Cube Digital", area: "Sri Petaling", dx: 0.4, dy: -9.0, rating: 4.5, reviews: 77, website: true, emails: [{ local: "hello" }], socials: ["linkedin", "facebook"] },
  { slug: "hartaads", name: "Harta Ads Malaysia", area: "Shah Alam", dx: -24.0, dy: -2.0, rating: 4.1, reviews: 28, website: true, emails: [{ local: "ads" }], socials: [] },
];

export const DEMO_COUNT = D.length;

export function demoRawPlaces(center: LatLng): RawPlace[] {
  return D.map((a, i) => {
    const p = offsetKm(center, a.dx, a.dy);
    const n = String(2000_0000 + i * 7919).slice(-8);
    return {
      id: `demo_${a.slug}`,
      displayName: { text: a.name },
      formattedAddress: `${10 + i}, ${a.area}, Kuala Lumpur, Malaysia (demo)`,
      location: { latitude: p.lat, longitude: p.lng },
      nationalPhoneNumber: `03-${n.slice(0, 4)} ${n.slice(4)}`,
      internationalPhoneNumber: `+60 3-${n.slice(0, 4)} ${n.slice(4)}`,
      websiteUri: a.website ? `https://www.${a.slug}.demo/` : undefined,
      rating: a.rating,
      userRatingCount: a.reviews,
      googleMapsUri: `https://www.google.com/maps/search/?api=1&query=${p.lat.toFixed(5)},${p.lng.toFixed(5)}`,
      businessStatus: a.closed ? "CLOSED_PERMANENTLY" : "OPERATIONAL",
    };
  });
}

export function isDemoPlace(placeId: string) {
  return placeId.startsWith("demo_");
}

export function demoScan(placeId: string): { emails: Omit<EmailInfo, "type">[]; socials: Socials; people: Person[]; site: SiteInfo } {
  const a = D.find((x) => `demo_${x.slug}` === placeId);
  if (!a) return { emails: [], socials: {}, people: [], site: { pagesChecked: [], reason: "no email on site" } };
  const socials: Socials = {};
  for (const s of a.socials) {
    socials[s] =
      s === "linkedin" ? `https://www.linkedin.com/company/${a.slug}-demo` : `https://www.${s}.com/${a.slug}.demo`;
  }
  const domain = `${a.slug}.demo`;
  const people: Person[] = (DEMO_PEOPLE[a.slug] ?? []).map(([name, title, local]) => ({
    name,
    title,
    email: local ? `${local}@${domain}` : undefined,
    source: "website",
  }));
  const emails = [
    ...a.emails.map((e) => ({ address: `${e.local}@${e.domain ?? domain}`, mxValid: null })),
    ...people.filter((p) => p.email).map((p) => ({ address: p.email!, mxValid: null })),
  ];
  const site = `https://www.${domain}`;
  const reason = emails.length ? undefined : DEMO_FORM_ONLY.has(a.slug) ? "contact form only" : "no email on site";
  const personal = people.find((p) => p.email);
  return {
    emails,
    socials,
    people,
    site: {
      pagesChecked: [`${site}/`, `${site}/contact`, `${site}/about`, ...(people.length ? [`${site}/our-team`] : [])],
      httpStatus: 200,
      finalUrl: `${site}/`,
      reason,
      agencyKeywords: true,
      hiring: DEMO_HIRING.has(a.slug),
      contactForm: DEMO_FORM_ONLY.has(a.slug) || a.emails.length > 0,
      pattern: personal ? (personal.email!.includes(".") ? "{first}.{last}" : "{first}") : undefined,
      scannedAt: Date.now(),
    },
  };
}

/** Demo MX result: everything resolves except domains explicitly marked as bad. */
export function demoMx(domain: string): boolean {
  for (const a of D) for (const e of a.emails) if (e.domain === domain && e.mx === false) return false;
  return true;
}
