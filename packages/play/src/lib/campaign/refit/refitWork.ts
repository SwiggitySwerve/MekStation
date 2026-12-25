/**
 * The work a refit takes: its class, why, its hours and the parts it must buy.
 * The one owner of these rules, which are MekHQ's at e7adc2c6f: `Refit.java`
 * `calculate` (544-1137) and `RefitClassGrader.java`. The class is that of the
 * biggest change. Every order is a design of the player's, so MekHQ's refit kit
 * rules never apply. See refitPipeline.RULES.md.
 */
import type { IDesignTechnology } from '@/lib/finances/equipmentPrice';
import type { UnitState } from '@/unit-editor/unitState';

import { RefitClass, type IRefitSpare } from '@/types/campaign/Refit';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { ISystemPart } from '../acquisition/orderableParts';

import { REFIT_CLASS_ORDER } from './refitClass';
import {
  compareDesigns,
  isHeatSink,
  isJumpJet,
  type RefitItem,
} from './refitDiff';
import { newParts, newSystems, type IRefitPart } from './refitParts';
import { takenOff } from './refitTakenOff';

export interface IRefitWork {
  /** Undefined when nothing on the unit needs work. */
  readonly refitClass?: RefitClass;
  /** Every change that needs work, the biggest first, each named once. */
  readonly reasons: readonly {
    readonly refitClass: RefitClass;
    readonly text: string;
  }[];
  /** Whole hours of tech work. */
  readonly hours: number;
  readonly parts: readonly IRefitPart[];
  /** Which of those are systems, with what the part limits ask about them. */
  readonly systems: readonly ISystemPart[];
  /** What it puts into stores when it is done (`refitTakenOff.ts`). */
  readonly toStores: readonly IRefitSpare[];
  readonly technology: IDesignTechnology;
}

/** MekHQ grades such changes as none, and offers no refit for them. */
export const NO_REFIT_WORK =
  'These changes need no work on the unit: quirks belong to a design, and slots inside a location are free to use. Change a part to order a refit.';

/** Minutes to install a part, and to take it off (the parts' getBaseTime). */
const MINUTES = {
  item: 120,
  heatSink: 90,
  jumpJet: 60,
  actuator: 90,
  gyro: 200,
  cockpit: 300,
  engine: 360,
  locationIn: 240,
  locationOut: 90,
  armorPoint: 5,
  caseAdded: 60,
  weightlessSlots: 60,
  podLocation: 30,
} as const;

/** Refit.java getTimeMultiplier for a custom job. */
const TIME_MULTIPLIER: Partial<Readonly<Record<RefitClass, number>>> = {
  [RefitClass.A]: 2,
  [RefitClass.B]: 3,
  [RefitClass.C]: 5,
  [RefitClass.D]: 8,
  [RefitClass.E]: 9,
  [RefitClass.F]: 10,
};

const placeName = (location: string | undefined) => location ?? 'unit';
const minutesFor = (item: RefitItem) =>
  isHeatSink(item)
    ? MINUTES.heatSink
    : isJumpJet(item)
      ? MINUTES.jumpJet
      : MINUTES.item;

/** The work of turning one design into another. */
export function refitWork(before: UnitState, after: UnitState): IRefitWork {
  const diff = compareDesigns(before, after);
  const {
    added,
    moved,
    removed,
    newActuators,
    oldActuators,
    engine,
    gyro,
    cockpit,
    frames,
    myomer,
    sinksIn,
    sinksOut,
    armorWork,
    armor,
    newCase,
    slotsGained,
    fixedOmni,
    podsOnly,
  } = diff;

  const steps: { refitClass: RefitClass; text: string }[] = [];
  const grade = (refitClass: RefitClass, text: string) => {
    if (
      !steps.some(
        (step) => step.refitClass === refitClass && step.text === text,
      )
    )
      steps.push({ refitClass, text });
  };

  let minutes = 0;
  if (podsOnly) {
    const names = (items: readonly { name: string }[]) =>
      Array.from(new Set(items.map(({ name }) => name)))
        .map((name) => {
          const many = items.filter((item) => item.name === name).length;
          return many > 1 ? `${many} × ${name}` : name;
        })
        .join(', ');
    const goingIn = [
      ...added,
      ...newActuators,
      ...moved.map(({ to }) => to),
      ...newCase.map((location) => ({ name: 'CASE', location })),
    ];
    const comingOut = [
      ...removed,
      ...oldActuators,
      ...moved.map(({ from }) => from),
    ];
    const places = new Set(
      [...comingOut, ...goingIn].map(({ location }) => location),
    );
    for (const place of Array.from(places)) {
      const here = <T extends { location?: string }>(items: readonly T[]) =>
        items.filter(({ location }) => location === place);
      const [out, into] = [names(here(comingOut)), names(here(goingIn))];
      const what =
        out && into
          ? `${out} becomes ${into}`
          : into
            ? `adds ${into}`
            : `removes ${out}`;
      grade(RefitClass.Omni, `In the ${placeName(place)}: ${what}`);
    }
    minutes = MINUTES.podLocation * places.size;
  } else {
    if (fixedOmni)
      grade(RefitClass.F, 'Altering the fixed components of an Omni unit');
    for (const place of slotsGained)
      grade(
        RefitClass.F,
        `Moving fixed slots such as Endo Steel into the ${place}`,
      );
    if (myomer) grade(RefitClass.F, 'Changing the myomer');
    else if (frames.length > 0)
      grade(RefitClass.F, 'Changing the internal structure');
    if (engine) grade(RefitClass.E, 'Changing the engine type or rating');
    if (cockpit) grade(RefitClass.E, 'Changing the cockpit');
    if (gyro) grade(RefitClass.D, 'Changing the gyro');
    for (const place of newCase)
      grade(
        RefitClass.D,
        `Adding CASE to the ${placeName(place)}, which had none`,
      );

    // Armor and moved parts leave nothing to replace (Refit.java 1853-1866).
    const emptied = new Set<string | undefined>([
      ...removed.map(({ location }) => location),
      ...oldActuators.map(({ location }) => location),
      ...frames,
      ...(gyro ? [MechLocation.CENTER_TORSO] : []),
      ...(cockpit ? [MechLocation.HEAD] : []),
    ]);
    emptied.delete(undefined);
    const addedPart = (name: string, location: string | undefined) =>
      emptied.has(location)
        ? grade(
            RefitClass.B,
            `Adding ${name} to the ${placeName(location)}, where something was removed`,
          )
        : grade(
            RefitClass.C,
            `Adding ${name} to the ${placeName(location)}, where nothing was removed`,
          );
    for (const item of added)
      if (item.splitSlots || item.spreadSlots?.length)
        grade(
          RefitClass.D,
          `Adding ${item.name}, which takes slots in more than one location`,
        );
      else addedPart(item.name, item.location);
    for (const part of newActuators) addedPart(part.name, part.location);
    for (const { from, to } of moved)
      if (from.location === to.location)
        grade(
          RefitClass.B,
          `Changing the facing of ${to.name} in the ${placeName(to.location)}`,
        );
      else
        grade(
          RefitClass.C,
          `Moving ${to.name} from the ${placeName(from.location)} to the ${placeName(to.location)}`,
        );
    if (sinksIn + sinksOut > 0)
      grade(RefitClass.B, 'Changing the heat sinks built into the engine');
    if (armor) grade(RefitClass.A, 'Changing armor');
    if (removed.length + oldActuators.length > 0)
      grade(RefitClass.A, 'Removing components');

    const total = (items: readonly RefitItem[]) =>
      items.reduce((sum, item) => sum + minutesFor(item), 0);
    minutes =
      total(added) +
      total(removed) +
      total(moved.map(({ to }) => to)) +
      (newActuators.length + oldActuators.length) * MINUTES.actuator +
      (engine ? 2 * MINUTES.engine : 0) +
      (gyro ? 2 * MINUTES.gyro : 0) +
      (cockpit ? 2 * MINUTES.cockpit : 0) +
      frames.length * (MINUTES.locationIn + MINUTES.locationOut) +
      (sinksIn + sinksOut) * MINUTES.heatSink +
      armorWork * MINUTES.armorPoint +
      newCase.length * MINUTES.caseAdded +
      slotsGained.length * MINUTES.weightlessSlots;
  }

  const reasons = steps.toSorted(
    (a, b) =>
      REFIT_CLASS_ORDER.indexOf(b.refitClass) -
      REFIT_CLASS_ORDER.indexOf(a.refitClass),
  );
  const refitClass = reasons[0]?.refitClass;
  const multiplier = (refitClass && TIME_MULTIPLIER[refitClass]) ?? 1;
  const prototype = [before, after].some(({ equipment }) =>
    equipment.some(
      ({ equipmentId }) => equipmentId === 'prototype-triple-strength-myomer',
    ),
  );
  return {
    refitClass,
    reasons,
    hours: Math.ceil((minutes * multiplier * (prototype ? 2 : 1)) / 60),
    technology: { techBase: after.techBase, techBaseMode: after.techBaseMode },
    parts: refitClass ? newParts(after, diff) : [],
    systems: refitClass ? newSystems(after, diff) : [],
    toStores: takenOff(before, after, diff),
  };
}
