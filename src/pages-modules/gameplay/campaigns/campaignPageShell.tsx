import { useRouter, type NextRouter } from 'next/router';
import React, { useCallback, useEffect, useState } from 'react';
import { useStore } from 'zustand';

import type { ICampaign } from '@/types/campaign/Campaign';

import { CampaignAvailabilityFooter } from '@/components/campaign/CampaignAvailabilityFooter';
import { CampaignNavigation } from '@/components/campaign/CampaignNavigation';
import {
  CampaignCoopRouteSurfaceConnected,
  type CampaignCoopRouteId,
  CoopAccessEndedNotice,
} from '@/components/campaign/coop';
import { isElectron } from '@/components/settings/useElectron';
import {
  Button,
  EmptyState,
  LoadingCards,
  Notice,
  PageLayout,
} from '@/components/ui';
import { useCampaignHostConnection } from '@/lib/campaign/hooks/useHostConnection';
import {
  isLifecycleRefusalCode,
  LIFECYCLE_UNSUPPORTED_CODE,
} from '@/lib/campaign/persistence/lifecycleReaderGate';
import { installCampaignPersistenceWiring } from '@/stores/campaign/campaignPersistenceWiring';
import { useCampaignDamageStore } from '@/stores/campaign/campaignRepair';
import {
  useGuestRecordDue,
  installedGuestRecord,
} from '@/stores/campaign/guestRecordDue';
import { deliverDueUnits } from '@/stores/campaign/unitDeliveryActions';
import {
  stopOpeningAnother,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import {
  useCampaignStore,
  useCampaignStore as getCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

import {
  type CampaignLoadFailure,
  CampaignLoadFailurePage,
  isFinalAnswer,
  useCampaignLoadFailure,
  useFailedLoad,
  useStorageRefusal,
} from './CampaignLoadFailure';
import { campaignRouteIdFromRouter } from './campaignRouteIdentity';
import { useGuestRecordRefresh } from './useGuestRecordRefresh';
import { useHostSessionHandover } from './useHostSessionHandover';

type CampaignPageId = string | string[] | undefined;
type CampaignQuery = NextRouter['query'];
type CampaignPageKey = React.ComponentProps<
  typeof CampaignNavigation
>['currentPage'];

interface CampaignPageShell {
  readonly id: CampaignPageId;
  readonly query: CampaignQuery;
  readonly campaign: ICampaign | null;
  readonly store: ReturnType<typeof useCampaignStore>;
  readonly isClient: boolean;
  readonly routeCampaignId: string | null;
  readonly isLoadingCampaign: boolean;
  readonly loadFailure: CampaignLoadFailure | null;
  readonly breadcrumbs: Array<{ label: string; href?: string }>;
}

interface LoadingStateProps {
  readonly title: string;
  readonly subtitle: string;
  readonly variant?: 'bay' | 'command';
  /** The column classes of the page's cards, so they do not move once loaded. */
  readonly columns?: string;
}

interface MissingCampaignProps {
  readonly title: string;
  readonly breadcrumbs: Array<{ label: string; href?: string }>;
}

interface CampaignPageFrameProps {
  readonly campaign: ICampaign;
  readonly title: string;
  readonly subtitle: string;
  readonly currentPage: CampaignPageKey;
  readonly breadcrumbs: Array<{ label: string; href?: string }>;
  readonly children: React.ReactNode;
  readonly coopRouteId?: CampaignCoopRouteId;
}

interface CampaignLoadStatus {
  readonly saveState: ReturnType<
    typeof useCampaignPersistenceStore.getState
  >['saveState'];
  readonly errorMessage: ReturnType<
    typeof useCampaignPersistenceStore.getState
  >['errorMessage'];
  readonly loadCampaign: ReturnType<
    typeof useCampaignPersistenceStore.getState
  >['loadCampaign'];
  /** The typed refusal behind an error, when the server named one. */
  readonly saveRefusal?: ReturnType<
    typeof useCampaignPersistenceStore.getState
  >['saveRefusal'];
}

interface CampaignLoadErrorProps {
  readonly campaignId: string;
  readonly loadStatus: CampaignLoadStatus;
  readonly message?: string;
  /** Reloads the page to pick up a newer build; injectable for tests. */
  readonly reloadPage?: () => void;
}

/**
 * What the load-error block's button does. A refusal by the contract-rules
 * reader gate (S1b) cannot be retried away - this copy of MekStation does not
 * read the campaign - so the button reloads the page to update instead. In the
 * desktop shell a reload updates nothing, so there is no button.
 */
function loadErrorAction(
  campaignId: string,
  loadStatus: CampaignLoadStatus,
  reloadPage: () => void = () => window.location.reload(),
): { readonly onRetry?: () => void; readonly retryLabel?: string } {
  if (loadStatus.saveRefusal?.code === LIFECYCLE_UNSUPPORTED_CODE) {
    // The desktop shell serves the same embedded build on reload, so there is
    // nothing to reload into: the message says to update the app, no button.
    return isElectron() ? {} : { onRetry: reloadPage, retryLabel: 'Reload' };
  }
  return {
    onRetry: () => {
      void loadStatus.loadCampaign(campaignId);
    },
  };
}

interface CampaignPageGateProps extends LoadingStateProps {
  readonly campaign: ICampaign | null;
  readonly breadcrumbs: Array<{ label: string; href?: string }>;
  readonly isClient: boolean;
  readonly isLoadingCampaign?: boolean;
  readonly loadFailure?: CampaignLoadFailure | null;
}

interface CampaignPageFrameConfig {
  readonly title: string;
  readonly subtitle: string;
  readonly currentPage: CampaignPageKey;
  readonly coopRouteId?: CampaignCoopRouteId;
}

interface CampaignPageFrameFromShellProps {
  readonly children: React.ReactNode;
  readonly frame: CampaignPageFrameConfig;
  readonly shell: CampaignPageShell;
}

interface CampaignCommandBodyProps extends CampaignLoadErrorProps {
  readonly children: React.ReactNode;
  readonly actionError?: string | null;
  readonly onClearActionError?: () => void;
}

interface CampaignRouteLoaderInput {
  readonly campaign: ICampaign | null;
  readonly isClient: boolean;
  readonly router: Pick<NextRouter, 'asPath' | 'query'>;
  /** From the campaign store: id of a storage-rehydrated campaign, if any. */
  readonly rehydratedCampaignId?: string | null;
}

interface CampaignRouteLoaderState {
  readonly campaign: ICampaign | null;
  readonly routeCampaignId: string | null;
  readonly isLoadingCampaign: boolean;
  /** Why there is no campaign to show, when reading it failed. */
  readonly loadFailure: CampaignLoadFailure | null;
}

/** How long a campaign page waits before it asks again after a failed read. */
const LOAD_RETRY_MS = 5_000;

export function useCampaignRouteLoader({
  campaign,
  isClient,
  router,
  rehydratedCampaignId = null,
}: CampaignRouteLoaderInput): CampaignRouteLoaderState {
  const routeCampaignId = campaignRouteIdFromRouter(router);
  const guestDue = useGuestRecordDue();
  const loadCampaign = useCampaignPersistenceStore(
    (state) => state.loadCampaign,
  );
  const saveState = useCampaignPersistenceStore((state) => state.saveState);
  const baseVersion = useCampaignPersistenceStore((state) => state.baseVersion);
  const dirty = useCampaignPersistenceStore((state) => state.dirty);
  const saveRefusal = useCampaignPersistenceStore((state) => state.saveRefusal);
  const failedLoad = useFailedLoad();
  const storageRefusal = useStorageRefusal();
  const finalRefusal =
    isFinalAnswer(failedLoad) || isLifecycleRefusalCode(saveRefusal?.code);
  const [requestedCampaignId, setRequestedCampaignId] = useState<string | null>(
    null,
  );

  // Lets campaign edits and day advancement start the auto-save. A remount
  // is a no-op.
  useEffect(() => {
    if (!isClient) return;
    installCampaignPersistenceWiring();
  }, [isClient]);

  const load = useCallback(
    (id: string) => {
      // A bought unit whose arrival was not saved joins once the campaign is read.
      const requested = useGuestRecordDue.getState();
      void Promise.resolve(loadCampaign(id)).then((loaded) => {
        if (!loaded || useCampaignDamageStore.getState().damaged[id]) return;
        const store = getCampaignStore();
        const current = store.getState().campaign;
        if (current?.id === id && current.coopSession?.mode === 'guest') {
          installedGuestRecord(requested, current);
          // A new wake came while the old read was still in flight.
          if (
            useGuestRecordDue.getState()?.campaignId === id &&
            requested !== useGuestRecordDue.getState()
          ) {
            setRequestedCampaignId(null);
            return;
          }
        }
        if (current?.id === id) return deliverDueUnits(store.getState);
      });
    },
    [loadCampaign],
  );

  useEffect(() => {
    if (!isClient || !routeCampaignId) return;
    const routeMatches = campaign?.id === routeCampaignId;
    const guestNeedsServerRefresh =
      routeMatches && campaign?.coopSession?.mode === 'guest';
    // Per campaign-authority "Stale cache is refreshed, not trusted": a
    // campaign that entered the store via storage rehydration and has not
    // been validated against the server this session (baseVersion 0) is a
    // cache of unknown freshness - refetch-replace it once. Dirty local
    // state is exempt (the save path's conflict handling reconciles it),
    // and in-session creations/loads never carry the rehydration mark.
    const cacheNeedsValidation =
      routeMatches &&
      !dirty &&
      baseVersion === 0 &&
      rehydratedCampaignId === campaign.id;
    // Being on the page of the open campaign is the wish to stay on it. Its own
    // read below says nothing of the kind, so it would let another one open.
    if (routeMatches) stopOpeningAnother(routeCampaignId);
    if (routeMatches && !guestNeedsServerRefresh && !cacheNeedsValidation) {
      // Navigating to a campaign that needs no load still ends the last
      // request. Returning to a guest on this mounted page must read again.
      if (requestedCampaignId && requestedCampaignId !== routeCampaignId)
        setRequestedCampaignId(null);
      return;
    }
    // A reader-gate refusal (S1b) is final for this build: only a reload into
    // a newer one clears it, so asking again would loop without end. A full
    // storage keeps this campaign closed until the player makes room.
    if (
      requestedCampaignId === routeCampaignId &&
      (saveState !== 'error' ||
        finalRefusal ||
        (storageRefusal && !routeMatches))
    ) {
      return;
    }

    if (requestedCampaignId === routeCampaignId) {
      const retry = setTimeout(() => load(routeCampaignId), LOAD_RETRY_MS);
      return () => clearTimeout(retry);
    }
    setRequestedCampaignId(routeCampaignId);
    load(routeCampaignId);
  }, [
    baseVersion,
    campaign,
    dirty,
    finalRefusal,
    isClient,
    load,
    rehydratedCampaignId,
    requestedCampaignId,
    routeCampaignId,
    saveState,
    storageRefusal,
  ]);

  // A server refusal for this route takes precedence over a matching cache.
  // A genuine browser-only 404 is an adoption offer, not a failed load.
  const rejected =
    requestedCampaignId === routeCampaignId &&
    saveState === 'error' &&
    finalRefusal;
  const waitingForGuest =
    campaign?.coopSession?.mode === 'guest' &&
    guestDue?.campaignId === campaign.id &&
    guestDue.matchId === getCoopMatchId(campaign.coopSession);
  const routeMatches =
    !routeCampaignId ||
    (campaign?.id === routeCampaignId && !rejected && !waitingForGuest);
  const needsRouteLoad = Boolean(isClient && routeCampaignId && !routeMatches);
  const loadFailure = useCampaignLoadFailure(
    routeCampaignId,
    needsRouteLoad && requestedCampaignId === routeCampaignId,
    load,
  );
  const awaitsHostSession = useHostSessionHandover(
    routeMatches ? campaign?.coopSession : undefined,
    isClient,
  );

  return {
    campaign: routeMatches && !awaitsHostSession ? campaign : null,
    routeCampaignId,
    isLoadingCampaign:
      awaitsHostSession ||
      (needsRouteLoad &&
        !loadFailure &&
        (waitingForGuest ||
          requestedCampaignId !== routeCampaignId ||
          saveState === 'saving' ||
          saveState === 'error')),
    loadFailure: needsRouteLoad ? loadFailure : null,
  };
}

export function useCampaignPageShell(pageLabel: string): CampaignPageShell {
  const router = useRouter();
  const { id } = router.query;
  const store = useCampaignStore();
  const campaign = useStore(store, (state) => state.campaign);
  const [isClient, setIsClient] = useState(false);
  const rehydratedCampaignId = useStore(
    store,
    (state) => state.rehydratedCampaignId,
  );
  const routeLoader = useCampaignRouteLoader({
    campaign,
    isClient,
    router,
    rehydratedCampaignId,
  });
  useGuestRecordRefresh(routeLoader.campaign);

  useEffect(() => {
    setIsClient(true);
  }, []);

  return {
    id,
    query: router.query,
    campaign: routeLoader.campaign,
    store,
    isClient,
    routeCampaignId: routeLoader.routeCampaignId,
    isLoadingCampaign: routeLoader.isLoadingCampaign,
    loadFailure: routeLoader.loadFailure,
    breadcrumbs: [
      { label: 'Home', href: '/' },
      { label: 'Gameplay', href: '/gameplay' },
      { label: 'Campaigns', href: '/gameplay/campaigns' },
      {
        label: routeLoader.campaign?.name || 'Campaign',
        href: routeLoader.routeCampaignId
          ? `/gameplay/campaigns/${routeLoader.routeCampaignId}`
          : '/gameplay/campaigns',
      },
      { label: pageLabel },
    ],
  };
}

export function useCampaignLoadStatus(): CampaignLoadStatus {
  const saveState = useCampaignPersistenceStore((state) => state.saveState);
  const errorMessage = useCampaignPersistenceStore(
    (state) => state.errorMessage,
  );
  const loadCampaign = useCampaignPersistenceStore(
    (state) => state.loadCampaign,
  );
  const saveRefusal = useCampaignPersistenceStore((state) => state.saveRefusal);

  return { saveState, errorMessage, loadCampaign, saveRefusal };
}

export function CampaignLoadingState({
  title,
  subtitle,
  variant = 'command',
  columns,
}: LoadingStateProps): React.ReactElement {
  return (
    <PageLayout title={title} subtitle={subtitle}>
      <LoadingCards
        className={columns}
        data-testid={variant === 'bay' ? 'bay-loading' : 'command-loading'}
      />
    </PageLayout>
  );
}

export function renderCampaignPageGate({
  campaign,
  breadcrumbs,
  isLoadingCampaign = false,
  isClient,
  loadFailure,
  subtitle,
  title,
  variant,
}: CampaignPageGateProps): React.ReactElement | null {
  if (!isClient || isLoadingCampaign) {
    return (
      <CampaignLoadingState
        title={title}
        subtitle={subtitle}
        variant={variant}
      />
    );
  }

  if (!campaign && loadFailure && !loadFailure.missing) {
    return <CampaignLoadFailurePage failure={loadFailure} />;
  }

  if (!campaign) {
    return <MissingCampaignState title={title} breadcrumbs={breadcrumbs} />;
  }

  return null;
}

export function renderCampaignPageGateForShell(
  shell: CampaignPageShell,
  loading: LoadingStateProps,
): React.ReactElement {
  return (
    renderCampaignPageGate({
      campaign: shell.campaign,
      breadcrumbs: shell.breadcrumbs,
      isLoadingCampaign: shell.isLoadingCampaign,
      loadFailure: shell.loadFailure,
      isClient: shell.isClient,
      ...loading,
    }) ?? <></>
  );
}

export function renderPendingCampaignPage(
  shell: CampaignPageShell,
  loading: LoadingStateProps,
): React.ReactElement | null {
  if (shell.isClient && shell.campaign) return null;
  return renderCampaignPageGateForShell(shell, loading);
}

export function getLoadedCampaign(shell: CampaignPageShell): ICampaign {
  if (!shell.campaign) {
    throw new Error('Campaign page rendered before campaign was loaded.');
  }

  return shell.campaign;
}

export function MissingCampaignState({
  title,
  breadcrumbs,
}: MissingCampaignProps): React.ReactElement {
  return (
    <PageLayout
      title={title}
      subtitle="Campaign Not Found"
      breadcrumbs={breadcrumbs}
    >
      <EmptyState
        title="Campaign Not Found"
        message="Return to campaigns list to select a campaign."
      />
    </PageLayout>
  );
}

export function CampaignPageFrame({
  campaign,
  title,
  subtitle,
  currentPage,
  breadcrumbs,
  children,
  coopRouteId,
}: CampaignPageFrameProps): React.ReactElement {
  useCampaignHostConnection(coopRouteId ? null : campaign);
  return (
    <PageLayout
      title={title}
      subtitle={subtitle}
      breadcrumbs={breadcrumbs}
      hideBreadcrumbsOnPhone
    >
      <CampaignNavigation
        campaignId={campaign.id}
        currentPage={currentPage}
        coopSession={campaign.coopSession}
      />
      {coopRouteId ? (
        <CampaignCoopRouteSurfaceConnected
          campaign={campaign}
          routeId={coopRouteId}
        />
      ) : (
        <CoopAccessEndedNotice coopSession={campaign.coopSession} />
      )}
      {children}
      <CampaignAvailabilityFooter
        campaignId={campaign.id}
        coopSession={campaign.coopSession}
      />
    </PageLayout>
  );
}

export function CampaignPageFrameFromShell({
  children,
  frame,
  shell,
}: CampaignPageFrameFromShellProps): React.ReactElement {
  if (!shell.campaign) return <></>;

  return (
    <CampaignPageFrame
      campaign={shell.campaign}
      title={frame.title}
      subtitle={frame.subtitle}
      currentPage={frame.currentPage}
      breadcrumbs={shell.breadcrumbs}
      coopRouteId={frame.coopRouteId}
    >
      {children}
    </CampaignPageFrame>
  );
}

const campaignErrorTitles = {
  bay: 'Could Not Load Bay',
  command: 'Could Not Complete the Command',
} as const;

/**
 * The error Notice of a bay or command surface. It has a button, reading
 * `retryLabel`, only when `onRetry` is given.
 */
function CampaignErrorNotice({
  surface,
  message,
  onRetry,
  retryLabel = 'Try Again',
}: {
  readonly surface: keyof typeof campaignErrorTitles;
  readonly message: string;
  readonly onRetry?: () => void;
  readonly retryLabel?: string;
}): React.ReactElement {
  return (
    <Notice
      data-testid={`${surface}-error`}
      title={campaignErrorTitles[surface]}
      action={
        onRetry && (
          <Button onClick={onRetry} data-testid={`${surface}-error-retry`}>
            {retryLabel}
          </Button>
        )
      }
    >
      {message}
    </Notice>
  );
}

export function CampaignBayLoadError({
  campaignId,
  loadStatus,
  message = 'The campaign inventory failed to load.',
  reloadPage,
}: CampaignLoadErrorProps): React.ReactElement {
  return (
    <CampaignErrorNotice
      surface="bay"
      message={loadStatus.errorMessage ?? message}
      {...loadErrorAction(campaignId, loadStatus, reloadPage)}
    />
  );
}

export function CampaignCommandLoadError({
  campaignId,
  loadStatus,
  message = 'The campaign command data failed to load.',
  reloadPage,
}: CampaignLoadErrorProps): React.ReactElement {
  return (
    <CampaignErrorNotice
      surface="command"
      message={loadStatus.errorMessage ?? message}
      {...loadErrorAction(campaignId, loadStatus, reloadPage)}
    />
  );
}

export function renderCampaignBaySaveError(
  campaignId: string,
  loadStatus: CampaignLoadStatus,
  message?: string,
): React.ReactElement | null {
  if (loadStatus.saveState !== 'error') return null;
  return (
    <CampaignBayLoadError
      campaignId={campaignId}
      loadStatus={loadStatus}
      message={message}
    />
  );
}

/** Shown above the page, where a click further down does not see it. */
const scrollIntoSight = (element: HTMLElement | null): void =>
  element?.scrollIntoView?.({ block: 'nearest' });

/**
 * The body of a command page. A refused action is told above the page, which
 * stays usable; a campaign that failed to load has no page to show.
 */
export function CampaignCommandBody({
  actionError,
  campaignId,
  children,
  loadStatus,
  message,
  onClearActionError,
}: CampaignCommandBodyProps): React.ReactElement {
  return (
    <>
      {actionError ? (
        <div key={actionError} ref={scrollIntoSight} className="mb-3">
          <CampaignErrorNotice
            surface="command"
            message={actionError}
            onRetry={onClearActionError}
            retryLabel="Close"
          />
        </div>
      ) : null}
      {loadStatus.saveState === 'error' ? (
        <CampaignCommandLoadError
          campaignId={campaignId}
          loadStatus={loadStatus}
          message={message}
        />
      ) : (
        children
      )}
    </>
  );
}
