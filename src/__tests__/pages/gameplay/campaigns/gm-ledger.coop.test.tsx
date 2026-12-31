/**
 * The GM ledger page's approve callback on a co-op host (roadmap unit U92).
 *
 * The page renders the real intervention control plane; the page shell is
 * mocked to hand it one campaign and a store whose updateCampaign is a spy.
 * The co-op host transport is a fake registered in the real transport
 * registry: it records every host intent and answers the way the live host
 * does (a FundsChanged event of the campaign and an ack of the intent, or an
 * Error frame carrying the intent's id).
 *
 * - (R4) a funds approval on a co-op host sends ApplyGmIntervention with the
 *   correction's signed C-bill delta and public summary instead of writing
 *   the local store, and re-reads the saved record once the host commits.
 * - (R3) two approvals of one correction carry two distinct
 *   intervention ids (and intent ids).
 * - (solo) a solo campaign keeps its local path and sends nothing.
 * - (refusal) a refusal from the host is shown and nothing is written.
 * - (guest route) a guest whose balance took the FundsChanged sees no row for
 *   the correction on its player ledger route (reading for
 *   FN-u92-guest-ledger-route-reads-unmirrored-data).
 *
 * Lives under src/__tests__/pages/ so Next does not treat the spec as a route.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  fundsChangedAnswer,
  previewCorrection,
  withCharge,
} from '@/components/campaign/gm/__tests__/gmLedger.test-support';
import { applyAuthoritativeStateToGuestCampaign } from '@/lib/campaign/coop/campaignMirrorProjection';
import {
  _resetCampaignSyncTransportsForTest,
  registerCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { rememberHostedCoopMatch } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import GmLedgerPage from '@/pages/gameplay/campaigns/[id]/gm-ledger';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import {
  createFakeHostTransport,
  intentAck,
} from './coopCampaign.test-support';

const CAMPAIGN_ID = 'campaign-u92-ledger';
const MATCH_ID = 'match-u92-ledger';
const SUMMARY = 'Funds corrected by +2,500 C-bills.';

const mockUpdateCampaign = jest.fn((_updates: unknown) => true);
const mockToast = jest.fn();
let mockCampaign: ICampaign;

jest.mock('@/components/shared/Toast', () => ({
  toast: (config: unknown) => mockToast(config),
}));

jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => ({
  useCampaignPageShell: () => ({
    campaign: mockCampaign,
    breadcrumbs: [],
    isClient: true,
    isLoadingCampaign: false,
    store: { getState: () => ({ updateCampaign: mockUpdateCampaign }) },
  }),
  renderPendingCampaignPage: () => null,
  getLoadedCampaign: () => mockCampaign,
  CampaignPageFrameFromShell: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

/** A campaign of 380,000 C-bills, co-op host of MATCH_ID unless `solo`. */
function campaignOf(mode: 'host' | 'guest' | 'solo'): ICampaign {
  const base = {
    ...withCharge(
      createCampaign('U92 Ledger Co.', 'mercenary', {
        startingFunds: 380_000,
      }),
    ),
    id: CAMPAIGN_ID,
    currentDate: new Date('3025-01-01T00:00:00.000Z'),
  };
  return mode === 'solo'
    ? base
    : { ...base, coopSession: { mode, roomCode: 'ABC234', matchId: MATCH_ID } };
}

/** A host transport for MATCH_ID and the intents it is sent. */
const fakeHostTransport = (
  answer: Parameters<typeof createFakeHostTransport>[1],
) => createFakeHostTransport(MATCH_ID, answer);

const fundsChanged = (intent: Record<string, unknown>): IServerMessage =>
  fundsChangedAnswer(intent, { campaignId: CAMPAIGN_ID, matchId: MATCH_ID });

const answerFunds = (intent: Record<string, unknown>): IServerMessage[] => [
  fundsChanged(intent),
  intentAck(MATCH_ID, intent.intentId),
];

/** Generates the charge reversal preview and approves it. */
async function approveReversal(): Promise<void> {
  previewCorrection();
  await act(async () => {
    fireEvent.click(screen.getByTestId('gm-ledger-approve-btn'));
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
}

/** What updateCampaign was handed: the newest effect id and the balance. */
function localWrites(): unknown[] {
  return mockUpdateCampaign.mock.calls.map(([updates]) => {
    const u = updates as {
      gmInterventionEvents?: readonly { interventionId?: string }[];
      finances?: { balance?: { amount?: number } };
    };
    const events = u.gmInterventionEvents ?? [];
    return {
      newestInterventionId: events[events.length - 1]?.interventionId ?? null,
      balance: u.finances?.balance?.amount ?? null,
    };
  });
}

const measurements: Record<string, unknown> = {};

describe('GM ledger page approve on a co-op host (U92)', () => {
  let refreshSpy: jest.Mock;
  let markDirtySpy: jest.Mock;

  beforeEach(() => {
    mockUpdateCampaign.mockClear();
    mockToast.mockClear();
    useCampaignRosterStore.getState().reset();
    // This browser hosts the session, as one that started it does.
    rememberHostedCoopMatch(MATCH_ID, 'pid_host');
    refreshSpy = jest.fn(async () => true);
    markDirtySpy = jest.fn();
    useCampaignPersistenceStore.setState({
      refreshAfterCommittedCommand: refreshSpy,
      markDirty: markDirtySpy,
    } as never);
  });

  afterEach(() => {
    _resetCampaignSyncTransportsForTest();
  });

  afterAll(() => {
    // Rows record what they read when U35E_ROWS_DIR names a directory.
    const dir = process.env.U35E_ROWS_DIR;
    if (dir) {
      writeFileSync(
        path.join(dir, 'u92-gm-ledger-page.json'),
        JSON.stringify(measurements, null, 2),
      );
    }
  });

  it.each(['solo', 'host'] as const)(
    'blocks stale %s approval before local apply or host dispatch',
    async (mode) => {
      mockCampaign = campaignOf(mode);
      const { transport, sent } = fakeHostTransport(answerFunds);
      registerCampaignSyncTransport(transport);
      const { rerender } = render(<GmLedgerPage />);
      previewCorrection();
      mockCampaign = { ...mockCampaign, updatedAt: '2026-11-08T12:00:00.000Z' };
      rerender(<GmLedgerPage />);
      await act(async () => {
        fireEvent.click(screen.getByTestId('gm-ledger-approve-btn'));
      });
      expect(
        screen.getByTestId('gm-ledger-approval-status').textContent,
      ).toContain('Approval blocked.');
      expect(sent).toEqual([]);
      expect(mockUpdateCampaign).not.toHaveBeenCalled();
      expect(refreshSpy).not.toHaveBeenCalled();
      expect(markDirtySpy).not.toHaveBeenCalled();
    },
  );

  it('(R4) a co-op funds approval sends ApplyGmIntervention and does not write the local store', async () => {
    mockCampaign = campaignOf('host');
    const { transport, sent } = fakeHostTransport(answerFunds);
    registerCampaignSyncTransport(transport);

    render(<GmLedgerPage />);
    await approveReversal();

    measurements.R4 = {
      sent,
      localWrites: localWrites(),
      refreshCalls: refreshSpy.mock.calls,
      toasts: mockToast.mock.calls,
    };
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      kind: 'ApplyGmIntervention',
      campaignId: CAMPAIGN_ID,
      payload: { summary: SUMMARY, deltaCBills: 2500 },
    });
    expect(Object.keys(sent[0]?.payload as object).sort()).toEqual([
      'deltaCBills',
      'interventionId',
      'summary',
    ]);
    expect(mockUpdateCampaign).not.toHaveBeenCalled();
    expect(markDirtySpy).not.toHaveBeenCalled();
    expect(refreshSpy).toHaveBeenCalledWith({
      kind: 'committed',
      state: { campaignId: CAMPAIGN_ID },
    });
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('(R3) two approvals of one correction carry two distinct intervention ids', async () => {
    mockCampaign = campaignOf('host');
    const { transport, sent } = fakeHostTransport(answerFunds);
    registerCampaignSyncTransport(transport);

    render(<GmLedgerPage />);
    await approveReversal();
    await approveReversal();

    const payloads = sent.map(
      (intent) => intent.payload as { interventionId: string },
    );
    measurements.R3 = {
      sentInterventionIds: payloads.map((p) => p.interventionId),
      sentIntentIds: sent.map((intent) => intent.intentId),
      localWrites: localWrites(),
    };
    expect(payloads).toHaveLength(2);
    expect(payloads[0]?.interventionId).not.toBe(payloads[1]?.interventionId);
    expect(sent[0]?.intentId).not.toBe(sent[1]?.intentId);
  });

  it('(solo) a solo campaign keeps its local path and sends nothing', async () => {
    mockCampaign = campaignOf('solo');
    const { transport, sent } = fakeHostTransport(answerFunds);
    registerCampaignSyncTransport(transport);

    render(<GmLedgerPage />);
    await approveReversal();

    measurements.solo = { sent, localWrites: localWrites() };
    expect(sent).toEqual([]);
    expect(localWrites()).toEqual([
      {
        // Each approval has its own intervention id: the canned id plus a suffix (U97).
        newestInterventionId: expect.stringMatching(
          /^gm-ledger-funds-reversal-/,
        ),
        balance: 382_500,
      },
    ]);
    expect(markDirtySpy).toHaveBeenCalledTimes(1);
  });

  it('(refusal) a refusal from the host is shown and nothing is written', async () => {
    mockCampaign = campaignOf('host');
    const { transport, sent } = fakeHostTransport(
      (intent) =>
        ({
          kind: 'Error',
          matchId: MATCH_ID,
          ts: '2026-09-26T00:00:00.000Z',
          code: 'INVALID_INTENT',
          reason: 'insufficient-funds',
          intentId: intent.intentId,
        }) as unknown as IServerMessage,
    );
    registerCampaignSyncTransport(transport);

    render(<GmLedgerPage />);
    await approveReversal();

    measurements.refusal = {
      sent: sent.length,
      toasts: mockToast.mock.calls,
      localWrites: localWrites(),
      refreshCalls: refreshSpy.mock.calls.length,
    };
    expect(sent).toHaveLength(1);
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: 'error',
        message: expect.stringContaining('insufficient-funds'),
      }),
    );
    expect(mockUpdateCampaign).not.toHaveBeenCalled();
    expect(refreshSpy).not.toHaveBeenCalled();
  });

  it('(lost answer) a correction without an answer is not called refused, and approving it again repeats it', async () => {
    mockCampaign = campaignOf('host');
    const host = fakeHostTransport((intent) =>
      host.sent.length === 1 ? null : intentAck(MATCH_ID, intent.intentId),
    );
    registerCampaignSyncTransport(host.transport);
    render(<GmLedgerPage />);
    await approveReversal();
    await act(async () => host.drop());

    expect(document.body.textContent).toContain(
      'this correction may already be applied',
    );
    expect(
      screen.getByTestId('gm-ledger-approval-status').textContent,
    ).not.toContain('Not applied');
    expect(mockToast).not.toHaveBeenCalled();
    expect(refreshSpy).not.toHaveBeenCalled();

    await approveReversal();
    expect(host.sent).toHaveLength(2);
    expect(host.sent[1]).toEqual(host.sent[0]);
    expect(refreshSpy).toHaveBeenCalledTimes(1);

    // Answered, so the next approval is a correction of its own.
    await approveReversal();
    expect(host.sent[2]?.intentId).not.toBe(host.sent[0]?.intentId);
  });

  it('(lost answer) a correction seen in the ledger after the loss is not repeated', async () => {
    mockCampaign = campaignOf('host');
    const host = fakeHostTransport(() => null);
    registerCampaignSyncTransport(host.transport);
    render(<GmLedgerPage />);
    await approveReversal();
    await act(async () => host.drop());
    await act(async () => host.frame(fundsChanged(host.sent[0]!)));
    expect(host.listening()).toBe(0);

    await approveReversal();
    expect(host.sent[1]?.intentId).not.toBe(host.sent[0]?.intentId);
  });

  it("(other command) an equal correction's event does not answer this one", async () => {
    mockCampaign = campaignOf('host');
    const host = fakeHostTransport(fundsChanged);
    registerCampaignSyncTransport(host.transport);
    render(<GmLedgerPage />);
    await approveReversal();
    expect(refreshSpy).not.toHaveBeenCalled();

    await act(async () =>
      host.frame({
        ...intentAck(MATCH_ID, host.sent[0]?.intentId),
        kind: 'Error',
        code: 'INVALID_INTENT',
        reason: 'insufficient-funds',
      } as IServerMessage),
    );
    expect(refreshSpy).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledTimes(1);
  });

  it('(guest route) a guest balance takes the FundsChanged; the player ledger route lists no row for it', () => {
    const guest = campaignOf('guest');
    mockCampaign = applyAuthoritativeStateToGuestCampaign(guest, {
      ...createEmptyCampaignState(CAMPAIGN_ID),
      balance: 382_500,
    });

    render(<GmLedgerPage />);

    const playerLog = screen.getByTestId('gm-ledger-player-log');
    measurements.guestRoute = {
      balance: mockCampaign.finances.balance.amount,
      gmInterventionEvents: mockCampaign.gmInterventionEvents ?? null,
      playerLogText: playerLog.textContent,
      controlPlane: screen.queryByTestId('gm-ledger-control-plane') !== null,
    };
    expect(mockCampaign.finances.balance.amount).toBe(382_500);
    expect(screen.getByTestId('gm-ledger-player-only-view')).toBeTruthy();
    expect(playerLog.textContent).not.toContain(SUMMARY);
  });
});
