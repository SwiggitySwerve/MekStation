/**
 * Local battle random evidence: what a local GameEngine battle records, what
 * recoverLocalBattleRandom accepts and refuses, and that both recorded
 * streams are needed to continue the battle.
 * @spec openspec/specs/game-session-management/spec.md
 */

import 'fake-indexeddb/auto';

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T,
    writable: true,
    configurable: true,
  });
}

import type { IWeapon } from '@/simulation/ai/types';

import { SeededD6Roller, SeededRandom } from '@/simulation/core';
import {
  LocalBattleRandomError,
  recoverLocalBattleRandom,
} from '@/simulation/core/recoverLocalBattleRandom';
import {
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';
import { prepareEventForSerialization } from '@/utils/gameplay/gameEvents/serialization';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { isOwnedGameSession } from '@/utils/gameplay/gameSessionEvents';

import type { IAdaptedUnit } from '../types';

import { GameEngine } from '../GameEngine';
import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';
import { LocalRandomRecorder } from '../InteractiveSession.localRandom';

const SEED = 42;

function weapon(id: string): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

function adapted(id: string, side: GameSide): IAdaptedUnit {
  return {
    id,
    side,
    position: side === GameSide.Player ? { q: 0, r: -3 } : { q: 0, r: 3 },
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {
      head: 9,
      center_torso: 31,
      left_torso: 22,
      right_torso: 22,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    },
    structure: {
      head: 3,
      center_torso: 21,
      left_torso: 14,
      right_torso: 14,
      left_arm: 11,
      right_arm: 11,
      left_leg: 14,
      right_leg: 14,
    },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [weapon(`${id}-ml`), weapon(`${id}-ml2`)],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

const players = [adapted('p1', GameSide.Player)];
const opponents = [adapted('o1', GameSide.Opponent)];
const gameUnits: readonly IGameUnit[] = [
  {
    id: 'p1',
    name: 'P',
    side: GameSide.Player,
    unitRef: 'p1',
    pilotRef: 'pp',
    gunnery: 4,
    piloting: 5,
  },
  {
    id: 'o1',
    name: 'O',
    side: GameSide.Opponent,
    unitRef: 'o1',
    pilotRef: 'po',
    gunnery: 4,
    piloting: 5,
  },
];

const launch = (): InteractiveSession =>
  new GameEngine({
    seed: SEED,
    mapRadius: 6,
    turnLimit: 6,
  }).createInteractiveSession(players, opponents, gameUnits);

function step(session: InteractiveSession): void {
  session.runAITurn(GameSide.Player);
  session.runAITurn(GameSide.Opponent);
  session.advancePhase();
}

function drive(session: InteractiveSession, steps: number): InteractiveSession {
  for (let i = 0; i < steps && !session.isGameOver(); i++) step(session);
  return session;
}

type Payload = Record<string, unknown>;
const payloadOf = (event: IGameEvent): Payload =>
  event.payload as unknown as Payload;
const isStamped = (event: IGameEvent): boolean => 'aiDraws' in payloadOf(event);

/** A JSON copy of the log, edited, folded as cold recovery folds it. */
function recorded(
  session: InteractiveSession,
  edit: (events: { type: string; payload: Payload }[]) => void = () => {},
  extra: Partial<IGameSession> = {},
): IGameSession {
  const events = JSON.parse(JSON.stringify(session.getSession().events));
  edit(events);
  return {
    ...hydrateGameSessionFromEvents(session.getSession().id, events),
    ...extra,
  };
}

/** Events without ids, wall clock or local stamps: what any continuation decides. */
function decided(events: readonly IGameEvent[]): unknown {
  return events.map(
    ({ id: _id, timestamp: _t, gameId: _g, payload, ...rest }) => {
      const {
        aiDraws,
        rolls,
        diceDraws: _dice,
        localBatchSize: _size,
        ...canonical
      } = payload as unknown as Payload;
      return {
        ...rest,
        payload:
          aiDraws === undefined && rolls !== undefined
            ? { ...canonical, rolls }
            : canonical,
      };
    },
  );
}

interface IHeldStreams {
  readonly random: SeededRandom;
  readonly localRandom: { readonly dice: SeededRandom };
}
const streams = (session: InteractiveSession): IHeldStreams =>
  session as unknown as IHeldStreams;

describe('local battle random evidence', () => {
  const PREFIX_STEPS = 7;

  it('refuses loss of the last AI decision even when all dice still agree', () => {
    const live = launch();
    live.advancePhase();
    const before = live.getSession().events.length;
    live.runAITurn(GameSide.Player);
    const last = live.getSession().events.slice(before);
    expect(last.some(isStamped)).toBe(true);
    expect(last.every((event) => payloadOf(event).rolls === undefined)).toBe(
      true,
    );
    const edited = recorded(live, (events) => {
      for (const event of events.slice(before)) {
        delete event.payload.aiDraws;
        delete event.payload.diceDraws;
        delete event.payload.localBatchSize;
      }
    });
    expect(() => recoverLocalBattleRandom(edited)).toThrow(
      /missing local batch/i,
    );
  });

  it('refuses a missing last die even with no subsequent roll to expose the gap', () => {
    const live = launch();
    let at = -1;
    for (let i = 0; i < 20 && !live.isGameOver(); i++) {
      const from = live.getSession().events.length;
      step(live);
      at = live
        .getSession()
        .events.findIndex(
          (event, index) =>
            index >= from &&
            event.type !== GameEventType.InitiativeRolled &&
            isStamped(event) &&
            ((payloadOf(event).rolls as number[] | undefined)?.length ?? 0) > 1,
        );
      if (at >= 0) break;
    }
    expect(at).toBeGreaterThanOrEqual(0);
    const edited = recorded(live, (events) => {
      (events[at].payload.rolls as number[]).pop();
    });
    expect(() => recoverLocalBattleRandom(edited)).toThrow(
      /dice count disagrees/i,
    );
  });

  it('records each consuming batch once and resumes both streams at the live position', () => {
    const live = drive(launch(), PREFIX_STEPS);
    const log = live.getSession().events;
    const stamps = log.filter(isStamped).map(payloadOf);
    expect(stamps.length).toBeGreaterThan(2);
    expect(
      log.filter((event) => payloadOf(event).rolls !== undefined),
    ).toHaveLength(stamps.filter((stamp) => stamp.rolls !== undefined).length);
    for (const initiative of log.filter(
      (e) => e.type === GameEventType.InitiativeRolled,
    ))
      expect(
        (payloadOf(initiative).rolls as number[]).length,
      ).toBeGreaterThanOrEqual(4);
    expect(isOwnedGameSession(live.getSession())).toBe(true);

    const recovered = recoverLocalBattleRandom(recorded(live));
    expect(recovered.aiDraws).toBeGreaterThan(0);
    expect(recovered.diceDraws).toBeGreaterThan(4);
    expect(recovered.aiDraws).toBe(streams(live).random.drawCount());
    expect(recovered.random.snapshot()).toBe(streams(live).random.snapshot());
    expect(recovered.dice.snapshot()).toBe(
      streams(live).localRandom.dice.snapshot(),
    );

    // The next dice after the reload are the uninterrupted battle's next dice.
    const reference = drive(launch(), PREFIX_STEPS + 6);
    const nextRolls = reference
      .getSession()
      .events.slice(log.length)
      .flatMap((event) =>
        isStamped(event) ? ((payloadOf(event).rolls as number[]) ?? []) : [],
      );
    expect(nextRolls.length).toBeGreaterThan(0);
    expect(nextRolls.map(() => recovered.d6Roller())).toEqual(nextRolls);
  });

  it('needs both recorded streams: isolated mutants diverge, the recovered pair does not', () => {
    const live = drive(launch(), PREFIX_STEPS);
    const prefix = live.getSession().events.length;
    const reference = decided(
      drive(launch(), PREFIX_STEPS + 8)
        .getSession()
        .events.slice(prefix),
    );
    const continueWith = (
      random: SeededRandom,
      d6Roller: () => number,
    ): unknown => {
      const session = InteractiveSession.fromHydratedSession(recorded(live), {
        random,
        d6Roller,
        playerUnits: players,
        opponentUnits: opponents,
        suppressOutcomePublication: true,
      });
      drive(session, 8);
      // A server or scratch adoption never writes local stamps.
      expect(session.getSession().events.slice(prefix).some(isStamped)).toBe(
        false,
      );
      return decided(session.getSession().events.slice(prefix));
    };
    const exact = recoverLocalBattleRandom(recorded(live));
    expect(continueWith(exact.random, exact.d6Roller)).toEqual(reference);
    const aiAtZero = recoverLocalBattleRandom(recorded(live));
    expect(continueWith(new SeededRandom(SEED), aiAtZero.d6Roller)).not.toEqual(
      reference,
    );
    const diceAtZero = recoverLocalBattleRandom(recorded(live));
    expect(
      continueWith(diceAtZero.random, new SeededD6Roller(SEED).asD6Roller()),
    ).not.toEqual(reference);
  });

  describe('refuses unverifiable or tampered evidence', () => {
    const live = drive(launch(), PREFIX_STEPS);
    const stampedAt = (events: { payload: Payload }[]): number[] =>
      events.flatMap((event, at) => ('aiDraws' in event.payload ? [at] : []));
    const REASONS: Record<string, RegExp> = {
      'an old recording without stamps': /Initiative dice are not recorded/,
      'a changed die': /disagree/,
      'initiative without its dice': /Initiative dice are not recorded/,
      'a removed middle batch': /disagree|did not advance/,
      'AI draws going backwards': /did not advance/,
      'a fractional AI draw count': /Malformed local AI/,
      'an AI draw count past exact state': /exact position/,
      'a die out of range': /Malformed local dice/,
      'a server intent stamp': /server-stamped/,
      'host-style dice without a local stamp': /outside a local stamp/,
      'a networked battle': /networked/,
      'no recorded seed': /seed is required/,
    };
    const cases: [
      string,
      Parameters<typeof recorded>[1],
      Partial<IGameSession>?,
    ][] = [
      [
        'an old recording without stamps',
        (events) => {
          for (const event of events) {
            delete event.payload.aiDraws;
            delete event.payload.diceDraws;
            delete event.payload.localBatchSize;
            delete event.payload.rolls;
          }
        },
      ],
      [
        'a changed die',
        (events) => {
          const at = stampedAt(events).filter(
            (index) => events[index].payload.rolls,
          )[1];
          const rolls = events[at].payload.rolls as number[];
          rolls[0] = (rolls[0] % 6) + 1;
        },
      ],
      [
        'initiative without its dice',
        (events) => {
          const at = events.findIndex(
            (e) => e.type === GameEventType.InitiativeRolled,
          );
          delete events[at].payload.rolls;
        },
      ],
      [
        'a removed middle batch',
        (events) => {
          const at = stampedAt(events).find(
            (index) =>
              events[index].payload.rolls &&
              events[index].type !== GameEventType.InitiativeRolled,
          );
          delete events[at!].payload.rolls;
        },
      ],
      [
        'AI draws going backwards',
        (events) => {
          const last = stampedAt(events).at(-1)!;
          events[last].payload.aiDraws = 0;
          events[last].payload.rolls ??= [1];
        },
      ],
      [
        'a fractional AI draw count',
        (events) => {
          events[stampedAt(events).at(-1)!].payload.aiDraws = 1.5;
        },
      ],
      [
        'an AI draw count past exact state',
        (events) => {
          events[stampedAt(events).at(-1)!].payload.aiDraws = 2 ** 52;
        },
      ],
      [
        'a die out of range',
        (events) => {
          (events[stampedAt(events)[0]].payload.rolls as number[])[0] = 7;
        },
      ],
      [
        'a server intent stamp',
        (events) => {
          events[stampedAt(events)[0]].payload.intentId = 'intent-1';
        },
      ],
      [
        'host-style dice without a local stamp',
        (events) => {
          for (const event of events) delete event.payload.aiDraws;
        },
      ],
      ['a networked battle', undefined, { hostPeerId: 'host' }],
      ['no recorded seed', undefined, {}],
    ];
    it.each(cases.map(([name, edit, extra]) => ({ name, edit, extra })))(
      '$name',
      ({ name, edit, extra }) => {
        const session =
          name === 'no recorded seed'
            ? (() => {
                const base = recorded(live);
                return { ...base, config: { ...base.config, seed: undefined } };
              })()
            : recorded(live, edit, extra);
        expect(() => recoverLocalBattleRandom(session)).toThrow(
          LocalBattleRandomError,
        );
        expect(() => recoverLocalBattleRandom(session)).toThrow(REASONS[name]);
      },
    );

    it('an unedited log is accepted', () => {
      expect(() => recoverLocalBattleRandom(recorded(live))).not.toThrow();
    });
  });

  it('admits local stamps in stored images but never on the host wire', () => {
    const live = drive(launch(), 40);
    expect(live.isGameOver()).toBe(true);
    const events = live.getSession().events;
    for (const event of events) {
      expect(prepareEventForSerialization(event, 'match-log-idb')).toBe(event);
      expect(prepareEventForSerialization(event)).toBe(event);
    }
    const movement = events.find(
      (event) =>
        isStamped(event) && event.type === GameEventType.MovementDeclared,
    )!;
    expect(movement).toBeDefined();
    expect(() =>
      prepareEventForSerialization(movement, 'match-broadcast'),
    ).toThrow();
    const malformed = {
      ...movement,
      payload: { ...payloadOf(movement), aiDraws: -1 },
    } as unknown as IGameEvent;
    expect(() =>
      prepareEventForSerialization(malformed, 'match-log-idb'),
    ).toThrow();
  });

  it('a refused validated command rolls back the dice it drew', () => {
    const refused = launch();
    expect(refused.getState().phase).toBe(GamePhase.Initiative);
    const before = refused.getSession();
    expect(() =>
      refused.withValidatedCommand(
        () => refused.advancePhase(),
        () => {
          throw new Error('refused');
        },
      ),
    ).toThrow('refused');
    expect(refused.getSession()).toBe(before);
    refused.withValidatedCommand(
      () => refused.advancePhase(),
      () => {},
    );
    const accepted = launch();
    accepted.advancePhase();
    const tail = (session: InteractiveSession): unknown =>
      session
        .getSession()
        .events.slice(2)
        .map(({ id: _i, timestamp: _t, gameId: _g, ...rest }) => rest);
    expect(tail(refused)).toEqual(tail(accepted));
    expect(payloadOf(refused.getSession().events[2]).rolls).toBeDefined();

    // Mutant, on this instance only: a refusal that keeps its dice.
    const leaky = launch();
    (
      leaky as unknown as { localRandom: { rollback: () => void } }
    ).localRandom.rollback = () => {};
    expect(() =>
      leaky.withValidatedCommand(
        () => leaky.advancePhase(),
        () => {
          throw new Error('refused');
        },
      ),
    ).toThrow('refused');
    leaky.advancePhase();
    expect(tail(leaky)).not.toEqual(tail(accepted));
  });

  it('a server-built session records nothing local', () => {
    const random = new SeededRandom(SEED);
    const dice = new SeededD6Roller(SEED);
    const host = new InteractiveSession(
      6,
      6,
      random,
      createMinimalGrid(6),
      players,
      opponents,
      gameUnits,
      {},
      dice.asD6Roller(),
      [],
      ['elimination'],
      SEED,
    );
    drive(host, 10);
    expect(host.getSession().events.some(isStamped)).toBe(false);
  });

  it('keeps held events immutable and phase events in the held fold', () => {
    const ai = new SeededRandom(SEED);
    const recorder = new LocalRandomRecorder(ai, new SeededRandom(SEED));
    const live = new InteractiveSession(
      6,
      6,
      ai,
      createMinimalGrid(6),
      players,
      opponents,
      gameUnits,
      {},
      recorder.d6Roller,
      [],
      ['elimination'],
      SEED,
      undefined,
      undefined,
      undefined,
      recorder,
    );
    // Drive into a movement phase where both sides have locked.
    while (live.getState().phase !== GamePhase.Movement) live.advancePhase();
    live.runAITurn(GameSide.Player);
    live.runAITurn(GameSide.Opponent);
    const held = live.getSession();
    const heldImage = JSON.stringify(held.events);
    // Dice drawn without an event of their own ride on the next batch, here
    // a batch that opens with the phase change the state keeps.
    const carried = recorder.d6Roller();
    live.advancePhase();
    const session = live.getSession();
    const opened = session.events[held.events.length];
    expect(opened.type).toBe(GameEventType.PhaseChanged);
    expect(payloadOf(opened).rolls).toEqual([carried]);
    expect(session.currentState.turnEvents).toContain(opened);
    expect(JSON.stringify(held.events)).toBe(heldImage);
    expect(isOwnedGameSession(session)).toBe(true);
    const fold = hydrateGameSessionFromEvents(
      session.id,
      JSON.parse(JSON.stringify(session.events)),
    );
    expect(JSON.parse(JSON.stringify(session.currentState))).toEqual(
      JSON.parse(JSON.stringify(fold.currentState)),
    );
  });
});
