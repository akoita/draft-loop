import { createHash } from "node:crypto";
import type { WritingPolicy } from "@draft-loop/domain";
import { writingPolicySchema } from "@draft-loop/schemas";
import { StorageValidationError } from "./storage-errors.js";

export function validatedWritingPolicy(value: unknown): WritingPolicy {
  const parsed = writingPolicySchema.safeParse(value);
  if (!parsed.success) {
    throw new StorageValidationError("Writing policy data is invalid.");
  }
  const normalizedChecksum = parsed.data.checksum.toLowerCase();
  if (
    createHash("sha256").update(parsed.data.content, "utf8").digest("hex") !== normalizedChecksum
  ) {
    throw new StorageValidationError("The writing policy content checksum is invalid.");
  }
  return {
    ...parsed.data,
    checksum: normalizedChecksum,
    lineage: parsed.data.lineage ?? { kind: "workspace" },
  } as WritingPolicy;
}
