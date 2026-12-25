import type { IAdaptedUnit } from '@/engine/types';
import type { Facing, HexTargetKind, IHexTerrain } from '@/types/gameplay';

import { COMBAT_MISSION_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatMissionBaselineSchemaPack';
import { COMBAT_RANGED_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatRangedBaselineSchemaPack';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameEventType, GamePhase, TerrainType } from '@/types/gameplay';
import { deriveTurnWeaponUsage } from '@/utils/gameplay/attackResolutionLifecycle';
import { createPhysicalAttackDeclaredEvent } from '@/utils/gameplay/gameEvents';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import { deriveState } from '@/utils/gameplay/gameState/gameStateReducer';
import { START_FIRES } from '@/utils/gameplay/hexFireId';
import { coordToKey, hexNeighbor } from '@/utils/gameplay/hexMath';
import { physicalAttackLimit } from '@/utils/gameplay/physicalTiming';
import {
  createGridFromHexTerrain,
  createRecoveredGridFromSession,
} from '@/utils/gameplay/sessionTerrain';

import { InteractiveSession } from '../GameEngine';
import {
  adjacent,
  changes,
  depot,
  features,
  placements,
  roster,
  target,
  units,
} from './damageableCover.test-helpers';
import { recordEvent } from './recordEvent';

const woods: IHexTerrain = {
  coordinate: adjacent,
  elevation: 0,
  features: [{ type: TerrainType.LightWoods, level: 1 }],
};

/** A battle in the weapon phase; `dice` follow the initiative roll. */
function battle(
  tile: IHexTerrain,
  dice: number[],
  weaponCount = 1,
  rules: readonly string[] = [],
  dressed: Partial<IAdaptedUnit> = {},
) {
  const grid = createGridFromHexTerrain(7, [tile]);
  const [plain, defender] = units(weaponCount);
  const attacker = { ...plain, ...dressed };
  const queue = [6, 6, 1, 1, ...dice];
  const roller = jest.fn(() => {
    const die = queue.shift();
    if (die === undefined) throw new Error('Unexpected die');
    return die;
  });
  const live = new InteractiveSession(
    7,
    10,
    new SeededRandom(42),
    grid,
    [attacker],
    [defender],
    roster,
    {},
    roller,
    rules,
  );
  live.advancePhase();
  live.advancePhase();
  return { live, grid, roller };
}

const order = (targetKind: HexTargetKind, weaponIds = ['ml-0']) => ({
  attackerId: 'attacker',
  hex: adjacent,
  targetKind,
  weaponIds,
});

const types = (live: InteractiveSession) =>
  live.getSession().events.map((event) => event.type);

describe('shooting at a hex in a battle', () => {
  it('sets the woods on fire, which smoke from the end of that turn', () => {
    // Hit on 12, then 7 lights them with a laser; the wind blows north.
    const { live, grid } = battle(woods, [6, 6, 4, 3, 1], 1, [START_FIRES]);
    live.applyHexAttack(order('ignite'));
    live.advancePhase();
    expect(features(grid, woods).map(({ type }) => type)).toEqual([
      TerrainType.LightWoods,
      TerrainType.Fire,
    ]);
    expect(live.getSession().events).toContainEqual(
      expect.objectContaining({
        type: GameEventType.HexAttackResolved,
        payload: expect.objectContaining({
          damage: 0,
          ignitionRoll: 7,
          ignitionNumber: 7,
        }),
      }),
    );
    live.advancePhase();
    live.advancePhase();
    live.advancePhase();
    const { id, events, currentState } = live.getSession();
    expect(currentState.turn).toBe(2);
    expect(currentState.windDirection).toBe(0);
    expect(deriveState(id, events)).toEqual(currentState);
    expect(changes(live.getSession()).map(({ reason }) => reason)).toContain(
      'smoke',
    );
    expect(createRecoveredGridFromSession(live.getSession()).hexes).toEqual(
      grid.hexes,
    );
    for (const event of events) {
      if (event.type !== GameEventType.TerrainChanged) continue;
      const registered = COMBAT_MISSION_BASELINE_SCHEMA_PACK.find(
        (entry) => entry.eventType === event.type,
      );
      expect(() => registered?.schemas[0]?.parse(event.payload)).not.toThrow();
    }
  });

  // TWGameManager.java:11998-12015: 8 for snow, 10 for ice alone.
  const { LightWoods, Snow, Ice, Water, Mud, Fire } = TerrainType;
  it.each([
    ['melts snow on 8', 'Flamer', [Snow], [4, 4], [LightWoods, Mud]],
    ['melts no snow on 7', 'Flamer', [Snow], [4, 3, 2, 1], [LightWoods, Snow]],
    [
      'lights the woods after 7',
      'Flamer',
      [Snow],
      [4, 3, 2, 2],
      [LightWoods, Snow, Fire],
    ],
    ['melts ice on 10', 'Flamer', [Ice, Water], [5, 5], [LightWoods, Water]],
    [
      'melts no ice on 9',
      'Flamer',
      [Ice, Water],
      [5, 4, 1, 1],
      [LightWoods, Ice, Water],
    ],
    ['is no hot gun', 'Medium Laser', [Snow], [6, 6], [LightWoods, Snow, Fire]],
  ] as const)(
    'a shot that would light frozen woods %s',
    (_, name, frozen, dice, left) => {
      const tile: IHexTerrain = {
        ...woods,
        features: [LightWoods, ...frozen].map((type) => ({ type, level: 1 })),
      };
      const [{ weapons }] = units(1);
      const { live, grid, roller } = battle(
        tile,
        [6, 6, ...dice],
        1,
        [START_FIRES],
        { weapons: weapons.map((weapon) => ({ ...weapon, name })) },
      );
      live.applyHexAttack(order('ignite'));
      live.advancePhase();
      expect(roller).toHaveBeenCalledTimes(6 + dice.length);
      expect(features(grid, tile).map(({ type }) => type)).toEqual(left);
      const { id, events, currentState } = live.getSession();
      expect(deriveState(id, events)).toEqual(currentState);
    },
  );

  it.each([
    ['drops who stands on the ice', Ice, true],
    ['drops nobody through snow alone', Snow, false],
  ])('a flamer that melts a hex %s', (_, frozen, prone) => {
    const tile: IHexTerrain = {
      coordinate: target,
      elevation: 0,
      features: [LightWoods, frozen, Water].map((type) => ({ type, level: 1 })),
    };
    const [{ weapons }] = units(1);
    const { live } = battle(
      tile,
      [6, 6, 5, 5, ...Array.from({ length: 20 }, () => 3)],
      1,
      [START_FIRES],
      { weapons: weapons.map((weapon) => ({ ...weapon, name: 'Flamer' })) },
    );
    live.applyHexAttack({ ...order('ignite'), hex: target });
    live.advancePhase();
    expect(changes(live.getSession()).map(({ reason }) => reason)).toEqual([
      'melted',
    ]);
    expect(live.getSession().currentState.units.target.prone ?? false).toBe(
      prone,
    );
  });

  // WeaponHandler.java:1887-1899: 5 or less on 2d6, then the laser's 7 with 2
  // for the accident and, for a light building, -2.
  it.each([
    ['lights', [2, 3, 3, 4], ['light_woods', 'building', 'fire'], undefined, 0],
    ['misses', [2, 3, 3, 3], ['light_woods', 'building'], 45, 5],
    ['stays calm at', [3, 3], ['light_woods', 'building'], 45, 5],
  ] as const)(
    'a shot at woods around a building %s it by accident',
    (_, dice, left, terrainFactor, damage) => {
      const tile: IHexTerrain = {
        ...woods,
        features: [
          { type: TerrainType.LightWoods, level: 1 },
          { type: TerrainType.Building, level: 1, constructionFactor: 15 },
        ],
      };
      const { live, grid, roller } = battle(tile, [6, 6, ...dice], 1, [
        START_FIRES,
      ]);
      live.applyHexAttack(order('woods'));
      live.advancePhase();
      expect(roller).toHaveBeenCalledTimes(6 + dice.length);
      const after = features(grid, tile);
      expect(after.map(({ type }) => type)).toEqual(left);
      // The shot that lights the hex clears nothing.
      expect(after[0]?.terrainFactor).toBe(terrainFactor);
      expect(live.getSession().events).toContainEqual(
        expect.objectContaining({
          type: GameEventType.HexAttackResolved,
          payload: expect.objectContaining({ damage }),
        }),
      );
    },
  );

  it('does not offer to light a hex without the rule', () => {
    const { live } = battle(woods, []);
    expect(() => live.applyHexAttack(order('ignite'))).toThrow(
      'That hex cannot be set on fire',
    );
  });

  it('damages the woods, makes heat and replays from the events', () => {
    const { live, grid, roller } = battle(woods, [6, 6]);
    live.applyHexAttack(order('woods'));
    live.advancePhase();

    expect(roller).toHaveBeenCalledTimes(6);
    expect(changes(live.getSession())).toEqual([
      expect.objectContaining({ hex: adjacent, reason: 'weapons_fire' }),
    ]);
    const damaged = [
      { type: TerrainType.LightWoods, level: 1, terrainFactor: 45 },
    ];
    expect(features(grid, woods)).toEqual(damaged);
    expect(
      features(createRecoveredGridFromSession(live.getSession()), woods),
    ).toEqual(damaged);
    const { id, events, currentState } = live.getSession();
    expect(deriveState(id, events)).toEqual(currentState);
    expect(currentState.units.attacker.weaponsFiredThisTurn).toEqual(['ml-0']);

    for (const event of events) {
      const registered = COMBAT_RANGED_BASELINE_SCHEMA_PACK.find(
        (entry) => entry.eventType === event.type,
      );
      if (event.type.startsWith('hex_attack'))
        expect(() =>
          registered?.schemas[0]?.parse(event.payload),
        ).not.toThrow();
    }

    live.advancePhase();
    expect(live.getSession().currentState.phase).toBe(GamePhase.Heat);
    live.advancePhase();
    expect(live.getSession().events).toContainEqual(
      expect.objectContaining({
        type: GameEventType.HeatGenerated,
        payload: expect.objectContaining({ amount: 3, source: 'firing' }),
      }),
    );
  });

  it('brings a building down once its construction factor is gone', () => {
    const { live, grid } = battle(depot, [1, 1, 1, 1, 1, 1], 3);
    live.applyHexAttack(order('building', ['ml-0', 'ml-1', 'ml-2']));
    live.advancePhase();
    // CF 12 takes 5 and 5, then the rest. Gunnery 2 against an immobile
    // target needs no more than a 2.
    expect(changes(live.getSession())).toHaveLength(3);
    expect(features(grid)).toEqual([{ type: TerrainType.Rubble, level: 1 }]);
  });

  it('hits a building next door without regard to the range modifiers', () => {
    const from = placements[0].position;
    const nextDoor = { q: from.q, r: from.r - 1 };
    const { live } = battle({ ...depot, coordinate: nextDoor }, []);
    live.applyHexAttack({ ...order('building'), hex: nextDoor });
    expect(live.getSession().events).toContainEqual(
      expect.objectContaining({
        type: GameEventType.HexAttackDeclared,
        payload: expect.objectContaining({
          range: 1,
          weaponAttacks: [expect.objectContaining({ toHitNumber: 2 })],
        }),
      }),
    );
  });

  it('refuses a second order, an open hex and an unknown weapon', () => {
    const { live } = battle(woods, []);
    const before = live.getSession();
    expect(() => live.applyHexAttack(order('building'))).toThrow(
      'No building in that hex',
    );
    expect(() => live.applyHexAttack(order('woods', ['ml-9']))).toThrow(
      'Invalid weapon selection',
    );
    expect(live.getSession()).toBe(before);
    live.applyHexAttack(order('woods'));
    expect(types(live)).toContain(GameEventType.HexAttackDeclared);
    expect(types(live)).toContain(GameEventType.AttackLocked);
    expect(() => live.applyHexAttack(order('woods'))).toThrow(
      'already declared',
    );
  });

  it('leaves the other weapons free when the unit keeps firing', () => {
    // Each shot hits on 12; the laser at the unit then rolls a leg location.
    const { live } = battle(woods, [6, 6, 2, 3, 6, 6], 2);
    live.applyHexAttack({ ...order('woods'), keepsFiring: true });
    expect(types(live)).not.toContain(GameEventType.AttackLocked);

    // The hex was the first target: the torso stays put and its weapon is used.
    const { facing } = live.getSession().currentState.units.attacker;
    live.torsoTwist('attacker', ((facing + 1) % 6) as Facing);
    expect(types(live)).not.toContain(GameEventType.FacingChanged);
    expect(() => live.applyHexAttack(order('woods'))).toThrow(
      'Invalid weapon selection',
    );
    const volley = (weaponId: string) =>
      live.applyVolley('attacker', [
        { targetId: 'target', weaponIds: [weaponId], modesByWeaponId: {} },
      ]);
    volley('ml-0');
    expect(types(live)).not.toContain(GameEventType.AttackDeclared);
    volley('ml-1');

    const shot = live
      .getSession()
      .events.find(({ type }) => type === GameEventType.AttackDeclared);
    expect(shot?.payload).toMatchObject({
      weapons: ['ml-1'],
      modifiers: expect.arrayContaining([
        expect.objectContaining({ name: 'Secondary Target', value: 1 }),
      ]),
    });
    expect(types(live)).toContain(GameEventType.AttackLocked);
    live.advancePhase();
    expect(types(live)).toContain(GameEventType.HexAttackResolved);
    expect(types(live)).toContain(GameEventType.AttackResolved);
    const { id, events, currentState } = live.getSession();
    expect(
      deriveTurnWeaponUsage(
        events,
        currentState.turn,
        'attacker',
        currentState.units.attacker,
      ).effectiveWeaponsFiredThisTurn,
    ).toEqual(['ml-1', 'ml-0']);
    expect(deriveState(id, events)).toEqual(currentState);
  });

  it('counts a second hex as a secondary target', () => {
    const { live, grid } = battle(woods, [], 2);
    const far = { q: adjacent.q, r: adjacent.r + 1 };
    const key = coordToKey(far);
    grid.hexes.set(key, {
      ...grid.hexes.get(key)!,
      terrain: grid.hexes.get(coordToKey(adjacent))!.terrain,
    });
    live.applyHexAttack({ ...order('woods'), hex: far, keepsFiring: true });
    live.applyHexAttack(order('woods', ['ml-1']));
    const second = live
      .getSession()
      .events.filter(({ type }) => type === GameEventType.HexAttackDeclared)[1];
    expect(second.payload).toMatchObject({
      weaponAttacks: [
        {
          modifiers: expect.arrayContaining([
            expect.objectContaining({ name: 'Secondary Target', value: 1 }),
          ]),
        },
      ],
    });
  });

  // Two stories: a standing 'Mech's arms are above a lower one.
  const tower = { ...depot, features: [{ ...depot.features[0], level: 2 }] };

  /** Weapon phase beside a building of CF 12, in front of the 50-ton 'Mech. */
  function besideDepot(dice: number[], dressed: Partial<IAdaptedUnit> = {}) {
    const { position, facing } = placements[0];
    const hex = hexNeighbor(position, facing);
    return {
      ...battle({ ...tower, coordinate: hex }, dice, 1, [], dressed),
      hex,
    };
  }

  it('punches a building in the melee phase, after the weapons', () => {
    const { live, grid, hex } = besideDepot([1, 1, 1, 1]);
    live.applyHexAttack({
      ...order('building', ['ml-0', 'strike:punch:leftArm']),
      hex,
    });
    const { currentState: ordered } = live.getSession();
    expect(physicalAttackLimit(ordered, ordered.units.attacker)).toBe(0);
    live.advancePhase();
    // The laser takes 5 of the 12; the fist waits.
    expect(changes(live.getSession())).toHaveLength(1);
    expect(live.getSession().currentState.phase).toBe(GamePhase.PhysicalAttack);
    live.advancePhase();
    const [, blow] = live
      .getSession()
      .events.filter(({ type }) => type === GameEventType.HexAttackResolved);
    expect(blow).toMatchObject({
      phase: GamePhase.PhysicalAttack,
      payload: {
        weaponName: 'Punch (Left Arm)',
        damage: 5,
        hit: true,
        heat: 0,
      },
    });
    expect(features(grid, { ...depot, coordinate: hex })).toEqual([
      expect.objectContaining({ constructionFactor: 2 }),
    ]);
    const { id, events, currentState } = live.getSession();
    expect(deriveState(id, events)).toEqual(currentState);
    expect(currentState.units.attacker.weaponsFiredThisTurn).toEqual(['ml-0']);
  });

  it('punches a building with both arms, blow by blow', () => {
    const { live, grid, hex } = besideDepot([1, 1, 1, 1]);
    live.applyHexAttack({
      ...order('building', ['strike:punch:bothArms']),
      hex,
    });
    live.advancePhase();
    live.advancePhase();
    const blows = live
      .getSession()
      .events.filter(({ type }) => type === GameEventType.HexAttackResolved)
      .map(({ payload }) => payload);
    expect(blows).toEqual([
      expect.objectContaining({ weaponName: 'Punch (Left Arm)', damage: 5 }),
      expect.objectContaining({ weaponName: 'Punch (Right Arm)', damage: 5 }),
    ]);
    expect(features(grid, { ...depot, coordinate: hex })).toEqual([
      expect.objectContaining({ constructionFactor: 2 }),
    ]);
  });

  it('adds the dice of a tool to its damage', () => {
    // Damage 5 of a chainsaw and 1D6 (TWGameManager.java:29626-29645).
    const { live, hex } = besideDepot([1, 1, 4], {
      criticalSlotManifest: {
        right_arm: [
          {
            slotIndex: 2,
            componentType: 'equipment',
            componentName: 'Chainsaw',
            destroyed: false,
          },
        ],
      },
    });
    live.applyHexAttack({
      ...order('building', ['strike:chainsaw:rightArm']),
      hex,
    });
    live.advancePhase();
    expect(changes(live.getSession())).toEqual([]);
    live.advancePhase();
    expect(live.getSession().events).toContainEqual(
      expect.objectContaining({
        type: GameEventType.HexAttackResolved,
        payload: expect.objectContaining({
          weaponName: 'Chainsaw (Right Arm)',
          damage: 9,
        }),
      }),
    );
  });

  it('strikes only as the last of its fire', () => {
    const { live, hex } = besideDepot([]);
    expect(() =>
      live.applyHexAttack({
        ...order('building', ['ml-0', 'strike:punch:leftArm']),
        hex,
        keepsFiring: true,
      }),
    ).toThrow('Invalid weapon selection');

    // An arm that fired in an earlier order of the turn does not punch.
    const armed = besideDepot([], {
      weapons: units(1)[0].weapons.map((weapon) => ({
        ...weapon,
        location: 'left_arm',
      })),
    });
    armed.live.applyHexAttack({
      ...order('building'),
      hex: armed.hex,
      keepsFiring: true,
    });
    const strike = (id: string) =>
      armed.live.applyHexAttack({
        ...order('building', [id]),
        hex: armed.hex,
      });
    expect(() => strike('strike:punch:leftArm')).toThrow(
      'Invalid weapon selection',
    );
    strike('strike:punch:rightArm');
    expect(types(armed.live)).toContain(GameEventType.AttackLocked);
  });

  it.each<[string, (live: InteractiveSession) => void]>([
    [
      'an early melee attack',
      (live) =>
        recordEvent(live, ({ id, currentState }, sequence) =>
          createPhysicalAttackDeclaredEvent(
            id,
            sequence,
            currentState.turn,
            'attacker',
            'target',
            'punch',
            7,
          ),
        ),
    ],
    [
      'a dodge',
      (live) =>
        recordEvent(
          live,
          ({ id, currentState: { turn, phase } }, sequence) => ({
            ...createEventBase(
              id,
              sequence,
              GameEventType.UnitOrderGiven,
              turn,
              phase,
              'attacker',
            ),
            payload: { unitId: 'attacker', order: 'dodge' },
          }),
        ),
    ],
  ])('refuses a strike after %s of the same turn', (_, melee) => {
    const { live, hex } = besideDepot([]);
    melee(live);
    const kick = { ...order('building', ['strike:kick:rightLeg']), hex };
    expect(() => live.applyHexAttack(kick)).toThrow('Invalid weapon selection');
    // It may still shoot at the building.
    live.applyHexAttack({ ...order('building'), hex });
    expect(types(live)).toContain(GameEventType.HexAttackDeclared);
  });

  it('refuses two strikes, one with a firing arm and one from afar', () => {
    const { live, hex } = besideDepot([]);
    const refuse = (weaponIds: string[], at = hex) =>
      expect(() =>
        live.applyHexAttack({ ...order('building', weaponIds), hex: at }),
      ).toThrow('Invalid weapon selection');
    refuse(['strike:punch:leftArm', 'strike:kick:rightLeg']);
    const low = battle({ ...depot, coordinate: hex }, []);
    expect(() =>
      low.live.applyHexAttack({
        ...order('building', ['strike:punch:leftArm']),
        hex,
      }),
    ).toThrow('Invalid weapon selection');
    const far = battle(depot, []);
    expect(() =>
      far.live.applyHexAttack(order('building', ['strike:kick:rightLeg'])),
    ).toThrow('Invalid weapon selection');
    const armed = besideDepot([], {
      weapons: units(1)[0].weapons.map((weapon) => ({
        ...weapon,
        location: 'left_arm',
      })),
    });
    expect(() =>
      armed.live.applyHexAttack({
        ...order('building', ['ml-0', 'strike:punch:leftArm']),
        hex: armed.hex,
      }),
    ).toThrow('Invalid weapon selection');
  });

  it('rolls nothing extra in a battle without such an order', () => {
    const { live, roller } = battle(woods, []);
    live.advancePhase();
    expect(roller).toHaveBeenCalledTimes(4);
    expect(types(live)).not.toContain(GameEventType.HexAttackResolved);
  });
});
