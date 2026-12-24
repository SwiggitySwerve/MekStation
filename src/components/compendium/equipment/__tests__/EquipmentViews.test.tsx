import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';

import {
  EquipmentGridView,
  EquipmentListView,
  EquipmentTableView,
  type EquipmentEntry,
} from '../EquipmentViews';

const mediumLaser: EquipmentEntry = {
  id: 'medium-laser',
  name: 'Medium Laser',
  category: EquipmentCategory.ENERGY_WEAPON,
  techBase: TechBase.INNER_SPHERE,
  rulesLevel: RulesLevel.STANDARD,
  weight: 1,
  criticalSlots: 1,
  damage: 5,
  heat: 3,
  ranges: { minimum: 0, short: 3, medium: 6, long: 9 },
};

it('says in every view that only battle armor carries an item', () => {
  const equipment = [
    { ...mediumLaser, allowedUnitTypes: ['Battle Armor'] },
    { ...mediumLaser, id: 'other' },
  ];
  for (const View of [
    EquipmentGridView,
    EquipmentListView,
    EquipmentTableView,
  ]) {
    const { unmount } = render(<View equipment={equipment} />);
    expect(screen.getAllByText('Battle Armor')).toHaveLength(1);
    unmount();
  }
});

describe('EquipmentViews links', () => {
  it('renders the table name cell as a detail anchor', () => {
    render(<EquipmentTableView equipment={[mediumLaser]} />);

    const link = screen.getByRole('link', {
      name: /open medium laser equipment details/i,
    });
    expect(link).toHaveAttribute('href', '/compendium/equipment/medium-laser');
    expect(link).toHaveAttribute(
      'data-testid',
      'equipment-table-link-medium-laser',
    );
  });

  it('activates the table detail link from the keyboard', async () => {
    const user = userEvent.setup();
    render(<EquipmentTableView equipment={[mediumLaser]} />);

    const link = screen.getByRole('link', {
      name: /open medium laser equipment details/i,
    });
    const clickSpy = jest.fn();
    link.addEventListener('click', (event) => {
      event.preventDefault();
      clickSpy();
    });

    link.focus();
    await user.keyboard('{Enter}');

    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('keeps grid and list cards as detail anchors', () => {
    const { rerender } = render(
      <EquipmentGridView equipment={[mediumLaser]} />,
    );

    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      '/compendium/equipment/medium-laser',
    );

    rerender(<EquipmentListView equipment={[mediumLaser]} />);

    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      '/compendium/equipment/medium-laser',
    );
  });
});

describe('EquipmentViews weapon facts', () => {
  const lrm: EquipmentEntry = {
    ...mediumLaser,
    id: 'lrm-20',
    name: 'LRM 20',
    damage: '1/missile',
    heat: 6,
    ranges: { minimum: 6, short: 7, medium: 14, long: 21 },
    ammoPerTon: 6,
  };

  it('fills a weapon row of the table', () => {
    render(<EquipmentTableView equipment={[lrm]} />);

    const headers = screen.getAllByRole('columnheader');
    const cells = screen.getAllByRole('cell');
    const cell = (header: string) =>
      cells[headers.findIndex((one) => one.textContent === header)]
        ?.textContent;
    expect(cell('Damage')).toBe('1/missile');
    expect(cell('Heat')).toBe('6');
    expect(cell('Min Range')).toBe('6');
    expect(cell('Range (S/M/L)')).toBe('7/14/21');
    expect(cell('Shots/Ton')).toBe('6');
  });

  it.each([EquipmentGridView, EquipmentListView])(
    'gives damage and range on a card and in a list row',
    (View) => {
      render(<View equipment={[lrm]} />);

      const text = screen.getByRole('link').textContent;
      expect(text).toContain('1/missile dmg');
      expect(text).toContain('7/14/21 range');
    },
  );
});
