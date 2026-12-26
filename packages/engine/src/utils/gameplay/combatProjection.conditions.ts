import type {
  IAttackDeclaredPayload,
  IEnvironmentalConditions,
  IGameSession,
  IGameState,
  IHexCoordinate,
  IHexGrid,
  IToHitModifierDetail,
  IWeaponAttack,
  IWeaponStatus,
} from '@/types/gameplay';

import type { IC3NetworkUnit, IC3TargetingOptions } from './c3Network';

import { isEnergyWeapon } from './ammoTracking';
import {
  resolveCombatLineOfSightContext,
  type ICombatLineOfSightContext,
} from './combatProjection.los';
import { usesCoreC3UnderEcm } from './coreRules';
import { calculateEnvironmentalModifiers } from './environmentalModifiers';
import { calculateOccupiedLOS } from './lineOfSight.occupied';
import { hasPlaytest3Rule } from './optionalRuleKeys';
import { isLit } from './searchlights';
import { recordedSessionGrid } from './sessionTerrain';
import { unitAbilityIds } from './spaModifiers/canonicalize';
import {
  isDirectFireBallisticWeapon,
  isMissileWeapon,
} from './specialWeaponMechanics';
import { rangedTargetNumber } from './toHit/aggregation';
import { weaponTypeText } from './weaponTypeText';

/**
 * Derive ranged environmental to-hit modifiers (light, precipitation, fog,
 * energy blowing sand, missile wind, Environmental Specialist SPA) through the
 * single direct owner (`calculateEnvironmentalModifiers`).
 *
 * Pinned MegaMek 48fcb2f64:
 * - `ComputeEnvironmentalToHitMods.java:61-148`
 * - `AbstractAttackAction.java:125`
 */
export function buildEnvironmentalAttackModifiers({
  environmentalConditions,
  weapon,
  attackerUnit,
  targetUnit,
}: {
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly weapon?: Pick<IWeaponStatus, 'id' | 'name'>;
  readonly attackerUnit: Pick<
    IGameState['units'][string],
    | 'abilities'
    | 'pilotSpas'
    | 'designatedEnvironment'
    | 'neuralInterfaceActive'
  >;
  readonly targetUnit: Pick<
    IGameState['units'][string],
    'heat' | 'isIlluminated' | 'searchlight'
  >;
}): readonly IToHitModifierDetail[] {
  if (!environmentalConditions) return [];

  return calculateEnvironmentalModifiers(environmentalConditions, {
    isEnergyWeapon: weapon ? isEnergyWeapon(weapon.name) : false,
    isMissileWeapon: weapon
      ? isMissileWeapon(weaponTypeText(weapon.id, weapon.name))
      : false,
    isBallisticWeapon: weapon
      ? isDirectFireBallisticWeapon(weaponTypeText(weapon.id, weapon.name))
      : false,
    targetHeat: targetUnit.heat,
    pilotAbilities: unitAbilityIds(attackerUnit),
    designatedEnvironment: attackerUnit.designatedEnvironment,
    targetIlluminated: isLit(targetUnit),
    neuralInterfaceActive: attackerUnit.neuralInterfaceActive,
  });
}

/**
 * Derive optional C3 spotter-LOS targeting options when `PLAYTEST_3` is enabled.
 *
 * Pinned MegaMek 48fcb2f64:
 * - `ComputeC3Spotter.java:99,113-118`
 * - `TWRulesC3.java:91` (default TW: spotter LOS not required)
 * - `CoreRulesC3.java:101` (Playtest 3 / Core Rules: spotter LOS required)
 */
export function buildC3TargetingOptions({
  grid,
  session,
  combatState,
  optionalRules,
  targetPosition,
  targetId,
  losContext,
}: {
  readonly grid?: IHexGrid;
  /** Raw declarations may have only the board recorded in the event log. */
  readonly session?: IGameSession;
  readonly combatState?: Pick<IGameState, 'units'> | null;
  readonly optionalRules?: readonly string[];
  readonly targetPosition: IHexCoordinate;
  readonly targetId?: string;
  readonly losContext?: ICombatLineOfSightContext;
}): IC3TargetingOptions | undefined {
  const endpoints = combatState
    ? { units: combatState.units, targetId }
    : undefined;
  // MegaMek 48fcb2f64, TWRulesC3.java:91 and CoreRulesC3.java:101.
  const sightNeeded = hasPlaytest3Rule(optionalRules);
  if (!sightNeeded && !usesCoreC3UnderEcm(optionalRules)) {
    return endpoints;
  }

  const board = grid ?? (session && recordedSessionGrid(session));
  const resolvedLosContext =
    losContext ??
    (board
      ? resolveCombatLineOfSightContext({
          grid: board,
          combatState,
          optionalRules,
        })
      : undefined);
  return {
    ...endpoints,
    requireSpotterTargetLineOfSight: sightNeeded,
    spotterHasTargetLineOfSight: (spotter: IC3NetworkUnit) =>
      resolvedLosContext
        ? calculateOccupiedLOS(
            resolvedLosContext,
            spotter.position,
            targetPosition,
            spotter.entityId,
            targetId,
            combatState?.units,
          ).hasLOS
        : false,
  };
}

/**
 * Fallback environmental enrichment for no-grid interactive declarations when
 * `projectCommittedAttack` returns `undefined`. Returns `undefined`
 * when no weapon receives an environmental modifier (preserving default
 * payloads unchanged). When any weapon receives an environmental modifier,
 * every weapon entry stamps its own explicit `toHitNumber` and `modifiers` so
 * unaffected weapons do not inherit another weapon's energy/missile penalty.
 */
export function applyEnvironmentalConditionsToAttackDeclaredPayload({
  payload,
  weaponAttacks,
  environmentalConditions,
  attackerUnit,
  targetUnit,
}: {
  readonly payload: IAttackDeclaredPayload;
  readonly weaponAttacks: readonly IWeaponAttack[];
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly attackerUnit?: IGameState['units'][string];
  readonly targetUnit?: IGameState['units'][string];
}): IAttackDeclaredPayload | undefined {
  if (!environmentalConditions || !attackerUnit || !targetUnit) {
    return undefined;
  }

  const attacksByWeaponId = new Map(
    weaponAttacks.map((weapon) => [weapon.weaponId, weapon]),
  );
  let anyEnvironmentalModifier = false;
  const updatedWeaponAttacks = (payload.weaponAttacks ?? []).map((attack) => {
    const source = attacksByWeaponId.get(attack.weaponId);
    const envMods = buildEnvironmentalAttackModifiers({
      environmentalConditions,
      weapon: {
        id: source?.weaponId ?? attack.weaponId,
        name: source?.weaponName ?? attack.weaponName,
      },
      attackerUnit,
      targetUnit,
    });
    const baseModifiers = attack.modifiers ?? payload.modifiers;
    const baseToHit = attack.toHitNumber ?? payload.toHitNumber;
    if (envMods.length === 0) {
      return {
        ...attack,
        toHitNumber: baseToHit,
        modifiers: baseModifiers,
      };
    }
    anyEnvironmentalModifier = true;
    const modifiers = [
      ...baseModifiers,
      ...envMods.map((mod) => ({
        name: mod.name,
        value: mod.value,
        source: mod.source,
        description: mod.description,
      })),
    ];
    return {
      ...attack,
      toHitNumber: rangedTargetNumber(modifiers),
      modifiers,
    };
  });
  if (!anyEnvironmentalModifier) return undefined;

  const primary = updatedWeaponAttacks[0];
  return {
    ...payload,
    toHitNumber: primary?.toHitNumber ?? payload.toHitNumber,
    modifiers: primary?.modifiers ?? payload.modifiers,
    weaponAttacks: updatedWeaponAttacks,
  };
}
