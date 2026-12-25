/**
 * The bombing order of an aircraft and what its bombs do. It is fire at hexes,
 * so it is declared, hidden and recorded as such (`hexAttack.ts`). The screen
 * and the order read `planBombing`. MegaMek 48fcb2f64.
 */
import type {
  BombingKind,
  IBombLoad,
  IGameSession,
  IHexAttackDeclaredPayload,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
  IWeaponAttackData,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import {
  FiringArc,
  GameEventType,
  GamePhase,
  MovementType,
  RangeBracket,
  TerrainType,
} from '@/types/gameplay';

import type { IBlastCell } from './blastShape';

import { bombBlast, scatteredHex } from './aerospace/bombBlast';
import {
  BOMB_TYPES,
  BOMBS,
  bombingBlockedReason,
  bombsOf,
  type IBombDrop,
} from './aerospace/bombs';
import { dropInferno } from './aerospace/infernoBomb';
import { airborneTerrainFeaturesFromSession } from './combatAirborneTerrain';
import { d6RollerFromDice, type DiceRoller } from './diceTypes';
import { struckInGroupsEvents } from './fallOnUnit';
import { createTerrainChangedEvent } from './gameEvents';
import { createEventBase } from './gameEvents/base';
import {
  assertActiveUnit,
  GameplayActionRefused,
} from './gameSessionActivation';
import { appendEvent, lockAttack } from './gameSessionCore';
import { isAirborneGameUnit } from './groundToGround';
import { cannotFireReason } from './hexAttack';
import { coordToKey, hexEquals } from './hexMath';
import { computeHexTargetTerrainChange } from './hexTarget';
import { layThunderMines } from './minefields/thunderMines';
import { hasGunneryAptitude, rollSkillCheck } from './naturalAptitude';
import { splitPhysicalDamageIntoClusters } from './physicalAttacks';
import { effectiveSessionGrid } from './sessionTerrain';
import { terrainFeaturesFromString } from './terrainEncoding';
import {
  buildWeaponAttackAttackerToHitState,
  combineAttackModifiers,
  targetHeights,
} from './toHit';
import { rangedTargetNumber } from './toHit/aggregation';
import { calculateToHit } from './toHit/calculate';
import { parseWaterDepth } from './waterDepth';

/** Hexes a Golden Goose takes off the drift (Scatter.java, CamOps p. 75). */
const GOLDEN_GOOSE_DRIFT = 2;

/** Off the number of a laser-guided bomb dropped on a marked unit. */
export const LASER_GUIDED_BONUS = 2;

/**
 * Whether the other side has a unit in the hex that TAG marked this turn; TAG
 * has fired by the time bombs fall (BombAttackHandler.java:158-181).
 */
const isMarked = (
  { currentState: { units } }: ICombatLog,
  hex: IHexCoordinate,
  side: IUnitGameState['side'],
): boolean =>
  Object.values(units).some(
    (unit) =>
      unit.tagDesignated === true &&
      unit.side !== side &&
      !unit.destroyed &&
      hexEquals(unit.position, hex),
  );

export interface IBombOrder {
  readonly attackerId: string;
  readonly bombing: BombingKind;
  /** The hexes in the order they are bombed. */
  readonly drops: readonly IBombDrop[];
}

export type BombingPlan =
  | {
      readonly ok: true;
      readonly toHitNumber: number;
      readonly declarations: readonly IHexAttackDeclaredPayload[];
    }
  | { readonly ok: false; readonly reason: string };

/**
 * The roll of every bomb of the run: 2 for bombing, the altitude from level
 * flight, 2 less for a Golden Goose (ComputeAeroAttackerToHitMods.java:
 * 243-252). A hex to bomb does not count as immobile (HexTarget.java:139-141).
 */
function bombingToHit(
  session: IGameSession,
  attacker: IUnitGameState,
  gunnery: number,
  bombing: BombingKind,
): Pick<IWeaponAttackData, 'modifiers'> & { readonly toHitNumber: number } {
  const base = buildWeaponAttackAttackerToHitState(
    attacker,
    gunnery,
    undefined,
    undefined,
    undefined,
    {
      terrainFeatures: airborneTerrainFeaturesFromSession(
        session,
        attacker.position,
      ),
    },
  );
  const altitude =
    attacker.combatState?.kind === 'aero'
      ? attacker.combatState.state.altitude
      : 0;
  const line = (name: string, value: number) => ({
    name,
    value,
    source: 'other' as const,
  });
  const lines = [
    line('Bombing', 2),
    ...(bombing === 'altitude-bomb' ? [line('Altitude', altitude)] : []),
    ...(attacker.abilities?.includes('golden_goose')
      ? [line('Golden Goose', -2)]
      : []),
  ];
  const { modifiers } = calculateToHit({
    rules: session.currentState.rangedRules,
    attacker: {
      ...base,
      damageModifiers: combineAttackModifiers(base.damageModifiers, lines),
    },
    target: {
      movementType: MovementType.Stationary,
      hexesMoved: 0,
      prone: false,
      immobile: false,
      partialCover: false,
    },
    rangeBracket: RangeBracket.Short,
    range: 0,
  });
  const recorded = modifiers.map(({ name, value, source, description }) => ({
    name,
    value,
    source,
    description,
  }));
  return { modifiers: recorded, toHitNumber: rangedTargetNumber(recorded) };
}

/** What the run would be declared as, or why it cannot be flown. */
export function planBombing(
  session: IGameSession,
  { attackerId, bombing, drops }: IBombOrder,
): BombingPlan {
  const refused = (reason: string): BombingPlan => ({ ok: false, reason });
  const attacker = session.currentState.units[attackerId];
  const gunnery = session.units.find(({ id }) => id === attackerId)?.gunnery;
  const idle = cannotFireReason(session, attackerId);
  if (idle || !attacker || gunnery === undefined)
    return refused(idle ?? 'This unit cannot fire');
  const blocked = bombingBlockedReason(attacker, bombing, drops);
  if (blocked) return refused(blocked);
  const toHit = bombingToHit(session, attacker, gunnery, bombing);
  const shots = (load: IBombLoad): readonly IWeaponAttackData[] =>
    BOMB_TYPES.flatMap((type) =>
      Array.from({ length: bombsOf(load, type) }, () => ({
        ...BOMBS[type],
        heat: 0,
        ...toHit,
      })),
    );
  return {
    ok: true,
    toHitNumber: toHit.toHitNumber,
    declarations: drops.map(({ hex: { q, r }, ...load }) => ({
      attackerId,
      hex: { q, r },
      targetKind: bombing,
      range: 0,
      weaponAttacks: shots(load),
    })),
  };
}

/** Declare the run and lock the aircraft: it fires at nothing else. */
export function declareBombing(
  session: IGameSession,
  order: IBombOrder,
): IGameSession {
  assertActiveUnit(session, order.attackerId);
  const plan = planBombing(session, order);
  if (!plan.ok) throw new GameplayActionRefused(plan.reason);
  const declared = plan.declarations.reduce(
    (board, payload) =>
      appendEvent(board, {
        ...createEventBase(
          board.id,
          board.events.length,
          GameEventType.HexAttackDeclared,
          board.currentState.turn,
          GamePhase.WeaponAttack,
          order.attackerId,
        ),
        payload,
      }),
    session,
  );
  return lockAttack(declared, order.attackerId);
}

const terrainAt = (grid: IHexGrid, hex: IHexCoordinate) =>
  terrainFeaturesFromString(grid.hexes.get(coordToKey(hex))?.terrain ?? '');

/** The levels the unit fills; a 'Mech or a ProtoMech stands in the water. */
function levelsOf(
  unit: IUnitGameState,
  grid: IHexGrid,
): { readonly low: number; readonly high: number } {
  const tile = grid.hexes.get(coordToKey(unit.position));
  const wades = !unit.combatState || unit.combatState.kind === 'proto';
  const { elevation, height } = targetHeights(unit);
  const low =
    (tile?.elevation ?? 0) +
    elevation -
    (wades ? parseWaterDepth(tile?.terrain ?? '') : 0);
  return { low, high: low + height };
}

/** Everyone on the ground in a hex, friends too. */
const unitsOnGround = (
  { currentState }: ICombatLog,
  hex: IHexCoordinate,
): readonly IUnitGameState[] =>
  Object.values(currentState.units).filter(
    (unit) =>
      hexEquals(unit.position, hex) &&
      !unit.destroyed &&
      !unit.hasRetreated &&
      !unit.hasEjected &&
      !isAirborneGameUnit(unit),
  );

/** Everyone in a hex the blast reaches, each of them once. */
function reachedUnits(
  session: ICombatLog,
  { hex, level }: IBlastCell,
  grid: IHexGrid,
  struck: ReadonlySet<string>,
): readonly IUnitGameState[] {
  return unitsOnGround(session, hex).filter((unit) => {
    if (struck.has(unit.id)) return false;
    const { low, high } = levelsOf(unit, grid);
    return low <= level && level <= high;
  });
}

/**
 * The bomb goes off: woods and buildings first, then every unit from the front
 * or the back, in groups of 5; each trooper of a squad takes all of it
 * (TWGameManager.java:32093-32262, AreaEffectHelper.java:479-745).
 */
function explode<Log extends ICombatLog>(
  start: Log,
  sourceId: string,
  type: (typeof BOMB_TYPES)[number],
  center: IHexCoordinate,
  grid: IHexGrid,
  diceRoller: DiceRoller,
): Log {
  const d6Roller = d6RollerFromDice(diceRoller);
  const struck = new Set<string>();
  let session = start;
  const board = () => effectiveSessionGrid(session, grid) ?? grid;
  for (const place of bombBlast(type, center, board())) {
    const { hex, level, damage, toBuilding } = place;
    const ground = board().hexes.get(coordToKey(hex));
    if (!ground) continue;
    const features = terrainAt(board(), hex);
    const building = features.find((it) => it.type === TerrainType.Building);
    const step = level - ground.elevation;
    for (const kind of ['woods', 'building'] as const) {
      const reached =
        kind === 'woods'
          ? step === 0
          : building && step >= 0 && step < building.level;
      const change =
        reached &&
        computeHexTargetTerrainChange({
          grid: board(),
          hex,
          kind,
          damage: damage * (kind === 'woods' ? 2 : toBuilding),
          attackerId: sourceId,
        });
      if (change)
        session = appendEvent(
          session,
          createTerrainChangedEvent(
            session.id,
            session.events.length,
            session.currentState.turn,
            GamePhase.WeaponAttack,
            change,
          ),
        );
    }
    for (const unit of reachedUnits(session, place, board(), struck)) {
      struck.add(unit.id);
      const arc = d6Roller() <= 3 ? FiringArc.Front : FiringArc.Rear;
      session = struckInGroupsEvents(
        session,
        {
          targetId: unit.id,
          sourceId,
          groups:
            unit.combatState?.kind === 'squad'
              ? [damage]
              : splitPhysicalDamageIntoClusters(damage),
          arc,
          fromFront: arc === FiringArc.Front,
          table: 'normal',
          // Only a building shelters a platoon from the bomblets.
          areaEffect: type === 'cluster' && !building ? 'open' : 'terrain',
        },
        { d6Roller, grid: board() },
      ).reduce(appendEvent, session);
    }
  }
  return session;
}

/**
 * One bomb of a run: its own roll and, on a miss, its own drift, as far as the
 * roll fell short (BombAttackHandler.java:140-370).
 */
export function resolveBomb<Log extends ICombatLog>(
  start: Log,
  declared: IHexAttackDeclaredPayload & { readonly targetKind: BombingKind },
  shot: IWeaponAttackData,
  diceRoller: DiceRoller,
  grid: IHexGrid | undefined,
): Log {
  const { attackerId, hex, targetKind } = declared;
  const attacker = start.currentState.units[attackerId];
  const type = BOMB_TYPES.find(
    (each) => BOMBS[each].weaponId === shot.weaponId,
  );
  if (!attacker || !type || !grid) return start;
  const roll = rollSkillCheck(
    diceRoller,
    hasGunneryAptitude(attacker.abilities),
  ).total;
  const guided = type === 'laserGuided' && isMarked(start, hex, attacker.side);
  const toHitNumber =
    (shot.toHitNumber ?? 0) - (guided ? LASER_GUIDED_BONUS : 0);
  const hit = roll >= toHitNumber;
  const flight =
    attacker.combatState?.kind === 'aero'
      ? attacker.combatState.state.flight
      : undefined;
  const passed = flight?.path.findIndex((flown) => hexEquals(flown, hex)) ?? -1;
  const drift = Math.max(
    0,
    Math.max(2, toHitNumber) -
      roll -
      (attacker.abilities?.includes('golden_goose') ? GOLDEN_GOOSE_DRIFT : 0),
  );
  const fell = hit
    ? hex
    : scatteredHex(
        hex,
        targetKind,
        flight?.facings[passed] ?? attacker.facing,
        drift,
        d6RollerFromDice(diceRoller),
      );
  const landed = grid.hexes.has(coordToKey(fell)) ? fell : undefined;
  const session = appendEvent(start, {
    ...createEventBase(
      start.id,
      start.events.length,
      GameEventType.HexAttackResolved,
      start.currentState.turn,
      GamePhase.WeaponAttack,
      attackerId,
    ),
    payload: {
      attackerId,
      hex,
      targetKind,
      weaponId: shot.weaponId,
      weaponName: shot.weaponName,
      roll,
      toHitNumber,
      hit,
      damage: landed ? shot.damage : 0,
      heat: 0,
      shotsFired: 1,
      ...(!hit && landed ? { landed: { q: landed.q, r: landed.r } } : {}),
    },
  });
  if (!landed) return session;
  if (type === 'inferno')
    return dropInferno(
      session,
      attackerId,
      landed,
      unitsOnGround(session, landed),
      grid,
      diceRoller,
    );
  if (type === 'thunder')
    return layThunderMines(session, landed, attackerId, grid);
  return explode(session, attackerId, type, landed, grid, diceRoller);
}
