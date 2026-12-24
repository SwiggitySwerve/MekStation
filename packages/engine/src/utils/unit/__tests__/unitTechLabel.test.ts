import { mapRawIndexEntry } from '@/services/units/unitIndexMapper';
import { TechBase } from '@/types/enums/TechBase';

import { unitTechFields, unitTechLabel } from '../unitTechLabel';

describe('unitTechLabel', () => {
  // Saved rows store the contract tag, older ones the display value.
  it.each([
    ['CLAN', TechBase.CLAN],
    ['Clan', TechBase.CLAN],
    ['INNER_SPHERE', TechBase.INNER_SPHERE],
    ['Inner Sphere', TechBase.INNER_SPHERE],
    ['MIXED', 'Mixed'],
    ['Mixed (Clan Chassis)', 'Mixed'],
  ])('labels a unit stored as %s as %s', (raw, label) => {
    expect(unitTechLabel(unitTechFields(raw))).toBe(label);
  });

  it('labels a mixed catalog unit Mixed in the unit list', () => {
    const entry = mapRawIndexEntry({
      id: 'atlas-c',
      chassis: 'Atlas',
      model: 'C',
      tonnage: 100,
      techBase: 'MIXED',
      year: 3050,
      role: 'Juggernaut',
      path: 'x.json',
    } as Parameters<typeof mapRawIndexEntry>[0]);
    expect(entry && unitTechLabel(entry)).toBe('Mixed');
  });
});
