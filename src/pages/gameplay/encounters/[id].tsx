/**
 * Encounter Detail Page
 * View and edit a single encounter configuration.
 *
 * @spec openspec/specs/encounter-system/spec.md
 */

import { useRouter } from 'next/router';
import { useCallback, useEffect, useMemo, useState } from 'react';

import type { IBatchResult } from '@/simulation/batchOutcome';
import type { IGeneratedScenario } from '@/types/scenario';

import {
  EncounterDetailLoadingState,
  EncounterDetailNotFoundState,
} from '@/components/gameplay/pages/EncounterDetailPage.sections';
import { useToast } from '@/components/shared/Toast';
import { PageLayout } from '@/components/ui';
import { applyGeneratedScenario } from '@/pages-modules/gameplay/encounters/applyGeneratedScenario';
import { isCoopMissionMatchId } from '@/pages-modules/gameplay/encounters/coopMissionEntry';
import { CoopMissionTacticalPanel } from '@/pages-modules/gameplay/encounters/CoopMissionTacticalPanel';
import {
  buildEncounterBreadcrumbs,
  buildEncounterQuickSimHref,
  EncounterDetailBody,
  EncounterDetailHeaderActions,
  findForceById,
  getEncounterTemplate,
  handleQuickResolveComplete,
  useQuickResolveEncounterPrep,
} from '@/pages-modules/gameplay/encounters/encounterDetailPage.helpers';
import {
  buildEncounterForceSelectionHref,
  buildEncounterPreBattleHref,
  encounterRouteIdentityFromRouter,
} from '@/pages-modules/gameplay/encounters/encounterRouteIdentity';
import { useEncounterSelector } from '@/stores/useEncounterStore';
import { useForceSelector } from '@/stores/useForceStore';
import { usePilotSelector } from '@/stores/usePilotStore';
import { EncounterStatus } from '@/types/encounter';
import { logger } from '@/utils/logger';

export { buildEncounterPreBattleHref };

export default function EncounterDetailPage(): React.ReactElement {
  const router = useRouter();
  const routeIdentity = encounterRouteIdentityFromRouter(router);
  const encounterId = routeIdentity.encounterId ?? '';
  const { campaignId, missionId } = routeIdentity;
  const { showToast } = useToast();

  const getEncounter = useEncounterSelector((state) => state.getEncounter);
  const getEncounterRawForceIds = useEncounterSelector(
    (state) => state.getEncounterRawForceIds,
  );
  const loadEncounters = useEncounterSelector((state) => state.loadEncounters);
  const deleteEncounter = useEncounterSelector(
    (state) => state.deleteEncounter,
  );
  const validateEncounter = useEncounterSelector(
    (state) => state.validateEncounter,
  );
  const updateEncounter = useEncounterSelector(
    (state) => state.updateEncounter,
  );
  const validations = useEncounterSelector((state) => state.validations);
  const isLoading = useEncounterSelector((state) => state.isLoading);
  const error = useEncounterSelector((state) => state.error);
  const clearError = useEncounterSelector((state) => state.clearError);

  const forces = useForceSelector((state) => state.forces);
  const loadForces = useForceSelector((state) => state.loadForces);
  const pilots = usePilotSelector((state) => state.pilots);
  const createPilot = usePilotSelector((state) => state.createPilot);
  const loadPilots = usePilotSelector((state) => state.loadPilots);

  const [isInitialized, setIsInitialized] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [quickResolveResult, setQuickResolveResult] =
    useState<IBatchResult | null>(null);

  const encounter = encounterId ? getEncounter(encounterId) : null;
  const validation = encounterId
    ? (validations.get(encounterId) ?? null)
    : null;
  const template = getEncounterTemplate(encounter?.template);

  useEffect(() => {
    const initialize = async () => {
      await Promise.all([loadEncounters(), loadForces(), loadPilots()]);
      setIsInitialized(true);
    };

    void initialize();
  }, [loadEncounters, loadForces, loadPilots]);

  useEffect(() => {
    if (isInitialized && encounterId) {
      void validateEncounter(encounterId);
    }
  }, [encounterId, isInitialized, validateEncounter]);

  const handleLaunch = useCallback(() => {
    if (!encounterId) {
      return;
    }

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
      void router.push('/gameplay/encounters');
      return;
    }

    showToast({ message: 'Failed to delete encounter', variant: 'error' });
  }, [clearError, deleteEncounter, encounterId, router, showToast]);

  const handleGenerateScenario = async (
    scenario: IGeneratedScenario,
  ): Promise<void> => {
    if (!encounter) return;
    clearError();
    try {
      await applyGeneratedScenario({
        encounterName: encounter.name,
        scenario,
        createPilot,
        updateEncounter: (input) => updateEncounter(encounterId, input),
      });
      await Promise.all([loadForces(), loadPilots()]);
      showToast({
        message: 'The generated opponent and map are on this encounter.',
        variant: 'success',
      });
    } catch (cause) {
      logger.error('Could not apply the generated scenario:', cause);
      showToast({
        message: 'Could not apply the scenario. The encounter is unchanged.',
        variant: 'error',
      });
    }
    void validateEncounter(encounterId);
  };

  const playerForce = useMemo(() => {
    return findForceById(forces, encounter?.playerForce?.forceId);
  }, [encounter, forces]);
  const opponentForce = useMemo(() => {
    return findForceById(forces, encounter?.opponentForce?.forceId);
  }, [encounter, forces]);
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

  if (!isInitialized || isLoading) {
    return <EncounterDetailLoadingState />;
  }

  if (!encounter) {
    return <EncounterDetailNotFoundState />;
  }

  const canLaunch = validation?.valid === true;
  // A hosted co-op mission is fought on the server; this page never
  // starts a local battle for it, whatever its local status says.
  const isBattleLocked =
    isCoopMissionMatchId(encounter.gameSessionId) ||
    encounter.status === EncounterStatus.Launched ||
    encounter.status === EncounterStatus.Completed;
  const rawForceIds = getEncounterRawForceIds(encounterId);

  return (
    <PageLayout
      title={encounter.name}
      subtitle={encounter.description}
      breadcrumbs={buildEncounterBreadcrumbs(encounter.name)}
      backLink="/gameplay/encounters"
      backLabel="Back to Encounters"
      data-testid="encounter-detail-page"
      headerContent={
        <EncounterDetailHeaderActions
          encounterStatus={encounter.status}
          gameSessionId={encounter.gameSessionId}
          canLaunch={canLaunch}
          isPreparingBattle={quickResolve.isPreparingBattle}
          isBattleLocked={isBattleLocked}
          onOpenQuickResolve={quickResolve.openQuickResolveModal}
          onLaunch={handleLaunch}
        />
      }
    >
      <CoopMissionTacticalPanel
        gameSessionId={encounter.gameSessionId}
        encounterCampaignId={encounter.campaignMeta?.campaignId}
        routeCampaignId={campaignId}
        routeMissionId={missionId}
      />
      <EncounterDetailBody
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
        validation={validation}
        template={template}
        error={error}
        canLaunch={canLaunch}
        isBattleLocked={isBattleLocked}
        rawForceIds={rawForceIds}
        quickResolve={quickResolve}
        quickResolveResult={quickResolveResult}
        showDeleteConfirm={showDeleteConfirm}
        showGenerateModal={showGenerateModal}
        onCancelDelete={() => setShowDeleteConfirm(false)}
        onConfirmDelete={handleDelete}
        onOpenGenerateModal={() => setShowGenerateModal(true)}
        onCloseGenerateModal={() => setShowGenerateModal(false)}
        onGenerateScenario={handleGenerateScenario}
        onDeleteRequest={() => setShowDeleteConfirm(true)}
        onQuickResolveComplete={(result) => {
          handleQuickResolveComplete(
            result,
            encounterId,
            setQuickResolveResult,
            showToast,
          );
        }}
      />
    </PageLayout>
  );
}
