import { t } from "@lingui/core/macro";
import type { CareerFlowStep } from "./career-flow.js";

type CareerPage = Extract<CareerFlowStep, "evidence" | "profile">;

const tabs = (): readonly { readonly page: CareerPage; readonly label: string }[] => [
  { page: "evidence", label: t`Evidence` },
  { page: "profile", label: t`Profile` },
];

/**
 * The switch between the two career pages, beside their title. Each side is its own page, so this
 * is page navigation with `aria-current`, not an ARIA tablist. A page without a handler in
 * `onOpen` is left out, such as the profile on a host with no profile workflow, and a switch with
 * one side only is not shown.
 */
export function CareerPageTabs({
  current,
  onOpen = {},
}: {
  readonly current: CareerPage;
  readonly onOpen?: Partial<Readonly<Record<CareerFlowStep, () => void>>>;
}) {
  const shown = tabs().filter(({ page }) => page === current || onOpen[page] !== undefined);
  if (shown.length < 2) return null;
  return (
    <nav className="career-tabs" aria-label={t`Your career`}>
      <ul className="career-tabs-list">
        {shown.map(({ page, label }) => (
          <li key={page}>
            {page === current ? (
              <span className="career-tab career-tab-current" aria-current="page">
                {label}
              </span>
            ) : (
              <button className="career-tab" type="button" onClick={onOpen[page]}>
                {label}
              </button>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
