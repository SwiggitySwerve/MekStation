import type { NextRouter } from 'next/router';

import Head from 'next/head';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';

import type { IEncounter, IMapConfiguration } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IPilot } from '@/types/pilot';
import type { IForceSummary } from '@/utils/gameplay/forceSummary';

import { ForceComparisonPanel } from '@/components/gameplay/ForceComparisonPanel';
import { MatchActionBar } from '@/components/multiplayer/MatchActionBar';
import { useToast } from '@/components/shared/Toast';
import { Button, Card, PageLayout, Notice } from '@/components/ui';
import { useBattleWorkerEarly } from '@/hooks/useBattleWorkerEarly';
import { encounterAllies } from '@/lib/campaign/contracts/contractBattles';
import { isCoopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import {
  buildPreBattleLaunchLinkage,
  resolveLaunchCampaign,
} from '@/lib/campaign/encounter/preBattleLaunchLinkage';
import {
  buildEncounterBreadcrumbs,
  buildEncounterDetailHref,
  encounterHome,
  encounterRouteIdentityFromRouter,
} from '@/lib/encounters/encounterRouteIdentity';
import { isModeDisabled } from '@/lib/multiplayer/modeAvailability';
import { useSyncRoomSelector } from '@/lib/p2p/useSyncRoomStore';
import {
  EncounterBattleRules,
  useEncounterBattleRules,
} from '@/pages-modules/gameplay/encounters/EncounterBattleRules';
import {
  findForceById,
  getEncounterTemplate,
} from '@/pages-modules/gameplay/encounters/encounterDetailPage.helpers';
import { LaunchRow } from '@/pages-modules/gameplay/encounters/LaunchRow';
import { ModeSelection } from '@/pages-modules/gameplay/encounters/ModeSelection';
import { withMovedStarts } from '@/pages-modules/gameplay/encounters/movedStarts';
import {
  PilotsNotLoadedNotice,
  usePilotsMissing,
} from '@/pages-modules/gameplay/encounters/PilotsNotLoadedNotice';
import {
  BattlefieldCard,
  BVComparison,
  ForceCard,
  MapConfigEditor,
} from '@/pages-modules/gameplay/encounters/PreBattlePage.sections';
import {
  PreBattleLoadError,
  PreBattleLoading,
  PreBattleNotFound,
} from '@/pages-modules/gameplay/encounters/PreBattlePageStates';
import { ScenarioRulesEditor } from '@/pages-modules/gameplay/encounters/ScenarioRulesEditor';
import { ScenarioTemplateCard } from '@/pages-modules/gameplay/encounters/ScenarioTemplateCard';
import {
  SkirmishLauncher,
  SLOTS_PER_SIDE,
} from '@/pages-modules/gameplay/encounters/SkirmishLauncher';
import { useEncounterEdits } from '@/pages-modules/gameplay/encounters/useEncounterEdits';
import {
  useEncounterMap,
  WAITING_FOR_MAP,
} from '@/pages-modules/gameplay/encounters/useEncounterMap';
import { useIsContractBattle } from '@/pages-modules/gameplay/encounters/useIsContractBattle';
import {
  useBattleCheck,
  useSkirmishCheck,
} from '@/pages-modules/gameplay/encounters/useLaunchChecks';
import { useLeftMap } from '@/pages-modules/gameplay/encounters/useLeftMap';
import {
  usePreBattleLaunch,
  type ILaunchRetry,
  type IPreBattleLaunchOptions,
} from '@/pages-modules/gameplay/encounters/usePreBattleLaunch';
import { usePreBattleSkirmish } from '@/pages-modules/gameplay/encounters/usePreBattleSkirmish';
import { useSkirmishStarts } from '@/pages-modules/gameplay/encounters/useSkirmishStarts';
import { useStartRides } from '@/pages-modules/gameplay/encounters/useStartRides';
import { buildGameConfigFromEncounter } from '@/services/encounter/encounterToGameSession';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { useEncounterSelector } from '@/stores/useEncounterStore';
import { useForceSelector } from '@/stores/useForceStore';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { usePilotSelector } from '@/stores/usePilotStore';
import { EncounterStatus } from '@/types/encounter';
import { encounterForceName } from '@/utils/encounterForceName';
import {
  buildPreBattleForceSummaries,
  type IBriefedAlly,
} from '@/utils/gameplay/forceSummaryBuilder';
import { recordedMission } from '@/utils/gameplay/objectives/missionCondition';
import { logger } from '@/utils/logger';

/**
 * Loads what the page shows. A battle that is over, or fought on the server,
 * is `leave`d instead. One left unfinished stays, and can be started again.
 */
function usePreBattleInitialization(
  loadEncounters: () => Promise<void> | void,
  loadForces: () => Promise<void> | void,
  loadPilots: () => Promise<void> | void,
  isOver: () => boolean,
  leave: () => void,
): boolean {
  const [isInitialized, setIsInitialized] = useState(false);
  const latest = useRef({ isOver, leave });
  latest.current = { isOver, leave };

  useEffect(() => {
    let open = true;
    const initialize = async () => {
      await Promise.all([loadEncounters(), loadForces(), loadPilots()]);
      if (!open) return;
      if (latest.current.isOver()) latest.current.leave();
      else setIsInitialized(true);
    };

    void initialize();
    return () => {
      open = false;
    };
  }, [loadEncounters, loadForces, loadPilots]);

  return isInitialized;
}

function useForceSummaries({
  playerForce,
  opponentForce,
  pilots,
  campaignId,
  encounterId,
}: {
  readonly playerForce: IForce | undefined;
  readonly opponentForce: IForce | undefined;
  readonly pilots: readonly IPilot[];
  readonly campaignId?: string | null;
  readonly encounterId: string | undefined;
}): {
  readonly playerSummary: IForceSummary | null;
  readonly opponentSummary: IForceSummary | null;
  readonly briefedAllies: readonly IBriefedAlly[];
} {
  const rosterCampaignId = useCampaignRosterStore((state) => state.campaignId);
  const rosterUnits = useCampaignRosterStore((state) => state.units);
  const [playerSummary, setPlayerSummary] = useState<IForceSummary | null>(
    null,
  );
  const [opponentSummary, setOpponentSummary] = useState<IForceSummary | null>(
    null,
  );

  const [briefedAllies, setBriefedAllies] = useState<readonly IBriefedAlly[]>(
    [],
  );
  const campaign = useStore(useCampaignStore(), (state) => state.campaign);
  const allies = useMemo(
    () =>
      encounterId && campaign && campaign.id === campaignId
        ? encounterAllies(campaign, encounterId)
        : [],
    [campaign, campaignId, encounterId],
  );

  useEffect(() => {
    let cancelled = false;
    void buildPreBattleForceSummaries({
      playerForce,
      opponentForce,
      pilots,
      campaignId,
      allies,
    }).then((next) => {
      if (cancelled) return;
      setPlayerSummary(next.playerSummary);
      setOpponentSummary(next.opponentSummary);
      setBriefedAllies(next.briefedAllies);
    });
    return () => {
      cancelled = true;
    };
  }, [
    playerForce,
    opponentForce,
    pilots,
    campaignId,
    allies,
    rosterCampaignId,
    rosterUnits,
  ]);

  return { playerSummary, opponentSummary, briefedAllies };
}

/** A debug seed from the address (`?seed=N`), when it is a number. */
function parseSeedOverride(
  value: string | string[] | undefined,
): number | undefined {
  const seedString = Array.isArray(value) ? value[0] : value;
  if (typeof seedString !== 'string' || seedString.length === 0) {
    return undefined;
  }
  const seedValue = Number.parseInt(seedString, 10);
  return Number.isFinite(seedValue) ? seedValue : undefined;
}

function networked1v1LaunchMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'Failed to create networked lobby';
}

export function useNetworked1v1Launch({
  createSyncRoom,
  router,
}: {
  readonly createSyncRoom: () => Promise<string>;
  readonly router: Pick<NextRouter, 'push'>;
}): {
  readonly networked1v1Error: string | null;
  readonly startNetworked1v1: () => void;
} {
  const [networked1v1Error, setNetworked1v1Error] = useState<string | null>(
    null,
  );

  const startNetworked1v1 = useCallback(() => {
    if (isModeDisabled('p2p')) return;
    void (async () => {
      setNetworked1v1Error(null);
      try {
        const code = await createSyncRoom();
        await router.push(`/gameplay/lobby/${encodeURIComponent(code)}?host=1`);
      } catch (error) {
        setNetworked1v1Error(networked1v1LaunchMessage(error));
        logger.error('Networked 1v1 launch failed:', error);
      }
    })();
  }, [createSyncRoom, router]);

  return { networked1v1Error, startNetworked1v1 };
}

type LaunchToast = Parameters<IPreBattleLaunchOptions['showToast']>[0];

export default function PreBattlePage(): React.ReactElement {
  const router = useRouter();
  const { seed } = router.query;
  const { encounterId, campaignId, missionId } =
    encounterRouteIdentityFromRouter(router);
  const { showToast } = useToast();
  const [launchError, setLaunchError] = useState<LaunchToast | null>(null);
  const showLaunchToast = useCallback(
    ({ action, ...toast }: LaunchToast) => {
      // The page keeps the way out; the toast is soon gone.
      setLaunchError(toast.variant === 'error' ? { ...toast, action } : null);
      showToast(toast);
    },
    [showToast],
  );
  const seedOverride = parseSeedOverride(seed);

  const encounter: IEncounter | undefined = useEncounterSelector((state) =>
    encounterId ? state.getEncounter(encounterId) : undefined,
  );
  const encounterError = useEncounterSelector((state) => state.error);
  const loadEncounters = useEncounterSelector((state) => state.loadEncounters);
  const updateEncounter = useEncounterSelector(
    (state) => state.updateEncounter,
  );
  const encountersLoading = useEncounterSelector((state) => state.isLoading);
  const forces = useForceSelector((state) => state.forces);
  const loadForces = useForceSelector((state) => state.loadForces);
  const pilots = usePilotSelector((state) => state.pilots);
  const loadPilots = usePilotSelector((state) => state.loadPilots);
  const setSession = useGameplaySelector((s) => s.setSession);
  const setInteractiveSession = useGameplaySelector(
    (s) => s.setInteractiveSession,
  );
  const setSpectatorMode = useGameplaySelector((s) => s.setSpectatorMode);
  const createSyncRoom = useSyncRoomSelector((state) => state.createRoom);

  // Return with the route's own campaign and mission, even if the list failed.
  const encounterHref = encounterId
    ? buildEncounterDetailHref(encounterId, { campaignId, missionId })
    : '/gameplay/encounters';
  const getEncounter = useEncounterSelector((state) => state.getEncounter);
  const isInitialized = usePreBattleInitialization(
    loadEncounters,
    loadForces,
    loadPilots,
    () => {
      const loaded = encounterId ? getEncounter(encounterId) : undefined;
      return (
        loaded?.status === EncounterStatus.Completed ||
        isCoopMissionMatchId(loaded?.gameSessionId)
      );
    },
    () => void router.replace(encounterHref),
  );
  const isContractBattle = useIsContractBattle(encounterId);
  const [isResolving, setIsResolving] = useState(false);
  const [unfinished, setUnfinished] = useState<ILaunchRetry | null>(null);
  const retry = unfinished?.encounterId === encounterId ? unfinished : null;

  const template = getEncounterTemplate(encounter?.template);
  const playerForce = findForceById(forces, encounter?.playerForce?.forceId);
  const opponentForce = findForceById(
    forces,
    encounter?.opponentForce?.forceId,
  );
  const vaultLoaded = usePilotSelector((state) => state.vaultLoaded);
  const pilotsMissing = usePilotsMissing(playerForce, opponentForce);
  const launchLinkage = encounter
    ? buildPreBattleLaunchLinkage({ encounter, campaignId, missionId })
    : undefined;
  const resolvedCampaign = resolveLaunchCampaign(
    launchLinkage?.campaignId,
    playerForce,
    opponentForce,
  );
  const launchGameConfig = encounter
    ? buildGameConfigFromEncounter(encounter, launchLinkage)
    : undefined;
  const mission = recordedMission(launchGameConfig?.victoryConditions);
  // Its units always need pilots of the vault.
  const offersSkirmish =
    !resolvedCampaign.campaignId && !resolvedCampaign.conflict;
  // A campaign's battles keep the ground their contract or mission gives.
  const choosesMap =
    isInitialized &&
    offersSkirmish &&
    !isContractBattle &&
    !encounter?.soloOperation;
  const { withEdits, change, isSaving } = useEncounterEdits(
    encounter?.id,
    async (edit) => {
      const stored = encounterId && getEncounter(encounterId)?.mapConfig;
      if (!stored) return;
      // With a choice of maps the page makes the map anew itself.
      const moved = choosesMap
        ? { edit }
        : await withMovedStarts(edit, stored, mission);
      if (moved.note)
        showToast({ message: moved.note, variant: 'warning', duration: 0 });
      await updateEncounter(encounterId, moved.edit);
    },
  );
  const edited = encounter && withEdits(encounter);
  // Solo operations have no hidden information yet.
  const hidden =
    !encounter?.soloOperation && !!edited?.mapConfig.hiddenInformation;
  const saveMap = (next: Partial<IMapConfiguration>) => {
    if (edited) change({ mapConfig: { ...edited.mapConfig, ...next } });
  };
  const map = useEncounterMap({
    encounterId: encounter?.id,
    config: edited?.mapConfig,
    hidden,
    mission,
    isEnabled: choosesMap,
    isSaving,
    save: saveMap,
  });
  const isMapUnsure = useLeftMap({
    encounterId: encounter?.id,
    config: edited?.mapConfig,
    hidden,
    mission,
    isEnabled: isInitialized && !choosesMap,
    save: saveMap,
  });
  const notReady =
    map.reason ??
    (isMapUnsure ? WAITING_FOR_MAP : isSaving ? 'Saving' : undefined);
  const rules = useEncounterBattleRules(encounter?.id, resolvedCampaign);

  const {
    playerUnits: skirmishPlayerUnits,
    opponentUnits: skirmishOpponentUnits,
    isLaunching: isSkirmishLaunching,
    addPlayerUnit,
    removePlayerUnit,
    assignPlayerPilot,
    addOpponentUnit,
    removeOpponentUnit,
    assignOpponentPilot,
    launchSkirmish,
  } = usePreBattleSkirmish({
    encounter,
    router,
    setInteractiveSession,
    showToast: showLaunchToast,
    seedOverride,
  });

  const { playerSummary, opponentSummary, briefedAllies } = useForceSummaries({
    playerForce,
    opponentForce,
    pilots,
    campaignId: launchLinkage?.campaignId,
    encounterId: encounter?.id,
  });
  // For display: the enemy was measured against the force alone.
  const playerSide = encounter?.playerForce && {
    ...encounter.playerForce,
    unitCount: encounter.playerForce.unitCount + briefedAllies.length,
    totalBV: briefedAllies.reduce(
      (sum, { battleValue }) => sum + battleValue,
      encounter.playerForce.totalBV,
    ),
  };

  const launchBattle = usePreBattleLaunch({
    playerForce,
    opponentForce,
    mapConfig: encounter?.mapConfig,
    choosesMap,
    gameConfig: launchGameConfig,
    reviewedRules: rules.review,
    onRetryChange: setUnfinished,
    refreshReview: rules.refresh,
    linkage: launchLinkage,
    pilots,
    router,
    setSession,
    setInteractiveSession,
    setSpectatorMode,
    setIsResolving,
    showToast: showLaunchToast,
    seedOverride,
  });

  // Does not wait for the rules check: the engine loads while that runs.
  useBattleWorkerEarly(
    Boolean(playerForce && opponentForce) && !retry && !pilotsMissing,
  );

  const { networked1v1Error, startNetworked1v1 } = useNetworked1v1Launch({
    createSyncRoom,
    router,
  });

  const startsOn = useSkirmishStarts(
    skirmishPlayerUnits,
    skirmishOpponentUnits,
    SLOTS_PER_SIDE,
    edited?.mapConfig.hiddenInformation,
    map.isGenerated,
  );
  const skirmish = useSkirmishCheck(
    offersSkirmish ? encounter : undefined,
    skirmishPlayerUnits,
    skirmishOpponentUnits,
    notReady,
  );
  const canFight =
    !retry &&
    !!encounter?.playerForce &&
    !!encounter.opponentForce &&
    rules.ready &&
    !pilotsMissing;
  const fight = useBattleCheck(
    {
      encounter,
      playerForce,
      opponentForce,
      pilots,
      reviewedRules: rules.review,
      campaignId,
      missionId,
    },
    canFight && choosesMap && !notReady && !isResolving,
  );

  const aboard = edited?.mapConfig.aboard;
  const playerRides = useStartRides(
    playerForce,
    aboard,
    offersSkirmish ? undefined : edited?.mapConfig.arrivals,
  );
  // A campaign's enemy is not the player's to load.
  const opponentRides = useStartRides(
    offersSkirmish ? opponentForce : undefined,
    aboard,
  );

  // Saving a setting reloads the encounter; the open page stays as it is.
  if (!isInitialized || (encountersLoading && !encounter)) {
    // The server does not know the id, so this link names none: it would
    // differ between server and browser.
    return <PreBattleLoading backLink="/gameplay/encounters" />;
  }

  if (encounterError) {
    return (
      <PreBattleLoadError
        backLink={encounterHref}
        message={encounterError}
        reload={() => {
          void loadEncounters();
        }}
      />
    );
  }

  if (!encounter || !edited) {
    return <PreBattleNotFound home={encounterHome(campaignId)} />;
  }

  const hasBothForces = Boolean(
    encounter.playerForce && encounter.opponentForce,
  );
  const picked = skirmishPlayerUnits.length + skirmishOpponentUnits.length > 0;
  const settingsLocked = isResolving || isSkirmishLaunching || !!retry;
  const startSettings = {
    arrivals: edited.mapConfig.arrivals,
    onGround: edited.mapConfig.onGround,
    ...(!settingsLocked && {
      // A campaign works its arrivals out itself.
      ...(offersSkirmish && {
        onArrivals: (arrivals: Readonly<Record<string, number>>) =>
          change({ mapConfig: { ...edited.mapConfig, arrivals } }),
        onOnGround: (onGround: readonly string[]) =>
          change({ mapConfig: { ...edited.mapConfig, onGround } }),
      }),
      onAboard: (next: Readonly<Record<string, string>>) =>
        change({ mapConfig: { ...edited.mapConfig, aboard: next } }),
    }),
    aboard,
  };
  const skirmishRow = (
    <LaunchRow
      label="Launch Skirmish"
      // Set forces are what the page's own launch is for.
      variant={hasBothForces ? 'secondary' : 'primary'}
      reason={skirmish.reason}
      reasonTestId="skirmish-validation-error"
      opening={skirmish.opening}
      isBusy={isSkirmishLaunching}
      onLaunch={() => {
        if (skirmish.config) void launchSkirmish(skirmish.config);
      }}
      data-testid="launch-skirmish-btn"
    />
  );
  const breadcrumbs = buildEncounterBreadcrumbs(
    encounter.name,
    resolvedCampaign.campaignId,
    {
      label: 'Pre-Battle',
      encounterHref,
    },
  );

  return (
    <>
      <Head>
        <title>Pre-Battle: {encounter.name} | MekStation</title>
      </Head>

      <PageLayout
        title={`Pre-Battle: ${encounter.name}`}
        subtitle="Review forces and terrain before launch."
        breadcrumbs={breadcrumbs}
        backLink={encounterHref}
        backLabel="Back to Encounter"
        data-testid="pre-battle-page"
      >
        {template && <ScenarioTemplateCard template={template} />}

        {hasBothForces && playerSide && encounter.opponentForce && (
          <>
            <div
              className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2"
              data-testid="forces-comparison"
            >
              <ForceCard
                title="Player Force"
                name={encounterForceName(encounter, 'player')}
                forceRef={playerSide}
                force={playerForce}
                side="player"
                allies={briefedAllies}
                rides={playerRides}
                {...startSettings}
              />
              <ForceCard
                title="Opponent Force"
                name={encounterForceName(encounter, 'opponent')}
                forceRef={encounter.opponentForce}
                force={opponentForce}
                side="opponent"
                rides={opponentRides}
                {...startSettings}
              />
            </div>

            <div className="mb-6">
              <BVComparison
                playerBV={playerSide.totalBV}
                opponentBV={encounter.opponentForce.totalBV}
              />
            </div>

            <div className="mb-6">
              <ForceComparisonPanel
                player={playerSummary}
                opponent={opponentSummary}
              />
            </div>
          </>
        )}

        <BattlefieldCard mapConfig={edited.mapConfig} />

        <MapConfigEditor
          mapConfig={edited.mapConfig}
          disabled={settingsLocked}
          showMap={!offersSkirmish}
          soloOperation={encounter.soloOperation}
          mission={mission}
          map={choosesMap ? map : undefined}
          // The rows alone where the units of the set forces start, and where
          // the exact hexes would tell of a hidden enemy.
          startsOn={hidden || (hasBothForces && !picked) ? undefined : startsOn}
          onChange={saveMap}
        />

        <Card className="mb-6">
          <div className="p-4">
            <h3 className="text-text-theme-secondary mb-3 text-sm font-semibold">
              Scenario Rules
            </h3>
            {isContractBattle && (
              <p className="text-text-theme-muted mb-3 text-sm">
                The contract sets the objective, and the campaign its rules.
              </p>
            )}
            <ScenarioRulesEditor
              victoryConditions={edited.victoryConditions}
              optionalRules={edited.optionalRules}
              disabled={settingsLocked || isContractBattle}
              onChange={change}
            />
          </div>
        </Card>

        <EncounterBattleRules {...rules} chosen={edited.optionalRules} />
        {(pilotsMissing || (offersSkirmish && !vaultLoaded)) && (
          <PilotsNotLoadedNotice className="mb-6" />
        )}
        {offersSkirmish && (
          <div className="mb-6" data-testid="skirmish-launcher-section">
            <h2 className="text-text-theme-primary text-card mb-3">
              Skirmish Setup
            </h2>
            <p className="text-text-theme-muted mb-4 text-sm">
              Pick two units and two pilots per side, then launch the match.
            </p>
            <SkirmishLauncher
              encounterId={encounter.id}
              mapConfig={edited.mapConfig}
              onNewMap={(mapNumber) =>
                change({ mapConfig: { ...edited.mapConfig, mapNumber } })
              }
              mission={mission}
              pilots={pilots}
              playerUnits={skirmishPlayerUnits}
              opponentUnits={skirmishOpponentUnits}
              onAddPlayerUnit={addPlayerUnit}
              onRemovePlayerUnit={removePlayerUnit}
              onAssignPlayerPilot={assignPlayerPilot}
              onAddOpponentUnit={addOpponentUnit}
              onRemoveOpponentUnit={removeOpponentUnit}
              onAssignOpponentPilot={assignOpponentPilot}
              isLaunching={isSkirmishLaunching}
              startsOn={startsOn}
              hasOwnMap={choosesMap && map.kind === 'generated'}
            >
              {hasBothForces && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  {skirmishRow}
                </div>
              )}
            </SkirmishLauncher>
          </div>
        )}

        <Notice
          className="mb-6"
          data-testid="pre-battle-launch-error"
          action={
            launchError?.action && (
              <Button onClick={launchError.action.onClick}>
                {launchError.action.label}
              </Button>
            )
          }
        >
          {launchError?.message}
        </Notice>
        {retry && (
          <div className="mb-6 text-sm">
            <p>
              This battle may already have started. Retry to finish opening the
              same battle with its original settings.
            </p>
            <button
              type="button"
              className="mt-2 underline"
              disabled={isResolving}
              onClick={() => {
                void launchBattle(retry.mode);
              }}
            >
              Retry battle launch
            </button>
          </div>
        )}
        {canFight && (
          <div className="mb-6">
            <ModeSelection
              onAutoResolve={() => void launchBattle('auto')}
              onInteractive={() => void launchBattle('interactive')}
              onSpectate={() => void launchBattle('spectator')}
              onNetworked1v1={startNetworked1v1}
              networked1v1DisabledReason={networked1v1Error}
              isResolving={isResolving}
              isSaving={!!notReady || (!hidden && !!fight.reason)}
              cannotPlay={!!fight.reason}
            />
          </div>
        )}
        {(hasBothForces ? canFight : offersSkirmish) && (
          <MatchActionBar docked>
            {hasBothForces ? (
              <LaunchRow
                label="Launch Battle"
                reason={notReady ?? fight.reason}
                opening={fight.opening}
                isBusy={isResolving}
                onLaunch={() => void launchBattle('interactive')}
                data-testid="launch-battle-btn"
              />
            ) : (
              skirmishRow
            )}
          </MatchActionBar>
        )}
      </PageLayout>
    </>
  );
}
