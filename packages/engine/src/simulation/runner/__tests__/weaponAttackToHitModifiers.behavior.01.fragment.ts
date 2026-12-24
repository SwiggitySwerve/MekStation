import {
  ActuatorType,
  GameEventType,
  GameSide,
  TerrainType,
  addC3Network,
  createC3MasterSlaveNetwork,
  createC3Unit,
  createEmptyC3State,
  getTerrainToHitModifier,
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

  it('threads non-blocking intervening terrain features into AttackDeclared', () => {
    const clearEvents = runModifierScenario();
    const terrainEvents = runModifierScenario({
      grid: createGrid(TerrainType.Clear, [
        { q: 1, r: 0, terrain: TerrainType.LightWoods },
        { q: 2, r: 0, terrain: TerrainType.Smoke },
      ]),
    });

    expect(
      terrainEvents.some((event) => event.type === GameEventType.AttackInvalid),
    ).toBe(false);

    const clearPayload = attackDeclaredPayload(clearEvents);
    const terrainPayload = attackDeclaredPayload(terrainEvents);
    const helperTerrainModifier = getTerrainToHitModifier(
      [],
      [
        [{ type: TerrainType.LightWoods, level: 1 }],
        [{ type: TerrainType.Smoke, level: 1 }],
      ],
    );

    expect(helperTerrainModifier).toBe(2);
    expect(clearPayload.toHitNumber).toBe(4);
    expect(terrainPayload.toHitNumber).toBe(
      clearPayload.toHitNumber + helperTerrainModifier,
    );
    expectModifier(terrainPayload, {
      name: 'Intervening Terrain',
      value: helperTerrainModifier,
      source: 'terrain',
    });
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
