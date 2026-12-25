import { render, screen } from '@testing-library/react';
import React from 'react';

import { BattleArmorDiagram } from '@/components/customizer/battlearmor/BattleArmorDiagram';
import {
  type BattleArmorStore,
  useBattleArmorStore,
} from '@/stores/useBattleArmorStore';
import {
  BattleArmorChassisType,
  BattleArmorWeightClass,
} from '@/types/unit/PersonnelInterfaces';

jest.mock('@/stores/useBattleArmorStore');
const mockUseBattleArmorStore = useBattleArmorStore as jest.MockedFunction<
  typeof useBattleArmorStore
>;

// The suit's own armor counts, not the most its weight class may carry.
it.each([
  [BattleArmorWeightClass.LIGHT, 8, 4, '32'],
  [BattleArmorWeightClass.HEAVY, 4, 6, '24'],
])(
  'shows a %s squad its armor per trooper and total as numbers',
  (weightClass, armorPerTrooper, squadSize, total) => {
    mockUseBattleArmorStore.mockImplementation((selector) =>
      selector({
        squadSize,
        armorPerTrooper,
        weightClass,
        chassisType: BattleArmorChassisType.BIPED,
      } as unknown as BattleArmorStore),
    );
    render(<BattleArmorDiagram />);
    expect(screen.getAllByRole('term').map((el) => el.textContent)).toEqual([
      'Armor per Trooper',
      'Total',
    ]);
    expect(
      screen.getAllByRole('definition').map((el) => el.textContent),
    ).toEqual([String(armorPerTrooper), total]);
    expect(screen.getByText(`Biped • ${squadSize} troopers`)).toBeVisible();
  },
);
