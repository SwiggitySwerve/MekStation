import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import {
  CAMPAIGN_SAVE_CARD_ID,
  type describeSaveState,
  saveDetailsLabel,
} from '@/components/campaign/campaignSaveStatus';
import { AppIcon, Button } from '@/components/ui';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { formatCBills } from '@/types/campaign/Money';

type SaveStatus = ReturnType<typeof describeSaveState>;

const tones = {
  red: ['border-red-500', 'warning', 'text-danger'],
  warning: ['border-accent', 'clock', 'text-accent'],
  success: ['border-emerald-400', 'check-circle', 'text-emerald-400'],
  info: ['border-sky-400', 'clock', 'text-sky-400'],
  muted: ['border-edge-box', 'clock', 'text-text-theme-secondary'],
} as const;

/**
 * With less of the heading in view, the bar cuts its letters. A short page can
 * stop scrolling there, so waiting for the last pixel would show no status.
 */
const READABLE = 0.75;

/** A recovery card can be taller than the screen. Track the status itself. */
function useSaveLink() {
  const heading = useRef<HTMLHeadingElement>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [above, setAbove] = useState(false);
  useEffect(() => {
    const target = document.getElementById('page-status');
    if (
      !heading.current ||
      !target ||
      typeof IntersectionObserver === 'undefined'
    )
      return;
    // The top bar keeps the room, so neither scrolling nor a new state moves the menu.
    setSlot(target);
    const observer = new IntersectionObserver(
      ([entry]) => {
        setAbove(
          entry.intersectionRatio < READABLE &&
            entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0),
        );
      },
      { root: heading.current.closest('main'), threshold: READABLE },
    );
    observer.observe(heading.current);
    return () => observer.disconnect();
  }, []);
  return { heading, slot, above };
}

/** Status, evidence and action share the dashboard's three columns on desktop. */
export function CampaignSaveBar({
  status,
  title,
  description,
  layout,
  testId,
  children,
}: {
  status: SaveStatus;
  title?: string;
  description?: React.ReactNode;
  layout: 'pair' | 'single' | 'plain';
  testId?: string;
  children?: React.ReactNode;
}): React.ReactElement {
  const [border, icon, color] = tones[status.variant];
  const { heading, slot, above } = useSaveLink();
  const label = title ?? status.label;
  const columns =
    layout === 'pair'
      ? 'grid-cols-1 min-[640px]:grid-cols-[minmax(0,1fr)_360px] min-[1200px]:grid-cols-[280px_minmax(0,1fr)_376px]'
      : layout === 'single'
        ? 'grid-cols-[minmax(0,1fr)_112px] min-[640px]:grid-cols-[minmax(180px,2fr)_minmax(0,3fr)_168px] min-[1200px]:grid-cols-[280px_minmax(0,1fr)_376px]'
        : 'grid-cols-1';
  return (
    <div
      className={`grid min-w-0 items-start gap-3 border-t-2 pt-3 pb-4 text-sm min-[640px]:gap-x-8 min-[1200px]:gap-y-2 ${border} ${columns}`}
      data-testid={testId}
    >
      {slot &&
        createPortal(
          <a
            href={above ? `#${CAMPAIGN_SAVE_CARD_ID}` : undefined}
            aria-hidden={!above}
            aria-label={saveDetailsLabel(label, status.unsentDetail)}
            className={`focus-visible:outline-accent rounded-control text-text-theme-primary hover:bg-surface-raised flex min-h-11 min-w-11 items-center justify-center gap-2 text-sm focus-visible:outline-2 md:mr-2 ${above ? '' : 'invisible'}`}
          >
            <AppIcon name={icon} size="inline" className={color} />
            <span className="max-w-32 leading-4 text-balance underline underline-offset-2 max-[380px]:sr-only">
              {label}
            </span>
          </a>,
          slot,
        )}
      <div
        className={
          layout === 'pair'
            ? 'min-[640px]:col-span-full min-[1200px]:col-span-1'
            : ''
        }
      >
        <h2
          ref={heading}
          id={CAMPAIGN_SAVE_CARD_ID}
          tabIndex={-1}
          className="text-text-theme-primary text-card flex items-center gap-2 font-semibold"
        >
          <AppIcon name={icon} size="inline" className={color} />
          <span>
            {title ?? (
              <>
                {status.label === 'Saved' && 'Campaign '}
                {status.label === 'Conflict' && 'Save '}
                <span>{status.label}</span>
              </>
            )}
          </span>
        </h2>
        {description && (
          <p
            role="status"
            className="text-text-theme-secondary mt-0.5 text-pretty"
          >
            {description}
          </p>
        )}
      </div>
      {children}
    </div>
  );
}

export function SaveFact({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="grid grid-cols-[116px_minmax(0,1fr)] gap-3 py-0.5 min-[1200px]:grid-cols-[128px_minmax(0,1fr)]">
      <dt className="text-text-theme-secondary">{label}</dt>
      <dd className="[overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

/** Notes longer than this are cut to three lines, except on a wide screen. */
const LONG_NOTES = 180;

/** One copy of the campaign: its label and version, then the facts passed in. */
export function SaveCopy({
  testId,
  label,
  version,
  name,
  notes,
  date,
  changed,
}: {
  testId: string;
  label: string;
  version: React.ReactNode;
  name?: string;
  notes?: string;
  date?: string;
  changed?: string;
}): React.ReactElement {
  const labelId = useId();
  const [fullNotes, setFullNotes] = useState(false);
  const longNotes = (notes?.length ?? 0) > LONG_NOTES;
  return (
    <div data-testid={testId}>
      <div className="mb-0.5 flex items-baseline justify-between gap-4">
        <h3 id={labelId} className="font-semibold">
          {label}
        </h3>
        <span className="text-right">{version}</span>
      </div>
      <dl>
        {name !== undefined && <SaveFact label="Name">{name}</SaveFact>}
        {notes && (
          <div className="py-0.5">
            <dt className="text-text-theme-secondary">Notes</dt>
            <dd
              className={
                longNotes && !fullNotes
                  ? 'line-clamp-3 min-[1200px]:line-clamp-none'
                  : undefined
              }
            >
              {notes}
            </dd>
            {longNotes && (
              <dd className="mt-1 min-[1200px]:hidden">
                <Button
                  type="button"
                  aria-expanded={fullNotes}
                  aria-describedby={labelId}
                  onClick={() => setFullNotes(!fullNotes)}
                >
                  {fullNotes ? 'Show Less' : 'Show Full Notes'}
                </Button>
              </dd>
            )}
          </div>
        )}
        {date && <SaveFact label="Campaign Date">{date}</SaveFact>}
        {changed && <SaveFact label="Last Changed">{changed}</SaveFact>}
      </dl>
    </div>
  );
}

export function LastSaved({
  heldEdits,
  restored,
  failed,
}: {
  failed: boolean;
  heldEdits: boolean;
  restored: boolean;
}): React.ReactElement | null {
  const { lastSavedAt, version } = useCampaignPersistenceStore(
    (s) => s.metadata,
  );
  const funds = useCampaignPersistenceStore((s) =>
    restored ? s.lastPersistedCampaign?.finances : undefined,
  );
  const savedAt =
    lastSavedAt && !Number.isNaN(Date.parse(lastSavedAt)) ? lastSavedAt : null;
  if (heldEdits && !savedAt) return null;
  return (
    <dl
      className="col-span-full min-w-0 text-sm tabular-nums max-[640px]:row-start-2 min-[640px]:col-span-1"
      data-testid="campaign-last-saved"
    >
      <SaveFact
        label={
          heldEdits
            ? 'Last Server Save'
            : failed && savedAt
              ? 'Last successful save'
              : 'Last Saved'
        }
      >
        {heldEdits && <strong className="block">version {version}</strong>}
        {savedAt ? (
          <time dateTime={savedAt}>{new Date(savedAt).toLocaleString()}</time>
        ) : (
          'Never saved'
        )}
      </SaveFact>
      {funds && (
        <>
          <SaveFact label="Server Balance">
            {formatCBills(funds.balance.amount)}
          </SaveFact>
          <SaveFact label="Ledger Entries">
            {funds.transactions.length}
          </SaveFact>
        </>
      )}
    </dl>
  );
}
