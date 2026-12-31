import { useRouter } from 'next/router';
import React, { useEffect, useState } from 'react';

import type { IFailedLoadAnswer } from '@/stores/campaign/campaignSaveState.types';

import { DamagedCampaignPage } from '@/components/campaign/CampaignRepair';
import { isElectron } from '@/components/settings/useElectron';
import {
  Button,
  Disclosure,
  LoadingCards,
  Notice,
  PageLayout,
} from '@/components/ui';
import { isLifecycleRefusalCode } from '@/lib/campaign/persistence/lifecycleReaderGate';
import {
  SOLO_CAMPAIGN_CODE,
  soloOperationsPath,
} from '@/lib/campaign/soloRoutes';
import { noteCampaignBlocked } from '@/stores/campaign/campaignRepair';
import { CAMPAIGN_NOT_FOUND } from '@/stores/campaign/campaignSaveState';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { CAMPAIGN_DAMAGED_CODE } from '@/types/campaign/CampaignRepair';

export interface CampaignLoadFailure {
  /** The server answered, and it does not have this campaign. */
  readonly missing: boolean;
  readonly message: string;
  /** The browser's own words for it, when the server gave no error. */
  readonly details?: string;
  /** Absent when asking again cannot help. */
  readonly onRetry?: () => void;
  /** Where this campaign is shown instead. */
  readonly leadsTo?: string;
  /** The campaign whose stored record is damaged. */
  readonly damagedId?: string;
}

/** The answer that failed the last load, if the server gave one. */
export function useFailedLoad(): IFailedLoadAnswer | undefined {
  return useCampaignPersistenceStore((state) =>
    state.saveState === 'error' ? state.failedLoad : undefined,
  );
}

/**
 * The same request gets the same answer: a 4xx, except 408 and 429, or a
 * damaged record.
 */
export function isFinalAnswer(answer: IFailedLoadAnswer | undefined): boolean {
  if (answer?.code === CAMPAIGN_DAMAGED_CODE) return true;
  const status = answer?.status;
  return (
    status !== undefined &&
    status >= 400 &&
    status < 500 &&
    status !== 408 &&
    status !== 429
  );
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
  load: (campaignId: string) => void,
): CampaignLoadFailure | null {
  const saveState = useCampaignPersistenceStore((state) => state.saveState);
  const errorMessage = useCampaignPersistenceStore(
    (state) => state.errorMessage,
  );
  const saveRefusal = useCampaignPersistenceStore((state) => state.saveRefusal);
  const failedLoad = useFailedLoad();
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
    // Without a status the request failed or its answer could not be used.
    const reason =
      failedLoad && errorMessage
        ? `${errorMessage}.`
        : 'Couldn’t read the save from the server.';
    if (isFinalAnswer(failedLoad)) {
      // A matching browser cache can outlive this page. Keep it read only
      // until a successful load establishes the current save's status.
      const damagedId =
        failedLoad?.code === CAMPAIGN_DAMAGED_CODE ? campaignId : undefined;
      if (damagedId) noteCampaignBlocked(damagedId);
      setFailure({
        campaignId,
        missing,
        message: reason,
        leadsTo:
          failedLoad?.code === SOLO_CAMPAIGN_CODE
            ? soloOperationsPath(campaignId)
            : undefined,
        damagedId,
      });
      return;
    }
    setFailure({
      campaignId,
      missing,
      message: `${reason} Trying again every few seconds.`,
      details: failedLoad ? undefined : (errorMessage ?? undefined),
      onRetry: () => {
        setFailure(null);
        load(campaignId);
      },
    });
  }, [
    campaignId,
    errorMessage,
    failedLoad,
    load,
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
  const router = useRouter();
  const { leadsTo } = failure;

  useEffect(() => {
    if (leadsTo) void router.replace(leadsTo);
  }, [leadsTo, router]);

  if (leadsTo) {
    return (
      <PageLayout title="Campaign" subtitle="Loading campaign...">
        <LoadingCards />
      </PageLayout>
    );
  }
  if (failure.damagedId)
    return <DamagedCampaignPage campaignId={failure.damagedId} />;
  return (
    <PageLayout
      title="Could Not Load the Campaign"
      backLink="/gameplay/campaigns"
      backLabel="Back to Campaigns"
    >
      <div className="max-w-2xl space-y-2">
        <Notice
          tone={failure.onRetry ? 'warning' : 'error'}
          action={
            failure.onRetry && (
              <Button variant="primary" onClick={failure.onRetry}>
                Try Again
              </Button>
            )
          }
        >
          {failure.message}
        </Notice>
        {failure.details && (
          <Disclosure title="Error Details">{failure.details}</Disclosure>
        )}
      </div>
    </PageLayout>
  );
}
