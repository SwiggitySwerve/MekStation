/** What a refit's new parts cost: only what the unit did not have is bought. */
import type { UnitState } from '@/unit-editor/unitState';

import {
  partPriceMultiplier,
  type IDesignTechnology,
} from '@/lib/finances/equipmentPrice';
import { catalogPrice } from '@/lib/unit-cost/catalogPrice';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { getStructurePoints } from '@/types/construction/InternalStructureType';
import { EquipmentCategory } from '@/types/equipment';
import { getHeatSinkEquipment } from '@/utils/equipment/heatSinkEquipmentUtils';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import type { IRefitDiff } from './refitDiff';

import { listPrice } from '../repair/supplyPrice';

export interface IRefitPart {
  readonly partId: string;
  /** C-bills for all of it, before the campaign's price settings. */
  readonly value: number;
}

/** The parts a refit fits that the unit did not have, at their list price. */
export function newParts(after: UnitState, fitted: IRefitDiff): IRefitPart[] {
  const design = serializeCustomUnitState(after, {
    id: after.id,
    chassis: after.chassis,
    variant: after.model,
    era: '',
  });
  const component = (partId: string) => ({
    partId,
    value: listPrice('component', partId, design),
  });
  const sink = getHeatSinkEquipment(after.heatSinkType);
  return [
    ...fitted.added.map((item) => {
      const { equipmentId: partId, weight } = item;
      const perTon =
        item.category === EquipmentCategory.AMMUNITION
          ? catalogPrice(partId, 'ammunition')
          : undefined;
      if (perTon) return { partId, value: perTon * weight };
      const { value } = component(partId);
      // EquipmentPart.java:786: a pod-mounted part costs a quarter more.
      return { partId, value: item.isOmniPodMounted ? value * 1.25 : value };
    }),
    ...fitted.newActuators.map(({ name }) => component(name)),
    ...(['engine', 'gyro', 'cockpit'] as const)
      .filter((system) => fitted[system])
      .map(component),
    ...(sink
      ? Array.from({ length: fitted.sinksIn }, () => component(sink.id))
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
        { partId, value: point * getStructurePoints(after.tonnage, place) },
        // MissingMekLocation.java:331-339: a new head comes with both.
        ...(place === MechLocation.HEAD
          ? [component('sensors'), component('life support')]
          : []),
      ];
    }),
    ...(fitted.armorBought > 0
      ? [
          {
            partId: 'standard-armor-pt',
            value:
              fitted.armorBought *
              listPrice('armor', 'standard-armor-pt', design),
          },
        ]
      : []),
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
