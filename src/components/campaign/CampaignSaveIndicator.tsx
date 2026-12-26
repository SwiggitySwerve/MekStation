import Link from 'next/link';

import { Badge } from '@/components/ui';
import { useCampaignDamageStore } from '@/stores/campaign/campaignRepair';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';

import { campaignSaveHref, describeSaveState } from './campaignSaveStatus';

/** Shared navigation status; the dashboard card owns recovery actions. */
export function CampaignSaveIndicator({
  campaignId,
  className = 'min-h-11 px-3',
}: {
  campaignId: string;
  className?: string;
}): React.ReactElement {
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

  return (
    <div
      role="status"
      aria-label="Campaign save status"
      aria-live="polite"
      aria-atomic="true"
    >
      {heldCampaignId === campaignId && status.showInNavigation && (
        <Link
          prefetch={false}
          href={campaignSaveHref(campaignId)}
          className={`text-text-theme-secondary focus-visible:ring-accent flex items-center gap-2 rounded text-sm focus-visible:ring-2 focus-visible:outline-none ${className}`}
          aria-label={`Campaign save: ${status.label}. ${status.unsentDetail ?? ''} View save details.`}
        >
          <Badge variant={status.variant} size="sm">
            {status.label}
          </Badge>
          {status.unsentDetail && <span>Changes unsent</span>}
        </Link>
      )}
    </div>
  );
}
