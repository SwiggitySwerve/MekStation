/**
 * Shared battle rules in the co-op lobby. Every member reads the saved or
 * proposed rules through the battle-rules route with its session token;
 * only the GM receives an edit head. Drafts stay local until the GM saves.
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
const OTHER_OFFER_ID = '0b9d8a5e-2f7c-4c1d-8e64-5a7b9c3d1e22';
const SCOPE =
  'Changes the host saves apply to new battles only. Battles in progress and replays keep their original rules.';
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

function mount(refreshKey = 0, missionLaunch = false) {
  const utils = render(
    <SharedBattleRulesPanelConnected
      campaignId={CAMPAIGN_ID}
      sessionId={SESSION_ID}
      refreshKey={refreshKey}
      missionLaunch={missionLaunch}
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
          missionLaunch={missionLaunch}
        />,
      ),
  };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
/** Opens the rules a review is due for, then gives it. */
async function giveReview(): Promise<void> {
  await userEvent.click(button('Review Rules'));
  await userEvent.click(button('I Have Reviewed These Rules'));
}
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
      name: 'Saved Rules for Future Battles',
    });
    expect(saved).toHaveTextContent('Using defaults');
    expect(saved).toHaveTextContent('MekStation v1');
    expect(
      screen.getByText(
        'You and 2 other members have not reviewed these rules yet.',
      ),
    ).toBeInTheDocument();
    // Which battles a change reaches belongs to the rules once they are read.
    expect(screen.queryByText(SCOPE)).toBeNull();
    await userEvent.click(button('Review Rules'));
    expect(screen.getByText(SCOPE)).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Edit Battle Rules' }),
    ).not.toBeInTheDocument();
  });

  it('names the saved rules, their value and a worded toggle in one row, with every change in view', async () => {
    installServer(
      ok(
        view({
          reviewed: true,
          selection: {
            ...V1,
            overrides: { hullDownCover: 'stack' },
            revision: 2,
          },
        }),
      ),
    );
    mount();
    await settle();
    await userEvent.click(screen.getByText('1 house rule'));
    const saved = screen.getByRole('region', {
      name: 'Saved Rules for Future Battles',
    });
    const toggle = within(saved).getByRole('button', {
      name: 'Show All Rules',
    });
    expect(toggle).toHaveTextContent('Show All Rules');
    const row = toggle.parentElement!;
    expect(
      within(row).getByRole('heading', {
        name: 'Saved Rules for Future Battles',
      }),
    ).toBeVisible();
    expect(within(row).getByText('1 house rule · MekStation v1')).toBeVisible();
    expect(
      within(saved).getByRole('list', { name: 'Changed Rules' }),
    ).toHaveTextContent('Hull-down in partial cover, Replace → to Stack');

    const wounds = within(saved).getByText('Ranged penalty per pilot wound');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(wounds).not.toBeVisible();
    await userEvent.click(toggle);
    expect(toggle).toHaveTextContent('Hide All Rules');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(wounds).toBeVisible();
  });

  it.each([
    [1, 'You have not reviewed these rules yet.'],
    [2, 'You and 1 other member have not reviewed these rules yet.'],
    [3, 'You and 2 other members have not reviewed these rules yet.'],
  ])(
    'tells a member among %i waiting that the review is theirs, before the button that gives it',
    async (awaitingCount, text) => {
      installServer(ok(view({ awaitingCount })));
      mount();
      await settle();
      await userEvent.click(button('Review Rules'));
      expect(
        screen
          .getByText(text)
          .compareDocumentPosition(button('I Have Reviewed These Rules')),
      ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    },
  );

  it('says Refresh in words on the dashboard and names what it refreshes', async () => {
    installServer(ok(view()));
    mount();
    await settle();
    expect(button('Refresh Rules')).toHaveTextContent(/^Refresh$/);
  });

  it.each([
    ['a guest on the dashboard', null, false],
    ['the host on the dashboard', GM_HEAD, false],
    ['a guest before a mission', null, true],
    ['the host before a mission', GM_HEAD, true],
  ])(
    'takes the review of %s only while every rule is in view',
    async (_, editHead, launch) => {
      installServer(ok(view({ editHead })));
      mount(0, launch);
      await settle();
      noButton('I Have Reviewed These Rules');
      const open = button('Review Rules');
      expect(open).toHaveAttribute('aria-expanded', 'false');
      await userEvent.click(open);
      expect(screen.getByText('Hull-down in partial cover')).toBeVisible();
      expect(
        screen
          .getByText('Hull-down in partial cover')
          .compareDocumentPosition(button('I Have Reviewed These Rules')),
      ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      await userEvent.click(button('Hide All Rules'));
      noButton('I Have Reviewed These Rules');
    },
  );

  it('gives a guest the review as the host has it: what is missing, then the button', async () => {
    installServer(ok(view()));
    mount();
    await settle();
    await userEvent.click(button('Review Rules'));
    const review = button('I Have Reviewed These Rules');
    expect(review.previousElementSibling).toHaveTextContent(
      /^You and 2 other members have not reviewed these rules yet\.$/,
    );
    expect(review).toHaveClass('max-sm:w-full');
  });

  it('tells the host which battles a change reaches while the change is made', async () => {
    installServer(ok(view({ editHead: GM_HEAD })));
    mount();
    await settle();
    await userEvent.click(button('Review Rules'));
    expect(screen.queryByText(SCOPE)).toBeNull();
    await userEvent.click(button('Edit Battle Rules'));
    expect(screen.getByText(SCOPE)).toBeVisible();
    await userEvent.click(button('Cancel Rule Changes'));
    expect(screen.queryByText(SCOPE)).toBeNull();
  });

  it('never folds an open draft, also when the review was given in another window', async () => {
    installServer(
      ok(view({ editHead: GM_HEAD })),
      ok(view({ editHead: GM_HEAD, reviewed: true, awaitingCount: 0 })),
    );
    const { rerenderWith } = mount();
    await settle();
    await userEvent.click(button('Edit Battle Rules'));
    await userEvent.click(screen.getByRole('radio', { name: 'Stack' }));
    rerenderWith(1);
    await settle();
    const rules = screen
      .getByTestId('shared-battle-rules')
      .querySelector('details')!;
    expect(rules).toHaveAttribute('open');
    // No line to close it with either.
    expect(rules).toHaveClass('[&>summary]:hidden');
    expect(screen.getByRole('radio', { name: 'Stack' })).toBeChecked();

    await userEvent.click(button('Cancel Rule Changes'));
    expect(rules).toHaveAttribute('open');
    expect(rules).not.toHaveClass('[&>summary]:hidden');
  });

  it.each([
    ['leaves space below it on the dashboard', false],
    ['adds no space of its own before a mission', true],
  ])('%s', async (_, launch) => {
    installServer(ok(view()));
    mount(0, launch);
    await settle();
    const { classList } = screen.getByTestId('shared-battle-rules');
    expect(classList.contains('mb-6')).toBe(!launch);
  });

  it('puts the two actions of the host side by side, under what is missing', async () => {
    installServer(ok(view({ editHead: GM_HEAD, awaitingCount: 1 })));
    mount();
    await settle();
    await userEvent.click(button('Review Rules'));
    const edit = button('Edit Battle Rules');
    const review = button('I Have Reviewed These Rules');
    expect(edit.nextElementSibling).toBe(review);
    expect(
      screen
        .getByText('You have not reviewed these rules yet.')
        .compareDocumentPosition(edit),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('acknowledges only when the member confirms, with the offer and the digest of the shown rules', async () => {
    const calls = installServer(
      ok(view()),
      ok(view({ reviewed: true, awaitingCount: 1 })),
    );
    mount();
    await settle();
    expect(kinds(calls)).toEqual(['ReviewHouseRules']);

    await giveReview();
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
      screen.queryByRole('button', { name: 'I Have Reviewed These Rules' }),
    ).not.toBeInTheDocument();
  });

  it('tells members when everyone has reviewed the rules', async () => {
    installServer(ok(view({ reviewed: true, awaitingCount: 0 })));
    mount();
    await settle();
    expect(
      screen.getByText('Every member has reviewed these rules.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('You reviewed these rules.')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'I Have Reviewed These Rules' }),
    ).toBeNull();
  });

  it('keeps launch review visible until acknowledged, then reopens for changed rules and errors', async () => {
    const calls = installServer(
      ok(view()),
      ok(view({ reviewed: true, awaitingCount: 1 })),
      ok(view({ reviewed: true, awaitingCount: 0 })),
      { status: 409, body: { error: 'Refresh the current rules.' } },
      ok(view({ reviewed: false, awaitingCount: 2 })),
    );
    const { rerenderWith } = mount(0, true);
    await settle();
    const rules = screen.getByTestId('shared-battle-rules');
    expect(button('Review Rules')).toBeVisible();
    await giveReview();
    await settle();
    expect(rules.tagName).toBe('DETAILS');
    expect(rules).not.toHaveAttribute('open');
    expect(screen.getByText('You reviewed these rules.')).toBeVisible();
    expect(screen.getByText(/1 member has not reviewed/)).toBeVisible();
    expect(screen.getByText('Refresh Rules')).not.toBeVisible();
    rerenderWith(1);
    await settle();
    const summary = rules.querySelector('summary')!;
    expect(summary).toHaveTextContent(/Battle Rules.*Using defaults/);
    expect(summary).toHaveTextContent('Every member has reviewed these rules.');
    expect(screen.queryByText('You reviewed these rules.')).toBeNull();
    expect(screen.queryByText(/1 member has not reviewed/)).toBeNull();
    rerenderWith(2);
    await settle();
    expect(screen.getByText('Refresh the current rules.')).toBeVisible();
    await userEvent.click(summary);
    expect(screen.getByText('Refresh the current rules.')).toBeVisible();
    await userEvent.click(summary);
    await userEvent.click(button('Refresh Rules'));
    await settle();
    expect(button('I Have Reviewed These Rules')).toBeVisible();
    expect(screen.queryByText('You reviewed these rules.')).toBeNull();
    expect(
      kinds(calls).filter((kind) => kind === 'AcknowledgeHouseRules'),
    ).toHaveLength(1);
  });

  it('folds reviewed rules on the dashboard into one line and opens them again for a changed offer', async () => {
    installServer(
      ok(view({ editHead: GM_HEAD, awaitingCount: 1 })),
      ok(view({ editHead: GM_HEAD, reviewed: true, awaitingCount: 0 })),
      ok(
        view({ editHead: GM_HEAD, offerId: OTHER_OFFER_ID, awaitingCount: 2 }),
      ),
    );
    const { rerenderWith } = mount();
    await settle();
    const panel = screen.getByRole('region', { name: 'Campaign Battle Rules' });
    const rules = panel.querySelector('details')!;
    const summary = rules.querySelector('summary')!;
    // Nothing to close while a review is missing.
    expect(rules).toHaveAttribute('open');
    expect(rules).toHaveClass('[&>summary]:hidden');

    await giveReview();
    await settle();
    expect(rules).not.toHaveAttribute('open');
    expect(rules).not.toHaveClass('[&>summary]:hidden');
    expect(summary).toHaveTextContent(
      /^Using defaults\s*Every member has reviewed these rules\.$/,
    );
    expect(button('Refresh Rules')).toBeVisible();
    await userEvent.click(summary);
    expect(button('Edit Battle Rules')).toBeVisible();
    await userEvent.click(summary);

    rerenderWith(1);
    await settle();
    expect(button('I Have Reviewed These Rules')).toBeVisible();
  });

  describe('rules the host changed', () => {
    const STACK = { ...V1, overrides: { hullDownCover: 'stack' }, revision: 2 };
    const BACK = { ...V1, revision: 3 };
    const changedText = () => screen.queryByText(/^The host changed/);

    it('names the rule that changed since the offer in view, for a guest who gave no review yet', async () => {
      installServer(
        ok(view()),
        ok(view({ offerId: OTHER_OFFER_ID, selection: STACK } as never)),
      );
      const { rerenderWith } = mount();
      await settle();
      expect(changedText()).toBeNull();
      rerenderWith(1);
      await settle();
      expect(changedText()).toHaveTextContent(
        'The host changed Hull-down in partial cover.',
      );
      // The value and what it does stand in the list of house rules.
      const changes = screen.getByRole('list', { name: 'Changed Rules' });
      expect(changes).toHaveTextContent(
        /Replace → to Stack.*stack both for \+3/,
      );
      await userEvent.click(button('Review Rules'));
      expect(changes).not.toHaveTextContent(/stack both/);
    });

    it('compares with the rules last reviewed, also when a change goes back to the default', async () => {
      installServer(
        ok(view({ reviewed: true, selection: STACK } as never)),
        ok(view({ offerId: OTHER_OFFER_ID, selection: BACK })),
        ok(view({ offerId: OTHER_OFFER_ID, selection: BACK, reviewed: true })),
        ok(view({ offerId: OFFER_ID, selection: { ...BACK, revision: 4 } })),
      );
      const { rerenderWith } = mount();
      await settle();
      expect(changedText()).toBeNull();
      rerenderWith(1);
      await settle();
      expect(changedText()).toHaveTextContent(
        'The host changed Hull-down in partial cover.',
      );
      await giveReview();
      await settle();
      expect(changedText()).toBeNull();
      // Saved again with the same choices: a new review, but no changed rule.
      rerenderWith(2);
      await settle();
      // Every rule is still in view from the last review.
      expect(button('I Have Reviewed These Rules')).toBeVisible();
      expect(changedText()).toBeNull();
    });

    it('tells the host nothing about a change of their own', async () => {
      installServer(
        ok(view({ editHead: GM_HEAD })),
        ok(
          view({
            editHead: GM_HEAD,
            offerId: OTHER_OFFER_ID,
            selection: STACK,
          } as never),
        ),
      );
      const { rerenderWith } = mount();
      await settle();
      rerenderWith(1);
      await settle();
      expect(screen.getByText(/1 house rule/)).toBeVisible();
      expect(changedText()).toBeNull();
    });
  });

  it('sets the draft apart from the saved rules and its review right after the choices', async () => {
    installServer(ok(view({ editHead: GM_HEAD })));
    mount();
    await settle();
    await userEvent.click(button('Edit Battle Rules'));
    const draft = screen.getByRole('region', { name: 'Draft Rules' });
    const saved = screen.getByRole('heading', {
      name: 'Saved Rules for Future Battles',
    });
    expect(saved).toAppearBefore(draft);
    expect(within(draft).queryByText(/not saved/)).toBeNull();
    const cover = within(draft).getByRole('radiogroup', {
      name: 'Hull-down in partial cover',
    });
    await userEvent.click(within(cover).getByRole('radio', { name: 'Stack' }));
    expect(within(draft).getByText('1 change not saved.')).toBeVisible();
    const review = within(draft).getByRole('button', {
      name: 'Review Rule Changes',
    });
    expect(cover).toAppearBefore(review);
    for (const later of [
      within(draft).getByRole('button', { name: 'Reset All Choices' }),
      within(draft).getByRole('heading', { name: 'Presets' }),
    ])
      expect(review).toAppearBefore(later);
    // Which battles a change reaches is said once.
    expect(screen.getAllByText(/new battles only|battles launched/)).toEqual([
      screen.getByText(SCOPE),
    ]);

    await userEvent.click(review);
    const changes = within(draft).getByRole('heading', {
      name: 'Changes from the saved rules',
    });
    expect(changes).toAppearBefore(button('Save Battle Rules'));
    expect(button('Save Battle Rules')).toAppearBefore(
      within(draft).getByRole('heading', { name: 'Presets' }),
    );
  });

  it('puts a second changed offer back in view before a mission, though the first was closed', async () => {
    installServer(
      ok(view()),
      ok(view()),
      ok(view({ offerId: OTHER_OFFER_ID })),
    );
    const { rerenderWith } = mount(0, true);
    await settle();
    const rules = screen.getByTestId<HTMLDetailsElement>('shared-battle-rules');
    rules.open = false;
    fireEvent(rules, new Event('toggle'));
    rerenderWith(1);
    await settle();
    expect(rules).not.toHaveAttribute('open');
    rerenderWith(2);
    await settle();
    expect(rules).toHaveAttribute('open');
  });

  it('keeps the host draft when launch rules are closed and reopened', async () => {
    installServer(
      ok(view({ editHead: GM_HEAD, reviewed: true, awaitingCount: 0 })),
    );
    mount(0, true);
    await settle();
    const rules = screen.getByTestId('shared-battle-rules');
    const summary = rules.querySelector('summary')!;
    expect(summary).toBeVisible();
    await userEvent.click(summary);
    await userEvent.click(button('Edit Battle Rules'));
    await userEvent.click(screen.getByRole('radio', { name: 'Stack' }));
    await userEvent.click(summary);
    expect(rules).not.toHaveAttribute('open');
    expect(summary).toHaveTextContent('Unsaved Rule Changes');
    await userEvent.click(summary);
    expect(screen.getByRole('radio', { name: 'Stack' })).toBeChecked();
    expect(button('Review Rule Changes')).toBeEnabled();
    await userEvent.click(button('Cancel Rule Changes'));
    expect(summary).not.toHaveTextContent('Unsaved Rule Changes');
  });

  it('notices an automatic MekStation v1 pin for an equivalent campaign', async () => {
    installServer(ok(view({ status: 'equivalent' })));
    mount();
    await settle();
    expect(screen.getByRole('note')).toHaveTextContent(
      /matched MekStation v1.*pinned automatically/i,
    );
    expect(
      screen.getByRole('region', { name: 'Saved Rules for Future Battles' }),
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
        screen.queryByRole('button', { name: 'Edit Proposed Rules' }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('region', {
          name: 'Proposed Rules for Future Battles',
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/waiting for the host to confirm/i),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'I Have Reviewed These Rules' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Confirm Proposed Rules' }),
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

    await userEvent.click(button('Confirm Proposed Rules'));
    await userEvent.click(button('Keep Reviewing'));
    expect(kinds(calls)).toEqual(['ReviewHouseRules']);
    expect(
      screen.getByRole('region', {
        name: 'Earlier battles used different rules',
      }),
    ).toBeInTheDocument();

    await userEvent.click(button('Confirm Proposed Rules'));
    await userEvent.click(button('Confirm Battle Rules'));
    await settle();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The campaign server is busy.',
    );
    expect(kinds(calls)).toEqual([
      'ReviewHouseRules',
      'SetHouseRules',
      'ReviewHouseRules',
    ]);

    await userEvent.click(button('Confirm Battle Rules'));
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
      screen.getByRole('region', { name: 'Saved Rules for Future Battles' }),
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

    await userEvent.click(button('Edit Proposed Rules'));
    const wounds = screen.getByRole('radiogroup', {
      name: 'Ranged penalty per pilot wound',
    });
    await userEvent.click(within(wounds).getByRole('radio', { name: '0' }));
    await userEvent.click(button('Review Rule Changes'));
    expect(
      screen.getByRole('heading', { name: 'Changes from the proposed rules' }),
    ).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await settle();
    expect(kinds(calls)).toEqual(['ReviewHouseRules', 'ReviewHouseRules']);
    expect(
      screen.queryByRole('button', { name: 'Confirm Battle Rules' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/rules changed while you were reviewing/i),
    ).toBeInTheDocument();
    expect(within(wounds).getByRole('radio', { name: '0' })).toBeChecked();

    await userEvent.click(button('Review Rule Changes'));
    await userEvent.click(button('Confirm Battle Rules'));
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
        screen.getByRole('region', { name: 'Saved Rules for Future Battles' }),
      ).getByRole('list', { name: 'Changed Rules' }),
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

    await userEvent.click(button('Confirm Proposed Rules'));
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await settle();
    expect(
      screen.queryByRole('button', { name: 'Confirm Battle Rules' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/rules changed while you were reviewing/i),
    ).toBeInTheDocument();

    await userEvent.click(button('Confirm Proposed Rules'));
    await userEvent.click(button('Confirm Battle Rules'));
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
    await userEvent.click(button('Edit Battle Rules'));
    expect(button('Review Rule Changes')).toBeDisabled();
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
    fireEvent.click(button('Refresh Rules'));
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
      screen.getByText('You have not reviewed these rules yet.'),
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
      screen.queryByRole('region', { name: 'Saved Rules for Future Battles' }),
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
    await userEvent.click(button('Confirm Proposed Rules'));
    await userEvent.click(button('Confirm Battle Rules'));
    confirmed.show(pendingGm);
    await userEvent.click(button('Confirm Battle Rules'));
    expect(confirmed.commands).toHaveLength(2);
    expect(confirmed.commands[1]).toEqual(confirmed.commands[0]);
    confirmed.unmount();

    const edited = panel(pendingGm, [false, true]);
    await userEvent.click(button('Edit Proposed Rules'));
    await userEvent.click(button('Review Rule Changes'));
    await userEvent.click(button('Confirm Battle Rules'));
    edited.show(pendingGm);
    await userEvent.click(button('Confirm Battle Rules'));
    expect(edited.commands).toHaveLength(2);
    expect(edited.commands[1]).toEqual(edited.commands[0]);
  });

  it.each<[string, Partial<SharedRulesView>]>([
    ['a moved head', { editHead: { kind: 'snapshot', version: 5 } }],
    ['a changed migration scope', { status: 'unknown' }],
  ])('drops a held confirmation after %s', async (_label, change) => {
    const { commands, show } = panel(pendingGm, [false]);
    await userEvent.click(button('Confirm Proposed Rules'));
    await userEvent.click(button('Confirm Battle Rules'));
    show({ ...pendingGm, ...change });
    expect(
      screen.queryByRole('button', { name: 'Confirm Battle Rules' }),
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
    await userEvent.click(button('Confirm Proposed Rules'));
    await userEvent.click(button('Confirm Battle Rules'));
    scoped.show({ ...pendingGm, status: 'unknown' }, false);
    noButton('Confirm Battle Rules');
    scoped.unmount();

    const lapsed = panel(pendingGm, [false]);
    await userEvent.click(button('Confirm Proposed Rules'));
    await userEvent.click(button('Confirm Battle Rules'));
    lapsed.show({ ...pendingGm, editHead: null }, false);
    lapsed.show(pendingGm, false);
    noButton('Confirm Battle Rules');
    expect(lapsed.commands).toHaveLength(1);
  });

  it('drops a held confirmation when edit authority lapses, even if the same head returns', async () => {
    const { commands, show } = panel(pendingGm, [false]);
    await userEvent.click(button('Confirm Proposed Rules'));
    await userEvent.click(button('Confirm Battle Rules'));
    show({ ...pendingGm, editHead: null });
    expect(
      screen.queryByRole('button', { name: /confirm/i }),
    ).not.toBeInTheDocument();
    show(pendingGm);
    expect(
      screen.queryByRole('button', { name: 'Confirm Battle Rules' }),
    ).not.toBeInTheDocument();
    expect(commands).toHaveLength(1);
  });
});
