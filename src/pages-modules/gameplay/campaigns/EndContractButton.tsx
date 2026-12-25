/** Ends a running contract early, after saying what that costs. */
import { useState } from 'react';
import { useStore } from 'zustand';

import type { IContract } from '@/types/campaign/Mission';

import { Button, ConfirmDialog, Notice } from '@/components/ui';
import { endContract } from '@/stores/campaign/endContractAction';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

export function EndContractButton({
  contract,
  battleOpen = false,
}: {
  readonly contract: IContract;
  /** A battle of it is being fought, or its result is not counted yet. */
  readonly battleOpen?: boolean;
}): React.ReactElement | null {
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (campaign?.coopSession?.mode === 'guest') return null;

  return (
    <>
      {battleOpen && (
        <p className="text-text-theme-secondary self-center text-sm">
          Finish the battle first.
        </p>
      )}
      <Button
        className="border-red-500/50 text-red-400"
        disabled={battleOpen}
        onClick={() => setAsking(true)}
        data-testid={`contract-end-${contract.id}`}
      >
        End Contract
      </Button>
      <Notice className="w-full">{error}</Notice>
      <ConfirmDialog
        isOpen={asking}
        title="End This Contract?"
        confirmLabel="End Contract"
        confirmTestId="contract-end-confirm"
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          const result = endContract(contract.id);
          setError(result.applied ? null : (result.reason ?? null));
          setAsking(false);
        }}
      >
        Leaving before the contract ends is a breach. You keep what has been
        paid so far and receive nothing more.
        {campaign?.options.trackFactionStanding &&
          ` Your standing with ${contract.employerId} falls sharply.`}
      </ConfirmDialog>
    </>
  );
}
