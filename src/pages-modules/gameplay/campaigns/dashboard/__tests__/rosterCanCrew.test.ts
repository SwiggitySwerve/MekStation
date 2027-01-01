/** The dashboard's advice against what the assignment itself accepts. */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { isTradeOffered } from '@/lib/campaign/markets/personnelMarket';
import { CREW_TRADES } from '@/lib/campaign/personnel/tradeTraining';
import { assignCampaignPilot } from '@/stores/campaign/campaignPilotAssignment';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPilotStatus as Status } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';

import { rosterCanCrew } from '../rosterCanCrew';

const roster = () => useCampaignRosterStore.getState();

/** The advice for one unit of this trade, and whether Ann could be assigned. */
function adviceAndAssignment(
  crewRole: Role | undefined,
  person: Partial<ICampaignRosterEntry>,
): [boolean, boolean] {
  const store = useCampaignStore().getState();
  store.createCampaign('Patrol', 'mercenary');
  store.updateCampaign({
    unitMaxStates: {
      one: {
        unitId: 'one',
        maxArmorPerLocation: {},
        maxStructurePerLocation: {},
        maxAmmoPerBin: {},
        ...(crewRole && { crewRole }),
      },
    },
  });
  const campaign = useCampaignStore().getState().campaign!;
  roster().reset();
  roster().initRoster(campaign.id);
  roster().addUnit({
    unitId: 'one',
    unitRef: 'atlas-as7-d',
    unitName: 'Atlas',
    chassisVariant: 'AS7-D',
    readiness: 'Ready',
  });
  roster().addPilot({
    pilotId: 'ann',
    pilotName: 'Ann',
    status: Status.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate: new Date('3025-01-01T00:00:00Z'),
    primaryRole: Role.PILOT,
    rankIndex: 0,
    ...person,
  });
  return [
    rosterCanCrew(roster().units[0], campaign, roster().pilots),
    assignCampaignPilot('one', 'ann').applied,
  ];
}

afterEach(() => {
  roster().reset();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  window.localStorage.clear();
});

it.each<[string, Role | undefined, Partial<ICampaignRosterEntry>, boolean]>([
  ['a fit pilot', Role.PILOT, {}, true],
  ['the dead', Role.PILOT, { status: Status.KIA }, false],
  ['the missing', Role.PILOT, { status: Status.MIA }, false],
  ['the wounded', Role.PILOT, { status: Status.Wounded }, false],
  ['someone on leave', Role.PILOT, { status: Status.OnLeave }, false],
  ['someone who left', Role.PILOT, { departureReason: 'retired' }, false],
  ['a driver', Role.PILOT, { primaryRole: Role.VEHICLE_DRIVER }, false],
  [
    'a driver whose second job is the trade',
    Role.PILOT,
    { primaryRole: Role.VEHICLE_DRIVER, secondaryRole: Role.PILOT },
    true,
  ],
  ['a pilot, for a tank', Role.VEHICLE_DRIVER, {}, false],
  ['a doctor', undefined, { primaryRole: Role.DOCTOR }, false],
  [
    'a driver, for a unit of unknown trade',
    undefined,
    { primaryRole: Role.VEHICLE_DRIVER },
    true,
  ],
])('agrees with the assignment about %s', (_who, trade, person, fits) => {
  expect(adviceAndAssignment(trade, person)).toEqual([fits, fits]);
});

it('keeps to the roster for a trade nobody applies with, while somebody can learn it', () => {
  // Not yet assignable, but hiring would never bring a LAM pilot.
  expect(adviceAndAssignment(Role.LAM_PILOT, {})).toEqual([true, false]);
  // Without a fit student the first step is to hire one.
  expect(adviceAndAssignment(Role.LAM_PILOT, { status: Status.KIA })[0]).toBe(
    false,
  );
  expect(
    adviceAndAssignment(Role.LAM_PILOT, { primaryRole: Role.DOCTOR })[0],
  ).toBe(false);
});

it('knows which crew trades never apply', () => {
  const missing = (campaignType: CampaignType) =>
    CREW_TRADES.filter((trade) => !isTradeOffered({ campaignType }, trade));
  const learned = [
    Role.LAM_PILOT,
    Role.VEHICLE_CREW_NAVAL,
    Role.PROTOMEK_PILOT,
  ];
  expect(new Set(missing(CampaignType.MERCENARY))).toEqual(new Set(learned));
  expect(new Set(missing(CampaignType.CLAN))).toEqual(
    new Set([...learned, Role.CONVENTIONAL_AIRCRAFT_PILOT]),
  );
});
