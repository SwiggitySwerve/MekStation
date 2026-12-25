import type {
  GamePhase,
  IGameCreatedPayload,
  IGameState,
  Facing,
  IEnvironmentalConditions,
  IGameEvent,
  IHexGrid,
  IPilotHitPayload,
  IUnitEjectedPayload,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { CockpitType } from '@/types/construction/CockpitType';
import { GameEventType } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { AUTO_EJECT_OFF } from './autoEjectOff';
import { isRepresentedAerospaceAirborne } from './combatAirborne';
import { crewRoster } from './crewSeats';
import { PILOT_DEATH_WOUND_THRESHOLD } from './damage/constants';
import { resolvePilotConsciousnessCheck } from './damage/pilot';
import { defaultD6Roller, roll2d6, type D6Roller } from './diceTypes';
import { foliageLevel } from './foliage';
import { createPilotHitEvent, createUnitEjectedEvent } from './gameEvents';
import { hexNeighbor } from './hexMath';
import { maximumBuildingHeight } from './lineOfSight.terrain';
import { UNIT_QUIRK_IDS, hasQuirk } from './quirkModifiers/catalog';
import { createGridFromHexTerrain, terrainFeaturesAt } from './sessionTerrain';
import { rerollWithEdge } from './spaModifiers/edgeTriggers';
import { applyTerrainOverridesToGrid } from './terrainState';
import { getUnitOperability } from './unitOperability';

/**
 * A torso-mounted cockpit has no ejection seat, and neither has a unit with No
 * Ejection System (MegaMek 48fcb2f64 Mek.java:4691, Tank.java:3127,
 * Aero.java:3056). A platoon or a battle armor squad has no pilot to eject.
 */
export function hasEjectionSystem(
  unit:
    | Pick<IUnitGameState, 'cockpitType' | 'combatState' | 'unitQuirks'>
    | undefined,
): boolean {
  return (
    unit?.combatState?.kind !== 'platoon' &&
    unit?.combatState?.kind !== 'squad' &&
    unit?.cockpitType !== CockpitType.TORSO_MOUNTED &&
    !hasQuirk(unit?.unitQuirks ?? [], UNIT_QUIRK_IDS.NO_EJECTION)
  );
}

/** Crews of these fly in a craft too large for the one roll below. */
const LARGE_CRAFT: readonly (string | undefined)[] = [
  UnitType.SMALL_CRAFT,
  UnitType.DROPSHIP,
  UnitType.JUMPSHIP,
  UnitType.WARSHIP,
  UnitType.SPACE_STATION,
];

/**
 * Only the pilot of a 'Mech or a fighter rolls. Every other crew climbs out
 * unhurt (TWGameManager.java:30047,30213).
 */
function rollsToEject(unit: IUnitGameState): boolean {
  const kind = unit.combatState?.kind;
  return (
    kind === undefined ||
    (kind === 'aero' && !LARGE_CRAFT.includes(unit.unitType))
  );
}

/** What the hex behind the unit adds (TWGameManager.java:30626-30655). */
function landingModifier(
  unit: IUnitGameState,
  grid: IHexGrid | undefined,
): number {
  if (isRepresentedAerospaceAirborne(unit)) return 0;
  const behind = hexNeighbor(unit.position, ((unit.facing + 3) % 6) as Facing);
  const features = terrainFeaturesAt(grid, behind);
  const has = (type: TerrainType): boolean =>
    features.some((feature) => feature.type === type);
  const frozen =
    has(TerrainType.Ice) || features.some((feature) => feature.isFrozen);
  const wet = features.some(
    (feature) => feature.type === TerrainType.Water && feature.level > 0,
  );
  if (wet && !frozen) return -1;
  if (has(TerrainType.Rough) || has(TerrainType.Rubble)) return 0;
  if (has(TerrainType.LightWoods)) return 2;
  if (has(TerrainType.HeavyWoods)) return 3;
  const jungle = features.find(({ type }) => type === TerrainType.Jungle);
  if (jungle) return 2 * foliageLevel(jungle) + 1;
  // Clear ground, and equally a pilot who lands off the board.
  return maximumBuildingHeight(features) || -2;
}

/** Gravity, air and weather (TWGameManager.java:30657-30695). */
function conditionsModifier(
  conditions: IEnvironmentalConditions | undefined,
): number {
  if (!conditions) return 0;
  const { atmosphere, gravity, wind } = conditions;
  const pull = gravity === 0 ? 3 : gravity < 0.8 || gravity > 1.2 ? 2 : 0;
  const air = atmosphere === 'vacuum' ? 3 : atmosphere === 'trace' ? 2 : 0;
  return pull + air + (wind === 'strong' ? 2 : 0);
}

/** The piloting roll to leave unhurt (TWGameManager.java:30584-30697). */
export function ejectionTargetNumber(
  unit: IUnitGameState,
  battle: Pick<IEjectionInput, 'grid' | 'conditions' | 'reason'>,
): number {
  const headLost = unit.combatState
    ? 0
    : Math.max(
        0,
        (unit.startingInternalStructure?.head ?? 0) -
          (unit.structure.head ?? 0),
      );
  return (
    (unit.piloting ?? 5) +
    (unit.prone ? 5 : 0) +
    (unit.pilotConscious ? 0 : 3) +
    (battle.reason === 'automatic' ? 1 : 0) +
    (unit.combatState?.kind === 'aero' && unit.combatState.state.outOfControl
      ? 5
      : 0) +
    headLost +
    landingModifier(unit, battle.grid) +
    conditionsModifier(battle.conditions)
  );
}

/**
 * Hits for a failed roll: none for a miss by one, else the margin, halved for
 * a 'MechWarrior, and one more with Difficult Ejection
 * (TWGameManager.java:30104-30114).
 */
function ejectionHits(unit: IUnitGameState, margin: number): number {
  if (margin <= 1) return 0;
  return (
    (unit.combatState ? margin : Math.floor(margin / 2)) +
    (hasQuirk(unit.unitQuirks ?? [], UNIT_QUIRK_IDS.DIFFICULT_EJECT) ? 1 : 0)
  );
}

export interface IEjectionInput {
  readonly reason: IUnitEjectedPayload['reason'];
  readonly turn: number;
  readonly grid?: IHexGrid;
  readonly conditions?: IEnvironmentalConditions;
  readonly d6Roller?: D6Roller;
}

export interface IEjection {
  readonly ejected: IUnitEjectedPayload;
  /** The hits of a bad ejection. The unit is empty whatever the roll. */
  readonly pilotHit?: IPilotHitPayload;
}

/**
 * One crew leaving its unit, for a player's battle, a hosted one and the
 * simulator alike. Undefined when it has left already or has no seat.
 */
export function resolveEjection(
  unit: IUnitGameState,
  input: IEjectionInput,
): IEjection | undefined {
  if (!getUnitOperability(unit).onField || !hasEjectionSystem(unit))
    return undefined;
  const { d6Roller = defaultD6Roller, reason, turn } = input;
  if (!rollsToEject(unit))
    return { ejected: { unitId: unit.id, turn, reason } };

  const targetNumber = ejectionTargetNumber(unit, input);
  const first = roll2d6(d6Roller).total;
  const reroll =
    first < targetNumber
      ? rerollWithEdge(unit, 'edge_when_eject_fails', d6Roller)
      : undefined;
  const total = reroll?.roll ?? first;
  const ejected = {
    unitId: unit.id,
    turn,
    reason,
    targetNumber,
    ...reroll,
    roll: total,
    ...(reroll ? { edgeSupersededRoll: first } : {}),
  };
  const edgePointsRemaining =
    reroll?.edgePointsRemaining ?? unit.edgePointsRemaining;
  const wounds = ejectionHits(unit, targetNumber - total);
  if (wounds === 0) return { ejected };

  const totalWounds = unit.pilotWounds + wounds;
  const check = resolvePilotConsciousnessCheck(
    totalWounds,
    wounds,
    unit.abilities ?? [],
    d6Roller,
    unit.pilotToughness,
    {
      edgePointsRemaining,
      turn,
      unitId: unit.id,
      pilotConscious: unit.pilotConscious,
      crew: crewRoster(unit),
    },
  );
  return {
    ejected,
    pilotHit: {
      unitId: unit.id,
      wounds,
      totalWounds,
      source: 'ejection',
      consciousnessCheckRequired: check.consciousnessCheckRequired,
      consciousnessCheckPassed:
        totalWounds < PILOT_DEATH_WOUND_THRESHOLD &&
        unit.pilotConscious &&
        (check.conscious ?? true),
      knockedOutRoles: check.knockedOutRoles,
      pilotExtraHits: check.pilotExtraHits,
      edgeReroll: check.edgeReroll,
      edgeSuperseded: check.edgeSuperseded,
      edgeTrigger: check.edgeTrigger,
      edgePointsRemaining: check.edgePointsRemaining,
    },
  };
}

/**
 * Whether the seat of this unit fires by itself: that of a 'Mech without CASE
 * when something explodes inside it (Game.java:1541-1549,
 * TWDamageManager.java:780-787), and that of a fighter also when its structure
 * is gone (TWDamageManager.java:1371-1376, :1477-1483). The pilot must be
 * aboard.
 */
export function hasAutomaticSeat(
  unit: IUnitGameState,
  optionalRules: readonly string[] | undefined,
): boolean {
  return (
    unit.autoEject === true &&
    !optionalRules?.includes(AUTO_EJECT_OFF) &&
    getUnitOperability(unit).onField &&
    hasEjectionSystem(unit)
  );
}

/** The optional rules the battle opened with. */
export function recordedRules(
  events: readonly IGameEvent[],
): readonly string[] | undefined {
  const [opening] = events;
  return opening?.type === GameEventType.GameCreated
    ? (opening.payload as IGameCreatedPayload).config.optionalRules
    : undefined;
}

/** The ground and the weather the battle recorded, as they are now. */
export function recordedBattlefield(
  events: readonly IGameEvent[],
  state: Pick<IGameState, 'terrainOverrides'>,
): Pick<IEjectionInput, 'conditions' | 'grid'> {
  const [opening] = events;
  if (opening?.type !== GameEventType.GameCreated) return {};
  const { config, hexTerrain } = opening.payload as IGameCreatedPayload;
  return {
    conditions: config.environmentalConditions,
    grid: applyTerrainOverridesToGrid(
      createGridFromHexTerrain(config.mapRadius, hexTerrain ?? []),
      state.terrainOverrides,
    ),
  };
}

/** The events of a unit's ejection in a session; none when it cannot. */
export function ejectionEvents(
  session: ICombatLog,
  unitId: string,
  input: Pick<IEjectionInput, 'd6Roller' | 'reason'>,
): readonly IGameEvent[] {
  const { phase, turn, units } = session.currentState;
  const unit = units[unitId];
  const recorded = recordedBattlefield(session.events, session.currentState);
  const ejection =
    unit &&
    resolveEjection(unit, {
      ...recorded,
      ...input,
      turn,
    });
  return ejection
    ? recordEjection(ejection, {
        gameId: session.id,
        sequence: session.events.length,
        turn,
        phase,
      })
    : [];
}

/** An ejection as its events, the first of them numbered `sequence`. */
export function recordEjection(
  { ejected, pilotHit }: IEjection,
  place: {
    readonly gameId: string;
    readonly sequence: number;
    readonly turn: number;
    readonly phase: GamePhase;
  },
): readonly IGameEvent[] {
  const { gameId, sequence, turn, phase } = place;
  const { unitId, turn: _turn, reason, ...roll } = ejected;
  return [
    createUnitEjectedEvent(gameId, sequence, turn, phase, unitId, reason, roll),
    ...(pilotHit
      ? [
          createPilotHitEvent({
            ...pilotHit,
            edge: pilotHit,
            ...place,
            sequence: sequence + 1,
          }),
        ]
      : []),
  ];
}
