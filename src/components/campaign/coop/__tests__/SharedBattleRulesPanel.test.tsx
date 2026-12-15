/**
 * Shared battle rules in the co-op lobby. Every member reads the saved or
 * proposed rules through the battle-rules route with its session token;
 * only the GM receives an edit head. Drafts stay local until the GM saves.
 *
 * @spec openspec/specs/coop-campaign-sync/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-presets/spec.md
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { SharedRulesView } from '@/types/campaign/SharedBattleRules';
import type { SetHouseRules, SoloHead } from '@/types/campaign/SoloCampaign';

import {
  clearCoopCampaignToken,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import { SharedBattleRulesPanel } from '../SharedBattleRulesPanel';
import { SharedBattleRulesPanelConnected } from '../SharedBattleRulesPanelConnected';

const CAMPAIGN_ID = 'campaign 7';
const SESSION_ID = 'match/7';
const ROUTE = '/api/campaigns/campaign%207/battle-rules?sessionId=match%2F7';
const OFFER_ID = '6f1c7a52-6a4e-4d43-9b7a-3c1f0e2d9a11';
const V1 = {
  baseId: 'mekstation',
  baseVersion: 1,
  overrides: {},
  revision: 1,
} as const;
const GM_HEAD: SoloHead = { kind: 'snapshot', version: 4 };
/** A value read back off the wire: equal, but a new object. */
const reread = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function view(over: Partial<SharedRulesView> = {}): SharedRulesView {
  return {
    campaignId: CAMPAIGN_ID,
    sessionId: SESSION_ID,
    editHead: null,
    selection: V1,
    status: 'active',
    offerId: OFFER_ID,
    reviewed: false,
    awaitingCount: 3,
    ...over,
  };
}

interface ICall {
  readonly url: string;
  readonly init: RequestInit;
  readonly body: Record<string, unknown>;
}

type Reply = { readonly status: number; readonly body: unknown };

/** Answers each POST from `replies` in order, repeating the last one. */
function installServer(...replies: Reply[]): ICall[] {
  const calls: ICall[] = [];
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        init: init ?? {},
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      const reply = replies[Math.min(calls.length, replies.length) - 1];
      return Promise.resolve({
        ok: reply.status >= 200 && reply.status < 300,
        status: reply.status,
        json: async () => reply.body,
      } as Response);
    });
  return calls;
}

const ok = (body: unknown): Reply => ({ status: 200, body });
const kinds = (calls: readonly ICall[]) => calls.map((call) => call.body.kind);

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();
  });
}

function mount(refreshKey = 0) {
  const utils = render(
    <SharedBattleRulesPanelConnected
      campaignId={CAMPAIGN_ID}
      sessionId={SESSION_ID}
      refreshKey={refreshKey}
    />,
  );
  return {
    ...utils,
    rerenderWith: (key: number) =>
      utils.rerender(
        <SharedBattleRulesPanelConnected
          campaignId={CAMPAIGN_ID}
          sessionId={SESSION_ID}
          refreshKey={key}
        />,
      ),
  };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const noButton = (name: string) =>
  expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();

beforeEach(() => {
  storeCoopCampaignToken({
    matchId: SESSION_ID,
    playerId: 'player-2',
    wireToken: 'wire-secret',
    displayName: 'Player Two',
  });
});

afterEach(() => {
  clearCoopCampaignToken(SESSION_ID);
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('SharedBattleRulesPanelConnected', () => {
  it('renders nothing and asks for nothing without a stored session token', () => {
    clearCoopCampaignToken(SESSION_ID);
    const calls = installServer(ok(view()));
    const { container } = mount();
    expect(container).toBeEmptyDOMElement();
    expect(calls).toHaveLength(0);
  });

  it('reads the rules with the session token and shows the saved summary without edit controls to a member', async () => {
    const calls = installServer(ok(view()));
    mount();
    await settle();

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(ROUTE);
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer wire-secret',
    });
    expect(calls[0].body).toEqual({ kind: 'ReviewHouseRules' });

    const saved = screen.getByRole('region', {
      name: 'Saved rules for future battles',
    });
    expect(saved).toHaveTextContent('Using defaults');
    expect(saved).toHaveTextContent('MekStation v1');
    expect(
      screen.getByText('3 members have not reviewed these rules yet.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/battles already in progress/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Edit battle rules' }),
    ).not.toBeInTheDocument();
  });

  it('acknowledges only when the member confirms, with the offer and the digest of the shown rules', async () => {
    const calls = installServer(
      ok(view()),
      ok(view({ reviewed: true, awaitingCount: 1 })),
    );
    mount();
    await settle();
    expect(kinds(calls)).toEqual(['ReviewHouseRules']);

    await userEvent.click(button('I have reviewed these rules'));
    await settle();

    expect(calls[1].body).toEqual({
      kind: 'AcknowledgeHouseRules',
      offerId: OFFER_ID,
      digest: reviewHouseRules(V1).digest,
    });
    expect(screen.getByText('You reviewed these rules.')).toBeInTheDocument();
    expect(
      screen.getByText('1 member has not reviewed these rules yet.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'I have reviewed these rules' }),
    ).not.toBeInTheDocument();
  });

  it('tells members when everyone has reviewed the rules', async () => {
    installServer(ok(view({ reviewed: true, awaitingCount: 0 })));
    mount();
    await settle();
    expect(
      screen.getByText('Every member has reviewed these rules.'),
    ).toBeInTheDocument();
  });

  it('notices an automatic MekStation v1 pin for an equivalent campaign', async () => {
    installServer(ok(view({ status: 'equivalent' })));
    mount();
    await settle();
    expect(screen.getByRole('note')).toHaveTextContent(
      /matched MekStation v1.*pinned automatically/i,
    );
    expect(
      screen.getByRole('region', { name: 'Saved rules for future battles' }),
    ).toBeInTheDocument();
  });

  it.each(['different', 'unknown'] as const)(
    'shows a member the proposed rules for a %s campaign and offers no acknowledgement until the GM chooses',
    async (status) => {
      installServer(ok(view({ status, offerId: null })));
      mount();
      await settle();

      const prompt = screen.getByRole('region', {
        name:
          status === 'different'
            ? 'Earlier battles used different rules'
            : 'Earlier rules could not be identified',
      });
      expect(prompt).toHaveTextContent(/hull-down.*\+2.*0/i);
      expect(prompt).toHaveTextContent(/leg hits/i);
      // The server never says which rule differed, so these are examples.
      expect(prompt).toHaveTextContent(/possible differences include/i);
      expect(prompt).not.toHaveTextContent(/earlier battles added \+2/i);
      expect(prompt).toHaveTextContent(
        status === 'different'
          ? /can differ in just one of these/i
          : /none of these is confirmed/i,
      );
      expect(prompt).toHaveTextContent(
        /Ranged penalty per pilot wound: 0 or \+1\. MekStation v1 uses \+1\./,
      );
      expect(prompt).toHaveTextContent(
        /Hull-down in partial cover: Replace or Stack\. MekStation v1 uses Replace\./,
      );
      expect(
        screen.queryByRole('button', { name: 'Edit proposed rules' }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('region', {
          name: 'Proposed rules for future battles',
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/waiting for the GM to confirm/i),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'I have reviewed these rules' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Confirm proposed rules' }),
      ).not.toBeInTheDocument();
    },
  );

  it('lets the GM cancel, then confirm unchanged v1 with one stable command id across a failed save', async () => {
    const pending = view({
      status: 'different',
      offerId: null,
      editHead: GM_HEAD,
    });
    const calls = installServer(
      ok(pending),
      { status: 503, body: { error: 'The campaign server is busy.' } },
      ok({ ...pending, editHead: { ...GM_HEAD } }),
      ok(view({ editHead: { kind: 'snapshot', version: 5 } })),
    );
    mount();
    await settle();

    await userEvent.click(button('Confirm proposed rules'));
    await userEvent.click(button('Keep reviewing'));
    expect(kinds(calls)).toEqual(['ReviewHouseRules']);
    expect(
      screen.getByRole('region', {
        name: 'Earlier battles used different rules',
      }),
    ).toBeInTheDocument();

    await userEvent.click(button('Confirm proposed rules'));
    await userEvent.click(button('Confirm battle rules'));
    await settle();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The campaign server is busy.',
    );
    expect(kinds(calls)).toEqual([
      'ReviewHouseRules',
      'SetHouseRules',
      'ReviewHouseRules',
    ]);

    await userEvent.click(button('Confirm battle rules'));
    await settle();
    expect(calls[3].body).toEqual(calls[1].body);
    expect(calls[1].body).toEqual({
      kind: 'SetHouseRules',
      expected: GM_HEAD,
      commandId: expect.any(String),
      selection: { baseId: 'mekstation', baseVersion: 1, overrides: {} },
    });
    expect(
      screen.queryByRole('region', {
        name: 'Earlier battles used different rules',
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Saved rules for future battles' }),
    ).toBeInTheDocument();
  });

  it('keeps the GM draft private, requires a new review after the head moves, and saves the edited selection', async () => {
    const pending = view({
      status: 'unknown',
      offerId: null,
      editHead: GM_HEAD,
    });
    const moved: SoloHead = { kind: 'snapshot', version: 5 };
    const calls = installServer(
      ok(pending),
      ok({ ...pending, editHead: moved }),
      ok(
        view({
          editHead: { kind: 'snapshot', version: 6 },
          selection: {
            ...V1,
            overrides: { rangedPenaltyPerWound: 0 },
            revision: 2,
          },
        }),
      ),
    );
    mount();
    await settle();

    await userEvent.click(button('Edit proposed rules'));
    const wounds = screen.getByRole('radiogroup', {
      name: 'Ranged penalty per pilot wound',
    });
    await userEvent.click(within(wounds).getByRole('radio', { name: '0' }));
    await userEvent.click(button('Review rule changes'));
    expect(
      screen.getByRole('heading', { name: 'Changes from the proposed rules' }),
    ).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await settle();
    expect(kinds(calls)).toEqual(['ReviewHouseRules', 'ReviewHouseRules']);
    expect(
      screen.queryByRole('button', { name: 'Confirm battle rules' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/rules changed while you were reviewing/i),
    ).toBeInTheDocument();
    expect(within(wounds).getByRole('radio', { name: '0' })).toBeChecked();

    await userEvent.click(button('Review rule changes'));
    await userEvent.click(button('Confirm battle rules'));
    await settle();
    expect(calls[2].body).toEqual({
      kind: 'SetHouseRules',
      expected: moved,
      commandId: expect.any(String),
      selection: {
        baseId: 'mekstation',
        baseVersion: 1,
        overrides: { rangedPenaltyPerWound: 0 },
      },
    });
    expect(
      screen.getByText('Battle rules confirmed for future battles.'),
    ).toBeInTheDocument();
    expect(
      within(
        screen.getByRole('region', { name: 'Saved rules for future battles' }),
      ).getByRole('list', { name: 'Changed rules' }),
    ).toHaveTextContent(/\+1.*0/);
  });

  it('drops an open confirmation when the head moves and confirms against the fresh head', async () => {
    const pending = view({
      status: 'different',
      offerId: null,
      editHead: GM_HEAD,
    });
    const moved: SoloHead = { kind: 'snapshot', version: 5 };
    const calls = installServer(
      ok(pending),
      ok({ ...pending, editHead: moved }),
      ok(view({ editHead: { kind: 'snapshot', version: 6 } })),
    );
    mount();
    await settle();

    await userEvent.click(button('Confirm proposed rules'));
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await settle();
    expect(
      screen.queryByRole('button', { name: 'Confirm battle rules' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/rules changed while you were reviewing/i),
    ).toBeInTheDocument();

    await userEvent.click(button('Confirm proposed rules'));
    await userEvent.click(button('Confirm battle rules'));
    await settle();
    expect(kinds(calls)).toEqual([
      'ReviewHouseRules',
      'ReviewHouseRules',
      'SetHouseRules',
    ]);
    expect(calls[2].body).toMatchObject({ expected: moved });
  });

  it('lets the GM edit saved rules but never save an unchanged copy', async () => {
    installServer(ok(view({ editHead: GM_HEAD })));
    mount();
    await settle();
    await userEvent.click(button('Edit battle rules'));
    expect(button('Review rule changes')).toBeDisabled();
  });

  it('refreshes on a saved campaign frame, window focus and the refresh button, never on a timer', async () => {
    jest.useFakeTimers();
    const calls = installServer(ok(view()));
    const { rerenderWith } = mount(0);
    await settle();
    expect(calls).toHaveLength(1);

    rerenderWith(1);
    await settle();
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await settle();
    fireEvent.click(button('Refresh rules'));
    await settle();
    expect(kinds(calls)).toEqual([
      'ReviewHouseRules',
      'ReviewHouseRules',
      'ReviewHouseRules',
      'ReviewHouseRules',
    ]);

    act(() => {
      jest.advanceTimersByTime(10 * 60 * 1000);
    });
    await settle();
    expect(calls).toHaveLength(4);
  });

  it('keeps the newest view when an older read answers last', async () => {
    let releaseFirst: () => void = () => undefined;
    const answers = [
      new Promise<Response>((resolve) => {
        releaseFirst = () =>
          resolve({
            ok: true,
            status: 200,
            json: async () => view({ awaitingCount: 3 }),
          } as Response);
      }),
      Promise.resolve({
        ok: true,
        status: 200,
        json: async () => view({ awaitingCount: 1 }),
      } as Response),
    ];
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => answers.shift() as Promise<Response>);
    const { rerenderWith } = mount(0);
    rerenderWith(1);
    await settle();
    releaseFirst();
    await settle();
    expect(
      screen.getByText('1 member has not reviewed these rules yet.'),
    ).toBeInTheDocument();
  });

  it.each([
    ['another campaign', view({ campaignId: 'campaign 8' })],
    ['another session', view({ sessionId: 'match-8' })],
    ['an unknown status', { ...view(), status: 'adopted' }],
  ])('refuses a view for %s', async (_label, body) => {
    installServer(ok(body));
    mount();
    await settle();
    expect(screen.getByRole('alert')).toHaveTextContent(/could not be read/i);
    expect(
      screen.queryByRole('region', { name: 'Saved rules for future battles' }),
    ).not.toBeInTheDocument();
  });

  it('shows the server error for a refused read', async () => {
    installServer({
      status: 403,
      body: { error: 'Not a member of this session.' },
    });
    mount();
    await settle();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Not a member of this session.',
    );
  });
});

// The panel without the hook: every refresh arrives as a freshly parsed view.
describe('SharedBattleRulesPanel held commands', () => {
  function panel(first: SharedRulesView, replies: boolean[]) {
    const commands: SetHouseRules[] = [];
    const onSave = jest.fn(async (command: SetHouseRules) => {
      commands.push(command);
      return replies[Math.min(commands.length, replies.length) - 1];
    });
    const props = {
      loadError: '',
      actionError: '',
      busy: false,
      onRefresh: jest.fn(),
      onAcknowledge: jest.fn(async () => false),
      onSave,
    };
    const utils = render(<SharedBattleRulesPanel {...props} view={first} />);
    const show = (next: SharedRulesView, fromWire = true) =>
      utils.rerender(
        <SharedBattleRulesPanel
          {...props}
          view={fromWire ? reread(next) : next}
        />,
      );
    return { ...utils, commands, show };
  }
  const pendingGm = view({
    status: 'different',
    offerId: null,
    editHead: GM_HEAD,
  });

  it('retries a lost confirmation and a lost edit with the same command after a deserialized refresh', async () => {
    const confirmed = panel(pendingGm, [false, true]);
    await userEvent.click(button('Confirm proposed rules'));
    await userEvent.click(button('Confirm battle rules'));
    confirmed.show(pendingGm);
    await userEvent.click(button('Confirm battle rules'));
    expect(confirmed.commands).toHaveLength(2);
    expect(confirmed.commands[1]).toEqual(confirmed.commands[0]);
    confirmed.unmount();

    const edited = panel(pendingGm, [false, true]);
    await userEvent.click(button('Edit proposed rules'));
    await userEvent.click(button('Review rule changes'));
    await userEvent.click(button('Confirm battle rules'));
    edited.show(pendingGm);
    await userEvent.click(button('Confirm battle rules'));
    expect(edited.commands).toHaveLength(2);
    expect(edited.commands[1]).toEqual(edited.commands[0]);
  });

  it.each<[string, Partial<SharedRulesView>]>([
    ['a moved head', { editHead: { kind: 'snapshot', version: 5 } }],
    ['a changed migration scope', { status: 'unknown' }],
  ])('drops a held confirmation after %s', async (_label, change) => {
    const { commands, show } = panel(pendingGm, [false]);
    await userEvent.click(button('Confirm proposed rules'));
    await userEvent.click(button('Confirm battle rules'));
    show({ ...pendingGm, ...change });
    expect(
      screen.queryByRole('button', { name: 'Confirm battle rules' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/rules changed while you were reviewing/i),
    ).toBeInTheDocument();
    expect(commands).toHaveLength(1);
  });

  // The hook keeps a re-read head's identity, so the very same object can
  // come back after the scope or the edit authority changed.
  it('drops a held confirmation when the scope or edit authority changes around the same head object', async () => {
    const scoped = panel(pendingGm, [false]);
    await userEvent.click(button('Confirm proposed rules'));
    await userEvent.click(button('Confirm battle rules'));
    scoped.show({ ...pendingGm, status: 'unknown' }, false);
    noButton('Confirm battle rules');
    scoped.unmount();

    const lapsed = panel(pendingGm, [false]);
    await userEvent.click(button('Confirm proposed rules'));
    await userEvent.click(button('Confirm battle rules'));
    lapsed.show({ ...pendingGm, editHead: null }, false);
    lapsed.show(pendingGm, false);
    noButton('Confirm battle rules');
    expect(lapsed.commands).toHaveLength(1);
  });

  it('drops a held confirmation when edit authority lapses, even if the same head returns', async () => {
    const { commands, show } = panel(pendingGm, [false]);
    await userEvent.click(button('Confirm proposed rules'));
    await userEvent.click(button('Confirm battle rules'));
    show({ ...pendingGm, editHead: null });
    expect(
      screen.queryByRole('button', { name: /confirm/i }),
    ).not.toBeInTheDocument();
    show(pendingGm);
    expect(
      screen.queryByRole('button', { name: 'Confirm battle rules' }),
    ).not.toBeInTheDocument();
    expect(commands).toHaveLength(1);
  });
});
