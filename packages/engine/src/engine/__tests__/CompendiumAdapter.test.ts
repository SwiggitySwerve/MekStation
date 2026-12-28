import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import './CompendiumAdapter.test-helpers';
import htm35x from '../../../../../public/data/units/battlemechs/5-civil-war/standard/Hatamoto-Kaeru HTM-35X.json';
import sdt1a from '../../../../../public/data/units/battlemechs/6-dark-age/standard/Spindrift Aquatic SecurityMech SDT-1A.json';
import atae70 from '../../../../../public/data/units/battlemechs/6-dark-age/standard/Uni ATAE-70 ArtilleryMech.json';
import { adaptUnitFromData } from '../adapters/CompendiumAdapter';

describe('stock units with corrected catalog entries', () => {
  const adapt = (unit: unknown) => adaptUnitFromData(unit as IFullUnit);

  it.each([htm35x, sdt1a])(
    'gives the $model, which has no jump jet, no jump MP',
    (unit) => {
      expect(adapt(unit).jumpMP).toBe(0);
    },
  );

  it('brings the Uni ATAE-70 ArtilleryMech into battle with its one Thumper', () => {
    const guns = adapt(atae70).weapons.filter(({ id }) => /thumper/i.test(id));
    expect(guns).toHaveLength(1);
  });
});
