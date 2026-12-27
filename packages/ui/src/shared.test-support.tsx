import type { ReactNode } from "react";
import { renderToStaticMarkup as renderPlain } from "react-dom/server";
import { DisplayPreferenceProvider } from "./display-preference.js";

/** Fixtures and helpers the test files of this package share. */

/** The form as Show everything shows it; the simple path's own tests render it plainly. */
export function renderToStaticMarkup(node: ReactNode): string {
  return renderPlain(
    <DisplayPreferenceProvider value={{ preference: { mode: "everything", guideHidden: false } }}>
      {node}
    </DisplayPreferenceProvider>,
  );
}

export const provenance = {
  storeId: "store-1",
  knowledgeBaseId: "ckb-1",
  sourceId: "source-1",
  versionId: "version-1",
  kind: "candidate-provided" as const,
};
