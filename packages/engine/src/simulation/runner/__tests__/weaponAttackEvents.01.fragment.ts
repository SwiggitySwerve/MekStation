import {
  type IAttackDeclaredPayload,
  type IAttackResolvedPayload,
  type IGameEvent,
  type IGameState,
  GameEventType,
} from '@/types/gameplay';

import {
  createAC20,
  createMediumLaser,
  createUltraAC5,
  createAmmoBin,
  VETERAN_MODE_BEHAVIOR,
  ScriptedAttackAI,
  buildScenario,
  runPhase,
  runPhaseWithResult,
} from './weaponAttackEvents.test-helpers';

it('emits before the to-hit roll with attackerId, targetId, weaponId, range, firingArc, modifiers', () => {
  // Atlas-like AC/20 attacker at range 1 vs full-armor target.
  // Seed picked empirically to ensure the bot fires AC/20 from
  // adjacent hex (range = 1, short bracket).
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [createAC20()],
  });
  const events = runPhase({ state, weaponsByUnit });

  const declared = events.filter(
    (e) => e.type === GameEventType.AttackDeclared,
  );
  expect(declared.length).toBeGreaterThanOrEqual(1);

  const payload = declared[0].payload as IAttackDeclaredPayload;
  expect(payload.attackerId).toBe('player-1');
  expect(payload.targetId).toBe('opponent-1');
  expect(payload.weapons).toEqual(['ac-20-test']);
  expect(payload.toHitNumber).toBeGreaterThan(0);
  expect(Array.isArray(payload.modifiers)).toBe(true);
  expect(payload.modifiers.length).toBeGreaterThan(0);
  // gunnery is always the first modifier in calculateToHit.
  const gunneryMod = payload.modifiers.find((m) => m.source === 'base');
  expect(gunneryMod).toBeDefined();
  expect(gunneryMod?.value).toBe(4);
  expect(payload.range).toBe('short');
  expect(payload.firingArc).toBeDefined();
});

it('emits one AttackDeclared per declared weapon mount', () => {
  // Two weapons declared → two AttackDeclared events (per design D4).
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [createMediumLaser('ml-1'), createMediumLaser('ml-2')],
  });
  const events = runPhase({ state, weaponsByUnit });

  const declared = events.filter(
    (e) => e.type === GameEventType.AttackDeclared,
  );
  // The bot may pick a subset (heat budget), but with 2 cool MLs at
  // heat 0 it will fire both.
  const weaponIds = declared.map(
    (e) => (e.payload as IAttackDeclaredPayload).weapons[0],
  );
  expect(weaponIds).toContain('ml-1');
  expect(weaponIds).toContain('ml-2');
});

it('resolves a selected rate-of-fire mode with one attack roll', () => {
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [createUltraAC5()],
  });
  const stateWithEasyShot: IGameState = {
    ...state,
    units: {
      ...state.units,
      'player-1': {
        ...state.units['player-1'],
        gunnery: 2,
      },
    },
  };

  const result = runPhaseWithResult({
    state: stateWithEasyShot,
    weaponsByUnit,
    botBehavior: VETERAN_MODE_BEHAVIOR,
  });
  const { events } = result;

  const declared = events.filter(
    (e) =>
      e.type === GameEventType.AttackDeclared &&
      (e.payload as IAttackDeclaredPayload).attackerId === 'player-1',
  ) as Array<IGameEvent & { payload: IAttackDeclaredPayload }>;
  const resolved = events.filter(
    (e) =>
      e.type === GameEventType.AttackResolved &&
      (e.payload as IAttackResolvedPayload).attackerId === 'player-1',
  ) as Array<IGameEvent & { payload: IAttackResolvedPayload }>;

  expect(declared).toHaveLength(1);
  expect(new Set(resolved.map((event) => event.payload.roll)).size).toBe(1);
  expect(
    declared.every(
      (event) => event.payload.weaponModes?.['uac-5-test'] === 'Burst2',
    ),
  ).toBe(true);
  expect(resolved.every((event) => event.payload.damage === 5)).toBe(true);
  expect(
    resolved.reduce((heat, event) => heat + (event.payload.heat ?? 0), 0),
  ).toBe(2);
  expect(result.state.units['player-1'].weaponsFiredThisTurn).toEqual([
    'uac-5-test',
    'uac-5-test',
  ]);
});

it('emits after the to-hit roll with rolledTN, rolled2d6, hit:bool, hitLocation on hit', () => {
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [createAC20()],
  });
  const events = runPhase({ state, weaponsByUnit });

  const resolved = events.filter(
    (e) => e.type === GameEventType.AttackResolved,
  );
  expect(resolved.length).toBeGreaterThanOrEqual(1);

  const payload = resolved[0].payload as IAttackResolvedPayload;
  expect(payload.attackerId).toBe('player-1');
  expect(payload.targetId).toBe('opponent-1');
  expect(payload.weaponId).toBe('ac-20-test');
  expect(payload.toHitNumber).toBeGreaterThan(0);
  expect(payload.roll).toBeGreaterThanOrEqual(2);
  expect(payload.roll).toBeLessThanOrEqual(12);
  expect(typeof payload.hit).toBe('boolean');
  if (payload.hit) {
    expect(typeof payload.location).toBe('string');
    expect(payload.damage).toBe(20);
  }
  expect(payload.heat).toBe(7);
  expect(payload.attackerArc).toBeDefined();
});

it('valid misses still mark firing heat and consume one ammo round', () => {
  const weapon = createAC20();
  const ammoBin = createAmmoBin({
    weaponType: weapon.id,
    remainingRounds: 5,
  });
  const { state, weaponsByUnit } = buildScenario({
    attackerWeapons: [weapon],
    attackerStateOverride: {
      gunnery: 13,
      ammoState: { [ammoBin.binId]: ammoBin },
    },
  });

  const result = runPhaseWithResult({
    state,
    weaponsByUnit,
    botPlayer: new ScriptedAttackAI(weapon.id),
  });

  const resolved = result.events.find(
    (event) => event.type === GameEventType.AttackResolved,
  ) as IGameEvent & { payload: IAttackResolvedPayload };
  const consumed = result.events.find(
    (event) => event.type === GameEventType.AmmoConsumed,
  ) as
    | (IGameEvent & {
        payload: { roundsConsumed: number; roundsRemaining: number };
      })
    | undefined;

  expect(resolved.payload.hit).toBe(false);
  expect(resolved.payload.location).toBeUndefined();
  expect(resolved.payload.damage).toBeUndefined();
  expect(resolved.payload.attackerArc).toBeDefined();
  expect(consumed?.payload.roundsConsumed).toBe(1);
  expect(consumed?.payload.roundsRemaining).toBe(4);
  expect(result.state.units['player-1'].weaponsFiredThisTurn).toEqual([
    weapon.id,
  ]);
  expect(
    result.state.units['player-1'].ammoState?.[ammoBin.binId].remainingRounds,
  ).toBe(4);
});
