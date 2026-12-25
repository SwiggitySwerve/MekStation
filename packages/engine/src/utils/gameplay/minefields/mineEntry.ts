/**
 * What happens when a unit enters or falls in a mined hex, for the player's battle, hosted
 * matches, the computer player and the simulator. Each caller supplies an
 * `IMineHost` that records the outcome its own way; the dice, the targets and
 * the damage are decided here.
 */
import type {
  CombatLocation,
  IEmpMinefieldEffectAppliedPayload,
  IGameState,
  IHexCoordinate,
  IHexGrid,
  ILocationDamage,
  IMinefieldChangedPayload,
  IPendingPSR,
  IRepresentedMinefieldState,
  IUnitGameState,
} from '@/types/gameplay';

import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import {
  coordToKey,
  hexDistance,
  hexEquals,
  keyToCoord,
} from '@/utils/gameplay/hexMath';
import {
  isLegLocation,
  roll2d6,
  type D6Roller,
} from '@/utils/gameplay/hitLocation';
import { determinePhysicalHitLocation } from '@/utils/gameplay/physicalAttacks';
import { createLegDamagePSR } from '@/utils/gameplay/pilotingSkillRolls';
import { hasSPA } from '@/utils/gameplay/spaModifiers';
import { entryAt } from '@/utils/indexed';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import { isSmallUnit } from '../infantry/identity';
import { setOffEmp } from './empPulse';
import {
  blastInfantry,
  infantryFlies,
  infantryMineModifier,
  infantrySkims,
} from './infantryMines';
import {
  minefieldAfterDetonation,
  minefieldAt,
  type RepresentedMinefieldEntry,
} from './mineState';

export interface IMineHost {
  /** The live state; it changes as the host records outcomes. */
  readonly state: () => IGameState;
  readonly grid: IHexGrid;
  readonly d6Roller: D6Roller;
  readonly tonnageOf: (unitId: string) => number | undefined;
  /** One blow of damage to a 'Mech location; returns what it did. */
  readonly strikeMech: (
    unitId: string,
    location: CombatLocation,
    damage: number,
  ) => readonly Pick<ILocationDamage, 'location' | 'structureDamage'>[];
  /** After a unit's last blow: the 20+ damage check and its destruction. */
  readonly settleMech: (unitId: string) => void;
  /** One blow from the front on a vehicle's, ProtoMech's or platoon's own tables. */
  readonly strikeUnit: (
    unitId: string,
    damage: number,
    hex?: IHexCoordinate,
  ) => void;
  /** One inferno missile on a vehicle. */
  readonly infernoVehicle: (unitId: string) => void;
  /** A field's inferno missiles together on a platoon, squad or ProtoMech. */
  readonly infernoSalvo: (unitId: string, missiles: number) => void;
  /** The motive roll a mine makes a vehicle take, as from a side hit. */
  readonly shakeVehicleMotive: (unitId: string) => void;
  readonly queuePsr: (unitId: string, psr: IPendingPSR) => void;
  /**
   * Roll what a struck 'Mech owes at once. Left out, the rolls wait for the end
   * of the phase, as they do after a jump or a push.
   */
  readonly rollNow?: (unitId: string) => void;
  readonly emp: (effect: IEmpMinefieldEffectAppliedPayload) => void;
  readonly infernoHeat: (
    unitId: string,
    heat: number,
    hex: IHexCoordinate,
  ) => void;
  readonly changeMinefield: (payload: IMinefieldChangedPayload) => void;
}

type MineStep = {
  readonly kind: string;
  readonly from?: IHexCoordinate;
  readonly to?: IHexCoordinate;
  readonly terrainEntered?: string;
};

const DEFAULT_MINE_DETONATION_TARGET = 9;
const EAGLE_EYES_MINE_DETONATION_TARGET_MODIFIER = 2;
const FALL_MINE_DETONATION_TARGET = 12;
/** Damage comes in blows of five (TWGameManager.java:8152-8161). */
const MINE_CLUSTER = 5;
/** `Minefield.HOVER_WIGE_DETONATION_TARGET` (Minefield.java). */
const HOVER_WIGE_DETONATION_TARGET = 12;

/** A 'Mech on its own damage tables: vehicles and others carry `combatState`. */
function isMineableMech(unit: IUnitGameState | undefined): boolean {
  return (
    unit !== undefined &&
    unit.combatState === undefined &&
    isBattleMechLikeUnitType(unit.unitType)
  );
}

/** What one move has already met: a hex rolls once, a vibrabomb fires once. */
export interface IMinesMet {
  readonly rolledHexes: Set<string>;
  readonly firedVibrabombs: Set<string>;
}

export const noMinesMet = (): IMinesMet => ({
  rolledHexes: new Set(),
  firedVibrabombs: new Set(),
});

/** Whether the battle has a field, or a step enters a hex marked as mined. */
export function meetsMines(
  state: IGameState,
  grid: IHexGrid | undefined,
  steps: readonly MineStep[],
): boolean {
  if (Object.keys(state.minefields ?? {}).length > 0) return true;
  if (!grid) return false;
  return steps.some(
    ({ to, terrainEntered }) =>
      to !== undefined &&
      minefieldAt(state, grid, to, { isGroundEntry: true, terrainEntered }),
  );
}

/**
 * Set off the mines along a committed movement. Only a step that changes hex
 * enters one, and no die is drawn where there is no mine. A move walked in
 * parts passes the same `met` each time. Tells whether anything went off.
 */
export function enterMinedSteps(
  host: IMineHost,
  unitId: string,
  steps: readonly MineStep[],
  { rolledHexes, firedVibrabombs }: IMinesMet = noMinesMet(),
): boolean {
  let wentOff = false;
  for (const step of steps) {
    const { kind, from, to } = step;
    if (kind !== 'forward' && kind !== 'lateral' && kind !== 'jump') continue;
    if (!to || (from && hexEquals(from, to))) continue;
    if (host.state().units[unitId]?.destroyed) return wentOff;

    wentOff = fireVibrabombs(host, unitId, to, firedVibrabombs) || wentOff;

    const key = coordToKey(to);
    if (rolledHexes.has(key)) continue;
    const entry = {
      isGroundEntry: kind !== 'jump',
      terrainEntered: step.terrainEntered,
    };
    if (!minefieldAt(host.state(), host.grid, to, entry)) continue;
    rolledHexes.add(key);
    wentOff = enterMinedHex(host, unitId, to, entry) || wentOff;
  }
  return wentOff;
}

/**
 * One unit arriving in one hex, by movement or by being displaced. Tells
 * whether it set anything off.
 */
export function enterMinedHex(
  host: IMineHost,
  unitId: string,
  to: IHexCoordinate,
  entry: {
    readonly isGroundEntry?: boolean;
    readonly terrainEntered?: string;
  } = {},
): boolean {
  const unit = host.state().units[unitId];
  if (!unit) return false;
  const minefield = minefieldAt(host.state(), host.grid, to, {
    isGroundEntry: entry.isGroundEntry ?? true,
    terrainEntered: entry.terrainEntered,
  });
  // A unit in the air trips nothing (TWGameManager.java:7961-7964).
  if (!minefield || infantryFlies(unit) || isFlying(unit)) return false;
  // Any kind of unit sets an EMP mine off.
  if (minefield.effect === 'emp-effect') {
    return (
      minefield.stateMinefield !== undefined &&
      setOffEmp(host, unit, to, minefield.stateMinefield)
    );
  }
  if (hasOwnMineTable(unit)) {
    return enterMinedHexByNative(host, unit, to, minefield);
  }
  if (isSmallUnit(unit)) {
    return enterMinedHexByInfantry(host, unit, to, minefield);
  }
  if (!isMineableMech(unit)) return false;
  if (minefield.effect === 'active-ground-suppressed') return false;
  if (!detonates(unit, host.d6Roller, minefield.detonationTarget)) return false;

  setOffOnMech(host, unitId, to, minefield);
  host.rollNow?.(unitId);
  return true;
}

/**
 * A 'Mech that falls in a mined hex may set the field off, on 12 whatever else
 * applies (TWGameManager.java:25160-25162). Only the fields a unit steps into
 * can: not EMP or vibrabomb fields (:7988-7992), nor an active field, which
 * waits for a jump (:8050-8055). No piloting check is queued: the unit is down.
 */
export function fallIntoMinedHex(host: IMineHost, unitId: string): void {
  const unit = host.state().units[unitId];
  if (!unit || unit.destroyed || !isMineableMech(unit)) return;
  const minefield = minefieldAt(host.state(), host.grid, unit.position, {
    isGroundEntry: true,
  });
  if (
    minefield?.effect !== 'conventional-damage' &&
    minefield?.effect !== 'inferno-external-heat'
  ) {
    return;
  }
  if (roll2d6(host.d6Roller).total < FALL_MINE_DETONATION_TARGET) return;
  setOffOnMech(
    { ...host, queuePsr: () => undefined, settleMech: () => undefined },
    unitId,
    unit.position,
    minefield,
  );
}

/** The blast under a 'Mech, then what the detonation does to the field. */
function setOffOnMech(
  host: IMineHost,
  unitId: string,
  hex: IHexCoordinate,
  minefield: RepresentedMinefieldEntry,
): void {
  applyMinefieldToMech(host, unitId, hex, minefield);
  if (minefield.stateCoord && minefield.stateMinefield) {
    changeAfterDetonation(
      host,
      unitId,
      minefield.stateCoord,
      minefield.stateMinefield,
    );
  }
}

/**
 * A vehicle or a ProtoMech in a mined hex, as `TWGameManager.enterMinefield` at the pinned
 * MegaMek 48fcb2f64: a flying unit sets nothing off (:7964-7966), a jump only
 * an active field (:8051-8055), hover and WiGE need 12 whatever else applies
 * (:8058-8079), and the field's strength comes in blows of five on the front
 * table, for a vehicle followed by one motive roll as from a side (:8152-8171).
 * An inferno field delivers half its strength in missiles instead (:8127-8135).
 */
function enterMinedHexByNative(
  host: IMineHost,
  unit: IUnitGameState,
  to: IHexCoordinate,
  minefield: RepresentedMinefieldEntry,
): boolean {
  if (minefield.effect === 'active-ground-suppressed') return false;
  const burns = minefield.effect === 'inferno-external-heat';
  const triggered = skimsTheGround(unit)
    ? roll2d6(host.d6Roller).total >= HOVER_WIGE_DETONATION_TARGET
    : detonates(unit, host.d6Roller, minefield.detonationTarget);
  if (!triggered) return false;

  if (burns) {
    burnNative(host, unit, to, minefield);
  } else {
    blastNative(
      host,
      unit.id,
      Math.trunc(
        minefield.stateMinefield?.density ?? minefield.damagePerLeg ?? 0,
      ),
    );
  }

  if (minefield.stateCoord && minefield.stateMinefield) {
    changeAfterDetonation(
      host,
      unit.id,
      minefield.stateCoord,
      minefield.stateMinefield,
    );
  }
  return true;
}

/**
 * Infantry in a mined hex: the blast comes in blows of five on its own table
 * (TWGameManager.java:8082-8101,8152-8166).
 */
function enterMinedHexByInfantry(
  host: IMineHost,
  unit: IUnitGameState,
  to: IHexCoordinate,
  minefield: RepresentedMinefieldEntry,
): boolean {
  const inferno = minefield.effect === 'inferno-external-heat';
  if (!inferno && minefield.effect !== 'conventional-damage') return false;
  const triggered = infantrySkims(unit)
    ? roll2d6(host.d6Roller).total >= HOVER_WIGE_DETONATION_TARGET
    : detonates(unit, host.d6Roller, minefield.detonationTarget);
  if (!triggered) return false;
  const { stateCoord, stateMinefield } = minefield;
  if (inferno) {
    burnTogether(host, unit, to, minefield);
  } else {
    const strength = stateMinefield?.density ?? minefield.damagePerLeg ?? 0;
    blastInfantry(host, unit.id, to, Math.trunc(strength), MINE_CLUSTER);
  }
  if (stateCoord && stateMinefield) {
    changeAfterDetonation(host, unit.id, stateCoord, stateMinefield);
  }
  return true;
}

/** Whether a mine's blast strikes it on the table of its own family. */
function hasOwnMineTable({ combatState }: IUnitGameState): boolean {
  return combatState?.kind === 'vehicle' || combatState?.kind === 'proto';
}

/** Hover, WiGE and glider movement. */
function skimsTheGround({ combatState }: IUnitGameState): boolean {
  if (combatState?.kind === 'proto')
    return combatState.state.chassisType === ProtoChassis.GLIDER;
  if (combatState?.kind !== 'vehicle') return false;
  const { motionType } = combatState.state;
  return (
    motionType === GroundMotionType.HOVER ||
    motionType === GroundMotionType.WIGE
  );
}

/**
 * A VTOL is flying unless it is recorded as landed; a glider and an AirMek by
 * their altitude.
 */
function isFlying(unit: IUnitGameState): boolean {
  if (unit.isAirborne || (unit.lamAirMekAltitude ?? 0) > 0) return true;
  if (unit.combatState?.kind === 'proto')
    return (unit.combatState.state.altitude ?? 0) > 0;
  if (unit.combatState?.kind !== 'vehicle') return false;
  const { motionType, altitude } = unit.combatState.state;
  return motionType === GroundMotionType.VTOL
    ? altitude !== 0
    : (altitude ?? 0) > 0;
}

/** The field's strength in blows of five, then a vehicle's motive roll. */
function blastNative(host: IMineHost, unitId: string, strength: number): void {
  for (let left = strength; left > 0; left -= MINE_CLUSTER) {
    if (entryAt(host.state().units, unitId).destroyed) break;
    host.strikeUnit(unitId, Math.min(MINE_CLUSTER, left));
  }
  const unit = entryAt(host.state().units, unitId);
  if (!unit.destroyed && unit.combatState?.kind === 'vehicle') {
    host.shakeVehicleMotive(unitId);
  }
}

/** The entry's external heat is two for each missile. */
const missilesOf = ({ externalHeat = 0 }: RepresentedMinefieldEntry): number =>
  externalHeat / 2;

/** The field's missiles: on a vehicle one by one, and it takes no heat from them. */
function burnNative(
  host: IMineHost,
  unit: IUnitGameState,
  hex: IHexCoordinate,
  minefield: RepresentedMinefieldEntry,
): void {
  if (unit.combatState?.kind === 'proto') {
    burnTogether(host, unit, hex, minefield);
    return;
  }
  for (let left = missilesOf(minefield); left > 0; left -= 1) {
    if (entryAt(host.state().units, unit.id).destroyed) break;
    host.infernoVehicle(unit.id);
  }
  // Nothing else records that the field is now known to be there.
  host.infernoHeat(unit.id, 0, hex);
}

/**
 * The field's missiles together. The count waits on a squad or ProtoMech as heat, towards
 * the next three of the turn (`infernoTriples`).
 */
function burnTogether(
  host: IMineHost,
  { id, combatState }: IUnitGameState,
  hex: IHexCoordinate,
  minefield: RepresentedMinefieldEntry,
): void {
  const missiles = missilesOf(minefield);
  if (missiles <= 0) return;
  host.infernoSalvo(id, missiles);
  const waits = combatState?.kind === 'squad' || combatState?.kind === 'proto';
  host.infernoHeat(id, waits ? missiles : 0, hex);
}

function detonates(
  unit: IUnitGameState,
  d6Roller: D6Roller,
  baseTarget = DEFAULT_MINE_DETONATION_TARGET,
): boolean {
  const target =
    baseTarget +
    infantryMineModifier(unit) +
    (hasSPA(unit.abilities ?? [], 'eagle_eyes')
      ? EAGLE_EYES_MINE_DETONATION_TARGET_MODIFIER
      : 0);
  return roll2d6(d6Roller).total >= target;
}

function applyMinefieldToMech(
  host: IMineHost,
  unitId: string,
  hex: IHexCoordinate,
  minefield: RepresentedMinefieldEntry,
): void {
  if (minefield.effect === 'inferno-external-heat') {
    const heat = minefield.externalHeat ?? 0;
    if (!entryAt(host.state().units, unitId).destroyed && heat > 0) {
      host.infernoHeat(unitId, heat, hex);
    }
    return;
  }
  if (minefield.damagePerLeg) {
    blastMechLegs(host, unitId, minefield.damagePerLeg);
    return;
  }
  strikeByDensity(host, unitId, minefield.stateMinefield?.density ?? 0);
}

/** A conventional blast: the same damage to every leg. */
export function blastMechLegs(
  host: IMineHost,
  unitId: string,
  damage: number,
): void {
  if (damage <= 0 || !Number.isFinite(damage)) return;
  const legs: CombatLocation[] = ['left_leg', 'right_leg'];
  if (host.state().units[unitId]?.isTripod) legs.push('center_leg');
  for (const leg of legs) {
    const unit = host.state().units[unitId];
    if (!unit || unit.destroyed) break;
    strike(host, unitId, leg, damage);
  }
  host.settleMech(unitId);
}

/** One blow, and the piloting check a damaged leg structure owes. */
function strike(
  host: IMineHost,
  unitId: string,
  location: CombatLocation,
  damage: number,
): void {
  const struck = host.strikeMech(unitId, location, damage);
  if (entryAt(host.state().units, unitId).destroyed) return;
  const legStructureHit = struck.some(
    (hit) => isLegLocation(hit.location) && hit.structureDamage > 0,
  );
  if (legStructureHit) host.queuePsr(unitId, createLegDamagePSR(unitId));
}

function changeAfterDetonation(
  host: IMineHost,
  unitId: string,
  coord: IHexCoordinate,
  minefield: IRepresentedMinefieldState,
): void {
  const change = minefieldAfterDetonation({
    unitId,
    coord,
    minefield,
    d6Roller: host.d6Roller,
  });
  if (change) host.changeMinefield(change);
}

/** Vibrabombs go off by a 'Mech's weight, from its hex or from nearby. Tells whether one did. */
function fireVibrabombs(
  host: IMineHost,
  unitId: string,
  to: IHexCoordinate,
  fired: Set<string>,
): boolean {
  const unit = host.state().units[unitId];
  if (!unit || !isMineableMech(unit) || isFlying(unit)) return false;
  const tonnage = Math.trunc(host.tonnageOf(unitId) ?? Number.NaN);
  if (!Number.isFinite(tonnage)) return false;

  let wentOff = false;
  for (const [key, minefield] of Object.entries(
    host.state().minefields ?? {},
  )) {
    if (fired.has(key) || minefield.type !== 'vibrabomb') continue;
    if (minefield.detonated === true) continue;
    const setting = Math.trunc(minefield.setting ?? Number.NaN);
    const density = Math.trunc(minefield.density ?? Number.NaN);
    if (!(setting > 0) || !(density > 0) || tonnage <= setting - 10) continue;

    const mineCoord = keyToCoord(key);
    const distance = hexDistance(to, mineCoord);
    if (distance > Math.trunc((tonnage - setting) / 10)) continue;

    fired.add(key);
    wentOff = true;
    for (const target of vibrabombTargets(
      host.state(),
      unitId,
      mineCoord,
      distance === 0,
    )) {
      const struck = host.state().units[target];
      if (isSmallUnit(struck)) {
        blastInfantry(host, target, mineCoord, density, MINE_CLUSTER);
        continue;
      }
      const native = struck !== undefined && hasOwnMineTable(struck);
      (native ? blastNative : strikeByDensity)(host, target, density);
      // Every 'Mech it strikes, moving or not (TWGameManager.java:8498,8765).
      if (!native) host.rollNow?.(target);
    }
    changeAfterDetonation(host, unitId, mineCoord, minefield);
  }
  return wentOff;
}

/** The field's strength in blows of five on the kick table. */
function strikeByDensity(
  host: IMineHost,
  unitId: string,
  damage: number,
): void {
  for (let left = damage; left > 0; left -= MINE_CLUSTER) {
    const unit = host.state().units[unitId];
    if (!unit || unit.destroyed) break;
    const location = determinePhysicalHitLocation('kick', host.d6Roller, {
      isTripod: unit.isTripod,
    });
    strike(host, unitId, location, Math.min(MINE_CLUSTER, left));
  }
  host.settleMech(unitId);
}

/**
 * The 'Mech that set it off when it stands in the hex, and every 'Mech,
 * ProtoMech, ground vehicle and infantry unit there
 * (TWGameManager.java:8712-8780).
 */
function vibrabombTargets(
  state: IGameState,
  movingUnitId: string,
  mineCoord: IHexCoordinate,
  movingUnitInMineHex: boolean,
): readonly string[] {
  const targets = new Set<string>(movingUnitInMineHex ? [movingUnitId] : []);
  for (const [id, unit] of Object.entries(state.units)) {
    if (
      unit.destroyed ||
      !(isMineableMech(unit) || hasOwnMineTable(unit) || isSmallUnit(unit)) ||
      isFlying(unit) ||
      infantryFlies(unit) ||
      (id === movingUnitId && !movingUnitInMineHex) ||
      !hexEquals(unit.position, mineCoord)
    ) {
      continue;
    }
    targets.add(id);
  }
  return Array.from(targets);
}
