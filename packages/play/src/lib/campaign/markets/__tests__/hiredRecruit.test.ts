import { medicineTarget } from '@/lib/campaign/personnel/supportSkills';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { recruitRosterEntry } from '../hiredRecruit';

it.each([
  [MarketExperienceLevel.GREEN, 10],
  [MarketExperienceLevel.REGULAR, 8],
  [MarketExperienceLevel.VETERAN, 7],
  [MarketExperienceLevel.ELITE, 6],
])('a hired %s doctor heals on %d or more', (experienceLevel, target) => {
  const doctor = recruitRosterEntry(
    {
      id: 'offer-1',
      name: 'Dr. Ward',
      role: CampaignPersonnelRole.DOCTOR,
      skills: { technician: 4 },
      experienceLevel,
    },
    new Date('3025-01-01T00:00:00Z'),
  );
  expect(medicineTarget(doctor, null)).toBe(target);
});

it('leaves a doctor from an older save at the Medicine they had', () => {
  const { experienceLevel: _none, ...old } = recruitRosterEntry(
    {
      id: 'offer-1',
      name: 'Dr. Ward',
      role: CampaignPersonnelRole.DOCTOR,
      skills: {},
      experienceLevel: MarketExperienceLevel.GREEN,
    },
    new Date('3025-01-01T00:00:00Z'),
  );
  expect(medicineTarget(old, null)).toBe(7);
});
