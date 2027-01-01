import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { RecordedHouseRules } from '@/types/gameplay/HouseRules';

import { CORE_RULES } from '@/constants/scenario/battleSetupRules';

import { BattleRulesSummary } from '../BattleRulesSummary';

const recorded = (
  values: Partial<RecordedHouseRules['values']> = {},
): RecordedHouseRules => ({
  baseId: 'mekstation',
  baseVersion: 1,
  sourceRevision: 12,
  values: { rangedPenaltyPerWound: 1, hullDownCover: 'replace', ...values },
});

describe('BattleRulesSummary', () => {
  it('keeps the compact map control even if the campaign offers a page toggle', () => {
    const pageToggle = jest.fn(() => <button>Page toggle</button>);
    render(
      <BattleRulesSummary
        rules={recorded()}
        compactTitle="Rules"
        renderPageToggle={pageToggle}
      />,
    );
    expect(pageToggle).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: 'Show All Rules' }),
    ).toHaveAttribute('aria-expanded', 'false');
  });

  it('counts both chosen and house rules in the compact status before expansion', async () => {
    const [core] = CORE_RULES;
    render(
      <BattleRulesSummary
        compactTitle="Rules"
        compactDetail="changes"
        chosen={[core.id]}
        rules={recorded({ rangedPenaltyPerWound: 0 })}
      />,
    );
    const toggle = screen.getByRole('button', { name: 'Show All Rules' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('2 changed')).toBeVisible();
    expect(screen.queryByText('Default')).toBeNull();
    await userEvent.click(toggle);
    const changes = screen.getByRole('list', { name: 'Changed Rules' });
    expect(changes).toHaveTextContent(core.label);
    expect(changes).toHaveTextContent('Ranged penalty per pilot wound');
    expect(screen.getByText('Used 0')).toBeVisible();
  });

  it('says explicitly that rules were not recorded and invents no values', () => {
    render(<BattleRulesSummary />);
    const region = screen.getByRole('region', { name: 'Battle Rules' });
    expect(within(region).getByText('Rules not recorded')).toBeInTheDocument();
    expect(region).not.toHaveTextContent(/Using defaults|\+1|Replace/);
    expect(within(region).queryByRole('button')).toBeNull();
  });

  it('says “Using defaults” with the version when nothing changed', () => {
    render(<BattleRulesSummary rules={recorded()} />);
    const region = screen.getByRole('region', { name: 'Battle Rules' });
    expect(region).toHaveTextContent('MekStation v1');
    expect(region).toHaveTextContent('Using defaults');
  });

  it('names the rules chosen for the battle instead of “Using defaults”', () => {
    const [core] = CORE_RULES;
    const { rerender } = render(
      <BattleRulesSummary rules={recorded()} chosen={[core.id]} />,
    );
    const region = screen.getByRole('region', { name: 'Battle Rules' });
    expect(region).not.toHaveTextContent('Using defaults');
    expect(region).toHaveTextContent('1 rule changed');
    expect(
      within(region).getByRole('list', { name: 'Changed Rules' }),
    ).toHaveTextContent(core.label);

    rerender(
      <BattleRulesSummary
        rules={recorded({ rangedPenaltyPerWound: 0 })}
        chosen={[core.id]}
      />,
    );
    expect(region).toHaveTextContent('2 rules changed');
    expect(within(region).getAllByRole('listitem')).toHaveLength(2);
  });

  it('treats a recorded zero as a changed value, not an absent one', () => {
    render(
      <BattleRulesSummary rules={recorded({ rangedPenaltyPerWound: 0 })} />,
    );
    const region = screen.getByRole('region', { name: 'Battle Rules' });
    expect(region).toHaveTextContent('1 house rule');
    expect(region).not.toHaveTextContent('Using defaults');
    const changes = within(region).getByRole('list', { name: 'Changed Rules' });
    expect(changes).toHaveTextContent(
      'Ranged penalty per pilot wound, +1 → to 0',
    );
  });

  it('counts several changes and uses the title', () => {
    render(
      <BattleRulesSummary
        title="Rules for This Battle"
        rules={recorded({ rangedPenaltyPerWound: 0, hullDownCover: 'stack' })}
      />,
    );
    const region = screen.getByRole('region', {
      name: 'Rules for This Battle',
    });
    expect(region).toHaveTextContent('2 house rules');
    expect(region).toHaveTextContent(
      'Hull-down in partial cover, Replace → to Stack',
    );
  });

  it('expands every rule with its default and the recorded value by keyboard', async () => {
    const user = userEvent.setup();
    render(<BattleRulesSummary rules={recorded({ hullDownCover: 'stack' })} />);
    const toggle = screen.getByRole('button', { name: 'Show All Rules' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const panelId = toggle.getAttribute('aria-controls');
    expect(panelId).toBeTruthy();
    expect(document.getElementById(panelId!)).not.toBeVisible();

    toggle.focus();
    await user.keyboard('{Enter}');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAccessibleName('Hide All Rules');
    const panel = document.getElementById(panelId!)!;
    expect(panel).toBeVisible();

    const wound = within(panel).getByRole('group', {
      name: 'Ranged penalty per pilot wound',
    });
    expect(wound).toHaveTextContent('Default +1');
    expect(wound).toHaveTextContent('Used +1');
    expect(wound).toHaveTextContent('Unchanged');
    const cover = within(panel).getByRole('group', {
      name: 'Hull-down in partial cover',
    });
    expect(cover).toHaveTextContent('Default Replace');
    expect(cover).toHaveTextContent('Used Stack');
    expect(cover).toHaveTextContent('Changed');

    await user.keyboard(' ');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows the recorded values even when today’s defaults would differ', () => {
    // The record is the authority for an existing battle: display exactly it.
    render(
      <BattleRulesSummary rules={recorded({ rangedPenaltyPerWound: 0 })} />,
    );
    expect(screen.getByText(/Used 0/)).toBeInTheDocument();
  });

  it.each([
    [
      'a missing value',
      {
        baseId: 'mekstation',
        baseVersion: 1,
        sourceRevision: 1,
        values: { rangedPenaltyPerWound: 1 },
      },
    ],
    [
      'a string posing as a number',
      {
        ...recorded(),
        values: { rangedPenaltyPerWound: '0', hullDownCover: 'replace' },
      },
    ],
    ['an unsupported version', { ...recorded(), baseVersion: 2 }],
    [
      'a historical calculation',
      {
        ...recorded(),
        values: { rangedPenaltyPerWound: 1, hullDownCover: 'legacy-open' },
      },
    ],
  ])('reports %s instead of substituting defaults', (_label, rules) => {
    render(<BattleRulesSummary rules={rules as never} />);
    const region = screen.getByRole('region', { name: 'Battle Rules' });
    expect(within(region).getByRole('alert')).toHaveTextContent(
      'The recorded battle rules could not be read',
    );
    expect(region).not.toHaveTextContent(/Using defaults|house rule/);
    expect(within(region).queryByRole('button')).toBeNull();
  });

  it('offers players no editing controls', () => {
    render(
      <BattleRulesSummary rules={recorded({ rangedPenaltyPerWound: 0 })} />,
    );
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});
