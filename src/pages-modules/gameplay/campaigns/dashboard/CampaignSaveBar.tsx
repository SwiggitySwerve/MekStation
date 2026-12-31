import React, { useId, useRef, useState } from 'react';

import {
  CAMPAIGN_SAVE_CARD_ID,
  type describeSaveState,
  saveDetailsLabel,
} from '@/components/campaign/campaignSaveStatus';
import { PageStatusLink } from '@/components/common/PageStatusLink';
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
  const heading = useRef<HTMLHeadingElement>(null);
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
      {/* A recovery card can be taller than the screen: watch its heading. */}
      <PageStatusLink
        watch={heading}
        targetId={CAMPAIGN_SAVE_CARD_ID}
        label={label}
        name={saveDetailsLabel(label, status.unsentDetail)}
        icon={icon}
        color={color}
      />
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
