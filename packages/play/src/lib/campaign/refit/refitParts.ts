/** What a refit's new parts cost: only what the unit did not have is bought. */
import type { UnitState } from '@/unit-editor/unitState';

import {
  partPriceMultiplier,
  type IDesignTechnology,
} from '@/lib/finances/equipmentPrice';
import { ratedActuatorName } from '@/lib/unit-cost/ratedActuator';
import { ratedEngineName } from '@/lib/unit-cost/ratedEngine';
import { spareArmorName, spareFrameName } from '@/lib/unit-cost/spareSystem';
import { ARMOR_DEFINITIONS } from '@/types/construction/ArmorType';
import {
  COCKPIT_DEFINITIONS,
  getCockpitIntroductionYear,
} from '@/types/construction/CockpitType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { ENGINE_DEFINITIONS } from '@/types/construction/EngineType';
import { GYRO_DEFINITIONS } from '@/types/construction/GyroType';
import {
  getStructurePoints,
  INTERNAL_STRUCTURE_DEFINITIONS,
} from '@/types/construction/InternalStructureType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { getHeatSinkEquipment } from '@/utils/equipment/heatSinkEquipmentUtils';

import type { ISystemPart } from '../acquisition/orderableParts';
import type { IRefitDiff } from './refitDiff';

import { looseRoundsId } from '../partIdentity';
import {
  ammunitionLoad,
  isStandInPrice,
  listPrice,
} from '../repair/supplyPrice';
import { cockpitOf, designFile, frameOf, gyroOf } from './refitTakenOff';

export interface IRefitPart {
  readonly partId: string;
  /** C-bills for all of it, before the campaign's price settings. */
  readonly value: number;
  /** What the order for it is called and how many it asks for. */
  readonly name?: string;
  readonly quantity?: number;
  /**
   * What fills it from stores. Absent when a stored part does not say which
   * unit it is for: a frame of unusual myomer and equipment made to the unit's
   * weight.
   */
  readonly stock?: {
    readonly partId: string;
    readonly name: string;
    readonly quantity: number;
    /** Rounds in a bin of ammunition or points in a lot of armor, bought whole. */
    readonly soldBy?: number;
  };
}

const oneOf = (partId: string, name: string) => ({
  stock: { partId, name, quantity: 1 },
});

/** One of a part whose name says what it fits. */
const namedAs = (name: string | undefined) =>
  name === undefined ? {} : oneOf(name, name);

/**
 * The armor a refit buys, in lots of five tons (MekHQ e7adc2c6f Refit.java:
 * 1273-1290, Armor.java:150-153). A lot costs its five tons although its points
 * are whole.
 */
function newArmor(
  { armorType }: UnitState,
  points: number,
  pointPrice: number,
): IRefitPart {
  const type = ARMOR_DEFINITIONS.find((one) => one.type === armorType);
  const lotOf = 5 * (type?.pointsPerTon ?? 16);
  const soldBy = Math.round(lotOf);
  const partId = spareArmorName(armorType) ?? 'standard-armor-pt';
  return {
    partId: 'standard-armor-pt',
    name: 'Armor Points',
    quantity: points,
    value: (points * pointPrice * lotOf) / soldBy,
    stock: {
      partId,
      name: partId === 'standard-armor-pt' ? 'Armor Points' : partId,
      quantity: points,
      soldBy,
    },
  };
}

/** The parts a refit fits that the unit did not have, at their list price. */
export function newParts(after: UnitState, fitted: IRefitDiff): IRefitPart[] {
  const design = designFile(after);
  const component = (partId: string) => ({
    partId,
    value: listPrice('component', partId, design),
  });
  const sink = getHeatSinkEquipment(after.heatSinkType);
  const engine = ratedEngineName(design);
  const madeToWeight = (partId: string) =>
    isStandInPrice(partId) && !isStandInPrice(partId, design);
  return [
    ...fitted.added.map((item) => {
      const { equipmentId: partId, weight, name } = item;
      const load =
        item.category === EquipmentCategory.AMMUNITION
          ? ammunitionLoad(partId, weight)
          : undefined;
      if (load) {
        // Stored rounds of this ammunition fill it, whichever bin held them
        // (Refit.java:1215-1236).
        return {
          partId,
          name,
          value: load.price,
          stock: {
            partId: looseRoundsId(partId),
            name: `${name} Rounds`,
            quantity: load.rounds,
            soldBy: load.roundsPerBin,
          },
        };
      }
      const { value } = component(partId);
      return {
        partId,
        name,
        // EquipmentPart.java:786: a pod-mounted part costs a quarter more.
        value: item.isOmniPodMounted ? value * 1.25 : value,
        ...(!madeToWeight(partId) && oneOf(partId, item.name)),
      };
    }),
    // MekActuator.java:130-133: the same actuator off a unit of this weight.
    ...fitted.newActuators.map(({ name }) => ({
      ...component(name),
      ...namedAs(ratedActuatorName(name, after.tonnage)),
    })),
    ...(['engine', 'gyro', 'cockpit'] as const)
      .filter((system) => fitted[system])
      .map((system) => ({
        ...component(system),
        ...namedAs(
          { engine, gyro: gyroOf(after), cockpit: cockpitOf(after) }[system],
        ),
      })),
    ...(sink
      ? Array.from({ length: fitted.sinksIn }, () => ({
          ...component(sink.id),
          ...oneOf(sink.id, sink.name),
        }))
      : []),
    ...fitted.frames.flatMap((place) => {
      const partId = `internal-structure-${place.toLowerCase().replace(/ /g, '-')}`;
      const type =
        after.frankenStructure?.typeByLocation?.[
          place.toUpperCase().replace(/ /g, '_')
        ];
      const point = listPrice('structure', partId, {
        ...design,
        ...(type && { structure: { type } }),
      });
      return [
        {
          partId,
          value: point * getStructurePoints(after.tonnage, place),
          ...namedAs(frameOf(after, place)),
        },
        // MissingMekLocation.java:331-339: a new head comes with both.
        ...(place === MechLocation.HEAD
          ? [component('sensors'), component('life support')]
          : []),
      ];
    }),
    ...(fitted.armorBought > 0
      ? [
          newArmor(
            after,
            fitted.armorBought,
            listPrice('armor', 'standard-armor-pt', design),
          ),
        ]
      : []),
  ];
}

/** The new engine, gyro, cockpit, armor and structure, for the part limits. */
export function newSystems(
  after: UnitState,
  fitted: IRefitDiff,
): ISystemPart[] {
  const { techBase, techBaseMode } = after;
  const system = <T>(
    partId: string,
    ratedAs: string | undefined,
    isNew: boolean,
    definitions: readonly (Omit<
      ISystemPart,
      'partId' | 'ratedAs' | 'technology'
    > & {
      readonly type: T;
      readonly techBase: TechBase;
    })[],
    fittedType: T,
  ): ISystemPart[] => {
    const part = isNew && definitions.find(({ type }) => type === fittedType);
    if (!part) return [];
    const { name, rulesLevel, introductionYear } = part;
    // A Clan system stays Clan on any unit; the rest follow the unit.
    const technology =
      part.techBase === TechBase.CLAN
        ? { techBase: TechBase.CLAN }
        : { techBase, techBaseMode };
    return [
      {
        partId,
        ...(ratedAs && { ratedAs }),
        name,
        rulesLevel,
        introductionYear,
        technology,
      },
    ];
  };
  return [
    ...system(
      'engine',
      ratedEngineName(designFile(after)),
      fitted.engine,
      ENGINE_DEFINITIONS,
      after.engineType,
    ),
    ...system(
      'gyro',
      gyroOf(after),
      fitted.gyro,
      GYRO_DEFINITIONS,
      after.gyroType,
    ),
    ...system(
      'cockpit',
      cockpitOf(after),
      fitted.cockpit,
      COCKPIT_DEFINITIONS,
      after.cockpitType,
    ).map((cockpit) => ({
      ...cockpit,
      introductionYear: getCockpitIntroductionYear(
        after.cockpitType,
        techBase,
        techBaseMode === TechBaseMode.MIXED,
      ),
    })),
    ...system(
      'structure',
      spareFrameName({
        location: MechLocation.HEAD,
        tonnage: after.tonnage,
        structure: after.internalStructureType,
        tripleStrength: false,
      }),
      fitted.frames.length > 0,
      INTERNAL_STRUCTURE_DEFINITIONS,
      after.internalStructureType,
    ),
    ...system(
      'standard-armor-pt',
      spareArmorName(after.armorType),
      fitted.armorBought > 0,
      ARMOR_DEFINITIONS,
      after.armorType,
    ),
  ];
}

/** Whole C-bills for a refit's parts under the campaign's part prices. */
export function refitPartsCost(
  options: Parameters<typeof partPriceMultiplier>[0],
  {
    parts,
    technology,
  }: {
    readonly parts: readonly IRefitPart[];
    readonly technology: IDesignTechnology;
  },
): number {
  return Math.round(
    parts.reduce(
      (total, { partId, value }) =>
        total + value * partPriceMultiplier(options, partId, technology),
      0,
    ),
  );
}
