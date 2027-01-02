import type { NextRouter } from 'next/router';

import { useCallback, useRef, useState } from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IAdaptedUnit } from '@/engine/types';
import type { IPilot } from '@/types/pilot';
import type {
  ISkirmishLaunchConfig,
  ISkirmishUnitSelection,
} from '@/utils/gameplay/preBattleSessionBuilder';

import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import { createLiveBattleEngine } from '@/engine/createLiveBattleEngine';
import { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
import { useLeaveSignal } from '@/hooks/useLeaveSignal';
import { noStartReason } from '@/lib/gameplay/noStartReason';
import { linkEncounterSession } from '@/services/encounter/encounterLifecycleClient';
import { buildGameConfigFromEncounter } from '@/services/encounter/encounterToGameSession';
import { EncounterStatus, type IEncounter } from '@/types/encounter';
import {
  GameSide,
  type IGameCreatedPayload,
  type IGameUnit,
} from '@/types/gameplay';
import { sameNormalizedUnitIdentity } from '@/types/unit/UnitReference';
import { isGeneratedBoard } from '@/utils/gameplay/battlefield/origin';
import { sizeOfMap } from '@/utils/gameplay/boardShape';
import { soloHiddenOpening } from '@/utils/gameplay/hiddenInformation';
import { assertUsableBoard } from '@/utils/gameplay/importedBoard';
import { recordedMission } from '@/utils/gameplay/objectives/missionCondition';
import {
  projectAssignedPilotAbilities,
  projectSkirmishPilotAbilities,
  withForceLeaders,
} from '@/utils/gameplay/pilotAbilityProjection';
import {
  buildFromSkirmishConfig,
  resolveSkirmishLaunchSeed,
} from '@/utils/gameplay/preBattleSessionBuilder';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';
import { logger } from '@/utils/logger';

import { battleFailureToast, type IBattleToast } from './openCampaignConflict';

interface UsePreBattleSkirmishOptions {
  encounter: IEncounter | undefined;
  router: NextRouter;
  setInteractiveSession: (session: InteractiveSession) => void;
  showToast: (toast: IBattleToast) => void;
  /**
   * Debug `?seed=N` override parsed by the pre-battle page (design D5).
   * When present it replaces `Date.now()` as the skirmish engine's dice
   * seed; absent/invalid values fall back to `Date.now()`. Either way the
   * recorded seed is the uint32 `SeededRandom` uses.
   */
  seedOverride?: number;
}

interface UsePreBattleSkirmishResult {
  playerUnits: readonly ISkirmishUnitSelection[];
  opponentUnits: readonly ISkirmishUnitSelection[];
  isLaunching: boolean;
  addPlayerUnit: (selection: ISkirmishUnitSelection) => void;
  removePlayerUnit: (unitId: string) => void;
  assignPlayerPilot: (unitId: string, pilot: IPilot | null) => void;
  addOpponentUnit: (selection: ISkirmishUnitSelection) => void;
  removeOpponentUnit: (unitId: string) => void;
  assignOpponentPilot: (unitId: string, pilot: IPilot | null) => void;
  launchSkirmish: (config: ISkirmishLaunchConfig) => Promise<void>;
}

type SkirmishSide = 'player' | 'opponent';

function stripPilotFromSelections(
  list: readonly ISkirmishUnitSelection[],
  pilot: IPilot | null,
): readonly ISkirmishUnitSelection[] {
  if (!pilot) return list;
  return list.map((unit) =>
    unit.pilot?.pilotId === pilot.id ? { ...unit, pilot: null } : unit,
  );
}

function matchesSkirmishUnitId(left: string, right: string): boolean {
  return left === right || sameNormalizedUnitIdentity(left, right);
}

function applyPilotToSelection(
  list: readonly ISkirmishUnitSelection[],
  unitId: string,
  pilot: IPilot | null,
): readonly ISkirmishUnitSelection[] {
  return list.map((unit) =>
    matchesSkirmishUnitId(unit.unitId, unitId)
      ? {
          ...unit,
          pilot: pilot
            ? {
                pilotId: pilot.id,
                callsign: pilot.callsign ?? pilot.name,
                gunnery: pilot.skills.gunnery,
                piloting: pilot.skills.piloting,
                rpgToughness: pilot.rpgToughness,
                ...projectAssignedPilotAbilities(pilot),
              }
            : null,
        }
      : unit,
  );
}

function updatePilotAssignment(
  list: readonly ISkirmishUnitSelection[],
  targetSide: SkirmishSide,
  currentSide: SkirmishSide,
  unitId: string,
  pilot: IPilot | null,
): readonly ISkirmishUnitSelection[] {
  const stripped = stripPilotFromSelections(list, pilot);
  return targetSide === currentSide
    ? applyPilotToSelection(stripped, unitId, pilot)
    : stripped;
}

function addUniqueSkirmishUnit(
  units: readonly ISkirmishUnitSelection[],
  selection: ISkirmishUnitSelection,
): readonly ISkirmishUnitSelection[] {
  if (units.length >= 2) return units;
  if (
    units.some((unit) => matchesSkirmishUnitId(unit.unitId, selection.unitId))
  )
    return units;
  return [...units, selection];
}

function ensureEncounterCanLaunch(
  encounter: IEncounter | undefined,
): string | null {
  if (!encounter) return 'Encounter not loaded';
  if (encounter.status === EncounterStatus.Completed) {
    return 'Encounter is already completed';
  }
  return null;
}

async function adaptSelection(
  selection: ISkirmishUnitSelection,
  side: GameSide,
): Promise<IAdaptedUnit | null> {
  const pilot = selection.pilot;
  return adaptUnit(selection.unitId, {
    side,
    gunnery: pilot?.gunnery ?? 4,
    piloting: pilot?.piloting ?? 5,
  });
}

function requireAllAdaptedUnits(
  adaptedUnits: readonly (IAdaptedUnit | null)[],
  expectedCount: number,
): IAdaptedUnit[] {
  const units = adaptedUnits.filter(
    (unit): unit is IAdaptedUnit => unit !== null,
  );
  if (units.length !== expectedCount) {
    throw new Error(
      'Failed to adapt one or more picked units - check the unit catalog',
    );
  }
  return units;
}

function buildGameUnits(
  session: ReturnType<typeof buildFromSkirmishConfig>,
): IGameUnit[] {
  const units = session.units.map((unit) => ({
    id: unit.id,
    name: unit.name,
    side: unit.side,
    unitRef: unit.unitRef,
    pilotRef: unit.pilotRef,
    gunnery: unit.gunnery,
    piloting: unit.piloting,
    pilotToughness: unit.pilotToughness,
    ...projectSkirmishPilotAbilities(unit, session.config.optionalRules),
  }));
  return withForceLeaders(units);
}

/** The battle a launch opens. Saves and publishes nothing. */
export async function createInteractiveSkirmishSession(
  config: ISkirmishLaunchConfig,
  encounter: IEncounter,
  seedOverride?: number,
): Promise<InteractiveSession> {
  assertUsableBoard(encounter.mapConfig);
  // One set of launch inputs: the scaffold and the real session must
  // record the same seed, terrain, flags and victory conditions.
  const { turnLimit, victoryConditions, environmentalConditions } =
    buildGameConfigFromEncounter(encounter);
  const launchConfig: ISkirmishLaunchConfig = {
    ...config,
    turnLimit: config.turnLimit ?? (turnLimit || undefined),
    ...(victoryConditions.length > 0 ? { victoryConditions } : {}),
    optionalRules: config.optionalRules ?? encounter.optionalRules,
  };
  const hidden = soloHiddenOpening(
    encounter.mapConfig.hiddenInformation,
    launchConfig.mapRadius,
  );
  const grid = createEncounterGrid({
    ...sizeOfMap({
      radius: launchConfig.mapRadius,
      board: encounter.mapConfig.board,
    }),
    terrain: launchConfig.terrainPreset,
    mapNumber: encounter.mapConfig.mapNumber,
    board: encounter.mapConfig.board,
    mission: recordedMission(launchConfig.victoryConditions),
    deployRow: hidden?.deployRow,
  });
  const seed = resolveSkirmishLaunchSeed(seedOverride);
  const session = buildFromSkirmishConfig(launchConfig, {
    seed,
    grid,
    hidden,
  });
  const [playerAdapted, opponentAdapted] = await Promise.all([
    Promise.all(
      config.player.units.map((unit) => adaptSelection(unit, GameSide.Player)),
    ),
    Promise.all(
      config.opponent.units.map((unit) =>
        adaptSelection(unit, GameSide.Opponent),
      ),
    ),
  ]);

  const adaptedUnits = requireAllAdaptedUnits(
    [...playerAdapted, ...opponentAdapted],
    session.units.length,
  ).map((unit, index) => ({ ...unit, id: session.units[index].id }));

  const engine = createLiveBattleEngine({
    seed,
    mapRadius: session.config.mapRadius,
    turnLimit: session.config.turnLimit,
    victoryConditions: session.config.victoryConditions,
    optionalRules: session.config.optionalRules,
    minefields: launchConfig.minefields,
    minefieldSetting: encounter.mapConfig.minefields,
    hidden,
    preferOpenStarts: isGeneratedBoard(encounter.mapConfig),
    environmentalConditions,
    grid,
  });
  return engine.createInteractiveSession(
    adaptedUnits.slice(0, config.player.units.length),
    adaptedUnits.slice(config.player.units.length),
    buildGameUnits(session),
    { encounterId: encounter.id },
  );
}

export function usePreBattleSkirmish({
  encounter,
  router,
  setInteractiveSession,
  showToast,
  seedOverride,
}: UsePreBattleSkirmishOptions): UsePreBattleSkirmishResult {
  const [playerUnits, setPlayerUnits] = useState<
    readonly ISkirmishUnitSelection[]
  >([]);
  const [opponentUnits, setOpponentUnits] = useState<
    readonly ISkirmishUnitSelection[]
  >([]);
  const [isLaunching, setIsLaunching] = useState(false);
  const launchInFlightRef = useRef(false);
  const untilLeft = useLeaveSignal(encounter?.id);

  const assignPilotMoving = useCallback(
    (targetSide: SkirmishSide, unitId: string, pilot: IPilot | null) => {
      setPlayerUnits((prev) =>
        updatePilotAssignment(prev, targetSide, 'player', unitId, pilot),
      );
      setOpponentUnits((prev) =>
        updatePilotAssignment(prev, targetSide, 'opponent', unitId, pilot),
      );
    },
    [],
  );

  const removePlayerUnit = useCallback((unitId: string) => {
    setPlayerUnits((prev) =>
      prev.filter((unit) => !matchesSkirmishUnitId(unit.unitId, unitId)),
    );
  }, []);

  const removeOpponentUnit = useCallback((unitId: string) => {
    setOpponentUnits((prev) =>
      prev.filter((unit) => !matchesSkirmishUnitId(unit.unitId, unitId)),
    );
  }, []);

  const addPlayerUnit = useCallback((selection: ISkirmishUnitSelection) => {
    setPlayerUnits((prev) => addUniqueSkirmishUnit(prev, selection));
  }, []);

  const addOpponentUnit = useCallback((selection: ISkirmishUnitSelection) => {
    setOpponentUnits((prev) => addUniqueSkirmishUnit(prev, selection));
  }, []);

  const assignPlayerPilot = useCallback(
    (unitId: string, pilot: IPilot | null) => {
      assignPilotMoving('player', unitId, pilot);
    },
    [assignPilotMoving],
  );

  const assignOpponentPilot = useCallback(
    (unitId: string, pilot: IPilot | null) => {
      assignPilotMoving('opponent', unitId, pilot);
    },
    [assignPilotMoving],
  );

  const launchSkirmish = useCallback(
    async (config: ISkirmishLaunchConfig) => {
      if (launchInFlightRef.current) return;
      const launchError = ensureEncounterCanLaunch(encounter);
      if (launchError || !encounter) {
        showToast({
          message: launchError ?? 'Encounter not loaded',
          variant: 'error',
        });
        return;
      }

      launchInFlightRef.current = true;
      setIsLaunching(true);
      const left = untilLeft();
      try {
        const interactiveSession = await createInteractiveSkirmishSession(
          config,
          encounter,
          seedOverride,
        );
        if (left.aborted) return;
        const liveSession = interactiveSession.getSession();
        const noStart = noStartReason(
          liveSession.events[0]!.payload as IGameCreatedPayload,
        );
        if (noStart) throw new Error(noStart);

        await persistInteractiveLaunchRecoveryLog(liveSession);
        await linkEncounterSession(liveSession, { restart: true });
        // It is stored; the player has gone on to another page or battle.
        if (left.aborted) return;
        setInteractiveSession(interactiveSession);
        logger.info('Skirmish session launched', {
          sessionId: liveSession.id,
          encounterId: encounter.id,
        });
        showToast({ message: 'Launching skirmish...', variant: 'success' });

        const navigated = await router.push(
          `/gameplay/games/${liveSession.id}`,
        );
        if (navigated === false) throw new Error('Failed to launch skirmish');
      } catch (err) {
        logger.error('Skirmish launch failed:', err);
        if (left.aborted) return;
        showToast(battleFailureToast(err, 'Failed to launch skirmish', router));
      } finally {
        launchInFlightRef.current = false;
        setIsLaunching(false);
      }
    },
    [
      encounter,
      router,
      setInteractiveSession,
      showToast,
      seedOverride,
      untilLeft,
    ],
  );

  return {
    playerUnits,
    opponentUnits,
    isLaunching,
    addPlayerUnit,
    removePlayerUnit,
    assignPlayerPilot,
    addOpponentUnit,
    removeOpponentUnit,
    assignOpponentPilot,
    launchSkirmish,
  };
}
