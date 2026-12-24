/**
 * Roster entry salary across the two copies a campaign keeps.
 *
 * The server projection carries the salary as a number. The roster store's
 * own browser copy is plain JSON too, so after a reload the store hands
 * back that number where the entry type says `Money`. Both forms are a
 * salary, and zero is a salary: only an absent value means "use the role
 * default".
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { SerializedCampaignRosterEntry } from '@/types/campaign/SerializedCampaign';

import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';

import {
  deserializeRosterEntry,
  reviveRosterEntry,
  rosterSalaryAmount,
  serializeRosterEntry,
} from '../rosterEntry';

const HIRED = '3025-01-01T00:00:00.000Z';

function entry(salary?: Money): ICampaignRosterEntry {
  return {
    pilotId: 'pilot-1',
    pilotName: 'Salaried Pilot',
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    hireDate: new Date(HIRED),
    ...(salary ? { salary } : {}),
  };
}

/** What the roster store holds after its browser copy is read back. */
function reloaded(live: ICampaignRosterEntry): ICampaignRosterEntry {
  return JSON.parse(JSON.stringify(live)) as ICampaignRosterEntry;
}

/** What a request body carries. */
function sent(
  serialized: SerializedCampaignRosterEntry,
): SerializedCampaignRosterEntry {
  return JSON.parse(
    JSON.stringify(serialized),
  ) as SerializedCampaignRosterEntry;
}

describe.each([5000, 1234.56, 0])('a salary of %p', (amount) => {
  it('is sent as its amount from a live Money', () => {
    const serialized = sent(serializeRosterEntry(entry(new Money(amount))));
    expect(serialized.salary).toBe(amount);
    expect(serialized.hireDate).toBe(HIRED);
  });

  it('is sent as the same amount after the roster copy was reloaded', () => {
    const afterReload = reloaded(entry(new Money(amount)));
    // The reloaded copy really is a bare number, not a Money.
    expect(afterReload.salary).toBe(amount);
    expect(sent(serializeRosterEntry(afterReload))).toEqual(
      sent(serializeRosterEntry(entry(new Money(amount)))),
    );
    expect(sent(serializeRosterEntry(afterReload)).salary).toBe(amount);
  });

  it('is read from the server projection as Money', () => {
    const live = deserializeRosterEntry(
      sent(serializeRosterEntry(entry(new Money(amount)))),
    );
    expect(live.salary).toBeInstanceOf(Money);
    expect(live.salary?.equals(new Money(amount))).toBe(true);
  });

  it('is revived to Money on a reloaded entry and keeps every other field', () => {
    const afterReload = reloaded(entry(new Money(amount)));
    const revived = reviveRosterEntry(afterReload);
    expect(revived.salary).toBeInstanceOf(Money);
    expect(revived.salary?.equals(new Money(amount))).toBe(true);
    const { salary: _revived, ...others } = revived;
    const { salary: _stored, ...before } = afterReload;
    expect(others).toEqual(before);
  });

  it('survives reload, save and load again unchanged', () => {
    const first = sent(serializeRosterEntry(entry(new Money(amount))));
    const second = sent(
      serializeRosterEntry(reloaded(deserializeRosterEntry(first))),
    );
    expect(second).toEqual(first);
  });
});

describe('no salary override', () => {
  it('sends no salary key', () => {
    expect('salary' in sent(serializeRosterEntry(entry()))).toBe(false);
    expect('salary' in sent(serializeRosterEntry(reloaded(entry())))).toBe(
      false,
    );
  });

  it('reads no salary key', () => {
    expect(
      'salary' in deserializeRosterEntry(sent(serializeRosterEntry(entry()))),
    ).toBe(false);
  });

  it('treats a stored null as no override rather than as zero', () => {
    const stored = { ...reloaded(entry()), salary: null } as unknown;
    expect(
      'salary' in sent(serializeRosterEntry(stored as ICampaignRosterEntry)),
    ).toBe(false);
    expect(
      reviveRosterEntry(stored as ICampaignRosterEntry).salary,
    ).toBeUndefined();
    expect(rosterSalaryAmount(null)).toBeUndefined();
    expect(rosterSalaryAmount(undefined)).toBeUndefined();
  });

  it('reads a null from the server projection as no override rather than as zero', () => {
    const projected = {
      ...sent(serializeRosterEntry(entry())),
      salary: null,
    } as unknown;
    expect(
      'salary' in
        deserializeRosterEntry(projected as SerializedCampaignRosterEntry),
    ).toBe(false);
  });
});

describe('reviving an entry that needs nothing', () => {
  it('returns the same entry when the salary is already Money', () => {
    const live = entry(new Money(5000));
    expect(reviveRosterEntry(live)).toBe(live);
  });

  it('returns the same entry when there is no salary', () => {
    const live = entry();
    expect(reviveRosterEntry(live)).toBe(live);
  });
});

describe('the salary scalar', () => {
  it.each([5000, 0])('is %p from Money and from a stored number', (amount) => {
    expect(rosterSalaryAmount(new Money(amount))).toBe(amount);
    expect(rosterSalaryAmount(amount)).toBe(amount);
  });
});

it('gives injuries their date back in both copies', () => {
  const live: ICampaignRosterEntry = {
    ...entry(),
    injuries: [
      {
        id: 'match-1:pilot-1:0',
        type: 'Broken Arm',
        location: 'Left Arm',
        severity: 1,
        daysToHeal: 7,
        permanent: false,
        acquired: new Date('3025-02-03T00:00:00.000Z'),
      },
    ],
  };
  expect(
    deserializeRosterEntry(sent(serializeRosterEntry(live))).injuries,
  ).toEqual(live.injuries);
  expect(reviveRosterEntry(reloaded(live)).injuries).toEqual(live.injuries);
});
