import { z } from "zod";

export const nonEmptyString = z.string().trim().min(1, "must not be empty");

export const strictTimestampSchema = z
  .string()
  .refine(
    (value) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
      !Number.isNaN(Date.parse(value)),
    "must be a valid ISO timestamp",
  );

export const sha256ChecksumSchema = z
  .string()
  .regex(/^[a-f0-9]{64}$/iu, "must be a SHA-256 checksum")
  .transform((value) => value.toLowerCase());
