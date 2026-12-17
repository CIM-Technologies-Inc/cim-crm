// Button and button-link styles. One height (40px; 44px on phones for thumbs), 8px corners,
// green only for the page's main action, red only to confirm a high-impact action.
const base =
  "inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 h-11 sm:h-10 text-sm font-semibold no-underline " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand " +
  "disabled:cursor-not-allowed disabled:opacity-60";

export const buttonClass = {
  primary: `${base} border border-brand bg-brand text-white hover:bg-brand-hover hover:text-white`,
  secondary: `${base} border border-line-strong bg-card text-ink hover:bg-surface hover:text-ink`,
  ghost: `${base} border border-transparent text-muted hover:bg-surface hover:text-ink`,
  /** Only for confirming a high-impact action, such as deactivating a user. */
  danger: `${base} border border-danger bg-danger text-white hover:bg-danger-ink hover:text-white`,
} as const;
