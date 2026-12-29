"use client";

// The Links tab (migration 34): the campaign's tracking links, each with Copy link. Editors
// and the campaign's owner or creator create links from draft until the campaign is approved,
// and retire or restore them; get_campaign's can.manage_links says so, and the actions and
// the database check again. The database makes the tags and the address: the dialog shows a
// preview built the same way, and the list shows what was saved.
import { startTransition, useActionState, useEffect, useId, useState } from "react";
import { Check, Copy, Plus, RotateCcw } from "lucide-react";

import {
  createLink,
  setLinkRetired,
  type CampaignActionState,
} from "@/app/(app)/campaigns/actions";
import { FieldError, RequiredLegend, RequiredMark } from "@/components/forms/form-fields";
import { buttonClass } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LocalDateTime } from "@/components/ui/local-date-time";
import { Select, controlClass } from "@/components/ui/select";
import type { CampaignDetail, CampaignLink, Choice } from "@/lib/campaigns/campaigns";

import { FormDialogButton } from "./campaign-actions";

const small = `${buttonClass.secondary} h-9 sm:h-8 px-2.5 text-[13px]`;

export function CampaignLinks({
  campaign,
  links,
  channels,
  mediums,
}: {
  campaign: CampaignDetail;
  links: CampaignLink[];
  /** The campaign's channels, with their codes where the list has them. */
  channels: Choice[];
  mediums: Choice[];
}) {
  const [message, setMessage] = useState<string | null>(null);
  const canManage = campaign.can.manage_links === true;
  const live = links.filter((l) => l.status === "active");

  return (
    <section aria-labelledby="links-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="links-heading" className="font-heading text-base font-semibold text-ink">
          Tracking links{" "}
          <span className="text-sm font-normal text-muted">
            ({live.length}
            {live.length !== links.length && `, ${links.length - live.length} retired`})
          </span>
        </h2>
        {canManage && channels.length > 0 && mediums.length > 0 && (
          <CreateLink
            campaign={campaign}
            channels={channels}
            mediums={mediums}
            onDone={setMessage}
          />
        )}
      </div>
      <p className="max-w-3xl text-[13px] text-muted">
        Use one link for each ad, post or email. The tags tell the website which campaign, channel
        and ad brought the visitor; later, inquiries from the link are tied to this campaign.
      </p>
      {message && (
        <p role="status" className="text-sm font-medium text-brand">
          {message}
        </p>
      )}
      <WhyNoChanges campaign={campaign} channels={channels} mediums={mediums} />
      {links.length === 0 ? (
        <p className="border-y border-line py-4 text-sm text-muted">No links yet.</p>
      ) : (
        <ul className="divide-y divide-line-soft border-y border-line">
          {links.map((l) => (
            <LinkRow key={l.id} link={l} canManage={canManage} onDone={setMessage} />
          ))}
        </ul>
      )}
    </section>
  );
}

function WhyNoChanges({
  campaign,
  channels,
  mediums,
}: {
  campaign: CampaignDetail;
  channels: Choice[];
  mediums: Choice[];
}) {
  let text: string | null = null;
  if (campaign.can.manage_links) {
    if (channels.length === 0) text = "Add a channel on the Details tab to create links.";
    else if (mediums.length === 0) {
      text = "The Link mediums list is empty. Ask the Marketing Director to add mediums.";
    }
  } else if (campaign.status === "closed") {
    text = "This campaign is closed. Its links can't change.";
  } else if (campaign.status === "cancelled") {
    text = "This campaign is cancelled. Its links can't change.";
  } else {
    text = "Your role can see this campaign's links but not change them.";
  }
  return text ? <p className="text-[13px] text-muted">{text}</p> : null;
}

// ---------------------------------------------------------------------------------------
// One link: label, channel and medium, the address with Copy link, Retire or Restore.
// ---------------------------------------------------------------------------------------
function LinkRow({
  link,
  canManage,
  onDone,
}: {
  link: CampaignLink;
  canManage: boolean;
  onDone: (message: string) => void;
}) {
  const retired = link.status === "retired";
  const [confirming, setConfirming] = useState(false);
  const [state, run, pending] = useActionState(
    async (_prev: CampaignActionState, next: boolean) => {
      const result = await setLinkRetired(link.id, next);
      if (result.done) {
        setConfirming(false);
        onDone(result.done);
      }
      return result;
    },
    {},
  );

  return (
    <li className={`space-y-2 px-1 py-3 text-sm ${retired ? "text-muted" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={`font-medium ${retired ? "" : "text-ink"}`}>
            {link.label}
            {retired && <span className="ml-2 text-[13px] font-normal">(retired)</span>}
          </p>
          <p className="text-[13px] text-muted">
            {link.channel} · {link.medium}
            {link.term && ` · keyword: ${link.term}`}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {!retired && <CopyButton url={link.url} label={link.label} />}
          {canManage &&
            (retired ? (
              <button
                type="button"
                className={small}
                disabled={pending}
                onClick={() => startTransition(() => run(false))}
                aria-label={`Restore ${link.label}`}
              >
                <RotateCcw aria-hidden className="size-3.5" />
                {pending ? "Restoring…" : "Restore"}
              </button>
            ) : (
              <button
                type="button"
                className={small}
                onClick={() => setConfirming(true)}
                aria-label={`Retire ${link.label}`}
              >
                Retire
              </button>
            ))}
        </div>
      </div>
      <p
        className={`rounded-md bg-surface px-2.5 py-1.5 font-mono text-[12px] break-all ${retired ? "line-through" : "text-ink"}`}
      >
        {link.url}
      </p>
      <p className="text-xs text-muted">
        Created by {link.created_by ?? "a removed user"},{" "}
        <LocalDateTime value={link.created_at} dateOnly />
        {retired && link.retired_at && (
          <>
            . Retired by {link.retired_by ?? "a removed user"},{" "}
            <LocalDateTime value={link.retired_at} dateOnly />
          </>
        )}
      </p>
      {!confirming && state.error && (
        <p role="alert" className="text-[13px] text-danger-ink">
          {state.error}
        </p>
      )}
      <ConfirmDialog
        open={confirming}
        title={`Retire ${link.label}`}
        confirmLabel="Retire"
        pendingLabel="Retiring…"
        pending={pending}
        onConfirm={() => startTransition(() => run(true))}
        onClose={() => setConfirming(false)}
      >
        <p>
          Retire the link <strong>{link.label}</strong>?
        </p>
        <p className="text-muted">
          It stays in the list, greyed out, and can be restored. Ads that already use it keep
          working: the address still opens the page. The change is recorded in Change History.
        </p>
        {state.error && <p className="text-danger-ink">{state.error}</p>}
      </ConfirmDialog>
    </li>
  );
}

function CopyButton({ url, label }: { url: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button
      type="button"
      className={small}
      aria-label={`Copy link: ${label}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? (
        <Check aria-hidden className="size-3.5 text-brand" />
      ) : (
        <Copy aria-hidden className="size-3.5" />
      )}
      <span aria-live="polite">{copied ? "Copied" : "Copy link"}</span>
    </button>
  );
}

// ---------------------------------------------------------------------------------------
// Create a link, with the finished address shown as you type.
// ---------------------------------------------------------------------------------------
function CreateLink({
  campaign,
  channels,
  mediums,
  onDone,
}: {
  campaign: CampaignDetail;
  channels: Choice[];
  mediums: Choice[];
  onDone: (message: string) => void;
}) {
  return (
    <FormDialogButton
      label="Create link"
      icon={Plus}
      primary
      wide
      title={`Create a tracking link for ${campaign.code}`}
      submitLabel="Create link"
      pendingLabel="Creating…"
      action={(prev, formData) => createLink(campaign.id, prev, formData)}
      onDone={onDone}
    >
      {(state) => (
        <LinkFields campaign={campaign} channels={channels} mediums={mediums} state={state} />
      )}
    </FormDialogButton>
  );
}

function LinkFields({
  campaign,
  channels,
  mediums,
  state,
}: {
  campaign: CampaignDetail;
  channels: Choice[];
  mediums: Choice[];
  state: CampaignActionState;
}) {
  // Kept in state, so a refused try keeps what was typed and the preview can follow it.
  const [label, setLabel] = useState("");
  const [channelId, setChannelId] = useState(channels.length === 1 ? channels[0].id : "");
  const [mediumId, setMediumId] = useState("");
  const [destination, setDestination] = useState("https://");
  const [term, setTerm] = useState("");
  const channel = channels.find((c) => c.id === channelId);
  const medium = mediums.find((m) => m.id === mediumId);
  const preview =
    channel && medium && utmSlug(label) && /^https:\/\/[^\s/?#]+\.[^\s/?#]+/i.test(destination)
      ? linkAddress(destination.trim(), {
          utm_source: utmSlug(channel.code ?? channel.name),
          utm_medium: utmSlug(medium.code ?? medium.name),
          utm_campaign: utmSlug(campaign.code),
          utm_content: utmSlug(label),
          utm_term: term.trim() || null,
        })
      : null;

  return (
    <>
      <RequiredLegend />
      <TextInput
        name="label"
        label="Label"
        required
        maxLength={100}
        value={label}
        onChange={setLabel}
        hint="Which ad, post or email, for example “January carousel ad”. It becomes utm_content."
        error={state.fieldErrors?.label}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <ChoiceSelect
          name="channel_id"
          label="Channel"
          placeholder="Choose a channel"
          choices={channels}
          value={channelId}
          onChange={setChannelId}
          error={state.fieldErrors?.channel_id}
        />
        <ChoiceSelect
          name="medium_id"
          label="Medium"
          placeholder="Choose a medium"
          choices={mediums}
          value={mediumId}
          onChange={setMediumId}
          error={state.fieldErrors?.medium_id}
        />
      </div>
      <TextInput
        name="destination"
        label="Destination address"
        required
        maxLength={2000}
        value={destination}
        onChange={setDestination}
        hint="The page the link opens, starting with https://. Its own parameters are kept."
        error={state.fieldErrors?.destination}
      />
      <TextInput
        name="term"
        label="Keyword (optional)"
        maxLength={100}
        value={term}
        onChange={setTerm}
        hint="For Google Ads: the keyword the ad is for. It becomes utm_term."
        error={state.fieldErrors?.term}
      />
      <div className="space-y-1.5">
        <p className="text-sm font-medium text-ink">Finished link</p>
        <p
          aria-live="polite"
          className="rounded-md bg-surface px-2.5 py-2 font-mono text-[12px] break-all text-ink"
        >
          {preview ?? (
            <span className="font-sans text-[13px] text-muted">
              Fill in the label, channel, medium and destination to see the link.
            </span>
          )}
        </p>
      </div>
    </>
  );
}

function TextInput({
  name,
  label,
  required,
  maxLength,
  value,
  onChange,
  hint,
  error,
}: {
  name: string;
  label: string;
  required?: boolean;
  maxLength: number;
  value: string;
  onChange: (value: string) => void;
  hint: string;
  error?: string;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
        {required && <RequiredMark />}
      </label>
      <input
        id={id}
        name={name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        maxLength={maxLength}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
        className={controlClass}
      />
      <p id={`${id}-hint`} className="text-[13px] text-muted">
        {hint}
      </p>
      <FieldError id={`${id}-error`} error={error} />
    </div>
  );
}

function ChoiceSelect({
  name,
  label,
  placeholder,
  choices,
  value,
  onChange,
  error,
}: {
  name: string;
  label: string;
  placeholder: string;
  choices: Choice[];
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
        <RequiredMark />
      </label>
      <Select
        id={id}
        name={name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        <option value="" disabled>
          {placeholder}
        </option>
        {choices.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Select>
      <FieldError id={`${id}-error`} error={error} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// The preview: the same rules as private.utm_slug, url_encode and campaign_link_url.
// ---------------------------------------------------------------------------------------
function utmSlug(text: string): string {
  const trim = (s: string) => s.replace(/^-+|-+$/g, "");
  return trim(trim(text.toLowerCase().replace(/[^a-z0-9_]+/g, "-")).slice(0, 100));
}

function urlEncode(text: string): string {
  return encodeURIComponent(text).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function linkAddress(destination: string, tags: Record<string, string | null>): string {
  const hash = destination.indexOf("#");
  const fragment = hash >= 0 ? destination.slice(hash) : "";
  const rest = hash >= 0 ? destination.slice(0, hash) : destination;
  const q = rest.indexOf("?");
  const base = q >= 0 ? rest.slice(0, q) : rest;
  const kept = (q >= 0 ? rest.slice(q + 1) : "")
    .split("&")
    .filter((p) => p !== "" && !/^utm_/i.test(p.split("=")[0]));
  const added = Object.entries(tags)
    .filter(([, v]) => v !== null)
    .map(([k, v]) => `${k}=${k === "utm_term" ? urlEncode(v!) : v}`);
  return `${base}?${[...kept, ...added].join("&")}${fragment}`;
}
