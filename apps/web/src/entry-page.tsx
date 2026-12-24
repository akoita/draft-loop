import { BrandMark } from "@draft-loop/ui/brand-mark";
import { t } from "@lingui/core/macro";
import type { ReactNode } from "react";
import { PreferencesBar } from "./shell-actions.js";

/** The mark and the name, above the first heading of every page before the app opens. */
export function EntryBrand() {
  return (
    <p className="entry-brand">
      <BrandMark className="entry-brand-mark" />
      {t`Redakloop`}
    </p>
  );
}

/** One card in the middle of the window: sign-in, sign-up and an unreachable service. */
export function EntryCard({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <>
      <PreferencesBar />
      <main className="sign-in">
        <EntryBrand />
        <div className="entry-card">
          <h1>{title}</h1>
          {children}
        </div>
      </main>
    </>
  );
}
