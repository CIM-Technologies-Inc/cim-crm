"use client";

// The campaign's action buttons: Submit for approval, Approve, Reject, Close and Cancel.
// Which ones show comes from what the database says this person may do with this campaign
// (get_campaign's "can"); the actions and the database check again. Each asks first.
import { useRouter } from "next/navigation";
import {
  startTransition,
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Check, Send, Undo2, X, Flag } from "lucide-react";

import {
  cancelCampaign,
  closeCampaign,
  createCampaign,
  decideCampaign,
  submitCampaign,
  type CampaignActionState,
} from "@/app/(app)/campaigns/actions";
import {
  FieldError,
  FormMessage,
  RequiredLegend,
  RequiredMark,
  SubmitButton,
} from "@/components/forms/form-fields";
import { buttonClass } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Select, controlClass } from "@/components/ui/select";
import {
  FIELD_LABEL,
  campaignFieldId,
  focusCampaignField,
  showCampaignDetails,
  formatMoney,
  missingForSubmit,
} from "@/lib/campaigns/format";
import type { CampaignDetail, CampaignTemplate, NamedItem } from "@/lib/campaigns/campaigns";

import { DuplicateButton, SaveTemplateButton } from "./campaign-copy";
import { useCampaignPageState } from "./campaign-page-state";

const textareaClass = `${controlClass} h-auto sm:h-auto py-2 leading-relaxed`;

export function CampaignActions({
  campaign,
  approver,
}: {
  campaign: CampaignDetail;
  /** This person approves campaigns, so their own are approved when they submit them. */
  approver: boolean;
}) {
  const { can } = campaign;
  const [message, setMessage] = useState<string | null>(null);
  if (!message && !can.submit && !can.decide && !can.close && !can.cancel && !can.duplicate) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {message && (
        <p role="status" className="w-full text-right text-sm font-medium text-brand">
          {message}
        </p>
      )}
      {can.duplicate && <SaveTemplateButton campaign={campaign} onDone={setMessage} />}
      {can.duplicate && <DuplicateButton campaign={campaign} onDone={setMessage} />}
      {can.cancel && <CancelButton campaign={campaign} onDone={setMessage} />}
      {can.decide && <DecideButton campaign={campaign} approve={false} onDone={setMessage} />}
      {can.decide && <DecideButton campaign={campaign} approve onDone={setMessage} />}
      {can.submit && (
        <SubmitForApproval campaign={campaign} approver={approver} onDone={setMessage} />
      )}
      {can.close && <CloseButton campaign={campaign} onDone={setMessage} />}
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// Submit (or, for people who approve campaigns, approve). Before asking, the page checks
// for unsaved changes and for required fields still empty, and says so with links to them.
// The database checks the same again.
// ---------------------------------------------------------------------------------------
function SubmitForApproval({
  campaign,
  approver,
  onDone,
}: {
  campaign: CampaignDetail;
  approver: boolean;
  onDone: (message: string) => void;
}) {
  const page = useCampaignPageState();
  const [open, setOpen] = useState(false);
  const [openedWith, setOpenedWith] = useState<CampaignActionState | null>(null);
  const [rawState, run, pending] = useActionState(async () => {
    const result = await submitCampaign(campaign.id);
    if (result.done) {
      setOpen(false);
      onDone(result.done);
    }
    return result;
  }, {});
  const state = rawState === openedWith ? {} : rawState;
  const missing = missingForSubmit(campaign, campaign.can.set_budget);
  const mode = page.dirty ? "unsaved" : missing.length > 0 ? "missing" : "ready";

  // Close the dialog, then move to a field (the dialog gives the focus back first).
  function goTo(focus: () => void) {
    setOpen(false);
    setTimeout(focus, 50);
  }

  const verb = approver ? "approve" : "submit";
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpenedWith(rawState);
          if (mode === "missing") page.setShowMissing(true);
          setOpen(true);
        }}
        className={buttonClass.primary}
      >
        {approver ? (
          <Check aria-hidden="true" className="size-4" />
        ) : (
          <Send aria-hidden="true" className="size-4" />
        )}
        {approver ? "Approve campaign" : "Submit for approval"}
      </button>

      {mode === "unsaved" ? (
        <ConfirmDialog
          open={open}
          title="Save your changes first"
          confirmLabel="Go to Save changes"
          pendingLabel="…"
          onConfirm={() =>
            goTo(() => showCampaignDetails(() => document.getElementById("campaign-save")?.focus()))
          }
          onClose={() => setOpen(false)}
        >
          <p>
            This page has changes that aren&apos;t saved yet. Save them, then {verb} the campaign,
            so what gets {approver ? "approved" : "submitted"} is what you see.
          </p>
        </ConfirmDialog>
      ) : mode === "missing" ? (
        <ConfirmDialog
          open={open}
          title={`Before you ${verb}`}
          confirmLabel="Go to the first one"
          pendingLabel="…"
          onConfirm={() => goTo(() => focusCampaignField(missing[0]))}
          onClose={() => setOpen(false)}
        >
          <p>
            {campaign.code} still needs {missing.length === 1 ? "this" : "these"}. They are marked
            in red on the form.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            {missing.map((name) => (
              <li key={name}>
                <a
                  href={`#${campaignFieldId(name)}`}
                  onClick={(e) => {
                    e.preventDefault();
                    goTo(() => focusCampaignField(name));
                  }}
                  className="font-medium text-brand underline underline-offset-2"
                >
                  {FIELD_LABEL[name] ?? name}
                </a>
              </li>
            ))}
          </ul>
        </ConfirmDialog>
      ) : (
        <ConfirmDialog
          open={open}
          title={approver ? `Approve ${campaign.code}` : `Submit ${campaign.code} for approval`}
          confirmLabel={approver ? "Approve" : "Submit"}
          pendingLabel={approver ? "Approving…" : "Submitting…"}
          pending={pending}
          onConfirm={() => startTransition(() => run())}
          onClose={() => setOpen(false)}
        >
          {approver ? (
            <p>
              You approve campaigns, so this one is approved straight away. After that, its budget
              can&apos;t change.
            </p>
          ) : (
            <p>
              It goes to the people who approve campaigns, unless it can be approved straight away
              (for example, a budget below the approval threshold). While it waits, only people who
              can edit every campaign can change it.
            </p>
          )}
          {state.error && <FormMessage tone="error">{state.error}</FormMessage>}
        </ConfirmDialog>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------------------
// Approve (optional note) or reject (reason required).
// ---------------------------------------------------------------------------------------
function DecideButton({
  campaign,
  approve,
  onDone,
}: {
  campaign: CampaignDetail;
  approve: boolean;
  onDone: (message: string) => void;
}) {
  return (
    <FormDialogButton
      label={approve ? "Approve" : "Reject"}
      icon={approve ? Check : Undo2}
      primary={approve}
      title={approve ? `Approve ${campaign.code}` : `Reject ${campaign.code}`}
      submitLabel={approve ? "Approve" : "Reject"}
      pendingLabel={approve ? "Approving…" : "Rejecting…"}
      action={(prev, formData) => decideCampaign(campaign.id, approve, prev, formData)}
      onDone={onDone}
    >
      {(state) => (
        <>
          {approve ? (
            <p>
              Budget:{" "}
              <span className="font-semibold tabular-nums">
                {campaign.budget_visible
                  ? formatMoney(campaign.budget_amount, campaign.currency?.code)
                  : "hidden"}
              </span>
              {campaign.budget_visible && campaign.budget_amount === null && (
                <span className="block text-danger-ink">
                  Set a budget on the campaign before approving.
                </span>
              )}
            </p>
          ) : (
            <p>
              The campaign goes back to draft with your reason, so it can be changed and sent again.
            </p>
          )}
          <TextAreaField
            name="note"
            label={approve ? "Note" : "Reason"}
            required={!approve}
            hideMark
            error={state.fieldErrors?.note}
          />
        </>
      )}
    </FormDialogButton>
  );
}

// ---------------------------------------------------------------------------------------
// Close with the post-campaign review.
// ---------------------------------------------------------------------------------------
function CloseButton({
  campaign,
  onDone,
}: {
  campaign: CampaignDetail;
  onDone: (message: string) => void;
}) {
  return (
    <FormDialogButton
      label="Close campaign"
      icon={Flag}
      primary
      title={`Close ${campaign.code}`}
      submitLabel="Close campaign"
      pendingLabel="Closing…"
      action={(prev, formData) => closeCampaign(campaign.id, prev, formData)}
      onDone={onDone}
      wide
    >
      {(state) => (
        <>
          <p className="text-muted">
            The post-campaign review. A closed campaign can&apos;t be changed.
          </p>
          {campaign.spend && <CloseSpendNote campaign={campaign} spend={campaign.spend} />}
          <RequiredLegend />
          <div className="grid gap-4 sm:grid-cols-2">
            <InputField
              name="actual_leads"
              required
              label="Actual leads"
              inputMode="numeric"
              error={state.fieldErrors?.actual_leads}
            />
          </div>
          <TextAreaField
            name="results"
            label="Results"
            required
            maxLength={4000}
            error={state.fieldErrors?.results}
          />
          <TextAreaField
            name="learnings"
            label="Learnings"
            required
            maxLength={4000}
            error={state.fieldErrors?.learnings}
          />
        </>
      )}
    </FormDialogButton>
  );
}

/** The actual spend the review will record: the total of the recorded actual costs. */
function CloseSpendNote({
  campaign,
  spend,
}: {
  campaign: CampaignDetail;
  spend: NonNullable<CampaignDetail["spend"]>;
}) {
  const open = spend.expenses.filter((e) => !e.voided_at && e.kind === "committed").length;
  return (
    <div className="space-y-1 rounded-lg border border-line bg-surface px-3 py-2">
      <p>
        Actual spend:{" "}
        <strong className="tabular-nums">
          {formatMoney(spend.actual, campaign.currency?.code)}
        </strong>
        {campaign.budget_amount !== null && (
          <span className="text-muted">
            {" "}
            of {formatMoney(campaign.budget_amount, campaign.currency?.code)} budget
          </span>
        )}
      </p>
      <p className="text-[13px] text-muted">
        The total of the actual costs on the Spend tab.
        {open > 0 &&
          ` ${open} committed ${open === 1 ? "cost isn't" : "costs aren't"} marked as paid and won't count. Mark ${open === 1 ? "it" : "them"} as paid or void ${open === 1 ? "it" : "them"} first if needed.`}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// Cancel with a reason.
// ---------------------------------------------------------------------------------------
function CancelButton({
  campaign,
  onDone,
}: {
  campaign: CampaignDetail;
  onDone: (message: string) => void;
}) {
  return (
    <FormDialogButton
      label="Cancel campaign"
      icon={X}
      title={`Cancel ${campaign.code}`}
      submitLabel="Cancel campaign"
      pendingLabel="Cancelling…"
      danger
      action={(prev, formData) => cancelCampaign(campaign.id, prev, formData)}
      onDone={onDone}
    >
      {(state) => (
        <>
          <p>
            A cancelled campaign stays in the list and its history, but can&apos;t be changed or
            restarted.
          </p>
          <TextAreaField
            name="reason"
            label="Reason"
            required
            hideMark
            error={state.fieldErrors?.reason}
          />
        </>
      )}
    </FormDialogButton>
  );
}

// ---------------------------------------------------------------------------------------
// New campaign: a name, and an owner for people who may choose one.
// ---------------------------------------------------------------------------------------
export function NewCampaignForm({
  owners,
  me,
  templates = [],
  templateId = "",
}: {
  owners: NamedItem[];
  me: string;
  /** Active templates (migration 35); the form offers them when there are any. */
  templates?: CampaignTemplate[];
  /** The template to start from (from the Templates list's Use). */
  templateId?: string;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(
    async (prev: CampaignActionState, formData: FormData) => {
      const result = await createCampaign(prev, formData);
      if (result.campaignId) router.push(`/campaigns/${result.campaignId}`);
      return result;
    },
    {},
  );
  const ownerId = useId();
  const templateFieldId = useId();
  const [template, setTemplate] = useState(
    templates.some((t) => t.id === templateId) ? templateId : "",
  );
  const chosen = templates.find((t) => t.id === template);
  return (
    <form action={action} noValidate className="max-w-xl space-y-5">
      {templates.length > 0 && (
        <div className="space-y-1.5">
          <label htmlFor={templateFieldId} className="block text-sm font-medium text-ink">
            Start from
          </label>
          <Select
            id={templateFieldId}
            name="template_id"
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
            aria-invalid={state.fieldErrors?.template_id ? true : undefined}
            aria-describedby={`${templateFieldId}-hint${state.fieldErrors?.template_id ? ` ${templateFieldId}-error` : ""}`}
          >
            <option value="">A blank campaign</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                Template: {t.name}
              </option>
            ))}
          </Select>
          <p id={`${templateFieldId}-hint`} className="text-[13px] text-muted">
            {chosen
              ? `${chosen.description ? `${chosen.description} ` : ""}The template fills in its brand, type, objective, audience, channels and targets; you add the dates and the rest on the campaign's page.`
              : "A template fills in the brand, type, objective, audience, channels and targets."}
          </p>
          <FieldError id={`${templateFieldId}-error`} error={state.fieldErrors?.template_id} />
        </div>
      )}
      {/* With only the name to fill in, no asterisk (one-field forms, form-fields.tsx). */}
      {owners.length > 0 && <RequiredLegend />}
      <InputField
        name="name"
        label="Campaign name"
        required
        hideMark={owners.length === 0}
        maxLength={200}
        autoFocus
        error={state.fieldErrors?.name}
      />
      {owners.length > 0 && (
        <div className="space-y-1.5">
          <label htmlFor={ownerId} className="block text-sm font-medium text-ink">
            Owner
            <RequiredMark />
          </label>
          <Select
            id={ownerId}
            name="owner_id"
            defaultValue={owners.some((o) => o.id === me) ? me : ""}
            required
            aria-invalid={state.fieldErrors?.owner_id ? true : undefined}
            aria-describedby={state.fieldErrors?.owner_id ? `${ownerId}-error` : undefined}
          >
            <option value="" disabled>
              Choose an owner
            </option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </Select>
          <FieldError id={`${ownerId}-error`} error={state.fieldErrors?.owner_id} />
        </div>
      )}
      <p className="text-sm text-muted">
        The campaign starts as a draft. Fill in the rest on its page, then submit it for approval.
      </p>
      {state.error && <FormMessage tone="error">{state.error}</FormMessage>}
      <SubmitButton pending={pending} pendingText="Creating…" fullWidth={false}>
        Create draft
      </SubmitButton>
    </form>
  );
}

// ---------------------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------------------

/** A button that opens a dialog holding a small form. A fresh form each time it opens. */
export function FormDialogButton({
  label,
  icon: Icon,
  primary = false,
  danger = false,
  wide = false,
  buttonClassName,
  ariaLabel,
  title,
  submitLabel,
  pendingLabel,
  action,
  onDone,
  children,
}: {
  label: string;
  icon: typeof Check;
  primary?: boolean;
  danger?: boolean;
  wide?: boolean;
  /** Replaces the button's look (for example a small button in a table row). */
  buttonClassName?: string;
  /** The button's accessible name when its text alone is not enough. */
  ariaLabel?: string;
  title: string;
  submitLabel: string;
  pendingLabel: string;
  action: (prev: CampaignActionState, formData: FormData) => Promise<CampaignActionState>;
  onDone: (message: string) => void;
  children: (state: CampaignActionState) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // What the last try returned when the dialog opened: not shown again.
  const [openedWith, setOpenedWith] = useState<CampaignActionState | null>(null);
  const [rawState, run, pending] = useActionState(
    async (prev: CampaignActionState, formData: FormData) => {
      const result = await action(prev, formData);
      if (result.done) {
        setOpen(false);
        onDone(result.done);
      }
      return result;
    },
    {},
  );
  const state = rawState === openedWith ? {} : rawState;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setFormKey((k) => k + 1); // a fresh, empty form each time
          setOpenedWith(rawState);
          setOpen(true);
        }}
        aria-label={ariaLabel}
        className={buttonClassName ?? (primary ? buttonClass.primary : buttonClass.secondary)}
      >
        <Icon aria-hidden="true" className="size-4" />
        {label}
      </button>
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        onClose={(e) => {
          if (e.target === e.currentTarget) setOpen(false);
        }}
        onCancel={(e) => {
          if (pending) e.preventDefault();
        }}
        // Its own text layout: a dialog opened from a table cell must not take the cell's
        // one-line, right-aligned text.
        className={`m-auto ${wide ? "w-[min(36rem,calc(100vw-2rem))]" : "w-[min(28rem,calc(100vw-2rem))]"} rounded-lg border border-line bg-card p-0 text-left text-ink whitespace-normal shadow-lg backdrop:bg-ink/40`}
      >
        <form key={formKey} action={run} noValidate className="space-y-4 p-5 text-sm">
          <h2 id={titleId} className="font-heading text-lg font-semibold">
            {title}
          </h2>
          {children(state)}
          {state.error && <FormMessage tone="error">{state.error}</FormMessage>}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setOpen(false)}
              disabled={pending}
              className={buttonClass.secondary}
            >
              Back
            </button>
            <button
              type="submit"
              disabled={pending}
              className={danger ? buttonClass.danger : buttonClass.primary}
            >
              {pending ? pendingLabel : submitLabel}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

export function InputField({
  name,
  label,
  error,
  required,
  hideMark = false,
  hint,
  ...input
}: {
  name: string;
  label: string;
  error?: string;
  inputMode?: "decimal" | "numeric";
  required?: boolean;
  /** One-field forms: no asterisk, as every field is obviously needed. */
  hideMark?: boolean;
  maxLength?: number;
  autoFocus?: boolean;
  type?: "text" | "date" | "month";
  defaultValue?: string;
  min?: string;
  max?: string;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
        {required && !hideMark && <RequiredMark />}
      </label>
      <input
        id={id}
        name={name}
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={
          [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") ||
          undefined
        }
        required={required}
        className={`${controlClass} ${input.inputMode ? "tabular-nums" : ""}`}
        {...input}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-[13px] text-muted">
          {hint}
        </p>
      )}
      <FieldError id={`${id}-error`} error={error} />
    </div>
  );
}

export function TextAreaField({
  name,
  label,
  error,
  required,
  hideMark = false,
  maxLength = 1000,
  defaultValue,
}: {
  name: string;
  label: string;
  error?: string;
  required?: boolean;
  /** One-field forms: no asterisk, as every field is obviously needed. */
  hideMark?: boolean;
  maxLength?: number;
  defaultValue?: string;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
        {required && !hideMark && <RequiredMark />}
      </label>
      <textarea
        id={id}
        name={name}
        rows={3}
        required={required}
        maxLength={maxLength}
        defaultValue={defaultValue}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={textareaClass}
      />
      <FieldError id={`${id}-error`} error={error} />
    </div>
  );
}
