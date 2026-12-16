// Class lists for the collapsible sidebar (see app-shell.tsx). The sidebar <nav> has
// class "group/nav" and data-rail = auto | yes | no; "auto" means icons-only on tablets
// (1024-1279px) and open on wider screens. Written out in full because Tailwind only finds
// whole class names in the source.

/** Hidden while the sidebar shows icons only. */
export const FULL_ONLY =
  "lg:group-data-[rail=yes]/nav:hidden lg:max-xl:group-data-[rail=auto]/nav:hidden";

/** Shown (flex) only while the sidebar shows icons only. */
export const RAIL_ONLY_FLEX =
  "hidden lg:group-data-[rail=yes]/nav:flex lg:max-xl:group-data-[rail=auto]/nav:flex";

/** Shown (block) only while the sidebar shows icons only. */
export const RAIL_ONLY_BLOCK =
  "hidden lg:group-data-[rail=yes]/nav:block lg:max-xl:group-data-[rail=auto]/nav:block";

/** A nav item while icons only: centred, no side padding, no active bar. */
export const RAIL_ITEM =
  "lg:group-data-[rail=yes]/nav:justify-center lg:group-data-[rail=yes]/nav:px-0 lg:group-data-[rail=yes]/nav:pr-0 lg:group-data-[rail=yes]/nav:after:hidden " +
  "lg:max-xl:group-data-[rail=auto]/nav:justify-center lg:max-xl:group-data-[rail=auto]/nav:px-0 lg:max-xl:group-data-[rail=auto]/nav:pr-0 lg:max-xl:group-data-[rail=auto]/nav:after:hidden";

/** The user's card while icons only: stacked and centred. */
export const RAIL_STACK =
  "lg:group-data-[rail=yes]/nav:flex-col lg:group-data-[rail=yes]/nav:px-0 " +
  "lg:max-xl:group-data-[rail=auto]/nav:flex-col lg:max-xl:group-data-[rail=auto]/nav:px-0";
