import { z } from "zod";

/** Marks an answer of a feature that only the deployment's listed organisations see for now. */
export const previewSchema = z
  .literal(true)
  .optional()
  .describe("Present while only some organisations see this feature.");
