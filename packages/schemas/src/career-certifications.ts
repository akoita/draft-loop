import { z } from "zod";

/**
 * The certifications a person imported from their files or added by hand (#4229), kept as the
 * `career-certifications.json` workspace setting.
 */

/** The most certifications kept for one person. */
export const maximumCareerCertifications = 500;

/** `YYYY`, `YYYY-MM` or `YYYY-MM-DD`, as exactly as the file said. */
export const certificationDateSchema = z
  .string()
  .regex(/^(?:19|20)\d{2}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/u);

export const careerCertificationSchema = z.strictObject({
  id: z.string().regex(/^certification-[0-9a-f]{16}$/u),
  kind: z.enum(["certification", "course"]),
  name: z.string().min(1).max(200),
  issuer: z.string().max(200).optional(),
  issuedOn: certificationDateSchema.optional(),
  expiresOn: certificationDateSchema.optional(),
  url: z
    .url({ protocol: /^https$/u })
    .max(2_000)
    .optional(),
  credentialId: z.string().max(120).optional(),
  /** `person` when they typed it, or checked what a certificate in PDF seems to say (#4358). */
  origin: z.enum(["badge", "linkedin", "person"]),
  importedAt: z.string(),
  /**
   * How the profile holds it: `added` as a new fact, `completed` when the import only gave dates
   * to a fact the profile had, `listed` when the profile names it in a line with others.
   */
  held: z.enum(["added", "completed", "listed"]),
  /** What the profile says about it, when it is not a fact the import added. */
  profileText: z.string().max(2_000).optional(),
  /** Whether the profile gives another year than the file. Nothing was changed then. */
  disagrees: z.boolean().optional(),
  /** The profile facts the import added, for undo. */
  factIds: z.array(z.string().max(120)).max(5),
  /** The person took it out: importing it again does not put it back. */
  takenOut: z.boolean().optional(),
});
export type CareerCertification = z.infer<typeof careerCertificationSchema>;

export const careerCertificationsSettingsSchema = z.strictObject({
  schemaVersion: z.literal(1),
  certifications: z.array(careerCertificationSchema).max(maximumCareerCertifications),
});
export type CareerCertificationsSettings = z.infer<typeof careerCertificationsSettingsSchema>;

/** Whether the last day a date can mean is before a day, `YYYY-MM-DD`. */
export function certificationExpired(expiresOn: string | undefined, today: string): boolean {
  if (expiresOn === undefined) return false;
  // A month or a year counts as valid until its end, so a longer day compares as later.
  return expiresOn < today.slice(0, expiresOn.length);
}
