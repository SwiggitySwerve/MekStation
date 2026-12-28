/**
 * Aimed shots at a 'Mech, vehicle or VTOL (Total Warfare p. 143, MegaMek
 * 48fcb2f64a1b). A player aims at one location of an immobile target, or of
 * any target with a targeting computer. One owner for a player's battle, the
 * simulator, the computer player and the previews. `hitLocation.ts` and
 * `vehicleHitLocation.ts` roll where it lands (Mek.java:2787-2795,
 * Tank.java:1367, VTOL.java:223).
 */
import type {
  IAttackerState,
  IToHitModifierDetail,
  IUnitGameState,
} from '@/types/gameplay';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { hasRepresentedActiveEI } from '@/lib/spa/neuralInterface';
import {
  MEK_AIMED_LOCATIONS,
  VEHICLE_AIMED_LOCATIONS,
  type AimedLocation,
} from '@/types/gameplay/CombatLocationTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import { shotsOfMode } from './autocannonModes';
import { clusterRackSize } from './clusterWeapons/missileRack';
import { isRepresentedTargetImmobile } from './combatImmobility';
import { calculateFiringArc, firingArcToString } from './firingArc';
import { hasSPA, unitAbilityIds } from './spaModifiers/canonicalize';
import { targetingComputerAidsShot } from './toHit/equipmentModifiers';
import { hasAvailableTurret, hasTwoTurrets } from './vehicleFiringArc';
import { sideFacingAway } from './vehicleHitLocation';
import { vehicleSixSideClass, vehicleSixSideFacing } from './vehicleSixSides';
import { weaponTypeText } from './weaponTypeText';

interface IAimedWeapon {
  readonly id: string;
  readonly name: string;
  readonly mode?: WeaponFireMode | string;
}

/** Weapons with one missile, pod or shell that no one aims at a location. */
const NEVER_AIMED =
  /narc|thunderbolt|tbolt|mortar|arrow|long tom|sniper|thumper|artillery|anti-?missile|(?<![a-z])ams(?![a-z])|(?<![a-z])tag(?![a-z])/i;

/** Triple-Core Processor with VDNI works like a targeting computer here. */
export function processorAims(
  abilities: readonly string[],
  neuralInterfaceActive: boolean | undefined,
): boolean {
  return (
    neuralInterfaceActive !== false &&
    hasSPA(abilities, 'triple_core_processor') &&
    (hasSPA(abilities, 'vdni') || hasSPA(abilities, 'bvdni'))
  );
}

/** One shot with one projectile, of a weapon that may be aimed
 * (Compute.java:7352-7407). */
function singleAimedProjectile({ id, name, mode }: IAimedWeapon): boolean {
  return (
    shotsOfMode(mode) === 1 &&
    mode !== 'Cluster' &&
    clusterRackSize(id, name) === undefined &&
    !NEVER_AIMED.test(weaponTypeText(id, name))
  );
}

/** Direct fire that is neither pulse nor a Hyper-Assault Gauss rifle
 * (Compute.java:7408-7436). A Gatling autocannon counts as pulse
 * (ISGAC4.java flags F_PULSE). */
function computerAimsWeapon(weapon: IAimedWeapon): boolean {
  return (
    singleAimedProjectile(weapon) &&
    weapon.mode !== 'Pulse' &&
    !/pulse|^(?:is)?gac\//i.test(weapon.name) &&
    targetingComputerAidsShot({ weaponType: weapon.name }, false)
  );
}

/**
 * The locations to aim at: a 'Mech's that still stand (the head only when it
 * is immobile), or a vehicle's turrets, rotor and sides but the one facing
 * away. That side is judged by the arc the hit is resolved with. None for any
 * other unit.
 */
function locationsOf(
  attacker: IUnitGameState,
  target: IUnitGameState,
  immobile: boolean,
): readonly AimedLocation[] {
  const { combatState } = target;
  if (combatState?.kind === 'vehicle') {
    const sixSides =
      vehicleSixSideClass(combatState.state.armor, target.unitType) !==
      undefined;
    const has: Partial<Record<AimedLocation, boolean>> = {
      left_side: !sixSides,
      right_side: !sixSides,
      front_left: sixSides,
      front_right: sixSides,
      rear_left: sixSides,
      rear_right: sixSides,
      turret: hasAvailableTurret(target),
      turret_2: hasTwoTurrets(target),
      rotor: combatState.state.motionType === GroundMotionType.VTOL,
    };
    const away = sideFacingAway(
      sixSides
        ? vehicleSixSideFacing(
            target.position,
            target.facing,
            attacker.position,
          )
        : firingArcToString(
            calculateFiringArc(
              attacker.position,
              target.position,
              target.facing,
            ),
          ),
    );
    return VEHICLE_AIMED_LOCATIONS.filter(
      (location) => location !== away && has[location] !== false,
    );
  }
  if (combatState || !isBattleMechLikeUnitType(target.unitType)) return [];
  return MEK_AIMED_LOCATIONS.filter(
    (location) =>
      (location !== 'head' || immobile) &&
      (location !== 'center_leg' || target.isTripod === true) &&
      !target.destroyedLocations?.includes(location),
  );
}

/** The locations this weapon may aim at now; empty when it may not aim. */
export function aimableLocations(
  attacker: IUnitGameState,
  target: IUnitGameState | undefined,
  weapon: IAimedWeapon,
): readonly AimedLocation[] {
  if (!target) return [];
  const { kind } = attacker.combatState ?? {};
  if (kind === 'squad' || kind === 'platoon') return [];

  const immobile = isRepresentedTargetImmobile(target);
  const abilities = unitAbilityIds(attacker);
  const mayAim = immobile
    ? singleAimedProjectile(weapon)
    : (attacker.targetingComputerEquipment === true ||
        hasRepresentedActiveEI(abilities, attacker.neuralInterfaceActive) ||
        processorAims(abilities, attacker.neuralInterfaceActive)) &&
      computerAimsWeapon(weapon);
  return mayAim ? locationsOf(attacker, target, immobile) : [];
}

/** What an order asks of one weapon: its own aim, else the order's one aim. */
export function askedAimOf(
  order: {
    readonly aimedLocation?: AimedLocation;
    readonly aimedLocationsByWeaponId?: Readonly<Record<string, AimedLocation>>;
  },
  weaponId: string,
): AimedLocation | undefined {
  return order.aimedLocationsByWeaponId?.[weaponId] ?? order.aimedLocation;
}

/** The asked-for location, when this weapon may aim at it. */
export function aimedLocationOf(
  attacker: IUnitGameState,
  target: IUnitGameState | undefined,
  weapon: IAimedWeapon,
  asked: AimedLocation | undefined,
): AimedLocation | undefined {
  return asked && aimableLocations(attacker, target, weapon).includes(asked)
    ? asked
    : undefined;
}

/**
 * What aiming by computer costs. It replaces the computer's own -1
 * (ComputeAttackerToHitMods.java:310-334).
 */
export function computerAimModifiers(
  attacker: IAttackerState,
): readonly IToHitModifierDetail[] {
  const abilities = attacker.abilities ?? [];
  const modifiers: IToHitModifierDetail[] = [
    {
      name: 'Aimed Shot',
      value: 3,
      source: 'equipment',
      description: 'Aimed shot: +3',
    },
  ];
  const computer = attacker.targetingComputer === true;
  const imaging = hasRepresentedActiveEI(
    abilities,
    attacker.neuralInterfaceActive,
  );
  if (imaging && !computer) {
    modifiers.push({
      name: 'Enhanced Imaging Aim',
      value: 2,
      source: 'spa',
      description: 'Aimed without a targeting computer: +2',
    });
  } else if (
    computer &&
    (imaging || processorAims(abilities, attacker.neuralInterfaceActive))
  ) {
    modifiers.push({
      name: 'Neural Interface Aim',
      value: -1,
      source: 'spa',
      description: 'Neural interface with a targeting computer: -1',
    });
  }
  return modifiers;
}
