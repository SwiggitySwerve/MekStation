/** QuadVees in both modes, played as a player's battle is. */
import {
  Facing,
  GameEventType,
  GamePhase,
  MovementType,
  TerrainType,
  type IUnitGameState,
} from '@/types/gameplay';
import { toMovementCapability } from '@/utils/gameplay/adaptedUnitProjection';
import { deriveReachableHexes } from '@/utils/gameplay/movement/reachableEnvelope';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { getEligiblePhysicalAttacks } from '@/utils/gameplay/physicalAttacks';
import {
  calculatePSRModifiers,
  createDamagePSR,
} from '@/utils/gameplay/pilotingSkillRolls';
import { buildPsrUnitModifierInputs } from '@/utils/gameplay/pilotingSkillRolls/unitModifierInputs';
import { torsoTwistRange } from '@/utils/gameplay/weaponMountFiringArc';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const AT = 'battlemechs/6-dark-age/experimental/';
const HARPAGOS = `${AT}Harpagos Unknown`;
const NOTOS = `${AT}Notos Prime`;

const quadVee = ({ session }: ICatalogBattle): IUnitGameState =>
  session.getSession().currentState.units.attacker;

/** On to the next movement phase, and a change to `mode` in it. */
function convert(battle: ICatalogBattle, mode: 'vehicle' | 'mek'): void {
  const { session } = battle;
  while (session.getSession().currentState.phase !== GamePhase.Movement)
    session.advancePhase();
  session.applyRuntimeMovementState('attacker', {
    source: 'conversion_action',
    conversionMode: mode,
    conversionStepCount: 1,
    conversionMpCost: 2,
    unitHeight: null,
  });
}

function standStill(battle: ICatalogBattle): void {
  const { position, facing } = quadVee(battle);
  battle.session.applyMovement(
    'attacker',
    position,
    facing,
    MovementType.Stationary,
  );
  battle.nextWeaponPhase();
}

/** A turn later, settled in vehicle mode. */
function driving(battle: ICatalogBattle): ICatalogBattle {
  convert(battle, 'vehicle');
  standStill(battle);
  battle.nextWeaponPhase();
  return battle;
}

function movement(battle: ICatalogBattle) {
  const capability = battle.session.getMovementCapability('attacker');
  return resolveRuntimeMovementCapability(
    quadVee(battle),
    capability ?? undefined,
  )!;
}

/** The unit with the slots of its legs marked destroyed. */
function withHitSlots(
  unit: IUnitGameState,
  slotIndex: number,
  legs: readonly string[],
): IUnitGameState {
  const manifest = { ...unit.criticalSlotManifest };
  for (const leg of legs)
    manifest[leg] = manifest[leg].map((slot) =>
      slot.slotIndex === slotIndex ? { ...slot, destroyed: true } : slot,
    );
  return { ...unit, criticalSlotManifest: manifest };
}

it.each([
  [HARPAGOS, [4, 6], [4, 6], 'tracked'],
  // Wheels add 1 MP (QuadVee.java:173-175).
  [NOTOS, [5, 8], [6, 9], 'wheeled'],
] as const)('%s moves in both modes', (unit, walking, onDrive, mode) => {
  const battle = catalogBattle(unit, 3);
  const legs = movement(battle);
  expect([legs.walkMP, legs.runMP]).toEqual(walking);
  expect(legs.movementHeatProfile).toBe('mek');

  convert(battle, 'vehicle');
  // While it converts it spends the MP of the mode it began in.
  expect(movement(battle).walkMP).toBe(walking[0]);
  standStill(battle);

  const drive = movement(battle);
  expect([drive.walkMP, drive.runMP]).toEqual(onDrive);
  expect(drive.movementMode).toBe(mode);
  expect(drive.movementHeatProfile).toBe('none');
  expect(drive.jumpMP).toBe(0);
  expect(drive.unitHeight).toBe(0);
  expect(drive.waterCapability?.sealedDrive).toBe(true);
});

it('loses a quarter of its cruise for each track or leg, and nothing for a hip', () => {
  const battle = driving(catalogBattle(HARPAGOS, 3));
  const whole = quadVee(battle);
  const undamaged = toMovementCapability(battle.attacker);
  const cruise = (unit: IUnitGameState) =>
    resolveRuntimeMovementCapability(unit, undamaged)?.walkMP;
  expect(cruise(withHitSlots(whole, 5, ['left_arm']))).toBe(3);
  expect(
    cruise({
      ...withHitSlots(whole, 5, ['left_arm']),
      destroyedLocations: ['right_leg'],
    }),
  ).toBe(2);
  const all = ['left_arm', 'right_arm', 'left_leg', 'right_leg'];
  expect(cruise(withHitSlots(whole, 5, all))).toBe(0);
  expect(cruise(withHitSlots(whole, 0, all))).toBe(4);
});

it('turns its torso all the way round, on its legs until the gyro is hit', () => {
  const battle = catalogBattle(HARPAGOS, 3);
  const onLegs = quadVee(battle);
  const hit = (unit: IUnitGameState, gyroHits: number, gyroType?: string) =>
    torsoTwistRange({
      ...unit,
      ...(gyroType && { gyroType }),
      componentDamage: { ...unit.componentDamage!, gyroHits },
    });
  expect([0, 1, 2].map((hits) => hit(onLegs, hits))).toEqual([3, 2, 1]);
  expect(hit(onLegs, 1, 'Heavy-Duty')).toBe(3);

  const drives = quadVee(driving(battle));
  expect([0, 1, 2].map((hits) => hit(drives, hits))).toEqual([3, 3, 3]);
});

it('fires behind itself with the turret turned', () => {
  const battle = catalogBattle(HARPAGOS, 3);
  const { session, target } = battle;
  while (session.getSession().currentState.phase !== GamePhase.Movement)
    session.advancePhase();
  const { position } = quadVee(battle);
  session.applyMovement('attacker', position, Facing.South, MovementType.Walk);
  battle.nextWeaponPhase();
  session.torsoTwist('attacker', Facing.North);
  const { events } = battle.fire(
    [battle.attacker.weapons[0].id],
    [6, 6, 3, 3, 3, 3],
  );
  expect(events.map(({ type }) => type)).toContain(
    GameEventType.AttackResolved,
  );
  expect(target.id).toBe('target');
});

it('adds 3 to its shots in the turn it converts, and not after', () => {
  const battle = catalogBattle(HARPAGOS, 3);
  const needed = () => {
    const { events } = battle.fire(
      [battle.attacker.weapons[0].id],
      [1, 1, 3, 3],
    );
    const shot = events.find(
      ({ type }) => type === GameEventType.AttackDeclared,
    )?.payload as { modifiers: readonly { name: string; value: number }[] };
    return shot.modifiers.find(({ name }) => name === 'Converting')?.value;
  };
  convert(battle, 'vehicle');
  standStill(battle);
  expect(needed()).toBe(3);
  battle.nextWeaponPhase();
  expect(needed()).toBeUndefined();
});

it('kicks on its four legs, and makes only a charge on its tracks', () => {
  const battle = catalogBattle(HARPAGOS, 1);
  const allowed = () => {
    const { units } = battle.session.getSession().currentState;
    return getEligiblePhysicalAttacks(units.attacker, units.target, {
      attackerTonnage: 75,
      attackerPilotingSkill: 5,
    })
      .filter(({ restrictionsFailed }) => restrictionsFailed.length === 0)
      .map(({ attackType }) => attackType);
  };
  expect(allowed()).toContain('kick');
  expect(allowed()).not.toContain('punch');
  driving(battle);
  expect(allowed()).toEqual(['charge']);
});

it('has the piloting bonus of four legs on its legs only', () => {
  const battle = catalogBattle(HARPAGOS, 3);
  const bonus = () => {
    const unit = quadVee(battle);
    return calculatePSRModifiers({
      psr: createDamagePSR('attacker'),
      componentDamage: unit.componentDamage!,
      pilotWounds: 0,
      ...buildPsrUnitModifierInputs(unit, null),
    }).some(({ name }) => name === 'Quad bonus');
  };
  expect(bonus()).toBe(true);
  convert(battle, 'vehicle');
  expect(bonus()).toBe(false);
  standStill(battle);
  expect(bonus()).toBe(false);
});

it('counts any lost track or wheel once on a drive roll, and no gyro', () => {
  const battle = driving(catalogBattle(HARPAGOS, 4));
  const lines = (unit: IUnitGameState) =>
    calculatePSRModifiers({
      psr: createDamagePSR('attacker'),
      componentDamage: { ...unit.componentDamage!, gyroHits: 1 },
      pilotWounds: 0,
      ...buildPsrUnitModifierInputs(unit, null),
    }).map(({ name, value }) => [name, value]);
  const whole = quadVee(battle);
  const damage = lines(whole);
  expect(damage).not.toContainEqual(['Motive damage', 3]);
  for (const legs of [['left_leg'], ['left_leg', 'right_arm']])
    expect(lines(withHitSlots(whole, 5, legs))).toEqual([
      ['Motive damage', 3],
      ...damage,
    ]);
});

/** Why the hex ahead is closed to a walk, or 'open', with that terrain in it. */
function ahead(
  battle: ICatalogBattle,
  features: readonly { readonly type: TerrainType; readonly level: number }[],
  unit = quadVee(battle),
): string {
  const { hexes } = battle.session.getGrid();
  const { q, r } = unit.position;
  const key = `${q},${r - 1}`;
  hexes.set(key, { ...hexes.get(key)!, terrain: JSON.stringify(features) });
  const range = deriveReachableHexes(
    unit,
    MovementType.Walk,
    battle.session.getGrid(),
    battle.session.getMovementCapability('attacker')!,
  ).find(({ hex }) => hex.q === q && hex.r === r - 1)!;
  return range.reachable ? 'open' : (range.blockedReason ?? 'closed');
}

describe('the ground a QuadVee drives on (Mek.java:5090-5125)', () => {
  const [ROUGH, LIGHT, HEAVY, SNOW, WATER] = (
    [
      [TerrainType.Rough, 1],
      [TerrainType.LightWoods, 1],
      [TerrainType.HeavyWoods, 1],
      [TerrainType.Snow, 2],
      [TerrainType.Water, 1],
    ] as const
  ).map(([type, level]) => ({ type, level }));
  const DIRT_ROAD = { type: TerrainType.Road, level: 3 };

  it.each([
    ['tracks through light woods', HARPAGOS, [LIGHT], 'open'],
    ['tracks over rough ground', HARPAGOS, [ROUGH], 'open'],
    ['tracks not into heavy woods', HARPAGOS, [HEAVY], /Heavy woods keep/],
    // A dirt road opens these to a vehicle.
    ['nor on a road there', HARPAGOS, [HEAVY, DIRT_ROAD], /Heavy woods keep/],
    ['wheels not into light woods', NOTOS, [LIGHT, DIRT_ROAD], /Light woods/],
    ['wheels not into rough ground', NOTOS, [ROUGH, DIRT_ROAD], /Rough/],
    ['wheels not into deep snow', NOTOS, [SNOW], /Deep snow keeps/],
    ['tracks into water', HARPAGOS, [WATER], 'open'],
  ])('%s', (_what, unit, features, answer) => {
    expect(ahead(driving(catalogBattle(unit, 6)), features)).toEqual(
      answer === 'open' ? 'open' : expect.stringMatching(answer),
    );
  });

  it('gets no help from a driver with Cross-Country', () => {
    const battle = driving(catalogBattle(HARPAGOS, 6));
    const trained = { ...quadVee(battle), abilities: ['cross_country'] };
    expect(ahead(battle, [HEAVY], trained)).toMatch(/Heavy woods keep/);
  });

  it('walks through all of it on its legs', () => {
    const battle = catalogBattle(NOTOS, 6);
    while (
      battle.session.getSession().currentState.phase !== GamePhase.Movement
    )
      battle.session.advancePhase();
    for (const feature of [HEAVY, ROUGH, SNOW, WATER])
      expect(ahead(battle, [feature])).toBe('open');
  });

  it.each(['vehicle', 'mek'] as const)(
    'is held by its tracks, and by water, while it converts: %s',
    (mode) => {
      const battle = catalogBattle(HARPAGOS, 6);
      if (mode === 'mek') driving(battle);
      convert(battle, mode);
      expect(ahead(battle, [HEAVY])).toMatch(/Heavy woods keep/);
      expect(ahead(battle, [WATER])).toMatch(/^Water /);
      expect(ahead(battle, [])).toBe('open');
    },
  );
});
