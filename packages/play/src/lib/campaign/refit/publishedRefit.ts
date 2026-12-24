/**
 * Published Refits Only (MekHQ e7adc2c6f CampaignOption.java:298,
 * ChooseRefitDialog.java:434-437): the design a refit ends in must be a
 * published one. A refit here starts from an edited design, so it is published
 * when turning a catalog design of its chassis and weight into it takes no
 * work (`refitWork.ts`). The screen and the order both ask here.
 */
import type { UnitState } from '@/unit-editor/unitState';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { unitLoaderService } from '@/services/units/unitLoaderService';

import { refitWork } from './refitWork';

/** The catalog designs of this design's chassis and weight that can be read. */
export async function loadPublishedDesigns({
  chassis,
  tonnage,
}: Pick<UnitState, 'chassis' | 'tonnage'>): Promise<readonly UnitState[]> {
  const index = await getCanonicalUnitService().getIndex({
    family: 'battlemechs',
  });
  const loaded = await Promise.all(
    index
      .filter((entry) => entry.chassis === chassis && entry.tonnage === tonnage)
      .map(({ id }) => unitLoaderService.loadCanonicalUnit(id)),
  );
  return loaded.flatMap(({ state }) => (state ? [state] : []));
}

/** Why this design may not be ordered, or undefined when it is a published one. */
export function publishedRefitRefusal(
  design: UnitState | undefined,
  published: readonly UnitState[],
): string | undefined {
  if (
    design &&
    published.some((one) => refitWork(one, design).refitClass === undefined)
  )
    return;
  return `This is not a published ${design?.chassis ?? 'catalog'} design, so it cannot be ordered.`;
}
