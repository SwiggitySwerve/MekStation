import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { ICompactShooting } from '../../compactBattle/useBattleShots';
import type { IWeaponPaletteRow } from '../composer.types';

import { CompactShotStats, CompactVolleyLedger } from '../CompactShotStats';
import { WeaponWheel } from '../WeaponWheel';

const names = new Map([
  ['a', 'Archer'],
  ['b', 'BattleMaster'],
  ['c', 'Catapult'],
  ['d', 'Dervish'],
]);

it('withholds an old assignment’s number, odds and failure detail when its contact leaves sight', () => {
  const row = {
    weaponId: 'gun',
    weaponName: 'PPC',
    location: 'left_arm',
    assignedTargetId: 'a',
    assignedTargetName: 'Archer',
    assignmentBlockedReason: 'Out of range at 20 hexes',
    finalToHit: 8,
    hitProbability: 42,
  } as IWeaponPaletteRow;
  const ui = (visible: boolean) => (
    <WeaponWheel
      rows={[row]}
      selected={row}
      weapons={[]}
      target={null}
      staleTarget={!visible}
      names={visible ? names : new Map()}
      numbers={new Map([['a', 1]])}
      waiting={[]}
      quad={false}
      onQuick={jest.fn()}
      onAim={jest.fn()}
    />
  );
  const { rerender } = render(ui(true));
  const button = screen.getByTestId('weapon-toggle-gun');
  expect(button).toHaveAccessibleName(/#1 Archer.*42%/);
  rerender(ui(false));
  expect(button).toBeDisabled();
  expect(button).not.toHaveTextContent(/42%|#1/);
  expect(button).not.toHaveAccessibleName(/Archer|#1|42%|20 hexes|8\+/);
  expect(button).toHaveAttribute('aria-pressed', 'true');
});
function renderStats() {
  const selectTarget = jest.fn();
  const choices = new Map([
    ['a', { combat: { distance: 6 }, option: { toHitNumber: 9 } }],
    ['b', { combat: { distance: 7 }, option: { toHitNumber: 6 } }],
    ['c', { combat: { distance: 3 }, option: { toHitNumber: 6 } }],
    ['d', { combat: { distance: 2 }, option: { toHitNumber: 13 } }],
  ]);
  const shooting = {
    choices,
    selectTarget,
    targetNumbers: new Map([
      ['a', 1],
      ['b', 2],
      ['c', 3],
      ['d', 4],
    ]),
  } as unknown as ICompactShooting;
  const ui = (id: string) => (
    <CompactShotStats
      targetId={id}
      shooting={shooting}
      names={names}
      rows={[]}
      staged={0}
      quad={false}
    />
  );
  const { rerender } = render(ui('c'));
  const pill = screen.getByTestId('attack-focused-target');
  return { pill, selectTarget, focus: (id: string) => rerender(ui(id)) };
}
function point(type: string, x: number, id = 12) {
  return Object.assign(
    new MouseEvent(type, { button: 0, bubbles: true, clientX: x, clientY: 20 }),
    { pointerId: id, isPrimary: true },
  );
}

it('shows a short target number, preserves the full accessible name and keeps identity when sorted by odds', () => {
  const { pill, focus } = renderStats();
  expect(pill).toHaveTextContent('#3 Catapult');
  fireEvent.click(pill);
  const list = screen.getByTestId('compact-targets');
  const items = within(list).getAllByRole('button');
  expect(items.map((b) => b.getAttribute('data-target-number'))).toEqual([
    '3',
    '2',
    '1',
  ]);
  expect(items[1]).toHaveAccessibleName(/BattleMaster.*7 hexes, 6\+, 72%/);
  expect(items[1].textContent?.replace(/\s+/g, '')).toBe('#272%');
  expect(list).not.toHaveTextContent('BattleMaster');
  focus('b');
  expect(pill).toHaveTextContent('#2 BattleMaster');
});

it('cycles through the same eligible targets as the list and keeps keyboard focus on the name', () => {
  const { pill, selectTarget, focus } = renderStats();
  pill.focus();
  fireEvent.keyDown(pill, { key: 'ArrowRight' });
  expect(selectTarget).toHaveBeenLastCalledWith('b');
  focus('b');
  expect(pill).toHaveFocus();
  fireEvent.keyDown(pill, { key: 'ArrowRight' });
  expect(selectTarget).toHaveBeenLastCalledWith('a');
  focus('a');
  fireEvent.keyDown(pill, { key: 'ArrowRight' });
  expect(selectTarget).toHaveBeenLastCalledWith('c');
  focus('c');
  fireEvent.keyDown(pill, { key: 'ArrowLeft' });
  expect(selectTarget).toHaveBeenLastCalledWith('a');
  fireEvent.keyDown(pill, { key: 'ArrowLeft', ctrlKey: true });
  expect(selectTarget).toHaveBeenCalledTimes(4);
  fireEvent.click(pill);
  expect(
    screen
      .getAllByRole('button', { pressed: false })
      .map((b) => b.getAttribute('data-target-unit')),
  ).toEqual(['b', 'a']);
  focus('b');
  expect(screen.queryByTestId('compact-targets')).toBeNull();
  focus('c');
  expect(screen.queryByTestId('compact-targets')).toBeNull();
});
it('a swipe steps once and the following emulated click cannot open the list', () => {
  const { pill, selectTarget, focus } = renderStats();
  fireEvent(pill, point('pointerdown', 75));
  fireEvent(pill, point('pointerup', 25));
  expect(selectTarget).toHaveBeenCalledWith('b');
  focus('b');
  fireEvent.click(pill, { detail: 1 });
  expect(screen.queryByTestId('compact-targets')).toBeNull();
  fireEvent(pill, point('pointerdown', 20));
  fireEvent(pill, point('pointercancel', 75));
  fireEvent(pill, point('pointerup', 75));
  expect(selectTarget).toHaveBeenCalledTimes(1);
  fireEvent(pill, point('pointerdown', 20));
  fireEvent(pill, point('pointerup', 25));
  fireEvent.click(pill, { detail: 1 });
  expect(screen.getByTestId('compact-targets')).toBeVisible();
});

it('uses named symbols for the shot calculation, keeps signs and leaves the S/M/L ranges in text', () => {
  const selected = {
    weaponName: 'PPC',
    location: 'left_arm',
    listedStats: {
      heat: 10,
      damage: '10',
      ranges: { short: 6, medium: 12, long: 18 },
    },
  } as IWeaponPaletteRow;
  const modifiers = [
    { name: 'Gunnery Skill', value: 4, source: 'base' },
    { name: 'Range (medium)', value: 2, source: 'range' },
    { name: 'Partial Cover', value: 1, source: 'terrain' },
    {
      name: 'Intervening Terrain',
      value: 1,
      source: 'terrain',
      description: 'Firing through light woods: +1',
    },
    { name: 'Pilot bonus', value: -1, source: 'ability' },
  ];
  const shooting = {
    choices: new Map([
      [
        'a',
        {
          combat: { distance: 9 },
          option: {
            toHitNumber: 7,
            toHitModifiers: modifiers,
            expectedDamage: 5.8333,
          },
        },
      ],
    ]),
  } as unknown as ICompactShooting;
  render(
    <CompactShotStats
      targetId="a"
      shooting={shooting}
      names={names}
      rows={[selected]}
      selected={selected}
      staged={0}
      quad={false}
    />,
  );
  const math = screen.getByRole('group', { name: 'Shot modifiers' });
  for (const [symbol, label, value] of [
    ['pilot', /Gunnery Skill 4/i, '4'],
    ['range', /Range \(medium\) \+2/i, '+2'],
    ['cover', /Partial Cover \+1/i, '+1'],
    ['obstruction', /Intervening Terrain \+1/i, '+1'],
    ['roll', /Roll.*6\+.*7\+/i, '6+ → 7+'],
    ['expected', /Expected damage 5.83/i, '5.83'],
  ] as const) {
    const chip = within(math).getByRole('img', { name: label });
    expect(chip).toHaveAttribute('data-shot-symbol', symbol);
    expect(chip.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(chip.textContent?.trim()).toBe(value);
  }
  expect(math).toHaveTextContent('S/M/L 6/12/18');
  for (const label of ['Distance in hexes 9', 'Damage on hit 10', 'Heat +10']) {
    const fact = screen.getByRole('img', { name: label });
    expect(fact.querySelector('svg')).toBeInTheDocument();
    expect(fact.textContent).toMatch(/^\+?\d+$/);
  }
  expect(math).not.toHaveTextContent('Pilot bonus');
  const extra = within(math).getByRole('img', { name: 'Pilot bonus -1' });
  expect(extra).toHaveAttribute('data-shot-symbol', 'other');
  expect(extra.textContent).toBe('-1');
  expect(extra).toHaveAttribute('data-benefit', 'true');
  expect(
    math.querySelector('[data-shot-symbol="obstruction"]'),
  ).toHaveAccessibleDescription(/light woods/);
});

it('keeps both heat risks readable and compact across safe, roll and automatic states', () => {
  const props = {
    ledger: {
      totals: { weaponHeat: 17 },
      projectedHeat: 17,
      chips: [
        {
          id: 'shutdown',
          label: 'Shutdown',
          state: 'risk',
          targetNumber: 4,
          detail: 'TN 4 to avoid',
        },
        {
          id: 'ammo',
          label: 'Ammo',
          state: 'safe',
          targetNumber: 0,
          detail: 'Safe below heat 19 (at 17)',
        },
      ],
    },
    names,
    groups: [],
  } as unknown as React.ComponentProps<typeof CompactVolleyLedger>;
  const { rerender } = render(<CompactVolleyLedger {...props} />);
  const power = screen.getByTestId('ledger-chip-shutdown');
  const ammo = screen.getByTestId('ledger-chip-ammo');
  expect(power.querySelector('svg')).toBeInTheDocument();
  expect(ammo.querySelector('svg')).toBeInTheDocument();
  expect(power).toHaveAccessibleName('Shutdown TN 4 to avoid');
  expect(power.textContent).toBe('4+');
  expect(ammo.querySelector('[data-icon-name="check"]')).toBeInTheDocument();
  expect(ammo).toHaveAccessibleName(/Ammo Safe below heat 19/);
  rerender(
    <CompactVolleyLedger
      {...props}
      ledger={{
        ...props.ledger,
        chips: [
          {
            id: 'shutdown',
            state: 'auto',
            targetNumber: Infinity,
            label: 'Shutdown',
            detail: 'Automatic shutdown',
          },
        ],
      }}
    />,
  );
  expect(power).toHaveAccessibleName(/Automatic shutdown/);
  expect(power).toHaveTextContent('!');
});

it('shows a unit without a heat scale its targets and no heat', () => {
  const ledger = { totals: { weaponHeat: 17 }, chips: [] };
  const props = {
    ledger,
    names,
    groups: [],
  } as unknown as React.ComponentProps<typeof CompactVolleyLedger>;
  const { rerender } = render(<CompactVolleyLedger {...props} />);
  expect(screen.queryByTestId('attack-heat-ledger')).toBeNull();
  rerender(
    <CompactVolleyLedger
      {...props}
      groups={[{ targetId: 'b', weaponCount: 2 } as never]}
    />,
  );
  expect(screen.getByTestId('attack-heat-ledger')).toHaveTextContent(
    '2 → BattleMaster',
  );
  expect(screen.queryByTestId('volley-commit-heat')).toBeNull();
});

it('presents the open target list instruction without an inactive button', () => {
  render(
    <CompactShotStats
      names={names}
      targetId={null}
      rows={[]}
      quad={false}
      staged={0}
    />,
  );
  expect(
    screen.getByTestId('attack-focused-target').closest('button'),
  ).toBeNull();
  expect(screen.getByText('Choose a target')).toBeVisible();
});
