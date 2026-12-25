/** The Internal Bomb Bay quirk (MegaMek 48fcb2f64). */
import type { IGameSession } from '@/types/gameplay';

import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { AerospaceArc } from '@/types/unit/AerospaceInterfaces';
import {
  bayBombsToLoad,
  bombsForOneTurn,
  type ILoadedBombs,
} from '@/utils/gameplay/aerospace/bombs';
import { planFlight } from '@/utils/gameplay/aerospace/flightState';
import { effectiveSafeThrust } from '@/utils/gameplay/aerospace/state';
import {
  declareBombing,
  planBombing,
  type IBombOrder,
} from '@/utils/gameplay/bombAttack';
import { ejectionEvents } from '@/utils/gameplay/ejection';
import {
  createAttackResolvedEvent,
  createDamageAppliedEvent,
} from '@/utils/gameplay/gameEvents';
import { rollSessionControlRolls } from '@/utils/gameplay/gameSessionControlRolls';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { resolveHexAttacks } from '@/utils/gameplay/hexAttackResolution';

import type { InteractiveSession } from '../InteractiveSession';

import { GameEngine } from '../GameEngine';
import { adapted, pilot } from './catalogBattle';
import { place } from './strafing.test-helpers';

const TORRENT = 'aerospace/Torrent Heavy Bomber';
const MECH = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const TARGET = { q: 0, r: 0 };

const reach = (session: InteractiveSession, phase: GamePhase) => {
  for (let step = 0; session.getState().phase !== phase; step++) {
    if (step > 10) throw new Error(`Never reached ${phase}`);
    session.advancePhase();
  }
};

/** A Torrent north of its target's south edge, about to move. */
function parked(quirks = true): InteractiveSession {
  const torrent = adapted(TORRENT, GameSide.Player, 'bomber');
  const session = new GameEngine({
    seed: 5,
    mapRadius: 8,
    turnLimit: 8,
  }).createInteractiveSession(
    [quirks ? torrent : { ...torrent, unitQuirks: [] }],
    [adapted(MECH, GameSide.Opponent, 'foe')],
    [pilot('bomber', GameSide.Player), pilot('foe', GameSide.Opponent)],
  );
  reach(session, GamePhase.Movement);
  place(session, { bomber: { q: 0, r: 8 }, foe: TARGET });
  return session;
}

const orders = (load: ILoadedBombs) => ({
  velocity: 1,
  altitude: 4,
  turns: [],
  ...load,
});

const flown = (load: ILoadedBombs): InteractiveSession => {
  const battle = parked();
  battle.fly('bomber', orders(load));
  reach(battle, GamePhase.WeaponAttack);
  return battle;
};

const bomber = ({ currentState }: Pick<IGameSession, 'currentState'>) => {
  const unit = currentState.units.bomber;
  if (unit?.combatState?.kind !== 'aero') throw new Error('No bomber');
  return { unit, state: unit.combatState.state };
};

const dive = (he: number, cluster = 0): IBombOrder => ({
  attackerId: 'bomber',
  bombing: 'dive-bomb',
  drops: [{ hex: TARGET, he, cluster }],
});

const bombed = (load: ILoadedBombs, he: number): IGameSession => {
  const battle = flown(load);
  return resolveHexAttacks(
    declareBombing(battle.getSession(), dive(he)),
    () => ({ dice: [3, 4], total: 7, isSnakeEyes: false, isBoxcars: false }),
    battle.getGrid(),
  );
};

/** Dice one by one; 4 once they run out. */
const dice =
  (...rolls: number[]) =>
  () =>
    rolls.shift() ?? 4;

const HE = (he: number) => ({ he, cluster: 0 });

it('holds a bomb for each ton of cargo space, only with the quirk', () => {
  expect(bayBombsToLoad(parked().getState().units.bomber)).toBe(15);
  expect(bayBombsToLoad(parked(false).getState().units.bomber)).toBe(0);
  const courier = adapted(
    'aerospace/Mówáng-class Courier (Clandestine)',
    GameSide.Player,
    'courier',
  ).aerospaceInit;
  expect(courier).toMatchObject({ bayCapacity: 11 });
  expect(courier).not.toHaveProperty('bombCapacity');
});

it('costs no thrust, unlike the bombs under its wings', () => {
  const thrust = (load: ILoadedBombs) =>
    effectiveSafeThrust(bomber(flown(load).getSession()).state);
  const free = thrust({});
  expect(thrust({ bayBombs: HE(15) })).toBe(free);
  expect(thrust({ bombs: HE(5), bayBombs: HE(15) })).toBe(free - 1);
});

it.each([
  [{ bayBombs: HE(16) }, 'Its bomb bay holds 15 bomb points at most', true],
  [{ bayBombs: HE(1) }, 'It takes no bombs aboard now', false],
  [{ bayBombs: HE(-1) }, 'Invalid number of bombs', true],
])('refuses %j', (load, reason, quirks) => {
  const battle = parked(quirks);
  const unit = battle.getState().units.bomber;
  if (!unit) throw new Error('No bomber');
  expect(planFlight(unit, orders(load), battle.getGrid())).toEqual({
    ok: false,
    reason,
  });
});

it('drops 6 bombs of its bay a turn, and any number from its wings', () => {
  const battle = flown({ bombs: HE(2), bayBombs: { he: 5, cluster: 5 } });
  const refusal = (order: IBombOrder) => {
    const plan = planBombing(battle.getSession(), order);
    return plan.ok ? undefined : plan.reason;
  };
  expect(refusal(dive(7, 1))).toBeUndefined();
  expect(refusal(dive(7, 2))).toBe(
    'No more than 6 bombs leave its bomb bay in a turn',
  );
  expect(refusal(dive(8))).toBe('It does not carry that many bombs');
  // What the computer drops at once.
  expect(bombsForOneTurn(battle.getState().units.bomber)).toEqual({
    he: 7,
    cluster: 1,
  });
});

it('drops those that slow it first', () => {
  const load = { bombs: HE(2), bayBombs: HE(3) };
  const outside = bomber(bombed(load, 2)).state;
  expect([outside.bombs?.he, outside.bayBombs?.he]).toEqual([0, 3]);
  expect(outside.flight?.bayOpened).toBeUndefined();
  const both = bomber(bombed(load, 4)).state;
  expect([both.bombs?.he, both.bayBombs?.he]).toEqual([0, 1]);
  expect(both.flight?.bayOpened).toBe(true);
});

describe('fire from the ground on the open bay', () => {
  /** `shooter` hits the bomber for one point of armor. */
  const shotAt = (session: IGameSession, shooter: string): IGameSession => {
    const { state } = bomber(session);
    const base = (sequence: number) => ({
      gameId: session.id,
      sequence,
      turn: session.currentState.turn,
    });
    const nose = state.armorByArc.nose - 1;
    return appendEvent(
      appendEvent(
        session,
        createAttackResolvedEvent({
          ...base(session.events.length),
          attackerId: shooter,
          targetId: 'bomber',
          weaponId: 'gun',
          roll: 8,
          toHitNumber: 8,
          hit: true,
          location: AerospaceArc.NOSE,
          damage: 1,
          heat: 0,
          attackerArc: 'front',
          ammoBinId: null,
        } as Parameters<typeof createAttackResolvedEvent>[0]),
      ),
      createDamageAppliedEvent({
        ...base(session.events.length + 1),
        unitId: 'bomber',
        sourceUnitId: shooter,
        location: AerospaceArc.NOSE,
        damage: 1,
        armorRemaining: nose,
        structureRemaining: state.currentSI,
        locationDestroyed: false,
        aerospaceState: {
          ...state,
          armorByArc: { ...state.armorByArc, nose },
        },
        aerospaceEvents: [],
      }),
    );
  };
  const checks = (session: IGameSession) =>
    session.events
      .filter(
        ({ type, payload }) =>
          type === GameEventType.PSRResolved &&
          (payload as { reasonCode?: string }).reasonCode === 'bomb_bay_hit',
      )
      .map(({ payload }) => payload);
  /** The End phase: a passed control roll for the damage, then the bay. */
  const ended = (session: IGameSession, ...bay: number[]) =>
    rollSessionControlRolls(session, dice(6, 6, ...bay));

  it('blows up on 10 with what is left in it', () => {
    const before = shotAt(bombed({ bayBombs: HE(3) }, 2), 'foe');
    const { currentSI } = bomber(before).state;
    const holds = ended(before, 4, 5);
    expect(checks(holds)).toEqual([
      expect.objectContaining({ roll: 9, targetNumber: 10, passed: true }),
    ]);
    expect(bomber(holds).state.currentSI).toBe(currentSI);

    // One HE bomb is left; the seat fires before the bay goes.
    const blown = ended(before, 5, 5);
    expect(checks(blown)).toEqual([
      expect.objectContaining({ roll: 10, passed: false }),
    ]);
    expect(bomber(blown).state.currentSI).toBe(Math.max(0, currentSI - 10));
    expect(
      blown.events.some(({ type }) => type === GameEventType.UnitEjected),
    ).toBe(true);
    // The turn is rolled once.
    expect(ended(blown, 6, 6).events).toHaveLength(blown.events.length);

    const lines = blown.events.map((event) => JSON.stringify(event));
    expect(loadReplayLibraryNdjson(lines.join('\n'), 'bay').kind).toBe(
      'loaded',
    );
  });

  it.each([
    ['no bomb left the bay', { bombs: HE(2), bayBombs: HE(3) }, 'foe'],
    ['the bay is empty', { bayBombs: HE(2) }, 'foe'],
    ['the shot came from the air', { bayBombs: HE(3) }, 'bomber'],
  ])('does not roll when %s', (_, load, shooter) => {
    const session = ended(shotAt(bombed(load, 2), shooter), 6, 6);
    expect(checks(session)).toEqual([]);
  });

  it.each(['for-good', 'return'] as const)(
    'does not roll for one that leaves the map (%s)',
    (exit) => {
      const hit = shotAt(bombed({ bayBombs: HE(3) }, 2), 'foe');
      const { unit, state } = bomber(hit);
      if (!state.flight) throw new Error('It did not fly');
      const currentState = {
        ...hit.currentState,
        units: {
          ...hit.currentState.units,
          bomber: {
            ...unit,
            combatState: {
              kind: 'aero' as const,
              state: { ...state, flight: { ...state.flight, exit } },
            },
          },
        },
      };
      stampFoldRevision(currentState, hit.events);
      const session = ended({ ...hit, currentState }, 6, 6);
      expect(checks(session)).toEqual([]);
      expect(session.currentState.units.bomber?.destroyed).toBeFalsy();
    },
  );

  it('does not roll for one whose pilot has ejected', () => {
    const hit = shotAt(bombed({ bayBombs: HE(3) }, 2), 'foe');
    const empty = ejectionEvents(hit, 'bomber', {
      d6Roller: dice(),
      reason: 'automatic',
    }).reduce(appendEvent, hit);
    expect(checks(ended(empty, 6, 6))).toEqual([]);
  });

  it('does not roll when nothing hurt it', () => {
    expect(checks(ended(bombed({ bayBombs: HE(3) }, 2), 6, 6))).toEqual([]);
  });
});
