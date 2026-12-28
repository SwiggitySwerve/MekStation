import { act, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { ISoloBattleBoardProps } from '@/components/gameplay/soloBattle/SoloBattleBoard';
import type { ISoloBattleReviewProps } from '@/components/gameplay/soloReview/SoloBattleReview';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { GameStatus } from '@/types/gameplay';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import { SoloOperationsScreen } from '../SoloOperationsScreen';

jest.mock('@/components/gameplay/soloBattle/SoloBattleBoard', () => ({
  SoloBattleBoard: ({
    onAction,
    busy,
    campaignControls,
    notice,
  }: ISoloBattleBoardProps) => (
    <>
      <button
        disabled={busy}
        onClick={() => onAction({ kind: 'AdvancePhase' })}
      >
        Propose action
      </button>
      {notice}
      {campaignControls}
    </>
  ),
}));
jest.mock('@/components/gameplay/soloReview/SoloBattleReview', () => ({
  SoloBattleReview: ({
    onApply,
    receipt,
    report,
    onReturn,
  }: ISoloBattleReviewProps) => (
    <div>
      <p>{report.log.length} visible events</p>
      {receipt ? (
        <p>Payment recorded</p>
      ) : (
        <button onClick={onApply}>Apply Battle Result</button>
      )}
      <button onClick={onReturn}>Return to Campaign</button>
    </div>
  ),
}));
const campaignId = 'green',
  matchId = 'match-one';
const rules = reviewHouseRules({
  baseId: 'mekstation',
  baseVersion: 1,
  revision: 1,
  overrides: {},
});
const head = { kind: 'snapshot', version: 2 } as const;
const receipt = {
  campaignId,
  matchId,
  result: 'victory',
  payment: 1700,
  salvageValue: 4000,
  repairTickets: 3,
  appliedAt: '2026-01-05T00:00:00.000Z',
  pilotIds: ['jay'],
  unitIds: ['one'],
} as const;
function desk(): ISoloOperationDesk {
  return {
    campaignId,
    name: 'Green Company',
    currentDate: '3025-02-01',
    balance: 25000,
    head,
    rules,
    operation: null,
    offers: [
      {
        id: 'offer',
        name: 'Intercept',
        system: 'Terra',
        employer: 'Allies',
        target: 'Raiders',
        victory: 1700,
        defeat: 0,
        draw: 0,
        salvagePercent: 20,
      },
    ],
    units: [
      {
        unit: {
          unitId: 'one',
          pilotId: 'jay',
          unitName: 'Atlas',
          chassisVariant: 'Atlas',
          readiness: 'Ready',
        },
        readiness: 'Ready',
        status: 'eligible',
        reasons: [],
        repairTicketCount: 0,
        blockingRepairTicketCount: 0,
      },
    ],
    pilots: [
      {
        pilotName: 'Jay',
        pilotId: 'jay',
        status: CampaignPilotStatus.Active,
        wounds: 0,
        xp: 3,
        campaignMissions: 1,
        assignedUnitId: 'one',
      } as ISoloOperationDesk['pilots'][number],
    ],
    forces: [{ id: 'alpha', name: 'Alpha lance', unitIds: ['one'] }],
    missions: [
      {
        id: 'm0',
        campaignId,
        name: 'First contact',
        result: 'victory',
        missionNumber: 1,
        deployedUnitIds: ['one'],
        gameSessionId: matchId,
      },
    ],
    receipts: [{ ...receipt, pilotIds: ['jay'], unitIds: ['one'] }],
    salvage: {},
    transactions: [],
    repairs: [],
  };
}
const battle = (completed = false) => ({
  expectedEvents: 7,
  playerAdapted: [],
  activeUnitId: null,
  session: {
    id: matchId,
    config: { campaignId, houseRules: rules.recorded },
    events: [{ id: 'opening' }, { id: 'end' }],
    currentState: {
      status: completed ? GameStatus.Completed : GameStatus.Active,
    },
  },
  ...(completed ? { report: { matchId }, openingState: { turn: 1 } } : {}),
});
const respond = (data: unknown, status = 200) => ({
  ok: status === 200,
  json: async () => data,
  status,
});
const request = jest.fn();
const initialFetch = globalThis.fetch;
beforeEach(() => {
  globalThis.fetch = request.mockReset();
});
afterEach(() => {
  globalThis.fetch = initialFetch;
});
const button = (name: string) => screen.getByRole('button', { name });
const command = (index: number) =>
  JSON.parse(request.mock.calls[index][1].body);
it.each(['playing', 'ended', null] as const)(
  'keeps %s history reachable when the saved future rules are unsupported',
  async (kind) => {
    const onOpen = jest.fn();
    const user = userEvent.setup();
    const operation = kind && { kind, matchId, turn: 2, name: 'Intercept' };
    request.mockResolvedValueOnce(
      respond({ desk: { ...desk(), rules: null, offers: [], operation } }),
    );
    render(<SoloOperationsScreen campaignId={campaignId} onOpen={onOpen} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /cannot read the saved rules for future battles/i,
    );
    expect(
      screen.queryByRole('button', { name: 'Edit Battle Rules' }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Review Deployment' }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: 'Assign Pilot' })).toBeNull();
    expect(
      screen.getByRole('region', { name: 'Mission History' }),
    ).toHaveTextContent('First contact');
    if (kind) {
      await user.click(
        button(kind === 'playing' ? 'Resume Battle' : 'Review Battle'),
      );
      expect(onOpen).toHaveBeenCalledWith(matchId);
    }
  },
);
it('opens the campaign roster and history, proposes a subset, then launches the exact reviewed request with no second request for the opening', async () => {
  const user = userEvent.setup();
  const current = desk();
  const onOpen = jest.fn();
  const review = {
    campaignId,
    launchId: 'abc',
    expected: head,
    selection: { rosterUnitIds: ['one'], forceId: 'alpha' },
    rulesDigest: rules.digest,
    rosterDigest: 'roster',
    scenarioDigest: 'scenario',
  };
  const operation = {
    kind: 'review',
    request: review,
    settings: {
      terrain: 'clear',
      radius: 5,
      turnLimit: 10,
      rosterUnitIds: ['one'],
      forceId: 'alpha',
    },
    offer: current.offers[0],
    opponents: ['locust-lct-1v'],
  };
  request
    .mockResolvedValueOnce(respond({ desk: current }))
    .mockResolvedValueOnce(respond({ desk: { ...current, operation } }))
    .mockResolvedValueOnce(respond({ battle: battle() }));
  const page = render(
    <SoloOperationsScreen campaignId={campaignId} onOpen={onOpen} />,
  );
  expect(
    await screen.findByRole('heading', { name: current.name }),
  ).toBeVisible();
  expect(
    screen.getByRole('region', { name: 'Roster and Readiness' }),
  ).toHaveTextContent('Jay');
  expect(screen.getByTestId('campaign-balance')).toHaveTextContent(
    '25,000 C-bills',
  );
  expect(
    screen.getByRole('region', { name: 'Mission History' }),
  ).toHaveTextContent('First contact');
  await user.click(button('Review Deployment'));
  expect(command(1)).toMatchObject({
    kind: 'Prepare',
    input: {
      expected: head,
      commandId: expect.any(String),
      rosterUnitIds: ['one'],
      offerId: 'offer',
      forceId: 'alpha',
    },
  });
  await user.click(
    await screen.findByRole('button', { name: 'Launch Battle' }),
  );
  expect(command(2)).toEqual({ kind: 'Launch', request: review });
  expect(onOpen).toHaveBeenCalledWith(matchId);
  page.rerender(
    <SoloOperationsScreen
      campaignId={campaignId}
      matchId={matchId}
      onOpen={onOpen}
    />,
  );
  expect(
    await screen.findByRole('button', { name: 'Propose action' }),
  ).toBeEnabled();
  expect(request).toHaveBeenCalledTimes(3);
  expect(
    screen.getByRole('region', { name: 'Rules Frozen for This Battle' }),
  ).toHaveTextContent('Using defaults');
  expect(
    screen.getByRole('heading', {
      name: 'Rules Frozen for This Battle',
      level: 2,
    }),
  ).toBeVisible();
});
it('cancels an unpublished choice, then keeps a stale proposal separate while the saved rules refresh and require a new review', async () => {
  const user = userEvent.setup();
  const current = desk();
  const saved = reviewHouseRules({
    ...rules.selection,
    revision: 2,
    overrides: { hullDownCover: 'stack' },
  });
  const changed = reviewHouseRules({
    ...rules.selection,
    revision: 3,
    overrides: { rangedPenaltyPerWound: 0 },
  });
  const currentHead = { ...head, version: 3 };
  request
    .mockResolvedValueOnce(respond({ desk: current }))
    .mockResolvedValueOnce(
      respond(
        {
          error: 'Review the saved and proposed battle rules.',
          code: 'RULES_CONFLICT',
        },
        409,
      ),
    )
    .mockResolvedValueOnce(
      respond({ desk: { ...current, head: currentHead, rules: saved } }),
    )
    .mockResolvedValueOnce(
      respond({
        desk: { ...current, head: { ...head, version: 4 }, rules: changed },
      }),
    );
  render(<SoloOperationsScreen campaignId={campaignId} onOpen={jest.fn()} />);
  await user.click(
    await screen.findByRole('button', { name: 'Edit Battle Rules' }),
  );
  await user.click(screen.getByRole('radio', { name: '0' }));
  await user.click(button('Cancel Rule Changes'));
  expect(request).toHaveBeenCalledTimes(1);
  await user.click(button('Edit Battle Rules'));
  expect(screen.getByRole('radio', { name: '+1 (default)' })).toBeChecked();
  await user.click(screen.getByRole('radio', { name: '0' }));
  await user.click(button('Review Rule Changes'));
  await user.click(button('Save Battle Rules'));
  expect(command(1)).toMatchObject({
    kind: 'SetHouseRules',
    expected: head,
    selection: { overrides: { rangedPenaltyPerWound: 0 } },
  });
  expect(command(1).selection).not.toHaveProperty('revision');
  const fresh = await screen.findByRole('region', {
    name: 'Saved Rules for Future Battles',
  });
  await waitFor(() =>
    expect(fresh).toHaveTextContent('Hull-down in partial cover'),
  );
  expect(screen.getByRole('radio', { name: '0' })).toBeChecked();
  expect(
    screen.queryByRole('button', { name: 'Save Battle Rules' }),
  ).toBeNull();
  expect(request).toHaveBeenCalledTimes(3);
  await user.click(button('Review Rule Changes'));
  await user.click(button('Save Battle Rules'));
  expect(command(3).expected).toEqual(currentHead);
  expect(command(3).commandId).not.toEqual(command(1).commandId);
  expect(
    await screen.findByRole('button', { name: 'Edit Battle Rules' }),
  ).toBeVisible();
  expect(
    within(
      screen.getByRole('region', { name: 'Saved Rules for Future Battles' }),
    ).getByRole('list', { name: 'Changed Rules' }),
  ).toHaveTextContent('Ranged penalty');
});
it('seats a reserve from the desk using only roster ids and the saved head', async () => {
  const user = userEvent.setup();
  const original = desk();
  const reserve = {
    ...original.pilots[0],
    pilotName: 'Robin',
    pilotId: 'reserve',
    assignedUnitId: undefined,
  };
  const updated = desk();
  const unit = updated.units[0];
  request
    .mockResolvedValueOnce(
      respond({ desk: { ...original, pilots: [...original.pilots, reserve] } }),
    )
    .mockResolvedValueOnce(
      respond({
        desk: {
          ...updated,
          units: [{ ...unit, unit: { ...unit.unit, pilotId: 'reserve' } }],
          pilots: [
            { ...updated.pilots[0], assignedUnitId: undefined },
            { ...reserve, assignedUnitId: 'one' },
          ],
        },
      }),
    );
  render(<SoloOperationsScreen campaignId={campaignId} onOpen={jest.fn()} />);
  const form = within(
    await screen.findByRole('region', { name: 'Pilot Assignment' }),
  );
  await user.selectOptions(form.getByRole('combobox', { name: 'Unit' }), 'one');
  await user.selectOptions(
    form.getByRole('combobox', { name: 'Available Pilot' }),
    'reserve',
  );
  await user.click(button('Assign Pilot'));
  expect(command(1)).toEqual({
    kind: 'AssignPilot',
    expected: head,
    unitId: 'one',
    pilotId: 'reserve',
  });
  await waitFor(() =>
    expect(form.getByRole('option', { name: /Jay/ })).toHaveValue('jay'),
  );
  expect(form.getByRole('button', { name: 'Assign Pilot' })).toBeDisabled();
});
it('refreshes a stale pilot proposal without resubmitting it against a changed roster', async () => {
  const user = userEvent.setup();
  const current = desk();
  const reserve = {
    ...current.pilots[0],
    pilotName: 'Robin',
    pilotId: 'reserve',
    assignedUnitId: undefined,
  };
  request
    .mockResolvedValueOnce(
      respond({ desk: { ...current, pilots: [...current.pilots, reserve] } }),
    )
    .mockResolvedValueOnce(
      respond(
        {
          error: 'Campaign changed. Refresh readiness.',
          code: 'CAMPAIGN_CHANGED',
        },
        409,
      ),
    )
    .mockResolvedValueOnce(
      respond({
        desk: { ...current, head: { ...head, version: 3 }, balance: 23456 },
      }),
    );
  render(<SoloOperationsScreen campaignId={campaignId} onOpen={jest.fn()} />);
  const form = within(
    await screen.findByRole('region', { name: 'Pilot Assignment' }),
  );
  await user.selectOptions(form.getByRole('combobox', { name: 'Unit' }), 'one');
  await user.selectOptions(
    form.getByRole('combobox', { name: 'Available Pilot' }),
    'reserve',
  );
  await user.click(button('Assign Pilot'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Campaign changed',
  );
  await waitFor(() => expect(request).toHaveBeenCalledTimes(3));
  expect(request.mock.calls[2][1].method).toBe('GET');
  expect(screen.getByTestId('campaign-balance')).toHaveTextContent(
    '23,456 C-bills',
  );
  // The reloaded desk has no free pilot: the reason stands, no control does.
  expect(
    screen.getByText('No pilot is free to take a unit.'),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Assign Pilot' }),
  ).not.toBeInTheDocument();
});
it('uses the authoritative event count, preserves the completed result after a lost reply and retries only its id', async () => {
  const user = userEvent.setup();
  const onOpen = jest.fn();
  request
    .mockResolvedValueOnce(respond({ battle: battle() }))
    .mockResolvedValueOnce(respond({ battle: battle(true) }))
    .mockRejectedValueOnce(new Error('fetch failed'))
    .mockResolvedValueOnce(respond({ receipt }));
  render(
    <SoloOperationsScreen
      campaignId={campaignId}
      matchId={matchId}
      onOpen={onOpen}
    />,
  );
  await user.click(
    await screen.findByRole('button', { name: 'Propose action' }),
  );
  expect(command(1)).toEqual({
    kind: 'Action',
    matchId,
    expectedEvents: 7,
    action: { kind: 'AdvancePhase' },
  });
  expect(await screen.findByText('2 visible events')).toBeVisible();
  await user.click(button('Apply Battle Result'));
  expect(await screen.findByRole('alert')).toHaveTextContent(/retry|reload/i);
  await user.click(button('Apply Battle Result'));
  expect(command(2)).toEqual({ kind: 'Apply', matchId });
  expect(command(3)).toEqual(command(2));
  expect(await screen.findByText('Payment recorded')).toBeVisible();
  expect(
    screen.queryByRole('button', { name: 'Apply Battle Result' }),
  ).toBeNull();
  await user.click(button('Return to Campaign'));
  expect(onOpen).toHaveBeenCalledWith();
});
it('discards a delayed load when the player leaves the battle and only opens replays with a verified receipt', async () => {
  const user = userEvent.setup();
  const onOpen = jest.fn();
  let finish = () => {};
  request
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(respond({ battle: battle() }));
        }),
    )
    .mockResolvedValueOnce(respond({ desk: desk() }));
  const page = render(
    <SoloOperationsScreen
      campaignId={campaignId}
      matchId={matchId}
      onOpen={onOpen}
    />,
  );
  page.rerender(
    <SoloOperationsScreen campaignId={campaignId} onOpen={onOpen} />,
  );
  await act(async () => finish());
  expect(
    await screen.findByRole('heading', { name: 'Green Company' }),
  ).toBeVisible();
  expect(screen.queryByText('Propose action')).toBeNull();
  await user.click(button('Replay First contact'));
  expect(onOpen).toHaveBeenCalledWith(matchId);
});
const reviewOperation = (launchId: string) => ({
  kind: 'review',
  request: {
    campaignId,
    launchId,
    expected: head,
    selection: { rosterUnitIds: ['one'], forceId: 'alpha' },
    rulesDigest: rules.digest,
    rosterDigest: 'roster',
    scenarioDigest: 'scenario',
  },
  settings: {
    terrain: 'clear',
    radius: 5,
    turnLimit: 10,
    rosterUnitIds: ['one'],
    forceId: 'alpha',
  },
  offer: desk().offers[0],
  opponents: ['locust-lct-1v'],
});
it('retries a deployment review whose reply was lost with the same review id, and mints a new id once the inputs change', async () => {
  const user = userEvent.setup();
  request
    .mockResolvedValueOnce(respond({ desk: desk() }))
    .mockRejectedValueOnce(new Error('fetch failed'))
    .mockRejectedValueOnce(new Error('fetch failed'));
  render(<SoloOperationsScreen campaignId={campaignId} onOpen={jest.fn()} />);
  await user.click(
    await screen.findByRole('button', { name: 'Review Deployment' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(/retry|reload/i);
  await user.click(button('Review Deployment'));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(3));
  expect(command(1).kind).toBe('Prepare');
  expect(command(2)).toEqual(command(1));
  request.mockRejectedValueOnce(new Error('fetch failed'));
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Terrain' }),
    'urban',
  );
  await waitFor(() => expect(button('Review Deployment')).toBeEnabled());
  await user.click(button('Review Deployment'));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(4));
  expect(command(3).input.terrain).toBe('urban');
  expect(command(3).input.commandId).not.toEqual(command(1).input.commandId);
});
it.each([
  ['the review reply was lost but the cancel was saved', 'prepare'],
  ['the review was saved but the cancel reply was lost', 'cancel'],
] as const)(
  'mints a new review id for the same inputs after %s',
  async (_case, lost) => {
    const user = userEvent.setup();
    const reviewed = async () =>
      respond({
        desk: {
          ...desk(),
          operation: reviewOperation(command(1).input.commandId),
        },
      });
    const failure = () => Promise.reject(new Error('fetch failed'));
    request
      .mockResolvedValueOnce(respond({ desk: desk() }))
      .mockImplementationOnce(lost === 'prepare' ? failure : reviewed)
      .mockImplementationOnce(lost === 'prepare' ? reviewed : failure)
      .mockResolvedValueOnce(respond({ desk: desk() }))
      .mockResolvedValueOnce(respond({ desk: desk() }));
    render(<SoloOperationsScreen campaignId={campaignId} onOpen={jest.fn()} />);
    await user.click(
      await screen.findByRole('button', { name: 'Review Deployment' }),
    );
    if (lost === 'prepare') {
      await user.click(
        await screen.findByRole('button', { name: 'Reload Saved State' }),
      );
      await user.click(
        await screen.findByRole('button', { name: 'Cancel Deployment' }),
      );
    } else {
      await user.click(
        await screen.findByRole('button', { name: 'Cancel Deployment' }),
      );
      await user.click(
        await screen.findByRole('button', { name: 'Reload Saved State' }),
      );
    }
    const cancel = command(lost === 'prepare' ? 3 : 2);
    expect(cancel).toEqual({
      kind: 'Cancel',
      launchId: command(1).input.commandId,
    });
    await user.click(
      await screen.findByRole('button', { name: 'Review Deployment' }),
    );
    await waitFor(() => expect(request).toHaveBeenCalledTimes(5));
    expect(command(4)).toMatchObject({
      kind: 'Prepare',
      input: { ...command(1).input, commandId: expect.any(String) },
    });
    expect(command(4).input.commandId).not.toEqual(command(1).input.commandId);
  },
);
const pendingRefusal = () =>
  respond(
    {
      code: 'CAMPAIGN_CHANGED',
      error: 'Finish the pending deployment or apply its result first.',
    },
    409,
  );
const earlierReviewNotice =
  /saved from your earlier request.*cancel it before changing units/i;
it.each([
  ['the earlier lost review was saved', 'earlier', true],
  ['a review this screen never sent was saved', 'elsewhere', false],
] as const)(
  'after a changed proposal is refused, says whether %s',
  async (_case, saved, notice) => {
    const user = userEvent.setup();
    request
      .mockResolvedValueOnce(respond({ desk: desk() }))
      .mockRejectedValueOnce(new Error('fetch failed'))
      .mockResolvedValueOnce(pendingRefusal())
      .mockImplementationOnce(async () =>
        respond({
          desk: {
            ...desk(),
            operation: reviewOperation(
              saved === 'earlier' ? command(1).input.commandId : 'other-tab',
            ),
          },
        }),
      );
    render(<SoloOperationsScreen campaignId={campaignId} onOpen={jest.fn()} />);
    await user.click(
      await screen.findByRole('button', { name: 'Review Deployment' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(/retry|reload/i);
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Terrain' }),
      'urban',
    );
    await user.click(button('Review Deployment'));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(4));
    expect(command(2).input.commandId).not.toEqual(command(1).input.commandId);
    expect(
      await screen.findByRole('button', { name: 'Cancel Deployment' }),
    ).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(/pending deployment/i);
    if (notice)
      expect(
        screen.getByText(earlierReviewNotice).closest('[role]'),
      ).toHaveAttribute('role', 'status');
    else expect(screen.queryByText(earlierReviewNotice)).toBeNull();
  },
);
it('does not call a review earlier once its own reply confirmed it', async () => {
  const user = userEvent.setup();
  request
    .mockResolvedValueOnce(respond({ desk: desk() }))
    .mockImplementationOnce(async () =>
      respond({
        desk: {
          ...desk(),
          operation: reviewOperation(command(1).input.commandId),
        },
      }),
    );
  render(<SoloOperationsScreen campaignId={campaignId} onOpen={jest.fn()} />);
  await user.click(
    await screen.findByRole('button', { name: 'Review Deployment' }),
  );
  expect(
    await screen.findByRole('button', { name: 'Cancel Deployment' }),
  ).toBeVisible();
  expect(screen.queryByText(earlierReviewNotice)).toBeNull();
});
