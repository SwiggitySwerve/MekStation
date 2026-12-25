/**
 * Hardened, Ferro-Lamellor, Impact-Resistant and Reflective armor in live
 * battles, from the catalog unit to the damage each battle path applies.
 * Rules: MegaMek 48fcb2f64 TWDamageManager.java:3482-3745 (applyEntityArmorDamage).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IWeapon } from '@/simulation/ai/types';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { gameUnitsWithAdaptedCombatSeeds } from '@/engine/InteractiveSession.setup';
import { applyMineDamageToBattleMech } from '@/simulation/runner/phases/movementMines';
import { applyPhysicalDamage } from '@/simulation/runner/phases/physicalAttackDamageApplication';
import { resolveWeaponHit as resolveRunnerWeaponHit } from '@/simulation/runner/phases/weaponAttackHitResolution';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  FiringArc,
  GameEventType,
  GamePhase,
  GameSide,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IUnitGameState,
  MovementType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import { toMovementCapability } from '../adaptedUnitProjection';
import { buildCriticalSlotManifest } from '../criticalHitResolution';
import { createGameSession, startGame } from '../gameSession';
import { resolveWeaponHit } from '../gameSessionAttackResolution.hit';
import {
  appendPhysicalLocationDamage,
  resolvePhysicalLocationDamage,
} from '../gameSessionPhysicalLocationDamage';
import { createDiceRoll } from '../hitLocation';
import {
  applyActiveMPBoosters,
  calculateRunMP,
  getMaxMP,
} from '../movement/movementCapability';
import { appendUnitFall } from '../unitFall';
import {
  createVehicleCombatState,
  vehicleResolveDamage,
} from '../vehicleDamage';

interface IScenario {
  readonly type: string;
  readonly armor: number;
  readonly structure?: number;
  readonly damage: number;
  readonly location?: 'center_torso' | 'head';
  readonly quirks?: readonly string[];
  /** Name of the firing weapon; a plain test gun when left out. */
  readonly weapon?: string;
}

interface IOutcome {
  readonly unit: IUnitGameState;
  readonly events: readonly IGameEvent[];
}

const locationOf = (scenario: IScenario) => scenario.location ?? 'center_torso';

function sessionFor(scenario: IScenario): IGameSession {
  const location = locationOf(scenario);
  const legs = { left_leg: scenario.armor, right_leg: scenario.armor };
  const unit = (id: string, side: GameSide): IGameUnit => ({
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: id,
    gunnery: 4,
    piloting: 5,
    unitQuirks: scenario.quirks,
    armorByLocation: { ...legs, [location]: scenario.armor },
    structureByLocation: {
      left_leg: scenario.structure ?? 21,
      right_leg: scenario.structure ?? 21,
      center_torso: 31,
      [location]: scenario.structure ?? 21,
    },
    armorTypeByLocation: {
      left_leg: scenario.type,
      right_leg: scenario.type,
      [location]: scenario.type,
    },
    criticalSlotManifest: buildCriticalSlotManifest({
      center_torso: [
        {
          slotIndex: 0,
          componentType: 'heat_sink',
          componentName: 'Heat Sink',
          destroyed: false,
        },
      ],
    }),
  });
  return startGame(
    createGameSession(
      {
        mapRadius: 5,
        turnLimit: 0,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [unit('attacker', GameSide.Player), unit('target', GameSide.Opponent)],
    ),
    GameSide.Player,
  );
}

/** The listed dice, then ones. */
function d6Stream(dice: readonly number[]): () => number {
  let index = 0;
  return () => dice[index++] ?? 1;
}

const HIT_LOCATION_DICE = { center_torso: [3, 4], head: [6, 6] } as const;

function sessionWeaponHit(
  session: IGameSession,
  damage: number,
  dice: readonly number[],
  weaponName = 'Test Gun',
): IOutcome {
  const d6 = d6Stream(dice);
  const weaponData = {
    weaponId: 'test-gun',
    weaponName,
    damage,
    heat: 0,
  };
  const next = resolveWeaponHit({
    session,
    payload: {
      attackerId: 'attacker',
      targetId: 'target',
      weapons: ['test-gun'],
      weaponAttacks: [weaponData],
      toHitNumber: 4,
      modifiers: [],
    },
    attackerId: 'attacker',
    targetId: 'target',
    weaponId: 'test-gun',
    weaponName,
    weaponData,
    attackRollTotal: 9,
    weaponToHitNumber: 4,
    shotsFired: 1,
    clusterRound: false,
    firingArc: FiringArc.Front,
    arcString: 'front',
    ammoBinIdForResolved: null,
    targetState: session.currentState.units.target,
    turn: session.currentState.turn,
    diceRoller: () => createDiceRoll(d6(), d6()),
  });
  return {
    unit: next.currentState.units.target,
    events: next.events.slice(session.events.length),
  };
}

const GUN: IWeapon = {
  id: 'test-gun',
  name: 'Test Gun',
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  damage: 0,
  heat: 0,
  minRange: 0,
  ammoPerTon: -1,
  destroyed: false,
};

type Site = (scenario: IScenario, dice?: readonly number[]) => IOutcome;

const interactiveWeapon: Site = (scenario, dice) =>
  sessionWeaponHit(
    sessionFor(scenario),
    scenario.damage,
    dice ?? HIT_LOCATION_DICE[locationOf(scenario)],
    scenario.weapon,
  );

const runnerWeapon: Site = (scenario, dice) => {
  const events: IGameEvent[] = [];
  const state = sessionFor(scenario).currentState;
  const manifest = state.units.target.criticalSlotManifest!;
  const next = resolveRunnerWeaponHit({
    currentState: state,
    events,
    gameId: state.gameId,
    unitId: 'attacker',
    targetId: 'target',
    weaponId: 'test-gun',
    weapon: {
      ...GUN,
      name: scenario.weapon ?? GUN.name,
      damage: scenario.damage,
    },
    attackRoll: 9,
    toHitNumber: 4,
    firingArc: FiringArc.Front,
    partialCover: false,
    d6Roller: d6Stream(dice ?? HIT_LOCATION_DICE[locationOf(scenario)]),
    getOrSeedManifest: () => manifest,
  });
  return { unit: next.units.target, events };
};

const interactivePhysical: Site = (scenario) => {
  const session = sessionFor(scenario);
  const d6Roller = d6Stream([]);
  const next = appendPhysicalLocationDamage({
    session,
    turn: 1,
    unitId: 'target',
    sourceUnitId: 'attacker',
    d6Roller,
    damageResult: resolvePhysicalLocationDamage(
      session,
      session.currentState.units.target,
      locationOf(scenario),
      scenario.damage,
      d6Roller,
    ),
  });
  return {
    unit: next.currentState.units.target,
    events: next.events.slice(session.events.length),
  };
};

const runnerPhysical: Site = (scenario) => {
  const events: IGameEvent[] = [];
  const state = sessionFor(scenario).currentState;
  const next = applyPhysicalDamage({
    state,
    events,
    gameId: state.gameId,
    unitId: 'target',
    hitLocation: locationOf(scenario),
    damage: scenario.damage,
    d6Roller: d6Stream([]),
  });
  return { unit: next.units.target, events };
};

/** A 50 ton 'Mech falls where it stands: 5 points, front, center torso. */
const fall: Site = (scenario) => {
  const session = sessionFor(scenario);
  const next = appendUnitFall(session, {
    unitId: 'target',
    pilotingTarget: 2,
    tonnage: 50,
    reason: 'test fall',
    d6Roller: d6Stream([1, 3, 4, 6, 6]),
  });
  return {
    unit: next.currentState.units.target,
    events: next.events.slice(session.events.length),
  };
};

const WEAPON_SITES: ReadonlyArray<readonly [string, Site]> = [
  ['interactive weapon', interactiveWeapon],
  ['runner weapon', runnerWeapon],
];
const SITES: ReadonlyArray<readonly [string, Site]> = [
  ...WEAPON_SITES,
  ['interactive physical', interactivePhysical],
  ['runner physical', runnerPhysical],
];

const damageApplied = (outcome: IOutcome) =>
  outcome.events
    .filter((event) => event.type === GameEventType.DamageApplied)
    .map((event) => event.payload as IDamageAppliedPayload);

describe.each(SITES)('special armor: %s', (_name, hit) => {
  it.each([
    // [damage, armor left, structure left, damage toward the 20 point roll]
    [10, 15, 21, 5],
    [7, 16.5, 21, 3],
    [40, 0, 21, 20],
    [45, 0, 16, 45],
  ])(
    'hardened armor of 20 against %i damage keeps %f armor and %i structure',
    (damage, armor, structure, phaseDamage) => {
      const outcome = hit({ type: 'HARDENED', armor: 20, damage });

      expect(outcome.unit.armor.center_torso).toBe(armor);
      expect(outcome.unit.structure.center_torso).toBe(structure);
      expect(outcome.unit.damageThisPhase).toBe(phaseDamage);
    },
  );

  it('hardened armor spends a half point left by an earlier hit', () => {
    const outcome = hit({ type: 'Hardened', armor: 7.5, damage: 16 });

    expect(outcome.unit.armor.center_torso).toBe(0);
    expect(outcome.unit.structure.center_torso).toBe(20);
  });

  it.each([
    [10, 12, 21, 8],
    [7, 15, 21, 5],
    // Reduced to 24: 20 armor (counted twice toward the roll) and 4 structure.
    [30, 0, 17, 44],
  ])(
    'Ferro-Lamellor armor of 20 against %i damage keeps %i armor and %i structure',
    (damage, armor, structure, phaseDamage) => {
      const outcome = hit({ type: 'FERRO_LAMELLOR', armor: 20, damage });

      expect(outcome.unit.armor.center_torso).toBe(armor);
      expect(outcome.unit.structure.center_torso).toBe(structure);
      expect(outcome.unit.damageThisPhase).toBe(phaseDamage);
    },
  );

  it('leaves Ferro-Lamellor protection behind once the armor is gone', () => {
    const outcome = hit({ type: 'FERRO_LAMELLOR', armor: 0, damage: 10 });

    expect(outcome.unit.structure.center_torso).toBe(11);
  });

  it('does not hurt the pilot when Ferro-Lamellor stops a one point head hit', () => {
    const scenario = {
      type: 'FERRO_LAMELLOR',
      armor: 9,
      structure: 3,
      location: 'head',
    } as const;

    expect(hit({ ...scenario, damage: 1 }).unit).toMatchObject({
      armor: { head: 9 },
      pilotWounds: 0,
    });
    expect(hit({ ...scenario, damage: 2 }).unit.armor.head).toBe(8);
  });

  it('records nothing extra for standard armor', () => {
    const [payload] = damageApplied(
      hit({ type: 'STANDARD', armor: 20, damage: 10 }),
    );

    expect(payload.armorRemaining).toBe(10);
    expect(payload).not.toHaveProperty('phaseDamage');
  });
});

describe.each([
  ['interactive physical', interactivePhysical],
  ['runner physical', runnerPhysical],
] as const)('impact and reflective armor: %s', (_name, hit) => {
  it.each([
    // [type, damage, armor left, structure left, damage toward the 20 point roll]
    // Two points for every three: TWRulesArmor.java:163.
    ['IMPACT_RESISTANT', 10, 13, 21, 7],
    ['IMPACT_RESISTANT', 5, 16, 21, 4],
    ['IMPACT_RESISTANT', 1, 19, 21, 1],
    ['IMPACT_RESISTANT', 33, 0, 19, 22],
    // Extra damage up to half the armor: TWDamageManager.java:3520-3534.
    ['REFLECTIVE', 6, 8, 21, 12],
    // Broken armor stops half of itself, counted twice: :3698-3708.
    ['REFLECTIVE', 16, 0, 15, 26],
  ])(
    '%s armor of 20 against %i damage keeps %i armor and %i structure',
    (type, damage, armor, structure, phaseDamage) => {
      const outcome = hit({ type, armor: 20, damage });

      expect(outcome.unit.armor.center_torso).toBe(armor);
      expect(outcome.unit.structure.center_torso).toBe(structure);
      expect(outcome.unit.damageThisPhase).toBe(phaseDamage);
    },
  );
});

describe.each(WEAPON_SITES)('impact and reflective armor: %s', (_name, hit) => {
  it.each([
    // [type, weapon, damage, armor left, structure left, phase damage]
    ['REFLECTIVE', 'Medium Laser', 10, 15, 21, 5],
    ['REFLECTIVE', 'ER PPC', 15, 13, 21, 7],
    ['REFLECTIVE', 'Plasma Rifle', 10, 15, 21, 5],
    ['REFLECTIVE', 'Small Laser', 1, 19, 21, 1],
    ['REFLECTIVE', 'Heavy Laser', 44, 0, 19, 42],
    ['REFLECTIVE', 'Test Gun', 10, 10, 21, 10],
    // TWDamageManager ignores the reductions of a re-engineered laser.
    ['REFLECTIVE', 'Re-engineered Medium Laser', 6, 14, 21, 6],
    ['IMPACT_RESISTANT', 'Medium Laser', 10, 10, 21, 10],
  ])(
    '%s armor of 20 hit by a %s for %i keeps %i armor and %i structure',
    (type, weapon, damage, armor, structure, phaseDamage) => {
      const outcome = hit({ type, armor: 20, damage, weapon });

      expect(outcome.unit.armor.center_torso).toBe(armor);
      expect(outcome.unit.structure.center_torso).toBe(structure);
      expect(outcome.unit.damageThisPhase).toBe(phaseDamage);
    },
  );
});

describe('impact and reflective armor: falls', () => {
  it.each([
    ['STANDARD', 15],
    ['IMPACT_RESISTANT', 16],
    ['REFLECTIVE', 10],
  ])('%s armor of 20 after a 5 point fall keeps %i', (type, left) => {
    const outcome = fall({ type, armor: 20, damage: 0 });

    expect(outcome.unit.armor.center_torso).toBe(left);
  });
});

describe('impact and reflective armor: mines are not impact damage', () => {
  it.each(['IMPACT_RESISTANT', 'REFLECTIVE'])('%s legs', (type) => {
    const events: IGameEvent[] = [];
    const state = sessionFor({ type, armor: 20, damage: 0 }).currentState;
    const { target } = applyMineDamageToBattleMech({
      currentState: state,
      events,
      gameId: state.gameId,
      unitId: 'target',
      damagePerLeg: 6,
      phase: GamePhase.Movement,
      d6Roller: () => 1,
    }).units;

    expect(target.armor).toMatchObject({ left_leg: 14, right_leg: 14 });
  });
});

describe.each(WEAPON_SITES)('through-armor hits: %s', (_name, hit) => {
  const criticals = (outcome: IOutcome) =>
    outcome.events.filter(
      (event) => event.type === GameEventType.CriticalHitResolved,
    ).length;
  // Hit location 2, then sixes for any critical roll and slot.
  const throughArmor = [1, 1, 6, 6, 6, 6, 6, 6];

  it('hardened armor does not make a unit immune', () => {
    const outcome = hit(
      { type: 'HARDENED', armor: 20, damage: 10 },
      throughArmor,
    );

    expect(outcome.unit.armor.center_torso).toBe(15);
    expect(criticals(outcome)).toBe(1);
  });

  it.each([
    // [each die, quirks, criticals]: -2 for the armor, +2 for a prototype.
    [4, [], 0],
    [4, ['prototype'], 1],
    [3, ['prototype'], 0],
  ])('adds the hardened -2 to the unit quirk: %i %j', (die, quirks, count) => {
    const dice = [1, 1, die, die, die, die];
    const outcome = hit(
      { type: 'HARDENED', armor: 20, damage: 10, quirks },
      dice,
    );

    expect(criticals(outcome)).toBe(count);
  });

  it('a hit that does no damage, such as a NARC pod, scores no critical', () => {
    const outcome = hit(
      { type: 'STANDARD', armor: 20, damage: 0 },
      throughArmor,
    );

    expect(outcome.events.map((event) => event.type)).toContain(
      GameEventType.AttackResolved,
    );
    expect(criticals(outcome)).toBe(0);
  });

  it('Ferro-Lamellor armor that stops the whole hit stops the critical', () => {
    expect(
      criticals(
        hit({ type: 'FERRO_LAMELLOR', armor: 20, damage: 1 }, throughArmor),
      ),
    ).toBe(0);
    expect(
      criticals(
        hit({ type: 'FERRO_LAMELLOR', armor: 20, damage: 5 }, throughArmor),
      ),
    ).toBe(1);
  });
});

describe('special armor: runner mines', () => {
  it('halves mine damage on hardened legs', () => {
    const events: IGameEvent[] = [];
    const state = sessionFor({
      type: 'HARDENED',
      armor: 20,
      damage: 0,
    }).currentState;
    const { target } = applyMineDamageToBattleMech({
      currentState: state,
      events,
      gameId: state.gameId,
      unitId: 'target',
      damagePerLeg: 5,
      phase: GamePhase.Movement,
      d6Roller: () => 1,
    }).units;

    expect(target.armor).toMatchObject({ left_leg: 17.5, right_leg: 17.5 });
    expect(target.damageThisPhase).toBe(4);
  });
});

const vehiclePoints = (
  front: number,
): Partial<Record<VehicleLocation, number>> => ({
  [VehicleLocation.FRONT]: front,
  [VehicleLocation.LEFT]: 5,
  [VehicleLocation.RIGHT]: 5,
  [VehicleLocation.REAR]: 5,
});

describe('special armor: vehicles', () => {
  it.each([
    ['HARDENED', 10, 15],
    ['FERRO_LAMELLOR', 10, 12],
  ])(
    '%s front armor of 20 against %i damage keeps %i',
    (type, damage, left) => {
      const session = sessionFor({ type, armor: 20, damage });
      const vehicle: IGameUnit = {
        ...session.units[1],
        unitType: 'Vehicle' as IGameUnit['unitType'],
        armorTypeByLocation: { [VehicleLocation.FRONT]: type },
        vehicleInit: {
          motionType: GroundMotionType.TRACKED,
          originalCruiseMP: 4,
          armor: vehiclePoints(20),
          structure: vehiclePoints(5),
        },
      };
      const started = startGame(
        createGameSession(session.config, [session.units[0], vehicle]),
        GameSide.Player,
      );
      const outcome = sessionWeaponHit(started, damage, [3, 4]);

      expect(damageApplied(outcome)).toMatchObject([
        { location: 'Front', armorRemaining: left },
      ]);
    },
  );
});

describe('reflective armor: vehicles', () => {
  it.each([
    ['Medium Laser', 10, 15],
    ['Test Gun', 10, 10],
  ])(
    'front armor of 20 hit by a %s for %i keeps %i',
    (weapon, damage, left) => {
      const type = 'REFLECTIVE';
      const session = sessionFor({ type, armor: 20, damage });
      const vehicle: IGameUnit = {
        ...session.units[1],
        unitType: 'Vehicle' as IGameUnit['unitType'],
        armorTypeByLocation: { [VehicleLocation.FRONT]: type },
        vehicleInit: {
          motionType: GroundMotionType.TRACKED,
          originalCruiseMP: 4,
          armor: vehiclePoints(20),
          structure: vehiclePoints(5),
        },
      };
      const started = startGame(
        createGameSession(session.config, [session.units[0], vehicle]),
        GameSide.Player,
      );
      const outcome = sessionWeaponHit(started, damage, [3, 4], weapon);

      expect(damageApplied(outcome)).toMatchObject([
        { location: 'Front', armorRemaining: left },
      ]);
    },
  );
});

describe('impact and reflective armor: blows against a vehicle', () => {
  it.each([
    // Impact resistance is for 'Mechs alone: TWDamageManager.java:3237-3238.
    ['IMPACT_RESISTANT', 10],
    // A vehicle's reflective armor does take more from a blow (:3520-3534).
    ['REFLECTIVE', 4],
  ])('%s front armor of 20 struck for 10 keeps %i', (type, left) => {
    const { state } = vehicleResolveDamage(
      createVehicleCombatState({
        unitId: 'target',
        motionType: GroundMotionType.TRACKED,
        originalCruiseMP: 4,
        armor: vehiclePoints(type === 'REFLECTIVE' ? 24 : 20),
        structure: vehiclePoints(5),
      }),
      {
        dice: [3, 4],
        roll: 7,
        direction: 'front',
        location: 'front',
        isTAC: false,
      },
      10,
      {
        physical: true,
        armorTypeByLocation: { [VehicleLocation.FRONT]: type },
      },
    );

    expect(state.armor).toMatchObject({ [VehicleLocation.FRONT]: left });
  });
});

describe('special armor: units from the catalog', () => {
  const catalog = (file: string): IFullUnit =>
    JSON.parse(readFileSync(join('public/data/units', file), 'utf8'));
  const titan = catalog(
    "battlemechs/3-succession-wars/standard/Titan TI-1Ak 'Highshooter'.json",
  );
  const cephalus = catalog('battlemechs/5-civil-war/standard/Cephalus A.json');

  function seeded(fullUnit: IFullUnit): IUnitGameState {
    const adapted = { ...adaptUnitFromData(fullUnit), id: 'target' };
    const { armorByLocation, armorTypeByLocation, ...unit } = sessionFor({
      type: 'STANDARD',
      armor: 1,
      damage: 0,
    }).units[1];
    expect([armorByLocation, armorTypeByLocation]).toBeDefined();
    const units = gameUnitsWithAdaptedCombatSeeds([unit], [adapted], []);
    return createGameSession(
      {
        mapRadius: 5,
        turnLimit: 0,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      units,
    ).currentState.units.target;
  }

  const berserker = catalog(
    'battlemechs/6-dark-age/standard/Berserker BRZ-D4.json',
  );
  const legionnaire = catalog(
    'battlemechs/5-civil-war/standard/Legionnaire LGN-2F.json',
  );

  it.each([
    ['HARDENED', titan],
    ['FERRO_LAMELLOR', cephalus],
    ['IMPACT_RESISTANT', berserker],
    ['REFLECTIVE', legionnaire],
  ])('gives interactive units their %s armor, front and rear', (type, unit) => {
    expect(seeded(unit).armorTypeByLocation).toMatchObject({
      center_torso: type,
      center_torso_rear: type,
      left_leg: type,
    });
  });

  it('records no armor types for a unit without special armor', () => {
    const standard = { ...titan, armor: { ...titan.armor, type: 'STANDARD' } };

    expect(
      seeded(standard as unknown as IFullUnit).armorTypeByLocation,
    ).toBeUndefined();
  });

  it('reads patchwork armor per location', () => {
    const patchwork = {
      ...titan,
      armor: {
        ...titan.armor,
        type: 'PATCHWORK',
        typeByLocation: { LEFT_LEG: 0, CENTER_TORSO: 4, HEAD: 16 },
      },
    } as unknown as IFullUnit;

    expect(seeded(patchwork).armorTypeByLocation).toMatchObject({
      left_leg: 'Standard',
      center_torso: 'Hardened',
      center_torso_rear: 'Hardened',
      head: 'Ferro-Lamellor',
    });
    // Only hardened legs slow a unit down.
    expect(adaptUnitFromData(patchwork).runMP).toBe(5);
  });

  it('takes one MP off the run of a unit with hardened legs', () => {
    const capabilities = [
      toMovementCapability(adaptUnitFromData(titan)),
      toMovementCapability(adaptUnitFromData(titan)),
    ];

    for (const capability of capabilities) {
      expect(capability).toMatchObject({ walkMP: 3, runMP: 4 });
      expect(getMaxMP(capability, MovementType.Sprint)).toBe(5);
      // Two MP of heat: walk 1, run 2 - 1.
      expect(getMaxMP(capability, MovementType.Run, 2)).toBe(1);
      expect(applyActiveMPBoosters(capability, true, false)).toMatchObject({
        runMP: 5,
        sprintMP: 7,
      });
      expect(applyActiveMPBoosters(capability, true, true)).toMatchObject({
        runMP: 7,
        sprintMP: 8,
      });
    }
    expect(adaptUnitFromData(cephalus).runMP).toBe(
      calculateRunMP(adaptUnitFromData(cephalus).walkMP),
    );
  });
});
