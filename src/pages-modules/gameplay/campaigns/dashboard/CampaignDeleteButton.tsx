import { useRouter } from 'next/router';
import { useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { forgetDeletedCampaign } from '@/components/campaign/CampaignRepair';
import { Button } from '@/components/ui';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useLeaveSignal } from '@/hooks/useLeaveSignal';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

type Deletion =
  | { phase: 'closed' }
  | { phase: 'confirming'; error?: string }
  | { phase: 'deleting' };

/** Keyed by campaign inside HostOnly. Leaving ends the dialog, even on a return visit. */
export function CampaignDeleteButton({
  campaign,
  remove,
}: {
  campaign: Pick<ICampaign, 'id' | 'name'>;
  remove: () => Promise<void>;
}): React.ReactElement {
  const router = useRouter();
  const store = useCampaignStore();
  const untilLeft = useLeaveSignal(campaign.id);
  const [deletion, setDeletion] = useState<Deletion>({ phase: 'closed' });
  const isCurrent = () => store.getState().campaign?.id === campaign.id;

  async function confirm() {
    if (deletion.phase !== 'confirming' || !isCurrent()) return;
    const left = untilLeft();
    setDeletion({ phase: 'deleting' });
    try {
      await remove();
    } catch (error) {
      if (left.aborted || !isCurrent()) return;
      const message = error instanceof Error ? error.message : String(error);
      setDeletion({
        phase: 'confirming',
        error: `Campaign could not be deleted: ${message}`,
      });
      return;
    }
    // The server's answer retires the copy even if a different page is open.
    // Only the visit that asked to delete it may navigate away.
    const leaveDashboard = !left.aborted && isCurrent();
    forgetDeletedCampaign(campaign.id);
    if (leaveDashboard) void router.push('/gameplay/campaigns');
  }

  return (
    <>
      <Button
        variant="danger"
        className="justify-self-end border-transparent! px-0! hover:underline"
        onClick={() => {
          if (deletion.phase === 'closed') setDeletion({ phase: 'confirming' });
        }}
        data-testid="delete-campaign-btn"
      >
        Delete Campaign
      </Button>
      <ConfirmDialog
        isOpen={deletion.phase !== 'closed'}
        title="Delete Campaign?"
        confirmLabel="Delete Campaign"
        busy={deletion.phase === 'deleting'}
        error={deletion.phase === 'confirming' ? deletion.error : undefined}
        onCancel={() => {
          if (deletion.phase === 'confirming') setDeletion({ phase: 'closed' });
        }}
        onConfirm={confirm}
      >
        This permanently deletes “{campaign.name}” and its progress from the
        server and this browser. This cannot be undone.
      </ConfirmDialog>
    </>
  );
}
