/**
 * Encounter Detail Page
 * View and edit a single encounter configuration.
 */

import { useRouter } from 'next/router';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
} from 'react';

import type { IBatchResult } from '@/simulation/batchOutcome';

import { useToast } from '@/components/shared/Toast';
import { PageLayout } from '@/components/ui';
import { isCoopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { resolveLaunchCampaign } from '@/lib/campaign/encounter/preBattleLaunchLinkage';
import {
  buildEncounterBreadcrumbs,
  buildEncounterForceSelectionHref,
  buildEncounterPreBattleHref,
  buildEncounterQuickSimHref,
  encounterHome,
  encounterRouteIdentityFromRouter,
} from '@/lib/encounters/encounterRouteIdentity';
import { CoopMissionTacticalPanel } from '@/pages-modules/gameplay/encounters/CoopMissionTacticalPanel';
import {
  EncounterDetailBody,
  EncounterDetailHeaderActions,
  findForceById,
  getEncounterTemplate,
  handleQuickResolveComplete,
} from '@/pages-modules/gameplay/encounters/encounterDetailPage.helpers';
import {
  EncounterDetailLoadingState,
  EncounterDetailNotFoundState,
  EncounterLoadError,
} from '@/pages-modules/gameplay/encounters/EncounterDetailPage.sections';
import {
  PilotsNotLoadedNotice,
  usePilotsMissing,
} from '@/pages-modules/gameplay/encounters/PilotsNotLoadedNotice';
import { encounterEditsStored } from '@/pages-modules/gameplay/encounters/useEncounterEdits';
import { useIsContractBattle } from '@/pages-modules/gameplay/encounters/useIsContractBattle';
import { useQuickResolveEncounterPrep } from '@/pages-modules/gameplay/encounters/useQuickResolveEncounterPrep';
import { useRunningBattles } from '@/pages-modules/gameplay/games/useUnfinishedBattles';
import {
  useEncounterSelector,
  useEncounterStore,
} from '@/stores/useEncounterStore';
import { useForceSelector } from '@/stores/useForceStore';
import { usePilotSelector } from '@/stores/usePilotStore';
import { EncounterStatus } from '@/types/encounter';
import { encounterDescription } from '@/utils/encounterDescription';

export default function EncounterDetailPage(): React.ReactElement {
  const router = useRouter();
  const routeIdentity = encounterRouteIdentityFromRouter(router);
  const encounterId = routeIdentity.encounterId ?? '';
  const { campaignId, missionId } = routeIdentity;
  const { showToast } = useToast();

  const encounter = useEncounterSelector((state) =>
    encounterId ? state.getEncounter(encounterId) : null,
  );
  const getEncounterRawForceIds = useEncounterSelector(
    (state) => state.getEncounterRawForceIds,
  );
  const loadEncounters = useEncounterSelector((state) => state.loadEncounters);
  const deleteEncounter = useEncounterSelector(
    (state) => state.deleteEncounter,
  );
  const updateEncounter = useEncounterSelector(
    (state) => state.updateEncounter,
  );
  const cloneEncounter = useEncounterSelector((state) => state.cloneEncounter);
  const validateEncounter = useEncounterSelector(
    (state) => state.validateEncounter,
  );
  const validations = useEncounterSelector((state) => state.validations);
  const isLoading = useEncounterSelector((state) => state.isLoading);
  const error = useEncounterSelector((state) => state.error);
  const clearError = useEncounterSelector((state) => state.clearError);

  const forces = useForceSelector((state) => state.forces);
  const loadForces = useForceSelector((state) => state.loadForces);
  const pilots = usePilotSelector((state) => state.pilots);
  const loadPilots = usePilotSelector((state) => state.loadPilots);

  const [isInitialized, setIsInitialized] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [quickResolveResult, setQuickResolveResult] =
    useState<IBatchResult | null>(null);

  const battles = useRunningBattles(encounter ? [encounter] : []);
  const validation = encounterId
    ? (validations.get(encounterId) ?? null)
    : null;
  const template = getEncounterTemplate(encounter?.template);
  const isContractBattle = useIsContractBattle(encounterId);
  const playerForce = useMemo(() => {
    return findForceById(forces, encounter?.playerForce?.forceId);
  }, [encounter, forces]);
  const opponentForce = useMemo(() => {
    return findForceById(forces, encounter?.opponentForce?.forceId);
  }, [encounter, forces]);
  // Opened from the list, the address names no campaign, but the forces do.
  const ownCampaignId = resolveLaunchCampaign(
    encounter?.campaignMeta?.campaignId ?? campaignId,
    playerForce,
    opponentForce,
  ).campaignId;
  const home = encounterHome(ownCampaignId);

  const refresh = useCallback(
    () => Promise.all([loadEncounters(), loadForces(), loadPilots()]),
    [loadEncounters, loadForces, loadPilots],
  );
  useEffect(() => {
    const initialize = async () => {
      await refresh();
      setIsInitialized(true);
    };

    void initialize();
  }, [refresh]);

  useEffect(() => {
    if (isInitialized && encounterId) {
      void validateEncounter(encounterId);
    }
  }, [encounterId, isInitialized, validateEncounter]);

  const handleLaunch = useCallback(async () => {
    if (!encounterId) {
      return;
    }

    // The browser may load the next page anew, which would drop a waiting save.
    await encounterEditsStored(encounterId);
    void router.push(
      buildEncounterPreBattleHref(encounterId, { campaignId, missionId }),
    );
  }, [campaignId, encounterId, missionId, router]);

  const handleDelete = useCallback(async () => {
    if (!encounterId) {
      return;
    }

    clearError();
    const success = await deleteEncounter(encounterId);

    if (success) {
      showToast({
        message: 'Encounter deleted successfully',
        variant: 'success',
      });
      void router.push(home.backLink);
      return;
    }

    showToast({ message: 'Failed to delete encounter', variant: 'error' });
  }, [
    clearError,
    deleteEncounter,
    encounterId,
    home.backLink,
    router,
    showToast,
  ]);

  // Copies the encounter's settings into a new one and opens it. This route
  // stays mounted, so the source battle's forecast result is dropped first.
  const handleCopy = useCallback(
    async (inBattle = false) => {
      if (!encounter) return false;
      clearError();
      const copyId = await cloneEncounter(
        encounter.id,
        `${encounter.name} Copy`,
      );
      if (!copyId) {
        const reason = useEncounterStore.getState().error;
        if (!inBattle)
          showToast({
            message: `Failed to copy encounter${reason ? `: ${reason}` : ''}`,
            variant: 'error',
          });
        return false;
      }
      setQuickResolveResult(null);
      if (!inBattle)
        showToast({ message: 'Encounter copied', variant: 'success' });
      return router.push(`/gameplay/encounters/${copyId}`);
    },
    [clearError, cloneEncounter, encounter, router, showToast],
  );

  const pilotsMissing = usePilotsMissing(playerForce, opponentForce);
  const clearQuickResolveResult = useCallback(
    () => setQuickResolveResult(null),
    [],
  );
  const quickResolve = useQuickResolveEncounterPrep({
    encounter,
    playerForce,
    opponentForce,
    pilots,
    routeCampaignId: campaignId,
    routeMissionId: missionId,
    showToast,
    onInvalidate: clearQuickResolveResult,
  });

  // Saving a rule reloads the encounter; the open page stays as it is.
  if (!isInitialized || (isLoading && !encounter)) {
    return <EncounterDetailLoadingState />;
  }

  if (!encounter) {
    if (error)
      return (
        <EncounterLoadError
          home={home}
          message={error}
          onRetry={() =>
            void loadEncounters().then(() => validateEncounter(encounterId))
          }
        />
      );
    return <EncounterDetailNotFoundState home={home} />;
  }

  const canLaunch = validation?.valid === true;
  // A hosted co-op mission is fought on the server; this page never sets up
  // or starts a local battle for it, whatever its local status says.
  const isHostedMission = isCoopMissionMatchId(encounter.gameSessionId);
  const isBattleLocked =
    isHostedMission ||
    encounter.status === EncounterStatus.Launched ||
    encounter.status === EncounterStatus.Completed;
  const rawForceIds = getEncounterRawForceIds(encounterId);

  const renderPage = (mission: ReactElement | null) => (
    <PageLayout
      title={encounter.name}
      subtitle={encounterDescription(encounter)}
      breadcrumbs={buildEncounterBreadcrumbs(encounter.name, ownCampaignId)}
      {...home}
      data-testid="encounter-detail-page"
      headerContent={
        <EncounterDetailHeaderActions
          encounterStatus={encounter.status}
          gameSessionId={encounter.gameSessionId}
          battleHref={battles.get(encounter.id)?.href}
          canLaunch={canLaunch}
          isPreparingBattle={quickResolve.isPreparingBattle}
          isBattleLocked={isBattleLocked}
          onOpenQuickResolve={quickResolve.openQuickResolveModal}
          onLaunch={() => void handleLaunch()}
          onCopy={() => void handleCopy()}
        />
      }
    >
      {mission}
      {!isBattleLocked && pilotsMissing && (
        <PilotsNotLoadedNotice className="mb-6" />
      )}
      {!isHostedMission && (
        <EncounterDetailBody
          key={encounterId}
          encounter={encounter}
          encounterId={encounterId}
          playerSelectionHref={buildEncounterForceSelectionHref(
            encounterId,
            'player',
            routeIdentity,
          )}
          opponentSelectionHref={buildEncounterForceSelectionHref(
            encounterId,
            'opponent',
            routeIdentity,
          )}
          quickSimHref={buildEncounterQuickSimHref(encounterId, routeIdentity)}
          preBattleHref={buildEncounterPreBattleHref(
            encounterId,
            routeIdentity,
          )}
          validation={validation}
          template={template}
          error={error}
          canLaunch={canLaunch}
          isBattleLocked={isBattleLocked}
          isContractBattle={isContractBattle}
          rawForceIds={rawForceIds}
          quickResolve={quickResolve}
          quickResolveResult={quickResolveResult}
          showDeleteConfirm={showDeleteConfirm}
          onCancelDelete={() => setShowDeleteConfirm(false)}
          onConfirmDelete={handleDelete}
          refresh={refresh}
          onDeleteRequest={() => setShowDeleteConfirm(true)}
          onSaveRules={async (patch) => {
            clearError();
            await updateEncounter(encounterId, patch);
            await validateEncounter(encounterId);
          }}
          onQuickResolveComplete={(result) => {
            handleQuickResolveComplete(
              result,
              encounterId,
              setQuickResolveResult,
              showToast,
            );
          }}
        />
      )}
    </PageLayout>
  );
  if (!isHostedMission) return renderPage(null);
  return (
    <CoopMissionTacticalPanel
      gameSessionId={encounter.gameSessionId}
      encounterCampaignId={encounter.campaignMeta?.campaignId}
      routeCampaignId={campaignId}
      routeMissionId={missionId}
      renderPage={renderPage}
      details={{
        encounterName: encounter.name,
        description: encounterDescription(encounter),
        onCopy: () => handleCopy(true),
      }}
    />
  );
}
