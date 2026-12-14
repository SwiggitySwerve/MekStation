/**
 * The shared battle-rules panel and its client against the real Next
 * battle-rules route, a disposable campaign host and real GM and guest
 * session tokens. Only the network hop is replaced, so a lost request or a
 * lost reply can be staged; every body crosses as JSON text both ways.
 *
 * @spec openspec/specs/coop-campaign-sync/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-presets/spec.md
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMocks } from 'node-mocks-http';
import assert from 'node:assert/strict';

import type { SharedRulesView } from '@/types/campaign/SharedBattleRules';
import type { SetHouseRules } from '@/types/campaign/SoloCampaign';

import {
  clearCoopCampaignToken,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { openRouteFixture } from '@/lib/multiplayer/server/__tests__/coopMissionCreate.harness';
import handler from '@/pages/api/campaigns/[id]/battle-rules';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';

import { postBattleRules } from '../sharedBattleRulesClient';
import { SharedBattleRulesPanelConnected } from '../SharedBattleRulesPanelConnected';

type Fixture = Awaited<ReturnType<typeof openRouteFixture>>;
type Identity = Fixture['host'];
type Loss = 'request' | 'reply';

let fixture: Fixture;
let sent: Record<string, unknown>[];
/** Loses the next SetHouseRules before or after the route sees it. */
let loseNextSave: Loss | undefined;

const REVIEW = { kind: 'ReviewHouseRules' } as const;
const UNREACHABLE = /could not reach the campaign server/i;
const STALE = /rules changed while you were reviewing/i;

/** Sends client requests to the real route; catalog reads keep the harness. */
function wireRoute(): void {
  const fetchMock = jest.mocked(globalThis.fetch);
  const catalog = fetchMock.getMockImplementation();
  assert.ok(catalog);
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://127.0.0.1:3639');
    const route = /^\/api\/campaigns\/([^/]+)\/battle-rules$/.exec(
      url.pathname,
    );
    if (!route) return catalog(input, init);
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    const loss = body.kind === 'SetHouseRules' ? loseNextSave : undefined;
    if (loss) loseNextSave = undefined;
    sent.push(body);
    if (loss === 'request') throw new TypeError('Failed to fetch');
    // The client sends a plain header record.
    const headers = init?.headers as Record<string, string>;
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: 'POST',
      query: {
        id: decodeURIComponent(route[1]),
        sessionId: url.searchParams.get('sessionId') ?? '',
      },
      headers: {
        host: '127.0.0.1:3639',
        'content-type': headers['Content-Type'],
        authorization: headers.Authorization,
      },
    });
    req.body = body;
    await handler(req, res);
    if (loss === 'reply') throw new TypeError('Failed to fetch');
    const text = String(res._getData());
    return {
      ok: res.statusCode >= 200 && res.statusCode < 300,
      status: res.statusCode,
      json: async () => JSON.parse(text) as unknown,
    } as Response;
  });
}

beforeEach(async () => {
  fixture = await openRouteFixture({ pendingRules: true });
  sent = [];
  loseNextSave = undefined;
  wireRoute();
});

afterEach(async () => {
  clearCoopCampaignToken(fixture.entry.matchId);
  await fixture.close();
  jest.restoreAllMocks();
});

const target = (identity: Identity, sessionId = fixture.entry.matchId) => ({
  campaignId: fixture.entry.campaignId,
  sessionId,
  wireToken: identity.wireToken,
});

async function read(identity: Identity): Promise<SharedRulesView> {
  const result = await postBattleRules(target(identity), REVIEW);
  assert.ok(result.ok, JSON.stringify(result));
  return result.view;
}

function version(): number {
  const record = readCampaign(fixture.entry.campaignId);
  assert.ok(record.kind === 'ok');
  return record.record.version;
}

const saves = () => sent.filter((body) => body.kind === 'SetHouseRules');
const button = (name: string) => screen.getByRole('button', { name });
const noButton = (name: string | RegExp) =>
  expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();

function mountAs(identity: Identity) {
  storeCoopCampaignToken({
    matchId: fixture.entry.matchId,
    playerId: identity.playerId,
    wireToken: identity.wireToken,
    displayName: identity === fixture.host ? 'Host' : 'Guest',
  });
  return render(
    <SharedBattleRulesPanelConnected
      campaignId={fixture.entry.campaignId}
      sessionId={fixture.entry.matchId}
    />,
  );
}

/** Waits until the reads after a failed save have answered. */
async function settleReads(count: number): Promise<void> {
  await waitFor(() => expect(sent).toHaveLength(count));
  await act(async () => {
    for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();
  });
}

describe('SharedBattleRulesPanel through the battle-rules route', () => {
  it('retries a confirmation whose request was lost with the same command id, then shows the guest the saved rules without edit controls', async () => {
    const before = version();
    loseNextSave = 'request';
    const gm = mountAs(fixture.host);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Confirm proposed rules' }),
    );
    await userEvent.click(button('Confirm battle rules'));
    expect(await screen.findByRole('alert')).toHaveTextContent(UNREACHABLE);
    await settleReads(3);
    expect(sent.map((body) => body.kind)).toEqual([
      'ReviewHouseRules',
      'SetHouseRules',
      'ReviewHouseRules',
    ]);
    expect(version()).toBe(before);
    expect(screen.queryByText(STALE)).not.toBeInTheDocument();

    await userEvent.click(button('Confirm battle rules'));
    expect(
      await screen.findByText('Battle rules confirmed for future battles.'),
    ).toBeInTheDocument();
    const [lost, retried] = saves();
    expect(retried).toEqual(lost);
    expect(lost).toMatchObject({
      expected: { kind: 'head', ...fixture.request.coopCampaign.expectedHead },
      selection: { baseId: 'mekstation', baseVersion: 1, overrides: {} },
    });
    expect(version()).toBe(before + 1);
    expect(
      screen.getByRole('region', { name: 'Saved rules for future battles' }),
    ).toBeInTheDocument();
    gm.unmount();

    mountAs(fixture.guest);
    expect(
      await screen.findByRole('region', {
        name: 'Saved rules for future battles',
      }),
    ).toHaveTextContent('Using defaults');
    expect(button('I have reviewed these rules')).toBeEnabled();
    noButton('Edit battle rules');
    noButton(/confirm/i);
  });

  it('after a reply lost behind a committed save, shows the saved rules and deduplicates a replay of the held command', async () => {
    const before = version();
    loseNextSave = 'reply';
    mountAs(fixture.host);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Confirm proposed rules' }),
    );
    await userEvent.click(button('Confirm battle rules'));
    expect(await screen.findByRole('alert')).toHaveTextContent(UNREACHABLE);
    expect(
      await screen.findByRole('region', {
        name: 'Saved rules for future battles',
      }),
    ).toBeInTheDocument();
    noButton('Confirm battle rules');
    expect(screen.queryByText(STALE)).not.toBeInTheDocument();
    expect(version()).toBe(before + 1);

    const [held] = saves() as SetHouseRules[];
    const replay = await postBattleRules(target(fixture.host), held);
    assert.ok(replay.ok, JSON.stringify(replay));
    expect(replay.view.status).toBe('active');
    expect(version()).toBe(before + 1);

    const fresh = await postBattleRules(target(fixture.host), {
      ...held,
      commandId: 'another-command',
    });
    expect(fresh).toEqual({
      ok: false,
      error:
        'Cannot confirm these rules. Refresh the campaign and review the saved choices.',
    });
    expect(version()).toBe(before + 1);
  });

  it('keeps the GM draft and review private and refuses a guest save', async () => {
    const before = version();
    const gm = mountAs(fixture.host);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Edit proposed rules' }),
    );
    await userEvent.click(
      within(
        screen.getByRole('radiogroup', {
          name: 'Ranged penalty per pilot wound',
        }),
      ).getByRole('radio', { name: '0' }),
    );
    await userEvent.click(button('Review rule changes'));
    expect(
      screen.getByRole('heading', { name: 'Changes from the proposed rules' }),
    ).toBeInTheDocument();
    expect(sent.map((body) => body.kind)).toEqual(['ReviewHouseRules']);
    gm.unmount();

    mountAs(fixture.guest);
    expect(
      await screen.findByRole('region', {
        name: 'Proposed rules for future battles',
      }),
    ).toHaveTextContent('Using defaults');
    expect(
      screen.getByText(/waiting for the GM to confirm/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /edit|confirm|review rule/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('battle-rules-editor')).not.toBeInTheDocument();

    const guestView = await read(fixture.guest);
    expect(guestView.editHead).toBeNull();
    expect(guestView.selection.overrides).toEqual({});
    const gmHead = (await read(fixture.host)).editHead;
    assert.ok(gmHead);
    const refused = await postBattleRules(target(fixture.guest), {
      kind: 'SetHouseRules',
      commandId: 'guest-edit',
      expected: gmHead,
      selection: {
        baseId: 'mekstation',
        baseVersion: 1,
        overrides: { rangedPenaltyPerWound: 0 },
      },
    });
    expect(refused.ok).toBe(false);
    expect(version()).toBe(before);
  });

  it('marks an open review stale when a save elsewhere moves the head, then saves against the fresh head', async () => {
    const first = await read(fixture.host);
    assert.ok(first.editHead);
    const saved = await postBattleRules(target(fixture.host), {
      kind: 'SetHouseRules',
      commandId: 'setup',
      expected: first.editHead,
      selection: { baseId: 'mekstation', baseVersion: 1, overrides: {} },
    });
    assert.ok(saved.ok && saved.view.editHead);

    mountAs(fixture.host);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Edit battle rules' }),
    );
    const cover = screen.getByRole('radiogroup', {
      name: 'Hull-down in partial cover',
    });
    await userEvent.click(within(cover).getByRole('radio', { name: 'Stack' }));
    await userEvent.click(button('Review rule changes'));
    expect(button('Save battle rules')).toBeEnabled();

    const elsewhere = await postBattleRules(target(fixture.host), {
      kind: 'SetHouseRules',
      commandId: 'elsewhere',
      expected: saved.view.editHead,
      selection: {
        baseId: 'mekstation',
        baseVersion: 1,
        overrides: { rangedPenaltyPerWound: 0 },
      },
    });
    assert.ok(elsewhere.ok && elsewhere.view.editHead);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(await screen.findByText(STALE)).toBeInTheDocument();
    noButton('Save battle rules');
    expect(within(cover).getByRole('radio', { name: 'Stack' })).toBeChecked();

    await userEvent.click(button('Review rule changes'));
    await userEvent.click(button('Save battle rules'));
    expect(
      await screen.findByText('Battle rules saved for future battles.'),
    ).toBeInTheDocument();
    const last = saves().at(-1);
    expect(last).toMatchObject({ expected: elsewhere.view.editHead });
    expect((await read(fixture.guest)).selection.overrides).toEqual({
      hullDownCover: 'stack',
    });
  });

  it('refuses malformed, forged, wrong-session and unauthenticated requests without a write', async () => {
    const before = version();
    const { editHead } = await read(fixture.host);
    assert.ok(editHead);
    const save = (overrides: unknown) =>
      ({
        kind: 'SetHouseRules',
        commandId: 'malformed',
        expected: editHead,
        selection: { baseId: 'mekstation', baseVersion: 1, overrides },
      }) as SetHouseRules;
    const invalid = { ok: false, error: 'Invalid battle rules request.' };

    expect(
      await postBattleRules(
        target(fixture.host),
        save({ rangedPenaltyPerWound: 2 }),
      ),
    ).toEqual(invalid);
    expect(
      await postBattleRules(target(fixture.host), {
        ...save({}),
        values: {},
      } as SetHouseRules),
    ).toEqual(invalid);
    expect(
      await postBattleRules(target(fixture.host, 'another-session'), save({})),
    ).toMatchObject({ ok: false });
    expect(
      await postBattleRules(
        { ...target(fixture.host), wireToken: 'not-a-token' },
        save({}),
      ),
    ).toEqual({ ok: false, error: 'Sign in to the campaign again.' });
    expect(version()).toBe(before);

    mountAs(fixture.host);
    expect(
      await screen.findByRole('region', {
        name: 'Proposed rules for future battles',
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
