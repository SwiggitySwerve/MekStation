import {
  GameEventType,
  GamePhase,
  type IAttackInvalidPayload,
  type IGameEvent,
  type IGameState,
  RangeBracket,
} from '@/types/gameplay';
import { canFireInSameHex } from '@/utils/gameplay/infantry/ranged';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';

import type { IAIPlayer } from '../../ai/IAIPlayer';
import type { IWeapon } from '../../ai/types';
import type { getSelectedFiringMode } from './weaponAttackFiringModes';

import {
  applyDestroyedArtemisFcsToWeapons,
  type toAIUnitState,
} from '../SimulationRunnerSupport';
import { createGameEvent } from './utils';

export {
  selectPrimaryWeaponAttackTargetId,
  buildSecondaryTargetState,
} from '@/utils/gameplay/attackTargets';

export function isInactiveWeaponPhaseUnit(
  unit: IGameState['units'][string] | undefined,
): boolean {
  return (
    !unit || unit.clearingJams === true || !getUnitOperability(unit).canAct
  );
}

export function isUnavailableWeaponAttackTarget(
  unit: IGameState['units'][string] | undefined,
): boolean {
  return !unit || !getUnitOperability(unit).onField;
}

export function weaponAttackRangeInvalidReason(
  distance: number,
  rangeBracket: RangeBracket,
  attacker: IGameState['units'][string],
  weapon: IWeapon,
): 'SameHex' | 'OutOfRange' | null {
  if (distance === 0 && !canFireInSameHex(attacker, weapon)) return 'SameHex';
  if (rangeBracket === RangeBracket.OutOfRange) return 'OutOfRange';
  return null;
}

export function hasDeclaredWeaponAttackEvent(
  attackEvent: ReturnType<IAIPlayer['playAttackPhase']>,
): attackEvent is NonNullable<ReturnType<IAIPlayer['playAttackPhase']>> {
  return attackEvent !== null && attackEvent.payload.weapons.length > 0;
}

export function weaponPhaseEnemyUnits(options: {
  readonly state: IGameState;
  readonly attacker: IGameState['units'][string];
  readonly allAIUnits: ReturnType<typeof toAIUnitState>[];
}): ReturnType<typeof toAIUnitState>[] {
  const { allAIUnits, attacker, state } = options;
  return allAIUnits.filter((aiEnemy) => {
    const enemy = state.units[aiEnemy.unitId];
    return (
      enemy !== undefined &&
      !isUnavailableWeaponAttackTarget(enemy) &&
      enemy.side !== attacker.side
    );
  });
}

export function buildWeaponLookup(
  unit: IGameState['units'][string],
  hydratedWeapons: readonly IWeapon[] | undefined,
): Map<string, IWeapon> {
  const weaponLookup = new Map<string, IWeapon>();
  if (!hydratedWeapons) return weaponLookup;

  const effectiveHydratedWeapons = applyDestroyedArtemisFcsToWeapons(
    unit,
    hydratedWeapons,
  );
  for (const weapon of effectiveHydratedWeapons) {
    if (!weaponLookup.has(weapon.id)) {
      weaponLookup.set(weapon.id, weapon);
    }
  }
  return weaponLookup;
}

export function appendWeaponAttackInvalidEvent(options: {
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly turn: number;
  readonly attackerId: string;
  readonly targetId: string;
  readonly weaponId: string;
  readonly reason: IAttackInvalidPayload['reason'];
  readonly details?: string;
}): void {
  const {
    attackerId,
    details,
    events,
    gameId,
    reason,
    targetId,
    turn,
    weaponId,
  } = options;
  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.AttackInvalid,
      turn,
      GamePhase.WeaponAttack,
      {
        attackerId,
        targetId,
        weaponId,
        reason,
        ...(details !== undefined ? { details } : {}),
      },
      attackerId,
    ),
  );
}

export function declaredAttackPayloadMaps(options: {
  readonly weaponId: string;
  readonly selectedModeId: string | undefined;
  readonly selectedMode: ReturnType<typeof getSelectedFiringMode>;
  readonly selectedAMSWeaponId: string | undefined;
}): {
  readonly declaredWeaponModes?: Record<string, string>;
  readonly declaredSelectedAMSWeaponIds?: Record<string, string>;
} {
  const { selectedAMSWeaponId, selectedMode, selectedModeId, weaponId } =
    options;
  return {
    ...(selectedModeId &&
    (selectedMode !== undefined || selectedModeId === 'Heat')
      ? { declaredWeaponModes: { [weaponId]: selectedModeId } }
      : {}),
    ...(selectedAMSWeaponId !== undefined
      ? { declaredSelectedAMSWeaponIds: { [weaponId]: selectedAMSWeaponId } }
      : {}),
  };
}
