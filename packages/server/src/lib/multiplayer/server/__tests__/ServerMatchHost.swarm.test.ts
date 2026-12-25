import { EventEmitter } from 'node:events';

/**
 * A swarm attack in a hosted match: the orders go through the server's intent
 * handling, and both players' mirrors follow the squad or platoon onto the
 * 'Mech, its damage and its letting go.
 */
import type { IGameIntent } from '@/types/gameplay/GameSessionInterfaces';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { rulesFingerprint } from '@/constants/appVersion';
import { adapted, pilot } from '@/engine/__tests__/catalogBattle';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { physicalOptionsByTarget } from '@/lib/battle-session/planning/physicalAttackOptions';
import {
  declareMovementIntent,
  declarePhysicalIntent,
  endPhaseIntent,
  passActivationIntent,
  toServerIntent,
} from '@/lib/multiplayer/gameIntentMap';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { Facing, GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { swarmHostId } from '@/utils/gameplay/battlearmor/swarm';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSession';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import type { IMatchSocket } from '../ServerMatchSocketTypes';

import { bindMultiplayerSocketConnection } from '../bindMultiplayerSocketConnection';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';
import { headOf, quotingHead } from './viewerHead.test-helpers';

const HOST = 'pid_host';
const GUEST = 'pid_guest';
const MATCH = 'mp-swarm';

/** Keeps what the server sends one player, and passes on what he sends. */
class WireSocket extends EventEmitter implements IMatchSocket {
  readonly sent: IServerMessage[] = [];
  readyState = 1;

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
        matchId: MATCH,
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

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const ELEMENTALS = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';

it.each([
  ['squad', ELEMENTALS, ATLAS],
  ['platoon', 'infantry/clan-foot-point-anti-mech-flamer', ATLAS],
  // The same orders against a tank, which then shakes the squad off instead.
  ['squad', ELEMENTALS, 'vehicles/Manticore Heavy Tank'],
])(
  "carries a %s's swarm from %s onto %s to both players",
  async (kind, source, hostSource) => {
    const vehicle = hostSource !== ATLAS;
    const store = new InMemoryMatchStore({ quiet: true });
    const now = new Date().toISOString();
    const players = { 'alpha-1': HOST, 'bravo-1': GUEST } as const;
    await store.createMatch({
      matchId: MATCH,
      hostPlayerId: HOST,
      playerIds: [HOST, GUEST],
      sideAssignments: [
        { playerId: HOST, side: 'player' },
        { playerId: GUEST, side: 'opponent' },
      ],
      status: 'active',
      createdAt: now,
      updatedAt: now,
      config: {
        mapRadius: 8,
        turnLimit: 20,
        fogOfWar: false,
        optionalRules: [],
      },
      layout: '1v1',
      seats: defaultSeats('1v1').map((seat) => ({
        ...seat,
        occupant: {
          playerId: players[seat.slotId as keyof typeof players],
          displayName: seat.slotId,
        },
        ready: true,
      })),
    });
    const host = ServerMatchHost.create(MATCH, store, {
      mapRadius: 8,
      turnLimit: 20,
      random: new SeededRandom(42),
      diceSeed: 42,
      // Lobby matches play alternating turns (matchUnitBootstrap.ts).
      sequencedTurns: true,
      grid: createMinimalGrid(8),
      playerUnits: [adapted(source, GameSide.Player, 'squad')],
      opponentUnits: [adapted(hostSource, GameSide.Opponent, 'atlas')],
      // A piloting skill of 0 needs a 2, so the squad cannot miss.
      gameUnits: [
        { ...pilot('squad', GameSide.Player), piloting: 0 },
        pilot('atlas', GameSide.Opponent),
      ],
    });
    await flush();
    const sockets = new Map<string, WireSocket>();
    for (const playerId of [HOST, GUEST]) {
      const socket = new WireSocket();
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

    // Each order comes a second after the last, inside the server's rate limit.
    let clock = Date.now();
    jest.spyOn(Date, 'now').mockImplementation(() => clock);
    let sent = 0;
    const send = async (
      playerId: string,
      intent: IGameIntent,
    ): Promise<void> => {
      const wire = toServerIntent(intent);
      if (!wire) throw new Error(`No wire form of ${intent.type}`);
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
      sockets.forEach((socket) => socket.ack());
      await flush();
    };
    const advanceTo = async (target: GamePhase): Promise<void> => {
      for (let step = 0; phase() !== target; step += 1) {
        if (step > 20) throw new Error(`Stuck in ${phase()} before ${target}`);
        // A unit whose turn it is stands still, or passes its fire or melee.
        const active = getActivePhaseUnitId(session());
        if (active) {
          const owner = active === 'atlas' ? GUEST : HOST;
          const { position } = session().currentState.units[active];
          await send(
            owner,
            phase() === GamePhase.Movement
              ? declareMovementIntent(owner, {
                  unitId: active,
                  to: position,
                  facing: Facing.South,
                  movementType: 'stationary',
                })
              : passActivationIntent(owner, active),
          );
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
    const order = async (attackType: 'swarm' | 'stop-swarm'): Promise<void> => {
      // The Atlas passes if the turns give it the first order.
      if (getActivePhaseUnitId(session()) === 'atlas') {
        await send(GUEST, passActivationIntent(GUEST, 'atlas'));
      }
      await send(
        HOST,
        declarePhysicalIntent(HOST, {
          attackerId: 'squad',
          targetId: 'atlas',
          attackType,
        }),
      );
    };
    /** The squad and the Atlas close on the named rows, or stand still. */
    const move = async (squadR: number, atlasR: number): Promise<void> => {
      await advanceTo(GamePhase.Movement);
      const orders = {
        atlas: [GUEST, atlasR, Facing.South, 'walk'],
        squad: [HOST, squadR, Facing.North, 'jump'],
      } as const;
      for (let step = 0; phase() === GamePhase.Movement; step += 1) {
        const unitId = getActivePhaseUnitId(session());
        if (step > 1 || (unitId !== 'atlas' && unitId !== 'squad')) break;
        const [playerId, r, facing, movementType] = orders[unitId];
        const { position } = session().currentState.units[unitId];
        await send(
          playerId,
          declareMovementIntent(playerId, {
            unitId,
            to: { q: position.q, r },
            facing,
            // One hex is a walk; a jump would open the early melee window.
            movementType:
              position.r === r
                ? 'stationary'
                : Math.abs(position.r - r) === 1
                  ? 'walk'
                  : movementType,
          }),
        );
      }
      await advanceTo(GamePhase.WeaponAttack);
    };
    const mirrors = () =>
      [...sockets.values()].map((socket) => socket.mirror());
    const expectLink = (squad?: string, hostId?: string): void => {
      for (const mirror of mirrors()) {
        const { units } = mirror.currentState;
        expect(units.atlas.swarmedByUnitId).toBe(squad);
        const combat = units.squad.combatState;
        expect(combat?.kind).toBe(kind);
        expect(swarmHostId(units.squad)).toBe(hostId);
        expect(units.atlas.armor).toEqual(
          session().currentState.units.atlas.armor,
        );
      }
    };

    // They deploy ten hexes apart and close until both stand in one hex. The
    // platoon is too slow for that, so the Atlas walks to it.
    if (kind === 'squad') {
      await move(2, -2);
      await move(-1, -2);
      await move(-2, -2);
    } else {
      for (let turn = 0; turn < 10; turn += 1) {
        const { squad, atlas } = session().currentState.units;
        const gap = squad.position.r - atlas.position.r;
        if (gap === 0) break;
        // Next to each other, the platoon steps into the Atlas's hex.
        if (gap === 1) await move(atlas.position.r, atlas.position.r);
        else {
          const step = Math.min(2, gap - 1);
          await move(squad.position.r, atlas.position.r + step);
        }
      }
    }
    await advanceTo(GamePhase.WeaponAttack);
    expect(session().currentState.units.squad.position).toEqual(
      session().currentState.units.atlas.position,
    );
    // The hosted screen offers what this returns for its mirror.
    const [screen] = mirrors();
    expect(
      physicalOptionsByTarget(
        screen,
        new Map(),
        'squad',
        createMinimalGrid(8),
      ).atlas.find(({ attackType }) => attackType === 'swarm')?.toHit.allowed,
    ).toBe(true);
    /** The tank's driver orders the shake-off where it stands. */
    const shakeOff = async (): Promise<void> => {
      await advanceTo(GamePhase.Movement);
      const active = getActivePhaseUnitId(session());
      if (active !== 'atlas') {
        // The squad, if it still moves on its own, stands still first.
        const { position } = session().currentState.units.squad;
        await send(
          HOST,
          declareMovementIntent(HOST, {
            unitId: 'squad',
            to: position,
            facing: Facing.North,
            movementType: 'stationary',
          }),
        );
      }
      expect(getActivePhaseUnitId(session())).toBe('atlas');
      const { position, facing } = session().currentState.units.atlas;
      await send(
        GUEST,
        declareMovementIntent(GUEST, {
          unitId: 'atlas',
          to: position,
          facing,
          movementType: 'run',
          shakeOffSwarm: true,
        }),
      );
    };
    const declaredShakeOffs = () =>
      session().events.filter(
        ({ type, payload }) =>
          type === GameEventType.MovementDeclared && 'shakeOffSwarm' in payload,
      );
    if (vehicle) {
      // Nothing is on the tank yet, so the order is refused.
      await shakeOff();
      expect(declaredShakeOffs()).toHaveLength(0);
      expect(
        session().events.some(
          ({ type }) => type === GameEventType.MovementInvalid,
        ),
      ).toBe(true);
      await advanceTo(GamePhase.WeaponAttack);
    }
    await order('swarm');
    await advanceTo(GamePhase.Heat);
    expectLink('squad', 'atlas');

    await advanceTo(GamePhase.PhysicalAttack);
    expect(
      session().events.some(({ type }) => type === GameEventType.SwarmDamage),
    ).toBe(true);
    expectLink('squad', 'atlas');
    if (vehicle) {
      // A swarm hit that stuns the crew keeps them from flanking for a turn.
      // The driver tries until the squad is off.
      const held = () => session().currentState.units.atlas.swarmedByUnitId;
      for (let turn = 0; turn < 8 && held(); turn += 1) {
        if (turn > 0) await advanceTo(GamePhase.WeaponAttack);
        await shakeOff();
      }
      expect(declaredShakeOffs().length).toBeGreaterThan(0);
      const rolled = session().events.find(
        ({ type, actorId }) =>
          type === GameEventType.PSRResolved && actorId === 'atlas',
      );
      expect(rolled).toBeDefined();
      // The squad thrown off has no turn in this phase, for either player.
      expect(
        session().currentState.units.atlas.swarmedByUnitId,
      ).toBeUndefined();
      expect(phase()).toBe(GamePhase.Movement);
      expect(getActivePhaseUnitId(session())).toBeNull();
      expect(mirrors().map(getActivePhaseUnitId)).toEqual([null, null]);
      for (const mirror of mirrors()) {
        expect(mirror.currentState.units.atlas.swarmedByUnitId).toBe(
          session().currentState.units.atlas.swarmedByUnitId,
        );
      }
      await host.closeMatch();
      return;
    }
    await advanceTo(GamePhase.WeaponAttack);
    await order('stop-swarm');
    await advanceTo(GamePhase.Heat);
    for (const { currentState } of mirrors()) {
      expect(currentState.units.atlas.swarmedByUnitId).toBeUndefined();
      expect(currentState.units.squad.combatState).not.toHaveProperty(
        'state.swarmingUnitId',
      );
    }

    await host.closeMatch();
  },
);
