import type { IWeapon } from '@/simulation/ai/types';
/**
 * @spec openspec/specs/replay-library/spec.md
 * @spec openspec/specs/to-hit-resolution/spec.md
 * Finding 5 parity suite: interactive (`resolveAttack` / `InteractiveSession`)
 * vs simulated (`SimulationRunner` `resolveWeaponHit`) hit-location handling
 * for covered and hull-down BattleMechs.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` goalPins.megamek =
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/PartialCover.java:59-64,83-93`
 *   (partial-cover eligibility: `target instanceof Mek` and `height() > 0`)
 * - `megamek/src/megamek/common/units/Mek.java:2161-2164`
 *   (prone Mek height is 0; standing standard Mek height is 1)
 * - `megamek/src/megamek/common/actions/compute/ComputeTerrainMods.java:242-291`
 *   (horizontal partial cover + Mek hull-down requiring real LOS/terrain cover)
 * - `megamek/src/megamek/common/weapons/handlers/WeaponHandler.java:1682-1692`,
 *   `megamek/src/megamek/common/units/Mek.java:4781-4821`,
 *   `megamek/src/megamek/common/units/Entity.java:13047-13050`
 *   (covered leg hits are absorbed by partial cover and resolve as misses)
 *
 * MekStation v1 house-rule & hit-location owner contracts:
 * - `docs/CAMPAIGN-HOUSE-RULES.md:21-22` (`hullDownCover = 'replace'`)
 * - `openspec/specs/hull-down-position/spec.md:32-73`
 * - `openspec/specs/to-hit-resolution/spec.md:197-213`
 * - `packages/engine/src/utils/gameplay/hitLocation.ts:230-238,308-314`
 *   (front-arc hull-down leg hits redirect to `center_torso` before tripod/cover checks)
 */
import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IDiceRoll,
  IHexTerrain,
  IGameEvent,
  IGameSession,
  IGameUnit,
  IHex,
  IHexGrid,
  IToHitModifier,
  IUnitGameState,
} from '@/types/gameplay';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { applyInteractiveSessionAttack } from '@/engine/InteractiveSession.actions.attack';
import { resolveWeaponHit as resolveSimulatedWeaponHit } from '@/simulation/runner/phases/weaponAttackHitResolution';
import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import {
  Facing,
  FiringArc,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  RangeBracket,
  TerrainType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { historicalBattleEvents } from '@/utils/gameplay/__tests__/historicalBattle';

import { HISTORICAL_BATTLE_SOURCE } from '../battleOpening';
import { buildDefaultCriticalSlotManifest } from '../criticalHitResolution';
import { createAttackDeclaredEvent, createPilotHitEvent } from '../gameEvents';
import {
  resolveAllAttacks,
  resolveAttack,
} from '../gameSessionAttackResolution';
import { resolveBattleMechHitLocation } from '../gameSessionAttackResolution.hitLocation';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  declareAttack,
  declareMovement,
  hydrateGameSessionFromEvents,
  lockMovement,
  rollInitiative,
  startGame,
} from '../gameSessionCore';
import { SAMPLE_PROTO_INIT } from '../gameState/__tests__/initialization.combatState.fixtures';
import { coordToKey } from '../hexMath';
import { createDiceRoll } from '../hitLocation';
import { initialSessionTerrain } from '../sessionTerrain';
import { buildWeaponAttack } from '../weaponAttackBuilder';

const MEDIUM_LASER: IWeapon = {
  id: 'ml-1',
  name: 'Medium Laser',
  damage: 5,
  heat: 3,
  minRange: 0,
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  ammoPerTon: 0,
  destroyed: false,
  location: 'right_torso',
};

const COVER_TERRAIN: readonly IHexTerrain[] = [
  { coordinate: { q: 1, r: 0 }, elevation: 1, features: [] },
];
const BUILDING_COVER: readonly IHexTerrain[] = [
  {
    coordinate: { q: 1, r: 0 },
    elevation: 0,
    features: [
      {
        type: TerrainType.Building,
        level: 1,
        buildingId: 'shed',
        constructionFactor: 5,
      },
    ],
  },
];

function attackFor(weapon: IWeapon) {
  const attack = buildWeaponAttack(weapon.id, [weapon]);
  if (!attack) throw new Error('Invalid test mount ' + weapon.id);
  return attack;
}

const DEFAULT_MECH_ARMOR = {
  head: 9,
  center_torso: 47,
  left_torso: 32,
  right_torso: 32,
  left_arm: 34,
  right_arm: 34,
  left_leg: 41,
  right_leg: 41,
  center_torso_rear: 14,
  left_torso_rear: 10,
  right_torso_rear: 10,
} as const;

const DEFAULT_MECH_STRUCTURE = {
  head: 3,
  center_torso: 31,
  left_torso: 21,
  right_torso: 21,
  left_arm: 17,
  right_arm: 17,
  left_leg: 21,
  right_leg: 21,
} as const;

function makeMechUnits(options?: {
  readonly targetUnitType?: UnitType;
  readonly targetIsTripod?: boolean;
  readonly targetAbilities?: readonly string[];
  readonly targetEdgePointsRemaining?: number;
  readonly attackerAmmo?: boolean;
}): readonly IGameUnit[] {
  return [
    {
      id: 'attacker',
      name: 'Atlas AS7-D',
      side: GameSide.Player,
      unitRef: 'atlas-as7-d',
      pilotRef: 'pilot-attacker',
      gunnery: 4,
      piloting: 5,
      unitType: UnitType.BATTLEMECH,
      armorByLocation: { ...DEFAULT_MECH_ARMOR },
      structureByLocation: { ...DEFAULT_MECH_STRUCTURE },
      ...(options?.attackerAmmo
        ? {
            ammoConstruction: [
              {
                binId: 'rt-ac5-bin',
                weaponType: 'AC/5',
                location: 'right_torso',
                maxRounds: 10,
                damagePerRound: 5,
                isExplosive: true,
              },
            ],
          }
        : {}),
    },
    {
      id: 'target',
      name: 'Marauder MAD-3R',
      side: GameSide.Opponent,
      unitRef: 'marauder-mad-3r',
      pilotRef: 'pilot-target',
      gunnery: 4,
      piloting: 5,
      unitType: options?.targetUnitType ?? UnitType.BATTLEMECH,
      armorByLocation: {
        ...DEFAULT_MECH_ARMOR,
        ...(options?.targetIsTripod ? { center_leg: 41 } : {}),
      },
      structureByLocation: {
        ...DEFAULT_MECH_STRUCTURE,
        ...(options?.targetIsTripod ? { center_leg: 21 } : {}),
      },
      ...(options?.targetIsTripod !== undefined
        ? { isTripod: options.targetIsTripod }
        : {}),
      ...(options?.targetUnitType === UnitType.PROTOMECH
        ? {
            protoMechInit: SAMPLE_PROTO_INIT,
            armorByLocation: SAMPLE_PROTO_INIT.armorByLocation,
            structureByLocation: SAMPLE_PROTO_INIT.structureByLocation,
          }
        : {}),
      ...(options?.targetAbilities !== undefined
        ? { abilities: options.targetAbilities }
        : {}),
      ...(options?.targetEdgePointsRemaining !== undefined
        ? { edgePointsRemaining: options.targetEdgePointsRemaining }
        : {}),
    },
  ];
}

function scripted2d6Roller(rolls: readonly (readonly [number, number])[]): {
  readonly roller: () => IDiceRoll;
  readonly calls: () => number;
} {
  let index = 0;
  return {
    roller: () => {
      const pair = rolls[index];
      index += 1;
      if (!pair) {
        throw new Error(`Unexpected extra 2d6 roll at index ${index - 1}`);
      }
      return createDiceRoll(pair[0], pair[1]);
    },
    calls: () => index,
  };
}

function scriptedD6Roller(dice: readonly number[]): {
  readonly roller: () => number;
  readonly calls: () => number;
} {
  let index = 0;
  return {
    roller: () => {
      const die = dice[index];
      index += 1;
      if (die === undefined) {
        throw new Error(`Unexpected extra d6 roll at index ${index - 1}`);
      }
      return die;
    },
    calls: () => index,
  };
}

/**
 * Attacker is at (0,0), target at (2,0) -> hexAngle from (2,0) to (0,0) is
 * 300° (`Facing.Northwest`):
 * - target Facing.Northwest (300°) -> Front arc (rel 0°)
 * - target Facing.Northeast (60°)  -> Left arc  (rel -120°)
 * - target Facing.South (180°)     -> Right arc (rel +120°)
 * - target Facing.Southeast (120°) -> Rear arc  (rel 180°)
 */
function targetFacingForArc(arc: 'front' | 'left' | 'right' | 'rear'): Facing {
  switch (arc) {
    case 'front':
      return Facing.Northwest;
    case 'left':
      return Facing.Northeast;
    case 'right':
      return Facing.South;
    case 'rear':
      return Facing.Southeast;
  }
}

function buildWeaponAttackSession(options: {
  readonly arc: 'front' | 'left' | 'right' | 'rear';
  readonly targetHullDown?: boolean;
  readonly targetProne?: boolean;
  readonly targetIsTripod?: boolean;
  readonly targetUnitType?: UnitType;
  readonly targetAbilities?: readonly string[];
  readonly targetEdgePointsRemaining?: number;
  readonly hexTerrain?: readonly IHexTerrain[];
  readonly attackerAmmo?: boolean;
}): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    makeMechUnits({
      targetUnitType: options.targetUnitType,
      targetIsTripod: options.targetIsTripod,
      targetAbilities: options.targetAbilities,
      targetEdgePointsRemaining: options.targetEdgePointsRemaining,
      attackerAmmo: options.attackerAmmo,
    }),
    { hexTerrain: options.hexTerrain },
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 3);
  session = advancePhase(session); // Movement

  const attackerFrom = session.currentState.units.attacker.position;
  session = declareMovement(
    session,
    'attacker',
    attackerFrom,
    { q: 0, r: 0 },
    Facing.Southeast,
    MovementType.Stationary,
    0,
    0,
  );
  session = lockMovement(session, 'attacker');

  const targetFrom = session.currentState.units.target.position;
  session = declareMovement(
    session,
    'target',
    targetFrom,
    { q: 2, r: 0 },
    targetFacingForArc(options.arc),
    MovementType.Stationary,
    0,
    0,
    undefined,
    {
      ...(options.targetHullDown ? { hullDownEntryAttempt: true } : {}),
      ...(options.targetProne ? { goProneAttempt: true } : {}),
      hexesMoved: 0,
    },
  );
  session = lockMovement(session, 'target');
  session = advancePhase(session); // WeaponAttack

  return session;
}

// d5b4184e8 gameSessionAttackResolution.hit.ts:116-137 used the ordinary
// hit table for the interactive session even when the target had cover.
it.each([
  ['front', [2, 3], 'right_leg', true, false, 6],
  ['rear', [2, 3], 'right_leg', true, false, 6],
  ['left', [1, 2], 'left_leg', true, true, 6],
  ['front', [2, 3], 'right_leg', false, true, 5],
] as const)(
  'resumes a historical %s shot at %j on the original leg (%s, hull-down %s, cover %s)',
  (arc, locationDice, leg, targetHullDown, targetPartialCover, toHitNumber) => {
    const original = buildWeaponAttackSession({ arc, targetHullDown });
    const bytes = JSON.stringify(historicalBattleEvents(original.events));
    const session = hydrateGameSessionFromEvents(
      original.id,
      JSON.parse(bytes),
      {
        continuation: true,
        verifiedSource: HISTORICAL_BATTLE_SOURCE,
      },
    );
    const before = session.currentState.units.target.armor[leg];
    const shot = resolveInteractiveDeclaredAttack({
      session,
      targetPartialCover,
      attackDice: [4, 4],
      locationDice,
    });
    expect(shot.declaredPayload.toHitNumber).toBe(toHitNumber);
    expect(shot.declaredPayload.modifiers).toContainEqual(
      expect.objectContaining(
        targetHullDown
          ? { name: 'Hull-Down', value: 2 }
          : { name: 'Partial Cover', value: 1 },
      ),
    );
    expect(shot.resolved).toMatchObject({
      hit: true,
      location: leg,
      damage: 5,
      attackerArc: arc,
    });
    expect(shot.damageApplied).toHaveLength(1);
    expect(shot.resolvedSession.currentState.units.target.armor[leg]).toBe(
      before - 5,
    );
    expect(shot.diceCalls).toBe(2);
    expect(
      JSON.stringify(
        shot.resolvedSession.events.slice(0, session.events.length),
      ),
    ).toBe(bytes);
  },
);

function runSimulatedHit(options: {
  readonly arc: 'front' | 'left' | 'right' | 'rear';
  readonly partialCover: boolean;
  readonly hullDown: boolean;
  readonly locationDice: readonly [number, number];
  readonly attackRoll?: number;
  readonly toHitNumber?: number;
  readonly targetIsTripod?: boolean;
  readonly extraDice?: readonly number[];
}) {
  const events: IGameEvent[] = [];
  const target: IUnitGameState = {
    ...createMinimalUnitState('target', GameSide.Opponent, { q: 2, r: 0 }),
    facing: targetFacingForArc(options.arc),
    hullDown: options.hullDown,
    ...(options.targetIsTripod ? { isTripod: true } : {}),
    armor: {
      head: 9,
      center_torso: 47,
      left_torso: 32,
      right_torso: 32,
      left_arm: 34,
      right_arm: 34,
      left_leg: 41,
      right_leg: 41,
      ...(options.targetIsTripod ? { center_leg: 41 } : {}),
      center_torso_rear: 14,
      left_torso_rear: 10,
      right_torso_rear: 10,
    },
    structure: {
      head: 3,
      center_torso: 31,
      left_torso: 21,
      right_torso: 21,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
      ...(options.targetIsTripod ? { center_leg: 21 } : {}),
    },
  };
  const state = {
    gameId: 'sim-cover-parity',
    turn: 1,
    phase: GamePhase.WeaponAttack,
    status: GameStatus.Active,
    activationIndex: 0,
    turnEvents: [],
    units: {
      attacker: {
        ...createMinimalUnitState('attacker', GameSide.Player, { q: 0, r: 0 }),
        facing: Facing.Northeast,
      },
      target,
    },
  };
  const dice = scriptedD6Roller([
    ...options.locationDice,
    ...(options.extraDice ?? []),
  ]);
  const nextState = resolveSimulatedWeaponHit({
    currentState: state,
    events,
    gameId: state.gameId,
    unitId: 'attacker',
    targetId: 'target',
    weaponId: MEDIUM_LASER.id,
    weapon: MEDIUM_LASER,
    attackRoll: options.attackRoll ?? 8,
    toHitNumber: options.toHitNumber ?? 6,
    firingArc: options.arc,
    partialCover: options.partialCover,
    hullDown: options.hullDown,
    d6Roller: dice.roller,
    getOrSeedManifest: () => buildDefaultCriticalSlotManifest(),
  });
  const resolved = events.find((e) => e.type === GameEventType.AttackResolved)
    ?.payload as IAttackResolvedPayload | undefined;
  const damageApplied = events.filter(
    (e) => e.type === GameEventType.DamageApplied,
  );
  return { nextState, resolved, damageApplied, diceCalls: dice.calls() };
}

function resolveInteractiveDeclaredAttack(options: {
  readonly session: IGameSession;
  readonly targetPartialCover: boolean;
  readonly attackDice: readonly [number, number];
  readonly locationDice: readonly [number, number];
  readonly extra2d6?: readonly [number, number][];
  readonly criticalD6?: readonly number[];
  readonly weapon?: IWeapon;
}) {
  const declaredSession = declareAttack(
    options.session,
    'attacker',
    'target',
    [attackFor(options.weapon ?? MEDIUM_LASER)],
    2,
    RangeBracket.Short,
    undefined,
    { q: 2, r: 0 },
    options.targetPartialCover,
  );
  const attackEvent = declaredSession.events[declaredSession.events.length - 1];
  expect(attackEvent.type).toBe(GameEventType.AttackDeclared);

  const beforeLen = declaredSession.events.length;
  const dice = scripted2d6Roller([
    options.attackDice,
    options.locationDice,
    ...(options.extra2d6 ?? []),
  ]);
  const d6 = options.criticalD6
    ? scriptedD6Roller(options.criticalD6)
    : undefined;
  const resolvedSession = resolveAttack(
    declaredSession,
    attackEvent,
    dice.roller,
    d6?.roller,
  );
  const newEvents = resolvedSession.events.slice(beforeLen);
  const resolved = newEvents.find(
    (e) => e.type === GameEventType.AttackResolved,
  )?.payload as IAttackResolvedPayload | undefined;
  const damageApplied = newEvents.filter(
    (e) => e.type === GameEventType.DamageApplied,
  );
  return {
    declaredPayload: attackEvent.payload as IAttackDeclaredPayload,
    resolvedSession,
    newEvents,
    resolved,
    damageApplied,
    diceCalls: dice.calls(),
    d6Calls: d6?.calls() ?? 0,
  };
}

describe('gameSessionAttackResolution — covered and hull-down BattleMech hit-location parity', () => {
  it.each([
    {
      label: 'front arc right_leg (roll 5)',
      arc: 'front' as const,
      locationDice: [2, 3] as const,
      legKey: 'right_leg' as const,
    },
    {
      label: 'front arc left_leg (roll 9)',
      arc: 'front' as const,
      locationDice: [4, 5] as const,
      legKey: 'left_leg' as const,
    },
    {
      label: 'left arc left_leg (roll 3)',
      arc: 'left' as const,
      locationDice: [1, 2] as const,
      legKey: 'left_leg' as const,
    },
    {
      label: 'rear arc right_leg (roll 5)',
      arc: 'rear' as const,
      locationDice: [2, 3] as const,
      legKey: 'right_leg' as const,
    },
  ])(
    'converts partial-cover leg hit to a miss matching SimulationRunner ($label)',
    ({ arc, locationDice, legKey }) => {
      const sim = runSimulatedHit({
        arc,
        partialCover: true,
        hullDown: false,
        locationDice,
        attackRoll: 8,
        toHitNumber: 5,
      });

      const session = buildWeaponAttackSession({ arc, targetHullDown: false });
      const preArmor = session.currentState.units.target.armor[legKey];
      const interactive = resolveInteractiveDeclaredAttack({
        session,
        targetPartialCover: true,
        attackDice: [4, 4],
        locationDice,
      });

      expect(interactive.declaredPayload.toHitNumber).toBe(5);
      expect(
        interactive.declaredPayload.modifiers.some(
          (m) => m.name === 'Partial Cover' && m.value === 1,
        ),
      ).toBe(true);

      // Exact parity with SimulationRunner: covered leg hit resolves as a miss.
      expect(sim.resolved?.hit).toBe(false);
      expect(sim.resolved?.location).toBeUndefined();
      expect(sim.damageApplied).toHaveLength(0);

      expect(interactive.resolved).toMatchObject({
        hit: false,
        roll: 8,
        toHitNumber: 5,
        heat: 3,
        attackerArc: arc,
      });
      expect(interactive.resolved?.location).toBeUndefined();
      expect(interactive.resolved?.damage).toBeUndefined();
      expect(interactive.damageApplied).toHaveLength(0);
      expect(
        interactive.resolvedSession.currentState.units.target.armor[legKey],
      ).toBe(preArmor);
      // Only attack roll + location roll consumed (no extra rolls).
      expect(interactive.diceCalls).toBe(2);
    },
  );

  it('applies normal damage for a non-leg hit against a partial-cover BattleMech', () => {
    const sim = runSimulatedHit({
      arc: 'front',
      partialCover: true,
      hullDown: false,
      locationDice: [3, 4], // 7 -> center_torso
    });
    const session = buildWeaponAttackSession({
      arc: 'front',
      targetHullDown: false,
    });
    const preCT = session.currentState.units.target.armor.center_torso;
    const interactive = resolveInteractiveDeclaredAttack({
      session,
      targetPartialCover: true,
      attackDice: [4, 4],
      locationDice: [3, 4],
    });

    expect(sim.resolved?.hit).toBe(true);
    expect(sim.resolved?.location).toBe('center_torso');
    expect(interactive.resolved).toMatchObject({
      hit: true,
      location: 'center_torso',
      damage: 5,
    });
    expect(
      interactive.resolvedSession.currentState.units.target.armor.center_torso,
    ).toBe(preCT - 5);
  });

  it('Finding 5: redirects front-arc leg hit on a covered hull-down BattleMech to center_torso, matching SimulationRunner', () => {
    const sim = runSimulatedHit({
      arc: 'front',
      partialCover: true,
      hullDown: true,
      locationDice: [2, 3], // 5 -> right_leg -> redirected to center_torso
      attackRoll: 8,
      toHitNumber: 6,
    });

    const session = buildWeaponAttackSession({
      arc: 'front',
      targetHullDown: true,
    });
    const preCT = session.currentState.units.target.armor.center_torso;
    const preRL = session.currentState.units.target.armor.right_leg;
    const interactive = resolveInteractiveDeclaredAttack({
      session,
      targetPartialCover: true,
      attackDice: [4, 4],
      locationDice: [2, 3],
    });

    // Under v1 replace rule, Hull-Down +2 replaces Partial Cover +1.
    expect(interactive.declaredPayload.toHitNumber).toBe(6);
    expect(
      interactive.declaredPayload.modifiers.some(
        (m) => m.name === 'Hull-Down' && m.value === 2,
      ),
    ).toBe(true);
    expect(
      interactive.declaredPayload.modifiers.some(
        (m) => m.name === 'Partial Cover',
      ),
    ).toBe(false);

    // Exact parity with SimulationRunner: front-arc hull-down leg hit redirects to CT.
    expect(sim.resolved).toMatchObject({
      hit: true,
      location: 'center_torso',
      damage: 5,
    });
    expect(interactive.resolved).toMatchObject({
      hit: true,
      location: 'center_torso',
      damage: 5,
      roll: 8,
      toHitNumber: 6,
      attackerArc: 'front',
    });
    expect(
      interactive.resolvedSession.currentState.units.target.armor.center_torso,
    ).toBe(preCT - 5);
    expect(
      interactive.resolvedSession.currentState.units.target.armor.right_leg,
    ).toBe(preRL);
    expect(interactive.diceCalls).toBe(2);
  });

  it.each([
    {
      label: 'left arc left_leg (roll 3)',
      arc: 'left' as const,
      locationDice: [1, 2] as const,
      legKey: 'left_leg' as const,
    },
    {
      label: 'rear arc right_leg (roll 5)',
      arc: 'rear' as const,
      locationDice: [2, 3] as const,
      legKey: 'right_leg' as const,
    },
  ])(
    'absorbs side/rear leg hits on a covered hull-down BattleMech under v1 replace rule ($label)',
    ({ arc, locationDice, legKey }) => {
      const sim = runSimulatedHit({
        arc,
        partialCover: true,
        hullDown: true,
        locationDice,
        attackRoll: 8,
        toHitNumber: 6,
      });

      const session = buildWeaponAttackSession({
        arc,
        targetHullDown: true,
        hexTerrain: BUILDING_COVER,
      });
      const preLeg = session.currentState.units.target.armor[legKey];
      const interactive = resolveInteractiveDeclaredAttack({
        session,
        targetPartialCover: true,
        attackDice: [4, 4],
        locationDice,
      });

      // v1 replace recorded Hull-Down +2 without Partial Cover +1, yet cover
      // remains active for hit-location leg absorption on non-front arcs.
      expect(
        interactive.resolvedSession.currentState.terrainOverrides?.['1,0'],
      ).toMatchObject({
        terrain: TerrainType.Clear,
        reason: 'damageable_cover_hit',
      });
      expect(
        interactive.declaredPayload.modifiers.some(
          (m) => m.name === 'Hull-Down' && m.value === 2,
        ),
      ).toBe(true);
      expect(
        interactive.declaredPayload.modifiers.some(
          (m) => m.name === 'Partial Cover',
        ),
      ).toBe(false);

      expect(sim.resolved?.hit).toBe(false);
      expect(sim.damageApplied).toHaveLength(0);

      expect(interactive.resolved).toMatchObject({
        hit: false,
        roll: 8,
        toHitNumber: 6,
        heat: 3,
        attackerArc: arc,
      });
      expect(interactive.resolved?.location).toBeUndefined();
      expect(interactive.resolved?.damage).toBeUndefined();
      expect(interactive.damageApplied).toHaveLength(0);
      expect(
        interactive.resolvedSession.currentState.units.target.armor[legKey],
      ).toBe(preLeg);
      expect(interactive.diceCalls).toBe(2);
    },
  );

  it('hull-down WITHOUT partial cover redirects front leg to CT and does NOT invent partial cover on side/rear legs', () => {
    // Front arc: hullDown redirects right_leg -> center_torso.
    const simFront = runSimulatedHit({
      arc: 'front',
      partialCover: false,
      hullDown: true,
      locationDice: [2, 3],
      attackRoll: 8,
      toHitNumber: 4,
    });
    const frontSession = buildWeaponAttackSession({
      arc: 'front',
      targetHullDown: true,
    });
    const preCT = frontSession.currentState.units.target.armor.center_torso;
    const preRL = frontSession.currentState.units.target.armor.right_leg;
    const interactiveFront = resolveInteractiveDeclaredAttack({
      session: frontSession,
      targetPartialCover: false,
      attackDice: [4, 4],
      locationDice: [2, 3],
    });

    expect(interactiveFront.declaredPayload.toHitNumber).toBe(4);
    expect(simFront.resolved).toMatchObject({
      hit: true,
      location: 'center_torso',
    });
    expect(interactiveFront.resolved).toMatchObject({
      hit: true,
      location: 'center_torso',
      damage: 5,
    });
    expect(
      interactiveFront.resolvedSession.currentState.units.target.armor
        .center_torso,
    ).toBe(preCT - 5);
    expect(
      interactiveFront.resolvedSession.currentState.units.target.armor
        .right_leg,
    ).toBe(preRL);

    // Rear arc without partial cover: NO cover absorption -> hits right_leg.
    const simRear = runSimulatedHit({
      arc: 'rear',
      partialCover: false,
      hullDown: true,
      locationDice: [2, 3],
      attackRoll: 8,
      toHitNumber: 4,
    });
    const rearSession = buildWeaponAttackSession({
      arc: 'rear',
      targetHullDown: true,
    });
    const preRearRL = rearSession.currentState.units.target.armor.right_leg;
    const interactiveRear = resolveInteractiveDeclaredAttack({
      session: rearSession,
      targetPartialCover: false,
      attackDice: [4, 4],
      locationDice: [2, 3],
    });

    expect(simRear.resolved).toMatchObject({
      hit: true,
      location: 'right_leg',
      damage: 5,
    });
    expect(interactiveRear.resolved).toMatchObject({
      hit: true,
      location: 'right_leg',
      damage: 5,
    });
    expect(
      interactiveRear.resolvedSession.currentState.units.target.armor.right_leg,
    ).toBe(preRearRL - 5);
  });

  it('keeps recorded attack facts authoritative: does not invent partial cover from session hexTerrain when AttackDeclared recorded none', () => {
    const session = buildWeaponAttackSession({
      arc: 'front',
      targetHullDown: false,
      hexTerrain: BUILDING_COVER,
    });
    expect(initialSessionTerrain(session)).toEqual(BUILDING_COVER);
    const preRL = session.currentState.units.target.armor.right_leg;

    // Deliberately record AttackDeclared with no Partial Cover modifier.
    const attackEvent = createAttackDeclaredEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      'attacker',
      'target',
      [MEDIUM_LASER.id],
      4,
      [{ name: 'Gunnery Skill', value: 4, source: 'base' }],
      [
        {
          weaponId: MEDIUM_LASER.id,
          weaponName: MEDIUM_LASER.name,
          damage: MEDIUM_LASER.damage,
          heat: MEDIUM_LASER.heat,
        },
      ],
    );
    const declaredSession = appendEvent(session, attackEvent);
    const dice = scripted2d6Roller([
      [4, 4], // attack roll 8 >= 4
      [2, 3], // location roll 5 -> right_leg
    ]);
    const resolvedSession = resolveAttack(
      declaredSession,
      attackEvent,
      dice.roller,
    );
    const resolved = resolvedSession.events.find(
      (e) => e.type === GameEventType.AttackResolved,
    )?.payload as IAttackResolvedPayload | undefined;

    expect(resolved).toMatchObject({
      hit: true,
      location: 'right_leg',
      damage: 5,
    });
    expect(resolvedSession.currentState.units.target.armor.right_leg).toBe(
      preRL - 5,
    );
    expect(resolvedSession.currentState.terrainOverrides).toBeUndefined();
    expect(dice.calls()).toBe(2);
  });

  it('respects target-cover eligibility: prone BattleMech and non-Mek targets do not receive Mek cover absorption or Mek hull-down redirect', () => {
    const staleCoverModifiers: readonly IToHitModifier[] = [
      { name: 'Gunnery Skill', value: 4, source: 'base' },
      { name: 'Partial Cover', value: 1, source: 'terrain' },
      { name: 'Hull-Down', value: 2, source: 'terrain' },
    ];

    // 1. Prone BattleMech (MegaMek Mek.java:2161-2164 height 0, PartialCover.java:59-61).
    const proneSession = buildWeaponAttackSession({
      arc: 'front',
      targetProne: true,
      targetHullDown: false,
    });
    expect(proneSession.currentState.units.target.prone).toBe(true);
    const preProneRL = proneSession.currentState.units.target.armor.right_leg;
    const proneAttack = createAttackDeclaredEvent(
      proneSession.id,
      proneSession.events.length,
      proneSession.currentState.turn,
      'attacker',
      'target',
      [MEDIUM_LASER.id],
      7,
      staleCoverModifiers,
      [
        {
          weaponId: MEDIUM_LASER.id,
          weaponName: MEDIUM_LASER.name,
          damage: MEDIUM_LASER.damage,
          heat: MEDIUM_LASER.heat,
        },
      ],
    );
    const proneResolved = resolveAttack(
      appendEvent(proneSession, proneAttack),
      proneAttack,
      scripted2d6Roller([
        [4, 4],
        [2, 3],
      ]).roller,
    );
    const pronePayload = proneResolved.events.find(
      (e) => e.type === GameEventType.AttackResolved,
    )?.payload as IAttackResolvedPayload | undefined;
    expect(pronePayload).toMatchObject({
      hit: true,
      location: 'right_leg',
      damage: 5,
    });
    expect(proneResolved.currentState.units.target.armor.right_leg).toBe(
      preProneRL - 5,
    );

    // 2. Non-Mek target (ProtoMech — MegaMek PartialCover.java:62-64).
    const protoSession = buildWeaponAttackSession({
      arc: 'front',
      targetHullDown: true,
      targetUnitType: UnitType.PROTOMECH,
    });
    // ProtoMek.java:685-736. A roll of five hits the single Legs location.
    // Four armor points absorb the first four damage. Roll for the breach.
    const critical = scriptedD6Roller([1, 2]);
    const protoAttack = createAttackDeclaredEvent(
      protoSession.id,
      protoSession.events.length,
      protoSession.currentState.turn,
      'attacker',
      'target',
      [MEDIUM_LASER.id],
      7,
      staleCoverModifiers,
      [
        {
          weaponId: MEDIUM_LASER.id,
          weaponName: MEDIUM_LASER.name,
          damage: MEDIUM_LASER.damage,
          heat: MEDIUM_LASER.heat,
        },
      ],
    );
    const protoResolved = resolveAttack(
      appendEvent(protoSession, protoAttack),
      protoAttack,
      scripted2d6Roller([
        [4, 4],
        [2, 3],
      ]).roller,
      critical.roller,
    );
    const protoPayload = protoResolved.events.find(
      (e) => e.type === GameEventType.AttackResolved,
    )?.payload as IAttackResolvedPayload | undefined;
    expect(protoPayload).toMatchObject({
      hit: true,
      location: 'Legs',
      damage: 5,
    });
    expect(critical.calls()).toBe(2);
    const proto = protoResolved.currentState.units.target;
    expect(proto.armor).toEqual({
      ...SAMPLE_PROTO_INIT.armorByLocation,
      Legs: 0,
    });
    expect(proto.structure).toEqual({
      ...SAMPLE_PROTO_INIT.structureByLocation,
      Legs: 2,
    });
  });

  it.each([{ unitHeight: 0 }, { isAirborne: true }, { lamAirMekAltitude: 1 }])(
    'applies current posture %j to a stale recorded cover modifier',
    (posture) => {
      const session = buildWeaponAttackSession({
        arc: 'front',
        targetHullDown: true,
      });
      const result = resolveBattleMechHitLocation({
        session,
        payload: {
          attackerId: 'attacker',
          targetId: 'target',
          weapons: [MEDIUM_LASER.id],
          toHitNumber: 6,
          modifiers: [{ name: 'Hull-Down', value: 2, source: 'terrain' }],
        },
        targetId: 'target',
        weaponData: attackFor(MEDIUM_LASER),
        firingArc: FiringArc.Front,
        targetState: { ...session.currentState.units.target, ...posture },
        turn: 1,
        diceRoller: scripted2d6Roller([[2, 3]]).roller,
      });
      expect(result.hitLocationResult.location).toBe('right_leg');
      expect(result.absorbedByPartialCover).toBe(false);
    },
  );

  it('handles Tripod BattleMech hull-down front redirect without extra leg roll and absorbs covered center_leg hits', () => {
    // 1. Hull-down Tripod hit on front arc roll 5 -> redirected to CT with ZERO tripod leg d6 consumed.
    const hdTripodSession = buildWeaponAttackSession({
      arc: 'front',
      targetHullDown: true,
      targetIsTripod: true,
      hexTerrain: BUILDING_COVER,
    });
    const hdTripod = resolveInteractiveDeclaredAttack({
      session: hdTripodSession,
      targetPartialCover: true,
      attackDice: [4, 4],
      locationDice: [2, 3],
      criticalD6: [],
    });
    expect(hdTripod.resolved).toMatchObject({
      hit: true,
      location: 'center_torso',
      damage: 5,
    });
    expect(hdTripod.d6Calls).toBe(0);
    expect(
      hdTripod.resolvedSession.currentState.terrainOverrides,
    ).toBeUndefined();

    // 2. Standing Tripod in partial cover (not hull-down) rolling leg -> tripod die 3 = center_leg -> covered-leg miss.
    const coveredTripodSession = buildWeaponAttackSession({
      arc: 'front',
      targetHullDown: false,
      targetIsTripod: true,
      hexTerrain: BUILDING_COVER,
    });
    const coveredTripod = resolveInteractiveDeclaredAttack({
      session: coveredTripodSession,
      targetPartialCover: true,
      attackDice: [4, 4],
      locationDice: [2, 3],
      criticalD6: [3], // center_leg
    });
    expect(coveredTripod.resolved?.hit).toBe(false);
    expect(coveredTripod.resolved?.location).toBeUndefined();
    expect(coveredTripod.damageApplied).toHaveLength(0);
    expect(coveredTripod.d6Calls).toBe(1);
    expect(
      coveredTripod.resolvedSession.currentState.terrainOverrides?.['1,0']
        ?.terrain,
    ).toBe(TerrainType.Clear);
  });

  it('preserves Edge spend metadata and ammo consumption when an Edge head-hit reroll lands on a covered leg', () => {
    const session = buildWeaponAttackSession({
      arc: 'front',
      targetHullDown: false,
      targetAbilities: ['edge_when_headhit'],
      targetEdgePointsRemaining: 1,
      attackerAmmo: true,
      hexTerrain: BUILDING_COVER,
    });
    const ac5: IWeapon = {
      id: 'ac5-1',
      name: 'AC/5',
      location: 'right_torso',
      destroyed: false,
      ammoPerTon: 20,
      damage: 5,
      heat: 1,
      minRange: 3,
      shortRange: 6,
      mediumRange: 12,
      longRange: 18,
    };
    const interactive = resolveInteractiveDeclaredAttack({
      session,
      targetPartialCover: true,
      attackDice: [5, 5], // 10 >= TN
      locationDice: [6, 6], // 12 -> head -> triggers edge_when_headhit
      extra2d6: [[2, 3]], // reroll 5 -> right_leg -> covered-leg miss!
      weapon: ac5,
    });

    expect(interactive.resolved).toMatchObject({
      hit: false,
      heat: 1,
      ammoBinId: 'rt-ac5-bin',
      attackerArc: 'front',
      edgeReroll: true,
      edgeSuperseded: true,
      edgeTrigger: 'edge_when_headhit',
      edgePointsRemaining: 0,
      edgeSupersededLocation: 'head',
      edgeSupersededRoll: 12,
    });
    expect(interactive.resolved?.location).toBeUndefined();
    expect(interactive.damageApplied).toHaveLength(0);
    expect(
      interactive.resolvedSession.currentState.units.target.edgePointsRemaining,
    ).toBe(0);
    expect(
      interactive.newEvents.some((e) => e.type === GameEventType.AmmoConsumed),
    ).toBe(true);
    expect(interactive.diceCalls).toBe(3);
    expect(interactive.newEvents.map((event) => event.type)).toEqual([
      GameEventType.AmmoConsumed,
      GameEventType.AttackResolved,
      GameEventType.TerrainChanged,
    ]);
  });

  it('supports future stacked house-rule declarations carrying both Partial Cover and Hull-Down modifiers', () => {
    const session = buildWeaponAttackSession({
      arc: 'rear',
      targetHullDown: true,
    });
    const stackedAttack = createAttackDeclaredEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      'attacker',
      'target',
      [MEDIUM_LASER.id],
      7,
      [
        { name: 'Gunnery Skill', value: 4, source: 'base' },
        { name: 'Partial Cover', value: 1, source: 'terrain' },
        { name: 'Hull-Down', value: 2, source: 'terrain' },
      ],
      [
        {
          weaponId: MEDIUM_LASER.id,
          weaponName: MEDIUM_LASER.name,
          damage: MEDIUM_LASER.damage,
          heat: MEDIUM_LASER.heat,
        },
      ],
    );
    const resolvedSession = resolveAttack(
      appendEvent(session, stackedAttack),
      stackedAttack,
      scripted2d6Roller([
        [4, 4],
        [2, 3],
      ]).roller,
    );
    const resolved = resolvedSession.events.find(
      (e) => e.type === GameEventType.AttackResolved,
    )?.payload as IAttackResolvedPayload | undefined;
    expect(resolved?.hit).toBe(false);
    expect(resolved?.location).toBeUndefined();
  });

  it('InteractiveSession end-to-end Finding 5 scenario matches live and deterministically recovered continuation', () => {
    const grid: IHexGrid = createMinimalGrid(6);
    const coverKey = coordToKey({ q: 1, r: 0 });
    const coverHex = grid.hexes.get(coverKey) as IHex;
    grid.hexes.set(coverKey, { ...coverHex, elevation: 1 });
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['attacker', [MEDIUM_LASER]],
      ['target', [MEDIUM_LASER]],
    ]);

    const runLiveScenario = (
      targetHullDown: boolean,
      arc: 'front' | 'rear',
      attackerWounds: number,
    ) => {
      let session = buildWeaponAttackSession({
        arc,
        targetHullDown,
        hexTerrain: COVER_TERRAIN,
      });
      if (attackerWounds > 0) {
        session = appendEvent(
          session,
          createPilotHitEvent(
            session.id,
            session.events.length,
            session.currentState.turn,
            GamePhase.WeaponAttack,
            'attacker',
            attackerWounds,
            attackerWounds,
            'head_hit',
            false,
            true,
          ),
        );
      }

      const declared = applyInteractiveSessionAttack({
        session,
        attackerId: 'attacker',
        targetId: 'target',
        weaponIds: [MEDIUM_LASER.id],
        weaponsByUnit,
        grid,
      });

      const liveResolvedSession = resolveAllAttacks(
        declared,
        scripted2d6Roller([
          [4, 4], // attack roll 8
          [2, 3], // location roll 5 -> right_leg
        ]).roller,
      );

      // Hydrate an independent continuation from the recorded event log before
      // resolution and replay resolution with the exact same continuation dice.
      const recoveredBeforeResolve = hydrateGameSessionFromEvents(
        declared.id,
        declared.events,
      );
      const recoveredResolvedSession = resolveAllAttacks(
        recoveredBeforeResolve,
        scripted2d6Roller([
          [4, 4],
          [2, 3],
        ]).roller,
      );

      return {
        liveDeclared: liveResolvedSession.events.find(
          (e) => e.type === GameEventType.AttackDeclared,
        )?.payload as IAttackDeclaredPayload,
        liveResolved: liveResolvedSession.events.find(
          (e) => e.type === GameEventType.AttackResolved,
        )?.payload as IAttackResolvedPayload,
        liveDamageEvents: liveResolvedSession.events.filter(
          (e) => e.type === GameEventType.DamageApplied,
        ),
        continuedResolved: recoveredResolvedSession.events.find(
          (e) => e.type === GameEventType.AttackResolved,
        )?.payload as IAttackResolvedPayload,
        continuedArmor:
          recoveredResolvedSession.currentState.units.target.armor,
        liveArmor: liveResolvedSession.currentState.units.target.armor,
      };
    };

    // 1. Finding 5 exact scenario: 2 wounds + covered hull-down front-arc leg roll -> TN 8, redirected to center_torso.
    const hdFront = runLiveScenario(true, 'front', 2);
    expect(hdFront.liveDeclared.toHitNumber).toBe(8);
    expect(
      hdFront.liveDeclared.modifiers.some(
        (m) => m.name === 'Hull-Down' && m.value === 2,
      ),
    ).toBe(true);
    expect(
      hdFront.liveDeclared.modifiers.some(
        (m) => m.name === 'Pilot Wounds' && m.value === 2,
      ),
    ).toBe(true);
    expect(hdFront.liveResolved).toMatchObject({
      hit: true,
      roll: 8,
      toHitNumber: 8,
      location: 'center_torso',
      damage: 5,
    });
    expect(hdFront.continuedResolved).toEqual(hdFront.liveResolved);
    expect(hdFront.continuedArmor).toEqual(hdFront.liveArmor);

    // 2. 2 wounds + covered hull-down rear-arc leg roll -> TN 8, absorbed by cover as miss.
    const hdRear = runLiveScenario(true, 'rear', 2);
    expect(hdRear.liveDeclared.toHitNumber).toBe(8);
    expect(hdRear.liveResolved).toMatchObject({
      hit: false,
      roll: 8,
      toHitNumber: 8,
      attackerArc: 'rear',
    });
    expect(hdRear.liveResolved.location).toBeUndefined();
    expect(hdRear.liveDamageEvents).toHaveLength(0);
    expect(hdRear.continuedResolved).toEqual(hdRear.liveResolved);
    expect(hdRear.continuedArmor).toEqual(hdRear.liveArmor);

    // 3. 2 wounds + standing partial cover (not hull-down) front-arc leg roll -> TN 7, absorbed by cover as miss.
    const coverFront = runLiveScenario(false, 'front', 2);
    expect(coverFront.liveDeclared.toHitNumber).toBe(7);
    expect(coverFront.liveResolved).toMatchObject({
      hit: false,
      roll: 8,
      toHitNumber: 7,
      attackerArc: 'front',
    });
    expect(coverFront.liveResolved.location).toBeUndefined();
    expect(coverFront.liveDamageEvents).toHaveLength(0);
    expect(coverFront.continuedResolved).toEqual(coverFront.liveResolved);
    expect(coverFront.continuedArmor).toEqual(coverFront.liveArmor);
  });
});
