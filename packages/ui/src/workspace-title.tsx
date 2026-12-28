export function PencilIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path
        d="M4.5 19.5h3.8L18.6 9.2a2.7 2.7 0 0 0-3.8-3.8L4.5 15.7v3.8Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="m13.5 6.7 3.8 3.8" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

/** The workspace heading. */
export function WorkspaceTitle({ name }: { readonly name: string }) {
  return (
    <div className="workspace-title">
      <h1 title={name}>{name}</h1>
    </div>
  );
}
