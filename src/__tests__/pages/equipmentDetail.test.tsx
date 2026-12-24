import { render, screen } from '@testing-library/react';

import EquipmentDetailPage from '@/pages/compendium/equipment/[id]';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';

jest.mock('next/router', () => ({
  useRouter: () => ({ query: { id: 'the-item' }, pathname: '/' }),
}));

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

const lrm20: IEquipmentItem = {
  id: 'lrm-20',
  name: 'LRM 20',
  category: EquipmentCategory.MISSILE_WEAPON,
  techBase: TechBase.INNER_SPHERE,
  rulesLevel: RulesLevel.STANDARD,
  weight: 10,
  criticalSlots: 5,
  costCBills: 250000,
  battleValue: 181,
  introductionYear: 2300,
  damage: '1/missile',
  heat: 6,
  ranges: { minimum: 6, short: 7, medium: 14, long: 21 },
  ammoPerTon: 6,
};

async function open(item: IEquipmentItem) {
  global.fetch = jest.fn().mockResolvedValue({
    json: async () => ({ success: true, data: item }),
  });
  render(<EquipmentDetailPage />);
  await screen.findByRole('heading', { level: 1, name: item.name });
}

const value = (label: string) =>
  screen.getByText(label).nextSibling?.textContent;

it('shows what a weapon does: damage, heat, ranges and shots', async () => {
  await open(lrm20);

  expect(value('Damage')).toBe('1 per missile, 20 if all 20 hit');
  expect(value('Heat')).toBe('6');
  expect(value('Minimum')).toBe('6 hexes');
  expect(value('Short')).toBe('7 hexes');
  expect(value('Medium')).toBe('14 hexes');
  expect(value('Long')).toBe('21 hexes');
  expect(value('Shots per Ton')).toBe('6');
});

it('leaves combat facts off equipment that is no weapon', async () => {
  const { damage: _damage, ranges: _ranges, heat: _heat, ...probe } = lrm20;
  await open({ ...probe, name: 'Beagle Active Probe' });

  expect(screen.queryByText('Combat Stats')).not.toBeInTheDocument();
  expect(screen.getByText('Physical Properties')).toBeInTheDocument();
});

it('does not call the size of a melee weapon zero', async () => {
  await open({
    ...lrm20,
    id: 'hatchet',
    name: 'Hatchet',
    weight: 0,
    criticalSlots: 0,
    costCBills: 0,
    battleValue: 0,
    damage: 'Variable',
    heat: 0,
    ranges: undefined,
    ammoPerTon: undefined,
    variableEquipmentId: 'hatchet',
  });

  expect(value('Damage')).toBe("4 to 20, by the tonnage of the 'Mech");
  expect(value('Weight')).toBe('Varies by Unit');
  expect(screen.queryByText('Short')).not.toBeInTheDocument();
});
