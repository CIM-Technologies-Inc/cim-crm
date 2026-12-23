"use client";

// Ask before leaving a page with unsaved changes. Render <UnsavedChangesGuard dirty={…} />
// in a form that tracks its own changes. While dirty:
//   * refresh, closing the tab or typing an address: the browser's own "Leave site?" box
//     (its wording cannot be changed);
//   * a link inside the app (sidebar, breadcrumb, any <a>): the click is stopped before the
//     page changes and our own dialog asks; "Leave without saving" then follows the link;
//   * a form marked data-leaves-page (Sign out): asked the same way, then sent.
// Not covered: the browser's Back button inside the app. Next.js offers no reliable way to
// hold it without breaking the history. Links opened in a new tab are not stopped.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ConfirmDialog } from "./confirm-dialog";

type Pending = { kind: "link"; href: string } | { kind: "form"; form: HTMLFormElement };

export function UnsavedChangesGuard({ dirty }: { dirty: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState<Pending | null>(null);
  // Set just before going on, so our own listeners let that one navigation through.
  const leaving = useRef(false);

  useEffect(() => {
    if (!dirty) return;
    leaving.current = false;

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!leaving.current) e.preventDefault();
    };

    // Capture phase on the document runs before React's own handlers (and Next.js <Link>),
    // so stopping the event here keeps the page where it is.
    const onClick = (e: MouseEvent) => {
      if (leaving.current || e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // new tab or window
      const link = (e.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      if (link.target && link.target !== "_self") return;
      if (link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return; // leaves the app: beforeunload asks
      const here = new URL(window.location.href);
      if (url.pathname === here.pathname && url.search === here.search) return; // same page
      e.preventDefault();
      e.stopPropagation();
      setPending({ kind: "link", href: url.pathname + url.search + url.hash });
    };

    const onSubmit = (e: SubmitEvent) => {
      if (leaving.current) return;
      const form = e.target;
      if (!(form instanceof HTMLFormElement) || !form.hasAttribute("data-leaves-page")) return;
      e.preventDefault();
      e.stopPropagation();
      setPending({ kind: "form", form });
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, [dirty]);

  function leave() {
    const next = pending;
    setPending(null);
    if (!next) return;
    leaving.current = true;
    if (next.kind === "link") router.push(next.href);
    else next.form.requestSubmit();
  }

  return (
    <ConfirmDialog
      open={pending !== null}
      title="Leave without saving?"
      confirmLabel="Leave without saving"
      pendingLabel="Leaving…"
      cancelLabel="Stay on this page"
      danger
      onConfirm={leave}
      onClose={() => setPending(null)}
    >
      <p>
        Your changes on this page haven&apos;t been saved. If you leave now, they&apos;ll be lost.
      </p>
    </ConfirmDialog>
  );
}
