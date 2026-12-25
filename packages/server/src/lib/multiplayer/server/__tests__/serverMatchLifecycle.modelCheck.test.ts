import type { IServerMatchHostReconnectContext } from '@/lib/multiplayer/server/ServerMatchHostReconnectLifecycle';

import { PendingPeerTracker } from '@/lib/multiplayer/server/reconnection/PendingPeerTracker';
import { ServerMatchBroadcaster } from '@/lib/multiplayer/server/ServerMatchBroadcaster';
import {
  buildPauseSnapshot,
  handleGraceTimeout,
  maybeResume,
} from '@/lib/multiplayer/server/ServerMatchHostReconnectLifecycle';
import { ServerMatchSocketLifecycle } from '@/lib/multiplayer/server/ServerMatchSocketLifecycle';
import {
  formatModelCheckFailure,
  verifyStateMachine,
} from '@/test-utils/stateMachineModelChecker';

import type { IMatchSocket } from '../ServerMatchSocketTypes';

interface ISocketEntryModel {
  readonly s1: 'none' | 'p1' | 'p2';
  readonly s2: 'none' | 'p1' | 'p2';
}

type SocketAction =
  | 'attach(s1,p1)'
  | 'attach(s1,p2)'
  | 'attach(s2,p1)'
  | 'attach(s2,p2)'
  | 'detach(s1)'
  | 'detach(s2)'
  | 'inbound(s1)'
  | 'inbound(s2)';

const SOCKET_ACTIONS: readonly SocketAction[] = [
  'attach(s1,p1)',
  'attach(s1,p2)',
  'attach(s2,p1)',
  'attach(s2,p2)',
  'detach(s1)',
  'detach(s2)',
  'inbound(s1)',
  'inbound(s2)',
];

function makeFakeSocket(): IMatchSocket {
  return {
    send: () => undefined,
    close: () => undefined,
    readyState: 1,
  };
}

function replaySocketAction(
  from: ISocketEntryModel,
  action: SocketAction,
): {
  readonly next: ISocketEntryModel;
  readonly dropped: readonly string[];
  readonly count: number;
  readonly hasP1: boolean;
  readonly hasP2: boolean;
} {
  const dropped: string[] = [];
  const broadcaster = new ServerMatchBroadcaster();
  const lifecycle = new ServerMatchSocketLifecycle({
    matchId: 'match-bfs',
    broadcaster,
    onLastSocketDropped: (pid) => dropped.push(pid),
  });
  const s1 = makeFakeSocket();
  const s2 = makeFakeSocket();

  if (from.s1 !== 'none') lifecycle.attach(s1, from.s1);
  if (from.s2 !== 'none') lifecycle.attach(s2, from.s2);
  // Clear any drops from setup (setup never drops, defensive).
  dropped.length = 0;

  switch (action) {
    case 'attach(s1,p1)':
      lifecycle.attach(s1, 'p1');
      break;
    case 'attach(s1,p2)':
      lifecycle.attach(s1, 'p2');
      break;
    case 'attach(s2,p1)':
      lifecycle.attach(s2, 'p1');
      break;
    case 'attach(s2,p2)':
      lifecycle.attach(s2, 'p2');
      break;
    case 'detach(s1)':
      lifecycle.detach(s1);
      break;
    case 'detach(s2)':
      lifecycle.detach(s2);
      break;
    case 'inbound(s1)':
      lifecycle.noteInbound(s1);
      break;
    case 'inbound(s2)':
      lifecycle.noteInbound(s2);
      break;
  }

  const attached = lifecycle.attachedSockets();
  const nextS1: ISocketEntryModel['s1'] =
    (attached.find((e) => e.socket === s1)?.playerId as
      | 'p1'
      | 'p2'
      | undefined) ?? 'none';
  const nextS2: ISocketEntryModel['s2'] =
    (attached.find((e) => e.socket === s2)?.playerId as
      | 'p1'
      | 'p2'
      | undefined) ?? 'none';

  const result = {
    next: { s1: nextS1, s2: nextS2 },
    dropped: [...dropped],
    count: lifecycle.count(),
    hasP1: lifecycle.hasPlayer('p1'),
    hasP2: lifecycle.hasPlayer('p2'),
  };

  // Clean up heartbeat intervals created during the step.
  lifecycle.detach(s1);
  lifecycle.detach(s2);
  return result;
}

describe('ServerMatchSocketLifecycle & ReconnectLifecycle exhaustive BFS model check', () => {
  it('proves socket-count consistency and exact onLastSocketDropped firing on every fall-to-zero edge', () => {
    interface IAnnotatedSocketState extends ISocketEntryModel {
      readonly lastDropped: readonly string[];
      readonly countMatches: boolean;
      readonly hasPlayerMatches: boolean;
    }

    const result = verifyStateMachine<IAnnotatedSocketState, SocketAction>({
      initialState: {
        s1: 'none',
        s2: 'none',
        lastDropped: [],
        countMatches: true,
        hasPlayerMatches: true,
      },
      actions: SOCKET_ACTIONS,
      step: (from, action) => {
        const res = replaySocketAction(from, action);
        const expectedCount =
          (res.next.s1 !== 'none' ? 1 : 0) + (res.next.s2 !== 'none' ? 1 : 0);
        const expectedHasP1 = res.next.s1 === 'p1' || res.next.s2 === 'p1';
        const expectedHasP2 = res.next.s1 === 'p2' || res.next.s2 === 'p2';
        return {
          s1: res.next.s1,
          s2: res.next.s2,
          lastDropped: res.dropped,
          countMatches: res.count === expectedCount,
          hasPlayerMatches:
            res.hasP1 === expectedHasP1 && res.hasP2 === expectedHasP2,
        };
      },
      stateKey: (s) => `${s.s1}|${s.s2}`,
      invariants: [
        {
          name: 'socket-count-matches-attached',
          check: (s) => s.countMatches,
        },
        {
          name: 'hasPlayer-matches-attached',
          check: (s) => s.hasPlayerMatches,
        },
      ],
      transitionInvariants: [
        {
          name: 'fall-to-zero-fires-onLastSocketDropped-exactly-once',
          check: (from, _action, to) => {
            for (const pid of ['p1', 'p2'] as const) {
              const hadBefore = from.s1 === pid || from.s2 === pid;
              const hasAfter = to.s1 === pid || to.s2 === pid;
              const expectedDrop = hadBefore && !hasAfter;
              const firedCount = to.lastDropped.filter((d) => d === pid).length;
              if (expectedDrop && firedCount !== 1) return false;
              if (!expectedDrop && firedCount !== 0) return false;
            }
            return true;
          },
          describeFailure: (from, action, to) =>
            `after ${action} from (${from.s1},${from.s2}) to (${to.s1},${to.s2}), dropped=${JSON.stringify(to.lastDropped)}`,
        },
      ],
      checkDeadlocks: true,
    });

    if (!result.proved) {
      throw new Error(formatModelCheckFailure(result, (a) => a));
    }
    expect(result.proved).toBe(true);
    expect(result.statesExplored).toBe(9);
  });

  it('proves closed-match terminal absorption and pause-cause precedence in ReconnectLifecycle', () => {
    interface IReconnectState {
      readonly closed: boolean;
      readonly isPaused: boolean;
      readonly pendingP1: boolean;
      readonly gmAbsent: boolean;
      readonly opponentFaulted: boolean;
      readonly broadcastCountOnLastStep: number;
    }

    type ReconnectAction =
      | 'mark-p1-pending'
      | 'clear-p1-pending'
      | 'toggle-gm-absent'
      | 'toggle-opponent-fault'
      | 'maybe-resume'
      | 'grace-timeout-p1'
      | 'close-match';

    const RECONNECT_ACTIONS: readonly ReconnectAction[] = [
      'mark-p1-pending',
      'clear-p1-pending',
      'toggle-gm-absent',
      'toggle-opponent-fault',
      'maybe-resume',
      'grace-timeout-p1',
      'close-match',
    ];

    const result = verifyStateMachine<IReconnectState, ReconnectAction>({
      initialState: {
        closed: false,
        isPaused: false,
        pendingP1: false,
        gmAbsent: false,
        opponentFaulted: false,
        broadcastCountOnLastStep: 0,
      },
      actions: RECONNECT_ACTIONS,
      step: (from, action) => {
        const tracker = new PendingPeerTracker(
          60_000,
          () => ({}) as NodeJS.Timeout,
          () => undefined,
        );
        if (from.pendingP1) {
          tracker.markPending('p1', 'alpha-1', () => undefined);
        }
        let closed = from.closed;
        let isPaused = from.isPaused;
        let gmAbsent = from.gmAbsent;
        let opponentFaulted = from.opponentFaulted;
        let broadcasts = 0;

        const pauseSnapshot = () =>
          buildPauseSnapshot({
            matchId: 'm1',
            pending: tracker.getAllPending(),
            gmAbsent,
            opponentFaulted,
          });

        switch (action) {
          case 'mark-p1-pending':
            if (closed) return null;
            tracker.markPending('p1', 'alpha-1', () => undefined);
            isPaused = true;
            break;
          case 'clear-p1-pending':
            tracker.clearPending('p1');
            break;
          case 'toggle-gm-absent':
            if (closed) return null;
            gmAbsent = !gmAbsent;
            break;
          case 'toggle-opponent-fault':
            if (closed) return null;
            opponentFaulted = !opponentFaulted;
            break;
          case 'maybe-resume':
            if (closed) return null;
            maybeResume({
              matchId: 'm1',
              isPaused,
              pendingPeers: tracker,
              setPaused: (p) => {
                isPaused = p;
              },
              broadcast: () => {
                broadcasts += 1;
              },
              pauseSnapshot,
            });
            break;
          case 'grace-timeout-p1': {
            const ctx: IServerMatchHostReconnectContext = {
              matchId: 'm1',
              store: {
                getMatchMeta: async () => {
                  throw new Error('offline');
                },
                appendEvent: async () => undefined,
              } as unknown as IServerMatchHostReconnectContext['store'],
              session: {
                concede: () => undefined,
                abortMatch: () => undefined,
              } as unknown as IServerMatchHostReconnectContext['session'],
              pendingPeers: tracker,
              closed,
              isPaused,
              setPaused: (p) => {
                isPaused = p;
              },
              broadcast: () => {
                broadcasts += 1;
              },
              broadcastEvent: async () => undefined,
              closeMatch: async () => {
                closed = true;
              },
              tryPublishOutcome: () => undefined,
              pauseSnapshot,
              commitConcession: async () => null,
              isConnected: () => false,
              queueTimeout: (run) => void run(),
              installFreshCapture: () => undefined,
              drainNewEvents: () => [],
              stampRollsOnNewEvents: (e) => e,
            };
            handleGraceTimeout(ctx, {
              playerId: 'p1',
              slotId: 'alpha-1',
              expiresAt: Date.now(),
            });
            break;
          }
          case 'close-match':
            closed = true;
            isPaused = false;
            tracker.clearAll();
            break;
        }

        const next: IReconnectState = {
          closed,
          isPaused,
          pendingP1: tracker.isPending('p1'),
          gmAbsent,
          opponentFaulted,
          broadcastCountOnLastStep: broadcasts,
        };
        tracker.clearAll();
        return next;
      },
      stateKey: (s) =>
        `${Number(s.closed)}|${Number(s.isPaused)}|${Number(s.pendingP1)}|${Number(s.gmAbsent)}|${Number(s.opponentFaulted)}`,
      invariants: [
        {
          name: 'pause-snapshot-precedence-exact',
          check: (s) => {
            const snap = buildPauseSnapshot({
              matchId: 'm1',
              pending: s.pendingP1
                ? [{ playerId: 'p1', slotId: 'alpha-1', expiresAt: 1000 }]
                : [],
              gmAbsent: s.gmAbsent,
              opponentFaulted: s.opponentFaulted,
            });
            if (s.opponentFaulted) return snap?.reason === 'opponent-fault';
            if (s.gmAbsent) return snap?.reason === 'gm-absent';
            if (s.pendingP1) return snap?.reason === 'peer-pending';
            return snap === null;
          },
        },
      ],
      transitionInvariants: [
        {
          name: 'closed-match-never-broadcasts-or-reopens',
          check: (from, _action, to) =>
            !from.closed || (to.closed && to.broadcastCountOnLastStep === 0),
          describeFailure: (_from, action, to) =>
            `${action} on closed match broadcast ${to.broadcastCountOnLastStep} message(s)`,
        },
      ],
    });

    if (!result.proved) {
      throw new Error(formatModelCheckFailure(result, (a) => a));
    }
    expect(result.proved).toBe(true);
    expect(result.statesExplored).toBeGreaterThan(10);
  });
});
