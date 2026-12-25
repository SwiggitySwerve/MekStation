/**
 * The injuries of Alternate Advanced Medical: where a hit lands, what it
 * breaks and what that does later. Line numbers are at MekHQ e7adc2c6f, the
 * files in `mekhq/campaign/personnel/medical/advancedMedicalAlternate`.
 * Diseases, implants, prosthetic types and their surgery are not here.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';

import { entryAt } from '@/utils/indexed';

import type { RandomFn } from './standardMedical';

import { roll1d6, roll2d6 } from '../utils/campaignDice';
import { healingDays } from './advancedMedical';

/** Days at multiplier 1 (`AlternateInjuries.java`, the `_HEALING_DAYS`). */
const BURN = 4;
const SENSES = 4;
const FRACTURE = 21;
const BRUISE = 14;
const AMPUTATION = 10;
export const BLOOD_LOSS_DAYS = 14;
export const COMPLICATION_DAYS = 14;

type Row = readonly [type: string, location: string, days: number];

const burn = (at: string): Row => [`Burned ${at}`, at, BURN];
const fracture = (at: string): Row => [`${at} Fracture`, at, FRACTURE];
const compound = (at: string): Row => [
  `${at} Fracture (Compound)`,
  at,
  FRACTURE,
];

const arm = (side: string): readonly Row[] => [
  burn(`Upper ${side} Arm`),
  compound(`Upper ${side} Arm`),
  compound(`${side} Elbow`),
  fracture(`${side} Shoulder`),
  compound(`${side} Shoulder`),
];
const hand = (side: string): readonly Row[] => [
  burn(`${side} Hand`),
  compound(`${side} Hand`),
  compound(`${side} Wrist`),
  compound(`${side} Forearm`),
  compound(`${side} Forearm`),
];
const leg = (side: string): readonly Row[] => [
  burn(`${side} Thigh`),
  [`Bruised ${side} Femur`, `${side} Femur`, 21],
  fracture(`${side} Femur`),
  compound(`${side} Femur`),
  fracture(`${side} Hip`),
];
const foot = (side: string): readonly Row[] => [
  burn(`${side} Calf`),
  fracture(`${side} Foot`),
  fracture(`${side} Ankle`),
  fracture(`${side} Knee`),
  compound(`${side} Shin`),
];

/** What a d6 of 1 to 5 hits at each place (`InjuryLocationService.java`). */
const SECONDARY: Readonly<Record<string, readonly Row[]>> = {
  Head: [
    ['Facial Burn', 'Face', BURN],
    ['Hearing Loss', 'Ears', SENSES],
    ['Blindness', 'Eyes', SENSES],
    fracture('Jaw'),
    fracture('Skull'),
  ],
  Chest: [
    burn('Chest'),
    fracture('Ribs'),
    ['Smoke Inhalation', 'Lungs', 1],
    ['Collapsed Lung', 'Lungs', 21],
    ['Heart Trauma', 'Heart', 14],
  ],
  Abdomen: [
    ['Abdominal Burn', 'Abdomen', BURN],
    ['Bruised Organ', 'Organs', BRUISE],
    ['Organ Trauma', 'Organs', 21],
    ['Pelvic Fracture', 'Groin', FRACTURE],
    ['Disemboweled', 'Abdomen', 21],
  ],
  'Left Arm': arm('Left'),
  'Right Arm': arm('Right'),
  'Left Hand': hand('Left'),
  'Right Hand': hand('Right'),
  'Left Leg': leg('Left'),
  'Right Leg': leg('Right'),
  'Left Foot': foot('Left'),
  'Right Foot': foot('Right'),
};

/**
 * Where 2d6 lands, the first place still there winning; a 7 is a leg
 * (`InjuryLocationService.java`, `PRIMARY_LOCATION_FALLBACK_TABLE`).
 */
const PRIMARY: Readonly<Record<number, readonly string[]>> = {
  2: ['Head', 'Chest'],
  3: ['Left Foot', 'Left Leg', 'Abdomen'],
  4: ['Left Hand', 'Left Arm', 'Chest'],
  5: ['Left Arm', 'Chest'],
  6: ['Abdomen'],
  8: ['Chest'],
  9: ['Right Hand', 'Right Arm', 'Chest'],
  10: ['Right Arm', 'Chest'],
  11: ['Right Foot', 'Right Leg', 'Abdomen'],
  12: ['Head', 'Chest'],
};

/** Each place that is part of a larger one (`BodyLocation.java:54-105`). */
const PARENT: Readonly<Record<string, string>> = Object.fromEntries([
  ...['Face', 'Ears', 'Eyes', 'Jaw', 'Skull'].map((at) => [at, 'Head']),
  ...['Ribs', 'Lungs', 'Heart', 'Organs'].map((at) => [at, 'Chest']),
  ['Groin', 'Abdomen'],
  ...['Left', 'Right'].flatMap((side) => [
    [`Upper ${side} Arm`, `${side} Arm`],
    [`${side} Elbow`, `${side} Arm`],
    [`${side} Shoulder`, `${side} Arm`],
    [`${side} Hand`, `${side} Arm`],
    [`${side} Wrist`, `${side} Hand`],
    [`${side} Forearm`, `${side} Hand`],
    [`${side} Thigh`, `${side} Leg`],
    [`${side} Femur`, `${side} Leg`],
    [`${side} Hip`, `${side} Leg`],
    [`${side} Foot`, `${side} Leg`],
    [`${side} Calf`, `${side} Foot`],
    [`${side} Ankle`, `${side} Foot`],
    [`${side} Knee`, `${side} Foot`],
    [`${side} Shin`, `${side} Foot`],
  ]),
]);

const isLimb = (location: string) => /(Arm|Hand|Leg|Foot)$/.test(location);

/** A limb that is gone, under this system or Advanced, with no implant. */
export const isMissingLimb = ({ type, hasProsthetic }: IInjury): boolean =>
  !hasProsthetic &&
  (type === 'Missing Limb' || /^Severed (Left|Right) /.test(type));

/** Whether `location` is `whole` or a part of it. */
function isWithin(location: string, whole: string): boolean {
  let at: string | undefined = location;
  while (at && at !== whole) at = PARENT[at];
  return at === whole;
}

/**
 * The head, torso part or limb, hand or foot a place belongs to
 * (`BodyLocation.java:116`, `:202`).
 */
export function primaryLocation(location: string): string {
  let at = location;
  while (!SECONDARY[at] && PARENT[at]) at = PARENT[at]!;
  return at;
}

/**
 * How badly someone is hurt: every injury counts 1 unless an implant makes up
 * for it (`Injury.java:249`), and so does every wound no injury stands for.
 */
export function injurySeverity({
  wounds,
  injuries = [],
}: Pick<ICampaignRosterEntry, 'wounds' | 'injuries'>): number {
  return (
    injuries.filter(({ hasProsthetic }) => !hasProsthetic).length +
    Math.max(0, wounds - injuries.length)
  );
}

/**
 * What the injuries take off Body: a broken rib 1 and a collapsed lung 2
 * (`InjuryEffect.java`), each counted once (`AdvancedMedicalAlternate.java`,
 * `getAllActiveInjuryEffects`).
 */
export function bodyInjuryModifier(injuries: readonly IInjury[]): number {
  const has = (wanted: string) =>
    injuries.some((one) => one.type === wanted && !one.hasProsthetic);
  return (has('Ribs Fracture') ? -1 : 0) + (has('Collapsed Lung') ? -2 : 0);
}

export interface INewInjury {
  readonly id: string;
  readonly date: Date;
  readonly abilities: readonly string[];
  /** Their Toughness score; absent means 0. */
  readonly toughness?: number;
  readonly random: RandomFn;
}

/** An injury that will take `baseDays`, scaled for this person. */
export function alternateInjury(
  type: string,
  location: string,
  baseDays: number,
  severity: number,
  { id, date, abilities, toughness, random }: INewInjury,
): IInjury {
  const days = healingDays(baseDays * severity, abilities, random, toughness);
  return {
    id,
    type,
    location,
    severity,
    daysToHeal: days,
    originalDays: days,
    permanent: false,
    acquired: date,
  };
}

/**
 * One hit: a place, then a d6. A 6 doubles the healing time and rolls again,
 * a second 6 triples it, and a limb hit that hard is gone
 * (`InjuryLocationService.java`, `rollForSecondaryLocationAndDurationMultiplier`).
 */
function oneHit(missing: ReadonlySet<string>, make: INewInjury): IInjury {
  const { random } = make;
  const first = (places: readonly string[]) =>
    places.find((at) => !missing.has(at)) ?? 'Chest';
  const roll = roll2d6(random);
  const place = first(
    roll === 7
      ? [random() < 0.5 ? 'Left Leg' : 'Right Leg', 'Abdomen']
      : (PRIMARY[roll] ?? ['Chest']),
  );
  let multiplier = 1;
  let second = roll1d6(random);
  while (second === 6 && multiplier < 3) {
    multiplier += 1;
    second = roll1d6(random);
  }
  if (second === 6) second = Math.floor(random() * 5) + 1;
  if (multiplier === 3 && isLimb(place))
    return {
      id: make.id,
      type: `Severed ${place}`,
      location: place,
      severity: multiplier,
      daysToHeal: 0,
      permanent: true,
      acquired: make.date,
    };
  const [type, location, days] = entryAt(SECONDARY, place)[second - 1]!;
  return alternateInjury(type, location, days, multiplier, make);
}

/** The injuries that put someone's blood out when they fight again. */
const BLEEDS = new Set(['Heart Trauma', 'Organ Trauma', 'Disemboweled']);

/**
 * Everything a battle does to an Alternate patient's injuries: old internal
 * injuries bleed (`AlternateInjuries.java:543`, `:574`, `:599`), each new hit
 * adds one injury, whatever sat on a lost limb goes with it, and the first
 * limb lost also needs time to recover (`InjuryUtil.java:171-240`).
 */
export function alternateInjuriesAfterBattle(
  injuries: readonly IInjury[],
  hits: number,
  make: (suffix: string) => INewInjury,
): IInjury[] {
  const bled = injuries
    .filter(({ type }) => BLEEDS.has(type))
    .map((_, index) =>
      alternateInjury(
        'Blood Loss',
        'Body',
        BLOOD_LOSS_DAYS,
        1,
        make(`b${index}`),
      ),
    );
  const missing = new Set(
    injuries.filter(isMissingLimb).map(({ location }) => location),
  );
  let fresh: IInjury[] = [];
  for (let index = 0; index < hits; index++) {
    const injury = oneHit(missing, make(`${index}`));
    fresh.push(injury);
    if (isMissingLimb(injury)) missing.add(injury.location);
  }
  const lost = fresh.find(isMissingLimb);
  // Five new injuries make room for the sixth (`InjuryUtil.java:229`).
  if (lost && fresh.length === 5) {
    const spare = fresh.find((one) => !isMissingLimb(one));
    fresh = fresh.filter((one) => one !== spare);
  }
  const all = [...injuries, ...bled, ...fresh].filter(
    (one) =>
      isMissingLimb(one) ||
      !Array.from(missing).some((limb) => isWithin(one.location, limb)),
  );
  if (lost)
    all.push(
      alternateInjury(
        'Amputation Recovery',
        lost.location,
        AMPUTATION,
        1,
        make('a'),
      ),
    );
  return all;
}
