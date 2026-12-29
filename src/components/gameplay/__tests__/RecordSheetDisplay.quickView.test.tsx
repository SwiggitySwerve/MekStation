import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React, { useRef, useState } from 'react';

import {
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoSession,
  createDemoWeapons,
} from '@/__fixtures__/gameplay';
import { GameSide, type IUnitGameState } from '@/types/gameplay';

import { BattleSurface } from '../compactBattle/BattleSurface';
import { SheetHosts } from '../compactBattle/SheetNavigation';
import { DESKTOP_SURFACE } from '../HexMapDisplay/__tests__/mapViewport.test-helpers';
import { RecordSheetDisplay } from '../RecordSheetDisplay';
import { OWN, platoonState } from './smallUnits.fixtures';

function QuickView({
  infantry = false,
  mounts = 1,
  state,
  maxArmor = createDemoMaxArmor()[OWN],
  maxStructure = createDemoMaxStructure()[OWN],
}: {
  readonly infantry?: boolean;
  readonly mounts?: number;
  readonly state?: IUnitGameState;
  readonly maxArmor?: Record<string, number>;
  readonly maxStructure?: Record<string, number>;
}) {
  const [heading, setHeading] = useState<HTMLDivElement | null>(null);
  const scrollBody = useRef<HTMLDivElement>(null);
  return (
    <section>
      <div ref={setHeading} data-testid="heading" />
      <div ref={scrollBody} data-testid="scroller">
        <SheetHosts.Provider value={{ heading, scrollBody }}>
          <RecordSheetDisplay
            unitName={infantry ? 'Foot Platoon' : 'Atlas AS7-D'}
            designation={infantry ? 'Foot Platoon' : 'Atlas AS7-D'}
            side={GameSide.Player}
            state={
              infantry
                ? platoonState(22)
                : (state ?? createDemoSession().currentState.units[OWN])
            }
            maxArmor={maxArmor}
            maxStructure={maxStructure}
            weapons={
              infantry
                ? []
                : Array.from({ length: mounts }, (_, index) => ({
                    ...createDemoWeapons()[OWN][0],
                    id: index ? 'pulse-' + index : 'pulse',
                    name: 'ER Medium Pulse Laser',
                    location: 'right_arm',
                    ammoRemaining: undefined,
                  }))
            }
            pilotName="Regular"
            gunnery={4}
            piloting={5}
            heatSinks={20}
          />
        </SheetHosts.Provider>
      </div>
    </section>
  );
}

const tab = (name: string) => screen.getByRole('tab', { name });
const armorList = () => screen.getByRole('button', { name: 'Armor List' });

it('opens on all locations, keeping a rear breach distinct from intact front armor and damaged structure', () => {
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
  const section = screen.getByTestId('armor-structure-section');
  expect(section).toHaveAttribute('data-armor-overview');
  const table = within(section).getByRole('table', {
    name: 'Armor and structure by location',
  });
  expect(section.querySelector('[data-armor-silhouette]')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  expect(
    within(table)
      .getAllByRole('columnheader')
      .map((node) => node.getAttribute('aria-label')),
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
  expect(
    within(table).getByRole('columnheader', { name: 'Left Arm' }),
  ).toHaveAccessibleDescription('Location destroyed');
  for (const label of ['Front', 'Rear', 'Structure']) {
    expect(within(table).getByRole('rowheader', { name: label })).toBeVisible();
  }
  expect(within(table).getAllByLabelText('No rear armor')).toHaveLength(5);
  expect(
    within(table).getByTestId('location-armor-center_torso'),
  ).toHaveTextContent(/^47$/);
  expect(
    within(table).getByTestId('location-armor-center_torso_rear'),
  ).toHaveTextContent(/^0\/14$/);
  expect(
    within(table).getByTestId('location-structure-center_torso'),
  ).toHaveTextContent(/^23\/31$/);
  expect(
    within(table).getByTestId('location-armor-right_leg'),
  ).toHaveTextContent(/^12\/41$/);
  expect(within(table).getAllByTestId(/^location-armor-/)).toHaveLength(11);
  expect(within(table).getAllByTestId(/^location-structure-/)).toHaveLength(8);
  expect(screen.getByTestId('unit-systems')).toHaveTextContent('Shut down');
  expect(
    table.compareDocumentPosition(screen.getByTestId('unit-systems')) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(armorList()).toHaveAttribute('aria-pressed', 'false');
  expect(armorList()).toHaveAccessibleDescription(
    /full location names and values/i,
  );
});

it('toggles only the active list, starting each reading at the top', () => {
  render(<QuickView />);
  const scroll = screen.getByTestId('scroller');
  scroll.scrollTop = 68;
  fireEvent.click(armorList());
  expect(armorList()).toHaveAttribute('aria-pressed', 'true');
  expect(scroll.scrollTop).toBe(0);
  expect(screen.getByTestId('location-row-head')).toBeVisible();
  expect(document.querySelector('[data-armor-silhouette]')).toBeNull();
  fireEvent.click(tab('Weapons'));
  expect(screen.queryByRole('button', { name: 'Armor List' })).toBeNull();
  const names = screen.getByRole('button', { name: 'Full Names' });
  expect(names).toHaveAttribute('aria-pressed', 'false');
  scroll.scrollTop = 21;
  fireEvent.click(names);
  expect(scroll.scrollTop).toBe(0);
  fireEvent.click(tab('Armor'));
  expect(armorList()).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(armorList());
  expect(screen.getByTestId('armor-structure-section')).toHaveAttribute(
    'data-armor-overview',
  );
  fireEvent.click(tab('Weapons'));
  expect(screen.getByRole('button', { name: 'Full Names' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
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
  expect(screen.getAllByRole('columnheader')).toHaveLength(9);
  expect(
    screen.getByRole('columnheader', { name: 'Center Leg' }),
  ).toBeVisible();
  expect(screen.getByTestId('location-armor-center_leg')).toHaveTextContent(
    '50/57',
  );
  expect(screen.getByTestId('location-structure-center_leg')).toHaveTextContent(
    '27/29',
  );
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

it('keeps the full identity and distinguishes a destroyed unit from the lost location', () => {
  const state = {
    ...createDemoSession().currentState.units[OWN],
    destroyed: true,
    destroyedLocations: ['right_leg'],
  };
  render(
    <BattleSurface.Provider value={{ ...DESKTOP_SURFACE, finished: {} }}>
      <QuickView state={state} />
    </BattleSurface.Provider>,
  );
  const heading = within(screen.getByTestId('heading'));
  const name = heading.getByRole('heading', { name: 'Atlas AS7-D' });
  expect(name.firstChild).toHaveTextContent(/^Atlas$/);
  expect(name).toHaveAttribute('title', 'Atlas AS7-D');
  expect(heading.getByLabelText('Unit destroyed')).toHaveAttribute(
    'data-icon-name',
    'destroyed',
  );
  fireEvent.click(armorList());
  expect(
    within(screen.getByTestId('location-row-right_leg')).getByLabelText(
      'Location destroyed',
    ),
  ).toHaveAttribute('data-icon-name', 'destroyed');
  expect(screen.getByText('Right Leg Lost')).toBeInTheDocument();
});

it('counts whole rows in the current table and keeps the scroll cue on Details', () => {
  render(<QuickView mounts={7} />);
  const scroller = screen.getByTestId('scroller');
  const heading = screen.getByTestId('heading');
  const range = () => heading.querySelector('[data-sheet-progress]');
  Object.defineProperties(scroller, {
    clientHeight: { value: 110 },
    scrollHeight: { value: 240 },
  });
  const place = (node: Element, top: number, height: number) => {
    jest.spyOn(node, 'getBoundingClientRect').mockReturnValue({
      top,
      bottom: top + height,
      height,
    } as DOMRect);
  };
  place(scroller, 0, 110);
  for (const [name, total] of [
    ['Armor', 8],
    ['Weapons', 7],
  ] as const) {
    fireEvent.click(tab(name));
    if (name === 'Armor') fireEvent.click(armorList());
    const [labels, ...rows] = screen.getAllByRole('row');
    expect(rows).toHaveLength(total);
    place(labels, 0, 20);
    rows.forEach((row, i) => {
      place(row, 20 + i * 25, 25);
      // The fourth name alone would fit. Its row and values do not.
      place(within(row).getByRole('rowheader'), 20 + i * 25, 14);
    });
    fireEvent.scroll(scroller);
    expect(range()).toHaveTextContent('1–3 of ' + total + ' ↓');
    expect(rows[2]).not.toHaveAttribute('data-sheet-cut');
    expect(rows[3]).toHaveAttribute('data-sheet-cut');
    rows.forEach((row, i) => place(row, 20 + (i - total + 3) * 25, 25));
    fireEvent.scroll(scroller, { target: { scrollTop: 130 } });
    expect(range()).toHaveTextContent(`${total - 2}–${total} of ${total}`);
    expect(rows[total - 3]).not.toHaveAttribute('data-sheet-cut');
    expect(rows[total - 4].style.clipPath).toBe('inset(25px 0 0)');
  }
  fireEvent.click(tab('Details'));
  expect(range()).toHaveTextContent('↓');
  fireEvent.scroll(scroller, { target: { scrollTop: 130 } });
  expect(range()).toHaveTextContent('↑');
});

it('keeps identity and the three tabs outside the scroller and switches by keyboard', () => {
  render(<QuickView />);
  const header = within(screen.getByTestId('heading'));
  const body = screen.getByTestId('scroller');
  expect(header.getByTestId('record-sheet-unit-name')).toHaveTextContent(
    'Atlas AS7-D',
  );
  expect(header.getByTestId('record-sheet-side-badge')).toHaveTextContent(
    'Player',
  );
  expect(header.getByRole('tablist', { name: 'Unit sections' })).toBeVisible();
  expect(header.getAllByRole('tab').map((t) => t.title)).toEqual([
    'Armor',
    'Weapons',
    'Details',
  ]);
  expect(tab('Weapons').querySelector('svg')).toHaveAttribute(
    'data-icon-name',
    'armament',
  );
  for (const button of header.getAllByRole('tab')) {
    expect(button).toHaveAccessibleName(button.title);
    expect(button).toHaveTextContent(/^$/);
    expect(button.querySelector('svg')).toBeInTheDocument();
  }
  const panel = screen.getByRole('tabpanel', { name: 'Armor' });
  expect(within(panel).getByTestId('location-armor-head')).toBeVisible();
  expect(screen.getByTestId('pilot-status')).not.toBeVisible();
  expect(screen.getByTestId('weapons-section')).not.toBeVisible();
  body.scrollTop = 140;
  tab('Armor').focus();
  fireEvent.keyDown(tab('Armor'), { key: 'ArrowRight' });
  expect(tab('Weapons')).toHaveFocus();
  expect(tab('Weapons')).toHaveAttribute('aria-controls', panel.id);
  expect(body.scrollTop).toBe(0);
  expect(panel).toHaveAccessibleName('Weapons');
  expect(screen.getByTestId('weapons-section')).toBeVisible();
  expect(screen.getByTestId('location-armor-head')).not.toBeVisible();
  fireEvent.keyDown(tab('Weapons'), { key: 'End' });
  expect(tab('Details')).toHaveFocus();
  expect(screen.getByTestId('pilot-status')).toBeVisible();
  expect(screen.getByTestId('movement-info')).toBeVisible();
  expect(screen.getByTestId('weapons-section')).not.toBeVisible();
  fireEvent.keyDown(tab('Details'), { key: 'Home' });
  expect(tab('Armor')).toHaveFocus();
  expect(screen.getByTestId('location-armor-head')).toBeVisible();
});

it('shows the full weapon and location on request without changing the accessible names', () => {
  render(<QuickView />);
  fireEvent.click(tab('Weapons'));
  const names = screen.getByRole('button', { name: 'Full Names' });
  const weapon = screen.getByTestId('weapon-name-pulse');
  const mount = screen.getByTestId('weapon-location-pulse');
  expect(weapon).toHaveTextContent('ER M Pulse Laser');
  expect(weapon).toHaveAttribute('title', 'ER Medium Pulse Laser');
  expect(
    screen.getByRole('rowheader', { name: 'ER Medium Pulse Laser' }),
  ).toBeVisible();
  expect(within(mount).getByText('RA')).toBeVisible();
  expect(mount).toHaveAccessibleName('Right Arm');
  fireEvent.click(names);
  expect(names).toHaveAttribute('aria-pressed', 'true');
  expect(weapon).toHaveTextContent('ER Medium Pulse Laser');
  expect(mount).toHaveTextContent(/^Right Arm$/);
  expect(
    screen.getByRole('rowheader', { name: 'ER Medium Pulse Laser' }),
  ).toBeVisible();
  fireEvent.click(names);
  expect(weapon).toHaveTextContent('ER M Pulse Laser');
  fireEvent.click(tab('Details'));
  expect(screen.queryByRole('button', { name: 'Full Names' })).toBeNull();
});

it('uses the existing trooper status for a platoon and explains its empty weapon list', () => {
  render(<QuickView infantry />);
  expect(tab('Status')).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByTestId('small-unit-count')).toHaveTextContent('22/28');
  expect(screen.queryByRole('tab', { name: 'Armor' })).toBeNull();
  fireEvent.click(tab('Weapons'));
  expect(screen.getByText('No weapons')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Full Names' })).toBeNull();
});
