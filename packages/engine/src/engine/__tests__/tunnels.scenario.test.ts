import { filterSealedChoices } from '@/lib/battle-session/sealedChoices';
/** Infantry tunnels in played battles: who goes in, when it comes up, and how
 * a battle with a unit below ends. */
import {
  GameEventType,
  GamePhase,
  GameSide,
  type ITunnelExitChosenPayload,
  type IUnitCameUpPayload,
  type IUnitWentBelowPayload,
} from '@/types/gameplay';
import { bunkerAt } from '@/types/gameplay/Bunker';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { deriveState } from '@/utils/gameplay/gameState';
import { hexAdd, hexDistance, hexRing } from '@/utils/gameplay/hexMath';
import { evaluateBattleMission } from '@/utils/gameplay/objectives/battleMission';
import { evaluateObjectiveOutcome } from '@/utils/gameplay/objectives/objectiveEngine';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { tunnelOffer, turnsUnderground } from '@/utils/gameplay/tunnels';
import { resolveTurnLimitWinner } from '@/utils/gameplay/turnLimitOutcome';

import { InteractiveSession } from '../InteractiveSession';
import { changeUnit, place } from './catalogBattle';
import {
  collapse,
  destroy,
  eventsOf,
  FOOT,
  happens,
  isOver,
  MECH,
  playUntil,
  rebuilt,
  stateOf,
  step,
  toMoveOf,
  toTurn,
  tunnelBattle,
  type ITunnelSetting,
} from './tunnelBattle.test-helpers';

const offerOf = (battle: InteractiveSession, unitId = 'mole') =>
  tunnelOffer(battle.getSession(), battle.getGrid(), unitId);

/** A battle where `mole` may go in now. */
const ready = (setting?: ITunnelSetting) => {
  const made = tunnelBattle(setting);
  toMoveOf(made.battle);
  return made;
};
/** The same with `mole` on its way to the first exit. */
const below = (setting?: ITunnelSetting) => {
  const made = ready(setting);
  made.battle.enterTunnel('mole', made.exits[0]!);
  return made;
};
const cameUp = (battle: InteractiveSession) =>
  eventsOf(battle, GameEventType.UnitCameUp).map(({ phase, payload }) => ({
    phase,
    ...(payload as IUnitCameUpPayload),
  }));

describe('who may go in', () => {
  const SQUAD = 'battlearmor/Aegis Point Defense Suit (Sqd4)';
  it.each([
    ['a foot platoon', FOOT, true],
    ['a jump platoon', 'infantry/aa-jump-infantry-292nd-league-regulars', true],
    ['a motorized platoon', 'infantry/bandit-motorized-point-rifle', true],
    ['battle armor', SQUAD, true],
    [
      'a mechanized platoon',
      'infantry/aa-mechanized-infantry-mechanized-aa-infantry',
      false,
    ],
    ['riders', 'infantry/beast-infantry-horse-laser-rifle', false],
    ['a field gun crew', 'infantry/clan-field-gunners-gauss', false],
    ["a 'Mech", MECH, false],
  ])('%s: %s', (_label, file, may) => {
    const { battle, home } = ready({ player: { mole: file, friend: MECH } });
    // A 'Mech does not deploy in the bunker of an entrance.
    place(battle, { mole: home });
    const refusal = offerOf(battle)?.refusal;
    if (may) expect(refusal).toBeUndefined();
    else
      expect(refusal).toBe(
        'Only foot, jump and motorized platoons and battle armor fit in',
      );
  });

  it('only a unit that stands in an entrance, in a battle with the rule', () => {
    const { battle } = ready();
    expect(offerOf(battle, 'friend')).toBeUndefined();
    expect(offerOf(ready({ rule: false }).battle)).toBeUndefined();
  });

  it.each([
    ['has moved', { hexesMovedThisTurn: 1 }, 'It has moved this turn'],
    [
      'got off a carrier',
      { cameOffHost: true },
      'It got off a carrier this turn',
    ],
    [
      'lays charges',
      { layingCharges: {} as never },
      'It is laying demolition charges',
    ],
  ])('not one that %s', (_label, change, reason) => {
    const { battle, exits } = ready();
    changeUnit(battle, 'mole', () => change);
    expect(offerOf(battle)?.refusal).toBe(reason);
    expect(() => battle.enterTunnel('mole', exits[0]!)).toThrow();
    expect(eventsOf(battle, GameEventType.UnitWentBelow)).toEqual([]);
    expect(eventsOf(battle, GameEventType.TunnelExitChosen)).toEqual([]);
  });

  it('not one that swarms an enemy', () => {
    const { battle } = ready();
    changeUnit(battle, 'mole', ({ combatState }) => ({
      combatState: {
        ...combatState,
        state: { ...combatState!.state, swarmingUnitId: 'target' },
      } as never,
    }));
    expect(offerOf(battle)?.refusal).toBe('It swarms an enemy');
  });

  it('not from a collapsed entrance, nor to one', () => {
    const { battle, home, exits } = ready({
      exits: [
        { q: 0, r: -8 },
        { q: 8, r: -8 },
      ],
    });
    collapse(battle, exits[0]!);
    const offer = offerOf(battle)!;
    expect(offer.refusal).toBeUndefined();
    expect(offer.exits.map(({ refusal }) => refusal)).toEqual([
      'This entrance has collapsed',
      undefined,
    ]);
    expect(() => battle.enterTunnel('mole', exits[0]!)).toThrow('collapsed');
    collapse(battle, exits[1]!);
    expect(offerOf(battle)?.refusal).toBe(
      'No other entrance of this tunnel stands',
    );
    collapse(battle, home);
    expect(offerOf(battle)?.refusal).toBe('The entrance has collapsed');
  });

  it('not the last unit of its side that can fight', () => {
    const { battle } = ready();
    destroy(battle, 'friend');
    expect(offerOf(battle)?.refusal).toBe(
      'No other unit of its side can fight',
    );
  });

  it.each([
    // The last End phase of an alternating battle is that of its last turn;
    // six phases end as the last turn begins.
    [true, 2, undefined],
    [true, 1, 'It would come up after the last turn'],
    [false, 3, undefined],
    [false, 2, 'It would come up after the last turn'],
  ] as const)(
    'not when it would come up too late (alternating %s, %i turns)',
    (sequencedTurns, turnLimit, reason) => {
      const { battle, exits } = ready({ sequencedTurns, turnLimit });
      expect(offerOf(battle)?.refusal).toBe(reason);
      if (reason) return;
      battle.enterTunnel('mole', exits[0]!);
      playUntil(battle, () => false);
      expect(isOver(battle)).toBe(true);
      expect(cameUp(battle)).toHaveLength(1);
    },
  );
});

describe('the way through', () => {
  it.each([
    [1, 2],
    [10, 2],
    [14, 2],
    [16, 2],
    [17, 3],
    [22, 3],
    [24, 3],
    [25, 4],
    [32, 4],
  ])('%i hexes take %i turns', (distance, turns) => {
    expect(turnsUnderground(distance)).toBe(turns);
  });

  it.each([true, false])(
    'spends the move, leaves the board and comes up in the End phase (alternating %s)',
    (sequencedTurns) => {
      const { battle, home, exits } = below({
        sequencedTurns,
        exits: [{ q: 0, r: -17 }],
      });
      const { events } = battle.getSession();
      expect(events.slice(-3).map(({ type }) => type)).toEqual([
        GameEventType.MovementLocked,
        GameEventType.UnitWentBelow,
        GameEventType.TunnelExitChosen,
      ]);
      expect(events.at(-2)).toMatchObject({
        actorId: 'mole',
        payload: {
          unitId: 'mole',
          tunnelId: 'north',
          entrance: home,
        } satisfies IUnitWentBelowPayload,
      });
      expect(events.at(-1)).toMatchObject({
        actorId: 'mole',
        payload: {
          unitId: 'mole',
          exit: exits[0]!,
          due: 3,
        } satisfies ITunnelExitChosenPayload,
      });
      expect(stateOf(battle).units).not.toHaveProperty('mole');
      expect(stateOf(battle).below?.['mole']).toMatchObject({
        since: 1,
        comesUp: { due: 3 },
      });
      const acted = () =>
        battle
          .getSession()
          .events.slice(events.length)
          .filter(({ actorId }) => actorId === 'mole')
          .map(({ type }) => type);
      toTurn(battle, 3);
      expect(acted()).toEqual([]);
      playUntil(battle, ({ units }) => 'mole' in units);
      expect(cameUp(battle)).toMatchObject([
        {
          turn: 3,
          phase: GamePhase.End,
          unitId: 'mole',
          position: exits[0],
          facing: 0,
        },
      ]);
      expect(stateOf(battle)).not.toHaveProperty('below');
      // The next turn it moves and shoots as any unit.
      toMoveOf(battle, 'mole', 4);
      const { q, r } = exits[0]!;
      battle.applyMovement('mole', { q, r: r - 1 }, 0, 'walk' as never);
      expect(stateOf(battle).units['mole']).toMatchObject({
        position: { q, r: r - 1 },
        hexesMovedThisTurn: 1,
      });
      playUntil(
        battle,
        ({ phase }) =>
          phase === GamePhase.WeaponAttack &&
          (!sequencedTurns || battle.getActiveUnitId() === 'mole'),
      );
      expect(battle.getAvailableActions('mole')).toBeDefined();
    },
  );

  it('comes up after fires and collapses, before the turn changes', () => {
    const { battle } = below();
    toTurn(battle, 3);
    const types = battle.getSession().events.map(({ type }) => type);
    const at = types.indexOf(GameEventType.UnitCameUp);
    expect(types[at + 1]).toBe(GameEventType.PhaseChanged);
  });

  it('keeps the slots of a turn as they are without going in', () => {
    const orderOf = (goesIn: boolean) => {
      const { battle, exits } = ready({
        player: { mole: FOOT, friend: MECH, other: MECH },
        opponent: { target: MECH, foe: MECH },
      });
      if (goesIn) battle.enterTunnel('mole', exits[0]!);
      playUntil(battle, ({ phase }) => phase !== GamePhase.Movement);
      return eventsOf(battle, GameEventType.MovementLocked).map(
        ({ actorId }) => actorId,
      );
    };
    expect(orderOf(true)).toEqual(orderOf(false));
  });
});

describe('the exit', () => {
  /** Two platoons stand in the exit, as many as a hex takes of a side. */
  const crowd = (battle: InteractiveSession, exit: { q: number; r: number }) =>
    place(battle, { friend: exit, other: exit });
  const CROWDED: ITunnelSetting = {
    player: { mole: FOOT, friend: FOOT, other: FOOT, spare: MECH },
  };

  it('that is full makes the unit wait a turn', () => {
    const { battle, exits } = below(CROWDED);
    crowd(battle, exits[0]!);
    toTurn(battle, 3);
    expect(cameUp(battle)).toEqual([]);
    place(battle, { friend: { q: 15, r: 0 } });
    toTurn(battle, 4);
    expect(cameUp(battle)).toMatchObject([{ turn: 3, position: exits[0] }]);
  });

  it('that stays full sends it to the hex beside, always the same one', () => {
    const { battle, exits } = below(CROWDED);
    crowd(battle, exits[0]!);
    toTurn(battle, 4);
    expect(cameUp(battle)).toMatchObject([
      { turn: 3, position: hexRing(exits[0]!, 1)[0] },
    ]);
  });

  it('with no room beside it is tried each turn, farther out each time', () => {
    const { battle, exits } = below(CROWDED);
    const exit = exits[0]!;
    crowd(battle, exit);
    // Water too deep to stand in all round the exit.
    for (const { q, r } of hexRing(exit, 1))
      happens(battle, GameEventType.TerrainChanged, {
        hex: { q, r },
        terrain: terrainStringFromFeatures([
          { type: TerrainType.Water, level: 2 },
        ]),
        reason: 'melted',
      });
    crowd(battle, exit);
    toTurn(battle, 4);
    expect(cameUp(battle)).toEqual([]);
    toTurn(battle, 5);
    expect(cameUp(battle)).toMatchObject([
      { turn: 4, position: hexRing(exit, 2)[0] },
    ]);
  });

  /** What the hexes round the exit are, one after another; the rest is water. */
  const round = (
    battle: InteractiveSession,
    exit: { q: number; r: number },
    hexes: readonly { readonly terrain: string; readonly elevation?: number }[],
  ) =>
    hexRing(exit, 1).forEach(({ q, r }, index) =>
      happens(battle, GameEventType.TerrainChanged, {
        hex: { q, r },
        reason: 'melted',
        ...(hexes[index] ?? DEEP),
      }),
    );
  const DEEP = {
    terrain: terrainStringFromFeatures([{ type: TerrainType.Water, level: 2 }]),
  };
  const FIRE = {
    terrain: terrainStringFromFeatures([
      { type: TerrainType.LightWoods, level: 1 },
      { type: TerrainType.Fire, level: 1 },
    ]),
  };

  it('that is blocked lets nobody out into a fire or over a cliff', () => {
    const { battle, exits } = below(CROWDED);
    const exit = exits[0]!;
    crowd(battle, exit);
    round(battle, exit, [
      FIRE,
      { terrain: 'clear', elevation: 2 },
      { terrain: 'clear', elevation: -2 },
      { terrain: 'clear', elevation: 1 },
    ]);
    toTurn(battle, 4);
    expect(cameUp(battle)).toMatchObject([
      { turn: 3, position: hexRing(exit, 1)[3] },
    ]);
  });

  it('with only fires and cliffs beside it sends the unit farther out a turn later', () => {
    const { battle, exits } = below(CROWDED);
    const exit = exits[0]!;
    crowd(battle, exit);
    round(battle, exit, [
      FIRE,
      FIRE,
      { terrain: 'clear', elevation: 9 },
      { terrain: 'clear', elevation: 2 },
      { terrain: 'clear', elevation: -2 },
      FIRE,
    ]);
    toTurn(battle, 4);
    expect(cameUp(battle)).toEqual([]);
    toTurn(battle, 5);
    expect(cameUp(battle)).toMatchObject([
      { turn: 4, position: hexRing(exit, 2)[0] },
    ]);
  });

  it('that burns lets the unit out all the same', () => {
    const { battle, exits } = below();
    const { q, r } = exits[0]!;
    happens(battle, GameEventType.TerrainChanged, {
      hex: { q, r },
      terrain: terrainStringFromFeatures([
        bunkerAt(q, r),
        { type: TerrainType.Fire, level: 1 },
      ]),
      reason: 'fire_started',
    });
    toTurn(battle, 3);
    expect(cameUp(battle)).toMatchObject([{ turn: 2, position: exits[0] }]);
  });

  it('that is blocked measures the levels beside it from its own', () => {
    const { battle, exits } = below(CROWDED);
    const exit = exits[0]!;
    happens(battle, GameEventType.TerrainChanged, {
      hex: { q: exit.q, r: exit.r },
      terrain: terrainStringFromFeatures([bunkerAt(exit.q, exit.r)]),
      elevation: 5,
      reason: 'melted',
    });
    crowd(battle, exit);
    round(battle, exit, [
      { terrain: 'clear', elevation: 0 },
      { terrain: 'clear', elevation: 1 },
      { terrain: 'clear', elevation: 4 },
    ]);
    toTurn(battle, 4);
    expect(cameUp(battle)).toMatchObject([
      { turn: 3, position: hexRing(exit, 1)[2] },
    ]);
  });

  it('that has collapsed and burns is dug out all the same', () => {
    const { battle, exits } = below();
    const { q, r } = exits[0]!;
    collapse(battle, { q, r });
    happens(battle, GameEventType.TerrainChanged, {
      hex: { q, r },
      terrain: terrainStringFromFeatures([
        { type: TerrainType.Rubble, level: 1 },
        { type: TerrainType.Fire, level: 1 },
      ]),
      reason: 'fire_started',
    });
    toTurn(battle, 4);
    expect(cameUp(battle)).toMatchObject([{ turn: 3, position: exits[0] }]);
  });

  it('that has collapsed costs one turn, once, and is dug out', () => {
    const { battle, exits } = below();
    collapse(battle, exits[0]!);
    toTurn(battle, 3);
    expect(cameUp(battle)).toEqual([]);
    toTurn(battle, 4);
    expect(cameUp(battle)).toMatchObject([{ turn: 3, position: exits[0] }]);
  });

  it('can be dug out when every entrance has collapsed', () => {
    const { battle, home, exits } = below();
    for (const entrance of [home, ...exits]) collapse(battle, entrance);
    toTurn(battle, 4);
    expect(cameUp(battle)).toMatchObject([{ turn: 3, position: exits[0] }]);
  });

  it('with an enemy in it is as good as an empty one', () => {
    const { battle, exits } = below();
    place(battle, { target: exits[0]! });
    toTurn(battle, 3);
    expect(cameUp(battle)).toMatchObject([{ turn: 2, position: exits[0] }]);
  });

  it('takes the one that went in first, though the battle lists it last', () => {
    const { battle, exits } = ready({
      player: { next: FOOT, mole: FOOT, friend: MECH },
      exits: [
        { q: 0, r: -20 },
        { q: 0, r: -10 },
      ],
    });
    const [far, middle] = exits;
    battle.enterTunnel('mole', far!);
    toMoveOf(battle, 'next', 2);
    place(battle, { next: middle! });
    battle.enterTunnel('next', far!);
    expect(
      Object.values(stateOf(battle).below!).map(({ comesUp }) => comesUp?.due),
    ).toEqual([3, 3]);
    toTurn(battle, 4);
    expect(cameUp(battle)).toMatchObject([
      { turn: 3, unitId: 'mole' },
      { turn: 3, unitId: 'next' },
    ]);
  });

  it('shared by several takes the one that went in first, then by the list', () => {
    const { battle, home, exits } = tunnelBattle({
      player: { mole: FOOT, next: FOOT, late: FOOT, spare: MECH },
    });
    const waiting = new Set(['mole', 'next', 'late']);
    while (waiting.size > 0) {
      playUntil(
        battle,
        ({ phase }) =>
          phase === 'movement' && waiting.has(battle.getActiveUnitId() ?? ''),
      );
      const id = battle.getActiveUnitId()!;
      place(battle, { [id]: home });
      battle.enterTunnel(id, exits[0]!);
      waiting.delete(id);
    }
    const went = eventsOf(battle, GameEventType.UnitWentBelow);
    toTurn(battle, 4);
    const sinceOf = new Map(went.map(({ actorId, turn }) => [actorId, turn]));
    const list = battle.getSession().units.map(({ id }) => id);
    const expected = went
      .map(({ actorId }) => actorId!)
      .toSorted(
        (a, b) =>
          sinceOf.get(a)! - sinceOf.get(b)! ||
          list.indexOf(a) - list.indexOf(b),
      );
    expect(expected.length).toBeGreaterThan(1);
    expect(cameUp(battle).map(({ unitId }) => unitId)).toEqual(expected);
  });
});

it('keeps out the bad air, on the turn of coming up as well', () => {
  const { battle, exits, home } = ready({
    player: { mole: 'infantry/foot-platoon-laser-xct', friend: MECH },
    environmentalConditions: createEnvironmentalConditions({
      taint: 'tainted',
      taintKind: 'poison',
    }),
  });
  battle.enterTunnel('mole', exits[0]!);
  for (const entrance of [home, ...exits]) collapse(battle, entrance);
  const troopers = () => stateOf(battle).units['mole']!.structure['platoon']!;
  toTurn(battle, 4);
  expect(cameUp(battle)).toMatchObject([{ turn: 3 }]);
  const whole = troopers();
  // 30 turns outside, and three in the tunnel that do not count.
  toTurn(battle, 34);
  expect(troopers()).toBe(whole);
  toTurn(battle, 35);
  expect(troopers()).toBeLessThan(whole);
});

describe('the end of a battle with a unit below', () => {
  it('does not come when the last unit above is lost', () => {
    const { battle } = below();
    destroy(battle, 'friend');
    step(battle);
    expect(battle.isGameOver()).toBe(false);
    toTurn(battle, 3);
    expect(stateOf(battle).units['mole']).toBeDefined();
    expect(isOver(battle)).toBe(false);
  });

  it('comes at the turn limit, and counts what that unit has lost', () => {
    const { battle } = ready({
      optionalRules: ['turn_limit_by_damage'],
      exits: [{ q: 0, r: -8 }],
    });
    changeUnit(battle, 'mole', ({ combatState }) => ({
      combatState: {
        ...combatState,
        state: { ...combatState!.state, survivingTroopers: 1 },
      } as never,
    }));
    const above = resolveTurnLimitWinner(stateOf(battle));
    expect(above).toBe(GameSide.Opponent);
    battle.enterTunnel(
      'mole',
      hexAdd(stateOf(battle).units['mole']!.position, { q: 0, r: -8 }),
    );
    expect(resolveTurnLimitWinner(stateOf(battle))).toBe(above);
  });

  it('is no breakthrough, whatever hex the unit went in at', () => {
    const { battle, home, exits } = ready();
    const marker = {
      hexKey: `${home.q},${home.r}`,
      objectiveType: 'breakthrough',
      holdTurnsRequired: 1,
      owningSide: 'neutral',
      controlSide: 'neutral',
      holdProgress: 0,
    };
    const won = () =>
      evaluateObjectiveOutcome({
        ...stateOf(battle),
        objectives: { exit: marker } as never,
      });
    expect(won()).toMatchObject({ winningSide: GameSide.Player });
    battle.enterTunnel('mole', exits[0]!);
    expect(won()).toBeNull();
  });

  it('leaves a way out open to the unit, and not taken', () => {
    const { battle, exits } = ready();
    const verdict = () =>
      evaluateBattleMission(
        {
          ...stateOf(battle),
          mission: {
            kind: 'convoy',
            attacker: 'player',
            exit: { edge: 'north', unitIds: ['mole'], share: 1 },
            crippledAtStart: [],
          } as never,
        },
        0,
      );
    expect(verdict()).toBeNull();
    battle.enterTunnel('mole', exits[0]!);
    expect(verdict()).toBeNull();
  });
});

describe('what the other side is told', () => {
  const told = (battle: InteractiveSession) => {
    const { id, events } = battle.getSession();
    const shown = filterSealedChoices({ events }, new Set(['target']));
    return { shown, state: deriveState(id, shown) };
  };

  it('is the entrance, neither the exit nor the turn', () => {
    const { battle, home } = below();
    const { shown, state } = told(battle);
    expect(shown.at(-1)).toMatchObject({
      type: GameEventType.UnitWentBelow,
      payload: { unitId: 'mole', tunnelId: 'north', entrance: home },
    });
    const text = JSON.stringify(shown.slice(1).map(({ payload }) => payload));
    expect(text).not.toContain('"exit"');
    expect(text).not.toContain('"due"');
    expect(state.units).not.toHaveProperty('mole');
    expect(state.below?.['mole']).not.toHaveProperty('comesUp');
  });

  it('makes the same battle again once the unit is up', () => {
    const { battle } = below();
    toTurn(battle, 3);
    expect(cameUp(battle)).toHaveLength(1);
    const { shown, state } = told(battle);
    expect(shown.map(({ type }) => type)).not.toContain(
      GameEventType.TunnelExitChosen,
    );
    expect(state.units).toEqual(stateOf(battle).units);
    expect(state).not.toHaveProperty('below');
  });
});

describe('the record', () => {
  it.each([true, false])(
    'rebuilds the same state at every event (alternating %s)',
    (sequencedTurns) => {
      const { battle } = below({ sequencedTurns });
      while (stateOf(battle).turn < 4) {
        expect(rebuilt(battle).currentState).toEqual(stateOf(battle));
        step(battle);
      }
      expect(cameUp(battle)).toHaveLength(1);
      const { id, events, currentState } = battle.getSession();
      expect(deriveState(id, events)).toEqual(currentState);
    },
  );

  it('goes on to the same end after a break with a unit below', async () => {
    const { battle, units } = below({ turnLimit: 4 });
    const resumed = await InteractiveSession.fromLocalSessionWithUnits(
      rebuilt(battle),
      units,
    );
    expect(stateOf(resumed).below).toEqual(stateOf(battle).below);
    const story = (played: InteractiveSession) => {
      playUntil(played, () => false);
      return played
        .getSession()
        .events.map(({ type, turn, phase, payload }) => ({
          type,
          turn,
          phase,
          payload,
        }));
    };
    const end = story(battle);
    expect(story(resumed)).toEqual(end);
    expect(isOver(resumed)).toBe(true);
    expect(end.some(({ type }) => type === GameEventType.UnitCameUp)).toBe(
      true,
    );
  });
});

it('keeps the distance of the exits apart from the way on foot', () => {
  const { battle, home, exits } = ready({ exits: [{ q: 0, r: -22 }] });
  expect(hexDistance(home, exits[0]!)).toBe(22);
  expect(offerOf(battle)?.exits).toMatchObject([
    { turns: 3, due: 3, number: 2 },
  ]);
});
