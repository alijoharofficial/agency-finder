// Fictional JSearch results for demo mode (no JSEARCH_API_KEY). Never shown as real data:
// every company uses a .demo domain and the run is badged "Demo data".
import type { RawJob } from "./filter";

const DAY = 86400_000;

interface DemoJob extends RawJob {
  /** Which demo queries return this job (substring match). */
  match: string[];
}

const desc = (s: string) =>
  `${s} You will plan and run campaigns across Meta Ads and Google Ads, build lead generation funnels, set up CRM automation and report on analytics. Full time role, hybrid working.`;

const J = (days: number): string => new Date(Date.now() - days * DAY).toISOString();

const JOBS: DemoJob[] = [
  { job_id: "demo-01", job_title: "Performance Marketing Manager", employer_name: "Kopi Labs Sdn Bhd", employer_website: "https://www.kopilabs.demo", job_city: "Kuala Lumpur", job_state: "Federal Territory of Kuala Lumpur", job_country: "MY", job_min_salary: 6000, job_max_salary: 8000, job_salary_period: "MONTH", job_salary_currency: "MYR", job_employment_type: "FULLTIME", job_description: desc("Kopi Labs is a growing D2C coffee brand."), job_posted_at_datetime_utc: J(1), match: ["performance", "paid media", "meta ads", "google ads"] },
  { job_id: "demo-02", job_title: "Digital Marketing Executive", employer_name: "Kopi Labs Sdn Bhd", employer_website: "https://www.kopilabs.demo", job_city: "Kuala Lumpur", job_state: "Federal Territory of Kuala Lumpur", job_country: "MY", job_employment_type: "FULLTIME", job_description: desc("Support our performance team."), job_posted_at_datetime_utc: J(4), match: ["digital marketing executive", "social media"] },
  { job_id: "demo-03", job_title: "Growth Manager", employer_name: "Lantern Pay (M) Sdn. Bhd.", employer_website: "https://lanternpay.demo", job_city: "Petaling Jaya", job_state: "Selangor", job_country: "MY", job_min_salary: 96000, job_max_salary: 120000, job_salary_period: "YEAR", job_employment_type: "FULLTIME", job_description: desc("Fintech scale-up hiring a growth lead. HubSpot and Zapier experience a plus."), job_posted_at_datetime_utc: J(2), match: ["growth", "performance"] },
  { job_id: "demo-04", job_title: "Social Media Marketing Specialist", employer_name: "Batik & Co", employer_website: "https://www.batikandco.demo", job_city: "Bangsar", job_state: "Kuala Lumpur", job_country: "MY", job_min_salary: 2200, job_max_salary: 2600, job_salary_period: "MONTH", job_employment_type: "FULLTIME", job_description: desc("Fashion label looking for a content-first social media marketer."), job_posted_at_datetime_utc: J(6), match: ["social media", "digital marketing"] },
  { job_id: "demo-05", job_title: "Marketing Automation Specialist", employer_name: "Tropika Health", employer_website: "https://tropikahealth.demo", job_city: "Cyberjaya", job_state: "Selangor", job_country: "MY", job_employment_type: "CONTRACTOR", job_description: desc("Clinic group automating patient follow-ups with WhatsApp, GoHighLevel and Make.com automation scenarios."), job_posted_at_datetime_utc: J(3), match: ["automation", "crm"] },
  { job_id: "demo-06", job_title: "AI Automation Consultant", employer_name: "Tropika Health", employer_website: "https://tropikahealth.demo", job_city: "Cyberjaya", job_state: "Selangor", job_country: "MY", job_employment_type: "CONTRACTOR", job_description: desc("Build AI automation for our booking flow."), job_posted_at_datetime_utc: J(9), match: ["ai automation", "process automation"] },
  { job_id: "demo-07", job_title: "Digital Project Manager", employer_name: "Pixelwave Studio", employer_website: "https://www.pixelwave.demo", job_city: "Subang Jaya", job_state: "Selangor", job_country: "MY", job_min_salary: 7000, job_max_salary: 9000, job_salary_period: "MONTH", job_employment_type: "FULLTIME", job_description: desc("Creative agency managing website and campaign projects for clients."), job_posted_at_datetime_utc: J(5), match: ["project manager", "account manager"] },
  { job_id: "demo-08", job_title: "Project Manager (Construction)", employer_name: "Bina Teguh Construction Sdn Bhd", employer_website: "https://binateguh.demo", job_city: "Shah Alam", job_state: "Selangor", job_country: "MY", job_min_salary: 8000, job_salary_period: "MONTH", job_employment_type: "FULLTIME", job_description: "Lead site teams for high-rise residential projects. CIDB registration required.", job_posted_at_datetime_utc: J(2), match: ["project manager"] },
  { job_id: "demo-09", job_title: "Account Manager", employer_name: "Selangor Steel Supplies", employer_website: "https://selsteel.demo", job_city: "Klang", job_state: "Selangor", job_country: "MY", job_employment_type: "FULLTIME", job_description: "Manage key accounts for structural steel and building materials. Visit construction sites weekly.", job_posted_at_datetime_utc: J(8), match: ["account manager"] },
  { job_id: "demo-10", job_title: "Digital Account Manager", employer_name: "Pixelwave Studio", employer_website: "https://www.pixelwave.demo", job_city: "Subang Jaya", job_state: "Selangor", job_country: "MY", job_employment_type: "FULLTIME", job_description: desc("Look after agency clients' paid media accounts."), job_posted_at_datetime_utc: J(12), match: ["account manager", "paid media"] },
  { job_id: "demo-11", job_title: "Performance Marketing Executive", employer_name: "Northpoint Digital", employer_website: "https://northpoint.demo", job_city: "George Town", job_state: "Penang", job_country: "MY", job_min_salary: 4500, job_salary_period: "MONTH", job_employment_type: "FULLTIME", job_description: desc("Penang-based agency."), job_posted_at_datetime_utc: J(2), match: ["performance", "google ads"] },
  { job_id: "demo-12", job_title: "Google Ads Specialist", employer_name: "Selatan Media", employer_website: "https://selatanmedia.demo", job_city: "Johor Bahru", job_state: "Johor", job_country: "MY", job_employment_type: "FULLTIME", job_description: desc("JB office, five days on-site."), job_posted_at_datetime_utc: J(1), match: ["google ads", "paid media"] },
  { job_id: "demo-13", job_title: "Digital Marketing Manager", employer_name: "TalentHub Recruitment Sdn Bhd", employer_website: "https://talenthub.demo", job_city: "Kuala Lumpur", job_state: "Kuala Lumpur", job_country: "MY", job_min_salary: 9000, job_max_salary: 12000, job_salary_period: "MONTH", job_employment_type: "FULLTIME", job_description: desc("Our client, a regional e-commerce player, is hiring."), job_posted_at_datetime_utc: J(3), match: ["digital marketing manager", "performance"] },
  { job_id: "demo-14", job_title: "Digital Marketing Manager", employer_name: "Shopee Malaysia", employer_website: "https://shopee.demo", job_city: "Kuala Lumpur", job_state: "Kuala Lumpur", job_country: "MY", job_employment_type: "FULLTIME", job_description: desc("Lead marketplace campaigns."), job_posted_at_datetime_utc: J(2), match: ["digital marketing manager", "growth"] },
  { job_id: "demo-15", job_title: "Meta Ads Specialist (Remote)", employer_name: "Sendiri Commerce", employer_website: "https://sendiri.demo", job_city: null, job_state: null, job_country: "MY", job_location: "Malaysia", job_is_remote: true, job_min_salary: 25, job_salary_period: "HOUR", job_employment_type: "CONTRACTOR", job_description: desc("Fully remote e-commerce brand."), job_posted_at_datetime_utc: J(1), match: ["meta ads", "in malaysia"] },
  { job_id: "demo-16", job_title: "Marketing Automation Freelancer", employer_name: "Kedai Kraf", employer_website: "https://kedaikraf.demo", job_city: null, job_country: "MY", job_location: "Malaysia", job_is_remote: true, job_employment_type: "PARTTIME", job_description: desc("Part-time remote: Klaviyo and Zapier flows."), job_posted_at_datetime_utc: J(10), match: ["in malaysia", "marketing automation"] },
  { job_id: "demo-17", job_title: "Paid Media Specialist", employer_name: "Hijau Fresh Market", employer_website: "https://hijaufresh.demo", job_city: "Puchong", job_state: "Selangor", job_country: "MY", job_min_salary: 4000, job_max_salary: 5500, job_salary_period: "MONTH", job_employment_type: "FULLTIME", job_description: desc("Grocery delivery start-up."), job_posted_at_datetime_utc: J(4), match: ["paid media", "meta ads", "google ads"] },
  { job_id: "demo-18", job_title: "CRM Executive", employer_name: "Hijau Fresh Market", employer_website: "https://hijaufresh.demo", job_city: "Puchong", job_state: "Selangor", job_country: "MY", job_min_salary: 3200, job_salary_period: "MONTH", job_employment_type: "FULLTIME", job_description: desc("Own our CRM and loyalty programme."), job_posted_at_datetime_utc: J(15), match: ["crm"] },
  { job_id: "demo-19", job_title: "Marketing Intern", employer_name: "Batik & Co", employer_website: "https://www.batikandco.demo", job_city: "Kuala Lumpur", job_country: "MY", job_employment_type: "INTERN", job_description: desc("3-month internship."), job_posted_at_datetime_utc: J(2), match: ["digital marketing", "social media"] },
  { job_id: "demo-20", job_title: "Growth Marketing Lead", employer_name: "Kampung Cloud", employer_website: "https://kampungcloud.demo", job_city: "Singapore", job_country: "SG", job_employment_type: "FULLTIME", job_description: desc("Singapore HQ."), job_posted_at_datetime_utc: J(2), match: ["growth", "in malaysia"] },
];

/** Demo jobs for a query (same job may come back for several queries → exercised as duplicates). */
export function demoJobs(query: string): RawJob[] {
  const q = query.toLowerCase();
  return JOBS.filter((j) => j.match.some((m) => q.includes(m))).map((d) => {
    const j: RawJob & { match?: string[] } = { ...d };
    delete j.match;
    return { ...j, job_publisher: "Demo Jobs", job_apply_link: `https://jobs.example/${j.job_id}` };
  });
}

const DEMO_SITES: Record<string, { emails: string[]; people?: { name: string; title: string; email?: string }[]; phone?: string }> = {
  "kopilabs.demo": { emails: ["careers@kopilabs.demo", "hello@kopilabs.demo"], people: [{ name: "Nadia Hamzah", title: "Head of Marketing", email: "nadia@kopilabs.demo" }], phone: "03-2201 4410" },
  "lanternpay.demo": { emails: ["info@lanternpay.demo"], people: [{ name: "Marcus Tan", title: "Co-founder & CEO" }], phone: "03-7722 9001" },
  "batikandco.demo": { emails: ["hello@batikandco.demo", "billing@batikandco.demo"] },
  "tropikahealth.demo": { emails: ["hr@tropikahealth.demo", "info@tropikahealth.demo"], phone: "03-8318 2200" },
  "pixelwave.demo": { emails: ["studio@pixelwave.demo"], people: [{ name: "Daniel Lim", title: "Managing Director" }], phone: "03-5612 0099" },
  "sendiri.demo": { emails: [] },
  "kedaikraf.demo": { emails: ["sales@kedaikraf.demo"], phone: "011-2345 6789" },
  "hijaufresh.demo": { emails: ["talent@hijaufresh.demo"], people: [{ name: "Farah Aziz", title: "Marketing Manager", email: "farah.aziz@hijaufresh.demo" }], phone: "03-8060 1188" },
  "talenthub.demo": { emails: ["jobs@talenthub.demo"] },
};

export function demoCompanySite(domain: string) {
  return DEMO_SITES[domain.replace(/^www\./, "")] ?? { emails: [] };
}
