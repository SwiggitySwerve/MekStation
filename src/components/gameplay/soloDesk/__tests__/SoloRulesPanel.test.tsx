/**
 * Future battle rules on the solo desk. An older campaign without rules waits
 * for its owner to confirm or edit the proposed MekStation v1 rules; other
 * unreadable rules stay refused.
 *
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-presets/spec.md
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { SetHouseRules, SoloHead } from '@/types/campaign/SoloCampaign';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import { SoloRulesPanel } from '../SoloRulesPanel';

const HEAD: SoloHead = { kind: 'snapshot', version: 2 };
/** A value read back off the wire: equal, but a new object. */
const reread = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const V1 = { baseId: 'mekstation', baseVersion: 1, overrides: {} } as const;

function desk(over: Partial<ISoloOperationDesk> = {}): ISoloOperationDesk {
  return {
    campaignId: 'green',
    name: 'Green Company',
    currentDate: '3025-02-01',
    balance: 0,
    head: HEAD,
    rules: null,
    offers: [],
    operation: null,
    units: [],
    pilots: [],
    forces: [],
    missions: [],
    repairs: [],
    ...over,
  } as ISoloOperationDesk;
}

const pending = (
  status: 'different' | 'unknown' = 'different',
  head: SoloHead = HEAD,
) => desk({ ruleMigration: status, head });

const saved = (
  overrides = {},
  head: SoloHead = { kind: 'snapshot', version: 9 },
) =>
  desk({
    head,
    rules: reviewHouseRules({ ...V1, overrides, revision: 2 }),
  });

const button = (name: string) => screen.getByRole('button', { name });
const noButton = (name: string) =>
  expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();

function mount(initial: ISoloOperationDesk, replies: boolean[] = [true]) {
  const commands: SetHouseRules[] = [];
  const onSave = jest.fn(async (command: SetHouseRules) => {
    commands.push(command);
    return replies[Math.min(commands.length, replies.length) - 1];
  });
  const utils = render(
    <SoloRulesPanel desk={initial} busy={false} onSave={onSave} />,
  );
  const show = (next: ISoloOperationDesk) =>
    utils.rerender(<SoloRulesPanel desk={next} busy={false} onSave={onSave} />);
  return { ...utils, commands, show };
}

describe('SoloRulesPanel', () => {
  it.each([
    ['no migration decision', desk()],
    [
      'an equivalent decision without rules',
      desk({ ruleMigration: 'equivalent' }),
    ],
  ])(
    'keeps the upgrade alert for unreadable rules with %s',
    (_label, value) => {
      mount(value);
      expect(screen.getByRole('alert')).toHaveTextContent(
        /cannot read the saved rules for future battles/i,
      );
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('region', { name: /rules for future battles/i }),
      ).not.toBeInTheDocument();
    },
  );

  it('explains a known different campaign with examples, not as a finding, and lists the wound and cover choices', () => {
    mount(pending('different'));
    const prompt = screen.getByRole('region', {
      name: 'Earlier battles used different rules',
    });
    expect(prompt).toHaveTextContent(
      /did not match MekStation v1 in at least one way/i,
    );
    expect(prompt).toHaveTextContent(/cannot show which rule differed/i);
    expect(prompt).toHaveTextContent(/possible differences include/i);
    expect(prompt).toHaveTextContent(/without partial cover.*\+2.*adds 0/i);
    expect(prompt).toHaveTextContent(/leg hits/i);
    expect(prompt).toHaveTextContent(/may have added 0 instead of \+1/i);
    expect(prompt).toHaveTextContent(/may have stacked.*\+3/i);
    expect(prompt).toHaveTextContent(/can differ in just one of these/i);
    expect(prompt).toHaveTextContent(
      /Ranged penalty per pilot wound: 0 or \+1\. MekStation v1 uses \+1\./,
    );
    expect(prompt).toHaveTextContent(
      /Hull-down in partial cover: Replace or Stack\. MekStation v1 uses Replace\./,
    );
    expect(prompt).not.toHaveTextContent(/earlier battles added \+2/i);
    expect(
      screen.getByRole('region', { name: 'Proposed rules for future battles' }),
    ).toHaveTextContent('Using defaults');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('tells an unidentified campaign apart from a known different one', () => {
    mount(pending('unknown'));
    const prompt = screen.getByRole('region', {
      name: 'Earlier rules could not be identified',
    });
    expect(prompt).toHaveTextContent(/cannot tell which rules/i);
    expect(prompt).toHaveTextContent(/may or may not match MekStation v1/i);
    expect(prompt).toHaveTextContent(/none of these is confirmed/i);
    expect(prompt).not.toHaveTextContent(/at least one way/i);
  });

  it('cancels, then confirms unchanged v1 with one command id across a failed save, and keeps the confirmation after the refresh', async () => {
    const { commands, show } = mount(pending(), [false, true]);

    await userEvent.click(button('Confirm proposed rules'));
    await userEvent.click(button('Keep reviewing'));
    expect(commands).toHaveLength(0);
    noButton('Confirm battle rules');

    await userEvent.click(button('Confirm proposed rules'));
    await userEvent.click(button('Confirm battle rules'));
    expect(commands).toHaveLength(1);
    // A refused save keeps the confirmation open for a retry.
    await userEvent.click(button('Confirm battle rules'));
    expect(commands).toHaveLength(2);
    expect(commands[1]).toEqual(commands[0]);
    expect(commands[0]).toEqual({
      kind: 'SetHouseRules',
      expected: HEAD,
      commandId: expect.any(String),
      selection: V1,
    });

    show(saved());
    expect(
      screen.getByText('Battle rules confirmed for future battles.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Saved rules for future battles' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('region', {
        name: 'Earlier battles used different rules',
      }),
    ).not.toBeInTheDocument();
    expect(button('Edit battle rules')).toBeEnabled();
  });

  it('requires a new confirmation when the head moves, then confirms against the fresh head', async () => {
    const moved: SoloHead = { kind: 'snapshot', version: 3 };
    const { commands, show } = mount(pending());
    await userEvent.click(button('Confirm proposed rules'));
    show(pending('different', moved));

    noButton('Confirm battle rules');
    expect(screen.getByRole('status')).toHaveTextContent(
      /rules changed while you were reviewing/i,
    );
    await userEvent.click(button('Confirm proposed rules'));
    await userEvent.click(button('Confirm battle rules'));
    expect(commands).toEqual([
      expect.objectContaining({ expected: moved, selection: V1 }),
    ]);
  });

  it('keeps an edited draft private, requires a new review after the head moves, and saves the edit', async () => {
    const moved: SoloHead = { kind: 'snapshot', version: 3 };
    const { commands, show } = mount(pending('unknown'));

    await userEvent.click(button('Edit proposed rules'));
    const wounds = screen.getByRole('radiogroup', {
      name: 'Ranged penalty per pilot wound',
    });
    await userEvent.click(within(wounds).getByRole('radio', { name: '0' }));
    await userEvent.click(button('Review rule changes'));
    expect(
      screen.getByRole('heading', { name: 'Changes from the proposed rules' }),
    ).toBeInTheDocument();

    show(pending('unknown', moved));
    noButton('Confirm battle rules');
    expect(
      screen.getByText(/rules changed while you were reviewing/i),
    ).toBeInTheDocument();
    expect(within(wounds).getByRole('radio', { name: '0' })).toBeChecked();
    expect(commands).toHaveLength(0);

    await userEvent.click(button('Review rule changes'));
    await userEvent.click(button('Confirm battle rules'));
    expect(commands).toEqual([
      {
        kind: 'SetHouseRules',
        expected: moved,
        commandId: expect.any(String),
        selection: { ...V1, overrides: { rangedPenaltyPerWound: 0 } },
      },
    ]);
  });

  // A refresh after a lost reply re-reads the same head as a new object; the
  // held command must survive it so the retry reuses its command id.
  it('retries a confirmation lost in flight with the same command after a refresh re-reads the same head', async () => {
    const { commands, show } = mount(pending(), [false, true]);
    await userEvent.click(button('Confirm proposed rules'));
    await userEvent.click(button('Confirm battle rules'));
    show(pending('different', reread(HEAD)));

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await userEvent.click(button('Confirm battle rules'));
    expect(commands).toHaveLength(2);
    expect(commands[1]).toEqual(commands[0]);
  });

  it('retries an edited selection lost in flight with the same command after a refresh re-reads the same head', async () => {
    const { commands, show } = mount(pending('unknown'), [false, true]);
    await userEvent.click(button('Edit proposed rules'));
    await userEvent.click(
      within(
        screen.getByRole('radiogroup', {
          name: 'Ranged penalty per pilot wound',
        }),
      ).getByRole('radio', { name: '0' }),
    );
    await userEvent.click(button('Review rule changes'));
    await userEvent.click(button('Confirm battle rules'));
    show(pending('unknown', reread(HEAD)));

    expect(
      screen.queryByText(/rules changed while you were reviewing/i),
    ).not.toBeInTheDocument();
    await userEvent.click(button('Confirm battle rules'));
    expect(commands).toHaveLength(2);
    expect(commands[1]).toEqual(commands[0]);
    expect(commands[0].selection).toEqual({
      ...V1,
      overrides: { rangedPenaltyPerWound: 0 },
    });
  });

  const BRANCH: SoloHead = {
    kind: 'head',
    branchId: 'root',
    revision: 4,
    effectiveGeneration: 1,
  };
  it.each<[string, SoloHead, SoloHead, 'different' | 'unknown']>([
    [
      'a moved snapshot version',
      HEAD,
      { kind: 'snapshot', version: 3 },
      'different',
    ],
    ['another head kind', HEAD, { ...BRANCH, revision: 2 }, 'different'],
    ['a moved revision', BRANCH, { ...BRANCH, revision: 5 }, 'different'],
    ['another branch', BRANCH, { ...BRANCH, branchId: 'b2' }, 'different'],
    [
      'a new generation',
      BRANCH,
      { ...BRANCH, effectiveGeneration: 2 },
      'different',
    ],
    ['a changed migration scope', HEAD, reread(HEAD), 'unknown'],
  ])(
    'never carries a held confirmation or edit across %s',
    async (_label, first, next, status) => {
      const held = mount(pending('different', first), [false]);
      await userEvent.click(button('Confirm proposed rules'));
      await userEvent.click(button('Confirm battle rules'));
      held.show(pending(status, next));
      noButton('Confirm battle rules');
      expect(screen.getByRole('status')).toHaveTextContent(
        /rules changed while you were reviewing/i,
      );
      expect(held.commands).toHaveLength(1);
      held.unmount();

      const edited = mount(pending('different', first), [false]);
      await userEvent.click(button('Edit proposed rules'));
      await userEvent.click(button('Review rule changes'));
      await userEvent.click(button('Confirm battle rules'));
      edited.show(pending(status, next));
      noButton('Confirm battle rules');
      expect(
        screen.getByText(/rules changed while you were reviewing/i),
      ).toBeInTheDocument();
      expect(edited.commands).toHaveLength(1);
    },
  );

  it('cancels an edit of the proposed rules without saving', async () => {
    const { commands } = mount(pending());
    await userEvent.click(button('Edit proposed rules'));
    await userEvent.click(button('Cancel rule changes'));
    expect(screen.queryByTestId('battle-rules-editor')).not.toBeInTheDocument();
    expect(button('Confirm proposed rules')).toBeEnabled();
    expect(commands).toHaveLength(0);
  });

  it('starts over after a restart: an open confirmation is not carried into a new session', async () => {
    const first = mount(pending());
    await userEvent.click(button('Confirm proposed rules'));
    first.unmount();

    const { commands } = mount(pending());
    noButton('Confirm battle rules');
    expect(button('Confirm proposed rules')).toBeEnabled();
    expect(
      screen.getByRole('region', {
        name: 'Earlier battles used different rules',
      }),
    ).toBeInTheDocument();
    expect(commands).toHaveLength(0);
  });

  it('disables the choice while busy', () => {
    render(<SoloRulesPanel desk={pending()} busy onSave={jest.fn()} />);
    expect(button('Confirm proposed rules')).toBeDisabled();
    expect(button('Edit proposed rules')).toBeDisabled();
  });

  it('notices an automatic v1 pin and keeps the saved-rules controls', () => {
    mount({ ...saved(), ruleMigration: 'equivalent' });
    expect(screen.getByRole('note')).toHaveTextContent(
      /matched MekStation v1.*pinned automatically/i,
    );
    expect(
      screen.getByRole('region', { name: 'Saved rules for future battles' }),
    ).toBeInTheDocument();
    expect(button('Edit battle rules')).toBeEnabled();
    noButton('Confirm proposed rules');
  });

  it('shows saved rules without a migration notice', () => {
    mount(saved({ rangedPenaltyPerWound: 0 }));
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: /earlier/i }),
    ).not.toBeInTheDocument();
    expect(button('Edit battle rules')).toBeEnabled();
  });
});
