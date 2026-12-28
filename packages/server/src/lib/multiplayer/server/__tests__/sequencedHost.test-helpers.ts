/**
 * Shared fixture for the version-4 (alternating) hosted suites
 * `ServerMatchHost.sequencedVolley` and `ServerMatchHost.sequencedRejoin`:
 * a seated 1v1 match store, a sequenced `ServerMatchHost` with one recorded
 * socket per seat, intent submission, and the wire views (live frames,
 * replay chunks, fresh replays, cold rejoins) both suites compare.
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { IWeapon } from '@/simulation/ai/types';

import { makeMediumLaser } from '@/engine/__tests__/attackSessionFixtures';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameSide,
  type IGameEvent,
  type IGameUnit,
} from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import {
  nowIso,
  type IIntent,
  type IServerMessage,
} from '@/types/multiplayer/Protocol';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';
import { isolationAdaptedUnit } from './matchIsolationFixtures';

export const SEATS = ['pA', 'pB'] as const;
export const SEAT_OF = {
  [GameSide.Player]: 'pA',
  [GameSide.Opponent]: 'pB',
} as Record<GameSide, string>;
export const otherSeat = (playerId: string) =>
  playerId === 'pA' ? 'pB' : 'pA';

export interface ISequencedUnit {
  readonly id: string;
  readonly side: GameSide;
  readonly position: { readonly q: number; readonly r: number };
  readonly weapons: readonly IWeapon[];
  /** Publishable medium-mech armor and structure, else bare locations. */
  readonly armored: boolean;
}

export function adaptedUnit(unit: ISequencedUnit): IAdaptedUnit {
  const base = isolationAdaptedUnit(unit.id, unit.side, unit.position);
  return {
    ...base,
    armor: unit.armored ? base.armor : {},
    structure: unit.armored ? base.structure : {},
    weapons: [...unit.weapons],
  };
}

export function gameUnit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
  };
}

export interface IRecordedSocket extends IMatchSocket {
  readonly sent: IServerMessage[];
}

export interface IWireEvent {
  readonly id?: string;
  readonly type?: string;
  readonly payload?: unknown;
}

export function socket(): IRecordedSocket {
  const sent: IServerMessage[] = [];
  let open = true;
  return {
    send(data: string) {
      sent.push(JSON.parse(data) as IServerMessage);
    },
    close() {
      open = false;
    },
    get readyState() {
      return open ? 1 : 3;
    },
    sent,
  } as IRecordedSocket;
}

export interface ISequencedHostOptions {
  readonly matchId: string;
  readonly createdAt: string;
  readonly units: readonly ISequencedUnit[];
  /**
   * Version-4 alternating turns (default). `false` seats the same match as
   * a legacy (pre-version-4) battle, for suites that prove the old opening
   * and movement still work on the hosted path.
   */
  readonly sequencedTurns?: boolean;
}

export interface ISequencedHost {
  readonly host: ServerMatchHost;
  readonly sockets: Map<string, IRecordedSocket>;
}

/** Seated 1v1 store, sequenced host, and one live socket per seat. */
export async function createSequencedHost({
  matchId,
  createdAt,
  units,
  sequencedTurns = true,
}: ISequencedHostOptions): Promise<ISequencedHost> {
  const store = new InMemoryMatchStore({ quiet: true });
  const occupants: Readonly<Record<string, string>> = {
    'alpha-1': 'pA',
    'bravo-1': 'pB',
  };
  await store.createMatch({
    matchId,
    hostPlayerId: 'pA',
    playerIds: [...SEATS],
    sideAssignments: [
      { playerId: 'pA', side: GameSide.Player },
      { playerId: 'pB', side: GameSide.Opponent },
    ],
    status: 'active',
    createdAt,
    updatedAt: createdAt,
    config: { mapRadius: 6, turnLimit: 5, fogOfWar: false },
    layout: '1v1',
    seats: defaultSeats('1v1').map((seat) => {
      const playerId = occupants[seat.slotId];
      return playerId
        ? {
            ...seat,
            occupant: { playerId, displayName: playerId.slice(1) },
            ready: true,
          }
        : seat;
    }),
  });
  const onSide = (side: GameSide) =>
    units.filter((unit) => unit.side === side).map(adaptedUnit);
  const host = ServerMatchHost.create(matchId, store, {
    sequencedTurns,
    mapRadius: 6,
    turnLimit: 5,
    random: new SeededRandom(9),
    grid: createMinimalGrid(6),
    playerUnits: onSide(GameSide.Player),
    opponentUnits: onSide(GameSide.Opponent),
    gameUnits: units.map((unit) => gameUnit(unit.id, unit.side)),
    diceSeed: 9,
  });
  await host.whenOpeningSaved();
  const sockets = new Map<string, IRecordedSocket>();
  for (const playerId of SEATS) {
    const live = socket();
    host.attachSocket(live, playerId);
    sockets.set(playerId, live);
  }
  return { host, sockets };
}

export interface IIntentSender {
  (
    host: ServerMatchHost,
    playerId: string,
    action: IIntent['intent'],
  ): Promise<readonly IServerMessage[]>;
  /** Restart intent ids at `${prefix}-1`; call before each test. */
  reset(): void;
}

/**
 * Submit intents as a seat over `conn-${playerId}` with ids
 * `${prefix}-1`, `${prefix}-2`, ... When `releaseEachIntent` is set, the
 * connection's rate limiter is released first: a scripted burst outpaces a
 * human seat, and the per-connection limiter has its own suite
 * (IntentRateLimiter).
 */
export function createIntentSender(
  matchId: string,
  prefix: string,
  releaseEachIntent = false,
): IIntentSender {
  let serial = 0;
  const send = (
    host: ServerMatchHost,
    playerId: string,
    action: IIntent['intent'],
  ) => {
    serial += 1;
    if (releaseEachIntent) host.releaseConnection(`conn-${playerId}`);
    return host.handleIntent(
      {
        kind: 'Intent',
        matchId,
        ts: nowIso(),
        playerId,
        intentId: `${prefix}-${serial}`,
        intent: action,
      } as IIntent,
      `conn-${playerId}`,
      playerId,
    );
  };
  return Object.assign(send, {
    reset: () => {
      serial = 0;
    },
  });
}

export function errorCodes(messages: readonly IServerMessage[]): string[] {
  return messages.flatMap((message) =>
    message.kind === 'Error' ? [message.code] : [],
  );
}

export function replayed(target: IRecordedSocket): IWireEvent[] {
  return target.sent.flatMap((message) =>
    message.kind === 'ReplayChunk' ? (message.events as IWireEvent[]) : [],
  );
}

export function liveEvents(target: IRecordedSocket): IWireEvent[] {
  return target.sent.flatMap((message) =>
    message.kind === 'Event' && message.event
      ? [message.event as IWireEvent]
      : [],
  );
}

export async function freshReplayIds(
  host: ServerMatchHost,
  playerId: string,
): Promise<(string | undefined)[]> {
  const probe = socket();
  await host.sendReplay(probe, 0, playerId);
  return replayed(probe).map((event) => event.id);
}

/** Many ticks: a drop runs host migration before the grace pause. */
export async function flushDrop(): Promise<void> {
  for (let tick = 0; tick < 32; tick += 1) await Promise.resolve();
}

/**
 * Attach a fresh socket (a new tab: no cursor, no last sequence) and join
 * through the real session-join path.
 */
export async function coldJoin(
  host: ServerMatchHost,
  matchId: string,
  playerId: string,
): Promise<IRecordedSocket> {
  const fresh = socket();
  host.attachSocket(fresh, playerId);
  await host.handleSessionJoin(
    fresh,
    playerId,
    undefined,
    matchId,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
  await flushDrop();
  return fresh;
}

export function activeUnit(host: ServerMatchHost): string {
  const unitId = getActivePhaseUnitId(host.getSessionForTests());
  if (!unitId) throw new Error('no active unit');
  return unitId;
}

/** The two-on-one roster both turn-rejoin suites deploy. */
export const REJOIN_SIDE: Readonly<Record<string, GameSide>> = {
  'unit-A': GameSide.Player,
  'unit-A2': GameSide.Player,
  'unit-foe': GameSide.Opponent,
};
const REJOIN_DEPLOYED: Readonly<Record<string, ISequencedUnit['position']>> = {
  'unit-A': { q: 0, r: 0 },
  'unit-A2': { q: 2, r: 0 },
  'unit-foe': { q: 0, r: 3 },
};

export function rejoinUnits(armored: boolean): ISequencedUnit[] {
  return Object.entries(REJOIN_SIDE).map(([id, side]) => ({
    id,
    side,
    position: REJOIN_DEPLOYED[id],
    weapons: [makeMediumLaser(`${id}-laser`)],
    armored,
  }));
}

export function unitOf(event: IWireEvent | IGameEvent): string | undefined {
  return (event.payload as { readonly unitId?: string } | undefined)?.unitId;
}

/** Walk one hex toward the enemy from wherever the host deployed the unit. */
export function walkOrder(
  host: ServerMatchHost,
  unitId: string,
): IIntent['intent'] {
  const position =
    host.getSessionForTests().currentState.units[unitId]?.position;
  if (position === undefined) throw new Error(`${unitId} has no position`);
  const forward = REJOIN_SIDE[unitId] === GameSide.Player ? -1 : 1;
  return {
    kind: 'Move',
    unitId,
    to: { q: position.q, r: position.r + forward },
    facing: forward < 0 ? Facing.North : Facing.South,
    movementType: 'walk',
  };
}

/**
 * The next order that takes a battle on without shooting, as the seat that
 * owes it: the initiative winner's choice, a pass, or the end of the phase.
 */
export async function playOn(
  host: ServerMatchHost,
  matchId: string,
  intentId: string,
): Promise<void> {
  const session = host.getSessionForTests();
  const winner = pendingInitiativeWinner(session);
  const unitId = session.currentState.sequencedTurns
    ? getActivePhaseUnitId(session)
    : null;
  const playerId =
    winner !== null
      ? SEAT_OF[winner]
      : unitId
        ? SEAT_OF[session.currentState.units[unitId].side]
        : 'pA';
  const intent =
    winner !== null
      ? { kind: 'AdvancePhase', firstMover: winner }
      : unitId
        ? { kind: 'Pass', unitId }
        : { kind: 'AdvancePhase' };
  const answer = await host.handleIntent(
    {
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId,
      intentId,
      intent,
    } as IIntent,
    // One connection each: a scripted burst outpaces the rate limit.
    `conn-${intentId}`,
    playerId,
  );
  expect(errorCodes(answer)).toEqual([]);
}

/** Advance until the version-4 initiative winner owes the order choice. */
export async function driveToPendingChoice(
  host: ServerMatchHost,
  submit: IIntentSender,
): Promise<GameSide> {
  for (let step = 0; step < 4; step += 1) {
    const winner = pendingInitiativeWinner(host.getSessionForTests());
    if (winner !== null) return winner;
    expect(
      errorCodes(await submit(host, 'pA', { kind: 'AdvancePhase' })),
    ).toEqual([]);
  }
  throw new Error('no pending initiative choice');
}

/**
 * The rejoin replay must equal a fresh replay for the same seat (nothing
 * missing, nothing extra, nothing twice) and still contain every frame
 * the seat had received live before the drop (nothing retracted).
 */
export async function expectRecoveredView(
  host: ServerMatchHost,
  playerId: string,
  held: readonly IWireEvent[],
  rejoined: IRecordedSocket,
): Promise<IWireEvent[]> {
  const view = replayed(rejoined);
  const ids = view.map((event) => event.id);
  expect(ids).toEqual(await freshReplayIds(host, playerId));
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toEqual(expect.arrayContaining(held.map((event) => event.id)));
  return view;
}
