/**
 * The 2.1 command digest lock's producer-2 control.
 *
 * The lock's digest was measured on a producer 2 opening. Producer 3 records
 * the standalone house rules and seed and fits the radius-4 roster onto the
 * board, so a new launch reaches a different digest from the same commands.
 * The control replays the same commands from a producer 2 copy of the launch's
 * own opening (`historicalBattleEvents`), through the decision seam the
 * journal host commits, so the historical digest stays asserted exactly. The
 * comparison then allows only the approved opening and placement differences.
 * @spec openspec/specs/game-session-management/spec.md
 * @spec openspec/specs/replay-library/spec.md
 */
import type { IIntent } from '@/types/multiplayer/Protocol';

import {
  GameSide,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
} from '@/types/gameplay';
import { STANDALONE_HOUSE_RULES } from '@/types/gameplay/HouseRules';
import { historicalBattleEvents } from '@/utils/gameplay/__tests__/historicalBattle';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';

import {
  decideCommandBatch,
  digestCommandPostState,
} from '../ServerMatchHostDecision';
import { stampIntentIdOnNewEvents } from '../ServerMatchHostEvents';

/** The roster every digest-lock harness launches. */
export function digestLockRoster(): IGameUnit[] {
  return [
    {
      id: 'lock-player',
      name: 'lock-player',
      side: GameSide.Player,
      unitRef: 'lock-player',
      pilotRef: 'lock-player-pilot',
      gunnery: 4,
      piloting: 5,
    },
    {
      id: 'lock-opponent',
      name: 'lock-opponent',
      side: GameSide.Opponent,
      unitRef: 'lock-opponent',
      pilotRef: 'lock-opponent-pilot',
      gunnery: 4,
      piloting: 5,
    },
  ] as IGameUnit[];
}

const ADVANCE: IIntent['intent'] = { kind: 'AdvancePhase' };

/**
 * Producer 2 seats each side's first unit at q = -2 on row +5 / -5, which is
 * off a radius-4 board. Producer 3 keeps that hex when it is on the board and
 * otherwise takes the nearest free hex in the unit's own half.
 */
export const PRODUCER_2_LOCK_POSITIONS: Readonly<
  Record<string, IHexCoordinate>
> = {
  'lock-player': { q: -2, r: 5 },
  'lock-opponent': { q: -2, r: -5 },
};
export const APPROVED_LOCK_POSITIONS: Readonly<Record<string, IHexCoordinate>> =
  {
    'lock-player': { q: -2, r: 4 },
    'lock-opponent': { q: -2, r: -2 },
  };

/**
 * Replays one AdvancePhase command per `intentIds` entry from a producer 2
 * copy of `current`'s opening (its first `openingLength` events). Each
 * decision starts from its own seeded dice, and carries the host's intent
 * id when one is given.
 */
export function producer2LockControl(
  current: IGameSession,
  openingLength: number,
  intentIds: readonly (string | undefined)[],
): IGameSession {
  let events: readonly IGameEvent[] = historicalBattleEvents(
    current.events.slice(0, openingLength),
  );
  for (const intentId of intentIds) {
    const live = hydrateGameSessionFromEvents(current.id, [...events]);
    const decided = decideCommandBatch({ getSession: () => live }, ADVANCE, {
      randomSeed: 42,
      diceSeed: 42,
    });
    events = [...events, ...stampIntentIdOnNewEvents(intentId, decided.events)];
  }
  return hydrateGameSessionFromEvents(current.id, [...events]);
}

function comparable({ id: _id, timestamp: _at, ...event }: IGameEvent) {
  return event;
}

function withPositions(
  session: IGameSession,
  positions: Readonly<Record<string, IHexCoordinate>>,
): IGameSession {
  const units = Object.fromEntries(
    Object.entries(session.currentState.units).map(([id, unit]) => [
      id,
      { ...unit, position: positions[id] },
    ]),
  );
  return { ...session, currentState: { ...session.currentState, units } };
}

/**
 * The launch differs from its producer 2 control only by the approved
 * producer 3 opening (version, seed, standalone rules) and placement. Every
 * later event, the dice and every other digested state field are equal.
 * `currentLog` is the launch's recorded log, carrying the same roll and
 * intent stamps as the decided control.
 */
export function expectOnlyApprovedLockDelta(
  currentLog: readonly IGameEvent[],
  current: IGameSession,
  control: IGameSession,
): void {
  const signature = (events: readonly IGameEvent[]) =>
    events.map((event) => `${event.sequence}:${event.type}`);
  expect(signature(currentLog)).toEqual(signature(control.events));
  expect(signature(current.events)).toEqual(signature(control.events));

  const [opening, ...rest] = currentLog;
  const [controlOpening, ...controlRest] = control.events;
  const historical = controlOpening.payload as {
    readonly config: object;
  };
  expect(comparable(opening)).toEqual({
    ...comparable(controlOpening),
    payload: {
      ...historical,
      config: {
        ...historical.config,
        seed: 42,
        houseRules: STANDALONE_HOUSE_RULES,
      },
      replayFidelityVersion: 3,
    },
  });
  expect(rest.map(comparable)).toEqual(controlRest.map(comparable));

  const positions = (session: IGameSession) =>
    Object.fromEntries(
      Object.entries(session.currentState.units).map(([id, unit]) => [
        id,
        unit.position,
      ]),
    );
  expect(positions(control)).toEqual(PRODUCER_2_LOCK_POSITIONS);
  expect(positions(current)).toEqual(APPROVED_LOCK_POSITIONS);
  expect(current.currentState.units).toEqual(
    withPositions(control, APPROVED_LOCK_POSITIONS).currentState.units,
  );
  expect(digestCommandPostState(current)).toBe(
    digestCommandPostState(withPositions(control, APPROVED_LOCK_POSITIONS)),
  );
}
