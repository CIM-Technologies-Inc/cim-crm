"use client";

// Confirmation for high-impact actions (kickoff §7.4). A native <dialog> opened with
// showModal(): the browser keeps focus inside it, Escape closes it, and focus goes back to
// the button that opened it.
import { useEffect, useId, useRef, type ReactNode } from "react";

import { buttonClass } from "./button";

export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  pendingLabel,
  cancelLabel = "Cancel",
  pending = false,
  danger = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  pendingLabel: string;
  /** The button that keeps things as they are. It comes first, so it has focus on opening. */
  cancelLabel?: string;
  pending?: boolean;
  /** Red confirm button, for actions such as deactivating. */
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={(e) => {
        if (e.target === e.currentTarget) onClose(); // only this dialog's own close
      }}
      onCancel={(e) => {
        // Keep it open while the change is being saved.
        if (e.target === e.currentTarget && pending) e.preventDefault();
      }}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg border border-line bg-card p-0 text-ink shadow-lg backdrop:bg-ink/40"
    >
      <div className="space-y-4 p-5">
        <h2 id={titleId} className="font-heading text-lg font-semibold">
          {title}
        </h2>
        <div className="space-y-3 text-sm">{children}</div>
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className={buttonClass.secondary}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className={danger ? buttonClass.danger : buttonClass.primary}
          >
            {pending ? pendingLabel : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
