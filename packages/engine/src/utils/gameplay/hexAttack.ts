import type { IWeapon } from '@/simulation/ai/types';
/**
 * The order to shoot at a hex: what each weapon of a unit could do to it, and
 * the declaration. The battle screen's preview, the hosted intent and the
 * engine read this one check. Rules: hexTarget.RULES.md.
 */
import type {
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IWeaponAttack,
  IWeaponAttackData,
} from '@/types/gameplay';

import { GameEventType, GamePhase, RangeBracket } from '@/types/gameplay';

import { consumeShotAmmo } from './ammoTracking';
import { firesWithoutAmmo } from './ammoTracking';
import { amsAsWeaponBlockedReason } from './amsEligibility';
import { getLiveWeaponLegality } from './attackLegality';
import { lbxAmmunition } from './autocannonModes';
import {
  buildingStrikes,
  strikeShot,
  type IBuildingStrike,
} from './buildingStrike';
import { isStrikeId } from './buildingStrikeOrder';
import { chainWhipTargetBlockedReason } from './chainWhipHold';
import { roundsPerShot } from './clusterWeapons';
import { airborneTerrainFeaturesFromSession } from './combatAirborneTerrain';
import { resolveSessionCombatLineOfSightContext } from './combatProjection.los';
import {
  boardNarcPodModifiers,
  isTagDesignatorWeapon,
} from './designatorMarkers';
import { createEventBase } from './gameEvents/base';
import {
  assertActiveUnit,
  GameplayActionRefused,
  isActivationComplete,
} from './gameSessionActivation';
import { appendEvent, lockAttack } from './gameSessionCore';
import { interveningTerrainModifiers } from './gameSessionCore.attackToHit';
import { coordToKey, hexDistance } from './hexMath';
import {
  hexTargetKinds,
  hexTargetToHit,
  type HexTargetKind,
} from './hexTarget';
import {
  hullDownLegWeaponBlockedReason,
  hullDownVehicleFrontWeaponBlockedReason,
  isRepresentedVehicleAttacker,
} from './hullDownRestrictions';
import { calculateOccupiedLOS } from './lineOfSight.occupied';
import { mmlAmmunition } from './mmlRounds';
import { proneFireBlockedReason } from './proneFire';
import { getWeaponRangeBracket, weaponRangeProfile } from './range';
import {
  buildWeaponAttackAttackerToHitState,
  combineAttackModifiers,
} from './toHit';
import { representedWaterAttackInvalidStateForWeapon } from './underwaterAttacks';
import { buildWeaponAttacks } from './weaponAttackBuilder';
import {
  attackerArcContextFromUnitState,
  filterWeaponsInMountArc,
} from './weaponMountFiringArc';

export interface IHexAttackOrder {
  readonly attackerId: string;
  readonly hex: IHexCoordinate;
  readonly targetKind: HexTargetKind;
  /** Weapons, and at most one melee attack (`buildingStrikes`). */
  readonly weaponIds: readonly string[];
}

/** One weapon against the hex: a shot with its to-hit, or why it has none. */
export interface IHexWeaponOption {
  readonly weaponId: string;
  readonly weaponName: string;
  readonly blocked?: string;
  readonly shot?: IWeaponAttackData;
}

export interface IHexAttackPreview {
  /** Why the unit cannot shoot at this hex at all. */
  readonly blocked?: string;
  readonly range: number;
  readonly weapons: readonly IHexWeaponOption[];
  /** Melee attacks on a building next door, for the melee phase. */
  readonly strikes: readonly IBuildingStrike[];
}

interface IHexAttackContext {
  readonly session: IGameSession;
  readonly grid: IHexGrid;
  readonly attackerId: string;
  readonly hex: IHexCoordinate;
  readonly targetKind: HexTargetKind;
  /** The attacker's weapons. */
  readonly unitWeapons: readonly IWeapon[];
  /** The weapons ticked so far, in order (`proneFire`). */
  readonly chosenWeaponIds?: readonly string[];
  /** The attacker's weight; without it no melee attack is offered. */
  readonly tonnage?: number;
}

/** The ammunition family a shot draws from, as the resolver does. */
export function hexShotAmmoFamily(
  weaponId: string,
  weaponName: string,
  ammoState: Parameters<typeof mmlAmmunition>[3],
): string {
  return (
    mmlAmmunition(weaponId, weaponName, undefined, ammoState) ??
    lbxAmmunition(weaponId, weaponName, undefined) ??
    weaponName
  );
}

function unitBlockedReason(context: IHexAttackContext): string | undefined {
  const { session, attackerId, grid, hex, targetKind } = context;
  if (session.currentState.phase !== GamePhase.WeaponAttack)
    return 'Not in the weapon attack phase';
  const unit = session.currentState.units[attackerId];
  if (
    !unit ||
    unit.destroyed ||
    unit.hasRetreated ||
    unit.hasEjected ||
    unit.shutdown ||
    !unit.pilotConscious
  )
    return 'This unit cannot fire';
  if (isActivationComplete(unit)) return 'This unit has already declared';
  if (unit.isEvading) return 'An evading unit cannot fire';
  const gripped = chainWhipTargetBlockedReason(unit, undefined);
  if (gripped) return gripped;
  if (unit.sprintedThisTurn) return 'A sprinting unit cannot fire';
  const kind = unit.combatState?.kind;
  if (kind === 'aero' || kind === 'platoon' || kind === 'squad')
    return 'Infantry and aircraft cannot shoot at a hex';
  if (!hexTargetKinds(grid.hexes.get(coordToKey(hex))).includes(targetKind))
    return `No ${targetKind} in that hex`;
  if (hexDistance(unit.position, hex) === 0)
    return 'A unit cannot shoot at its own hex';
  return undefined;
}

function weaponBlockedReason(
  context: IHexAttackContext,
  weapon: IWeaponAttack,
  distance: number,
): string | undefined {
  const { attackerId, grid, hex, session, unitWeapons } = context;
  const unit = session.currentState.units[attackerId];
  if (!unit) return 'This unit cannot fire';
  const identity = { id: weapon.weaponId, name: weapon.weaponName };
  const ams = amsAsWeaponBlockedReason(weapon.weaponId, weapon.weaponName);
  if (ams) return ams;
  const live = getLiveWeaponLegality(weapon, unit, { roster: unitWeapons });
  if (!live.legal) return live.details;
  if (!(weapon.damage > 0) || isTagDesignatorWeapon(identity))
    return 'Does no damage to terrain';
  if (
    getWeaponRangeBracket(distance, weaponRangeProfile(weapon)) ===
    RangeBracket.OutOfRange
  )
    return 'Out of range';
  if (
    !filterWeaponsInMountArc(
      attackerArcContextFromUnitState(attackerId, unit),
      [weapon],
      hex,
      distance,
    ).length
  )
    return 'Out of arc';
  const water = representedWaterAttackInvalidStateForWeapon({
    grid,
    attackerPosition: unit.position,
    targetPosition: hex,
    weapon,
  });
  if (water) return water.details;
  const hullDown =
    hullDownLegWeaponBlockedReason(unit.hullDown, weapon) ??
    hullDownVehicleFrontWeaponBlockedReason(
      unit.hullDown,
      isRepresentedVehicleAttacker({
        unitType: unit.unitType,
        combatStateKind: unit.combatState?.kind,
      }),
      weapon,
    );
  if (hullDown) return hullDown;
  const ammoState = unit.ammoState ?? {};
  if (
    !firesWithoutAmmo(ammoState, weapon.weaponName, weapon.weaponId) &&
    !consumeShotAmmo(
      ammoState,
      attackerId,
      hexShotAmmoFamily(weapon.weaponId, weapon.weaponName, ammoState),
      roundsPerShot(weapon.weaponId, weapon.weaponName),
      weapon.weaponId,
    ).length
  )
    return 'Out of ammunition';
  return undefined;
}

/** What every weapon of the unit could do against the hex right now. */
export function previewHexAttack(
  context: IHexAttackContext,
): IHexAttackPreview {
  const { session, grid, attackerId, hex, targetKind, unitWeapons } = context;
  const unit = session.currentState.units[attackerId];
  const distance = unit ? hexDistance(unit.position, hex) : 0;
  const refused = (blocked: string): IHexAttackPreview => ({
    blocked,
    range: distance,
    weapons: [],
    strikes: [],
  });
  const blocked = unitBlockedReason(context);
  if (blocked || !unit) return refused(blocked ?? 'This unit cannot fire');
  const gunnery = session.units.find((u) => u.id === attackerId)?.gunnery;
  if (gunnery === undefined) return refused('This unit cannot fire');
  const sight = calculateOccupiedLOS(
    resolveSessionCombatLineOfSightContext(session, grid),
    unit.position,
    hex,
    attackerId,
    coordToKey(hex),
    session.currentState.units,
  );
  const strikes =
    targetKind === 'building'
      ? buildingStrikes({
          session,
          grid,
          attackerId,
          hex,
          tonnage: context.tonnage,
          firedWeaponIds: (context.chosenWeaponIds ?? []).filter(
            (id) => !isStrikeId(id),
          ),
          unitWeapons,
        })
      : [];
  if (!sight.hasLOS) return refused('No line of sight to that hex');

  const terrain = interveningTerrainModifiers(sight.interveningTerrainEffects);
  const attacks = buildWeaponAttacks(
    unitWeapons.map((weapon) => weapon.id),
    unitWeapons,
    attackerId,
    undefined,
    { attackerUnit: unit },
  );
  const reasons = new Map(
    attacks.map((weapon) => [
      weapon.weaponId,
      weaponBlockedReason(context, weapon, distance),
    ]),
  );
  const proneFire = {
    optionalRules: session.config.optionalRules,
    declaredWeaponIds: context.chosenWeaponIds?.filter(
      (id) => !reasons.get(id),
    ),
    roster: unitWeapons,
  };
  const weapons = attacks.map((weapon): IHexWeaponOption => {
    const named = {
      weaponId: weapon.weaponId,
      weaponName: weapon.weaponName,
    };
    const reason =
      reasons.get(weapon.weaponId) ??
      proneFireBlockedReason(unit, weapon, proneFire);
    if (reason) return { ...named, blocked: reason };
    const base = buildWeaponAttackAttackerToHitState(
      unit,
      gunnery,
      {
        id: weapon.weaponId,
        name: weapon.weaponName,
        category: weapon.category,
        location: weapon.location,
      },
      coordToKey(hex),
      undefined,
      {
        volley: [weapon],
        terrainFeatures: airborneTerrainFeaturesFromSession(
          session,
          unit.position,
        ),
      },
    );
    const pods = boardNarcPodModifiers(
      session.currentState.units,
      attackerId,
      coordToKey(hex),
      { id: weapon.weaponId, name: weapon.weaponName },
      { isIndirect: false, optionalRules: session.config.optionalRules },
    );
    const toHit = hexTargetToHit({
      kind: targetKind,
      rules: session.currentState.rangedRules,
      attacker: pods.length
        ? {
            ...base,
            damageModifiers: combineAttackModifiers(base.damageModifiers, pods),
          }
        : base,
      range: distance,
      rangeBracket: getWeaponRangeBracket(distance, weaponRangeProfile(weapon)),
      minRange: weapon.minRange,
      weaponId: weapon.weaponId,
      interveningTerrain: terrain,
    });
    return {
      ...named,
      shot: {
        ...named,
        damage: weapon.damage,
        heat: weapon.heat,
        ...(weapon.guidance ? { guidance: weapon.guidance } : {}),
        toHitNumber: toHit.toHitNumber,
        modifiers: toHit.modifiers,
      },
    };
  });
  return { range: distance, weapons, strikes };
}

/**
 * Declare the unit's fire at a hex and lock it: it fires at nothing else this
 * turn. A strike among it waits for the melee phase. A weapon that cannot make the shot refuses the whole order.
 */
export function declareHexAttack(
  session: IGameSession,
  order: IHexAttackOrder,
  unitWeapons: readonly IWeapon[],
  grid: IHexGrid,
  tonnage?: number,
): IGameSession {
  const { attackerId, hex, targetKind, weaponIds } = order;
  assertActiveUnit(session, attackerId);
  const preview = previewHexAttack({
    session,
    grid,
    attackerId,
    hex,
    targetKind,
    unitWeapons,
    chosenWeaponIds: weaponIds,
    tonnage,
  });
  const shots = weaponIds.map((id) => {
    const strike = preview.strikes.find((each) => each.id === id);
    if (strike) return strike.reasons.length ? undefined : strikeShot(strike);
    return preview.weapons.find((weapon) => weapon.weaponId === id)?.shot;
  });
  const accepted = shots.filter((shot) => shot !== undefined);
  if (
    preview.blocked ||
    !weaponIds.length ||
    new Set(weaponIds).size !== weaponIds.length ||
    weaponIds.filter(isStrikeId).length > 1 ||
    accepted.length !== weaponIds.length
  )
    throw new GameplayActionRefused(
      preview.blocked ?? 'Invalid weapon selection for that hex',
    );
  const declared = appendEvent(session, {
    ...createEventBase(
      session.id,
      session.events.length,
      GameEventType.HexAttackDeclared,
      session.currentState.turn,
      GamePhase.WeaponAttack,
      attackerId,
    ),
    payload: {
      attackerId,
      hex,
      targetKind,
      range: preview.range,
      weaponAttacks: accepted,
    },
  });
  return lockAttack(declared, attackerId);
}
