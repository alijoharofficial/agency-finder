/** JSearch's employment_types values (client-safe). */
export const JSEARCH_EMPLOYMENT_TYPES = ["FULLTIME", "PARTTIME", "CONTRACTOR", "INTERN"] as const;
export type JSearchEmploymentType = (typeof JSEARCH_EMPLOYMENT_TYPES)[number];
export const JSEARCH_EMPLOYMENT_LABEL: Record<JSearchEmploymentType, string> = { FULLTIME: "Full-time", PARTTIME: "Part-time", CONTRACTOR: "Contractor", INTERN: "Internship" };
