/**
 * Fakes shared by the co-op campaign page tests.
 */
import type {
  CampaignSyncFrameHandler,
  ICampaignSyncTransport,
  ICampaignSyncWebSocket,
  IConnectStoredCampaignSyncOptions,
} from '@/lib/campaign/coop/campaignSyncTransport';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

type HostAnswer = IServerMessage | readonly IServerMessage[] | null;

/** The live host's ack of `intentId`, which only its sender gets. */
export const intentAck = (
  matchId: string,
  intentId: unknown,
): IServerMessage => ({
  kind: 'IntentAck',
  matchId,
  ts: '2026-11-08T00:00:00.000Z',
  intentId: String(intentId),
});

/**
 * A host-role transport for `matchId` that records each host intent and
 * answers it with `answer(intent)` on its frame listeners; `null` leaves the
 * intent unanswered. `drop` loses the connection the way the real one does,
 * `frame` delivers a message and `listening` counts what listens beside the one
 * listener the registry keeps on every transport it is given.
 */
export function createFakeHostTransport(
  matchId: string,
  answer: (intent: Record<string, unknown>) => HostAnswer,
): {
  transport: ICampaignSyncTransport;
  sent: Record<string, unknown>[];
  drop: () => void;
  end: () => void;
  frame: (message: IServerMessage) => void;
  listening: () => number;
} {
  const listeners = new Set<CampaignSyncFrameHandler>();
  const errors = new Set<(error: unknown) => void>();
  const closes = new Set<() => void>();
  const frame = (message: IServerMessage): void =>
    [...listeners].forEach((listener) => listener(message));
  const sent: Record<string, unknown>[] = [];
  const transport: ICampaignSyncTransport = {
    matchId,
    playerId: 'pid_host',
    role: 'host',
    sendProposal: jest.fn(),
    sendDecision: jest.fn(),
    sendHostIntent: (intent) => {
      sent.push(intent as unknown as Record<string, unknown>);
      const reply = answer(intent as unknown as Record<string, unknown>);
      if (reply === null) return;
      Promise.resolve().then(() => [reply].flat().forEach(frame));
    },
    sendParticipation: jest.fn(),
    onFrame: (handler) => {
      listeners.add(handler);
      return () => listeners.delete(handler);
    },
    onError: (handler) => {
      errors.add(handler);
      return () => errors.delete(handler);
    },
    onClose: (handler) => {
      closes.add(handler);
      return () => closes.delete(handler);
    },
    close: jest.fn(),
    lastSeq: () => 0,
  };
  return {
    transport,
    sent,
    drop: () =>
      [...errors].forEach((handler) =>
        handler(new Error('Campaign connection lost; reconnecting')),
      ),
    end: () => [...closes].forEach((handler) => handler()),
    frame,
    listening: () => listeners.size + errors.size + closes.size - 1,
  };
}

/** The real sync transport module, its stored connect given an open socket. */
export function openSocketTransportModule() {
  const actual = jest.requireActual(
    '@/lib/campaign/coop/campaignSyncTransport',
  );
  return {
    ...actual,
    connectStoredCampaignSyncTransport: (
      options: IConnectStoredCampaignSyncOptions,
    ) =>
      actual.connectStoredCampaignSyncTransport({
        ...options,
        socketFactory: (): ICampaignSyncWebSocket => ({
          readyState: 1,
          onopen: null,
          onmessage: null,
          onerror: null,
          onclose: null,
          send: () => undefined,
          close: () => undefined,
        }),
      }),
  };
}

/** The real co-op runtime module, with no session to open or proposals. */
export function idleCoopRuntimeModule() {
  return {
    ...jest.requireActual('@/lib/campaign/coop/coopRuntimeSession'),
    openCoopRuntimeSession: jest.fn().mockResolvedValue(null),
    subscribeCoopPendingProposals: jest.fn(() => () => undefined),
  };
}
