/**
 * Shared fixture for the version-4 (alternating) hosted suites
 * `ServerMatchHost.sequencedVolley` and `ServerMatchHost.sequencedRejoin`:
 * a seated 1v1 match store, a sequenced `ServerMatchHost` with one recorded
 * socket per seat, intent submission, and the wire views (live frames,
 * replay chunks, fresh replays, cold rejoins) both suites compare.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { IWeapon } from '@/simulation/ai/types';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameSide,
  LockState,
  MovementType,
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

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';

export const SEATS = ['pA', 'pB'] as const;
export const SEAT_OF: Readonly<Record<GameSide, string>> = {
  [GameSide.Player]: 'pA',
  [GameSide.Opponent]: 'pB',
};
export const otherSeat = (playerId: string) =>
  playerId === 'pA' ? 'pB' : 'pA';

/** Full medium-mech locations, so resolved damage is publishable. */
const ARMORED = {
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
} as const;

export interface ISequencedUnit {
  readonly id: string;
  readonly side: GameSide;
  readonly position: { readonly q: number; readonly r: number };
  readonly weapons: readonly IWeapon[];
  /** Full medium-mech armor and structure; bare locations otherwise. */
  readonly armored: boolean;
}

export function adaptedUnit(unit: ISequencedUnit): IAdaptedUnit {
  return {
    id: unit.id,
    side: unit.side,
    position: unit.position,
    facing: unit.side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: unit.armored ? { ...ARMORED.armor } : {},
    structure: unit.armored ? { ...ARMORED.structure } : {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [...unit.weapons],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  } as unknown as IAdaptedUnit;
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
  await Promise.resolve();
  await Promise.resolve();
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
  return target.sent.flatMap((message) => {
    const chunk = message as { kind?: string; events?: IWireEvent[] };
    return chunk.kind === 'ReplayChunk' && Array.isArray(chunk.events)
      ? chunk.events
      : [];
  });
}

export function liveEvents(target: IRecordedSocket): IWireEvent[] {
  return target.sent.flatMap((message) => {
    const frame = message as { kind?: string; event?: IWireEvent };
    return frame.kind === 'Event' && frame.event ? [frame.event] : [];
  });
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
