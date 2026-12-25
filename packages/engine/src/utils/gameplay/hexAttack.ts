import type { IWeapon } from '@/simulation/ai/types';
/**
 * The order to shoot at a hex: what each weapon of a unit could do to it, and
 * the declaration. The battle screen's preview, the hosted intent and the
 * engine read this one check. Rules: hexTarget.RULES.md.
 */
import type {
  HexTargetKind,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
  IWeaponAttack,
  IWeaponAttackData,
} from '@/types/gameplay';

import { GameEventType, GamePhase, RangeBracket } from '@/types/gameplay';

import { consumeShotAmmo } from './ammoTracking';
import { firesWithoutAmmo } from './ammoTracking';
import { isInfernoBin } from './ammoTracking/state';
import { amsAsWeaponBlockedReason } from './amsEligibility';
import {
  declaredWeaponIdsForTurn,
  getLiveWeaponLegality,
} from './attackLegality';
import {
  fireTargetsThisTurn,
  secondaryTargetForPosition,
} from './attackTargets';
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
import { primaryTargetLimit } from './crewSeats';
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
import {
  ALWAYS_LIGHTS,
  ignitionModifier,
  ignitionNumber,
  isBurning,
} from './hexFire';
import { coordToKey, hexDistance } from './hexMath';
import { hexTargetKinds, hexTargetToHit } from './hexTarget';
import {
  hullDownLegWeaponBlockedReason,
  hullDownVehicleFrontWeaponBlockedReason,
  isRepresentedVehicleAttacker,
} from './hullDownRestrictions';
import { isSelfSuppliedArm } from './infantry/ranged';
import { calculateOccupiedLOS } from './lineOfSight.occupied';
import { mmlAmmunition } from './mmlRounds';
import { getWeaponRangeBracket, weaponRangeProfile } from './range';
import { terrainFeaturesFromString } from './terrainEncoding';
import {
  buildWeaponAttackAttackerToHitState,
  combineAttackModifiers,
} from './toHit';
import { representedWaterAttackInvalidStateForWeapon } from './underwaterAttacks';
import { volleyFireBlockedReason } from './volleyFire';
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
  /** The unit's other weapons still get a target of their own. */
  readonly keepsFiring?: true;
}

/** One weapon against the hex: a shot with its to-hit, or why it has none. */
export interface IHexWeaponOption {
  readonly weaponId: string;
  readonly weaponName: string;
  readonly blocked?: string;
  readonly shot?: IWeaponAttackData;
  /** The 2d6 number a hit needs to light the hex; 0 always does. */
  readonly ignition?: number;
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

/** What the shot draws, or undefined for a weapon without ammunition. */
export function drawHexShotAmmo(
  attackerId: string,
  unit: Pick<
    IUnitGameState,
    'ammoState' | 'combatState' | 'smallUnitWeaponsById' | 'unitType'
  >,
  weaponId: string,
  weaponName: string,
): ReturnType<typeof consumeShotAmmo> | undefined {
  const ammoState = unit.ammoState ?? {};
  return firesWithoutAmmo(ammoState, weaponName, weaponId) ||
    isSelfSuppliedArm(unit, { id: weaponId, name: weaponName })
    ? undefined
    : consumeShotAmmo(
        ammoState,
        attackerId,
        hexShotAmmoFamily(weaponId, weaponName, ammoState),
        roundsPerShot(weaponId, weaponName),
        weaponId,
      );
}

/** Whether the bin the shot draws from holds infernos. */
export function drawsInfernos(
  unit: Pick<IUnitGameState, 'ammoState'>,
  drawn: ReturnType<typeof consumeShotAmmo> | undefined,
): boolean {
  const bin = unit.ammoState?.[drawn?.[0]?.event.binId ?? ''];
  return bin !== undefined && isInfernoBin(bin);
}

const NO_SUCH_TARGET: Record<HexTargetKind, string> = {
  woods: 'No woods in that hex',
  building: 'No building in that hex',
  ignite: 'That hex cannot be set on fire',
};

/** Why the unit gives no order to fire now, whatever its target. */
export function cannotFireReason(
  session: IGameSession,
  attackerId: string,
): string | undefined {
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
  return undefined;
}

function unitBlockedReason(context: IHexAttackContext): string | undefined {
  const { session, attackerId, grid, hex, targetKind } = context;
  const idle = cannotFireReason(session, attackerId);
  const unit = session.currentState.units[attackerId];
  if (idle || !unit) return idle ?? 'This unit cannot fire';
  const kind = unit.combatState?.kind;
  if (kind === 'aero') return 'Aircraft cannot shoot at a hex';
  // ComputeToHitIsImpossible.java:439-445.
  if ((kind === 'platoon' || kind === 'squad') && targetKind === 'woods')
    return 'Infantry cannot clear woods';
  if (
    (unit.combatState?.kind === 'platoon' ||
      unit.combatState?.kind === 'squad') &&
    unit.combatState.state.swarmingUnitId !== undefined
  )
    return 'A swarming unit fires only at the unit it swarms';
  const { optionalRules, environmentalConditions } = session.config;
  const tile = grid.hexes.get(coordToKey(hex));
  if (
    !hexTargetKinds(tile, optionalRules).includes(targetKind) ||
    (targetKind === 'ignite' &&
      ignitionModifier(
        terrainFeaturesFromString(tile?.terrain ?? ''),
        environmentalConditions,
      ) === undefined)
  )
    return NO_SUCH_TARGET[targetKind];
  if (hexDistance(unit.position, hex) === 0)
    return 'A unit cannot shoot at its own hex';
  return undefined;
}

function weaponBlockedReason(
  context: IHexAttackContext,
  weapon: IWeaponAttack,
  distance: number,
): string | undefined {
  const { attackerId, grid, hex, session, targetKind, unitWeapons } = context;
  const unit = session.currentState.units[attackerId];
  if (!unit) return 'This unit cannot fire';
  if (declaredWeaponIdsForTurn(session, attackerId).includes(weapon.weaponId))
    return 'Already declared this turn';
  const identity = { id: weapon.weaponId, name: weapon.weaponName };
  const ams = amsAsWeaponBlockedReason(weapon.weaponId, weapon.weaponName);
  if (ams) return ams;
  const live = getLiveWeaponLegality(weapon, unit, { roster: unitWeapons });
  if (!live.legal) return live.details;
  const drawn = drawHexShotAmmo(
    attackerId,
    unit,
    weapon.weaponId,
    weapon.weaponName,
  );
  if (targetKind === 'ignite') {
    const inferno = drawsInfernos(unit, drawn);
    if (
      ignitionNumber(
        weapon.weaponId,
        weapon.weaponName,
        inferno,
        unit.smallUnitWeaponsById?.[weapon.weaponId],
      ) === undefined
    )
      return 'Starts no fires';
  } else if (!(weapon.damage > 0) || isTagDesignatorWeapon(identity))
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
  if (drawn && !drawn.length) return 'Out of ammunition';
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
          firedWeaponIds: [
            ...declaredWeaponIdsForTurn(session, attackerId),
            ...(context.chosenWeaponIds ?? []),
          ].filter((id) => !isStrikeId(id)),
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
    declaredWeaponIds: [
      ...declaredWeaponIdsForTurn(session, attackerId),
      ...(context.chosenWeaponIds ?? []).filter((id) => !reasons.get(id)),
    ],
    roster: unitWeapons,
  };
  // A second target costs as much when it is a hex (Compute.java:2648-2785).
  const secondary = secondaryTargetForPosition(
    attackerArcContextFromUnitState(attackerId, unit),
    hex,
    coordToKey(hex),
    fireTargetsThisTurn(session, attackerId),
    primaryTargetLimit(unit),
  );
  const tile = grid.hexes.get(coordToKey(hex));
  const features = terrainFeaturesFromString(tile?.terrain ?? '');
  const lightingModifier = ignitionModifier(
    features,
    session.config.environmentalConditions,
  );
  /** What the hit needs to light the hex, when it is shot at for that. */
  const ignition = ({ weaponId, weaponName }: IWeaponAttack) => {
    if (targetKind !== 'ignite' || isBurning(features)) return undefined;
    const number = ignitionNumber(
      weaponId,
      weaponName,
      drawsInfernos(
        unit,
        drawHexShotAmmo(attackerId, unit, weaponId, weaponName),
      ),
      unit.smallUnitWeaponsById?.[weaponId],
    );
    return number === ALWAYS_LIGHTS || number === undefined
      ? number
      : number + (lightingModifier ?? 0);
  };
  const weapons = attacks.map((weapon): IHexWeaponOption => {
    const named = {
      weaponId: weapon.weaponId,
      weaponName: weapon.weaponName,
    };
    const reason =
      reasons.get(weapon.weaponId) ??
      volleyFireBlockedReason(unit, weapon, proneFire);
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
      secondary,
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
      hex: tile,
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
    const lights = ignition(weapon);
    return {
      ...named,
      ...(lights === undefined ? {} : { ignition: lights }),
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
 * Declare the unit's fire at a hex. It ends the unit's fire unless the order
 * `keepsFiring`; then the hex is its first target and the weapons left may
 * shoot at others. A weapon that cannot make the shot refuses the whole order.
 * A melee strike waits for the melee phase, ends the unit's fire, and refuses to
 * be ordered together with `keepsFiring`: its limb must not fire afterwards.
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
    weaponIds.filter(isStrikeId).length > (order.keepsFiring ? 0 : 1) ||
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
  return order.keepsFiring ? declared : lockAttack(declared, attackerId);
}
