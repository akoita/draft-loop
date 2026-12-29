import { t } from "@lingui/core/macro";
import {
  createContext,
  type ReactNode,
  type Ref,
  useCallback,
  useContext,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useRememberedFold } from "./remembered-fold.js";

/** A section of the shown page, as the menu links to it. */
export interface PageSectionLink {
  readonly id: string;
  readonly title: string;
  /** How many items it holds; left out while unknown or none. */
  readonly count?: number | undefined;
}

interface PageSections {
  readonly links: readonly PageSectionLink[];
  readonly put: (link: PageSectionLink) => void;
  readonly drop: (id: string) => void;
}

const PageSectionsContext = createContext<PageSections>({
  links: [],
  put: () => undefined,
  drop: () => undefined,
});

/** Whether `left` comes before `right` on the page; sections can appear in any order. */
function comesBefore(left: string, right: string): boolean {
  const [first, second] = [document.getElementById(left), document.getElementById(right)];
  if (first === null || second === null) return false;
  return (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

/** The links with one added or updated, in the order `before` gives. */
export function withSection(
  links: readonly PageSectionLink[],
  link: PageSectionLink,
  before: (left: string, right: string) => boolean,
): readonly PageSectionLink[] {
  if (links.some(({ id }) => id === link.id)) {
    return links.map((known) => (known.id === link.id ? link : known));
  }
  const at = links.findIndex(({ id }) => before(link.id, id));
  return at === -1 ? [...links, link] : [...links.slice(0, at), link, ...links.slice(at)];
}

/**
 * Collects the sections of the shown page. Each `PageSection` announces itself while it is on
 * screen, so the menu never links to one that this person or this server does not have.
 */
export function PageSectionsProvider({ children }: { readonly children: ReactNode }) {
  const [links, setLinks] = useState<readonly PageSectionLink[]>([]);
  const put = useCallback(
    (link: PageSectionLink) => setLinks((current) => withSection(current, link, comesBefore)),
    [],
  );
  const drop = useCallback(
    (id: string) => setLinks((current) => current.filter((known) => known.id !== id)),
    [],
  );
  const value = useMemo(() => ({ links, put, drop }), [links, put, drop]);
  return <PageSectionsContext.Provider value={value}>{children}</PageSectionsContext.Provider>;
}

/** The sections of the shown page, from top to bottom; none when it has fewer than two. */
export function usePageSections(): readonly PageSectionLink[] {
  const { links } = useContext(PageSectionsContext);
  return links.length < 2 ? [] : links;
}

/** Lists a part of the page among its sections while the calling component is on screen. */
export function usePageSectionLink({ id, title, count }: PageSectionLink): void {
  const { put, drop } = useContext(PageSectionsContext);
  useEffect(() => put({ id, title, count }), [put, id, title, count]);
  useEffect(() => () => drop(id), [drop, id]);
}

/** Lists a `<details id>` that a list draws, where the hook has no component of its own. */
export function PageSectionEntry(link: PageSectionLink) {
  usePageSectionLink(link);
  return null;
}

/** Unfolds a section the way the browser's own find-in-page does. */
export function unfoldPageSection(section: Element | null): void {
  if (section instanceof HTMLDetailsElement) section.open = true;
  section?.querySelector(":scope > .page-section-body")?.dispatchEvent(new Event("beforematch"));
}

/** Unfolds a section, brings it to the top and moves focus to its name; false when absent. */
export function showPageSection(id: string): boolean {
  const section = document.getElementById(id);
  if (section === null) return false;
  unfoldPageSection(section);
  // After the unfolded content is laid out: a folded last section has no room to reach the top.
  requestAnimationFrame(() => {
    section.scrollIntoView({ block: "start" });
    section
      .querySelector<HTMLElement>(":scope > .page-section-title button, :scope > summary")
      ?.focus({ preventScroll: true });
  });
  return true;
}

/** Back to the top of the shown page, for its menu entry pressed while it is shown. */
export function showPageTop(): void {
  document.querySelector(".app-pages h1")?.scrollIntoView({ block: "end" });
}

/**
 * One foldable section of a page. Its name is a heading that folds it, the count stays readable
 * while it is folded, and the fold is remembered on this device. Folded content keeps its state
 * and is still found by the browser's find-in-page where that exists.
 */
export function PageSection({
  id,
  title,
  count,
  className,
  ref,
  children,
}: {
  readonly id: string;
  readonly title: string;
  /** How many items the section holds, once known. */
  readonly count?: number | undefined;
  readonly className?: string;
  readonly ref?: Ref<HTMLElement>;
  readonly children: ReactNode;
}) {
  const ids = useId();
  const [open, setOpen] = useRememberedFold(id);
  usePageSectionLink({ id, title, count });
  const section = useRef<HTMLElement>(null);
  useImperativeHandle(ref, () => section.current as HTMLElement);
  const body = useRef<HTMLDivElement>(null);
  // React writes `hidden` as a plain boolean; this value keeps folded text findable.
  useLayoutEffect(() => {
    if (!open) body.current?.setAttribute("hidden", "until-found");
  }, [open]);
  useEffect(() => {
    const element = body.current;
    if (element === null) return;
    const unfold = () => setOpen(true);
    element.addEventListener("beforematch", unfold);
    return () => element.removeEventListener("beforematch", unfold);
  }, [setOpen]);
  return (
    <section
      ref={section}
      id={id}
      tabIndex={-1}
      className={`panel host-panel page-section${className === undefined ? "" : ` ${className}`}`}
      aria-labelledby={`${ids}-title`}
    >
      <h2 className="page-section-title">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${ids}-body`}
          onClick={() => setOpen(!open)}
        >
          <Chevron />
          <span id={`${ids}-title`}>{title}</span>
          {count === undefined || count === 0 ? null : (
            <span className="page-section-count">{count}</span>
          )}
        </button>
      </h2>
      <div ref={body} id={`${ids}-body`} className="page-section-body" hidden={!open}>
        {children}
      </div>
    </section>
  );
}

/** Points right while folded and down while open, by the `aria-expanded` of its button. */
export function Chevron() {
  return (
    <svg
      className="fold-chevron"
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="m6 3.5 4.5 4.5L6 12.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * The same links on the page itself, for windows whose menu has no room for them: one row that
 * scrolls sideways and stays at the top.
 */
export function PageSectionBar() {
  const links = usePageSections();
  if (links.length === 0) return null;
  return (
    <nav className="page-section-bar" aria-label={t`On this page`}>
      <ul>
        {links.map(({ id, title, count }) => (
          <li key={id}>
            <button type="button" onClick={() => showPageSection(id)}>
              {title}
              {count === undefined || count === 0 ? null : (
                <span className="page-section-count">{count}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
