"use client";

// Duplicate a campaign and keep templates (migration 35). Duplicate and Save as template show
// on the campaign page for holders of campaigns.duplicate (the Director and Manager);
// get_campaign's can.duplicate says so, and the actions and the database check again. The
// Templates list is theirs too: rename, retire and restore. Everyone who can create campaigns
// starts from a template on New campaign.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useState } from "react";
import { Copy, FilePlus2, LayoutTemplate, Pencil, RotateCcw } from "lucide-react";

import {
  duplicateCampaign,
  saveAsTemplate,
  setTemplateRetired,
  updateTemplate,
  type CampaignActionState,
} from "@/app/(app)/campaigns/actions";
import { buttonClass } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LocalDateTime } from "@/components/ui/local-date-time";
import type { CampaignDetail, CampaignTemplate } from "@/lib/campaigns/campaigns";

import { FormDialogButton, InputField, TextAreaField } from "./campaign-actions";

const small = `${buttonClass.secondary} h-9 sm:h-8 px-2.5 text-[13px]`;

// ---------------------------------------------------------------------------------------
// Duplicate: opens the copy, or, when retired list values were left off, says which.
// ---------------------------------------------------------------------------------------
export function DuplicateButton({
  campaign,
  onDone,
}: {
  campaign: CampaignDetail;
  onDone: (message: string) => void;
}) {
  const router = useRouter();
  return (
    <FormDialogButton
      label="Duplicate"
      icon={Copy}
      title={`Duplicate ${campaign.code}`}
      submitLabel="Duplicate"
      pendingLabel="Duplicating…"
      action={async (prev, formData) => {
        const result = await duplicateCampaign(campaign.id, prev, formData);
        if (result.campaignId && !/Left off/.test(result.done ?? "")) {
          router.push(`/campaigns/${result.campaignId}`);
        }
        return result;
      }}
      onDone={onDone}
    >
      {(state) => (
        <>
          <p>
            A new draft with the same brand, type, objective, audience, channels, industries,
            regions, targets and budget. You own it. Its dates are left empty; costs, results, links
            and the timeline are not copied.
          </p>
          <InputField
            name="name"
            label="Name of the copy"
            required
            hideMark
            maxLength={200}
            autoFocus
            defaultValue={`Copy of ${campaign.name}`.slice(0, 200)}
            error={state.fieldErrors?.name}
          />
        </>
      )}
    </FormDialogButton>
  );
}

export function SaveTemplateButton({
  campaign,
  onDone,
}: {
  campaign: CampaignDetail;
  onDone: (message: string) => void;
}) {
  return (
    <FormDialogButton
      label="Save as template"
      icon={LayoutTemplate}
      title="Save as template"
      submitLabel="Save template"
      pendingLabel="Saving…"
      action={(prev, formData) => saveAsTemplate(campaign.id, prev, formData)}
      onDone={onDone}
    >
      {(state) => (
        <>
          <p>
            Saves the brand, type, objective, audience, channels, industries, regions and targets of{" "}
            {campaign.code} as a starting point for new campaigns. No dates, budget or owner.
            Everyone who creates campaigns can use it.
          </p>
          <InputField
            name="name"
            label="Template name"
            required
            maxLength={100}
            autoFocus
            error={state.fieldErrors?.name}
          />
          <TextAreaField
            name="description"
            label="Description (optional)"
            maxLength={500}
            error={state.fieldErrors?.description}
          />
        </>
      )}
    </FormDialogButton>
  );
}

// ---------------------------------------------------------------------------------------
// The Templates list (Campaigns page, for template keepers).
// ---------------------------------------------------------------------------------------
export function TemplateList({ templates }: { templates: CampaignTemplate[] }) {
  const [message, setMessage] = useState<string | null>(null);
  const active = templates.filter((t) => t.status === "active");
  const retired = templates.filter((t) => t.status === "retired");
  return (
    <section aria-labelledby="templates-heading" className="max-w-4xl space-y-3">
      <h2 id="templates-heading" className="font-heading text-base font-semibold text-ink">
        Templates{" "}
        <span className="text-sm font-normal text-muted">
          ({active.length}
          {retired.length > 0 && `, ${retired.length} retired`})
        </span>
      </h2>
      <p className="text-[13px] text-muted">
        Save a template from a campaign&apos;s page (Save as template). Everyone who creates
        campaigns can start from an active one on New campaign.
      </p>
      {message && (
        <p role="status" className="text-sm font-medium text-brand">
          {message}
        </p>
      )}
      {templates.length === 0 ? (
        <p className="border-y border-line py-4 text-sm text-muted">No templates yet.</p>
      ) : (
        <ul className="divide-y divide-line-soft border-y border-line">
          {[...active, ...retired].map((t) => (
            <TemplateRow key={t.id} template={t} onDone={setMessage} />
          ))}
        </ul>
      )}
    </section>
  );
}

function TemplateRow({
  template: t,
  onDone,
}: {
  template: CampaignTemplate;
  onDone: (message: string) => void;
}) {
  const retired = t.status === "retired";
  const [confirming, setConfirming] = useState(false);
  const [state, run, pending] = useActionState(
    async (_prev: CampaignActionState, next: boolean) => {
      const result = await setTemplateRetired(t.id, next);
      if (result.done) {
        setConfirming(false);
        onDone(result.done);
      }
      return result;
    },
    {},
  );
  const facts = [t.brand_name, t.type_name, t.channel_names.join(", ")].filter(Boolean);

  return (
    <li className={`space-y-1.5 px-1 py-3 text-sm ${retired ? "text-muted" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={`font-medium ${retired ? "" : "text-ink"}`}>
            {t.name}
            {retired && <span className="ml-2 text-[13px] font-normal">(retired)</span>}
          </p>
          {t.description && <p className="text-[13px] text-ink/80">{t.description}</p>}
          <p className="text-[13px] text-muted">
            {facts.length ? facts.join(" · ") : "No brand, type or channels"}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {!retired && (
            <Link
              href={`/campaigns/new?${new URLSearchParams({ template: t.id })}`}
              className={`${small} no-underline`}
              aria-label={`New campaign from ${t.name}`}
            >
              <FilePlus2 aria-hidden className="size-3.5" />
              Use
            </Link>
          )}
          <FormDialogButton
            label="Rename"
            icon={Pencil}
            buttonClassName={small}
            ariaLabel={`Rename ${t.name}`}
            title={`Rename ${t.name}`}
            submitLabel="Save"
            pendingLabel="Saving…"
            action={(prev, formData) => updateTemplate(t.id, prev, formData)}
            onDone={onDone}
          >
            {(s) => (
              <>
                <InputField
                  name="name"
                  label="Template name"
                  required
                  maxLength={100}
                  autoFocus
                  defaultValue={t.name}
                  error={s.fieldErrors?.name}
                />
                <TextAreaField
                  name="description"
                  label="Description (optional)"
                  maxLength={500}
                  defaultValue={t.description ?? ""}
                  error={s.fieldErrors?.description}
                />
              </>
            )}
          </FormDialogButton>
          {retired ? (
            <button
              type="button"
              className={small}
              disabled={pending}
              onClick={() => startTransition(() => run(false))}
              aria-label={`Restore ${t.name}`}
            >
              <RotateCcw aria-hidden className="size-3.5" />
              {pending ? "Restoring…" : "Restore"}
            </button>
          ) : (
            <button
              type="button"
              className={small}
              onClick={() => setConfirming(true)}
              aria-label={`Retire ${t.name}`}
            >
              Retire
            </button>
          )}
        </div>
      </div>
      <p className="text-xs text-muted">
        {t.source_code && `Saved from ${t.source_code}. `}
        Last changed by {t.updated_by_name ?? "a removed user"},{" "}
        <LocalDateTime value={t.updated_at} dateOnly />
      </p>
      {!confirming && state.error && (
        <p role="alert" className="text-[13px] text-danger-ink">
          {state.error}
        </p>
      )}
      <ConfirmDialog
        open={confirming}
        title={`Retire ${t.name}`}
        confirmLabel="Retire"
        pendingLabel="Retiring…"
        pending={pending}
        onConfirm={() => startTransition(() => run(true))}
        onClose={() => setConfirming(false)}
      >
        <p>
          Retire the template <strong>{t.name}</strong>?
        </p>
        <p className="text-muted">
          It is hidden from New campaign and can be restored. Campaigns already made from it
          don&apos;t change. The change is recorded in Change History.
        </p>
        {state.error && <p className="text-danger-ink">{state.error}</p>}
      </ConfirmDialog>
    </li>
  );
}
