/** What two designs of one unit differ in, as a refit's work sees it. */
import type { UnitState } from '@/unit-editor/unitState';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { isBimodalLAM } from '@/types/construction/lamConfig';
import {
  getLocationsForConfig,
  isValidLocationForConfig,
} from '@/types/construction/mechConfigHelpers';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { TechBase } from '@/types/enums/TechBase';
import { calculateIntegralHeatSinks } from '@/utils/construction/engineCalculations';
import { filterOutArmorSlots } from '@/utils/equipment/armorSlotUtils';
import { filterOutHeatSinks } from '@/utils/equipment/heatSinkEquipmentUtils';
import { filterOutInternalStructure } from '@/utils/equipment/internalStructureSlotUtils';
import { filterOutJumpJets } from '@/utils/equipment/jumpJetUtils';

export type RefitItem = UnitState['equipment'][number];

export const isHeatSink = (item: RefitItem): boolean =>
  filterOutHeatSinks([item]).length === 0;
export const isJumpJet = (item: RefitItem): boolean =>
  filterOutJumpJets([item]).length === 0;
/** Endo Steel, Ferro-Fibrous and the like: slots, not parts. */
const isFrameSlot = (item: RefitItem) =>
  filterOutInternalStructure(filterOutArmorSlots([item])).length === 0;
/** RefitClassGrader.isMyomer. */
const isMyomer = ({ equipmentId }: RefitItem) =>
  /triple-strength-myomer|industrial-tsm|super-cooled-myomer|^tsm/.test(
    equipmentId,
  );
const isCase = ({ equipmentId }: RefitItem) =>
  /^(?:clan-)?case(?:ii)?(?:-p-prototype)?$/.test(equipmentId);
const isPart = (item: RefitItem) =>
  !isFrameSlot(item) && !isMyomer(item) && !isCase(item);

/** Takes the first item `fits` accepts out of the list. */
function take<T>(items: T[], fits: (item: T) => boolean): T | undefined {
  const index = items.findIndex(fits);
  return index < 0 ? undefined : items.splice(index, 1)[0];
}

/** Heat sinks inside the engine. */
const engineSinks = (design: UnitState) =>
  Math.min(
    design.heatSinkCount,
    calculateIntegralHeatSinks(design.engineRating, design.engineType),
  );

/** The special myomers of a design, each kind once. */
export const myomerKinds = (design: UnitState): readonly string[] =>
  Array.from(
    new Set([
      ...design.equipment
        .filter(isMyomer)
        .map(({ equipmentId }) => equipmentId),
      ...(design.enhancement === MovementEnhancementType.TSM ? ['tsm'] : []),
    ]),
  ).sort();
const hasMyomer = (design: UnitState) => myomerKinds(design).join();

/** Actuators an arm can lack; every arm has the upper ones. */
const ARM_PARTS = [
  ['lowerArm', 'Lower Arm Actuator'],
  ['hand', 'Hand Actuator'],
] as const;

function actuators(design: UnitState): IFittedPart[] {
  return ([MechLocation.LEFT_ARM, MechLocation.RIGHT_ARM] as const)
    .filter((arm) => isValidLocationForConfig(arm, design.configuration))
    .flatMap((arm) =>
      ARM_PARTS.filter(
        ([part]) => design.armActuators?.[arm]?.[part] ?? true,
      ).map(([, name]) => ({ name, location: arm })),
    );
}

/** The locations whose frame is another one after the refit. */
function newFrames(before: UnitState, after: UnitState): MechLocation[] {
  const places = getLocationsForConfig(after.configuration);
  if (
    before.internalStructureType !== after.internalStructureType ||
    before.tonnage !== after.tonnage ||
    before.configuration !== after.configuration ||
    isBimodalLAM(before.lamType) !== isBimodalLAM(after.lamType) ||
    hasMyomer(before) !== hasMyomer(after)
  )
    return places;
  // A design that names no donors has the unit's own frame everywhere.
  const own = (before.frankenStructure ?? after.frankenStructure)?.type;
  const donor = ({ frankenStructure: frame }: UnitState, place: string) => {
    const key = place.toUpperCase().replace(/ /g, '_');
    return [
      frame?.typeByLocation?.[key] ?? frame?.type ?? own,
      frame?.locationTonnage?.[key],
    ].join();
  };
  return places.filter((place) => donor(before, place) !== donor(after, place));
}

/** Weightless fixed slots of each kind in each location (Omni units only). */
function frameSlots(design: UnitState): Map<string, Map<string, number>> {
  const counts = new Map<string, Map<string, number>>();
  for (const item of design.equipment)
    if (item.location && (isFrameSlot(item) || isMyomer(item))) {
      const place = counts.get(item.location) ?? new Map<string, number>();
      place.set(item.equipmentId, (place.get(item.equipmentId) ?? 0) + 1);
      counts.set(item.location, place);
    }
  return counts;
}

/** What two designs differ in, before it is graded. */
function changedItems(before: UnitState, after: UnitState, omni: boolean) {
  const old = before.equipment.filter(isPart);
  const samePart = (a: RefitItem, b: RefitItem) =>
    a.equipmentId === b.equipmentId &&
    a.weight === b.weight &&
    // The editor adds an Omni's heat sinks and jets without saying "pod".
    (!omni ||
      isHeatSink(a) ||
      isJumpJet(a) ||
      a.isOmniPodMounted === b.isOmniPodMounted);
  const pending = after.equipment
    .filter(isPart)
    .filter(
      (item) =>
        !take(
          old,
          (was) =>
            samePart(was, item) &&
            was.location === item.location &&
            was.isRearMounted === item.isRearMounted,
        ),
    );
  const moved: { from: RefitItem; to: RefitItem }[] = [];
  const added = pending.filter((item) => {
    const from = take(old, (was) => samePart(was, item));
    if (from) moved.push({ from, to: item });
    return !from;
  });
  return { added, moved, removed: old };
}

interface IFittedPart {
  readonly name: string;
  readonly location: string;
}

export interface IRefitDiff {
  readonly added: readonly RefitItem[];
  readonly moved: readonly {
    readonly from: RefitItem;
    readonly to: RefitItem;
  }[];
  readonly removed: readonly RefitItem[];
  readonly newActuators: readonly IFittedPart[];
  readonly oldActuators: readonly IFittedPart[];
  readonly engine: boolean;
  readonly gyro: boolean;
  readonly cockpit: boolean;
  /** The locations that get another frame. */
  readonly frames: readonly MechLocation[];
  readonly myomer: boolean;
  /** Heat sinks that go into the engine and come out of it. */
  readonly sinksIn: number;
  readonly sinksOut: number;
  readonly armor: boolean;
  /** Points fitted or taken off, and the points the unit needs more of. */
  readonly armorWork: number;
  readonly armorBought: number;
  /** Locations that get CASE and had none. */
  readonly newCase: readonly (MechLocation | undefined)[];
  /** Locations of an Omni that gain slots of Endo Steel and the like. */
  readonly slotsGained: readonly string[];
  /** Two Omni units: something that is not a pod changes, or only pods do. */
  readonly fixedOmni: boolean;
  readonly podsOnly: boolean;
}

/** Every difference that needs work. Quirks and slots within a location do not. */
export function compareDesigns(
  before: UnitState,
  after: UnitState,
): IRefitDiff {
  const omni = before.isOmni && after.isOmni;
  const { added, moved, removed } = changedItems(before, after, omni);
  const wasActuator = actuators(before);
  const newActuators = actuators(after).filter(
    (part) =>
      !take(
        wasActuator,
        (was) => was.name === part.name && was.location === part.location,
      ),
  );

  const engine =
    before.engineRating !== after.engineRating ||
    before.engineType !== after.engineType;
  // MekGyro.java:96-98: a gyro weighs by the engine's hundreds.
  const gyroTons = (design: UnitState) => Math.ceil(design.engineRating / 100);
  const gyro =
    before.gyroType !== after.gyroType || gyroTons(before) !== gyroTons(after);
  const cockpit = before.cockpitType !== after.cockpitType;
  const frames = newFrames(before, after);
  const sinks = { before: engineSinks(before), after: engineSinks(after) };
  const newSinkType = before.heatSinkType !== after.heatSinkType;
  const sinksIn = newSinkType
    ? sinks.after
    : Math.max(0, sinks.after - sinks.before);
  const sinksOut = newSinkType
    ? sinks.before
    : Math.max(0, sinks.before - sinks.after);

  const newArmor = before.armorType !== after.armorType;
  const armorFaces = Array.from(
    new Set([
      ...Object.keys(before.armorAllocation),
      ...Object.keys(after.armorAllocation),
    ]),
  ).map((face) => ({
    old: before.armorAllocation[face] ?? 0,
    next: after.armorAllocation[face] ?? 0,
  }));
  const armorWork = armorFaces.reduce(
    (points, { old, next }) =>
      points + (newArmor ? old + next : Math.abs(next - old)),
    0,
  );
  const armorBought = armorFaces.reduce(
    (points, { old, next }) => points + next - (newArmor ? 0 : old),
    0,
  );

  const caseIn = (design: UnitState) =>
    new Set(design.equipment.filter(isCase).map(({ location }) => location));
  // A Clan unit has CASE everywhere already.
  const newCase =
    before.techBase === TechBase.CLAN
      ? []
      : Array.from(caseIn(after)).filter((place) => !caseIn(before).has(place));

  const slotsBefore = frameSlots(before);
  const slotsAfter = frameSlots(after);
  const slotPlaces = omni
    ? Array.from(new Set([...slotsBefore.keys(), ...slotsAfter.keys()]))
    : [];
  const holds = (slots: typeof slotsAfter, place: string, id: string) =>
    slots.get(place)?.get(id) ?? 0;
  const slotKinds = Array.from(
    new Set(
      [...slotsBefore.values(), ...slotsAfter.values()].flatMap((kinds) =>
        Array.from(kinds.keys()),
      ),
    ),
  );
  const changedSlots = (sign: 1 | -1) =>
    slotPlaces.filter((place) =>
      slotKinds.some(
        (id) =>
          sign *
            (holds(slotsAfter, place, id) - holds(slotsBefore, place, id)) >
          0,
      ),
    );
  const slotsGained = changedSlots(1);

  const isPod = (item: RefitItem) =>
    item.isOmniPodMounted || isHeatSink(item) || isJumpJet(item);
  const fixedChanged =
    omni &&
    (engine ||
      gyro ||
      cockpit ||
      frames.length > 0 ||
      sinksIn + sinksOut > 0 ||
      armorWork > 0 ||
      newArmor ||
      slotsGained.length > 0 ||
      changedSlots(-1).length > 0 ||
      [...added, ...removed, ...moved.map(({ to }) => to)].some(
        (item) => !isPod(item),
      ));

  return {
    added,
    moved,
    removed,
    newActuators,
    oldActuators: wasActuator,
    engine,
    gyro,
    cockpit,
    frames,
    myomer: hasMyomer(before) !== hasMyomer(after),
    sinksIn,
    sinksOut,
    armorWork,
    armorBought,
    armor: newArmor || armorWork > 0,
    newCase,
    slotsGained,
    fixedOmni: fixedChanged,
    podsOnly: omni && !fixedChanged,
  };
}
