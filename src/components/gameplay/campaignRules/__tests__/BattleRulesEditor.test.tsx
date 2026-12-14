/**
 * @spec openspec/specs/campaign-presets/spec.md
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import type { HouseRulesDraft } from '@/types/gameplay/HouseRules';

import { BATTLE_RULE_PRESETS_STORAGE_KEY } from '@/lib/campaign/battleRulePresets';

import { BattleRulesEditor } from '../BattleRulesEditor';

const draft = (overrides: Record<string, unknown> = {}): HouseRulesDraft =>
  ({ baseId: 'mekstation', baseVersion: 1, overrides }) as HouseRulesDraft;

function Harness({
  initial,
  onChange,
  disabled,
}: {
  initial: HouseRulesDraft;
  onChange?: (next: HouseRulesDraft) => void;
  disabled?: boolean;
}) {
  const [value, setValue] = useState(initial);
  return (
    <BattleRulesEditor
      value={value}
      disabled={disabled}
      onChange={(next) => {
        onChange?.(next);
        setValue(next);
      }}
    />
  );
}

const woundGroup = () =>
  screen.getByRole('radiogroup', { name: 'Ranged penalty per pilot wound' });
const coverGroup = () =>
  screen.getByRole('radiogroup', { name: 'Hull-down in partial cover' });

beforeEach(() => {
  window.localStorage.clear();
});

describe('BattleRulesEditor choices', () => {
  it('builds labelled native radio groups from the rule metadata', () => {
    render(<BattleRulesEditor value={draft()} onChange={jest.fn()} />);
    const region = screen.getByRole('region', { name: 'Battle rules' });
    expect(region).toHaveTextContent('MekStation v1');
    expect(region).toHaveTextContent('Using defaults');
    expect(
      within(woundGroup()).getByRole('radio', { name: '+1 (default)' }),
    ).toBeChecked();
    expect(
      within(woundGroup()).getByRole('radio', { name: '0' }),
    ).not.toBeChecked();
    expect(
      within(coverGroup()).getByRole('radio', { name: 'Replace (default)' }),
    ).toBeChecked();
    expect(woundGroup()).toHaveAccessibleDescription(
      expect.stringContaining('Base gunnery and piloting are unchanged'),
    );
    expect(
      screen.queryByRole('button', { name: /^Reset .* wound/ }),
    ).toBeNull();
  });

  it('records an explicit zero as an override and the default as omission', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    render(<Harness initial={draft()} onChange={onChange} />);

    await user.click(within(woundGroup()).getByRole('radio', { name: '0' }));
    expect(onChange).toHaveBeenLastCalledWith({
      baseId: 'mekstation',
      baseVersion: 1,
      overrides: { rangedPenaltyPerWound: 0 },
    });
    expect(
      screen.getByRole('region', { name: 'Battle rules' }),
    ).toHaveTextContent('1 house rule');

    await user.click(
      within(woundGroup()).getByRole('radio', { name: '+1 (default)' }),
    );
    expect(onChange).toHaveBeenLastCalledWith({
      baseId: 'mekstation',
      baseVersion: 1,
      overrides: {},
    });
  });

  it('shows a stored zero as selected and changed', () => {
    render(
      <BattleRulesEditor
        value={draft({ rangedPenaltyPerWound: 0 })}
        onChange={jest.fn()}
      />,
    );
    expect(
      within(woundGroup()).getByRole('radio', { name: '0' }),
    ).toBeChecked();
    expect(woundGroup()).toHaveAccessibleDescription(
      expect.stringContaining('Changed from +1'),
    );
    expect(
      screen.getByRole('button', {
        name: 'Reset Ranged penalty per pilot wound',
      }),
    ).toBeInTheDocument();
  });

  it('selects choices with the arrow keys', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    render(<Harness initial={draft()} onChange={onChange} />);
    within(coverGroup())
      .getByRole('radio', { name: 'Replace (default)' })
      .focus();
    await user.keyboard('{ArrowDown}');
    expect(onChange).toHaveBeenLastCalledWith(
      draft({ hullDownCover: 'stack' }),
    );
    expect(
      within(coverGroup()).getByRole('radio', { name: 'Stack' }),
    ).toHaveFocus();
  });

  it('resets one choice and returns focus to its default', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    render(
      <Harness
        initial={draft({ rangedPenaltyPerWound: 0, hullDownCover: 'stack' })}
        onChange={onChange}
      />,
    );
    await user.click(
      screen.getByRole('button', { name: 'Reset Hull-down in partial cover' }),
    );
    expect(onChange).toHaveBeenLastCalledWith(
      draft({ rangedPenaltyPerWound: 0 }),
    );
    expect(
      within(coverGroup()).getByRole('radio', { name: 'Replace (default)' }),
    ).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Hull-down in partial cover reset to Replace',
    );
  });

  it('confirms before resetting all choices and returns focus either way', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    render(
      <Harness
        initial={draft({ rangedPenaltyPerWound: 0, hullDownCover: 'stack' })}
        onChange={onChange}
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Reset all choices' });
    await user.click(trigger);
    const confirm = screen.getByRole('group', { name: 'Reset all choices?' });
    expect(confirm).toHaveTextContent('2 changes');
    expect(
      within(confirm).getByRole('button', { name: 'Keep changes' }),
    ).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(
      screen.queryByRole('group', { name: 'Reset all choices?' }),
    ).toBeNull();
    expect(trigger).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();

    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: 'Reset all' }));
    expect(onChange).toHaveBeenLastCalledWith(draft());
    expect(screen.getByRole('heading', { name: 'Battle rules' })).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent(
      'All choices reset to MekStation v1 defaults',
    );
  });

  it('disables every control when disabled', () => {
    window.localStorage.setItem(
      BATTLE_RULE_PRESETS_STORAGE_KEY,
      JSON.stringify({
        formatVersion: 1,
        presets: [
          {
            formatVersion: 1,
            name: 'A',
            baseId: 'mekstation',
            baseVersion: 1,
            overrides: {},
          },
        ],
      }),
    );
    render(
      <BattleRulesEditor
        value={draft({ rangedPenaltyPerWound: 0 })}
        onChange={jest.fn()}
        disabled
      />,
    );
    for (const control of [
      ...screen.getAllByRole('radio'),
      ...screen.getAllByRole('button'),
      screen.getByRole('textbox'),
      screen.getByRole('combobox'),
    ])
      expect(control).toBeDisabled();
  });
});

describe('BattleRulesEditor boundaries', () => {
  it('never submits an enclosing form, including Enter in the preset name', async () => {
    const user = userEvent.setup();
    const onSubmit = jest.fn((event: { preventDefault(): void }) =>
      event.preventDefault(),
    );
    render(
      <form onSubmit={onSubmit}>
        <Harness initial={draft({ hullDownCover: 'stack' })} />
        {/* The parent's own save button makes Enter submit implicitly. */}
        <button type="submit">Save campaign</button>
      </form>,
    );
    expect(document.querySelectorAll('form')).toHaveLength(1);
    await user.click(
      screen.getByRole('button', { name: 'Reset Hull-down in partial cover' }),
    );
    await user.type(
      screen.getByRole('textbox', { name: 'Preset name' }),
      'Mine{Enter}',
    );
    await user.click(screen.getByRole('button', { name: 'Apply preset' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(
      screen.getByRole('combobox', { name: 'Saved presets' }),
    ).toHaveDisplayValue('Mine');
  });

  it('emits only the draft shape, never a revision or recorded values', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    const fetchSpy = jest.fn();
    const originalFetch = global.fetch;
    global.fetch = fetchSpy as never;
    try {
      const withAuthority = {
        ...draft(),
        revision: 12,
        values: { rangedPenaltyPerWound: 1, hullDownCover: 'replace' },
      } as unknown as HouseRulesDraft;
      render(<BattleRulesEditor value={withAuthority} onChange={onChange} />);
      await user.click(within(woundGroup()).getByRole('radio', { name: '0' }));
      expect(Object.keys(onChange.mock.calls[0][0]).sort()).toEqual([
        'baseId',
        'baseVersion',
        'overrides',
      ]);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('announces invalid choices, preserves the draft for correction and blocks preset saving', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    render(
      <Harness
        initial={draft({ rangedPenaltyPerWound: '0', mystery: 3 })}
        onChange={onChange}
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('These battle rules need correction');
    expect(alert).toHaveTextContent('mystery');
    expect(
      screen.getByRole('region', { name: 'Battle rules' }),
    ).toHaveTextContent('Needs correction');
    expect(
      within(woundGroup()).queryByRole('radio', { checked: true }),
    ).toBeNull();
    expect(woundGroup()).toHaveAccessibleDescription(
      expect.stringContaining('This saved choice is not allowed'),
    );
    expect(onChange).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: 'Save as preset' }),
    ).toBeDisabled();

    await user.click(within(woundGroup()).getByRole('radio', { name: '0' }));
    expect(onChange).toHaveBeenLastCalledWith(
      draft({ rangedPenaltyPerWound: 0, mystery: 3 }),
    );
  });
});

describe('BattleRulesEditor presets', () => {
  it('saves the draft as a named local preset without changing the draft', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    render(
      <Harness
        initial={draft({ rangedPenaltyPerWound: 0 })}
        onChange={onChange}
      />,
    );
    const name = screen.getByRole('textbox', { name: 'Preset name' });
    await user.type(name, 'No wound penalty');
    await user.click(screen.getByRole('button', { name: 'Save as preset' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(name).toHaveValue('');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Saved preset “No wound penalty” on this device',
    );
    expect(
      JSON.parse(window.localStorage.getItem(BATTLE_RULE_PRESETS_STORAGE_KEY)!)
        .presets[0].overrides,
    ).toEqual({ rangedPenaltyPerWound: 0 });
  });

  it('announces a name error on the field', async () => {
    const user = userEvent.setup();
    render(<Harness initial={draft()} />);
    await user.click(screen.getByRole('button', { name: 'Save as preset' }));
    const name = screen.getByRole('textbox', { name: 'Preset name' });
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription('Enter a preset name');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a preset name');
    expect(name).toHaveFocus();
  });

  it('reviews the differences before applying and keeps the draft on cancel', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    window.localStorage.setItem(
      BATTLE_RULE_PRESETS_STORAGE_KEY,
      JSON.stringify({
        formatVersion: 1,
        presets: [
          {
            formatVersion: 1,
            name: 'Brutal',
            baseId: 'mekstation',
            baseVersion: 1,
            overrides: { hullDownCover: 'stack' },
          },
        ],
      }),
    );
    render(
      <Harness
        initial={draft({ rangedPenaltyPerWound: 0 })}
        onChange={onChange}
      />,
    );
    const apply = screen.getByRole('button', { name: 'Apply preset' });
    await user.click(apply);
    const review = screen.getByRole('group', { name: 'Apply “Brutal”?' });
    const diff = within(review).getByRole('list', { name: 'Differences' });
    expect(diff).toHaveTextContent('Ranged penalty per pilot wound: 0 → to +1');
    expect(diff).toHaveTextContent(
      'Hull-down in partial cover: Replace → to Stack',
    );
    expect(
      within(review).getByRole('button', { name: 'Cancel' }),
    ).toHaveFocus();

    await user.click(within(review).getByRole('button', { name: 'Cancel' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(apply).toHaveFocus();

    await user.click(apply);
    await user.click(screen.getByRole('button', { name: 'Apply to draft' }));
    expect(onChange).toHaveBeenLastCalledWith(
      draft({ hullDownCover: 'stack' }),
    );
    expect(apply).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Applied “Brutal” to the draft. Save the campaign to publish it.',
    );
  });

  it('deletes a preset after confirmation', async () => {
    const user = userEvent.setup();
    render(<Harness initial={draft()} />);
    await user.type(
      screen.getByRole('textbox', { name: 'Preset name' }),
      'Temp',
    );
    await user.click(screen.getByRole('button', { name: 'Save as preset' }));
    await user.click(screen.getByRole('button', { name: 'Delete preset' }));
    const confirm = screen.getByRole('group', { name: 'Delete “Temp”?' });
    expect(confirm).toHaveTextContent(
      'Campaigns that used it keep their rules',
    );
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));
    expect(
      screen.queryByRole('combobox', { name: 'Saved presets' }),
    ).toBeNull();
    expect(screen.getByText('No saved presets yet.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Preset name' })).toHaveFocus();
  });

  it('reports unreadable local presets and refuses to overwrite them', async () => {
    window.localStorage.setItem(BATTLE_RULE_PRESETS_STORAGE_KEY, '{oops');
    render(<Harness initial={draft()} />);
    expect(screen.getByRole('alert')).toHaveTextContent(/could not be read/);
    expect(
      screen.getByRole('button', { name: 'Save as preset' }),
    ).toBeDisabled();
    expect(window.localStorage.getItem(BATTLE_RULE_PRESETS_STORAGE_KEY)).toBe(
      '{oops',
    );
  });

  it('reports malformed preset entries and lists the valid ones', () => {
    window.localStorage.setItem(
      BATTLE_RULE_PRESETS_STORAGE_KEY,
      JSON.stringify({
        formatVersion: 1,
        presets: [
          {
            formatVersion: 1,
            name: 'Bad',
            baseId: 'mekstation',
            baseVersion: 1,
            overrides: { rangedPenaltyPerWound: 0.5 },
          },
          {
            formatVersion: 1,
            name: 'Good',
            baseId: 'mekstation',
            baseVersion: 1,
            overrides: {},
          },
        ],
      }),
    );
    render(<Harness initial={draft()} />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      '1 saved preset could not be read and was left unchanged.',
    );
    const select = screen.getByRole('combobox', { name: 'Saved presets' });
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Good']);
  });
});
