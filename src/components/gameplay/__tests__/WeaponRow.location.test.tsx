/**
 * The live record sheet's weapon Loc column shows familiar record-sheet
 * location codes (`RA`, `LTR`, `FLL`) with the full name for assistive tech
 * and hover, never internal ids such as `right_arm`. Labels come from the
 * same owners as the sheet's armor rows (`hitLocation` display names, the
 * quad-leg placement and `damageLocationShortLabel`); a location those owners
 * do not know (vehicle or other families) is shown as its source string, so
 * no context is invented or lost.
 */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';

import type { IWeaponStatus } from '@/types/gameplay';

import { WeaponRow } from '@/components/gameplay/WeaponRow';

import type { WeaponNameMode } from '../weaponDisplayName';

import { damageLocationShortLabel } from '../effects/damageEffectHelpers';
import { recordSheetWeaponLocationLabels } from '../recordSheetLiveFacts';
import { WeaponTable } from '../RecordSheetPanels.sections';
import { renderSheet } from './recordSheetBody.test-helpers';

function weapon(location: string): IWeaponStatus {
  return {
    id: 'w',
    name: 'Medium Laser',
    location,
    destroyed: false,
    firedThisTurn: false,
    heat: 3,
    damage: 5,
    ranges: { short: 3, medium: 6, long: 9 },
  };
}

describe('recordSheetWeaponLocationLabels', () => {
  it.each([
    ['right_arm', false, 'RA', 'Right Arm'],
    ['left_torso', false, 'LT', 'Left Torso'],
    ['head', false, 'HD', 'Head'],
    ['center_leg', false, 'CL', 'Center Leg'],
    ['center_torso_rear', false, 'CTR', 'Center Torso (Rear)'],
    ['left_arm', true, 'FLL', 'Front Left Leg'],
    ['right_leg', true, 'RRL', 'Rear Right Leg'],
    ['left_torso', true, 'LT', 'Left Torso'],
  ])('labels %s (quad=%s) as %s / %s', (location, isQuad, short, full) => {
    expect(recordSheetWeaponLocationLabels(location, isQuad)).toEqual({
      short,
      full,
    });
  });

  it('names a vehicle location an attack can aim at', () => {
    expect(recordSheetWeaponLocationLabels('left_side', false)).toEqual({
      short: 'Left Side',
      full: 'Left Side',
    });
  });

  it.each(['Turret 2', 'Rear Left Sponson Turret', 'RT'])(
    'shows the unknown location %s as its source string',
    (location) => {
      expect(recordSheetWeaponLocationLabels(location, false)).toEqual({
        short: location,
        full: location,
      });
    },
  );
});

it.each([
  [1200, false, 'text-tactical-text'],
  [301, false, 'text-tactical-text'],
  [300, true, 'text-tactical-primary'],
  [0, true, 'text-tactical-danger'],
] as const)(
  'keeps %i rounds and the correct warning with the mount',
  (remaining, low, color) => {
    render(
      <WeaponRow
        weapon={{
          ...weapon('left_arm'),
          ammoRemaining: remaining,
          ammoMax: 1200,
        }}
      />,
    );
    const count = screen.getByTestId('weapon-ammo-w');
    expect(count).toHaveTextContent(`Ammo ${remaining}/1200`);
    expect(count).toHaveAttribute('data-ammo-low', String(low));
    expect(count).toHaveClass(color);
  },
);

it('keeps the machine gun and its ammunition together with the full name available', () => {
  const gun = {
    ...weapon('left_arm'),
    name: 'Machine Gun',
    ammoRemaining: 200,
    ammoMax: 200,
  };
  const { rerender } = render(<WeaponRow weapon={gun} names="compact" />);
  const label = screen.getByTestId('weapon-name-w');
  expect(label).toHaveTextContent(/^MG$/);
  expect(label).toHaveAttribute('title', 'Machine Gun');
  expect(screen.getByRole('rowheader')).toHaveAccessibleName(
    'Machine Gun Ammo 200/200',
  );
  rerender(<WeaponRow weapon={gun} names="full" />);
  expect(label).toHaveTextContent(/^Machine Gun$/);
  expect(screen.getByTestId('weapon-ammo-w')).toHaveTextContent('Ammo 200/200');
});

it.each(['compact', 'full'] as const)(
  'keeps all 13 mounts readable with %s names, including disabled weapons',
  (names) => {
    const mounts = Array.from({ length: 13 }, (_, index) => ({
      ...weapon('Rear Left Sponson Turret'),
      id: String(index),
      name: 'UncataloguedLongBarrelWeapon',
      jammed: index === 0,
      destroyed: index === 1,
      ammoRemaining: 1200 - index,
      ammoMax: 1200,
    }));
    render(<WeaponTable weapons={mounts} names={names} hidden={false} />);
    const rows = screen.getAllByRole('row');
    expect(rows).toHaveLength(14);
    expect(within(rows[0]).getAllByRole('columnheader')).toHaveLength(5);
    for (const [index, row] of rows.slice(1).entries()) {
      expect(row.className).not.toMatch(/\bopacity-/);
      const reading = within(row);
      expect(reading.getByRole('rowheader')).toHaveAccessibleName(
        /UncataloguedLongBarrelWeapon/,
      );
      expect(reading.getByRole('img')).toHaveAccessibleName(
        `Ammo ${1200 - index}/1200`,
      );
      expect(
        reading.getAllByRole('cell').map((cell) => cell.textContent),
      ).toEqual(['Rear Left Sponson Turret', '3', '5', '3/6/9']);
    }
    expect(within(rows[1]).getByText('Jammed')).toBeVisible();
    expect(within(rows[2]).getByText('Destroyed')).toBeVisible();
  },
);

it('keeps the warning with the full name and the ammo in the same row header', () => {
  const cannon = {
    ...weapon('center_torso_rear'),
    name: 'Rotary Autocannon With Extended Barrel',
    jammed: true,
    ammoRemaining: 2,
    ammoMax: 20,
  };
  const view = (names: WeaponNameMode) => (
    <WeaponRow weapon={cannon} names={names} />
  );
  const { rerender } = render(view('full'));
  const header = screen.getByRole('rowheader');
  const title = within(header).getByText(cannon.name).parentElement!;
  expect(within(title).getByText('Jammed')).toBeVisible();
  expect(within(title).queryByRole('img')).toBeNull();
  expect(within(header).getByRole('img')).toHaveAccessibleName('Ammo 2/20');
  const location = screen.getByTestId('weapon-location-w');
  expect(location).toHaveTextContent(/^Center Torso \(Rear\)$/);
  rerender(view('compact'));
  const code = damageLocationShortLabel(cannon.location);
  expect(code).toBeTruthy();
  expect(within(location).getByText(code!)).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  expect(location).toHaveAttribute('title', 'Center Torso (Rear)');
  expect(location).toHaveAccessibleName('Center Torso (Rear)');
});

it('keeps a single complete reading when a jammed mount is low on ammunition', () => {
  const cannon = {
    ...weapon('right_arm'),
    name: 'Rotary AC/5',
    jammed: true,
    ammoRemaining: 2,
    ammoMax: 20,
  };
  const table = (names?: WeaponNameMode) => (
    <WeaponTable weapons={[cannon]} names={names} hidden={false} />
  );
  const { rerender } = render(table('compact'));
  const section = screen.getByTestId('weapons-section');
  expect(section).toHaveAttribute('data-compact-names');
  const row = screen.getByTestId('weapon-row-w');
  expect(within(row).getByRole('rowheader')).toHaveAccessibleName(
    'Rotary AC/5 Jammed Ammo 2/20',
  );
  const ammo = within(row).getByTestId('weapon-ammo-w');
  expect(ammo).toHaveAttribute('data-ammo-low', 'true');
  expect(ammo.querySelector('[data-icon-name="ammo"]')).toBeInTheDocument();
  expect(ammo.querySelector('[data-ammo-capacity]')).toHaveTextContent(
    /^\/20$/,
  );
  const cells = within(row).getAllByRole('cell');
  expect(cells[0]).toHaveAccessibleName('Right Arm');
  expect(cells.slice(1).map((cell) => cell.textContent)).toEqual([
    '3',
    '5',
    '3/6/9',
  ]);
  rerender(table('full'));
  expect(section).not.toHaveAttribute('data-compact-names');
  expect(section).toHaveAttribute('data-full-names');
  expect(within(row).getByTestId('weapon-location-w')).toHaveTextContent(
    /^Right Arm$/,
  );
  expect(ammo).toHaveTextContent(/^Ammo 2\/20$/);
  rerender(table());
  expect(section).not.toHaveAttribute('data-compact-names');
  expect(section).not.toHaveAttribute('data-full-names');
});

it('keeps the map-sheet range, loss and empty counter together on a wide reading', () => {
  render(
    <WeaponRow
      names="compact"
      weapon={{
        ...weapon('turret'),
        name: 'Long Tom',
        destroyed: true,
        jammed: true,
        ammoRemaining: 0,
        ammoMax: 5,
      }}
    />,
  );
  expect(screen.getByRole('row')).toHaveAttribute('data-map-sheets');
  expect(screen.getByRole('rowheader')).toHaveAccessibleName(
    'Long Tom Destroyed Ammo 0/5',
  );
  expect(screen.getByTestId('weapon-ammo-w')).toHaveAttribute(
    'data-ammo-low',
    'true',
  );
  expect(screen.getByTestId('weapon-range-w')).toHaveTextContent(/map sheets$/);
});

describe('WeaponRow location cell', () => {
  it('expands the tripod code without losing the full spoken name or tooltip', () => {
    const mount = weapon('center_leg');
    const { rerender } = render(<WeaponRow weapon={mount} names="compact" />);
    const cell = screen.getByTestId('weapon-location-w');
    expect(within(cell).getByText('CL')).toHaveAttribute('aria-hidden', 'true');
    expect(cell).toHaveAttribute('title', 'Center Leg');
    expect(cell).toHaveAccessibleName('Center Leg');
    rerender(<WeaponRow weapon={mount} names="full" />);
    expect(cell).toHaveTextContent(/^Center Leg$/);
  });

  it('shares one code and full accessible name across both layouts', () => {
    render(<WeaponRow weapon={weapon('right_arm')} />);
    const cell = screen.getByTestId(/^weapon-location-/);
    expect(cell).toHaveAttribute('data-location', 'right_arm');
    expect(cell).toHaveAttribute('title', 'Right Arm');
    expect(cell).not.toHaveTextContent('right_arm');
    expect(within(cell).getByText('RA')).toHaveAttribute('aria-hidden', 'true');
    expect(within(cell).getByText('Right Arm')).toHaveClass('sr-only');
  });

  it('labels quad legs from the quad placement', () => {
    render(<WeaponRow weapon={weapon('left_arm')} isQuad />);
    const cell = screen.getByTestId('weapon-location-w');
    expect(cell).toHaveAttribute('data-location', 'left_arm');
    expect(within(cell).getByText('FLL')).toBeInTheDocument();
    expect(within(cell).getByText('Front Left Leg')).toHaveClass('sr-only');
  });

  it('keeps the whole unknown vehicle location available without hovering', () => {
    const location = 'Rear Left Sponson Turret';
    render(<WeaponRow weapon={weapon(location)} />);
    const cell = screen.getByTestId('weapon-location-w');
    expect(cell).toHaveTextContent(location);
    expect(cell).toHaveAttribute('title', location);
    expect(cell).toHaveAttribute('data-location', location);
    expect(cell).not.toHaveClass('truncate');
    expect(within(cell).queryByText(location)).not.toHaveAttribute(
      'aria-hidden',
    );
  });
});

describe('live record sheet weapon locations', () => {
  it('never shows internal location ids in the weapons section', () => {
    renderSheet();
    const section = screen.getByTestId('weapons-section');
    expect(section.textContent).not.toMatch(/[a-z]+_[a-z]+/);
    const cell = screen.getByTestId('weapon-location-weapon-1');
    expect(cell).toHaveAttribute('data-location', 'right_torso');
    expect(within(cell).getByText('RT')).toBeInTheDocument();
    expect(within(cell).getByText('Right Torso')).toHaveClass('sr-only');
  });

  it("labels a quad unit's arm-slot weapon as a front leg", () => {
    renderSheet({ isQuad: true }, [weapon('left_arm')]);
    const cell = screen.getByTestId('weapon-location-w');
    expect(cell).toHaveAttribute('data-location', 'left_arm');
    expect(within(cell).getByText('FLL')).toBeInTheDocument();
    expect(within(cell).getByText('Front Left Leg')).toHaveClass('sr-only');
  });
});
