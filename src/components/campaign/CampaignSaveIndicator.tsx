import Link from 'next/link';

import { AppIcon, Badge } from '@/components/ui';
import { useCampaignDamageStore } from '@/stores/campaign/campaignRepair';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';

import { campaignSaveHref, describeSaveState } from './campaignSaveStatus';
import { HostOnly } from './coop/HostOnly';

function useSaveIndicator(campaignId: string) {
  // On a conflicting reload the server record identifies the campaign,
  // but its save token has deliberately not been adopted.
  const heldCampaignId = useCampaignPersistenceStore(
    (s) => s.conflictServerRecord?.campaignId ?? s.campaignId,
  );
  const saveState = useCampaignPersistenceStore((s) => s.saveState);
  const dirty = useCampaignPersistenceStore((s) => s.dirty);
  const recoveredPendingWrite = useCampaignPersistenceStore(
    (s) => s.recoveredPendingWrite,
  );
  const saveConflict = useCampaignPersistenceStore((s) => s.saveConflict);
  const readOnly = useCampaignDamageStore(({ damaged }) => damaged[campaignId]);
  const status = describeSaveState(
    {
      saveState,
      dirty,
      recoveredPendingWrite,
      saveConflict,
    },
    readOnly,
  );

  return {
    status:
      heldCampaignId === campaignId && status.showInNavigation ? status : null,
    readOnly,
    conflict: saveState === 'conflict',
  };
}

/**
 * Shared navigation status; the dashboard card owns recovery actions. Where
 * that card is in view, this only announces the state: the card is not a live
 * region that outlasts every state.
 */
export function CampaignSaveIndicator({
  campaignId,
  className = 'min-h-11 px-3',
  withRecoveryNotice = false,
  announceOnly = false,
}: {
  campaignId: string;
  className?: string;
  /** The recovery notice owns the unsent-edit link when present. */
  withRecoveryNotice?: boolean;
  /** The page shows the state itself, so there is nothing to see or open. */
  announceOnly?: boolean;
}): React.ReactElement | null {
  const { status, readOnly, conflict } = useSaveIndicator(campaignId);
  if (withRecoveryNotice && readOnly && status?.unsentDetail) return null;
  return (
    <div
      role="status"
      aria-label="Campaign save status"
      aria-live="polite"
      aria-atomic="true"
    >
      {status && announceOnly && (
        <span className="sr-only">
          {status.unsentDetail
            ? `${status.label}. ${status.unsentDetail}`
            : status.label}
        </span>
      )}
      {status && !announceOnly && (
        <Link
          prefetch={false}
          href={campaignSaveHref(campaignId)}
          className={`text-text-theme-secondary focus-visible:ring-accent rounded-control flex items-center gap-2 text-sm focus-visible:ring-2 focus-visible:outline-none ${className}`}
          aria-label={`Campaign save: ${status.label}. ${status.unsentDetail ?? ''} View save details.`}
        >
          {readOnly && status.unsentDetail ? (
            <>
              <AppIcon
                name="warning"
                size="inline"
                className="text-amber-400"
              />
              <span className="text-text-theme-primary font-normal">
                {conflict ? 'Conflict · Edits Unsent' : status.label}
              </span>
              <span className="text-accent underline underline-offset-2">
                Save Details
              </span>
            </>
          ) : (
            <>
              <Badge variant={status.variant} size="sm">
                {status.label}
              </Badge>
              {status.unsentDetail && <span>Changes unsent</span>}
            </>
          )}
        </Link>
      )}
    </div>
  );
}

/** The selected save can predate both the server row and the browser's base. */
export function RepairSaveSummary({
  campaignId,
  saveVersion,
  serverName,
}: {
  campaignId: string;
  saveVersion?: number;
  serverName?: string;
}): React.ReactElement | null {
  const { status, readOnly, conflict } = useSaveIndicator(campaignId);
  if (!readOnly || !status?.unsentDetail) return null;
  return (
    <HostOnly evenDamaged>
      <div className="border-edge-box mt-3 border-t pt-2 text-sm">
        <p>
          {conflict && <strong>Save conflict. </strong>}
          Unsent edits are only in this browser.{' '}
          {saveVersion !== undefined && (
            <>
              The copy starts from{' '}
              <strong className="whitespace-nowrap">
                server version {saveVersion}
              </strong>{' '}
              and leaves them out. Note your edits before opening the copy.
            </>
          )}
        </p>
        {!conflict && serverName && (
          <p className="mt-1 text-sm [overflow-wrap:anywhere]">
            Name on server · <strong>{serverName}</strong>
          </p>
        )}
        <Link
          prefetch={false}
          href={campaignSaveHref(campaignId)}
          className="focus-visible:ring-accent rounded-control inline-flex min-h-11 items-center text-sky-400 underline underline-offset-2 focus-visible:ring-2 md:pointer-fine:min-h-8"
        >
          {conflict ? 'Compare Saves' : 'View Save Details'}
        </Link>
      </div>
    </HostOnly>
  );
}
