/**
 * Advanced Medical's battle injuries, by hit location, and what fighting does
 * to someone already hurt. Line numbers are at MekHQ e7adc2c6f, the files in
 * `mekhq/campaign/personnel/medical/advancedMedical`.
 */
import type { IInjury } from '@/types/campaign/Person';

import type { RandomFn } from './standardMedical';

import { roll1d6, roll2d6 } from '../utils/campaignDice';
import { abilityTimePercent, healingDays } from './advancedMedical';
import { isMissingLimb, type INewInjury } from './alternateInjuries';

/** Each place and its chances in 200, in the order of MekHQ's table. */
type Table = readonly (readonly [chances: number, location: string])[];

/** For a 'Mech or aircraft (`HitLocationGen.java`, `MEK_RANDOM_HIT_TABLE`). */
const MEK_HITS: Table = [
  [25, 'Head'],
  [16, 'Chest'],
  [7, 'Abdomen'],
  [13, 'Left Arm'],
  [13, 'Right Arm'],
  [5, 'Left Foot'],
  [21, 'Left Leg'],
  [5, 'Right Foot'],
  [21, 'Right Leg'],
  [5, 'Right Hand'],
  [8, 'Right Arm'],
  [5, 'Left Hand'],
  [8, 'Left Arm'],
  [7, 'Abdomen'],
  [17, 'Chest'],
  [24, 'Head'],
];

/** For everyone else (`HitLocationGen.java`, `GENERIC_RANDOM_HIT_TABLE`). */
const OTHER_HITS: Table = [
  [10, 'Head'],
  [20, 'Chest'],
  [10, 'Abdomen'],
  [3, 'Left Hand'],
  [12, 'Left Arm'],
  [3, 'Right Hand'],
  [12, 'Right Arm'],
  [6, 'Left Foot'],
  [24, 'Left Leg'],
  [6, 'Right Foot'],
  [24, 'Right Leg'],
  [3, 'Right Hand'],
  [12, 'Right Arm'],
  [3, 'Left Hand'],
  [12, 'Left Arm'],
  [10, 'Abdomen'],
  [20, 'Chest'],
  [10, 'Head'],
];

/** Days of each kind before the spread (`InjuryTypes.java`, `recoveryTime`). */
const DAYS: Readonly<Record<string, number>> = {
  Laceration: 0,
  Fracture: 0,
  Puncture: 0,
  'Torn Muscle': 12,
  'Cerebral Contusion': 90,
  CTE: 180,
  'Broken Rib': 20,
  'Broken Collarbone': 22,
  'Punctured Lung': 20,
  'Broken Back': 150,
  'Severed Spine': 180,
  'Bruised Kidney': 10,
  'Missing Limb': 28,
  'Amputation Recovery': 10,
};

const PERMANENT = new Set(['CTE', 'Severed Spine', 'Missing Limb']);
/** These take a d6 of days more (`InjuryTypes.java`, `modifyInjuryTime`). */
const EXTRA_DIE = new Set(['Laceration', 'Fracture', 'Puncture']);

const percentile = (random: RandomFn) => Math.floor(random() * 100);

function baseDays(type: string, severity: number): number {
  if (type === 'Concussion') return severity >= 2 ? 42 : 14;
  if (type === 'Internal Bleeding') return 20 * severity;
  return type.startsWith('Broken ') && !(type in DAYS) ? 30 : (DAYS[type] ?? 0);
}

/**
 * A new injury. MekHQ sets its time twice: 80 to 120 percent for every injury
 * (`InjuryUtil.java:420`), then a 5 in 100 chance of a larger swing, scaled
 * for the person again (`InjuryTypes.java`, `AMInjuryType.newInjury`).
 */
function advancedInjury(
  type: string,
  location: string,
  { id, date, abilities, toughness, random }: INewInjury,
  severity = 1,
): IInjury {
  const extra = type === 'Laceration' ? roll1d6(random) : 0;
  const first = healingDays(
    baseDays(type, severity) + extra,
    abilities,
    random,
    toughness,
  );
  let percent = 100;
  const swing = percentile(random);
  if (swing < 5) percent += roll1d6(random) < 4 ? swing : -swing;
  const time = first + (EXTRA_DIE.has(type) ? roll1d6(random) : 0);
  const days = Math.max(
    1,
    Math.round(
      (time * percent * abilityTimePercent(abilities, toughness)) / 10_000,
    ),
  );
  const permanent = PERMANENT.has(type);
  return {
    id,
    type,
    location,
    severity,
    daysToHeal: permanent ? 0 : days,
    originalDays: days,
    permanent,
    acquired: date,
  };
}

/** The injuries `hits` hits on one place make (`InjuryUtil.java:265-390`). */
function injuriesAt(
  location: string,
  hits: number,
  make: () => INewInjury,
): IInjury[] {
  const one = (type: string, severity?: number) =>
    advancedInjury(type, location, make(), severity);
  const either = () => {
    const make1 = make();
    const type = make1.random() < 0.5 ? 'Puncture' : 'Fracture';
    return advancedInjury(type, location, make1);
  };
  if (location === 'Head')
    return [
      hits === 1
        ? one('Laceration')
        : hits <= 3
          ? one('Concussion', hits - 1)
          : one(hits === 4 ? 'Cerebral Contusion' : 'CTE'),
    ];
  if (location === 'Chest') {
    if (hits === 1) return [either()];
    if (hits === 2) return [one('Broken Rib')];
    if (hits === 3) return [one('Broken Collarbone')];
    if (hits === 4) return [one('Punctured Lung')];
    const back = make();
    const broken = advancedInjury('Broken Back', location, back);
    return back.random() < 0.15 ? [broken, one('Severed Spine')] : [broken];
  }
  if (location === 'Abdomen') {
    if (hits === 1) return [one('Puncture')];
    if (hits === 2) return [one('Bruised Kidney')];
    return [one('Internal Bleeding', Math.min(3, hits - 2))];
  }
  // A limb. MekHQ makes nothing of a fifth hit.
  if (hits === 1) return [either()];
  if (hits === 2) return [one('Torn Muscle')];
  if (hits === 3) return [one(`Broken ${location.split(' ').at(-1)}`)];
  return hits === 4 ? [one('Missing Limb')] : [];
}

/**
 * Where a battle's hits land and what they do (`InjuryUtil.java:240-330`).
 * Each hit picks a place that is still there and, on a high 2d6, counts twice;
 * the hits on one place then make one injury. A lost limb also needs time to
 * recover.
 */
function hitInjuries(
  injuries: readonly IInjury[],
  hits: number,
  inCockpit: boolean,
  make: () => INewInjury,
): IInjury[] {
  const missing = new Set(
    injuries.filter(isMissingLimb).map(({ location }) => location),
  );
  const table = inCockpit ? MEK_HITS : OTHER_HITS;
  const taken = new Map<string, number>();
  for (let hit = 0; hit < hits; hit++) {
    const { random } = make();
    let location: string;
    do {
      let roll = Math.floor(random() * 200) + 1;
      location = table.find(([chances]) => (roll -= chances) <= 0)![1];
    } while (missing.has(location));
    const twice = roll2d6(random) + hits + (inCockpit ? 0 : 2) > 12;
    taken.set(location, (taken.get(location) ?? 0) + (twice ? 2 : 1));
  }
  let fresh = Array.from(taken).flatMap(([location, count]) =>
    injuriesAt(location, count, make),
  );
  const lost = fresh.find(isMissingLimb);
  if (lost) {
    if (fresh.length === 5) {
      const spare = fresh.find((one) => !isMissingLimb(one));
      fresh = fresh.filter((one) => one !== spare);
    }
    fresh.push(advancedInjury('Amputation Recovery', lost.location, make()));
  }
  return fresh;
}

/** The injury back at the start of its time. */
const reset = (injury: IInjury): IInjury =>
  injury.permanent
    ? injury
    : { ...injury, daysToHeal: injury.originalDays ?? injury.daysToHeal };

/**
 * What fighting with `hits` new hits does to one old injury
 * (`InjuryTypes.java`, each `genStressEffect`): it may start over, get worse,
 * bring another injury or kill. `null` means it killed.
 */
function strain(
  injury: IInjury,
  hits: number,
  make: () => INewInjury,
): IInjury[] | null {
  const { random } = make();
  const die = () => Math.floor(random() * 6) + hits >= 5;
  const bleeding = () => advancedInjury('Internal Bleeding', 'Abdomen', make());
  const { type, severity, permanent } = injury;
  switch (type) {
    case 'Broken Back':
      return percentile(random) < 20
        ? [injury, advancedInjury('Severed Spine', 'Chest', make())]
        : [injury];
    case 'CTE':
      return hits > 4 || die() ? null : [injury];
    case 'Cerebral Contusion':
      return die() ? [advancedInjury('CTE', 'Head', make())] : [reset(injury)];
    case 'Internal Bleeding':
      if (hits >= 5 && severity >= 3) return null;
      if (!die()) return [reset(injury)];
      return severity < 3
        ? [{ ...reset(injury), severity: severity + 1 }]
        : null;
    case 'Bruised Kidney':
      return percentile(random) < 10 ? [injury, bleeding()] : [injury];
    case 'Broken Rib': {
      const roll = percentile(random);
      if (roll < 1) return null;
      return roll < 10
        ? [injury, advancedInjury('Punctured Lung', 'Chest', make())]
        : [injury];
    }
    case 'Concussion':
      if (permanent && severity >= 2) return [injury];
      if (!die()) return [reset(injury)];
      return severity === 1
        ? [{ ...reset(injury), severity: 2 }]
        : [advancedInjury('Cerebral Contusion', 'Head', make())];
    case 'Punctured Lung':
    case 'Broken Collarbone':
    case 'Broken Arm':
    case 'Broken Leg':
    case 'Broken Hand':
    case 'Broken Foot':
      return [reset(injury)];
    default:
      return [injury];
  }
}

/**
 * Everything a battle does to an Advanced patient's injuries: the old ones are
 * strained first, then the new hits land (`Person.java:9061`). `killed` means
 * an old injury did it.
 */
export function advancedInjuriesAfterBattle(
  injuries: readonly IInjury[],
  hits: number,
  inCockpit: boolean,
  make: (suffix: string) => INewInjury,
  stress: (suffix: string) => INewInjury,
): { injuries: IInjury[]; killed: boolean } {
  let strained = 0;
  let killed = false;
  const old = injuries.flatMap((injury) => {
    const after = strain(injury, hits, () => stress(`s${strained++}`));
    killed ||= after === null;
    return after ?? [injury];
  });
  let made = 0;
  return {
    injuries: [
      ...old,
      ...hitInjuries(old, hits, inCockpit, () => make(`${made++}`)),
    ],
    killed,
  };
}
