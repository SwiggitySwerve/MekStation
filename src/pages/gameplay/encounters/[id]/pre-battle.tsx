import type { NextRouter } from 'next/router';

import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';

import type { BattleMode } from '@/pages-modules/gameplay/encounters/preBattleLaunchCommit';
import type { IEncounter, IMapConfiguration } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IPilot } from '@/types/pilot';
import type { IForceSummary } from '@/utils/gameplay/forceSummary';

import { ForceComparisonPanel } from '@/components/gameplay/ForceComparisonPanel';
import { WAITING_FOR_MAP } from '@/components/gameplay/mapPicker/mapKinds';
import { openingText } from '@/components/gameplay/mapPicker/openingWords';
import { useToast } from '@/components/shared/Toast';
import {
  Button,
  buttonClasses,
  Card,
  PageLayout,
  Notice,
} from '@/components/ui';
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
  BATTLE_STARTING,
  CHANGE_BEING_SAVED,
  forcesUnavailable,
  MODE_NAMES,
  RETRY_ABOVE_FIRST,
  RETRY_FIRST,
  RULES_FIXED,
  SETTLE_CAMPAIGN_FIRST,
} from '@/pages-modules/gameplay/encounters/battleStartHold';
import {
  EncounterBattleRules,
  useEncounterBattleRules,
} from '@/pages-modules/gameplay/encounters/EncounterBattleRules';
import {
  findForceById,
  getEncounterTemplate,
} from '@/pages-modules/gameplay/encounters/encounterDetailPage.helpers';
import { ModeSelection } from '@/pages-modules/gameplay/encounters/ModeSelection';
import { withMovedStarts } from '@/pages-modules/gameplay/encounters/movedStarts';
import {
  PilotsNotLoadedNotice,
  usePilotsMissing,
} from '@/pages-modules/gameplay/encounters/PilotsNotLoadedNotice';
import {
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
import { ArrivalNote } from '@/pages-modules/gameplay/encounters/SlotArrival';
import { useEncounterEdits } from '@/pages-modules/gameplay/encounters/useEncounterEdits';
import { useEncounterMap } from '@/pages-modules/gameplay/encounters/useEncounterMap';
import {
  useBegunInVisit,
  useEncounterVisit,
  type IEncounterVisit,
} from '@/pages-modules/gameplay/encounters/useEncounterVisit';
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
interface ILaunchFailure extends LaunchToast {
  /** Where the battle was started; the error is shown nowhere else. */
  readonly visit: IEncounterVisit;
  /** The error stands beside the start that failed. */
  readonly of: 'battle' | 'skirmish';
}

export default function PreBattlePage(): React.ReactElement {
  const router = useRouter();
  const { seed } = router.query;
  const { encounterId, campaignId, missionId } =
    encounterRouteIdentityFromRouter(router);
  const { showToast } = useToast();
  const visit = useEncounterVisit(encounterId);
  const [failure, setFailure] = useState<ILaunchFailure | null>(null);
  const launchError = failure?.visit === visit ? failure : null;
  const showLaunchToast = useCallback(
    (of: ILaunchFailure['of'], { action, ...toast }: LaunchToast) => {
      // An error stays on the page, with its way out; a toast would cover it.
      setFailure(
        toast.variant === 'error' ? { ...toast, action, visit, of } : null,
      );
      if (toast.variant !== 'error') showToast(toast);
    },
    [showToast, visit],
  );
  const showBattleToast = useCallback(
    (toast: LaunchToast) => showLaunchToast('battle', toast),
    [showLaunchToast],
  );
  const showSkirmishToast = useCallback(
    (toast: LaunchToast) => showLaunchToast('skirmish', toast),
    [showLaunchToast],
  );
  const launchErrorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (launchError)
      launchErrorRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [launchError]);
  const battleStartRef = useRef<HTMLDivElement>(null);
  // Also for a button there that goes away when it is pressed.
  const focusBattleStart = () =>
    battleStartRef.current?.focus({ preventScroll: true });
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
  const forcesFailed = useForceSelector((state) => state.error !== null);
  const forcesLoading = useForceSelector((state) => state.isLoading);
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
  const isResolvingHere = useBegunInVisit(isResolving, visit);
  const [startedMode, setStartedMode] = useState<BattleMode | null>(null);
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
    (isMapUnsure ? WAITING_FOR_MAP : isSaving ? CHANGE_BEING_SAVED : undefined);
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
    showToast: showSkirmishToast,
    seedOverride,
  });
  const isSkirmishLaunchingHere = useBegunInVisit(isSkirmishLaunching, visit);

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
    showToast: showBattleToast,
    seedOverride,
  });

  const startBattle = (mode: BattleMode) => {
    setFailure(null);
    setStartedMode(mode);
    void launchBattle(mode);
  };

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

  // The list can still hold what the server no longer has.
  if (!encounter || !edited || launchError?.gone) {
    return <PreBattleNotFound home={encounterHome(campaignId)} />;
  }

  const hasBothForces = Boolean(
    encounter.playerForce && encounter.opponentForce,
  );
  const picked = skirmishPlayerUnits.length + skirmishOpponentUnits.length > 0;
  const missingForces = [
    !encounter.playerForce && 'player force',
    !encounter.opponentForce && 'opponent force',
  ].filter(Boolean);
  const lockReason =
    isResolving || isSkirmishLaunching
      ? BATTLE_STARTING
      : retry
        ? RETRY_FIRST
        : null;
  const settingsLocked = lockReason !== null;
  // Loading again clears the error before the forces are there.
  const forcesNotLoaded = forcesFailed || forcesLoading;
  const forcesReason = forcesUnavailable(
    playerForce,
    opponentForce,
    forcesNotLoaded,
  );
  // The one failure with a way out of its own is a conflict of the campaign.
  const unavailable =
    forcesReason ?? (launchError?.action ? SETTLE_CAMPAIGN_FIRST : null);
  const battleFailure = launchError?.of === 'battle' ? launchError : null;
  const skirmishFailure = launchError?.of === 'skirmish' ? launchError : null;
  const offersAnotherTry =
    battleFailure?.unanswered && canFight && !unavailable && !notReady;
  // One event, one message: the retry tells of the failure that led to it.
  const retryFailure = battleFailure?.action ? null : battleFailure;
  const chooseForces = (variant: 'primary' | 'secondary') => (
    <Link
      href={encounterHref}
      prefetch={false}
      className={buttonClasses(variant)}
    >
      Choose Forces
    </Link>
  );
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
        headerContent={
          (canFight || retry) && (
            <Button
              variant={retry || launchError ? 'secondary' : 'primary'}
              onClick={() => {
                battleStartRef.current?.scrollIntoView?.({ block: 'start' });
                focusBattleStart();
              }}
            >
              {retry ? 'Go to Retry' : 'Choose Battle Mode'}
            </Button>
          )
        }
        breadcrumbs={breadcrumbs}
        backLink={encounterHref}
        backLabel="Back to Encounter"
        data-testid="pre-battle-page"
      >
        {!hasBothForces && (
          <Notice
            tone="info"
            className="mb-6"
            data-testid="pre-battle-forces-missing"
            action={chooseForces('primary')}
          >
            This encounter has no{' '}
            {missingForces.length > 1 ? 'forces' : missingForces[0]} yet, so its
            battle cannot start.
          </Notice>
        )}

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
              {startSettings.onArrivals && (
                <div className="md:col-span-2">
                  <ArrivalNote />
                </div>
              )}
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

        {template && <ScenarioTemplateCard template={template} />}

        <MapConfigEditor
          mapConfig={edited.mapConfig}
          disabled={settingsLocked}
          lockReason={lockReason}
          showMap={!offersSkirmish}
          soloOperation={encounter.soloOperation}
          mission={mission}
          map={choosesMap ? map : undefined}
          // The rows alone where the units of the set forces start.
          startsOn={hasBothForces && !picked ? undefined : startsOn}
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
            {settingsLocked && !isContractBattle && (
              <p className="text-text-theme-secondary mb-3 text-sm">
                {RULES_FIXED}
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

        {/* The margin keeps it clear of the phone's bottom bar. */}
        <div
          ref={battleStartRef}
          tabIndex={-1}
          role="group"
          aria-label="Battle Start"
          className="scroll-my-24 focus:outline-none"
          data-testid="battle-start"
        >
          <div
            ref={skirmishFailure ? undefined : launchErrorRef}
            className="scroll-my-24"
          >
            {battleFailure && !(retry && retryFailure) && (
              <Notice
                className="mb-6"
                data-testid="pre-battle-launch-error"
                title={
                  battleFailure.unanswered && startedMode
                    ? `${MODE_NAMES[startedMode]} did not start`
                    : undefined
                }
                action={
                  battleFailure.action ? (
                    <Button
                      variant="primary"
                      onClick={battleFailure.action.onClick}
                    >
                      {battleFailure.action.label}
                    </Button>
                  ) : (
                    offersAnotherTry &&
                    startedMode && (
                      <Button
                        variant="primary"
                        onClick={() => {
                          focusBattleStart();
                          startBattle(startedMode);
                        }}
                      >
                        Try Again
                      </Button>
                    )
                  )
                }
              >
                {battleFailure.message}
              </Notice>
            )}
            {retry && (
              <Notice
                tone={isResolvingHere ? 'info' : 'warning'}
                className="mb-6"
                action={
                  <Button
                    variant={battleFailure?.action ? 'secondary' : 'primary'}
                    isLoading={isResolvingHere}
                    disabled={isResolving || isSkirmishLaunching}
                    onClick={() => startBattle(retry.mode)}
                  >
                    {isResolvingHere
                      ? 'Opening Battle…'
                      : 'Retry Battle Launch'}
                  </Button>
                }
              >
                {isResolvingHere ? (
                  'Opening the same battle with its original settings…'
                ) : isResolving || isSkirmishLaunching ? (
                  BATTLE_STARTING
                ) : (
                  <>
                    {retryFailure && (
                      <p role="alert" data-testid="pre-battle-launch-error">
                        {retryFailure.unanswered
                          ? 'MekStation gave no clear answer.'
                          : retryFailure.message}
                      </p>
                    )}
                    <p>
                      This battle may already have started. Retry to finish
                      opening the same battle with its original settings.
                    </p>
                  </>
                )}
              </Notice>
            )}
          </div>
          {canFight && (
            <div className="mb-6">
              <ModeSelection
                onAutoResolve={() => startBattle('auto')}
                onInteractive={() => startBattle('interactive')}
                onSpectate={() => startBattle('spectator')}
                onNetworked1v1={startNetworked1v1}
                networked1v1DisabledReason={networked1v1Error}
                isResolving={isResolving}
                startingMode={isResolvingHere ? startedMode : null}
                // The computer's battles hide nothing and start elsewhere.
                waitsFor={notReady ?? (hidden ? undefined : fight.reason)}
                cannotPlay={fight.reason}
                opening={openingText(fight.opening)}
                isLocked={isSkirmishLaunching}
                unavailable={unavailable}
                remedy={
                  forcesReason &&
                  (forcesNotLoaded ? (
                    <Button
                      isLoading={forcesLoading}
                      onClick={() => {
                        focusBattleStart();
                        void loadForces();
                      }}
                    >
                      Try Again
                    </Button>
                  ) : (
                    chooseForces('secondary')
                  ))
                }
              />
            </div>
          )}
        </div>

        {offersSkirmish && (
          <section
            aria-labelledby="skirmish-heading"
            className="border-edge-box border-t pt-6"
            data-testid="skirmish-launcher-section"
          >
            <h2
              id="skirmish-heading"
              className="text-text-theme-primary text-card mb-1"
            >
              Skirmish with Other Units
            </h2>
            <p className="text-text-theme-muted mb-4 text-sm">
              Pick up to two units per side and a pilot for each. They fight
              instead of the encounter&apos;s own forces. Capital ships are
              read-only.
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
              onLaunch={(config) => {
                setFailure(null);
                void launchSkirmish(config);
              }}
              isLaunching={isSkirmishLaunchingHere}
              startsOn={startsOn}
              hasOwnMap={choosesMap && map.kind === 'generated'}
              hold={skirmish.reason}
              opening={openingText(skirmish.opening)}
              lockReason={
                lockReason === RETRY_FIRST ? RETRY_ABOVE_FIRST : lockReason
              }
              failure={
                skirmishFailure && (
                  <div ref={launchErrorRef} className="scroll-my-24">
                    <Notice
                      data-testid="pre-battle-launch-error"
                      title={
                        skirmishFailure.unanswered
                          ? 'The skirmish did not start'
                          : undefined
                      }
                    >
                      {skirmishFailure.message}
                    </Notice>
                  </div>
                )
              }
            />
          </section>
        )}
      </PageLayout>
    </>
  );
}
