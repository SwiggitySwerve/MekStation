/** Ends a running contract early, after saying what that costs. */
import { useState } from 'react';
import { useStore } from 'zustand';

import type { IContract } from '@/types/campaign/Mission';

import { DialogTemplate } from '@/components/ui/DialogTemplate';
import { endContract } from '@/stores/campaign/endContractAction';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

export function EndContractButton({
  contract,
}: {
  readonly contract: IContract;
}): React.ReactElement | null {
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (campaign?.coopSession?.mode === 'guest') return null;

  return (
    <>
      <button
        type="button"
        className="rounded border border-red-500/50 px-4 py-2 text-sm font-semibold text-red-400 transition-colors hover:bg-red-500/10"
        onClick={() => setAsking(true)}
        data-testid={`contract-end-${contract.id}`}
      >
        End Contract
      </button>
      {error && (
        <p role="alert" className="w-full text-sm text-rose-300">
          {error}
        </p>
      )}
      <DialogTemplate
        isOpen={asking}
        onClose={() => setAsking(false)}
        title="End This Contract?"
        footer={
          <>
            <button
              type="button"
              className="border-border-theme text-text-theme-secondary hover:bg-surface-raised rounded border px-4 py-2 text-sm font-semibold"
              onClick={() => setAsking(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="rounded bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-500"
              data-testid="contract-end-confirm"
              onClick={() => {
                const result = endContract(contract.id);
                setError(result.applied ? null : (result.reason ?? null));
                setAsking(false);
              }}
            >
              End Contract
            </button>
          </>
        }
      >
        <p className="text-text-theme-secondary text-sm">
          Leaving before the contract ends is a breach. You keep what has been
          paid so far and receive nothing more.
          {campaign?.options.trackFactionStanding &&
            ` Your standing with ${contract.employerId} falls sharply.`}
        </p>
      </DialogTemplate>
    </>
  );
}
