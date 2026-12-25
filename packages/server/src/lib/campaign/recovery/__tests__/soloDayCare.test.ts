/**
 * Days on the Solo desk also give the wounded the care of a hired doctor and
 * bring captured people home, with the steps any campaign day runs.
 */
import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';

import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import {
  restart,
  withSoloDatabase,
} from '@/lib/campaign/battle/__tests__/soloFixture';
import {
  enrollSeededCompany,
  freshAccess,
  orderRows,
  saveProgress,
  twoUnitCompany,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { vaultSoloContracts } from '@/lib/campaign/battle/soloOperationReview';
import { soloOperationDesk } from '@/lib/campaign/battle/soloOperations';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { soloEnrollmentSchema } from '@/types/campaign/SoloEnrollment';

import { recoverSoloCampaign } from '../../authority/soloRecovery';

withSoloDatabase();

type Access = ReturnType<typeof freshAccess>;

const START = '3025-01-06T00:00:00.000Z';

const body = (access: Access) =>
  readSoloSource(soloDatabase(), access).record.body;

/** The second pilot has two wounds, a week each; `extra` changes the save. */
function enroll(
  mode: SoloMode,
  {
    flag = true,
    doctor = false,
    captive = false,
    advanced = false,
  }: {
    flag?: boolean;
    doctor?: boolean;
    captive?: boolean;
    advanced?: boolean;
  },
) {
  const access = freshAccess();
  enrollSeededCompany(
    access,
    mode,
    soloEnrollmentSchema.parse(twoUnitCompany()),
    { currentDate: START, rngSeed: 2 },
  );
  const [, patient] = soloOperationDesk(access).pilots.map((p) => p.pilotId);
  saveProgress(access, (saved) => {
    const roster = saved.rosterProjection!;
    const { soloDayCare: _soloDayCare, ...options } = saved.options;
    const [first] = roster.pilots;
    const contract = vaultSoloContracts(saved)[0]!;
    const pilots = roster.pilots.map((entry) =>
      entry.pilotId !== patient
        ? entry
        : captive
          ? { ...entry, status: CampaignPilotStatus.MIA }
          : {
              ...entry,
              status: CampaignPilotStatus.Wounded,
              wounds: 2,
              recoveryTime: 14,
              injuries: [0, 1].map((index) => ({
                id: `hurt-${index}`,
                type: 'Broken Arm',
                location: 'Left Arm',
                severity: 1,
                daysToHeal: 7,
                permanent: false,
                acquired: START,
              })),
            },
    );
    return {
      ...saved,
      currentDate: START,
      options: {
        ...options,
        ...(flag && { soloDayCare: true }),
        ...(advanced && { medicalSystem: MedicalSystem.ADVANCED }),
      },
      ...(captive && {
        missions: [
          ...saved.missions,
          [contract.id, { ...contract, status: MissionStatus.PARTIAL }],
        ],
        capturedPeople: [
          {
            pilotId: patient!,
            faction: contract.targetId,
            capturedOn: '3025-01-05',
            contractId: contract.id,
          },
        ],
      }),
      rosterProjection: {
        ...roster,
        pilots: doctor
          ? [
              ...pilots,
              {
                ...first!,
                pilotId: 'doc-1',
                pilotName: 'Doc Ash',
                primaryRole: CampaignPersonnelRole.DOCTOR,
                assignedUnitId: undefined,
              },
            ]
          : pilots,
      },
    } as typeof saved;
  });
  return access;
}

function quoteFor(access: Access, days: number) {
  const desk = soloOperationDesk(access);
  const title = days === 1 ? 'Rest for one day' : `Rest for ${days} days`;
  return { desk, quote: desk.recovery!.find((row) => row.title === title)! };
}

function accept(access: Access, { desk, quote }: ReturnType<typeof quoteFor>) {
  recoverSoloCampaign(access, {
    kind: 'Recover',
    quoteId: quote.id,
    expected: desk.head,
  });
}

const facts = (access: Access) => ({
  desk: soloOperationDesk(access),
  body: body(access),
});

const receiptNotes = (access: Access) =>
  orderRows(soloOperationDesk(access).transactions).at(-1)!.notes ?? [];

it('turns day care on for a new solo campaign', () => {
  const access = freshAccess();
  enrollSoloWorkspace(access, twoUnitCompany(), 'snapshot');
  expect(body(access).options.soloDayCare).toBe(true);
});

describe.each(['snapshot', 'journal'] as const)('%s campaign', (mode) => {
  it('has a hired doctor treat the wounded, once', () => {
    const access = enroll(mode, { doctor: true });
    const before = body(access);
    const offered = quoteFor(access, 14);
    expect(offered.quote.checks?.lines).toEqual([
      expect.stringMatching(/^Doc Ash treats the wounded.*shorten or lengthen/),
    ]);
    expect(body(access)).toEqual(before);

    accept(access, offered);
    restart();
    const after = facts(access);
    const notes = receiptNotes(access);
    const back = notes.find((note) =>
      note.includes('returned to active duty'),
    )!;
    // Rest alone takes until 19 January.
    expect(back.slice(0, 10) < '3025-01-19').toBe(true);
    const patient = after.desk.pilots[1]!;
    expect(patient.status).toBe(CampaignPilotStatus.Active);
    expect(patient.wounds).toBe(0);
    accept(access, offered);
    expect(facts(access)).toEqual(after);
  });

  it('has the doctor work under Advanced Medical too, once', () => {
    const access = enroll(mode, { doctor: true, advanced: true });
    const hurt = body(access).rosterProjection!.pilots[1]!.injuries;
    expect(hurt).toHaveLength(2);
    // Both wounds heal side by side, so a week is the longest rest offered.
    const offered = quoteFor(access, 7);
    accept(access, offered);
    const after = facts(access);
    expect(receiptNotes(access)[0]).toBe('Doc Ash treated the wounded.');
    const [, patient] = after.body.rosterProjection!.pilots;
    expect(patient!.injuries).not.toEqual(hurt);
    accept(access, offered);
    expect(facts(access)).toEqual(after);
  });

  it('brings captured people home when their contract ended well', () => {
    const access = enroll(mode, { captive: true, doctor: true });
    const offered = quoteFor(access, 7);
    expect(offered.quote.checks?.lines).toContain(
      '1 of your people comes home from captivity on 3025-01-06.',
    );
    accept(access, offered);
    const after = facts(access);
    expect(after.body.capturedPeople).toBeUndefined();
    expect(after.desk.pilots[1]!.status).toBe(CampaignPilotStatus.Active);
    expect(receiptNotes(access)).toEqual(
      expect.arrayContaining([expect.stringContaining('came home')]),
    );
  });

  it('keeps the days of a campaign from before', () => {
    const access = enroll(mode, { flag: false, doctor: true });
    const offered = quoteFor(access, 14);
    expect(offered.quote).not.toHaveProperty('checks');
    accept(access, offered);
    expect(
      orderRows(soloOperationDesk(access).transactions).at(-1),
    ).not.toHaveProperty('notes');
  });
});
