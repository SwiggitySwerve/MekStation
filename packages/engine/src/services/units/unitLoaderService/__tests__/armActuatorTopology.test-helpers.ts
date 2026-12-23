import { MechLocation } from '@/types/construction';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { createHeatSinkEquipmentList } from '@/utils/equipment/heatSinkEquipmentUtils';

import warhammer from '../../../../../../../public/data/units/battlemechs/1-age-of-war/standard/Warhammer WHM-6R.json';
import { createUnitSession } from '../createUnitSession';
import { normalizeUnitConfiguration } from '../normalizeUnitConfiguration';
import { parseUnit } from '../unitContractAdapter';

export function loadedWarhammer() {
  const sinks = createHeatSinkEquipmentList(HeatSinkType.SINGLE, 2).map(
    (sink, index) => ({
      ...sink,
      location: index === 0 ? MechLocation.LEFT_ARM : MechLocation.RIGHT_ARM,
      slots: [3],
    }),
  );
  return createUnitSession(
    normalizeUnitConfiguration(parseUnit(warhammer), sinks),
    {
      id: 'warhammer-actuator-regression',
      createdAt: 1,
    },
  );
}
