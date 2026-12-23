/** @spec openspec/specs/encounter-system/spec.md */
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
import { createGridFromTerrainPreset } from '@/engine/GameEngine.helpers';
import { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
import { linkEncounterSession } from '@/services/encounter/encounterLifecycleClient';
import { buildGameConfigFromEncounter } from '@/services/encounter/encounterToGameSession';
import { EncounterStatus, type IEncounter } from '@/types/encounter';
import { GameSide, type IGameUnit } from '@/types/gameplay';
import { vehicleBattleRefusal } from '@/types/unit/CombatUnitFamily';
import { parseUnitReference } from '@/types/unit/UnitIndex';
import { sameNormalizedUnitIdentity } from '@/types/unit/UnitReference';
import { projectAssignedPilotAbilities } from '@/utils/gameplay/pilotAbilityProjection';
import {
  buildFromSkirmishConfig,
  resolveSkirmishLaunchSeed,
} from '@/utils/gameplay/preBattleSessionBuilder';
import { logger } from '@/utils/logger';

interface UsePreBattleSkirmishOptions {
  encounter: IEncounter | undefined;
  router: NextRouter;
  setInteractiveSession: (session: InteractiveSession) => void;
  showToast: (toast: { message: string; variant: 'success' | 'error' }) => void;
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
  return session.units.map((unit) => ({
    id: unit.id,
    name: unit.name,
    side: unit.side,
    unitRef: unit.unitRef,
    pilotRef: unit.pilotRef,
    gunnery: unit.gunnery,
    piloting: unit.piloting,
    pilotToughness: unit.pilotToughness,
    ...(unit.abilities !== undefined ? { abilities: unit.abilities } : {}),
    ...(unit.designatedWeaponType !== undefined
      ? { designatedWeaponType: unit.designatedWeaponType }
      : {}),
    ...(unit.designatedWeaponCategory !== undefined
      ? { designatedWeaponCategory: unit.designatedWeaponCategory }
      : {}),
    ...(unit.designatedTargetId !== undefined
      ? { designatedTargetId: unit.designatedTargetId }
      : {}),
    ...(unit.designatedRangeBracket !== undefined
      ? { designatedRangeBracket: unit.designatedRangeBracket }
      : {}),
    ...(unit.designatedEnvironment !== undefined
      ? { designatedEnvironment: unit.designatedEnvironment }
      : {}),
  }));
}

async function createInteractiveSkirmishSession(
  config: ISkirmishLaunchConfig,
  encounter: IEncounter,
  seedOverride?: number,
): Promise<InteractiveSession> {
  // One set of launch inputs: the scaffold and the real session must
  // record the same seed, terrain, flags and victory conditions.
  const { turnLimit, victoryConditions } =
    buildGameConfigFromEncounter(encounter);
  const launchConfig: ISkirmishLaunchConfig = {
    ...config,
    turnLimit: config.turnLimit ?? (turnLimit || undefined),
    ...(victoryConditions.length > 0 ? { victoryConditions } : {}),
    optionalRules: config.optionalRules ?? encounter.optionalRules,
  };
  const grid = createGridFromTerrainPreset(
    launchConfig.mapRadius,
    launchConfig.terrainPreset,
  );
  const seed = resolveSkirmishLaunchSeed(seedOverride);
  const session = buildFromSkirmishConfig(launchConfig, { seed, grid });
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

  // The catalog list does not say how many armor sides a vehicle has, so a
  // picked vehicle is read and taken out again when no battle can use it.
  const refuseUnfitVehicle = useCallback(
    async (
      { unitId, designation }: ISkirmishUnitSelection,
      remove: (unitId: string) => void,
    ) => {
      if (parseUnitReference(unitId).family !== 'vehicles') return;
      try {
        const adapted = await adaptUnit(unitId);
        const refusal = vehicleBattleRefusal(
          designation,
          adapted?.vehicleInit?.armor,
        );
        if (!refusal) return;
        remove(unitId);
        showToast({ message: refusal, variant: 'error' });
      } catch (error) {
        // Launching reads the unit again and reports what is wrong with it.
        logger.warn('Picked vehicle could not be read:', error);
      }
    },
    [showToast],
  );

  const addPlayerUnit = useCallback(
    (selection: ISkirmishUnitSelection) => {
      setPlayerUnits((prev) => addUniqueSkirmishUnit(prev, selection));
      void refuseUnfitVehicle(selection, removePlayerUnit);
    },
    [refuseUnfitVehicle, removePlayerUnit],
  );

  const addOpponentUnit = useCallback(
    (selection: ISkirmishUnitSelection) => {
      setOpponentUnits((prev) => addUniqueSkirmishUnit(prev, selection));
      void refuseUnfitVehicle(selection, removeOpponentUnit);
    },
    [refuseUnfitVehicle, removeOpponentUnit],
  );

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
      try {
        const interactiveSession = await createInteractiveSkirmishSession(
          config,
          encounter,
          seedOverride,
        );
        const liveSession = interactiveSession.getSession();

        await persistInteractiveLaunchRecoveryLog(liveSession);
        await linkEncounterSession(liveSession, { restart: true });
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
        showToast({
          message:
            err instanceof Error ? err.message : 'Failed to launch skirmish',
          variant: 'error',
        });
      } finally {
        launchInFlightRef.current = false;
        setIsLaunching(false);
      }
    },
    [encounter, router, setInteractiveSession, showToast, seedOverride],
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
