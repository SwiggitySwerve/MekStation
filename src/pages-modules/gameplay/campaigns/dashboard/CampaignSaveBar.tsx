import React, { useRef } from 'react';

import {
  CAMPAIGN_SAVE_CARD_ID,
  type describeSaveState,
  saveDetailsLabel,
} from '@/components/campaign/campaignSaveStatus';
import { PageStatusLink } from '@/components/common/PageStatusLink';
import { AppIcon } from '@/components/ui';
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
  const unsaved = label === 'Unsaved Changes';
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
        label={unsaved ? 'Unsaved' : label}
        destination={unsaved ? 'View Details' : undefined}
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
