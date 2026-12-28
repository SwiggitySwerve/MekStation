import { render, screen, within } from '@testing-library/react';
import React from 'react';

import type { ICompactShooting } from '../../compactBattle/useBattleShots';
import type { IWeaponPaletteRow } from '../composer.types';

import { ShotDetails } from '../ShotDetails';

it('uses named symbols for the shot calculation, keeps signs and leaves the S/M/L ranges in text', () => {
  const selected = {
    weaponName: 'PPC',
    location: 'left_arm',
    fireModes: [],
    aimOptions: [],
    callOptions: [],
    listedStats: {
      heat: 10,
      damage: '10',
      ranges: { short: 6, medium: 12, long: 18 },
    },
  } as unknown as IWeaponPaletteRow;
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
  const choices = new Map([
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
  ]) as unknown as ICompactShooting['choices'];
  render(
    <ShotDetails
      target="a"
      choices={choices}
      rows={[selected]}
      selected={selected}
      aim={null}
      quad={false}
      onSelect={jest.fn()}
      onMode={jest.fn()}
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
  for (const label of ['Damage on hit 10', 'Heat of this shot +10']) {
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
