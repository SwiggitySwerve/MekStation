import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignLoan } from '@/types/campaign/CampaignLoan';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole, MissionStatus } from '@/types/campaign/enums';
import { createContract, type IMission } from '@/types/campaign/Mission';

import {
  adjustRegard,
  createDefaultStanding,
} from '../../factionStanding/standingService';
import { EXECUTION_REASON } from '../../prisoners/decisions';
import { companyReputation } from '../companyReputation';

const person = (
  pilotId: string,
  hired = '3025-01-01',
  own: Partial<ICampaignRosterEntry> = {},
) =>
  ({
    pilotId,
    pilotName: pilotId,
    status: CampaignPilotStatus.Active,
    primaryRole: CampaignPersonnelRole.PILOT,
    hireDate: new Date(hired),
    rankIndex: 0,
    ...own,
  }) as ICampaignRosterEntry;

/** A contract of the current rules, which records the day it was settled. */
const contract = (
  status: MissionStatus,
  settledOn: string,
  own: object = {},
) => ({
  type: 'contract',
  status,
  endDate: '3029-12-31',
  lifecycleRulesVersion: 2,
  lifecycle: { settlement: { settledOn } },
  ...own,
});
const won = (settledOn: string) => contract(MissionStatus.SUCCESS, settledOn);
const broken = (settledOn: string) => contract(MissionStatus.BREACH, settledOn);

const company = (
  missions: readonly object[] = [],
  own: Partial<ICampaignWithCommand> = {},
): ICampaignWithCommand => ({
  ...createCampaign('Lancers', 'mercenary'),
  currentDate: new Date('3027-06-15'),
  missions: new Map(
    missions.map((one, index) => [
      `m${index}`,
      {
        ...createContract({
          id: `m${index}`,
          name: `m${index}`,
          employerId: 'davion',
          targetId: 'liao',
        }),
        ...one,
      } as IMission,
    ]),
  ),
  ...own,
});
const loan = (takenOnDate: string, status = 'active') =>
  ({ id: takenOnDate, takenOnDate, status }) as ICampaignLoan;

const score = (
  campaign: ICampaignWithCommand,
  roster = [person('a'), person('b')],
) => companyReputation(campaign, roster, new Map()).score;

const THREE_WON = [won('3025-06-01'), won('3025-12-01'), won('3026-06-01')];

describe('companyReputation', () => {
  it('starts at 1, and has nothing to say without people', () => {
    expect(score(company())).toBe(1);
    expect(score(company(), [])).toBe(0);
  });

  it('rises with every success and not with a partial one or a failure', () => {
    expect(score(company(THREE_WON))).toBe(4);
    expect(
      score(
        company([
          contract(MissionStatus.PARTIAL, '3026-01-01'),
          contract(MissionStatus.FAILED, '3026-02-01'),
          contract(MissionStatus.ACTIVE, '3026-03-01'),
        ]),
      ),
    ).toBe(1);
  });

  it('loses half to a breach, and at least 3, by the order of the days', () => {
    expect(score(company([...THREE_WON, broken('3027-01-01')]))).toBe(1);
    // The breach came first: 1 - 3 + 3.
    expect(score(company([...THREE_WON, broken('3025-02-01')]))).toBe(1);
    const nine = Array.from({ length: 8 }, () => won('3025-06-01'));
    // 9 less 4.5, rounded up.
    expect(score(company([...nine, broken('3027-01-01')]))).toBe(4);
  });

  it('counts for each person only what happened since they were hired', () => {
    const roster = [person('a'), person('new', '3026-06-01T18:00:00Z')];
    const { parts, score: total } = companyReputation(
      company(THREE_WON),
      roster,
      new Map(),
    );
    // 3 and, hired later on the day of the last one, 1.
    expect(parts.successes).toBe(2);
    expect(total).toBe(3);
  });

  it('leaves out civilians, the dead and the departed', () => {
    const roster = [
      person('a'),
      person('child', '3027-01-01', {
        primaryRole: CampaignPersonnelRole.DEPENDENT,
      }),
      person('dead', '3027-01-01', { status: CampaignPilotStatus.KIA }),
      person('gone', '3027-01-01', { departureReason: 'left' }),
    ];
    expect(score(company(THREE_WON), roster)).toBe(4);
  });

  it('pays for a loan with a point, and another for each half year', () => {
    const owing = (...loans: ICampaignLoan[]) =>
      score(company(THREE_WON, { loans }));
    expect(owing(loan('3027-06-01'))).toBe(3);
    expect(owing(loan('3026-12-16'))).toBe(3);
    expect(owing(loan('3026-12-15'))).toBe(2);
    // The oldest counts, not their number.
    expect(owing(loan('3026-05-15'), loan('3027-06-01'))).toBe(1);
    expect(owing(loan('3025-01-01', 'repaid'))).toBe(4);
  });

  it('loses for a refused collateral what a breach costs, and only for that', () => {
    const closed = (own: Partial<ICampaignLoan>) =>
      companyReputation(
        company(THREE_WON, {
          loans: [
            {
              ...loan('3025-01-01', 'defaulted'),
              defaultedOn: '3027-01-01T00:00:00.000Z',
              ...own,
            },
          ],
        }),
        [person('a')],
        new Map(),
      );
    const refused = closed({ collateralRefused: true });
    expect(refused).toMatchObject({ score: 1, defaults: 1, breaches: 0 });
    expect(refused.parts.defaults).toBe(-3);
    expect(closed({})).toMatchObject({ score: 4, defaults: 0 });
  });

  it('loses a point for each day an execution became known', () => {
    const known = (faction: string, day: string) =>
      adjustRegard(
        createDefaultStanding(faction),
        -0.1,
        EXECUTION_REASON,
        new Date(day),
      );
    const campaign = company(THREE_WON, {
      factionStandings: {
        // Prisoners of two factions, executed at once.
        a: known('a', '3026-01-01'),
        b: known('b', '3026-01-01'),
        c: known('c', '3026-08-01'),
        d: adjustRegard(
          createDefaultStanding('d'),
          -5,
          'Contract breach',
          new Date('3026-09-01'),
        ),
      },
    });
    const result = companyReputation(campaign, [person('a')], new Map());
    expect([result.executions, result.score]).toEqual([2, 2]);
  });

  it('reads two abilities of the commander', () => {
    const roster = [person('a', undefined, { isCommander: true }), person('b')];
    const withAbility = (owner: string, abilityId: string) =>
      companyReputation(
        company(),
        roster,
        new Map([[owner, { abilities: [{ abilityId }] } as unknown as IPilot]]),
      ).score;
    expect(withAbility('a', 'atow_combat_sense')).toBe(2);
    expect(withAbility('a', 'atow_combat_paralysis')).toBe(0);
    expect(withAbility('b', 'atow_combat_sense')).toBe(1);
  });

  it('reads the end date of an older contract, and guesses nothing', () => {
    const older = {
      type: 'contract',
      status: MissionStatus.SUCCESS,
      endDate: '3026-01-01',
    };
    const result = companyReputation(
      company([
        older,
        { ...older, endDate: undefined },
        { ...older, status: 'Completed' },
        { ...older, lifecycleRulesVersion: 99 },
      ]),
      [person('a')],
      new Map(),
    );
    expect(result).toMatchObject({ score: 2, successes: 1, unreadable: 3 });
  });

  it('changes nothing in the campaign', () => {
    const campaign = company(THREE_WON, { loans: [loan('3026-01-01')] });
    const before = JSON.stringify([...campaign.missions, campaign]);
    companyReputation(campaign, [person('a')], new Map());
    expect(JSON.stringify([...campaign.missions, campaign])).toBe(before);
  });
});
