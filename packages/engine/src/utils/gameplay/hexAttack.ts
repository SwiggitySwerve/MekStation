/**
 * The order to shoot at a hex: what each weapon of a unit could do to it, and
 * the declaration. The battle screen's preview, the hosted intent and the
 * engine read this one check. Rules: hexTarget.RULES.md.
 */
import type { IWeapon } from '@/simulation/ai/types';
import type {
  ArtilleryRound,
  HexTargetKind,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
  IWeaponAttack,
  IWeaponAttackData,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import {
  GameEventType,
  GamePhase,
  MovementType,
  RangeBracket,
} from '@/types/gameplay';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';

import { flightAttackModifier } from './aerospace/flightAttack';
import { isStrafing } from './aerospace/strafing';
import { consumeShotAmmo, firesWithoutAmmo } from './ammoTracking';
import { isInfernoBin } from './ammoTracking/state';
import { platoonAmmunition } from './ammoTracking/weapons';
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
import {
  flakAt,
  flakBlockedReason,
  flakTargets,
  flakToHit,
} from './artillery/flak';
import { HOMING_TO_HIT, homingDamage } from './artillery/homing';
import {
  adjustedFire,
  artilleryIndirectToHit,
  firesIndirectly,
  flightTurns,
  indirectReach,
  isIndirectOrder,
} from './artillery/indirectFire';
import {
  binsForShot,
  isArrowClusterBin,
  roundDamage,
} from './artillery/rounds';
import { shellSpotterIds } from './artilleryFlight';
import {
  canWeaponFireIndirectly,
  declaredWeaponIdsForTurn,
  getLiveWeaponLegality,
} from './attackLegality';
import { attackingUnitIdsForState } from './attackResolutionLifecycle';
import {
  fireTargetsThisTurn,
  secondaryTargetForPosition,
} from './attackTargets';
import { lbxAmmunition } from './autocannonModes';
import {
  isMicroBombRack,
  microBombBlockedReason,
} from './battlearmor/microBombs';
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
import { primaryTargetLimit, skillsInBattle } from './crewSeats';
import { isPlasmaCannon } from './damage/plasmaCannon';
import { demolitionBlockedReason } from './demolitionState';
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
import {
  indirectFireModifiers,
  interveningTerrainModifiers,
} from './gameSessionCore.attackToHit';
import { turnToFire } from './gameSessionTorsoTwist';
import {
  ALWAYS_LIGHTS,
  ignitionModifier,
  ignitionNumber,
  isBurning,
} from './hexFire';
import { coordToKey, hexDistance } from './hexMath';
import {
  hexTargetKinds,
  hexTargetToHit,
  type TerrainTargetKind,
} from './hexTarget';
import {
  hullDownLegWeaponBlockedReason,
  hullDownVehicleFrontWeaponBlockedReason,
  isRepresentedVehicleAttacker,
} from './hullDownRestrictions';
import { directMortarModifiers } from './indirectFire';
import { resolveRepresentedIndirectFire } from './indirectFireResolution';
import { calculateOccupiedLOS } from './lineOfSight.occupied';
import { mineLayingBlockedReason } from './minefields/mineDispensers';
import { mmlAmmunition } from './mmlRounds';
import { physicalAttackDeclarationsForTurn } from './physicalAttacks/actionCount';
import { getWeaponRangeBracket, weaponRangeProfile } from './range';
import { sensorsDestroyedReason } from './sensorDamage';
import { taserKind } from './tasers';
import { terrainFeaturesFromString } from './terrainEncoding';
import {
  buildWeaponAttackAttackerToHitState,
  combineAttackModifiers,
} from './toHit';
import { createBaseModifier } from './toHit/baseModifier';
import { representedWaterAttackInvalidStateForWeapon } from './underwaterAttacks';
import { getUnitOperability } from './unitOperability';
import { frontTurretFacingOf } from './vehicleFiringArc';
import {
  buildViewerVisibility,
  isUnitHiddenFromViewer,
} from './viewerVisibility';
import { volleyFireBlockedReason } from './volleyFire';
import { buildWeaponAttacks } from './weaponAttackBuilder';
import {
  attackerArcContextFromUnitState,
  filterWeaponsInMountArc,
} from './weaponMountFiringArc';

/** The log hex fire reads: a player's battle or the simulator's copy. */
export type IHexFireLog = ICombatLog &
  Partial<Pick<IGameSession, 'units' | 'sideOwners'>>;

export interface IHexAttackOrder {
  readonly attackerId: string;
  readonly hex: IHexCoordinate;
  readonly targetKind: HexTargetKind;
  /** Weapons, and at most one melee attack (`buildingStrikes`). */
  readonly weaponIds: readonly string[];
  /** Fire rounds that follow a TAG mark, from the bins that hold them. */
  readonly homing?: true;
  /** Fire this special artillery round, from the bins that hold it. */
  readonly round?: ArtilleryRound;
  /** The enemy such a round follows if TAG marks several. */
  readonly homingTargetId?: string;
  /** Artillery bursts at this enemy, which flies over the hex. */
  readonly flakTargetId?: string;
  /** The unit's other weapons still get a target of their own. */
  readonly keepsFiring?: true;
  /** Turn the torso, or a tank's main turret, to this facing before firing. */
  readonly secondaryFacing?: number;
  /** Turn a tank's front turret to this facing before firing. */
  readonly frontTurretFacing?: number;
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
  readonly session: IHexFireLog;
  readonly grid: IHexGrid;
  readonly attackerId: string;
  readonly hex: IHexCoordinate;
  readonly targetKind: HexTargetKind;
  readonly homing?: true;
  readonly round?: ArtilleryRound;
  readonly flakTargetId?: string;
  /** The attacker's weapons. */
  readonly unitWeapons: readonly IWeapon[];
  /** The weapons ticked so far, in order (`proneFire`). */
  readonly chosenWeaponIds?: readonly string[];
  /** The attacker's weight; without it no melee attack is offered. */
  readonly tonnage?: number;
}

/** Why a gun is no part of an artillery order, and the reverse. */
export const NOT_ARTILLERY = 'Not artillery';
export const ARTILLERY_ONLY_AT_HEX = 'Artillery fires at the whole hex';
/** Why a gun is no part of a squad's bombing, and the reverse. */
export const NOT_A_BOMB_RACK = 'Not a bomb rack';
export const BOMB_RACK_ONLY_BELOW = 'The bomb falls on the whole hex';

/** The ammunition family a shot draws from, as the resolver does. */
export function hexShotAmmoFamily(
  weaponId: string,
  weaponName: string,
  ammoState: Parameters<typeof mmlAmmunition>[3],
  mode?: WeaponFireMode,
): string {
  // By its bare name the Long Tom would draw the Long Tom Cannon's rounds.
  const artillery = artilleryWeapon(weaponId, weaponName);
  if (artillery?.kind === 'piece' && /^long tom$/i.test(weaponName))
    return 'Long Tom Artillery';
  return (
    mmlAmmunition(weaponId, weaponName, mode, ammoState) ??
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
  {
    mode,
    ...rounds
  }: {
    readonly homing?: boolean;
    readonly round?: ArtilleryRound;
    readonly mode?: WeaponFireMode;
  } = {},
): ReturnType<typeof consumeShotAmmo> | undefined {
  const ammoState = usableAmmo(unit) ?? {};
  return firesWithoutAmmo(ammoState, weaponName, weaponId) ||
    platoonAmmunition(unit, { id: weaponId, name: weaponName }) === 'personal'
    ? undefined
    : consumeShotAmmo(
        binsForShot(ammoState, rounds),
        attackerId,
        hexShotAmmoFamily(weaponId, weaponName, ammoState, mode),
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

const NO_SUCH_TARGET: Record<TerrainTargetKind, string> = {
  woods: 'No woods in that hex',
  ice: 'No ice in that hex',
  building: 'No building in that hex',
  ignite: 'That hex cannot be set on fire',
};

const NO_SIGHT = 'No line of sight to that hex';
const NOT_IN_THE_AIR = 'No such enemy flies over that hex';

/** Why the unit gives no order to fire now, whatever its target. */
export function cannotFireReason(
  session: IHexFireLog,
  attackerId: string,
): string | undefined {
  if (session.currentState.phase !== GamePhase.WeaponAttack)
    return 'Not in the weapon attack phase';
  const unit = session.currentState.units[attackerId];
  if (!unit || !getUnitOperability(unit).canAct) return 'This unit cannot fire';
  if (isActivationComplete(unit)) return 'This unit has already declared';
  if (unit.isEvading) return 'An evading unit cannot fire';
  const held =
    chainWhipTargetBlockedReason(unit, undefined) ??
    demolitionBlockedReason(unit) ??
    mineLayingBlockedReason(unit);
  if (held) return held;
  if (unit.sprintedThisTurn) return 'A sprinting unit cannot fire';
  return undefined;
}

/** The enemy the order names in the air over the hex, if it is there. */
function flakTarget({
  session,
  attackerId,
  grid,
  hex,
  targetKind,
  homing,
  flakTargetId,
}: IHexAttackContext): IUnitGameState | undefined {
  if (flakTargetId === undefined || homing || targetKind !== 'artillery')
    return undefined;
  const { units } = session.currentState;
  return flakTargets(
    units,
    units[attackerId]?.side,
    hex,
    grid.hexes.get(coordToKey(hex)),
  ).find(({ id }) => id === flakTargetId);
}

function unitBlockedReason(context: IHexAttackContext): string | undefined {
  const { session, attackerId, grid, hex, targetKind } = context;
  if (
    context.round &&
    (targetKind !== 'artillery' || context.homing || context.flakTargetId)
  )
    return 'Special rounds are fired at the ground of a hex';
  const idle = cannotFireReason(session, attackerId);
  const unit = session.currentState.units[attackerId];
  if (idle || !unit) return idle ?? 'This unit cannot fire';
  const kind = unit.combatState?.kind;
  if (kind === 'aero' && !isStrafing(unit))
    return 'Aircraft only bomb or strafe a hex';
  if (
    (unit.combatState?.kind === 'platoon' ||
      unit.combatState?.kind === 'squad') &&
    unit.combatState.state.swarmingUnitId !== undefined
  )
    return 'A swarming unit fires only at the unit it swarms';
  if (targetKind === 'micro-bomb') return microBombBlockedReason(unit, hex);
  if (targetKind === 'artillery') {
    if (!grid.hexes.has(coordToKey(hex))) return 'That hex is off the map';
    if (context.flakTargetId !== undefined && !flakTarget(context))
      return NOT_IN_THE_AIR;
  } else {
    // ComputeToHitIsImpossible.java:439-445.
    if (kind === 'platoon' || kind === 'squad') {
      if (targetKind === 'woods') return 'Infantry cannot clear woods';
      if (targetKind === 'ice') return 'Infantry cannot clear ice';
    }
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
  }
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
  const { attackerId, grid, hex, session, targetKind, unitWeapons } = context;
  const unit = session.currentState.units[attackerId];
  if (!unit) return 'This unit cannot fire';
  // A weapon's refusal, not the unit's: melee strikes need no sensors.
  const blind = sensorsDestroyedReason(unit);
  if (blind) return blind;
  const identity = { id: weapon.weaponId, name: weapon.weaponName };
  const artillery = artilleryWeapon(weapon.weaponId, weapon.weaponName);
  if (context.targetKind === 'artillery' || context.homing) {
    if (!artillery) return NOT_ARTILLERY;
  } else if (artillery) return ARTILLERY_ONLY_AT_HEX;
  const rack = isMicroBombRack(weapon.weaponId, weapon.weaponName);
  if (rack !== (targetKind === 'micro-bomb'))
    return rack ? BOMB_RACK_ONLY_BELOW : NOT_A_BOMB_RACK;
  // ComputeToHitIsImpossible.java:493-500.
  if (taserKind(weapon.weaponId, weapon.weaponName))
    return 'Tasers cannot target hexes';
  // A strafing run fires each weapon at everything in its hexes.
  if (
    !isStrafing(unit) &&
    declaredWeaponIdsForTurn(session, attackerId).includes(weapon.weaponId)
  )
    return 'Already declared this turn';
  const ams = amsAsWeaponBlockedReason(weapon.weaponId, weapon.weaponName);
  if (ams) return ams;
  const live = getLiveWeaponLegality(weapon, unit, { roster: unitWeapons });
  if (!live.legal) return live.details;
  const drawn = drawHexShotAmmo(
    attackerId,
    unit,
    weapon.weaponId,
    weapon.weaponName,
    { homing: context.homing, round: context.round, mode: weapon.mode },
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
  } else if (
    (!(weapon.damage > 0) &&
      !isPlasmaCannon(weapon.weaponId, weapon.weaponName)) ||
    isTagDesignatorWeapon(identity)
  )
    return 'Does no damage to terrain';
  const bracket = getWeaponRangeBracket(distance, weaponRangeProfile(weapon));
  const flyer = flakTarget(context);
  if (artillery && flyer) {
    const refused = flakBlockedReason(artillery, flyer, distance, hasSight);
    if (refused) return refused;
  } else if (artillery && firesIndirectly(artillery, distance)) {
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
      attacker: unit,
      target: undefined,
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
  if (drawn && !drawn.length)
    return context.homing
      ? 'No homing rounds'
      : context.round
        ? 'No such rounds'
        : 'Out of ammunition';
  return undefined;
}

/** The shell the unit may call in from the battery off the map, if any. */
function supportOption({
  session,
  attackerId,
  hex,
  targetKind,
  homing,
  round,
  flakTargetId,
}: IHexAttackContext): readonly IHexWeaponOption[] {
  if (
    targetKind !== 'artillery' ||
    homing ||
    round ||
    flakTargetId !== undefined ||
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
    optionalRules: session.config.optionalRules,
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
  const {
    session,
    grid,
    attackerId,
    hex,
    targetKind,
    unitWeapons,
    homing,
    round,
  } = context;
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
  const { gunnery } = skillsInBattle(session, attackerId);
  if (gunnery === undefined) return refused('This unit cannot fire');
  const flyer = flakTarget(context);
  const losContext = resolveSessionCombatLineOfSightContext(session, grid);
  const sight = calculateOccupiedLOS(
    losContext,
    unit.position,
    hex,
    attackerId,
    flyer?.id ?? coordToKey(hex),
    session.currentState.units,
  );
  // A turn has one melee: an early attack or a dodge is this turn's.
  const meleeSpent =
    unit.isDodging === true ||
    physicalAttackDeclarationsForTurn(
      session.events,
      session.currentState.turn,
      attackerId,
    ).length > 0;
  const strikes =
    targetKind === 'building' && !meleeSpent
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
  // Without sight a launcher or cannon that can lobs its shot where a friend
  // sees the hex; with it, that shot is not allowed.
  const lobs = new Map(
    sight.hasLOS
      ? []
      : unitWeapons.flatMap(({ id, name }) => {
          if (
            !canWeaponFireIndirectly(id, 'Indirect', name) ||
            (artilleryWeapon(id, name) !== undefined) !==
              (targetKind === 'artillery')
          )
            return [];
          const lob = resolveRepresentedIndirectFire({
            attackerId,
            attackingUnitIds: attackingUnitIdsForState(
              session.currentState,
              session.events,
            ),
            weaponId: id,
            weaponName: name,
            targetHex: hex,
            gameState: session.currentState,
            grid: losContext.grid,
            losContext,
            optionalRules: session.config.optionalRules,
            directLosBlocked: true,
          });
          return lob.result.permitted ? [[id, lob] as const] : [];
        }),
  );
  if (!sight.hasLOS && !lobs.size && targetKind !== 'artillery')
    return refused(NO_SIGHT);

  // Artillery needs no sight and is only hindered by what it sees through.
  const terrain = sight.hasLOS
    ? interveningTerrainModifiers(sight.interveningTerrainEffects)
    : [];
  const attacks = buildWeaponAttacks(
    unitWeapons.map((weapon) => weapon.id),
    unitWeapons,
    attackerId,
    Object.fromEntries([...lobs.keys()].map((id) => [id, 'Indirect'])),
    { attackerUnit: unit },
  );
  const reasons = new Map(
    attacks.map((weapon) => [
      weapon.weaponId,
      sight.hasLOS || targetKind === 'artillery' || lobs.has(weapon.weaponId)
        ? weaponBlockedReason(
            context,
            weapon,
            distance,
            sight.hasLOS || lobs.has(weapon.weaponId),
          )
        : NO_SIGHT,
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
  const strafes = isStrafing(unit);
  const secondary = strafes
    ? undefined
    : secondaryTargetForPosition(
        attackerArcContextFromUnitState(attackerId, unit),
        hex,
        coordToKey(hex),
        fireTargetsThisTurn(session, attackerId),
        primaryTargetLimit(unit),
      );
  const flight = strafes ? flightAttackModifier(unit, {}) : null;
  const tile = grid.hexes.get(coordToKey(hex));
  const features = terrainFeaturesFromString(tile?.terrain ?? '');
  const lightingModifier = ignitionModifier(
    features,
    session.config.environmentalConditions,
    { events: session.events, hex },
  );
  /** What the hit needs to light the hex, when it is shot at for that. */
  const ignition = ({ weaponId, weaponName, mode }: IWeaponAttack) => {
    if (targetKind !== 'ignite' || isBurning(features)) return undefined;
    const number = ignitionNumber(
      weaponId,
      weaponName,
      drawsInfernos(
        unit,
        drawHexShotAmmo(attackerId, unit, weaponId, weaponName, { mode }),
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
    const lob = lobs.get(weapon.weaponId);
    const pods = boardNarcPodModifiers(
      session.currentState.units,
      attackerId,
      coordToKey(hex),
      { id: weapon.weaponId, name: weapon.weaponName },
      {
        isIndirect: lob !== undefined,
        optionalRules: session.config.optionalRules,
      },
    );
    const added = [
      ...pods,
      ...directMortarModifiers(
        { id: weapon.weaponId, name: weapon.weaponName },
        lob !== undefined,
      ),
    ];
    const aim = {
      rules: session.currentState.rangedRules,
      attacker: added.length
        ? {
            ...base,
            damageModifiers: combineAttackModifiers(
              base.damageModifiers,
              added,
            ),
          }
        : base,
      range: distance,
      rangeBracket: getWeaponRangeBracket(distance, weaponRangeProfile(weapon)),
      minRange: weapon.minRange,
      weaponId: weapon.weaponId,
      // What lies between counts from the spotter.
      interveningTerrain: lob
        ? [
            ...interveningTerrainModifiers(
              lob.spotterLosResult?.interveningTerrainEffects ?? [],
            ),
            ...indirectFireModifiers(lob.resolution),
          ]
        : terrain,
    };
    const artillery = artilleryWeapon(weapon.weaponId, weapon.weaponName);
    const indirect =
      artillery && !flyer && firesIndirectly(artillery, distance);
    let toHit;
    // Gunnery and nothing else (ComputeToHit.java:1480-1484).
    if (targetKind === 'micro-bomb')
      toHit = {
        toHitNumber: gunnery,
        modifiers: [createBaseModifier(gunnery)],
      };
    else if (targetKind !== 'artillery')
      toHit = hexTargetToHit({
        ...aim,
        kind: targetKind,
        hex: tile,
        ...(flight && { flight }),
      });
    else if (homing) toHit = HOMING_TO_HIT;
    else if (flyer)
      toHit = flakToHit({
        attacker: base,
        weaponId: weapon.weaponId,
        range: distance,
        flak: flakAt(flyer),
        optionalRules: session.config.optionalRules,
      });
    else if (indirect)
      toHit = artilleryIndirectToHit({
        attacker: base,
        weaponId: weapon.weaponId,
        range: distance,
        adjusted: adjustedFire(session.events, attackerId, hex),
        optionalRules: session.config.optionalRules,
      });
    else if (artillery)
      toHit = artilleryDirectToHit({ ...aim, kind: artillery.kind });
    else return { ...named, blocked: NOT_ARTILLERY };
    const shell = artillery ? shotDamage(artillery, unit) : weapon.damage;
    // Only infantry can tell this missile from a standard one.
    const arrowCluster =
      artillery !== undefined &&
      !homing &&
      !flyer &&
      drawHexShotAmmo(attackerId, unit, weapon.weaponId, weapon.weaponName, {
        round,
      })?.some(({ event }) => isArrowClusterBin(event));
    const fired = arrowCluster ? 'cluster' : round;
    const lights = ignition(weapon);
    return {
      ...named,
      ...(lights === undefined ? {} : { ignition: lights }),
      shot: {
        ...named,
        damage: homing
          ? homingDamage(weapon.weaponId, weapon.weaponName, shell)
          : round && !arrowCluster
            ? roundDamage(round, shell)
            : shell,
        heat: weapon.heat,
        ...(weapon.guidance ? { guidance: weapon.guidance } : {}),
        ...(lob && { mode: weapon.mode }),
        toHitNumber: toHit.toHitNumber,
        // The order stands for the targeting phase of the next turn.
        ...(indirect && {
          landsTurn:
            session.currentState.turn + 1 + flightTurns(artillery, distance),
        }),
        modifiers: toHit.modifiers,
        ...(homing && { homing }),
        ...(fired && { round: fired }),
        ...(flyer && { flakTargetId: flyer.id }),
      },
    };
  });
  return {
    range: distance,
    weapons: [...weapons, ...supportOption(context)],
    strikes,
  };
}

/**
 * Declare the unit's fire at a hex. It ends the unit's fire unless the order
 * `keepsFiring`; then the hex is its first target and the weapons left may
 * shoot at others, as they may after artillery. A melee strike waits for the
 * melee phase, ends the unit's fire, and refuses to be ordered together with
 * `keepsFiring`: its limb must not fire afterwards. The torso and turrets turn
 * first when the order asks for it; one that cannot refuses the whole order.
 */
export function declareHexAttack(
  session: IGameSession,
  order: IHexAttackOrder,
  unitWeapons: readonly IWeapon[],
  grid: IHexGrid,
  tonnage?: number,
): IGameSession {
  assertActiveUnit(session, order.attackerId);
  const turned = turnToFire(session, order.attackerId, order);
  const { secondaryFacing, frontTurretFacing } = order;
  const unit = turned.currentState.units[order.attackerId];
  if (
    unit &&
    ((secondaryFacing !== undefined &&
      (unit.secondaryFacing ?? unit.facing) !== secondaryFacing) ||
      (frontTurretFacing !== undefined &&
        frontTurretFacingOf(unit) !== frontTurretFacing))
  )
    throw new GameplayActionRefused('This unit cannot turn that way now');
  const declared = appendHexAttack(turned, order, unitWeapons, grid, tonnage);
  return order.targetKind === 'artillery' || order.keepsFiring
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
  tonnage?: number,
): Log {
  const {
    attackerId,
    hex,
    targetKind,
    weaponIds,
    homing,
    round,
    homingTargetId,
    flakTargetId,
  } = order;
  const { units } = session.currentState;
  // An enemy in the fog is refused like one that does not exist, so the answer
  // cannot give it away.
  const mayName = (id: string): boolean => {
    const own = units[attackerId]?.side;
    const side = units[id]?.side;
    return (
      own !== undefined &&
      side !== undefined &&
      side !== own &&
      !isUnitHiddenFromViewer(
        buildViewerVisibility(
          { ...session, units: session.units ?? [] },
          grid,
          own,
        ),
        id,
      )
    );
  };
  if (homingTargetId !== undefined && (!homing || !mayName(homingTargetId)))
    throw new GameplayActionRefused('Homing rounds follow an enemy unit');
  if (flakTargetId !== undefined && !mayName(flakTargetId))
    throw new GameplayActionRefused(NOT_IN_THE_AIR);
  const preview = previewHexAttack({
    session,
    grid,
    attackerId,
    hex,
    targetKind,
    homing,
    round,
    flakTargetId,
    unitWeapons,
    chosenWeaponIds: weaponIds,
    tonnage,
  });
  const shots = weaponIds.map((id) => {
    const strike = preview.strikes.find((each) => each.id === id);
    if (strike) return strike.reasons.length ? undefined : strikeShot(strike);
    const shot = preview.weapons.find((weapon) => weapon.weaponId === id)?.shot;
    return shot && homingTargetId !== undefined
      ? { ...shot, homingTargetId }
      : shot;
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
