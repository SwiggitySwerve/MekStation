import React, { useEffect, useState } from 'react';

import { isElectron } from '@/components/settings/useElectron';
import { PageError } from '@/components/ui';
import { isLifecycleRefusalCode } from '@/lib/campaign/persistence/lifecycleReaderGate';
import { CAMPAIGN_NOT_FOUND } from '@/stores/campaign/campaignSaveState';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';

export interface CampaignLoadFailure {
  /** The server answered, and it does not have this campaign. */
  readonly missing: boolean;
  readonly message: string;
  /** Absent when asking again cannot help: this copy must be updated. */
  readonly onRetry?: () => void;
}

/**
 * Why the campaign of this route could not be read, or null. It stays while
 * the page asks again by itself, so the screen does not flicker; only Try
 * Again, or another route, clears it. `requested` is false until the route's
 * campaign was asked for: an error before that belongs to another campaign.
 */
export function useCampaignLoadFailure(
  campaignId: string | null,
  requested: boolean,
): CampaignLoadFailure | null {
  const saveState = useCampaignPersistenceStore((state) => state.saveState);
  const errorMessage = useCampaignPersistenceStore(
    (state) => state.errorMessage,
  );
  const saveRefusal = useCampaignPersistenceStore((state) => state.saveRefusal);
  const loadCampaign = useCampaignPersistenceStore(
    (state) => state.loadCampaign,
  );
  const [failure, setFailure] = useState<
    (CampaignLoadFailure & { readonly campaignId: string }) | null
  >(null);

  useEffect(() => {
    if (!campaignId || !requested || saveState !== 'error') return;
    const missing = errorMessage === CAMPAIGN_NOT_FOUND;
    if (isLifecycleRefusalCode(saveRefusal?.code)) {
      setFailure({
        campaignId,
        missing,
        message: errorMessage ?? '',
        // The desktop shell serves the same embedded build on reload.
        onRetry: isElectron() ? undefined : () => window.location.reload(),
      });
      return;
    }
    setFailure({
      campaignId,
      missing,
      message: `The campaign could not be read (${errorMessage ?? 'no answer'}). MekStation keeps trying.`,
      onRetry: () => {
        setFailure(null);
        void loadCampaign(campaignId);
      },
    });
  }, [
    campaignId,
    errorMessage,
    loadCampaign,
    requested,
    saveRefusal,
    saveState,
  ]);

  return failure?.campaignId === campaignId ? failure : null;
}

export function CampaignLoadFailurePage({
  failure,
}: {
  readonly failure: CampaignLoadFailure;
}): React.ReactElement {
  return (
    <PageError
      title="Could Not Load the Campaign"
      message={failure.message}
      backLink="/gameplay/campaigns"
      backLabel="Back to Campaigns"
      onRetry={failure.onRetry}
    />
  );
}
