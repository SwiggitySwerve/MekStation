import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React, { useRef, useState } from 'react';

import {
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoSession,
  createDemoWeapons,
} from '@/__fixtures__/gameplay';
import { GameSide } from '@/types/gameplay';

import { SheetHosts } from '../compactBattle/SheetNavigation';
import { RecordSheetDisplay } from '../RecordSheetDisplay';
import { OWN, platoonState } from './smallUnits.fixtures';

function QuickView({ infantry = false }: { readonly infantry?: boolean }) {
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
                : createDemoSession().currentState.units[OWN]
            }
            maxArmor={createDemoMaxArmor()[OWN]}
            maxStructure={createDemoMaxStructure()[OWN]}
            weapons={
              infantry
                ? []
                : [
                    {
                      ...createDemoWeapons()[OWN][0],
                      id: 'pulse',
                      name: 'ER Medium Pulse Laser',
                      location: 'right_arm',
                      ammoRemaining: undefined,
                    },
                  ]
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
  for (const button of header.getAllByRole('tab')) {
    expect(button).toHaveAccessibleName(button.title);
    expect(button).toHaveTextContent(/^$/);
    expect(button.querySelector('svg')).toBeInTheDocument();
  }
  const panel = screen.getByRole('tabpanel', { name: 'Armor' });
  expect(within(panel).getByTestId('location-row-head')).toBeVisible();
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
  expect(screen.getByTestId('location-row-head')).not.toBeVisible();
  fireEvent.keyDown(tab('Weapons'), { key: 'End' });
  expect(tab('Details')).toHaveFocus();
  expect(screen.getByTestId('pilot-status')).toBeVisible();
  expect(screen.getByTestId('movement-info')).toBeVisible();
  expect(screen.getByTestId('weapons-section')).not.toBeVisible();
  fireEvent.keyDown(tab('Details'), { key: 'Home' });
  expect(tab('Armor')).toHaveFocus();
  expect(screen.getByTestId('location-row-head')).toBeVisible();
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
