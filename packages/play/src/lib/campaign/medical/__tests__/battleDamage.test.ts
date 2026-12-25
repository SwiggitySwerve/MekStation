/**
 * Injuries from battle under Advanced and Alternate Medical, fighting while
 * hurt, and changing the system while people are injured.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import { processHealing } from '../../healingProcessing';
import { injuryHits, medicalBattleDamage } from '../battleDamage';
import { advancedInjuriesAfterBattle } from '../hitLocationInjuries';

const START = new Date('3025-01-03T00:00:00Z');
const die = (face: number) => (face - 0.5) / 6;
/** The random number for `roll` of 1 to `sides`, or of 0 to `sides` - 1. */
const of = (roll: number, sides: number) => (roll - 0.5) / sides;
/** The spread that leaves a time as it is, then no larger swing. */
const even = 20.5 / 41;
const noSwing = 0.5;

const injury = (
  type: string,
  location: string,
  extra: Partial<IInjury> = {},
): IInjury => ({
  id: type,
  type,
  location,
  severity: 1,
  daysToHeal: 5,
  originalDays: 30,
  permanent: false,
  acquired: START,
  ...extra,
});

/** `random` are the draws of the old injuries first, then of the new hits. */
function advanced(
  injuries: IInjury[],
  hits: number,
  random: number[],
  inCockpit = true,
) {
  let drawn = 0;
  const make = (suffix: string) => ({
    id: suffix,
    date: START,
    abilities: [],
    random: () => random[drawn++] ?? NaN,
  });
  const result = advancedInjuriesAfterBattle(
    injuries,
    hits,
    inCockpit,
    make,
    make,
  );
  expect(drawn).toBe(random.length);
  return result;
}

describe('Advanced injuries by hit location', () => {
  it('breaks a limb hit three times and not once', () => {
    // Three hits on roll 90 of 200, the left leg, none counting twice.
    const hit = [of(90, 200), die(1), die(1)];
    const made = advanced([], 3, [...hit, ...hit, ...hit, even, noSwing]);
    expect(made.injuries).toMatchObject([
      { type: 'Broken Leg', location: 'Left Leg', daysToHeal: 30 },
    ]);
  });

  it('counts a high roll twice, and the head takes a concussion', () => {
    // Roll 10 is the head for a 'Mech pilot; 6 + 6 + 1 hit is over 12.
    const made = advanced([], 1, [of(10, 200), die(6), die(6), even, noSwing]);
    expect(made.injuries).toMatchObject([
      { type: 'Concussion', severity: 1, daysToHeal: 14 },
    ]);
  });

  it('starts a broken arm over when its owner fights again', () => {
    const made = advanced([injury('Broken Arm', 'Left Arm')], 0, []);
    expect(made.injuries).toMatchObject([{ daysToHeal: 30 }]);
  });

  it('can worsen a concussion and can kill', () => {
    const old = injury('Concussion', 'Head', { originalDays: 14 });
    // MekHQ's die here is 0 to 5, so with no new hits only the top face acts.
    expect(advanced([old], 0, [die(6)]).injuries).toMatchObject([
      { severity: 2, daysToHeal: 14 },
    ]);
    const bleeding = injury('Internal Bleeding', 'Abdomen', { severity: 3 });
    expect(advanced([bleeding], 0, [die(5)]).killed).toBe(false);
    expect(advanced([bleeding], 0, [die(6)]).killed).toBe(true);
    const cte = injury('CTE', 'Head', { permanent: true });
    expect(advanced([cte], 5, fiveMisses()).killed).toBe(true);
  });
});

/** Five hits on the chest, none counting twice, and no severed spine. */
function fiveMisses(): number[] {
  const hit = [of(30, 200), die(1), die(1)];
  return [...hit, ...hit, ...hit, ...hit, ...hit, even, noSwing, 0.99];
}

it.each([
  [{}, 4, 4],
  [{ glassJaw: true }, 2, 4],
  [{ toughness: true }, 4, 3],
  [{ glassJaw: true, toughness: true }, 4, 4],
])('turns %j and %i wounds into %i hits', (traits, wounds, hits) => {
  expect(injuryHits(wounds, { traits })).toBe(hits);
});

const person = (
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry => ({
  pilotId: 'ann',
  pilotName: 'ann',
  status: CampaignPilotStatus.Wounded,
  wounds: 1,
  recoveryTime: 7,
  xp: 0,
  campaignXpEarned: 0,
  campaignKills: 0,
  campaignMissions: 0,
  hireDate: START,
  primaryRole: CampaignPersonnelRole.PILOT,
  rankIndex: 0,
  ...overrides,
});

const campaign = (medicalSystem: MedicalSystem) =>
  ({
    id: 'c',
    currentDate: START,
    options: { ...createDefaultCampaignOptions(), medicalSystem },
  }) as ICampaign;

it('rolls nothing here under Standard Medical', () => {
  expect(
    medicalBattleDamage(campaign(MedicalSystem.STANDARD), person(), 'm', 2, []),
  ).toBeUndefined();
});

it('gives a battle the same injuries each time it is applied', () => {
  for (const system of [MedicalSystem.ADVANCED, MedicalSystem.ALTERNATE]) {
    const apply = () =>
      medicalBattleDamage(campaign(system), person(), 'm', 2, []);
    expect(apply()!.injuries.length).toBeGreaterThan(0);
    expect(apply()).toEqual(apply());
  }
});

describe('changing the medical system while someone is injured', () => {
  /** Days until `entry` is back on duty, resting under `medicalSystem`. */
  function daysToDuty(
    entry: ICampaignRosterEntry,
    medicalSystem: MedicalSystem,
  ): number {
    let current = entry;
    let roll = 0;
    for (let count = 1; count <= 2000; count++) {
      const date = new Date(START.getTime() + count * 86_400_000);
      const patch = processHealing({
        campaign: campaign(medicalSystem),
        date,
        entries: [current],
        pilots: new Map(),
        // High dice, so the last Alternate roll is a recovery.
        random: () => 0.999 - (roll++ % 2) * 0.001,
      }).patches.get('ann');
      current = { ...current, ...patch };
      if (current.status === CampaignPilotStatus.Active) return count;
      expect(current.recoveryTime).toBeGreaterThan(0);
    }
    return Infinity;
  }

  const hurt = (days: number) =>
    person({
      wounds: 2,
      recoveryTime: days,
      injuries: [
        injury('Broken Arm', 'Left Arm', { daysToHeal: days }),
        injury('Torn Muscle', 'Back', { daysToHeal: days }),
      ],
    });

  it.each(Object.values(MedicalSystem))('ends under %s', (system) => {
    expect(daysToDuty(hurt(7), system)).toBeLessThan(100);
  });

  it('keeps counting both injuries after side by side healing', () => {
    // Recorded as 21 days, the longest; Standard heals one after the other.
    expect(daysToDuty(hurt(21), MedicalSystem.STANDARD)).toBe(42);
  });
});
