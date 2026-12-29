import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import {
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoSession,
} from '@/__fixtures__/gameplay';

import {
  armorList,
  QuickView,
} from './RecordSheetDisplay.quickView.test-helpers';
import { OWN } from './smallUnits.fixtures';

function renderDamagedOverview() {
  const state = {
    ...createDemoSession().currentState.units[OWN],
    armor: {
      ...createDemoMaxArmor()[OWN],
      left_arm: 0,
      center_torso_rear: 0,
      right_leg: 12,
    },
    structure: {
      ...createDemoMaxStructure()[OWN],
      left_arm: 0,
      center_torso: 23,
    },
    destroyedLocations: ['left_arm'],
    shutdown: true,
  };
  render(<QuickView state={state} />);
  return within(screen.getByTestId('armor-structure-section')).getByRole(
    'table',
    {
      name: 'Armor and structure by location',
    },
  );
}

it('opens with one row of shot codes in silhouette order and full spoken names', () => {
  const table = renderDamagedOverview();
  const section = screen.getByTestId('armor-structure-section');
  expect(section).toHaveAttribute('data-armor-overview');
  expect(section.querySelector('[data-armor-silhouette]')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  expect(
    Array.from(table.querySelectorAll('th[scope=col]')).map((node) =>
      node.getAttribute('aria-label'),
    ),
  ).toEqual([
    'Head',
    'Left Arm',
    'Left Torso',
    'Center Torso',
    'Right Torso',
    'Right Arm',
    'Left Leg',
    'Right Leg',
  ]);
  expect(table.querySelectorAll('thead tr')).toHaveLength(1);
  const columns = [...table.querySelectorAll('th[scope=col]')];
  expect(columns.map((th) => th.textContent)).toEqual([
    'HD',
    'LA',
    'LT',
    'CT',
    'RT',
    'RA',
    'LL',
    'RL',
  ]);
  for (const th of columns)
    expect(th.getAttribute('title')).toContain(th.getAttribute('aria-label'));
  for (const row of table.querySelectorAll('tr')) {
    expect(
      [...row.children].map((cell) => cell.getAttribute('data-torso-edge')),
    ).toEqual([null, null, null, 'left', null, 'right', null, null, null]);
  }
  for (const label of ['Front', 'Rear', 'Structure']) {
    expect(within(table).getByRole('rowheader', { name: label })).toBeVisible();
  }
  expect(within(table).getAllByLabelText('No rear armor')).toHaveLength(5);
  expect(within(table).getAllByTestId(/^location-armor-/)).toHaveLength(11);
  expect(within(table).getAllByTestId(/^location-structure-/)).toHaveLength(8);
});

it('marks the lost arm code and its readings without drawing a remaining-points bar', () => {
  const table = renderDamagedOverview();
  const arm = within(table).getByRole('columnheader', { name: 'Left Arm' });
  expect(arm).toHaveTextContent(/^LA$/);
  expect(arm).toHaveAttribute('title', 'Left Arm destroyed');
  expect(arm).toHaveAttribute('data-lost');
  expect(arm).toHaveAccessibleDescription('Location destroyed');
  expect(table.querySelectorAll('tbody [data-lost]')).toHaveLength(3);
  expect(table.querySelector('[data-lost] [data-points-left]')).toBeNull();
  expect(
    within(table).getByTestId('location-armor-left_arm'),
  ).toHaveTextContent(/^0$/);
  expect(
    within(table).getByTestId('location-structure-left_arm'),
  ).toHaveTextContent(/^0$/);
});

it('marks only the lost code when one torso location is destroyed', () => {
  const base = createDemoSession().currentState.units[OWN];
  render(<QuickView state={{ ...base, destroyedLocations: ['left_torso'] }} />);
  const heading = (name: string) => screen.getByRole('columnheader', { name });
  expect(heading('Left Torso')).toHaveTextContent(/^LT$/);
  expect(heading('Left Torso')).toHaveAttribute('data-lost');
  expect(heading('Center Torso')).toHaveTextContent(/^CT$/);
  expect(heading('Center Torso')).not.toHaveAttribute('data-lost');
  expect(heading('Right Torso')).toHaveTextContent(/^RT$/);
  expect(heading('Right Torso')).not.toHaveAttribute('data-lost');
});

it('shows only current points and names the maximum for damage and rear breaches', () => {
  const table = renderDamagedOverview();
  expect(table.querySelector('br, [data-point-maximum]')).toBeNull();
  const intact = within(table).getByTestId('location-armor-center_torso');
  expect(intact).toHaveTextContent(/^47$/);
  expect(within(intact).getByText('47')).toBeVisible();
  expect(intact).toHaveAccessibleName('47');
  expect(intact).toHaveAttribute('title', '47');
  expect(intact.querySelector('[data-points-left]')).toBeNull();
  for (const [reading, current, fraction] of [
    ['armor-center_torso_rear', '0', '0/14'],
    ['structure-center_torso', '23', '23/31'],
    ['armor-right_leg', '12', '12/41'],
  ]) {
    const cell = within(table).getByTestId('location-' + reading);
    expect(within(cell).getByText(current)).toBeVisible();
    expect(cell.textContent).toBe(current);
    expect(cell).toHaveAccessibleName(fraction);
    expect(cell).toHaveAttribute('title', fraction);
    expect(Boolean(cell.querySelector('[data-points-left]'))).toBe(
      current !== '0',
    );
  }
  expect(
    within(table).getByTestId('location-armor-center_torso_rear'),
  ).toHaveAttribute('data-breached');
});

it('keeps system notices below both the overview and the full armor list', () => {
  const table = renderDamagedOverview();
  expect(screen.getByTestId('unit-systems')).toHaveTextContent('Shut down');
  expect(
    table.compareDocumentPosition(screen.getByTestId('unit-systems')) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(armorList()).toHaveAttribute('aria-pressed', 'false');
  expect(armorList()).toHaveAccessibleDescription(
    /full location names and values/i,
  );

  fireEvent.click(armorList());
  const last = screen.getAllByTestId(/^location-row-/).at(-1)!;
  const systems = screen.getByTestId('unit-systems');
  expect(systems).toBeVisible();
  expect(systems).toHaveTextContent('Shut down');
  expect(
    last.compareDocumentPosition(systems) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it('keeps quad leg labels and the tripod center leg with their actual points', () => {
  const base = createDemoSession().currentState.units[OWN];
  const { rerender } = render(<QuickView state={{ ...base, isQuad: true }} />);
  for (const code of ['FLL', 'FRL', 'RLL', 'RRL']) {
    expect(
      within(screen.getByTestId('armor-structure-section')).getByText(code),
    ).toBeVisible();
  }
  const maxArmor = { ...createDemoMaxArmor()[OWN], center_leg: 57 };
  const maxStructure = { ...createDemoMaxStructure()[OWN], center_leg: 29 };
  rerender(
    <QuickView
      state={{
        ...base,
        isTripod: true,
        armor: { ...base.armor, center_leg: 50 },
        structure: { ...base.structure, center_leg: 27 },
      }}
      maxArmor={maxArmor}
      maxStructure={maxStructure}
    />,
  );
  expect(document.querySelectorAll('th[scope=col]')).toHaveLength(9);
  expect(
    screen.getByRole('columnheader', { name: 'Center Leg' }),
  ).toHaveTextContent(/^CL$/);
  const tone = 'text-tactical-primary';
  expect(
    document.querySelector('[data-armor-part="center_leg"] path'),
  ).toHaveClass(tone);
  expect(screen.getByText('50')).toHaveClass(tone);
  expect(screen.getByText('27')).toHaveClass(tone);
  expect(screen.getByTestId('location-armor-center_leg')).toHaveAccessibleName(
    '50/57',
  );
  expect(
    screen.getByTestId('location-structure-center_leg'),
  ).toHaveAccessibleName('27/29');
});

it('does not invent a silhouette from missing live readings, missing maxima or troop status', () => {
  const state = createDemoSession().currentState.units[OWN];
  const partial = { ...createDemoMaxArmor()[OWN] };
  delete partial.center_torso_rear;
  const { rerender } = render(<QuickView maxArmor={partial} />);
  const noFigure = () => {
    expect(document.querySelector('[data-armor-silhouette]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Armor List' })).toBeNull();
  };
  noFigure();
  expect(screen.getByTestId('location-row-head')).toBeVisible();
  rerender(<QuickView state={{ ...state, structure: { head: 3 } }} />);
  noFigure();
  rerender(<QuickView maxStructure={{}} />);
  noFigure();
  expect(screen.getByTestId('armor-structure-unavailable')).toBeVisible();
  rerender(<QuickView infantry />);
  noFigure();
});

it('reads lost and damaged places first, keeping sheet order within each group', () => {
  const state = {
    ...createDemoSession().currentState.units[OWN],
    armor: { ...createDemoMaxArmor()[OWN], left_torso_rear: 9, right_arm: 33 },
    structure: { ...createDemoMaxStructure()[OWN], left_arm: 16 },
    destroyedLocations: ['right_leg'],
  };
  render(<QuickView state={state} />);
  fireEvent.click(armorList());
  expect(
    screen
      .getAllByRole('rowheader')
      .map((cell) => cell.closest('[role="row"]')?.getAttribute('data-testid')),
  ).toEqual([
    'location-row-left_torso',
    'location-row-left_arm',
    'location-row-right_arm',
    'location-row-right_leg',
    'location-row-head',
    'location-row-center_torso',
    'location-row-right_torso',
    'location-row-left_leg',
  ]);
  expect(
    screen.getByTestId('location-armor-left_torso_rear'),
  ).toHaveTextContent('9/10');
  expect(screen.getByTestId('location-structure-left_arm')).toHaveTextContent(
    '16/17',
  );
  expect(screen.getByTestId('location-armor-right_arm')).toHaveTextContent(
    '33/34',
  );
});

it('marks both adjacent lost locations from code to structure, including their blank rear cells', () => {
  const base = createDemoSession().currentState.units[OWN];
  render(
    <QuickView
      state={{ ...base, destroyedLocations: ['left_arm', 'left_torso'] }}
    />,
  );
  const table = screen.getByRole('table', {
    name: 'Armor and structure by location',
  });
  for (const row of table.querySelectorAll('tr')) {
    expect(
      [...row.children].flatMap((cell, index) =>
        cell.hasAttribute('data-lost') ? [index] : [],
      ),
    ).toEqual([2, 3]);
  }
});

it('keeps full loss readings legible beside one compact loss sign on the list', () => {
  renderDamagedOverview();
  fireEvent.click(armorList());
  const row = screen.getByTestId('location-row-left_arm');
  expect(
    within(row).getByRole('img', { name: 'Location destroyed' }),
  ).toBeVisible();
  expect(row).toHaveAttribute('data-lost');
  expect(screen.getByTestId('location-row-right_arm')).not.toHaveAttribute(
    'data-lost',
  );
  expect(row.querySelector('.line-through, .opacity-60')).toBeNull();
  expect(within(row).getByText('0/34')).toBeVisible();
  expect(within(row).getByText('0/17')).toBeVisible();
});
