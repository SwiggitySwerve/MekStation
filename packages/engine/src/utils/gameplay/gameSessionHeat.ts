import { GamePhase, type IGameSession } from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import type { DiceRoller } from './diceTypes';
import type {
  HeatCriticalContext,
  IResolveHeatPhaseOptions,
} from './gameSessionHeat.types';

import { analyzeTurnAttackLifecycle } from './attackResolutionLifecycle';
import {
  buildDefaultCriticalSlotManifest,
  type CriticalSlotManifest,
} from './criticalHitResolution';
import { checkBlueShield, checkRadicalHeatSinks } from './equipmentSwitch';
import { resolveHeatForUnit } from './gameSessionHeat.effects';
import {
  createD6RollerFromDiceRoller,
  createLocationIndexRollerFromD6,
  hasMaxTechHeatScaleRule,
} from './gameSessionHeat.helpers';
import { roll2d6 as rollDice } from './hitLocation';
import { getHotDogHeatTargetNumberModifier } from './spaModifiers';

export type { IResolveHeatPhaseOptions } from './gameSessionHeat.types';

export function resolveHeatPhase(
  session: IGameSession,
  diceRoller: DiceRoller = rollDice,
  options?: IResolveHeatPhaseOptions,
): IGameSession {
  if (session.currentState.phase !== GamePhase.Heat) {
    throw new Error('Not in heat phase');
  }

  const { turn } = session.currentState;
  let currentSession = session;
  const maxTechHeatScale =
    options?.maxTechHeatScale ??
    hasMaxTechHeatScaleRule(session.config.optionalRules);
  const getOrSeedCriticalManifest = (unitId: string): CriticalSlotManifest => {
    const existing = options?.criticalManifestsByUnit?.get(unitId);
    if (existing) return existing;
    // What the unit carries now, destroyed slots included
    // (HeatResolver.java:937-960).
    const seeded =
      currentSession.currentState.units[unitId]?.criticalSlotManifest ??
      buildDefaultCriticalSlotManifest();
    options?.criticalManifestsByUnit?.set(unitId, seeded);
    return seeded;
  };
  const heatCriticalD6Roller = createD6RollerFromDiceRoller(diceRoller);
  const heatCriticalContext: HeatCriticalContext = {
    enabled: maxTechHeatScale,
    getOrSeedCriticalManifest,
    heatCriticalD6Roller,
    maxTechCriticalLocationRoller:
      options?.maxTechCriticalLocationRoller ??
      createLocationIndexRollerFromD6(heatCriticalD6Roller),
  };

  const turnEvents = session.events.filter((event) => event.turn === turn);
  const turnLifecycle = analyzeTurnAttackLifecycle(turnEvents, turn);
  const unitIds = Object.keys(session.currentState.units);

  for (const unitId of unitIds) {
    const unitState = entryAt(currentSession.currentState.units, unitId);
    const unit = currentSession.units.find((entry) => entry.id === unitId);
    if (!unit || unitState.destroyed || unitState.hasEjected) {
      continue;
    }

    // Rolled before the heat is sunk; a failure still cools this turn, from
    // the state read above (HeatResolver.java:164-231).
    currentSession = checkRadicalHeatSinks(currentSession, unitId, diceRoller);
    currentSession = resolveHeatForUnit(
      currentSession,
      {
        unitId,
        unit,
        unitState,
        turn,
        turnLifecycle,
        hotDogTargetNumberModifier: getHotDogHeatTargetNumberModifier(
          unitState.abilities ?? unit.abilities ?? [],
        ),
        diceRoller,
        options,
      },
      turnEvents,
      heatCriticalContext,
    );
    currentSession = checkBlueShield(currentSession, unitId, diceRoller);
  }

  return currentSession;
}
