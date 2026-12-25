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
  isFuelAir,
  type BombType,
  type IBombDrop,
} from './aerospace/bombs';
import {
  fuelAirAftermath,
  fuelAirShare,
  killInfantryByFuelAir,
} from './aerospace/fuelAirBomb';
import { dropInferno } from './aerospace/infernoBomb';
import { builtClass } from './buildingShelter';
import { airborneTerrainFeaturesFromSession } from './combatAirborneTerrain';
import { skillsInBattle } from './crewSeats';
import { isMarkedFor } from './designatorMarkers';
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
import { cannotFireReason, type IHexFireLog } from './hexAttack';
import { coordToKey, hexEquals, hexNeighbors } from './hexMath';
import { computeHexTargetTerrainChange } from './hexTarget';
import { dropThroughIce } from './iceBreak';
import { isFuelTankFeature } from './lineOfSight.terrain';
import { layMines, THUNDER_DENSITY } from './minefields/scatteredMines';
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
import { unitWaterDepth } from './unitInWater';

/** Hexes a Golden Goose takes off the drift (Scatter.java, CamOps p. 75). */
const GOLDEN_GOOSE_DRIFT = 2;

/** Off the number of a laser-guided bomb dropped on a marked unit. */
const LASER_GUIDED_BONUS = 2;

/** What the bomb needs on 2d6; `marked` when TAG marks an enemy in the hex. */
export const bombNeeds = (
  type: BombType,
  toHitNumber: number,
  marked: boolean,
): number =>
  type === 'laserGuided' && marked
    ? toHitNumber - LASER_GUIDED_BONUS
    : toHitNumber;

/**
 * Whether a friend's TAG marked an enemy in the hex; it fires before bombs fall
 * (BombAttackHandler.java:158-181).
 */
const isMarked = (
  { currentState: { units } }: ICombatLog,
  hex: IHexCoordinate,
  side: IUnitGameState['side'],
): boolean =>
  Object.values(units).some(
    (unit) => isMarkedFor(unit, side) && hexEquals(unit.position, hex),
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
  session: IHexFireLog,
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
  session: IHexFireLog,
  { attackerId, bombing, drops }: IBombOrder,
): BombingPlan {
  const refused = (reason: string): BombingPlan => ({ ok: false, reason });
  const attacker = session.currentState.units[attackerId];
  const { gunnery } = skillsInBattle(session, attackerId);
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
  return lockAttack(appendBombing(session, order), order.attackerId);
}

/** Add a checked run to a log, one declaration for each hex. */
export function appendBombing<Log extends IHexFireLog>(
  session: Log,
  order: IBombOrder,
): Log {
  const plan = planBombing(session, order);
  if (!plan.ok) throw new GameplayActionRefused(plan.reason);
  return plan.declarations.reduce(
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
}

const terrainAt = (grid: IHexGrid, hex: IHexCoordinate) =>
  terrainFeaturesFromString(grid.hexes.get(coordToKey(hex))?.terrain ?? '');

/** The levels the unit fills. */
function levelsOf(
  unit: IUnitGameState,
  grid: IHexGrid,
): { readonly low: number; readonly high: number } {
  const tile = grid.hexes.get(coordToKey(unit.position));
  const { elevation, height } = targetHeights(unit);
  const low = (tile?.elevation ?? 0) + elevation - unitWaterDepth(grid, unit);
  return { low, high: low + height };
}

type UnitStates = ICombatLog['currentState']['units'];

/** Everyone still in the battle who is on or just over the hex. */
function unitsIn(
  units: UnitStates,
  hex: IHexCoordinate,
): readonly IUnitGameState[] {
  return Object.values(units).filter(
    (unit) =>
      hexEquals(unit.position, hex) &&
      !unit.destroyed &&
      !unit.hasRetreated &&
      !unit.hasEjected &&
      !isAirborneGameUnit(unit),
  );
}

/**
 * The level the bomb goes off at: the ground or, in a building's hex, the
 * level of the first enemy no more than one above the roof
 * (TWGameManager.java:32355-32371).
 */
function impactLevel(
  units: UnitStates,
  sourceId: string,
  hex: IHexCoordinate,
  grid: IHexGrid,
): number | undefined {
  const roof = terrainAt(grid, hex).find(
    (it) => it.type === TerrainType.Building && !isFuelTankFeature(it),
  )?.level;
  if (roof === undefined) return undefined;
  const side = units[sourceId]?.side;
  const ground = grid.hexes.get(coordToKey(hex))?.elevation ?? 0;
  const above = unitsIn(units, hex)
    .filter((unit) => unit.side !== side)
    .map((unit) => targetHeights(unit).elevation)
    .find((elevation) => elevation <= roof + 1);
  return ground + (above ?? 0);
}

/** Everyone in a hex the blast reaches, friends too, each of them once. */
function reachedUnits(
  units: UnitStates,
  { hex, level }: IBlastCell,
  grid: IHexGrid,
  struck: ReadonlySet<string>,
): readonly IUnitGameState[] {
  return unitsIn(units, hex).filter((unit) => {
    const { low, high } = levelsOf(unit, grid);
    return !struck.has(unit.id) && low <= level && level <= high;
  });
}

/** Whom of `units` a squad's bomb on this hex would harm, and how much. */
export function unitsUnderMicroBomb(
  units: UnitStates,
  sourceId: string,
  hex: IHexCoordinate,
  grid: IHexGrid,
): readonly { readonly unitId: string; readonly damage: number }[] {
  const from = impactLevel(units, sourceId, hex, grid);
  return bombBlast('he', hex, grid, from).flatMap((place) =>
    reachedUnits(units, place, grid, new Set()).map(({ id }) => ({
      unitId: id,
      damage: place.damage,
    })),
  );
}

/**
 * The bomb goes off: woods and buildings first, then every unit from the front
 * or the back, in groups of 5; each trooper of a squad takes all of it
 * (TWGameManager.java:32093-32262, AreaEffectHelper.java:479-745). A building
 * built light takes half as much again from a fuel-air bomb, and that bomb lights
 * hexes, clears mines and kills infantry.
 */
function explode<Log extends ICombatLog>(
  start: Log,
  sourceId: string,
  type: BombType,
  center: IHexCoordinate,
  grid: IHexGrid,
  diceRoller: DiceRoller,
): Log {
  const d6Roller = d6RollerFromDice(diceRoller);
  const struck = new Set<string>();
  let session = start;
  const board = () => effectiveSessionGrid(session, grid) ?? grid;
  const from = impactLevel(
    session.currentState.units,
    sourceId,
    center,
    board(),
  );
  const fuelAir = isFuelAir(type);
  const share = fuelAir ? fuelAirShare(session) : 1;
  const seared = new Set<string>();
  for (const place of bombBlast(type, center, board(), from)) {
    const { hex, level, toBuilding } = place;
    const damage = Math.ceil(place.damage * share);
    const ground = board().hexes.get(coordToKey(hex));
    if (!ground) continue;
    const features = terrainAt(board(), hex);
    const building = features.find((it) => it.type === TerrainType.Building);
    const step = level - ground.elevation;
    const factor = building?.constructionFactor;
    const builtLight =
      factor !== undefined && builtClass(session.events, hex, factor) === 1;
    const againstBuilding = fuelAir && builtLight ? 1.5 : 1;
    for (const kind of ['woods', 'ice', 'building'] as const) {
      const reached =
        kind === 'building'
          ? building && step >= 0 && step < building.level
          : step === 0;
      const change =
        reached &&
        computeHexTargetTerrainChange({
          grid: board(),
          hex,
          kind,
          damage: Math.ceil(
            damage * (kind === 'building' ? toBuilding * againstBuilding : 2),
          ),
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
      if (change && kind === 'ice')
        session = dropThroughIce(session, hex, { d6Roller, grid });
    }
    for (const unit of reachedUnits(
      session.currentState.units,
      place,
      board(),
      struck,
    )) {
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
    if (fuelAir && !seared.has(coordToKey(hex))) {
      seared.add(coordToKey(hex));
      session = fuelAirAftermath(session, hex, sourceId, board(), d6Roller);
    }
  }
  return fuelAir
    ? killInfantryByFuelAir(
        session,
        center,
        from ?? board().hexes.get(coordToKey(center))?.elevation ?? 0,
        sourceId,
        board(),
        d6Roller,
      )
    : session;
}

/** The roll for a bomb. */
function bombRoll(
  attacker: IUnitGameState,
  { toHitNumber = 0 }: IWeaponAttackData,
  diceRoller: DiceRoller,
) {
  const roll = rollSkillCheck(
    diceRoller,
    hasGunneryAptitude(attacker.abilities),
  ).total;
  return { roll, toHitNumber, hit: roll >= toHitNumber };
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
  const { hex, targetKind } = declared;
  const attacker = start.currentState.units[declared.attackerId];
  const type = BOMB_TYPES.find(
    (each) => BOMBS[each].weaponId === shot.weaponId,
  );
  if (!attacker || !type || !grid) return start;
  const rolled = bombRoll(
    attacker,
    {
      ...shot,
      toHitNumber: bombNeeds(
        type,
        shot.toHitNumber ?? 0,
        isMarked(start, hex, attacker.side),
      ),
    },
    diceRoller,
  );
  const flight =
    attacker.combatState?.kind === 'aero'
      ? attacker.combatState.state.flight
      : undefined;
  const passed = flight?.path.findIndex((flown) => hexEquals(flown, hex)) ?? -1;
  const drift = Math.max(
    0,
    Math.max(2, rolled.toHitNumber) -
      rolled.roll -
      (attacker.abilities?.includes('golden_goose') ? GOLDEN_GOOSE_DRIFT : 0),
  );
  const fell = rolled.hit
    ? hex
    : scatteredHex(
        hex,
        targetKind,
        flight?.facings[passed] ?? attacker.facing,
        drift,
        d6RollerFromDice(diceRoller),
      );
  return burst(
    start,
    declared,
    shot,
    { ...rolled, type, fell },
    diceRoller,
    grid,
  );
}

/**
 * The bomb of a flying squad: a high-explosive one, however many troopers are
 * left. A miss puts it into a hex next door (MicroBombHandler.java:75-170).
 */
export function resolveMicroBomb<Log extends ICombatLog>(
  start: Log,
  declared: IHexAttackDeclaredPayload & { readonly targetKind: 'micro-bomb' },
  shot: IWeaponAttackData,
  diceRoller: DiceRoller,
  grid: IHexGrid | undefined,
): Log {
  const { attackerId, hex } = declared;
  const attacker = start.currentState.units[attackerId];
  if (!attacker || !grid) return start;
  const rolled = bombRoll(attacker, shot, diceRoller);
  const fell = rolled.hit
    ? hex
    : scatteredHex(
        hex,
        'dive-bomb',
        attacker.facing,
        1,
        d6RollerFromDice(diceRoller),
      );
  return burst(
    start,
    declared,
    shot,
    { ...rolled, type: 'he', fell },
    diceRoller,
    grid,
  );
}

/** Record where the bomb fell and let it go off, unless it left the map. */
function burst<Log extends ICombatLog>(
  start: Log,
  { attackerId, hex, targetKind }: IHexAttackDeclaredPayload,
  shot: IWeaponAttackData,
  bomb: ReturnType<typeof bombRoll> & {
    readonly type: (typeof BOMB_TYPES)[number];
    readonly fell: IHexCoordinate;
  },
  diceRoller: DiceRoller,
  grid: IHexGrid,
): Log {
  const { roll, toHitNumber, hit, type, fell } = bomb;
  const landed = grid.hexes.has(coordToKey(fell)) ? fell : undefined;
  const share = isFuelAir(type) ? fuelAirShare(start) : 1;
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
      damage: landed ? Math.ceil(shot.damage * share) : 0,
      heat: 0,
      shotsFired: 1,
      ...(!hit && landed ? { landed: { q: landed.q, r: landed.r } } : {}),
    },
  });
  if (!landed || share === 0) return session;
  if (type === 'inferno')
    return dropInferno(
      session,
      attackerId,
      landed,
      unitsIn(session.currentState.units, landed),
      grid,
      diceRoller,
    );
  if (type === 'thunder')
    return layMines(session, [landed, ...hexNeighbors(landed)], {
      density: THUNDER_DENSITY,
      sourceUnitId: attackerId,
      grid,
    });
  return explode(session, attackerId, type, landed, grid, diceRoller);
}
