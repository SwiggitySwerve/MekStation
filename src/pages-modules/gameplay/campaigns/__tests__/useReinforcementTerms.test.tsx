/** A guest cannot read the pilots who command, and shows the host's numbers. */
import { renderHook } from '@testing-library/react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { createContract } from '@/types/campaign/Mission';
import { CampaignParticipationSchema } from '@/types/multiplayer/Protocol';

import {
  useArrivalsToTell,
  useReinforcementTerms,
} from '../useReinforcementTerms';

const AT = '3025-01-01T00:00:00.000Z';
const BATTLE = { id: 'scn-1', forceId: 'alpha' } as IContractBattle;

const person = (pilotId: string, skills: Partial<ICampaignRosterEntry> = {}) =>
  ({
    pilotId,
    pilotName: pilotId,
    rankIndex: 0,
    status: CampaignPilotStatus.Active,
    ...skills,
  }) as ICampaignRosterEntry;

// Equal ranks: only the vault says that the second of each lance commands it.
const PILOTS = [
  person('alpha-1'),
  person('alpha-2', { strategy: 4 }),
  person('bravo-1'),
  person('bravo-2', { tactics: 5 }),
];
const UNITS = PILOTS.map(({ pilotId }) => ({ unitId: pilotId, pilotId }));
const VETERANS = new Map(
  ['alpha-2', 'bravo-2'].map((id) => [
    id,
    { id, skills: { gunnery: 2, piloting: 3 } } as IPilot,
  ]),
);

let vault: ReadonlyMap<string, IPilot>;
jest.mock('../ForceCommand', () => ({
  useCommandRoster: () => ({
    units: UNITS,
    pilots: PILOTS,
    vaultPilot: (id: string) => vault.get(id) ?? null,
  }),
}));

function campaignOf(
  coopSession: ICampaign['coopSession'],
  reinforcementsArriveLater = true,
): ICampaign {
  const contract = createContract({
    id: 'contract-1',
    name: 'Border Raid',
    employerId: 'Davion',
    targetId: 'Kurita',
  });
  return {
    ...createCampaign('Gray Dawn', 'mercenary', { reinforcementsArriveLater }),
    coopSession,
    missions: new Map([[contract.id, contract]]),
    forces: new Map(
      ['alpha', 'bravo'].map((id) => [
        id,
        {
          id,
          name: id,
          subForceIds: [],
          unitIds: [`${id}-1`, `${id}-2`],
          forceType: ForceRole.STANDARD,
          formationLevel: FormationLevel.LANCE,
          createdAt: AT,
          updatedAt: AT,
        },
      ]),
    ),
  };
}

const HOST = campaignOf(createHostCoopSession('ABC234', 'match-1'));
const GUEST = campaignOf(createGuestCoopSession('match-1', 'ABC234'));

const toldBy = (campaign: ICampaign, chosen = true) =>
  renderHook(() => useArrivalsToTell(campaign, 'contract-1', BATTLE, chosen))
    .result.current;

const shownTo = (campaign: ICampaign, told?: ReturnType<typeof toldBy>) => {
  const { terms } = renderHook(() =>
    useReinforcementTerms(campaign, 'contract-1', BATTLE, [], true, told),
  ).result.current;
  return { sooner: terms?.sooner, chances: terms?.chancesOf('bravo') };
};

it('shows a guest the chances and the turns of the host', () => {
  vault = VETERANS;
  const host = shownTo(HOST);
  const told = toldBy(HOST);
  expect(host.sooner).toBe(4);
  expect(Object.keys(told?.chances ?? {})).toEqual(['bravo']);

  vault = new Map();
  expect(shownTo(GUEST)).not.toEqual(host);
  const frame = CampaignParticipationSchema.parse({
    kind: 'CampaignParticipation',
    matchId: 'match-1',
    ts: AT,
    playerId: 'host',
    later: told,
    participation: { missionId: 'contract-1', choice: 'deploy' },
  });
  expect(shownTo(GUEST, frame.later)).toEqual(host);
});

it('tells nothing when all start on the map, and nothing from a guest', () => {
  vault = VETERANS;
  expect(toldBy(HOST, false)).toBeUndefined();
  expect(toldBy(GUEST)).toBeUndefined();
  expect(
    toldBy(campaignOf(createHostCoopSession('ABC234', 'match-1'), false)),
  ).toBeUndefined();
});
