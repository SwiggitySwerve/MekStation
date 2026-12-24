import { act, fireEvent, render, screen, within } from '@testing-library/react';
import * as fs from 'fs';
import * as path from 'path';
import React from 'react';

import type { IEquipmentItem } from '@/types/equipment';

import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  BattleArmorStoreContext,
  createNewBattleArmorStore,
} from '@/stores/useBattleArmorStore';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { BattleArmorChassisType } from '@/types/unit/PersonnelInterfaces';

import { BattleArmorSquadTab } from '../BattleArmorSquadTab';

jest.mock('../../equipment/EquipmentBrowser', () => ({
  EquipmentBrowser: () => <div />,
}));
jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

const laser = {
  id: 'ISBASmallLaser',
  name: 'ISBASmallLaser',
} as IEquipmentItem;

function mount(places: readonly BattleArmorLocation[] = []) {
  const store = createNewBattleArmorStore({ chassis: 'Limits', squadSize: 4 });
  places.forEach((place) => store.getState().addEquipment(laser, place));
  render(
    <BattleArmorStoreContext.Provider value={store}>
      <BattleArmorSquadTab />
    </BattleArmorStoreContext.Provider>,
  );
  return store;
}
const limits = () => within(screen.getByTestId('ba-weapon-limits'));
const row = (place: string) =>
  limits().getByRole('rowheader', { name: place }).closest('tr')!;

it('counts nothing as used until the catalog is loaded', () => {
  expect(getEquipmentRegistry().isReady()).toBe(false);
  mount([BattleArmorLocation.LEFT_ARM]);
  expect(row('Left Arm')).toHaveTextContent('– / 1');
});

describe('with the catalog', () => {
  beforeAll(() => getEquipmentRegistry().initialize());

  it('counts a weapon once it has a place, and says why Squad is not counted', () => {
    mount([BattleArmorLocation.SQUAD]);
    expect(row('Left Arm')).toHaveTextContent('0 / 1');
    expect(screen.getByTestId('ba-weapon-limits-squad-note')).toHaveTextContent(
      'Equipment set to Squad is not counted.',
    );
    fireEvent.change(screen.getByLabelText(/^Location of/), {
      target: { value: BattleArmorLocation.LEFT_ARM },
    });
    expect(row('Left Arm')).toHaveTextContent('1 / 1');
    expect(
      screen.queryByTestId('ba-weapon-limits-squad-note'),
    ).not.toBeInTheDocument();
  });

  it('marks only the place that is over its limit, in words too', () => {
    mount([BattleArmorLocation.LEFT_ARM, BattleArmorLocation.LEFT_ARM]);
    const over = within(row('Left Arm')).getByText('Over: 2 / 1');
    expect(over).toHaveClass('text-danger');
    expect(limits().getAllByText(/Over/)).toHaveLength(1);
  });

  it('shows the places the suit has', () => {
    const store = mount();
    expect(limits().queryByText('Turret')).not.toBeInTheDocument();
    act(() => store.getState().setTurretMount(true));
    expect(row('Turret')).toBeInTheDocument();
    expect(
      limits().getByText('Body includes the turret; both share one limit.'),
    ).toBeInTheDocument();
    act(() => store.setState({ chassisType: BattleArmorChassisType.QUAD }));
    expect(limits().queryByText('Left Arm')).not.toBeInTheDocument();
  });
});
