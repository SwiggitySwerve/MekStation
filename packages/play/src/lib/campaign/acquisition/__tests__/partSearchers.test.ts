/**
 * Who may look for parts and in which order. MekHQ e7adc2c6f
 * ForceHumanResources.java:1724-1788 and ProcurementPersonnelPick.java.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel as Level } from '@/types/campaign/markets/marketTypes';

import { noSearcherAdvice, partSearchers } from '../partSearchers';

const person = (
  pilotName: string,
  primaryRole: Role,
  experienceLevel: Level,
  rest: Partial<ICampaignRosterEntry> = {},
) =>
  ({
    pilotName,
    primaryRole,
    experienceLevel,
    status: CampaignPilotStatus.Active,
    ...rest,
  }) as ICampaignRosterEntry;

const ROSTER = [
  person('Elite Tech', Role.MEK_TECH, Level.ELITE),
  person('Green Tech', Role.TECH, Level.GREEN),
  person('Admin', Role.ADMIN_LOGISTICS, Level.VETERAN),
  person('Tech Clerk', Role.AERO_TEK, Level.REGULAR, {
    secondaryRole: Role.ADMIN_HR,
  }),
  person('Pilot Clerk', Role.PILOT, Level.ELITE, {
    secondaryRole: Role.ADMIN_HR,
  }),
  person('Wounded Tech', Role.TECH, Level.ELITE, {
    status: CampaignPilotStatus.Wounded,
  }),
];

const found = (options: Partial<ICampaignOptions>, roster = ROSTER) =>
  partSearchers({ ...createDefaultCampaignOptions(), ...options }, roster).map(
    ({ person: who, searches }) => [who?.name, who?.target, searches],
  );

describe('part searchers', () => {
  it('uses each technician on duty, the least skilled first', () => {
    expect(found({ partSearchSkill: 'anyTech' })).toEqual([
      ['Green Tech', 8, Infinity],
      ['Tech Clerk', 6, Infinity],
      ['Elite Tech', 4, Infinity],
    ]);
  });

  it('uses administrators for Administration, a second job at Green', () => {
    expect(found({ partSearchSkill: 'administration' })).toEqual([
      ['Tech Clerk', 7, Infinity],
      ['Pilot Clerk', 7, Infinity],
      ['Admin', 4, Infinity],
    ]);
  });

  it('adds two to the number for Negotiation and caps each person', () => {
    expect(
      found({ partSearchSkill: 'negotiation', maxAcquisitions: 2 }),
    ).toEqual([
      ['Tech Clerk', 9, 2],
      ['Pilot Clerk', 9, 2],
      ['Admin', 6, 2],
    ]);
  });

  it('can leave the search to administrators', () => {
    expect(
      found({
        partSearchSkill: 'anyTech',
        partSearchPeople: 'administrators',
      }),
    ).toEqual([['Tech Clerk', 6, Infinity]]);
  });

  it('pools the searches when nobody is named', () => {
    expect(found({ partSearchSkill: 'nobody', maxAcquisitions: 2 })).toEqual([
      [undefined, undefined, 4],
    ]);
  });

  it.each([
    ['anyTech', 'support', 'a technician'],
    ['anyTech', 'administrators', 'whose second job is administration'],
    ['negotiation', 'support', 'an administrator'],
  ] as const)(
    'finds none for %s by %s and says to hire %s',
    (partSearchSkill, partSearchPeople, who) => {
      const options = { partSearchSkill, partSearchPeople };
      expect(found(options, [ROSTER[5]])).toEqual([]);
      expect(
        noSearcherAdvice({ ...createDefaultCampaignOptions(), ...options }),
      ).toContain(who);
    },
  );
});
