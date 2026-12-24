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
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import {
  GameEventType,
  GamePhase,
  MovementType,
  RangeBracket,
} from '@/types/gameplay';

import { consumeShotAmmo, firesWithoutAmmo } from './ammoTracking';
import { amsAsWeaponBlockedReason } from './amsEligibility';
import {
  SUPPORT_GUN,
  SUPPORT_GUNNERY,
  supportCallers,
  supportReady,
} from './artillery/artillerySupport';
import {
  artilleryDirectToHit,
  directFireBlockedReason,
} from './artillery/artilleryToHit';
import { artilleryWeapon, shotDamage } from './artillery/artilleryWeapons';
import { binsForShot, HOMING_TO_HIT } from './artillery/homing';
import {
  adjustedFire,
  artilleryIndirectToHit,
  firesIndirectly,
  flightTurns,
  indirectReach,
  isIndirectOrder,
} from './artillery/indirectFire';
import { shellSpotterIds } from './artilleryFlight';
import {
  declaredWeaponIdsForTurn,
  getLiveWeaponLegality,
} from './attackLegality';
import {
  primaryFireTargetThisTurn,
  secondaryTargetForPosition,
} from './attackTargets';
import { lbxAmmunition } from './autocannonModes';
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

/** The log hex fire reads: a player's battle or the simulator's copy. */
export type IHexFireLog = ICombatLog & Partial<Pick<IGameSession, 'units'>>;

export interface IHexAttackOrder {
  readonly attackerId: string;
  readonly hex: IHexCoordinate;
  readonly targetKind: HexTargetKind;
  readonly weaponIds: readonly string[];
  /** Fire rounds that follow a TAG mark, from the bins that hold them. */
  readonly homing?: true;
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
}

interface IHexAttackContext {
  readonly session: IHexFireLog;
  readonly grid: IHexGrid;
  readonly attackerId: string;
  readonly hex: IHexCoordinate;
  readonly targetKind: HexTargetKind;
  readonly homing?: true;
  /** The attacker's weapons. */
  readonly unitWeapons: readonly IWeapon[];
  /** The weapons ticked so far, in order (`proneFire`). */
  readonly chosenWeaponIds?: readonly string[];
}

/** Why a gun is no part of an artillery order, and the reverse. */
export const NOT_ARTILLERY = 'Not artillery';
export const ARTILLERY_ONLY_AT_HEX = 'Artillery fires at the whole hex';

/** The ammunition family a shot draws from, as the resolver does. */
export function hexShotAmmoFamily(
  weaponId: string,
  weaponName: string,
  ammoState: Parameters<typeof mmlAmmunition>[3],
): string {
  // By its bare name the Long Tom would draw the Long Tom Cannon's rounds.
  const artillery = artilleryWeapon(weaponId, weaponName);
  if (artillery?.kind === 'piece' && /^long tom$/i.test(weaponName))
    return 'Long Tom Artillery';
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
  if (unit.sprintedThisTurn) return 'A sprinting unit cannot fire';
  const kind = unit.combatState?.kind;
  if (kind === 'aero') return 'Aircraft cannot shoot at a hex';
  if (targetKind === 'artillery') {
    if (!grid.hexes.has(coordToKey(hex))) return 'That hex is off the map';
  } else if (kind === 'platoon' || kind === 'squad')
    return 'Infantry only fires artillery at a hex';
  else if (
    !hexTargetKinds(grid.hexes.get(coordToKey(hex))).includes(targetKind)
  )
    return `No ${targetKind} in that hex`;
  if (hexDistance(unit.position, hex) === 0)
    return 'A unit cannot shoot at its own hex';
  return undefined;
}

function weaponBlockedReason(
  context: IHexAttackContext,
  weapon: IWeaponAttack,
  distance: number,
  hasSight: boolean,
): string | undefined {
  const { attackerId, grid, hex, session, unitWeapons } = context;
  const unit = session.currentState.units[attackerId];
  if (!unit) return 'This unit cannot fire';
  const identity = { id: weapon.weaponId, name: weapon.weaponName };
  const artillery = artilleryWeapon(weapon.weaponId, weapon.weaponName);
  if (context.targetKind === 'artillery' || context.homing) {
    if (!artillery) return NOT_ARTILLERY;
  } else if (artillery) return ARTILLERY_ONLY_AT_HEX;
  if (declaredWeaponIdsForTurn(session, attackerId).includes(weapon.weaponId))
    return 'Already fired this turn';
  const ams = amsAsWeaponBlockedReason(weapon.weaponId, weapon.weaponName);
  if (ams) return ams;
  const live = getLiveWeaponLegality(weapon, unit, { roster: unitWeapons });
  if (!live.legal) return live.details;
  if (!(weapon.damage > 0) || isTagDesignatorWeapon(identity))
    return 'Does no damage to terrain';
  const bracket = getWeaponRangeBracket(distance, weaponRangeProfile(weapon));
  if (artillery && firesIndirectly(artillery, distance)) {
    if (distance > indirectReach(artillery, unit.abilities ?? []))
      return 'Out of range';
  } else if (artillery) {
    const refused = directFireBlockedReason(
      artillery,
      distance,
      bracket,
      hasSight,
    );
    if (refused) return refused;
  } else if (bracket === RangeBracket.OutOfRange) return 'Out of range';
  if (
    !filterWeaponsInMountArc(
      attackerArcContextFromUnitState(attackerId, unit),
      [weapon],
      hex,
      distance,
    ).length
  )
    return 'Out of arc';
  // A blast reaches under water.
  const water =
    !artillery &&
    representedWaterAttackInvalidStateForWeapon({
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
      binsForShot(ammoState, context.homing),
      attackerId,
      hexShotAmmoFamily(weapon.weaponId, weapon.weaponName, ammoState),
      roundsPerShot(weapon.weaponId, weapon.weaponName),
      weapon.weaponId,
    ).length
  )
    return context.homing ? 'No homing rounds' : 'Out of ammunition';
  return undefined;
}

/** The shell the unit may call in from the battery off the map, if any. */
function supportOption({
  session,
  attackerId,
  hex,
  targetKind,
  homing,
}: IHexAttackContext): readonly IHexWeaponOption[] {
  if (
    targetKind !== 'artillery' ||
    homing ||
    !supportReady(session, attackerId)
  )
    return [];
  const { units, turn } = session.currentState;
  const shell = artilleryWeapon(SUPPORT_GUN.weaponId, SUPPORT_GUN.weaponName);
  if (!shell) return [];
  const { toHitNumber, modifiers } = artilleryIndirectToHit({
    attacker: {
      gunnery: SUPPORT_GUNNERY,
      movementType: MovementType.Stationary,
      heat: 0,
      damageModifiers: [],
    },
    weaponId: SUPPORT_GUN.weaponId,
    range: hexDistance(units[attackerId]?.position ?? hex, hex),
    adjusted: adjustedFire(
      session.events,
      attackerId,
      hex,
      supportCallers(units, attackerId),
    ),
  });
  return [
    {
      ...SUPPORT_GUN,
      shot: {
        ...SUPPORT_GUN,
        damage: shell.damage,
        heat: 0,
        toHitNumber,
        // The battery stands within eight map sheets.
        landsTurn: turn + 1,
        modifiers,
      },
    },
  ];
}

/** What every weapon of the unit could do against the hex right now. */
export function previewHexAttack(
  context: IHexAttackContext,
): IHexAttackPreview {
  const { session, grid, attackerId, hex, targetKind, unitWeapons, homing } =
    context;
  const unit = session.currentState.units[attackerId];
  const distance = unit ? hexDistance(unit.position, hex) : 0;
  const refused = (blocked: string): IHexAttackPreview => ({
    blocked,
    range: distance,
    weapons: [],
  });
  const blocked = unitBlockedReason(context);
  if (blocked || !unit) return refused(blocked ?? 'This unit cannot fire');
  const gunnery =
    session.units?.find((u) => u.id === attackerId)?.gunnery ?? unit.gunnery;
  if (gunnery === undefined) return refused('This unit cannot fire');
  const sight = calculateOccupiedLOS(
    resolveSessionCombatLineOfSightContext(session, grid),
    unit.position,
    hex,
    attackerId,
    coordToKey(hex),
    session.currentState.units,
  );
  if (!sight.hasLOS && targetKind !== 'artillery')
    return refused('No line of sight to that hex');

  // Artillery needs no sight and is only hindered by what it sees through.
  const terrain = sight.hasLOS
    ? interveningTerrainModifiers(sight.interveningTerrainEffects)
    : [];
  const secondaryTarget = secondaryTargetForPosition(
    attackerArcContextFromUnitState(attackerId, unit),
    hex,
    coordToKey(hex),
    primaryFireTargetThisTurn(session, attackerId),
  );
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
      weaponBlockedReason(context, weapon, distance, sight.hasLOS),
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
      secondaryTarget,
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
    const aim = {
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
    };
    const artillery = artilleryWeapon(weapon.weaponId, weapon.weaponName);
    const indirect = artillery && firesIndirectly(artillery, distance);
    let toHit;
    if (targetKind !== 'artillery')
      toHit = hexTargetToHit({ ...aim, kind: targetKind });
    else if (homing) toHit = HOMING_TO_HIT;
    else if (indirect)
      toHit = artilleryIndirectToHit({
        attacker: base,
        weaponId: weapon.weaponId,
        range: distance,
        adjusted: adjustedFire(session.events, attackerId, hex),
      });
    else if (artillery)
      toHit = artilleryDirectToHit({ ...aim, kind: artillery.kind });
    else return { ...named, blocked: NOT_ARTILLERY };
    return {
      ...named,
      shot: {
        ...named,
        damage: artillery ? shotDamage(artillery, unit) : weapon.damage,
        heat: weapon.heat,
        ...(weapon.guidance ? { guidance: weapon.guidance } : {}),
        toHitNumber: toHit.toHitNumber,
        // The order stands for the targeting phase of the next turn.
        ...(indirect && {
          landsTurn:
            session.currentState.turn + 1 + flightTurns(artillery, distance),
        }),
        modifiers: toHit.modifiers,
        ...(homing && { homing }),
      },
    };
  });
  return { range: distance, weapons: [...weapons, ...supportOption(context)] };
}

/**
 * Declare the unit's fire at a hex and lock it: it fires at nothing else this
 * turn. After artillery the unit may still fire its other weapons.
 */
export function declareHexAttack(
  session: IGameSession,
  order: IHexAttackOrder,
  unitWeapons: readonly IWeapon[],
  grid: IHexGrid,
): IGameSession {
  assertActiveUnit(session, order.attackerId);
  const declared = appendHexAttack(session, order, unitWeapons, grid);
  return order.targetKind === 'artillery'
    ? declared
    : lockAttack(declared, order.attackerId);
}

/**
 * Add a checked order to a log. A weapon that cannot make the shot refuses the
 * whole order.
 */
export function appendHexAttack<Log extends IHexFireLog>(
  session: Log,
  order: IHexAttackOrder,
  unitWeapons: readonly IWeapon[],
  grid: IHexGrid,
): Log {
  const { attackerId, hex, targetKind, weaponIds, homing } = order;
  const preview = previewHexAttack({
    session,
    grid,
    attackerId,
    hex,
    targetKind,
    homing,
    unitWeapons,
    chosenWeaponIds: weaponIds,
  });
  const shots = weaponIds.map(
    (id) => preview.weapons.find((weapon) => weapon.weaponId === id)?.shot,
  );
  const accepted = shots.filter((shot) => shot !== undefined);
  if (
    preview.blocked ||
    !weaponIds.length ||
    new Set(weaponIds).size !== weaponIds.length ||
    accepted.length !== weaponIds.length
  )
    throw new GameplayActionRefused(
      preview.blocked ?? 'Invalid weapon selection for that hex',
    );
  return appendEvent(session, {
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
      ...(isIndirectOrder({ weaponAttacks: accepted }) && {
        spotterIds: shellSpotterIds(session, grid, attackerId, hex),
      }),
    },
  });
}
