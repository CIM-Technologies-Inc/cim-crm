"use client";

// The one-time temporary password, with Copy and the handover rules (kickoff §7.4, OD-12).
// Used by Create user and Reset temporary password. The password lives only in the parent's
// state: leaving or reloading the page drops it.
import { useState } from "react";
import { Check, Copy } from "lucide-react";

import { buttonClass } from "@/components/ui/button";

export function TemporaryPasswordPanel({ password }: { password: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p id="temp-password-label" className="text-sm font-medium text-ink">
          Temporary password
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <code
            aria-labelledby="temp-password-label"
            className="rounded-lg border border-line-strong bg-surface px-3 py-2 font-mono text-base tracking-wide text-ink select-all"
          >
            {password}
          </code>
          <button type="button" onClick={copy} className={buttonClass.secondary}>
            {copied ? (
              <Check aria-hidden className="size-4 text-brand" />
            ) : (
              <Copy aria-hidden className="size-4" />
            )}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <p role="status" className="sr-only">
          {copied ? "Temporary password copied." : ""}
        </p>
      </div>

      <div className="rounded-lg border-l-4 border-accent bg-accent/10 px-3 py-2 text-sm text-ink">
        <p className="font-semibold">This password is shown only once.</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          <li>Give it to the user in person or by chat.</li>
          <li>Never send it in the same message as their email address.</li>
          <li>Delete the chat message after their first sign-in.</li>
          <li>It expires 24 hours from now if they do not sign in and change it.</li>
        </ul>
      </div>
    </div>
  );
}
