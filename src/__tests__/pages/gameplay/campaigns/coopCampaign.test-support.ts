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

/**
 * A host-role transport for `matchId` that records each host intent and
 * answers it with `answer(intent)` on its frame listeners; `null` leaves the
 * intent unanswered.
 */
export function createFakeHostTransport(
  matchId: string,
  answer: (intent: Record<string, unknown>) => IServerMessage | null,
): { transport: ICampaignSyncTransport; sent: Record<string, unknown>[] } {
  const listeners = new Set<CampaignSyncFrameHandler>();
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
      Promise.resolve().then(() => listeners.forEach((l) => l(reply)));
    },
    sendParticipation: jest.fn(),
    onFrame: (handler) => {
      listeners.add(handler);
      return () => listeners.delete(handler);
    },
    onError: () => () => undefined,
    close: jest.fn(),
    lastSeq: () => 0,
  };
  return { transport, sent };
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
