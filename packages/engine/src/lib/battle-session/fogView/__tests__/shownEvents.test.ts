import type { IGameEvent } from '@/types/gameplay';
import type { FogDetail } from '@/types/gameplay/FogView';

import { deepFreeze as freeze } from '@/lib/events/replay/eventValues';
import { GameEventType, GameSide } from '@/types/gameplay';

import type { IFogEventAudience } from '../stateView';

import { EVENT_RULES, shownEvent } from '../shownEvents';

/** In sight now; `lost` was seen once and is not now; `unseen` never was. */
const HIDDEN = ['foe-lost', 'foe-unseen'];
const UNITS = ['own-1', 'foe-seen', ...HIDDEN];

interface ISight {
  readonly seen?: Readonly<Record<string, FogDetail>>;
  readonly before?: readonly string[];
  readonly unseenHexes?: readonly number[];
}

function audience({
  seen = {},
  before = Object.keys(seen),
  unseenHexes = [],
}: ISight = {}): IFogEventAudience {
  const owns = (id: string): boolean => id.startsWith('own-');
  return {
    audience: GameSide.Player,
    sides: [GameSide.Player, GameSide.Opponent],
    owns,
    sees: (id) => owns(id) || id in seen,
    saw: (id) => owns(id) || before.includes(id),
    detail: (id) =>
      owns(id) ? 'exact' : (seen[id] ?? (id === 'foe-lost' ? 'exact' : null)),
    seesHex: (id, { q }) => owns(id) || !unseenHexes.includes(q),
  };
}

const SIGHT = audience({ seen: { 'foe-seen': 'contact' } });

function event(
  type: GameEventType,
  payload: object,
  actorId?: string,
): IGameEvent {
  return freeze({
    id: 'e-1',
    gameId: 'g-1',
    sequence: 7,
    timestamp: '2026-12-24T00:00:00.000Z',
    type,
    turn: 2,
    phase: 'weapon_attack',
    visibility: 'public',
    ...(actorId ? { actorId, side: GameSide.Opponent } : {}),
    payload,
  }) as unknown as IGameEvent;
}

const shown = (
  type: GameEventType,
  payload: object,
  sight: IFogEventAudience = SIGHT,
): unknown => shownEvent(event(type, payload), sight)?.payload ?? null;

const hex = (q: number) => ({ q, r: 0 });

/** Values for fields that hold records or lists naming further units. */
function nested(unit: string): Record<string, unknown> {
  const shift = { unitId: unit, from: hex(1), to: hex(2), reason: 'push' };
  const fall = { unitId: unit, targetId: unit, hit: true, damage: 5 };
  return {
    unitIds: [unit, 'own-1'],
    sweptINarcPods: [unit],
    displacements: [shift],
    displaced: [shift],
    fallsOnUnits: [fall],
    fallOnUnit: fall,
    steps: [{ kind: 'chargeDeclared', targetId: unit }],
    weaponAttacks: [
      {
        weaponId: 'w-1',
        nemesisShots: [{ targetId: unit, toHitNumber: 4, modifiers: [] }],
      },
    ],
    blockerStepOutDecision: { blockerUnitId: unit },
    peerId: unit,
    triggerSource: unit,
  };
}

/** Every way of giving each role one of the units. */
function castings(keys: readonly string[]): readonly Record<string, string>[] {
  return keys.reduce<Record<string, string>[]>(
    (all, key) =>
      all.flatMap((one) => UNITS.map((id) => ({ ...one, [key]: id }))),
    [{}],
  );
}

/** The game master names a unit to the side that has not seen it. */
const NAMES_NO_HIDDEN_UNIT = Object.values(GameEventType).filter(
  (type) => type !== GameEventType.UnitRevealed,
);

describe('shownEvent over every event kind', () => {
  it('tells of a revealed unit only the side that learns of it', () => {
    const told = { unitId: 'foe-lost', detail: 'contact' };
    expect(shown(GameEventType.UnitRevealed, told)).toEqual(told);
    expect(
      shown(GameEventType.UnitRevealed, { ...told, unitId: 'own-1' }),
    ).toBeNull();
    expect(
      shown(GameEventType.UnitRevealed, told, {
        ...SIGHT,
        audience: 'watcher',
      }),
    ).toBeNull();
  });

  it('tells of a unit revealed to one side only that side', () => {
    const told = { unitId: 'foe-lost', detail: 'contact' };
    const to = (toSide: GameSide) =>
      shown(GameEventType.UnitRevealed, { ...told, toSide });
    expect(to(SIGHT.audience as GameSide)).toMatchObject(told);
    expect(to(GameSide.Third)).toBeNull();
  });

  it.each(NAMES_NO_HIDDEN_UNIT)('%s names no hidden unit', (type) => {
    const rule = EVENT_RULES[type];
    if (!rule) {
      expect(shown(type, { unitId: 'own-1', result: 'x' })).toBeNull();
      return;
    }
    const declared = Object.keys(rule.fields);
    const roleKeys: readonly string[] = Object.values(rule.roles);
    for (const cast of castings(roleKeys)) {
      for (const hidden of HIDDEN) {
        const other = nested(hidden);
        const payload = {
          ...Object.fromEntries(
            declared.map((key) => [key, other[key] ?? 'sentinel']),
          ),
          ...cast,
          intentId: 'intent',
          undeclared: hidden,
        };
        const input = event(type, payload, hidden);
        const before = JSON.stringify(input);
        const output = shownEvent(input, SIGHT);
        expect(JSON.stringify(input)).toBe(before);
        if (!output) continue;
        const text = JSON.stringify(output);
        HIDDEN.forEach((id) => expect(text).not.toContain(id));
        expect(output).not.toHaveProperty('actorId');
        expect(output).not.toHaveProperty('side');
        expect(declared).toEqual(
          expect.arrayContaining(Object.keys(output.payload)),
        );
      }
    }
  });
});

describe('attacks', () => {
  const shot = {
    attackerId: 'foe-lost',
    targetId: 'own-1',
    weaponId: 'ac-20',
    roll: 9,
    toHitNumber: 8,
    hit: true,
    location: 'center_torso',
    damage: 20,
    heat: 7,
    ammoBinId: 'bin-1',
    attackerArc: 'rear',
    rolls: [4, 5],
  };

  it('tells an own target of a hidden shooter only its own part', () => {
    const output = shownEvent(
      event(GameEventType.AttackResolved, shot, 'foe-lost'),
      SIGHT,
    );
    expect(output).toEqual({
      id: 'e-1',
      gameId: 'g-1',
      sequence: 7,
      timestamp: '2026-12-24T00:00:00.000Z',
      type: GameEventType.AttackResolved,
      turn: 2,
      phase: 'weapon_attack',
      payload: {
        targetId: 'own-1',
        roll: 9,
        hit: true,
        location: 'center_torso',
        damage: 20,
        attackerArc: 'rear',
      },
    });
  });

  it('adds the weapon of an identified shooter, not its sheet', () => {
    expect(
      shown(
        GameEventType.AttackResolved,
        { ...shot, attackerId: 'foe-seen' },
        audience({ seen: { 'foe-seen': 'identified' } }),
      ),
    ).toEqual({
      attackerId: 'foe-seen',
      targetId: 'own-1',
      weaponId: 'ac-20',
      roll: 9,
      toHitNumber: 8,
      hit: true,
      location: 'center_torso',
      damage: 20,
      attackerArc: 'rear',
    });
  });

  it('keeps an own shooter whole against a unit in sight', () => {
    const own = { ...shot, attackerId: 'own-1', targetId: 'foe-seen' };
    const { rolls: _allDiceOfTheVolley, ...told } = own;
    expect(shown(GameEventType.AttackResolved, own)).toEqual(told);
  });

  it('cuts an unseen target from an own shot', () => {
    expect(
      shown(GameEventType.AttackResolved, {
        ...shot,
        attackerId: 'own-1',
        targetId: 'foe-unseen',
      }),
    ).toEqual({
      attackerId: 'own-1',
      weaponId: 'ac-20',
      roll: 9,
      hit: true,
      heat: 7,
      ammoBinId: 'bin-1',
    });
  });

  it('tells nothing of a shot between two units out of sight', () => {
    expect(
      shown(GameEventType.AttackResolved, {
        ...shot,
        targetId: 'foe-unseen',
      }),
    ).toBeNull();
  });

  it('shows own damage without its hidden source', () => {
    expect(
      shown(GameEventType.DamageApplied, {
        unitId: 'own-1',
        location: 'head',
        damage: 5,
        armorRemaining: 4,
        structureRemaining: 3,
        locationDestroyed: false,
        sourceUnitId: 'foe-unseen',
        attackId: 'attack-foe-unseen',
      }),
    ).toEqual({
      unitId: 'own-1',
      location: 'head',
      damage: 5,
      armorRemaining: 4,
      structureRemaining: 3,
      locationDestroyed: false,
    });
  });

  it('leaves the defender its part of a hidden missile shot', () => {
    const defence = {
      defenderId: 'own-1',
      targetId: 'own-1',
      amsWeaponId: 'ams',
      projectilesIntercepted: 3,
      ammoConsumed: 1,
      roll: [2, 3],
      ammoBinId: 'bin-2',
      ammoRemaining: 11,
    };
    expect(
      shown(GameEventType.AMSInterception, {
        ...defence,
        attackerId: 'foe-unseen',
        incomingWeaponId: 'lrm-20',
        incomingProjectiles: 20,
        projectilesRemaining: 17,
        clusterRoll: 7,
      }),
    ).toEqual(defence);
  });

  it('tells a declaration only with the attacker in sight', () => {
    const declaration = {
      attackerId: 'foe-lost',
      targetId: 'own-1',
      weapons: ['ac-20'],
      toHitNumber: 8,
      modifiers: [],
    };
    expect(shown(GameEventType.AttackDeclared, declaration)).toBeNull();
    expect(
      shown(GameEventType.AttackDeclared, {
        ...declaration,
        attackerId: 'foe-seen',
      }),
    ).toEqual({ attackerId: 'foe-seen', targetId: 'own-1' });
  });

  it('keeps the guns of an own shot at a hex whole', () => {
    const declaration = {
      attackerId: 'own-1',
      hex: hex(2),
      targetKind: 'woods',
      range: 2,
      weaponAttacks: [{ weaponId: 'w-1', toHitNumber: 4, modifiers: [] }],
    };
    expect(shown(GameEventType.HexAttackDeclared, declaration)).toEqual(
      declaration,
    );
  });

  it('tells an artillery order for a later turn only to its side', () => {
    const order = {
      attackerId: 'foe-seen',
      hex: hex(2),
      targetKind: 'artillery',
      range: 40,
      weaponAttacks: [{ weaponId: 'arrow-iv', landsTurn: 4 }],
      spotterIds: ['foe-unseen'],
    };
    const exact = audience({ seen: { 'foe-seen': 'exact' } });
    expect(shown(GameEventType.HexAttackDeclared, order, exact)).toBeNull();
    const own = { ...order, attackerId: 'own-1', spotterIds: ['own-2'] };
    expect(shown(GameEventType.HexAttackDeclared, own)).toEqual(own);
  });

  it('tells only the owner which mark a homing round waits for', () => {
    const homing = { weaponId: 'arrow-iv', homing: true };
    const order = {
      attackerId: 'foe-seen',
      hex: hex(2),
      targetKind: 'artillery',
      range: 4,
      weaponAttacks: [{ ...homing, homingTargetId: 'foe-seen' }],
    };
    const exact = audience({ seen: { 'foe-seen': 'exact' } });
    expect(shown(GameEventType.HexAttackDeclared, order, exact)).toEqual({
      ...order,
      weaponAttacks: [homing],
    });
    const own = { ...order, attackerId: 'own-1' };
    expect(shown(GameEventType.HexAttackDeclared, own)).toEqual(own);
  });

  it('shows artillery being fired, not when it lands', () => {
    const fired = {
      attackerId: 'foe-seen',
      weaponId: 'arrow-iv',
      weaponName: 'Arrow IV',
      heat: 10,
      landsTurn: 4,
    };
    const exact = audience({ seen: { 'foe-seen': 'exact' } });
    const { landsTurn: _landsTurn, ...told } = fired;
    expect(shown(GameEventType.ArtilleryFired, fired, exact)).toEqual(told);
    expect(
      shown(GameEventType.ArtilleryFired, { ...fired, attackerId: 'foe-lost' }),
    ).toBeNull();
    const own = { ...fired, attackerId: 'own-1' };
    expect(shown(GameEventType.ArtilleryFired, own)).toEqual(own);
  });

  it('shows everyone where a shell came down, not who fired it', () => {
    const shell = {
      attackerId: 'foe-lost',
      hex: hex(2),
      landed: hex(3),
      targetKind: 'artillery',
      weaponId: 'arrow-iv',
      weaponName: 'Arrow IV',
      roll: 5,
      toHitNumber: 9,
      hit: false,
      damage: 20,
      heat: 0,
      shotsFired: 0,
      firedTurn: 1,
      homing: { targetId: 'foe-unseen' },
      spotter: {},
    };
    expect(shown(GameEventType.HexAttackResolved, shell)).toEqual({
      hex: hex(2),
      landed: hex(3),
      targetKind: 'artillery',
      hit: false,
    });
    const { landed: _landed, ...lost } = shell;
    expect(shown(GameEventType.HexAttackResolved, lost)).toBeNull();
  });

  it('shows everyone a demolition charge going off, not who set it off', () => {
    const blast = {
      attackerId: 'foe-lost',
      hex: hex(2),
      targetKind: 'building',
      weaponId: 'demolition-charge',
      weaponName: 'Demolition Charge',
      roll: 0,
      toHitNumber: 0,
      hit: true,
      damage: 32,
      heat: 0,
      shotsFired: 0,
    };
    expect(shown(GameEventType.HexAttackResolved, blast)).toEqual({
      hex: hex(2),
      targetKind: 'building',
      weaponId: 'demolition-charge',
      weaponName: 'Demolition Charge',
      hit: true,
      damage: 32,
    });
    // A shot at a building goes with whoever fired it.
    expect(
      shown(GameEventType.HexAttackResolved, { ...blast, weaponId: 'ac-20' }),
    ).toBeNull();
  });

  it('counts only the attackers it lists', () => {
    expect(
      shown(GameEventType.AttacksRevealed, {
        unitIds: ['own-1', 'foe-lost', 'foe-seen'],
        attackCount: 5,
      }),
    ).toEqual({ unitIds: ['own-1', 'foe-seen'], attackCount: 2 });
  });

  it('drops a hidden spotter, and all of a hidden indirect shooter', () => {
    const indirect = {
      attackerId: 'own-1',
      spotterId: 'foe-unseen',
      weaponId: 'lrm-10',
      targetHex: hex(3),
      toHitPenalty: 2,
      basis: 'los',
    };
    const { spotterId, toHitPenalty, ...rest } = indirect;
    expect(shown(GameEventType.IndirectFireSpotterSelected, indirect)).toEqual(
      rest,
    );
    expect(
      shown(GameEventType.IndirectFireSpotterSelected, {
        ...indirect,
        attackerId: 'foe-unseen',
        spotterId: 'own-1',
      }),
    ).toBeNull();
  });
});

describe('a unit and its moves', () => {
  const move = {
    unitId: 'foe-seen',
    from: hex(1),
    to: hex(3),
    facing: 0,
    movementType: 'walk',
    path: [hex(1), hex(2), hex(3)],
    mpUsed: 4,
    heatGenerated: 1,
    steps: [{ kind: 'forward' }],
  };

  it('tells an enemy move seen from end to end', () => {
    const { mpUsed, heatGenerated, steps, ...watched } = move;
    expect(shown(GameEventType.MovementDeclared, move)).toEqual(watched);
  });

  it.each([
    ['one hex out of sight', { unseenHexes: [2] }],
    ['not in sight before', { before: [] }],
    ['not in sight after', { seen: {}, before: ['foe-seen'] }],
  ])('tells nothing of an enemy move with %s', (_name, sight) => {
    const seen = { 'foe-seen': 'exact' } as const;
    expect(
      shown(GameEventType.MovementDeclared, move, audience({ seen, ...sight })),
    ).toBeNull();
  });

  it('tells that an enemy took off, not what it did to its gear', () => {
    const takeOff = { kind: 'vertical', gearHit: true };
    const told = shown(GameEventType.MovementDeclared, { ...move, takeOff });
    expect(told).toMatchObject({ takeOff: { kind: 'vertical' } });
    expect(told).not.toHaveProperty('takeOff.gearHit');
    expect(
      shown(GameEventType.MovementDeclared, { ...move, takeOff }, audience()),
    ).toBeNull();
  });

  it('tells that an enemy landed, not what it did to its gear', () => {
    const landing = { kind: 'runway', gearHit: true };
    const seen = shown(GameEventType.MovementDeclared, { ...move, landing });
    expect(seen).toMatchObject({ landing: { kind: 'runway' } });
    expect(seen).not.toHaveProperty('landing.gearHit');
  });

  it('keeps an own move whole but for a target out of sight', () => {
    const own = {
      ...move,
      unitId: 'own-1',
      steps: [
        { kind: 'forward' },
        { kind: 'chargeDeclared', targetId: 'foe-lost' },
      ],
    };
    expect(shown(GameEventType.MovementDeclared, own)).toEqual({
      ...own,
      steps: [{ kind: 'forward' }],
    });
  });

  it('tells nothing of an unseen unit destroyed, fallen, ejected or on its way out', () => {
    for (const type of [
      GameEventType.UnitDestroyed,
      GameEventType.UnitFell,
      GameEventType.UnitEjected,
      GameEventType.RetreatTriggered,
      GameEventType.UnitRetreated,
    ]) {
      expect(shown(type, { unitId: 'foe-unseen' })).toBeNull();
    }
  });

  it('hides a hidden killer and the cause of an unrecognised wreck', () => {
    const death = { cause: 'damage', killerUnitId: 'foe-unseen' };
    expect(
      shown(GameEventType.UnitDestroyed, { ...death, unitId: 'own-1' }),
    ).toEqual({ unitId: 'own-1', cause: 'damage' });
    expect(
      shown(GameEventType.UnitDestroyed, { ...death, unitId: 'foe-seen' }),
    ).toEqual({ unitId: 'foe-seen' });
  });

  it('tells of a watched unit leaving the map', () => {
    const left = { unitId: 'foe-seen', retreatEdge: 'north', turn: 2 };
    expect(
      shown(
        GameEventType.UnitRetreated,
        left,
        audience({ before: ['foe-seen'], seen: {} }),
      ),
    ).toBeNull();
    expect(shown(GameEventType.UnitRetreated, left)).toEqual(left);
  });

  it('says that a unit in sight withdraws, not where to', () => {
    const leaves = { unitId: 'foe-seen', edge: 'north', reason: 'crippled' };
    expect(shown(GameEventType.RetreatTriggered, leaves)).toEqual({
      unitId: 'foe-seen',
    });
    const order = { unitId: 'foe-seen', edge: 'north', turn: 2 };
    expect(
      shown(GameEventType.WithdrawalDeclared, {
        ...order,
        declaredBy: 'forced',
      }),
    ).toEqual({ unitId: 'foe-seen', declaredBy: 'forced', turn: 2 });
    expect(
      shown(GameEventType.WithdrawalDeclared, {
        ...order,
        declaredBy: 'player',
      }),
    ).toBeNull();
  });

  describe('a searchlight', () => {
    const light = {
      unitId: 'foe-unseen',
      on: true,
      weaponId: 'light:own-1',
      litUnitIds: ['own-1', 'foe-lost', 'own-2'],
    };
    const lit = (payload: object, sight?: IFogEventAudience) =>
      shown(GameEventType.EquipmentSwitched, payload, sight);

    it('tells the owner of a lit unit, not who lit it or what else', () => {
      expect(lit(light)).toEqual({
        on: true,
        weaponId: 'light:own-1',
        litUnitIds: ['own-1', 'own-2'],
      });
    });

    it('names the lighter in sight, and still not its lit neighbours', () => {
      const seen = { ...light, unitId: 'foe-seen' };
      expect(lit(seen)).toMatchObject({
        unitId: 'foe-seen',
        litUnitIds: ['own-1', 'own-2'],
      });
    });

    it('names no foreign target of a light that also lit an own unit', () => {
      const text = JSON.stringify(
        lit({ ...light, weaponId: 'light:foe-lost' }),
      );
      expect(text).toContain('own-1');
      expect(text).not.toContain('foe-');
    });

    it('stays secret when it lit nothing of the audience', () => {
      expect(lit({ ...light, litUnitIds: ['foe-seen'] })).toBeNull();
      expect(
        lit({ unitId: 'foe-seen', on: false, weaponId: 'searchlight' }),
      ).toBeNull();
    });
  });

  it('keeps the exit of a tunnel to the owner, even with the unit in sight', () => {
    const order = { unitId: 'own-1', exit: { q: 1, r: 2 }, due: 3 };
    expect(shown(GameEventType.TunnelExitChosen, order)).toEqual(order);
    expect(
      shown(GameEventType.TunnelExitChosen, { ...order, unitId: 'foe-seen' }),
    ).toBeNull();
  });

  it('keeps orders to the owner', () => {
    const order = { unitId: 'own-1', order: 'dodge' };
    expect(shown(GameEventType.UnitOrderGiven, order)).toEqual(order);
    expect(
      shown(
        GameEventType.UnitOrderGiven,
        { ...order, unitId: 'foe-seen' },
        audience({ seen: { 'foe-seen': 'exact' } }),
      ),
    ).toBeNull();
  });
});

describe('facts of the whole battle', () => {
  it('does not say who sits out a phase', () => {
    const phases = { fromPhase: 'initiative', toPhase: 'movement' };
    expect(
      shown(GameEventType.PhaseChanged, {
        ...phases,
        sittingOut: ['foe-seen'],
      }),
    ).toEqual(phases);
  });

  it('lists only swept pods in sight', () => {
    expect(
      shown(GameEventType.PhaseChanged, {
        fromPhase: 'end',
        toPhase: 'initiative',
        sweptINarcPods: ['foe-unseen', 'own-1'],
      }),
    ).toEqual({
      fromPhase: 'end',
      toPhase: 'initiative',
      sweptINarcPods: ['own-1'],
    });
  });

  it('keeps the initiative rolls but not the other side modifier or total', () => {
    const roll = {
      playerRoll: 7,
      opponentRoll: 6,
      playerModifier: 1,
      opponentModifier: 2,
      playerTotal: 8,
      opponentTotal: 8,
      winner: 'player',
      movesFirst: 'opponent',
      rolls: [3, 4, 3, 3],
    };
    const { opponentModifier, opponentTotal, rolls, ...mine } = roll;
    expect(shown(GameEventType.InitiativeRolled, roll)).toEqual(mine);
  });

  it('tells the last roll of each of three sides, and all of its own', () => {
    const rolled = {
      winner: 'side-3',
      sideRolls: [
        { side: 'player', rolls: [7, 4], modifier: 1 },
        { side: 'opponent', rolls: [6, 9], modifier: 2 },
        { side: 'side-3', rolls: [11], modifier: 0 },
      ],
    };
    // An earlier roll was a tie, which gives the other modifier away.
    expect(shown(GameEventType.InitiativeRolled, rolled)).toEqual({
      winner: 'side-3',
      sideRolls: [
        { side: 'player', rolls: [7, 4], modifier: 1 },
        { side: 'opponent', rolls: [9] },
        { side: 'side-3', rolls: [11] },
      ],
    });
  });

  it('never tells of morale, which moves with unseen losses', () => {
    for (const side of ['player', 'opponent'])
      expect(
        shown(GameEventType.MoraleShifted, {
          side,
          from: 'STEADY',
          to: 'SHAKEN',
          turn: 2,
          cause: 'enemy unit destroyed',
        }),
      ).toBeNull();
  });

  it('tells of wreckage only with the wreck in sight', () => {
    const wreck = {
      hex: hex(4),
      terrain: 'rough',
      reason: 'battlefield_wreckage',
      sourceEventId: 'event-9',
    };
    expect(
      shown(GameEventType.TerrainChanged, {
        ...wreck,
        sourceUnitId: 'foe-unseen',
      }),
    ).toBeNull();
    expect(
      shown(GameEventType.TerrainChanged, {
        ...wreck,
        reason: 'weapons_fire',
        sourceUnitId: 'foe-unseen',
      }),
    ).toEqual({ hex: hex(4), terrain: 'rough', reason: 'weapons_fire' });
  });

  it('keeps a hidden minefield hidden and shows a revealed one', () => {
    const field = { damagePerLeg: 6, hidden: true };
    const change = {
      operation: 'reveal',
      hex: hex(5),
      sourceUnitId: 'foe-unseen',
      externalHeat: 4,
    };
    expect(
      shown(GameEventType.MinefieldChanged, { ...change, minefield: field }),
    ).toBeNull();
    const revealed = { ...field, revealed: true };
    expect(
      shown(GameEventType.MinefieldChanged, {
        ...change,
        minefield: revealed,
      }),
    ).toEqual({ operation: 'reveal', hex: hex(5), minefield: revealed });
    // A shell that clears a field unknown to all says nothing.
    const cleared = { ...change, operation: 'remove', reason: 'clearing' };
    expect(
      shown(GameEventType.MinefieldChanged, { ...cleared, minefield: field }),
    ).toBeNull();
    expect(
      shown(GameEventType.MinefieldChanged, {
        ...cleared,
        minefield: revealed,
      }),
    ).toMatchObject({ operation: 'remove', minefield: revealed });
  });

  it('corrects an unseen unit in silence', () => {
    expect(
      shown(GameEventType.GmCorrectionApplied, {
        family: 'heat',
        unitId: 'foe-unseen',
        heat: 3,
      }),
    ).toBeNull();
    const attack = {
      family: 'attack',
      unitId: 'foe-unseen',
      attackerId: 'own-1',
      attackSequence: 40,
      weaponId: 'laser',
      hit: true,
      location: 'head',
      damage: 5,
      groups: [
        { location: 'head', damage: 3 },
        { location: 'left_leg', damage: 2 },
      ],
      was: { hit: true, location: 'left_arm', damage: 7 },
      changes: [{ location: 'head', armor: 4, structure: 3 }],
    };
    const told = (value: object, seen: Record<string, FogDetail>): unknown =>
      shown(GameEventType.GmCorrectionApplied, value, audience({ seen }));
    expect(told(attack, {})).toBeNull();
    expect(
      told({ ...attack, unitId: 'foe-seen' }, { 'foe-seen': 'contact' }),
    ).toEqual({
      family: 'attack',
      unitId: 'foe-seen',
      attackerId: 'own-1',
      weaponId: 'laser',
    });
    // A critical hit taken back names a recorded event and what was lost.
    const restored = {
      family: 'equipment',
      unitId: 'foe-seen',
      hitSequence: 41,
      location: 'head',
      componentName: 'Small Laser',
      componentDamage: { weaponsDestroyed: [] },
      gear: {},
      slots: [{ location: 'head', slotIndex: 3 }],
    };
    expect(told(restored, {})).toBeNull();
    expect(told(restored, { 'foe-seen': 'contact' })).toEqual({
      family: 'equipment',
      unitId: 'foe-seen',
    });
    // Its own unit, hit by somebody it does not see.
    const { attackSequence: _number, ...known } = attack;
    const own = { ...known, unitId: 'own-1' };
    const { attackerId: _by, weaponId: _with, ...struck } = own;
    expect(
      told({ ...own, attackerId: 'foe-unseen', attackSequence: 40 }, {}),
    ).toEqual(struck);
    const won = { family: 'initiative', winner: 'player', firstMover: 'x' };
    expect(shown(GameEventType.GmCorrectionApplied, won)).toEqual(won);
  });

  it('names no unseen unit that a light fell on', () => {
    const order = { unitId: 'own-1', on: true, weaponId: 'light:foe-seen' };
    expect(
      shown(GameEventType.EquipmentSwitched, {
        ...order,
        litUnitIds: ['foe-seen', 'foe-unseen'],
      }),
    ).toEqual({ ...order, litUnitIds: ['foe-seen'] });
  });

  it('shows how an aircraft in sight flies, not what it carries', () => {
    const seen = { velocity: 5, altitude: 4, facings: [0, 1] };
    const flight = {
      ...seen,
      straightHexes: 2,
      thrustInOneHex: 1,
      overThrust: true,
      fuel: 9,
      bombs: { heBombs: 4 },
    };
    const move = { unitId: 'foe-seen', from: hex(1), to: hex(2), flight };
    const told = (detail: FogDetail): unknown =>
      shown(
        GameEventType.MovementDeclared,
        move,
        audience({ seen: { 'foe-seen': detail } }),
      );
    expect(told('contact')).toEqual({ ...move, flight: seen });
    expect(told('exact')).toEqual(move);
    expect(
      shown(GameEventType.MovementDeclared, { ...move, unitId: 'foe-lost' }),
    ).toBeNull();
  });

  it('says nothing for a kind outside the table', () => {
    expect(
      shownEvent(event('toString' as GameEventType, {}), SIGHT),
    ).toBeNull();
  });
});

describe('a taser that hit', () => {
  const told = (
    unitId: string,
    sourceUnitId: string,
    effect: string,
    sight = SIGHT,
  ) =>
    shownEvent(
      event(GameEventType.UnitShocked, {
        unitId,
        sourceUnitId,
        source: 'mech-taser',
        roll: 7,
        effect,
        turns: 3,
      }),
      sight,
    )?.payload;

  it('does not name a shooter nobody sees', () => {
    const payload = told('own-1', 'foe-unseen', 'interference');
    expect(payload).toMatchObject({ unitId: 'own-1', effect: 'interference' });
    expect(payload).not.toHaveProperty('sourceUnitId');
  });

  it('names the weapon of an identified shooter only', () => {
    const by = (level: 'contact' | 'identified') =>
      audience({ seen: { 'foe-seen': level } });
    const own = (from: string, sight = SIGHT) =>
      told('own-1', from, 'interference', sight);
    expect(own('foe-unseen')).not.toHaveProperty('source');
    expect(own('foe-seen', by('contact'))).not.toHaveProperty('source');
    expect(own('foe-seen', by('identified'))).toMatchObject({
      source: 'mech-taser',
    });
    // A squad that feels its own taser.
    const felt = (level: 'contact' | 'identified') =>
      told('foe-seen', 'foe-seen', 'feedback', by(level));
    expect(felt('contact')).not.toHaveProperty('source');
    expect(felt('identified')).toHaveProperty('source');
  });

  it('tells of a lost trooper as its own event does', () => {
    const lost = (level: 'contact' | 'identified') =>
      told(
        'foe-seen',
        'own-1',
        'trooper-lost',
        audience({ seen: { 'foe-seen': level } }),
      );
    expect(lost('contact')).not.toHaveProperty('effect');
    expect(lost('identified')).toMatchObject({ effect: 'trooper-lost' });
  });

  it('tells of an enemy only what shows from outside', () => {
    const unknown = told('foe-seen', 'own-1', 'interference');
    for (const field of ['effect', 'roll', 'turns'])
      expect(unknown).not.toHaveProperty(field);
    const down = told('foe-seen', 'own-1', 'shutdown');
    expect(down).toMatchObject({ effect: 'shutdown' });
    expect(down).not.toHaveProperty('turns');
  });

  it.each(['unseen', 'contact', 'identified', 'exact'] as const)(
    'an enemy read as %s',
    (level) => {
      const sight = audience({
        seen: level === 'unseen' ? {} : { 'foe-seen': level },
      });
      const [none, disrupted] = ['none', 'interference'].map((effect) =>
        told('foe-seen', 'own-1', effect, sight),
      );
      if (level === 'exact') {
        expect(disrupted).toEqual({
          unitId: 'foe-seen',
          sourceUnitId: 'own-1',
          source: 'mech-taser',
          roll: 7,
          effect: 'interference',
          turns: 3,
        });
        expect(none).toEqual({ ...disrupted, effect: 'none' });
        return;
      }
      // Whether the taser did anything does not show, nor that it is unknown.
      expect(none).toEqual(disrupted);
      expect(disrupted).toEqual(
        level === 'unseen'
          ? // Its own weapon, and no word of what it struck.
            { sourceUnitId: 'own-1', source: 'mech-taser' }
          : {
              unitId: 'foe-seen',
              sourceUnitId: 'own-1',
              source: 'mech-taser',
            },
      );
    },
  );
});
