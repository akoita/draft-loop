/**
 * The Redakloop logo: a document inside a loop. This is the small version, with a larger loop and
 * two lines instead of three, because every screen shows it at 32 px or less. Its colours are fixed
 * and its edge line keeps the dark square visible on a dark screen. `apps/web` has the same drawing
 * in `public/showcase/mark.svg` and `index.html`; `landing.test.tsx` keeps them in step.
 */
export function BrandMark({ className = "rail-mark" }: { readonly className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect x=".5" y=".5" width="31" height="31" rx="7.5" fill="#0f1319" stroke="#39434f" />
      <path
        d="M5.2 14.1A11 11 0 0 1 24.2 8.6M24.6 4.6v4.2h-4.2M26.8 17.9A11 11 0 0 1 7.8 23.4M7.4 27.4v-4.2h4.2"
        fill="none"
        stroke="#2fd0b8"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="11.5" y="10" width="9" height="12" rx="1.5" fill="#fbfaf7" />
      <path d="M14 14h4M14 18h4" stroke="#0f7d6e" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
