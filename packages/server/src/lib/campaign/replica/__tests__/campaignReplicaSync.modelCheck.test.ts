import type { SQLiteCampaignReplicaStore } from '@/lib/campaign/replica/SQLiteCampaignReplicaStore';

import {
  CampaignReplicaSyncClient,
  type IReplicaSyncSocket,
  type ReplicaSyncStatus,
} from '@/lib/campaign/replica/CampaignReplicaSyncClient';
import {
  deriveCampaignSyncUxPosture,
  type ICampaignSyncUxInput,
} from '@/lib/campaign/replica/campaignSyncUxState';
import {
  formatModelCheckFailure,
  verifyStateMachine,
} from '@/test-utils/stateMachineModelChecker';

class ControllableSocket implements IReplicaSyncSocket {
  public closed = false;
  public readonly sent: string[] = [];
  private readonly listeners = new Map<string, ((data?: unknown) => void)[]>();

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
  }

  on(event: string, listener: (data?: unknown) => void): void {
    const existing = this.listeners.get(event) ?? [];
    existing.push(listener);
    this.listeners.set(event, existing);
  }

  emit(event: string, data?: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) {
      listener(data);
    }
  }
}

type SyncAction =
  | 'connect'
  | 'disconnect'
  | 'open-latest'
  | 'error-latest'
  | 'close-latest'
  | 'open-prev'
  | 'error-prev'
  | 'close-prev';

const SYNC_ACTIONS: readonly SyncAction[] = [
  'connect',
  'disconnect',
  'open-latest',
  'error-latest',
  'close-latest',
  'open-prev',
  'error-prev',
  'close-prev',
];

interface ISyncTraceState {
  readonly trace: readonly SyncAction[];
  readonly status: ReplicaSyncStatus;
  readonly openSocketCount: number;
  readonly closeNotificationsForLatest: number;
  readonly leakedOpenSocket: boolean;
}

function replaySyncTrace(trace: readonly SyncAction[]): ISyncTraceState {
  const sockets: ControllableSocket[] = [];
  const closeCountsPerSocket: number[] = [];
  let activeGeneration = -1;

  const client = new CampaignReplicaSyncClient({
    url: 'ws://source.invalid/socket',
    matchId: 'm1',
    campaignId: 'c1',
    grantId: 'g1',
    playerId: 'p1',
    token: { grantId: 'g1' },
    store: {
      lastCursor: async () => null,
      ingest: async () => ({ kind: 'applied' }),
    } as unknown as SQLiteCampaignReplicaStore,
    socketFactory: () => {
      const sock = new ControllableSocket();
      sockets.push(sock);
      closeCountsPerSocket.push(0);
      activeGeneration = sockets.length - 1;
      return sock;
    },
    nowIso: () => '2026-12-06T00:00:00.000Z',
    onClosed: () => {
      if (activeGeneration >= 0) {
        closeCountsPerSocket[activeGeneration] += 1;
      }
    },
  });

  for (const action of trace) {
    const latest = sockets[sockets.length - 1];
    const prev = sockets[sockets.length - 2];
    switch (action) {
      case 'connect':
        void client.connect();
        break;
      case 'disconnect':
        client.disconnect();
        break;
      case 'open-latest':
        latest?.emit('open');
        break;
      case 'error-latest':
        latest?.emit('error');
        break;
      case 'close-latest':
        latest?.emit('close');
        break;
      case 'open-prev':
        prev?.emit('open');
        break;
      case 'error-prev':
        prev?.emit('error');
        break;
      case 'close-prev':
        prev?.emit('close');
        break;
    }
  }

  const openSocketCount = sockets.filter((s) => !s.closed).length;
  const latestCloseCount =
    closeCountsPerSocket.length > 0
      ? closeCountsPerSocket[closeCountsPerSocket.length - 1]
      : 0;
  const leakedOpenSocket = sockets.slice(0, -1).some((s) => !s.closed);

  return {
    trace,
    status: client.status(),
    openSocketCount,
    closeNotificationsForLatest: latestCloseCount,
    leakedOpenSocket,
  };
}

describe('CampaignReplicaSyncClient & campaignSyncUxState exhaustive BFS model check', () => {
  it('proves single-socket ownership, stale-socket isolation, and at-most-once close notification', () => {
    const result = verifyStateMachine<ISyncTraceState, SyncAction>({
      initialState: replaySyncTrace([]),
      actions: SYNC_ACTIONS,
      step: (from, action) => {
        if (from.trace.length >= 4) return null;
        return replaySyncTrace([...from.trace, action]);
      },
      stateKey: (s) => s.trace.join(','),
      invariants: [
        {
          name: 'no-leaked-previous-socket-on-reconnect',
          check: (s) => !s.leakedOpenSocket,
          describeFailure: (s) =>
            `previous socket left open after trace [${s.trace.join(' -> ')}]`,
        },
        {
          name: 'at-most-one-onClosed-per-connection',
          check: (s) => s.closeNotificationsForLatest <= 1,
          describeFailure: (s) =>
            `onClosed fired ${s.closeNotificationsForLatest} times for one connection`,
        },
        {
          name: 'active-connection-never-has-close-notification',
          check: (s) =>
            s.status === 'disconnected' || s.closeNotificationsForLatest === 0,
          describeFailure: (s) =>
            `status='${s.status}' while closeNotificationsForLatest=${s.closeNotificationsForLatest}`,
        },
        {
          name: 'disconnected-has-no-open-socket',
          check: (s) => s.status !== 'disconnected' || s.openSocketCount === 0,
          describeFailure: (s) =>
            `status='disconnected' with ${s.openSocketCount} open socket(s)`,
        },
        {
          name: 'stale-open-never-reconnects-after-disconnect',
          check: (s) => {
            const lastDisconnect = s.trace.lastIndexOf('disconnect');
            const lastConnect = s.trace.lastIndexOf('connect');
            return lastDisconnect <= lastConnect || s.status === 'disconnected';
          },
          describeFailure: (s) =>
            `status became '${s.status}' after disconnect without a subsequent connect`,
        },
      ],
      maxStates: 10_000,
      maxDepth: 5,
    });

    if (!result.proved) {
      throw new Error(formatModelCheckFailure(result, (a) => a));
    }
    expect(result.proved).toBe(true);
    expect(result.statesExplored).toBeGreaterThan(100);
  });

  it('proves strict severity precedence and commandsEnabled === (state === live) across all UX input combinations', () => {
    const connections: readonly ICampaignSyncUxInput['connection'][] = [
      'connecting',
      'connected',
      'disconnected',
    ];
    const inputs: ICampaignSyncUxInput[] = [];
    for (const connection of connections) {
      for (const refusedReason of [null, 'revoked']) {
        for (const awaitingRebaseline of [false, true]) {
          for (const joinCompleted of [false, true]) {
            for (const [deliveredSequence, appliedSequence] of [
              [0, 0],
              [5, 3],
              [5, 5],
            ] as const) {
              for (const gmAway of [false, true])
                inputs.push({
                  connection,
                  gmAway,
                  refusedReason,
                  awaitingRebaseline,
                  deliveredSequence,
                  appliedSequence,
                  joinCompleted,
                });
            }
          }
        }
      }
    }

    for (const input of inputs) {
      const posture = deriveCampaignSyncUxPosture(input);
      expect(posture.commandsEnabled).toBe(posture.state === 'live');
      if (input.refusedReason !== null) {
        expect(posture.state).toBe('blocked');
      } else if (input.awaitingRebaseline) {
        expect(posture.state).toBe('resyncing');
      } else if (input.connection === 'disconnected') {
        expect(posture.state).toBe('retrying');
      } else if (input.gmAway) {
        expect(posture.state).toBe('paused');
      } else if (input.connection === 'connecting' || !input.joinCompleted) {
        expect(posture.state).toBe('catching-up');
      } else if (input.appliedSequence < input.deliveredSequence) {
        expect(posture.state).toBe('behind');
      } else {
        expect(posture.state).toBe('live');
      }
    }
  });
});
