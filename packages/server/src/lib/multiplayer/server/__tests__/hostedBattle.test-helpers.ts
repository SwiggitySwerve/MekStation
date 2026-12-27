/**
 * A hosted match with catalog units and two players who are connected to it:
 * their orders go through the server's intent handling, and each player's
 * mirror folds the events that player was sent.
 */
import { EventEmitter } from 'node:events';

import type { IAdaptedUnit } from '@/engine/types';
import type { IGameUnit } from '@/types/gameplay';
import type { IGameIntent } from '@/types/gameplay/GameSessionInterfaces';
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import { rulesFingerprint } from '@/constants/appVersion';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  declareMovementIntent,
  endPhaseIntent,
  passActivationIntent,
  toServerIntent,
} from '@/lib/multiplayer/gameIntentMap';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { seatUnitOwners } from '@/lib/multiplayer/unitCommand';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { Facing, GamePhase, GameSide } from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSession';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import type { IMatchHostBootstrap } from '../ServerMatchHostBootstrap';
import type { IMatchSocket } from '../ServerMatchSocketTypes';

import { bindMultiplayerSocketConnection } from '../bindMultiplayerSocketConnection';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';
import { fakeTimeouts } from './coopUnitControl.test-helpers';
import { headOf, quotingHead } from './viewerHead.test-helpers';

/** Commands the player's side. */
export const HOST = 'pid_host';
/** Commands the opponent's side. */
export const GUEST = 'pid_guest';
/** Commands every second unit of the player's side in a battle with an ally. */
export const ALLY = 'pid_ally';
const MATCH = 'mp-hosted-battle';

/** Keeps what the server sends one player, and passes on what they send. */
export class WireSocket extends EventEmitter implements IMatchSocket {
  readonly sent: IServerMessage[] = [];
  readyState = 1;

  constructor(private readonly matchId: string) {
    super();
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as IServerMessage);
  }

  close(): void {
    this.readyState = 3;
    this.emit('close');
  }

  /** Tells the server how far this client has read, as the game page does. */
  ack(): void {
    const read = this.sent.map((frame) => {
      if (frame.kind === 'Event') return frame.deliverySequence ?? 0;
      return frame.kind === 'ReplayChunk'
        ? Math.max(0, ...(frame.deliverySequences ?? []))
        : 0;
    });
    this.emit(
      'message',
      JSON.stringify({
        kind: 'DeliveryAck',
        matchId: this.matchId,
        ts: new Date().toISOString(),
        streamGeneration: headOf(this.sent).streamGeneration,
        deliverySequence: Math.max(0, ...read),
      }),
    );
  }

  /** What this player's client folds from the events it was sent. */
  mirror() {
    const events = this.sent.flatMap((frame) => {
      if (frame.kind === 'Event') {
        return [
          { sequence: frame.deliverySequence, ...(frame.event as object) },
        ];
      }
      return frame.kind === 'ReplayChunk'
        ? frame.events.map((event, index) => ({
            sequence: frame.deliverySequences?.[index],
            ...(event as object),
          }))
        : [];
    });
    const mirror = buildMirrorSession(events);
    if (!mirror) throw new Error('No mirror');
    return mirror;
  }
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 4; i += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
};

/** Opens the battle and seats its players. The tests' clock stands still. */
export async function openHostedBattle({
  withAlly = false,
  ...setting
}: {
  readonly playerUnits: readonly IAdaptedUnit[];
  readonly opponentUnits: readonly IAdaptedUnit[];
  readonly gameUnits: readonly IGameUnit[];
  /** Two seats a side: the ally shares the host's, the guest holds both. */
  readonly withAlly?: boolean;
  readonly linkage?: IMatchHostBootstrap['linkage'];
  readonly houseRules?: IMatchHostBootstrap['houseRules'];
}) {
  const store = new InMemoryMatchStore({ quiet: true });
  const now = new Date().toISOString();
  const layout = withAlly ? '2v2' : '1v1';
  const players = withAlly ? [HOST, GUEST, ALLY] : [HOST, GUEST];
  const seated: Record<string, string> = {
    'alpha-1': HOST,
    'alpha-2': ALLY,
    'bravo-1': GUEST,
    'bravo-2': GUEST,
  };
  const seats = defaultSeats(layout).map((seat) => ({
    ...seat,
    occupant: { playerId: seated[seat.slotId], displayName: seat.slotId },
    ready: true,
  }));
  await store.createMatch({
    matchId: MATCH,
    hostPlayerId: HOST,
    playerIds: players,
    sideAssignments: players.map((playerId) => ({
      playerId,
      side: playerId === GUEST ? 'opponent' : 'player',
    })),
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: {
      mapRadius: 8,
      turnLimit: 20,
      fogOfWar: false,
      optionalRules: [],
    },
    layout,
    seats,
  });
  const host = ServerMatchHost.create(MATCH, store, {
    mapRadius: 8,
    turnLimit: 20,
    random: new SeededRandom(42),
    diceSeed: 42,
    // Lobby matches play alternating turns (matchUnitBootstrap.ts).
    sequencedTurns: true,
    grid: createMinimalGrid(8),
    ...setting,
  });
  await flush();
  const sockets = new Map<string, WireSocket>();
  for (const playerId of players) {
    const socket = new WireSocket(MATCH);
    sockets.set(playerId, socket);
    await bindMultiplayerSocketConnection({
      socket,
      registry: { getOrCreate: async () => host },
      matchId: MATCH,
      verifiedPlayerId: playerId,
      logger: { error: jest.fn(), log: jest.fn(), warn: jest.fn() },
    });
    socket.emit(
      'message',
      JSON.stringify({
        kind: 'SessionJoin',
        matchId: MATCH,
        ts: new Date().toISOString(),
        playerId,
        token: playerId,
        replayFidelityReaderMaxVersion: REPLAY_FIDELITY_READER_MAX_VERSION,
        rulesFingerprint: rulesFingerprint(),
      }),
    );
  }
  await flush();
  const session = () => host.getSessionForTests();
  const phase = () => session().currentState.phase;
  const ownerOf = (unitId: string): string =>
    seatUnitOwners(seats, session().units).get(unitId)!;

  // Each order comes a second after the last, inside the server's rate limit.
  let clock = Date.now();
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  let sent = 0;
  const sendWire = async (
    playerId: string,
    wire: IIntent['intent'],
  ): Promise<void> => {
    sent += 1;
    clock += 1000;
    const socket = sockets.get(playerId)!;
    socket.emit(
      'message',
      JSON.stringify(
        quotingHead(
          {
            kind: 'Intent',
            matchId: MATCH,
            ts: new Date().toISOString(),
            playerId,
            intent: wire,
            intentId: `intent-${sent}`,
          },
          socket.sent,
        ),
      ),
    );
    await flush();
    sockets.forEach((each) => each.ack());
    await flush();
  };
  const send = async (playerId: string, intent: IGameIntent): Promise<void> => {
    const wire = toServerIntent(intent);
    if (!wire) throw new Error(`No wire form of ${intent.type}`);
    await sendWire(playerId, wire);
  };
  /** The ally's connection drops and the host takes over what they command. */
  const hostStandsInForAlly = async (): Promise<void> => {
    fakeTimeouts();
    sockets.get(ALLY)!.close();
    await host.whenIdle();
    jest.advanceTimersByTime(20_000);
    await host.whenIdle();
    jest.useRealTimers();
    await sendWire(HOST, { kind: 'TakeOver', slotId: 'alpha-2' });
  };
  /** The unit whose turn it is stands still, or passes its fire or melee. */
  const passActive = async (unitId: string): Promise<void> => {
    const owner = ownerOf(unitId);
    const { position } = session().currentState.units[unitId];
    await send(
      owner,
      phase() === GamePhase.Movement
        ? declareMovementIntent(owner, {
            unitId,
            to: position,
            facing: Facing.South,
            movementType: 'stationary',
          })
        : passActivationIntent(owner, unitId),
    );
  };
  const advanceTo = async (target: GamePhase): Promise<void> => {
    for (let step = 0; phase() !== target; step += 1) {
      if (step > 20) throw new Error(`Stuck in ${phase()} before ${target}`);
      const active = getActivePhaseUnitId(session());
      if (active) {
        await passActive(active);
        continue;
      }
      // The initiative winner must first say who moves first.
      const winner = pendingInitiativeWinner(session());
      const playerId = winner === GameSide.Opponent ? GUEST : HOST;
      await send(
        playerId,
        endPhaseIntent(playerId, winner ? GameSide.Player : undefined),
      );
    }
  };
  /** The other units pass until it is this one's turn in the phase. */
  const turnOf = async (unitId: string): Promise<void> => {
    for (let step = 0; ; step += 1) {
      const active = getActivePhaseUnitId(session());
      if (active === unitId) return;
      if (!active || step > 10) throw new Error(`No turn for ${unitId}`);
      await passActive(active);
    }
  };
  return {
    host,
    session,
    phase,
    send,
    advanceTo,
    turnOf,
    hostStandsInForAlly,
    mirrors: () => [...sockets.values()].map((socket) => socket.mirror()),
  };
}
