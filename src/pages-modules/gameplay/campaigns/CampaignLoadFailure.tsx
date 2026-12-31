import Link from 'next/link';
import { useRouter } from 'next/router';
import React, { useEffect, useState } from 'react';

import type { IFailedLoadAnswer } from '@/stores/campaign/campaignSaveState.types';

import { DamagedCampaignPage } from '@/components/campaign/CampaignRepair';
import { isElectron } from '@/components/settings/useElectron';
import {
  Button,
  buttonClasses,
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
import {
  unsavedCopyStays,
  withRoomAdvice,
} from '@/stores/campaign/campaignStorageFull';
import { isBehindOtherWindow } from '@/stores/campaign/campaignWindowCopies';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';
import { isStorageFull, STORAGE_FULL } from '@/stores/utils/clientSafeStorage';
import { CAMPAIGN_DAMAGED_CODE } from '@/types/campaign/CampaignRepair';

export interface CampaignLoadFailure {
  /** The server answered, and it does not have this campaign. */
  readonly missing: boolean;
  readonly message: string;
  /** The browser's own words for it, when the server gave no error. */
  readonly details?: string;
  /** Absent when asking again cannot help. */
  readonly onRetry?: () => void;
  /** The unsaved campaign to open and save before this one. */
  readonly openFirst?: { readonly id: string; readonly name: string };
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
 * Why the full browser storage refused the last load or save, or null. The
 * server is not the reason, and asking it again makes no room.
 */
export function useStorageRefusal(): string | null {
  return useCampaignPersistenceStore((state) =>
    state.saveState === 'error' && isStorageFull(state.errorMessage)
      ? state.errorMessage
      : null,
  );
}

/** What is said about a full storage, and the one step that helps. */
function storageFailure(
  refusal: string,
  askAgain: () => void,
): Pick<CampaignLoadFailure, 'message' | 'openFirst' | 'onRetry'> {
  if (refusal === STORAGE_FULL)
    return {
      message: `Couldn’t open the campaign: ${withRoomAdvice(refusal)}`,
      onRetry: askAgain,
    };
  const live = getCampaignStore().getState().campaign;
  return live &&
    refusal === unsavedCopyStays(live.name) &&
    !isBehindOtherWindow(live.id)
    ? { message: refusal, openFirst: { id: live.id, name: live.name } }
    : // Another window wrote the unsaved copy after this page had read the
      // storage. Only a page that starts again has it, and can open it.
      { message: refusal, onRetry: () => window.location.reload() };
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
  const storageRefusal = useStorageRefusal();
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
    const askAgain = () => {
      setFailure(null);
      load(campaignId);
    };
    if (storageRefusal) {
      setFailure({
        campaignId,
        missing,
        ...storageFailure(storageRefusal, askAgain),
      });
      return;
    }
    // Without a status the request failed or its answer could not be used.
    const reason =
      failedLoad && errorMessage
        ? `${errorMessage}.`
        : 'Couldn’t check the server save. This request didn’t change it.';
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
      onRetry: askAgain,
    });
  }, [
    campaignId,
    errorMessage,
    failedLoad,
    load,
    requested,
    saveRefusal,
    saveState,
    storageRefusal,
  ]);

  return failure?.campaignId === campaignId ? failure : null;
}

export function CampaignLoadFailurePage({
  failure,
}: {
  readonly failure: CampaignLoadFailure;
}): React.ReactElement {
  const router = useRouter();
  const { leadsTo, onRetry, openFirst } = failure;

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
      title="Couldn’t Open Campaign"
      backLink="/gameplay/campaigns"
      backLabel="Back to Campaigns"
    >
      <div className="space-y-2 lg:w-[calc(50%-0.5rem)]">
        <Notice
          tone={onRetry || openFirst ? 'warning' : 'error'}
          quietWarning
          action={
            openFirst ? (
              <Link
                prefetch={false}
                href={`/gameplay/campaigns/${encodeURIComponent(openFirst.id)}`}
                className={buttonClasses('primary')}
              >
                Open {openFirst.name}
              </Link>
            ) : (
              onRetry && (
                <Button variant="primary" onClick={onRetry}>
                  Try Again
                </Button>
              )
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
