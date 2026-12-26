/**
 * Alternate Medical on the Solo desk: every injury heals by the checks of the
 * days an order takes. The quote promises nothing, and no other order of the
 * same day and no second look at the desk rolls anything else.
 */
import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';

import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { setSoloOptions } from '@/lib/campaign/authority/soloOptions';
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
import { soloOperationDesk } from '@/lib/campaign/battle/soloOperations';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { getPilotRepository } from '@/services/pilots';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { soloEnrollmentSchema } from '@/types/campaign/SoloEnrollment';

import { recoverSoloCampaign } from '../../authority/soloRecovery';

withSoloDatabase();

type Access = ReturnType<typeof freshAccess>;

/** A Monday. */
const START = '3025-01-03T00:00:00.000Z';
const alternate = {
  kind: 'SetOptions',
  medicalSystem: MedicalSystem.ALTERNATE,
  useFatigue: false,
} as const;

const body = (access: Access) =>
  readSoloSource(soloDatabase(), access).record.body;
const patientOf = (access: Access) => body(access).rosterProjection!.pilots[1]!;

/** The second pilot has two injuries of a week each. */
function enroll(
  mode: SoloMode,
  {
    company = 'company',
    doctor = false,
    care = true,
    rngSeed = 2,
    days = 7,
  } = {},
) {
  const access = freshAccess(company);
  enrollSeededCompany(
    access,
    mode,
    soloEnrollmentSchema.parse(twoUnitCompany()),
    { currentDate: START, rngSeed },
  );
  saveProgress(access, (saved) => {
    const roster = saved.rosterProjection!;
    const { soloDayCare: _care, ...options } = saved.options;
    const [first, patient, ...others] = roster.pilots;
    return {
      ...saved,
      currentDate: START,
      options: { ...options, ...(care && { soloDayCare: true }) },
      rosterProjection: {
        ...roster,
        pilots: [
          first!,
          {
            ...patient!,
            status: CampaignPilotStatus.Wounded,
            wounds: 2,
            recoveryTime: days,
            injuries: ['Left Arm', 'Right Leg'].map((location, index) => ({
              id: `hurt-${index}`,
              type: 'Broken Bone',
              location,
              severity: 1,
              daysToHeal: days,
              originalDays: days,
              permanent: false,
              acquired: START,
            })),
          },
          ...others,
          ...(doctor
            ? [
                {
                  ...first!,
                  pilotId: 'doc-1',
                  pilotName: 'Doc Ash',
                  primaryRole: CampaignPersonnelRole.DOCTOR,
                  assignedUnitId: undefined,
                },
              ]
            : []),
        ],
      },
    } as typeof saved;
  });
  return access;
}

const choose = (access: Access) =>
  setSoloOptions(access, {
    ...alternate,
    expected: soloOperationDesk(access).head,
  });

function rest(access: Access, days: number) {
  const { head, recovery } = soloOperationDesk(access);
  const title = days === 1 ? 'Rest for one day' : `Rest for ${days} days`;
  const quote = recovery!.find((row) => row.title === title)!;
  const order = { kind: 'Recover', quoteId: quote.id, expected: head } as const;
  recoverSoloCampaign(access, order);
  return { quote, order };
}

const notes = (access: Access) =>
  orderRows(soloOperationDesk(access).transactions).at(-1)!.notes ?? [];

describe.each(['snapshot', 'journal'] as const)('%s campaign', (mode) => {
  it('can be chosen, and the clinic then promises no day', () => {
    const access = enroll(mode);
    expect(soloOperationDesk(access).alternateMedical).toBe(true);
    choose(access);
    restart();
    const desk = soloOperationDesk(access);
    expect(desk.options!.medicalSystem).toBe(MedicalSystem.ALTERNATE);
    const care = desk.recovery!.find(({ kind }) => kind === 'care')!;
    expect(care.blocked).toMatch(/heals by its own checks/);
    const quote = desk.recovery!.find(({ days }) => days === 7)!;
    expect(quote.checks!.lines).toContainEqual(
      expect.stringMatching(/injuries heal by checks under Alternate Medical/),
    );
    // Nothing in the quote says how a check will end.
    expect(JSON.stringify(quote)).not.toMatch(/returns to duty/);
  });

  it('heals with a doctor by the days of the order, once', () => {
    const access = enroll(mode, { doctor: true });
    choose(access);
    const before = patientOf(access);
    const { order } = rest(access, 7);
    const after = body(access);
    expect(patientOf(access).injuries).not.toEqual(before.injuries);
    expect(notes(access)[0]).toBe('Doc Ash treated the wounded.');
    recoverSoloCampaign(access, order);
    expect(body(access)).toEqual(after);
  });

  it('checks somebody without a doctor on Monday only', () => {
    const later = enroll(mode, { company: 'later', days: 5 });
    choose(later);
    const sunday = patientOf(later);
    rest(later, 1);
    // One of the two checks at least counted, by the fixed dice.
    expect(patientOf(later).injuries).not.toEqual(sunday.injuries);
    const tuesday = patientOf(later);
    rest(later, 1);
    expect(patientOf(later).injuries).toEqual(tuesday.injuries);
  });

  it('rolls the same however the days are ordered', () => {
    const whole = enroll(mode, { doctor: true });
    choose(whole);
    rest(whole, 7);
    const single = enroll(mode, { company: 'single', doctor: true });
    choose(single);
    for (let day = 0; day < 7; day += 1) {
      // Looking again changes nothing either.
      soloOperationDesk(single);
      rest(single, 1);
    }
    const { pilotId: _single, ...inDays } = patientOf(single);
    const { pilotId: _whole, ...atOnce } = patientOf(whole);
    expect(inDays).toEqual(atOnce);
    expect(inDays.injuries).not.toEqual([
      expect.objectContaining({ daysToHeal: 7 }),
      expect.objectContaining({ daysToHeal: 7 }),
    ]);
  });

  it('is refused in a campaign whose days have no care', () => {
    const access = enroll(mode, { care: false });
    const before = body(access);
    expect(soloOperationDesk(access).alternateMedical).toBe(false);
    expect(() => choose(access)).toThrow(/cannot use Alternate Medical/);
    expect(body(access)).toEqual(before);
  });
});

it('can end well or in a permanent injury, and says so', () => {
  const ends = new Set<string>();
  for (let rngSeed = 1; rngSeed <= 40 && ends.size < 2; rngSeed += 1) {
    const access = enroll('snapshot', {
      company: `company-${rngSeed}`,
      rngSeed,
      days: 1,
    });
    choose(access);
    rest(access, 1);
    const { status, injuries } = patientOf(access);
    if (injuries?.some(({ permanent }) => permanent)) {
      ends.add('permanent');
      expect(notes(access).join(' ')).toMatch(/is permanent/);
    }
    if (status === CampaignPilotStatus.Active) ends.add('healed');
  }
  expect([...ends].sort()).toEqual(['healed', 'permanent']);
});

it('heals the Fit sooner than a Hypochondriac on the same dice', () => {
  const left = (rngSeed: number, ability: string) => {
    const access = enroll('snapshot', {
      company: `${ability}-${rngSeed}`,
      doctor: true,
      rngSeed,
    });
    choose(access);
    getPilotRepository().addAbility(patientOf(access).pilotId, ability);
    rest(access, 1);
    return patientOf(access).injuries!.reduce(
      (days, { daysToHeal }) => days + daysToHeal,
      0,
    );
  };
  const later = Array.from(
    { length: 12 },
    (_, seed) =>
      left(seed + 1, 'unofficial_hypochondriac') - left(seed + 1, 'atow_fit'),
  );
  expect(Math.min(...later)).toBe(0);
  expect(Math.max(...later)).toBeGreaterThan(0);
});

/** Changes the second pilot's record. */
function changePatient(
  access: Access,
  change: Partial<ReturnType<typeof patientOf>>,
) {
  saveProgress(access, (saved) => {
    const roster = saved.rosterProjection!;
    return {
      ...saved,
      rosterProjection: {
        ...roster,
        pilots: roster.pilots.map((entry, index) =>
          index === 1 ? { ...entry, ...change } : entry,
        ),
      },
    };
  });
}

it('tells of a pilot who dies of complications, and the desk goes on', () => {
  const access = enroll('journal', { days: 1 });
  choose(access);
  const [injury] = patientOf(access).injuries!;
  changePatient(access, {
    body: 1,
    wounds: 1,
    injuries: [
      injury!,
      ...[1, 2, 3, 4, 5].map((index) => ({
        ...injury!,
        id: `old-${index}`,
        daysToHeal: 0,
        permanent: true,
      })),
    ],
  });
  rest(access, 1);
  restart();
  expect(patientOf(access).status).toBe(CampaignPilotStatus.KIA);
  expect(notes(access).join(' ')).toContain('died of medical complications');
  const dead = patientOf(access);
  rest(access, 1);
  expect(patientOf(access)).toEqual(dead);
});

it('lets wounds without a recorded injury rest, and promises no check', () => {
  const access = enroll('snapshot');
  choose(access);
  changePatient(access, { injuries: undefined, recoveryTime: 7 });
  const { quote } = rest(access, 1);
  const lines = quote.checks!.lines.join(' ');
  expect(lines).toContain('wounds heal with rest, without a check');
  expect(lines).not.toContain('Alternate Medical');
  expect(patientOf(access).recoveryTime).toBe(6);
  expect(notes(access)).toContainEqual(
    expect.stringContaining('at least 6 more days'),
  );
});

it('clears wounds left over from a finished recovery on any day', () => {
  const access = enroll('snapshot');
  choose(access);
  changePatient(access, {
    status: CampaignPilotStatus.Active,
    injuries: undefined,
    recoveryTime: 0,
  });
  rest(access, 1);
  expect(patientOf(access).wounds).toBe(0);
});
