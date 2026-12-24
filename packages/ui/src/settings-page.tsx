import { t } from "@lingui/core/macro";
import { type ReactNode, useId } from "react";

export interface SettingsGroup {
  readonly id: string;
  readonly title: string;
  readonly content: ReactNode;
}

/**
 * Settings as one card per group (#4040). On a wide window the groups are also listed beside the
 * cards, so a person reaches one without reading the others.
 */
export function SettingsPage({ groups }: { readonly groups: readonly SettingsGroup[] }) {
  const prefix = useId();
  return (
    <div className="settings-page">
      <nav className="settings-page-nav" aria-label={t`Settings groups`}>
        <ul>
          {groups.map((group) => (
            <li key={group.id}>
              <button
                type="button"
                onClick={() => {
                  const heading = document.getElementById(`${prefix}${group.id}`);
                  heading?.scrollIntoView({ block: "start" });
                  heading?.focus({ preventScroll: true });
                }}
              >
                {group.title}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="settings-page-groups">
        {groups.map((group) => (
          <section
            key={group.id}
            className={`panel settings-group settings-group-${group.id}`}
            aria-labelledby={`${prefix}${group.id}`}
          >
            <h2 id={`${prefix}${group.id}`} tabIndex={-1}>
              {group.title}
            </h2>
            {group.content}
          </section>
        ))}
      </div>
    </div>
  );
}

/** One setting on a line: what it is, what is set now or what it does, and its action. */
export function SettingsRow({
  title,
  detail,
  notice = null,
  children,
}: {
  readonly title: string;
  readonly detail: ReactNode;
  /** Something about the setting that needs attention, said below it. */
  readonly notice?: string | null;
  readonly children?: ReactNode;
}) {
  return (
    <div className="settings-line">
      <div className="settings-line-text">
        <h3>{title}</h3>
        <p>{detail}</p>
        {notice === null ? null : (
          <p className="settings-line-notice" role="status">
            {notice}
          </p>
        )}
      </div>
      {children}
    </div>
  );
}
