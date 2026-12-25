import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { getAmmoExplosionTN } from '@/constants/heat';
import {
  GamePhase,
  type IAmmoSlotState,
  type IGameEvent,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';
import { techOfficerHeatModifier } from '@/utils/gameplay/crewSeats';
import { entryAt } from '@/utils/indexed';

import type { IWeapon } from '../../ai/types';

import { appendUnitDestroyedEvent } from './utils';
import { applyExplosion } from './weaponAttackAmmoExplosions';
import { damagePerRoundForBin } from './weaponAttackHelpers';

interface IApplyHeatInducedAmmoExplosionsOptions {
  readonly currentState: IGameState;
  readonly unit: IUnitGameState;
  readonly unitId: string;
  readonly heat: number;
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly d6Roller: D6Roller;
  readonly unitWeapons?: readonly IWeapon[];
  readonly targetNumberModifier?: number;
  readonly maxTechHeatScale?: boolean;
  readonly manifestsByUnit?: Map<string, CriticalSlotManifest>;
  readonly optionalRules?: readonly string[];
}

function explosionDamageForBin(
  bin: IAmmoSlotState,
  unitWeapons: readonly IWeapon[] | undefined,
): number {
  return bin.remainingRounds * damagePerRoundForBin(bin, unitWeapons);
}

function selectHeatExplosionBin(
  loadedBins: readonly IAmmoSlotState[],
  unitWeapons: readonly IWeapon[] | undefined,
): IAmmoSlotState {
  return loadedBins.reduce((best, candidate) => {
    const bestDamagePerRound = damagePerRoundForBin(best, unitWeapons);
    const candidateDamagePerRound = damagePerRoundForBin(
      candidate,
      unitWeapons,
    );
    if (candidateDamagePerRound > bestDamagePerRound) {
      return candidate;
    }
    if (
      candidateDamagePerRound === bestDamagePerRound &&
      explosionDamageForBin(candidate, unitWeapons) >
        explosionDamageForBin(best, unitWeapons)
    ) {
      return candidate;
    }
    return best;
  });
}

export function applyHeatInducedAmmoExplosions(
  options: IApplyHeatInducedAmmoExplosionsOptions,
): IGameState {
  const {
    d6Roller,
    events,
    gameId,
    heat,
    maxTechHeatScale = false,
    targetNumberModifier = 0,
    unit,
    unitId,
    unitWeapons,
  } = options;
  let currentState = {
    ...options.currentState,
    units: {
      ...options.currentState.units,
      [unitId]: unit,
    },
  };

  if (unit.destroyed) {
    return currentState;
  }

  const loadedBins = Object.values(unit.ammoState ?? {}).filter(
    (bin) => bin.remainingRounds > 0 && bin.isExplosive,
  );
  if (loadedBins.length === 0) {
    return currentState;
  }

  const ammoTN = getAmmoExplosionTN(
    heat,
    targetNumberModifier + techOfficerHeatModifier(unit),
    maxTechHeatScale,
  );
  if (ammoTN <= 0) {
    return currentState;
  }

  const ammoRoll = d6Roller() + d6Roller();
  const triggered = ammoRoll < ammoTN;

  if (triggered) {
    const bin = selectHeatExplosionBin(loadedBins, unitWeapons);
    const explosionDamage = explosionDamageForBin(bin, unitWeapons);
    currentState = applyExplosion(
      {
        events,
        gameId,
        targetId: unitId,
        unitId,
        d6Roller,
        weaponsByUnit: unitWeapons && new Map([[unitId, unitWeapons]]),
        manifestsByUnit: options.manifestsByUnit,
        optionalRules: options.optionalRules,
        phase: GamePhase.Heat,
      },
      currentState,
      {
        location: bin.location,
        damage: explosionDamage,
        binId: bin.binId,
        weaponType: bin.weaponType,
        roundsDestroyed: bin.remainingRounds,
        updatedAmmoState: {
          ...unit.ammoState,
          [bin.binId]: { ...bin, remainingRounds: 0 },
        },
      },
      'HeatInduced',
    );

    const finalUnit = entryAt(currentState.units, unitId);
    if (finalUnit.destroyed) {
      appendUnitDestroyedEvent({
        events,
        gameId,
        turn: currentState.turn,
        phase: GamePhase.Heat,
        unitId,
        cause: finalUnit.destructionCause ?? 'ammo_explosion',
      });
    }
  }

  return currentState;
}
