/**
 * Days that pass on the Solo desk under Advanced Medical, fatigue and another
 * healing speed. The saved campaign is edited to have them.
 */
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import { withSoloDatabase } from '@/lib/campaign/battle/__tests__/soloFixture';
import {
  freshAccess,
  saveProgress,
  twoUnitCompany,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { soloOperationDesk } from '@/lib/campaign/battle/soloOperations';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

import { recoverSoloCampaign } from '../../authority/soloRecovery';

withSoloDatabase();

const injury = (id: string, daysToHeal: number) => ({
  id,
  type: 'Torn Muscle',
  location: 'Back',
  severity: 1,
  daysToHeal,
  permanent: false,
  acquired: new Date('3025-01-01T00:00:00.000Z'),
});

it('shows and saves side by side healing and Monday fatigue recovery', () => {
  const access = freshAccess();
  enrollSoloWorkspace(access, twoUnitCompany(), 'snapshot');
  const [, patient] = soloOperationDesk(access).pilots.map((p) => p.pilotId);
  saveProgress(access, (body) => {
    const roster = body.rosterProjection!;
    return {
      ...body,
      options: {
        ...body.options,
        medicalSystem: MedicalSystem.ADVANCED,
        useFatigue: true,
      },
      rosterProjection: {
        ...roster,
        pilots: roster.pilots.map((entry) =>
          entry.pilotId === patient
            ? {
                ...entry,
                status: CampaignPilotStatus.Wounded,
                wounds: 2,
                recoveryTime: 14,
                fatigue: 9,
                injuries: [injury('short', 10), injury('long', 14)],
              }
            : entry,
        ),
      },
    };
  });

  const desk = soloOperationDesk(access);
  // Fourteen days, the longest injury, not the 24 of one after the other.
  // They hold two Mondays, at 3 points each with no active contract.
  const rest = desk.recovery!.find((row) => row.title === 'Rest for 14 days')!;
  const name = desk.pilots.find((p) => p.pilotId === patient)!.pilotName;
  expect(rest.details).toEqual(
    expect.arrayContaining([
      `${name} returns to duty.`,
      `${name}'s fatigue drops from 9 to 3.`,
    ]),
  );
  recoverSoloCampaign(access, {
    kind: 'Recover',
    quoteId: rest.id,
    expected: desk.head,
  });
  expect(
    soloOperationDesk(access).pilots.find((p) => p.pilotId === patient),
  ).toMatchObject({ status: CampaignPilotStatus.Active, wounds: 0 });
});

it('rests at the campaign healing speed in the quote, the result and the clinic comparison', () => {
  const access = freshAccess();
  enrollSoloWorkspace(access, twoUnitCompany(), 'snapshot');
  const [, patient] = soloOperationDesk(access).pilots.map((p) => p.pilotId);
  saveProgress(access, (body) => {
    const roster = body.rosterProjection!;
    return {
      ...body,
      options: { ...body.options, healingRateMultiplier: 2 },
      rosterProjection: {
        ...roster,
        pilots: roster.pilots.map((entry) =>
          entry.pilotId === patient
            ? {
                ...entry,
                status: CampaignPilotStatus.Wounded,
                wounds: 2,
                recoveryTime: 14,
              }
            : entry,
        ),
      },
    };
  });

  const desk = soloOperationDesk(access);
  const name = desk.pilots.find((p) => p.pilotId === patient)!.pilotName;
  const oneDay = desk.recovery!.find(
    (row) => row.title === 'Rest for one day',
  )!;
  expect(oneDay.details).toContain(`${name} has 6 days of rest left.`);
  const care = desk.recovery!.find(
    (row) => row.kind === 'care' && row.pilotId === patient,
  )!;
  expect(care.details).toContain('2 wounds, 7 days of rest left');
  const rest = desk.recovery!.find((row) => row.title === 'Rest for 7 days')!;
  expect(rest.details).toContain(`${name} returns to duty.`);

  recoverSoloCampaign(access, {
    kind: 'Recover',
    quoteId: rest.id,
    expected: desk.head,
  });
  expect(
    soloOperationDesk(access).pilots.find((p) => p.pilotId === patient),
  ).toMatchObject({ status: CampaignPilotStatus.Active, recoveryTime: 0 });
});

it('offers rest to somebody who is only tired while fatigue is on', () => {
  const access = freshAccess();
  enrollSoloWorkspace(access, twoUnitCompany(), 'snapshot');
  const [, tired] = soloOperationDesk(access).pilots.map((p) => p.pilotId);
  const tire = (useFatigue: boolean, fatigue: number) =>
    saveProgress(access, (body) => {
      const roster = body.rosterProjection!;
      return {
        ...body,
        options: { ...body.options, useFatigue },
        rosterProjection: {
          ...roster,
          pilots: roster.pilots.map((entry) =>
            entry.pilotId === tired ? { ...entry, fatigue } : entry,
          ),
        },
      };
    });
  const rests = () =>
    soloOperationDesk(access).recovery!.filter((row) => row.kind === 'rest');

  tire(false, 9);
  expect(rests()).toEqual([]);
  // Four points is not yet tired.
  tire(true, 4);
  expect(rests()).toEqual([]);

  tire(true, 9);
  const desk = soloOperationDesk(access);
  const name = desk.pilots.find((p) => p.pilotId === tired)!.pilotName;
  const [rest, ...others] = rests();
  expect(others).toEqual([]);
  // The days up to the next Monday, which takes 3 points off.
  expect(rest.days).toBeLessThanOrEqual(7);
  expect(rest.details).toContain(`${name}'s fatigue drops from 9 to 6.`);
  recoverSoloCampaign(access, {
    kind: 'Recover',
    quoteId: rest.id,
    expected: desk.head,
  });
  expect(
    soloOperationDesk(access).pilots.find((p) => p.pilotId === tired)?.fatigue,
  ).toBe(6);
});
