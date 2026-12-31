import React, { useRef } from 'react';

import {
  CAMPAIGN_SAVE_CARD_ID,
  type describeSaveState,
  saveDetailsLabel,
} from '@/components/campaign/campaignSaveStatus';
import {
  type IPageStatusAction,
  PageStatusLink,
} from '@/components/common/PageStatusLink';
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
 * Status, evidence and action share the dashboard's three columns on desktop.
 * A saved campaign has two: the time joins the line under the heading.
 */
export function CampaignSaveBar({
  status,
  title,
  description,
  savedAt,
  layout,
  testId,
  headerAction,
  children,
}: {
  status: SaveStatus;
  title?: string;
  description?: React.ReactNode;
  /** The save time that completes the heading, before the description. */
  savedAt?: React.ReactNode;
  layout: 'pair' | 'single' | 'saved' | 'plain';
  testId?: string;
  /** Save Now, for the app header while it covers this bar. */
  headerAction?: IPageStatusAction;
  children?: React.ReactNode;
}): React.ReactElement {
  const [border, icon, color] = tones[status.variant];
  const heading = useRef<HTMLHeadingElement>(null);
  const label = title ?? status.label;
  const unsaved = label === 'Unsaved Changes';
  const columns =
    layout === 'pair'
      ? 'grid-cols-1 min-[640px]:grid-cols-[minmax(0,1fr)_360px] min-[1200px]:grid-cols-[280px_minmax(0,1fr)_376px]'
      : layout === 'single'
        ? 'grid-cols-[minmax(0,1fr)_112px] min-[640px]:grid-cols-[minmax(180px,2fr)_minmax(0,3fr)_168px] min-[1200px]:grid-cols-[280px_minmax(0,1fr)_376px]'
        : layout === 'saved'
          ? 'grid-cols-[minmax(0,1fr)_auto]'
          : 'grid-cols-1';
  const spacing = layout === 'saved' ? 'items-center pb-0' : 'items-start pb-4';
  return (
    <div
      className={`grid min-w-0 gap-3 border-t-2 pt-3 text-sm min-[640px]:gap-x-8 min-[1200px]:gap-y-2 ${border} ${spacing} ${columns}`}
      data-testid={testId}
    >
      {/* A recovery card can be taller than the screen: watch its heading. */}
      <PageStatusLink
        watch={heading}
        targetId={CAMPAIGN_SAVE_CARD_ID}
        label={unsaved ? 'Unsaved' : label}
        destination={unsaved ? 'View Details' : undefined}
        name={saveDetailsLabel(label, status.unsentDetail)}
        icon={icon}
        color={color}
        action={headerAction}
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
        <div className="mt-0.5 flex flex-wrap gap-x-3 empty:hidden">
          {savedAt}
          {description && (
            <p role="status" className="text-text-theme-secondary text-pretty">
              {description}
            </p>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}

function SaveFact({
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

/**
 * When the campaign was last saved. `inHeading` leaves the term to screen
 * readers, for the place right under the heading that says it is saved.
 */
export function LastSaved({
  heldEdits,
  restored,
  failed,
  inHeading = false,
}: {
  inHeading?: boolean;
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
  const time = savedAt ? (
    <time dateTime={savedAt}>{new Date(savedAt).toLocaleString()}</time>
  ) : (
    'Never saved'
  );
  if (inHeading)
    return (
      <dl className="tabular-nums" data-testid="campaign-last-saved">
        <dt className="sr-only">Last Saved</dt>
        <dd>{time}</dd>
      </dl>
    );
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
        {time}
      </SaveFact>
      {funds && (
        <>
          <SaveFact label="Loaded Balance">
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

/**
 * Saves the campaign now. Filled while the player has to save by hand, text
 * only while everything is saved, outlined otherwise. While a save runs, the
 * card's heading is the reason the button is off. The button has no colour
 * fade, so it never looks off after it is on again. `inHeader` leaves its room
 * empty while the app header has the button.
 */
export function SaveNowButton({
  needed,
  quiet,
  retry,
  saving,
  inHeader,
  ref,
  onSave,
}: {
  needed: boolean;
  quiet: boolean;
  retry: boolean;
  saving: boolean;
  inHeader: boolean;
  ref: React.Ref<HTMLButtonElement>;
  onSave: () => void;
}): React.ReactElement {
  return (
    <Button
      ref={ref}
      className={`!transition-none ${inHeader ? 'invisible' : ''}`}
      aria-hidden={inHeader || undefined}
      variant={needed ? 'primary' : quiet ? 'ghost' : 'secondary'}
      type="button"
      fullWidth
      onClick={onSave}
      disabled={saving}
      aria-describedby={saving ? CAMPAIGN_SAVE_CARD_ID : undefined}
      data-testid="campaign-save-now-btn"
    >
      {retry ? 'Retry Save' : 'Save Now'}
    </Button>
  );
}
