/** The Toughness score and what it does, against MekHQ e7adc2c6f. */
import type { IInjury } from '@/types/campaign/Person';

import { recruitRosterEntry } from '@/lib/campaign/markets/hiredRecruit';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { createCampaign, type ICampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { processHealing } from '../../healingProcessing';
import { medicalBattleDamage } from '../../medical/battleDamage';
import { toughnessScore } from '../toughness';

const TUESDAY = new Date('3025-01-04T00:00:00Z');

const campaign = (
  medicalSystem: MedicalSystem,
  useToughness?: boolean,
): ICampaign => ({
  ...createCampaign('Tough', 'mercenary', { medicalSystem, useToughness }),
  id: 'tough',
  rngSeed: 1,
});

const scores = (useToughness?: boolean) =>
  Array.from({ length: 720 }, (_, index) =>
    toughnessScore(campaign(MedicalSystem.STANDARD, useToughness), `p${index}`),
  );
/** Someone with this score in the campaign above. */
const someone = (score: number) => `p${scores(true).indexOf(score)}`;

const person = (pilotId: string) => ({
  ...recruitRosterEntry(
    {
      id: pilotId,
      name: pilotId,
      role: CampaignPersonnelRole.PILOT,
      skills: { gunnery: 4, piloting: 5 },
      experienceLevel: MarketExperienceLevel.REGULAR,
    },
    TUESDAY,
  ),
  pilotId,
});

it('is +1 or -1 for one person in 36 each, and always the same', () => {
  const all = scores(true);
  const count = (wanted: number) => all.filter((one) => one === wanted).length;
  expect(count(1)).toBeGreaterThan(8);
  expect(count(1)).toBeLessThan(36);
  expect(count(-1)).toBeGreaterThan(8);
  expect(count(-1)).toBeLessThan(36);
  expect(count(0)).toBe(720 - count(1) - count(-1));
  expect(scores(true)).toEqual(all);
});

it('is 0 for everyone while the campaign does not use it', () => {
  expect(new Set([...scores(), ...scores(false)])).toEqual(new Set([0]));
});

// Advanced scales a new injury for the person twice (`InjuryTypes.java:416`).
it.each([
  [MedicalSystem.ADVANCED, 0.81],
  [MedicalSystem.ALTERNATE, 0.9],
])(
  'shortens new injuries under %s to %d, and a low score does nothing',
  (system, share) => {
    const days = (score: number, useToughness: boolean) =>
      medicalBattleDamage(
        campaign(system, useToughness),
        person(someone(score)),
        'match-1',
        4,
        [],
      )!.injuries.map(({ originalDays }) => originalDays ?? 0);
    const usual = days(1, false);
    expect(usual.some((time) => time >= 10)).toBe(true);
    const tough = days(1, true);
    expect(tough).not.toEqual(usual);
    tough.forEach((time, index) =>
      expect(Math.abs(time - usual[index]! * share)).toBeLessThanOrEqual(1.5),
    );
    expect(days(-1, true)).toEqual(days(-1, false));
  },
);

it('counts against the injuries in an Alternate check', () => {
  const injury: IInjury = {
    id: 'a',
    type: 'Left Elbow Fracture (Compound)',
    location: 'Left Elbow',
    severity: 1,
    daysToHeal: 10,
    originalDays: 21,
    permanent: false,
    acquired: TUESDAY,
  };
  /** The lowest roll that takes a day off, with a doctor who needs 7. */
  const needed = (score: number) => {
    const pilotId = someone(score);
    for (let roll = 2; roll <= 12; roll++) {
      const faces = [Math.max(1, roll - 6), Math.min(6, roll - 1)];
      const { patches } = processHealing({
        campaign: campaign(MedicalSystem.ALTERNATE, true),
        date: TUESDAY,
        entries: [
          {
            ...person(pilotId),
            status: CampaignPilotStatus.Wounded,
            wounds: 1,
            recoveryTime: 10,
            injuries: [injury],
          },
          {
            ...person('doc'),
            primaryRole: CampaignPersonnelRole.DOCTOR,
            experienceLevel: MarketExperienceLevel.VETERAN,
          },
        ],
        pilots: new Map(),
        random: () => (faces.shift()! - 0.5) / 6,
      });
      if (patches.get(pilotId)?.injuries?.[0]?.daysToHeal === 9) return roll;
    }
    return undefined;
  };
  expect([needed(1), needed(0), needed(-1)]).toEqual([7, 8, 9]);
});
