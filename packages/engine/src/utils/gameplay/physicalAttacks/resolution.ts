import {
  type CombatLocation,
  FiringArc,
  type IUnitGameState,
} from '@/types/gameplay';
import { entryAt, itemAt } from '@/utils/indexed';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackResult,
  PhysicalHitTable,
} from './types';

import { calculateFiringArc } from '../firingArc';
import {
  type D6Roller,
  type IPhysicalHitLocationOptions,
  resolveKickHitFromRoll,
  determineHitLocation,
  rerollHeadHitWithEdge,
} from '../hitLocation';
import { hasPhysicalAptitude, rollSkillDice } from '../naturalAptitude';
import { PUNCH_HIT_TABLE } from './constants';
import { calculatePhysicalDamage, getPhysicalMissConsequences } from './damage';
import { standingLeg } from './legAttack';
import {
  canonicalUnitType,
  infantryUnitType,
} from './restrictionValidationShared';
import { calculatePhysicalToHit } from './toHit';

/** TWGameManager.java:16140-16149 (48fcb2f64) rolls on the charger's own side. */
export function chargeAttackerHitArc(
  attacker: Pick<IUnitGameState, 'position' | 'facing'>,
  target: Pick<IUnitGameState, 'position'>,
): FiringArc {
  return calculateFiringArc(
    target.position,
    attacker.position,
    attacker.facing,
  );
}

/** KickAttackAction.java:367-371 at 48fcb2f64: such a kick hits any side. */
function kicksOwnHexVehicle(input: IPhysicalAttackInput): boolean {
  return (
    input.attackType === 'kick' &&
    input.targetDistance === 0 &&
    input.targetHasNativeHitTable === true &&
    !infantryUnitType(input.targetUnitType) &&
    !canonicalUnitType(input.targetUnitType)?.startsWith('protome')
  );
}

/** One side of four, each as likely, from two dice (ToHitData.java:189). */
function randomSide(diceRoller: D6Roller): FiringArc {
  const sides = [
    FiringArc.Front,
    FiringArc.Rear,
    FiringArc.Left,
    FiringArc.Right,
  ];
  return itemAt(sides, (diceRoller() % 2) * 2 + (diceRoller() % 2));
}

export function determinePhysicalHitLocation(
  hitTable: PhysicalHitTable,
  diceRoller: D6Roller,
  options?: IPhysicalHitLocationOptions,
): CombatLocation {
  if (hitTable === 'normal')
    return determineHitLocation(options?.arc ?? FiringArc.Front, diceRoller, {
      isTripod: options?.isTripod,
    }).location;
  const roll = diceRoller();
  const clamped = Math.max(1, Math.min(6, roll));

  if (hitTable === 'kick') return resolveKickHitFromRoll(clamped, options);

  return entryAt(PUNCH_HIT_TABLE, clamped);
}

/** A unit struck in melee, as the location roll and its Edge read it. */
type MeleeDefender = Pick<
  IUnitGameState,
  'id' | 'abilities' | 'edgePointsRemaining' | 'isTripod' | 'isQuad'
>;

interface IMeleeHit {
  readonly defender: MeleeDefender;
  readonly turn: number;
  readonly d6Roller: D6Roller;
  readonly arc?: FiringArc;
}

/** Roll where one melee group lands, then let the defender's Edge act. */
export function rollMeleeHitLocation(
  hitTable: PhysicalHitTable,
  hit: IMeleeHit,
): ReturnType<typeof rerollHeadHitWithEdge> {
  const roll = (): CombatLocation =>
    determinePhysicalHitLocation(hitTable, hit.d6Roller, {
      arc: hit.arc,
      isTripod: hit.defender.isTripod,
      isQuad: hit.defender.isQuad,
    });
  return rerollHeadHitWithEdge(roll(), roll, {
    pilotAbilities: hit.defender.abilities,
    edgePointsRemaining: hit.defender.edgePointsRemaining,
    turn: hit.turn,
    unitId: hit.defender.id,
  });
}

/**
 * The attack with its location rolled again when Edge applies to it. The
 * location belongs to the target on a hit and to the attacker on a miss.
 */
export function withHeadHitEdge(
  result: IPhysicalAttackResult,
  attacker: MeleeDefender,
  target: MeleeDefender,
  turn: number,
  d6Roller: D6Roller,
): IPhysicalAttackResult {
  if (!result.hitLocation) return result;
  const defender = result.hit ? target : attacker;
  const { location, edge } = rerollHeadHitWithEdge(
    result.hitLocation,
    () =>
      determinePhysicalHitLocation(result.hitTable ?? 'punch', d6Roller, {
        arc: result.hitArc,
        isTripod: defender.isTripod,
        isQuad: defender.isQuad,
      }),
    {
      pilotAbilities: defender.abilities,
      edgePointsRemaining: defender.edgePointsRemaining,
      turn,
      unitId: defender.id,
    },
  );
  return edge
    ? { ...result, hitLocation: location, hitLocationEdge: edge }
    : result;
}

/**
 * Location that takes one DFA attacker damage cluster. MegaMek 48fcb2f64
 * `TWGameManager.java:17199-17205` rolls the front kick table once per
 * 5-point cluster for every Mek: biped `Mek.java:2990-3003`, quad
 * `QuadMek.java:570-572`, tripod `TripodMek.java:685-697`.
 */
export function determineDfaAttackerLegLocation(
  diceRoller: D6Roller,
  options: { readonly isTripod?: boolean; readonly isQuad?: boolean } = {},
): CombatLocation {
  return determinePhysicalHitLocation('kick', diceRoller, {
    arc: FiringArc.Front,
    isTripod: options.isTripod,
    isQuad: options.isQuad,
  });
}

export function resolvePhysicalAttack(
  input: IPhysicalAttackInput,
  diceRoller: D6Roller,
): IPhysicalAttackResult {
  const toHitResult = calculatePhysicalToHit(input);

  if (!toHitResult.allowed) {
    return {
      attackType: input.attackType,
      toHitNumber: Infinity,
      roll: 0,
      hit: false,
      targetDamage: 0,
      attackerDamage: 0,
      targetPSR: false,
      attackerPSR: false,
      attackerPSRModifier: 0,
      restrictionReasonCode: toHitResult.restrictionReasonCode,
      targetDisplaced: false,
    };
  }

  const automaticHit = toHitResult.automaticHit === true;
  const roll = automaticHit
    ? 0
    : rollSkillDice(
        diceRoller,
        hasPhysicalAptitude(input.attackType, input.pilotAbilities),
      ).total;
  // TWGameManager.java:14347-14385: a flail or wrecking ball that rolls a
  // natural 2 misses and lands on its owner for half damage.
  const hitsOwner =
    !automaticHit &&
    roll === 2 &&
    (input.attackType === 'flail' || input.attackType === 'wrecking-ball');
  const hit = automaticHit || (!hitsOwner && roll >= toHitResult.finalToHit);

  if (hit) {
    const damageResult = calculatePhysicalDamage(input);
    const hitArc =
      input.attackType === 'dfa' && damageResult.hitTable === 'normal'
        ? input.targetProne
          ? FiringArc.Rear
          : FiringArc.Front
        : input.attackType === 'leg-attack' || input.attackType === 'frenzy'
          ? FiringArc.Front
          : kicksOwnHexVehicle(input)
            ? randomSide(diceRoller)
            : input.targetHitArc;
    const rolledLocation =
      damageResult.targetDamage > 0 && !input.targetHasNativeHitTable
        ? determinePhysicalHitLocation(damageResult.hitTable, diceRoller, {
            isTripod: input.targetIsTripod,
            isQuad: input.targetIsQuad,
            arc: hitArc,
          })
        : undefined;
    const hitLocation =
      rolledLocation && input.attackType === 'leg-attack'
        ? standingLeg(
            rolledLocation,
            input.legAttack?.targetDestroyedLocations ?? [],
          )
        : rolledLocation;

    return {
      attackType: input.attackType,
      toHitNumber: toHitResult.finalToHit,
      roll,
      hit: true,
      hitTable: damageResult.hitTable,
      hitArc,
      targetDamage: damageResult.targetDamage,
      attackerDamage: damageResult.attackerDamage,
      // Only a unit that can fall rolls (TWGameManager.java:12875, 48fcb2f64).
      targetPSR: damageResult.targetPSR && !input.targetHasNativeHitTable,
      attackerPSR: damageResult.attackerPSR,
      attackerPSRModifier: damageResult.attackerPSRModifier,
      hitLocation,
      targetDisplaced: damageResult.targetDisplaced,
      automaticHit: toHitResult.automaticHit,
      automaticHitReason: toHitResult.automaticHitReason,
    };
  }

  if (hitsOwner) {
    return {
      attackType: input.attackType,
      toHitNumber: toHitResult.finalToHit,
      roll,
      hit: false,
      targetDamage: 0,
      attackerDamage: Math.ceil(
        calculatePhysicalDamage(input).targetDamage / 2,
      ),
      targetPSR: false,
      attackerPSR: true,
      attackerPSRModifier: 0,
      hitLocation: determinePhysicalHitLocation('normal', diceRoller),
      targetDisplaced: false,
    };
  }

  const missConsequences = getPhysicalMissConsequences(input.attackType, input);
  const selfDamageLocation =
    missConsequences.attackerDamage > 0 && missConsequences.hitTable
      ? determinePhysicalHitLocation(missConsequences.hitTable, diceRoller)
      : undefined;

  return {
    attackType: input.attackType,
    toHitNumber: toHitResult.finalToHit,
    roll,
    hit: false,
    targetDamage: 0,
    attackerDamage: missConsequences.attackerDamage,
    targetPSR: false,
    attackerPSR: missConsequences.attackerPSR,
    attackerPSRModifier: missConsequences.attackerPSRModifier,
    ...(missConsequences.attackerGripPSR ? { attackerGripPSR: true } : {}),
    hitLocation: selfDamageLocation,
    targetDisplaced: false,
  };
}
