import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import {
  ActuatorType,
  GameEventType,
  GameSide,
  TerrainType,
  addC3Network,
  createC3MasterSlaveNetwork,
  createC3Unit,
  createEmptyC3State,
  DEFAULT_COMPONENT_DAMAGE,
  type IGameState,
  MEDIUM_LASER_ID,
  createUnit,
  createGrid,
  createWeaponAttackState,
  runModifierScenario,
  attackDeclaredPayload,
  expectModifier,
} from './weaponAttackToHitModifiers.behavior.test-helpers';

describe('runAttackPhase to-hit modifier integration', () => {
  it("lets a 'Mech without sensors declare nothing", () => {
    const events = runModifierScenario({
      state: createWeaponAttackState({
        attacker: {
          componentDamage: { ...DEFAULT_COMPONENT_DAMAGE, sensorHits: 2 },
        },
      }),
    });

    expect(
      events.filter(({ type }) => type === GameEventType.AttackDeclared),
    ).toEqual([]);
  });

  it('threads wounds, sensor hits, actuator damage, and attacker prone into AttackDeclared', () => {
    const events = runModifierScenario({
      state: createWeaponAttackState({
        attacker: {
          pilotWounds: 1,
          prone: true,
          weaponLocationById: { [MEDIUM_LASER_ID]: 'RIGHT_ARM' },
          componentDamage: {
            ...DEFAULT_COMPONENT_DAMAGE,
            sensorHits: 1,
            actuatorsByLocation: {
              right_arm: { [ActuatorType.UPPER_ARM]: true },
            },
          },
        },
      }),
    });

    expect(
      events.some((event) => event.type === GameEventType.AttackInvalid),
    ).toBe(false);

    const payload = attackDeclaredPayload(events);
    expect(payload).toMatchObject({
      attackerId: 'player-1',
      targetId: 'opponent-1',
      weapons: [MEDIUM_LASER_ID],
      range: 'short',
      toHitNumber: 10,
    });
    expectModifier(payload, {
      name: 'Pilot Wounds',
      value: 1,
      source: 'other',
    });
    expectModifier(payload, {
      name: 'Sensor Damage',
      value: 2,
      source: 'damage',
    });
    expectModifier(payload, {
      name: 'Actuator Damage',
      value: 1,
      source: 'damage',
    });
    expectModifier(payload, {
      name: 'Attacker Prone',
      value: 2,
      source: 'other',
    });
  });

  it('keeps Pain Resistance from reducing ranged wound penalties in AttackDeclared', () => {
    const events = runModifierScenario({
      state: createWeaponAttackState({
        attacker: {
          abilities: ['pain-resistance'],
          pilotWounds: 2,
        },
      }),
    });

    const payload = attackDeclaredPayload(events);
    expect(payload.toHitNumber).toBe(6);
    expectModifier(payload, {
      name: 'Pilot Wounds',
      value: 2,
      source: 'other',
    });
  });

  // MegaMek 48fcb2f64 LosEffects.java:933-939,1104-1157,1686-1730,1770-1781,
  // Compute.java:3237-3295 and ComputeTerrainMods.java:240-281.
  const { Clear, LightWoods, HeavyWoods, Smoke, Water, Building } = TerrainType;
  const woodsAndSmoke = terrainStringFromFeatures([
    { type: LightWoods, level: 1 },
    { type: Smoke, level: 1 },
  ]);
  // MekStation uses the denser woods when a hex contains both features.
  const mixedWoods = terrainStringFromFeatures([
    { type: LightWoods, level: 1 },
    { type: HeavyWoods, level: 1 },
  ]);

  const throughOne = { 'Intervening Terrain': 1 };
  const throughTwo = { 'Intervening Terrain': 2 };
  const behindCover = { ...throughOne, 'Partial Cover': 1 };

  it.each([
    // Target, two intervening hexes, final TN, terrain breakdown.
    [Clear, Clear, Clear, 4, {}],
    [Clear, Water, Clear, 4, {}],
    [Clear, Smoke, Clear, 5, throughOne],
    [Clear, LightWoods, LightWoods, 6, throughTwo],
    [Clear, LightWoods, Smoke, 6, throughTwo],
    [Clear, woodsAndSmoke, Clear, 6, throughTwo],
    [Water, LightWoods, Clear, 6, behindCover],
    [mixedWoods, Smoke, Building, 8, { ...behindCover, 'Target Terrain': 2 }],
  ] as const)(
    'fires at %s through %s and %s',
    (target, first, second, tn, expected) => {
      const events = runModifierScenario({
        grid: createGrid(target, [
          { q: 1, r: 0, terrain: first },
          { q: 2, r: 0, terrain: second },
        ]),
      });
      expect(
        events.some(({ type }) => type === GameEventType.AttackInvalid),
      ).toBe(false);
      const payload = attackDeclaredPayload(events);
      expect(payload.toHitNumber).toBe(tn);
      const terrain = payload.modifiers.filter(
        ({ source }) => source === 'terrain',
      );
      expect(terrain).toHaveLength(Object.keys(expected).length);
      expect(
        Object.fromEntries(terrain.map(({ name, value }) => [name, value])),
      ).toEqual(expected);
    },
  );

  it('blocks a shot through light and heavy woods before declaring it', () => {
    const events = runModifierScenario({
      grid: createGrid(LightWoods, [
        { q: 1, r: 0, terrain: LightWoods },
        { q: 2, r: 0, terrain: HeavyWoods },
      ]),
    });
    expect(
      events.find(({ type }) => type === GameEventType.AttackInvalid)?.payload,
    ).toMatchObject({
      reason: 'NoLineOfSight',
    });
    expect(
      events.some(({ type }) => type === GameEventType.AttackDeclared),
    ).toBe(false);
  });

  it('threads explicit C3 network state into AttackDeclared range math', () => {
    const network = createC3MasterSlaveNetwork('runner-c3', [
      createC3Unit({
        entityId: 'player-1',
        teamId: GameSide.Player,
        role: 'master',
        position: { q: 0, r: 0 },
      }),
      createC3Unit({
        entityId: 'spotter-1',
        teamId: GameSide.Player,
        role: 'slave',
        position: { q: 5, r: 0 },
      }),
    ]);
    const state = createWeaponAttackState({
      attacker: { position: { q: 5, r: 0 } },
      target: { position: { q: 0, r: 0 } },
    });

    expect(network).not.toBeNull();

    const c3State: IGameState = {
      ...state,
      c3Network: addC3Network(createEmptyC3State(), network!),
      units: {
        ...state.units,
        'spotter-1': createUnit({
          id: 'spotter-1',
          side: GameSide.Player,
          position: { q: 2, r: 0 },
        }),
      },
    };

    const payload = attackDeclaredPayload(
      runModifierScenario({ state: c3State }),
    );

    expect(payload).toMatchObject({
      range: 'medium',
      toHitNumber: 4,
    });
    expectModifier(payload, {
      name: 'Range (short)',
      value: 0,
      source: 'range',
    });
    expectModifier(payload, {
      name: 'C3 Network',
      value: 0,
      source: 'equipment',
    });
  });
});
