import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import React from 'react';

import { guidedBattleCatalog } from '@/pages-modules/gameplay/guidedBattleCatalog';

import { DemoActionSheet } from '../DemoActionSheet';
import { createDemoScenario } from '../scenario';
import { demoResultProgress, DemoImpact, type IDemoStep } from '../types';
import { testClock } from './demoBoard.fixture';

// Playwright covers the native modal and focus return. Exercise seek here.
jest.mock('../DemoSheet', () => ({
  DemoTool: { Details: 'Action Details' },
  DemoSheet: ({
    heading,
    subtitle,
    children,
  }: {
    heading: React.ReactNode;
    subtitle?: React.ReactNode;
    children: React.ReactNode;
  }) => (
    <section>
      <h2>{heading}</h2>
      {subtitle}
      {children}
    </section>
  ),
}));

const { steps } = createDemoScenario(4, guidedBattleCatalog());
function inspect(step: IDemoStep) {
  const clock = testClock(0);
  render(
    <DemoActionSheet
      step={step}
      clock={clock}
      restoreFocus={jest.fn()}
      onClose={jest.fn()}
    />,
  );
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  clock.set(demoResultProgress(step));
  return clock;
}
function rows() {
  return within(screen.getByRole('table', { name: 'Damage by Location' }))
    .getAllByRole('row')
    .slice(1);
}

describe('location damage in action details', () => {
  it('uses the heat layout only for the settled table and keeps all eight units', () => {
    const step = steps.find((s) => s.heat?.length === 8)!;
    const clock = inspect(step);
    const heat = screen.getByRole('table', { name: 'Heat by Unit' });
    expect(heat.closest('[data-demo-heat]')).toBeInTheDocument();
    const [header, ...units] = within(heat).getAllByRole('row');
    expect(
      within(header)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Unit', 'Start', 'Gain', 'Cooled', 'End']);
    expect(
      units.map((row) => Array.from(row.children, (cell) => cell.textContent)),
    ).toEqual(
      step.heat!.map(({ name, start, generated, cooled, end }) => [
        name,
        String(start),
        `+${generated}`,
        `−${cooled}`,
        String(end),
      ]),
    );
    clock.set(0);
    expect(screen.queryByRole('table')).toBeNull();
    expect(document.querySelector('[data-demo-heat]')).toBeNull();
    expect(screen.getByText(step.description)).toBeVisible();
  });

  it('shows the dice, first mover and initiative lesson together on request', () => {
    const step = createDemoScenario(1, guidedBattleCatalog()).steps[0];
    inspect(step);
    expect(screen.getByText('Allies 4 + 5')).toBeVisible();
    expect(screen.getByText('Enemy 2 + 4')).toBeVisible();
    expect(screen.getByText('Opponents move first')).toBeVisible();
    expect(screen.getByText(step.description)).toBeVisible();
  });

  it('explains the exception for an early punch on demand', () => {
    inspect(steps.find((s) => s.melee?.attack === 'punch')!);
    expect(screen.getByText(/Street Fighter/)).toHaveTextContent(
      /early attack/,
    );
  });

  it.each([
    [0, 'Declare shots in movement order.'],
    [1, 'Damage waits for all declarations.'],
  ] as const)(
    'explains declaration %i without repeating the loadout',
    (index, hint) => {
      const step = steps.filter((s) => s.declaration)[index];
      inspect(step);
      expect(screen.getByText(hint)).toBeVisible();
      expect(
        screen.getByText(step.declaration!.weapons.join(' · ')),
      ).toBeVisible();
      expect(screen.queryByText(/ declared\./)).not.toBeInTheDocument();
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
    },
  );

  it('shows both sides of a landing with repeated hits combined until the user scrubs back', () => {
    const step = steps.find((s) => s.melee?.attack === 'dfa')!;
    const clock = inspect(step);
    const heading = screen.getByRole('heading');
    expect(heading).toHaveAccessibleName('Halyard attacks Sorrel');
    expect(
      heading.querySelector('[data-icon-name="swords"]'),
    ).toBeInTheDocument();
    expect(screen.getByText('Death From Above')).toBeVisible();
    expect(screen.queryByText(/melee is spent/)).not.toBeInTheDocument();
    expect(
      screen.getAllByRole('columnheader').map((th) => th.textContent),
    ).toEqual(['Unit', 'Cause', 'Armor', 'Total']);
    const [target, attacker] = rows();
    expect(rows()).toHaveLength(2);
    expect(target).toHaveTextContent(
      /Sorrel\s*Impact\s*LA\s*5\s*LT\s*7\s*RA\s*5\s*−17/,
    );
    expect(attacker).toHaveTextContent(
      /Halyard\s*Landing\s*LL\s*6\s*RL\s*5\s*−11/,
    );
    expect(
      within(attacker)
        .getByTitle('Landing')
        .querySelector('[data-icon-name="arrow-down"]'),
    ).toBeInTheDocument();
    expect(
      within(target)
        .getByTitle('Impact')
        .querySelector('[data-icon-name="swords"]'),
    ).toBeInTheDocument();
    expect(screen.getByTitle('Left Torso')).toHaveTextContent('LT');
    expect(screen.getByTitle('Left Leg')).toHaveAccessibleName('Left Leg');
    clock.set(demoResultProgress(step) - 0.01);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/−17|−11|melee is spent/),
    ).not.toBeInTheDocument();
  });

  it.each([
    ['punch', ['Punch'], ['RA']],
    ['kick', ['Kick'], ['LL']],
    ['charge', ['Charge', 'Collision'], ['CT', 'LL', 'LL']],
  ] as const)(
    'shows only the participants who lose armor for a %s',
    (attack, causes, locations) => {
      const step = steps.find((s) => s.melee?.attack === attack)!;
      inspect(step);
      expect(
        rows().map((row) => within(row).getAllByRole('cell')[0].textContent),
      ).toEqual(causes);
      expect(
        Array.from(document.querySelectorAll('abbr'), (a) => a.textContent),
      ).toEqual(locations);
    },
  );

  it('separates armor from internal loss on the reviewed shot only', () => {
    const step = steps.find(
      (s) =>
        s.shot?.impact === DemoImpact.Internal &&
        s.shot?.weaponName === 'AC/20',
    )!;
    inspect(step);
    expect(rows()).toHaveLength(1);
    expect(screen.getByRole('heading')).toHaveTextContent(/Gravel.*Lantern/);
    expect(screen.getByText(/AC\/20/)).toBeInTheDocument();
    expect(rows()[0]).toHaveTextContent(/LT\s*16\s*\+4 IS\s*−20/);
    expect(
      screen.getByRole('columnheader', { name: 'Internal' }),
    ).toBeInTheDocument();
    expect(screen.getByText('2/9')).toBeInTheDocument();
    expect(
      screen.getByTitle('Shot Review').querySelector('[data-icon-name="list"]'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/to internal structure/)).not.toBeInTheDocument();
  });

  it('uses the remaining center torso structure instead of the weapon rating', () => {
    const step = steps.find((s) => s.shot?.impact === DemoImpact.Engine)!;
    const clock = inspect(step);
    expect(step.shot?.payload.damage).toBe(10);
    expect(rows()[0]).toHaveTextContent(/CT\s*—\s*8 IS\s*−8/);
    expect(screen.getByRole('heading')).toHaveTextContent(/Lantern.*Bramble/);
    expect(screen.getByText(/blast is an illustration/i)).toBeInTheDocument();
    clock.set(0);
    expect(
      screen.queryByText(/destroyed|blast|rolled|−8/i),
    ).not.toBeInTheDocument();
  });

  it('combines each target’s shots and repeated contacts in the settled volley only', () => {
    const step = steps.find((s) => s.volley && s.turn === 2)!;
    const clock = inspect(step);
    expect(rows()).toHaveLength(5);
    expect(screen.getByText(step.description)).toBeVisible();
    expect(document.querySelector('[data-demo-heat]')).toBeNull();
    const [lantern, gravel, halyard, sorrel, bramble] = rows();
    expect(lantern).toHaveTextContent(
      /Lantern\s*RT\s*4\s*LT\s*16\s*\+4 IS\s*−24/i,
    );
    expect(within(lantern).getByTitle('Internal Structure')).toHaveTextContent(
      'IS',
    );
    expect(gravel).toHaveTextContent(/Gravel\s*LA\s*5\s*−5/);
    expect(halyard).toHaveTextContent(/Halyard\s*LL\s*2\s*−2/);
    expect(sorrel).toHaveTextContent(
      /Sorrel\s*CT\s*8\s*\+2 IS\s*RT\s*7\s*\+1 IS\s*−18/i,
    );
    expect(bramble).toHaveTextContent(/Bramble\s*CT\s*3\s*\+10 IS\s*−13/i);
    expect(within(bramble).getAllByTitle('Center Torso')).toHaveLength(1);
    clock.set(0);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('preserves partial missile hits', () => {
    inspect(
      steps.find((s) => s.shot?.weaponName === 'LRM 15' && s.shot.payload.hit)!,
    );
    expect(screen.getByText(/5\/15 missiles hit/)).toBeInTheDocument();
    expect(screen.getByRole('heading')).toHaveTextContent(/Cinder.*Sorrel/);
    expect(screen.getByText(/LRM 15/)).toBeInTheDocument();
    expect(rows()[0]).toHaveTextContent(/RT\s*5\s*—\s*−5/);
  });

  it('shows the roll on a miss without inventing a location', () => {
    const step = steps.find((s) => s.shot?.impact === DemoImpact.Miss)!;
    inspect(step);
    expect(screen.getByRole('heading')).toHaveAccessibleName(/fires at/);
    expect(screen.getByText('Miss')).toBeVisible();
    expect(screen.getByText(/5 vs/)).toHaveTextContent('Rolled 5');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
