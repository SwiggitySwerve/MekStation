/**
 * MegaMek's technology facts of a part the equipment catalog has no record for,
 * by the name campaigns give it: engines, gyros, cockpits, frames, armor,
 * actuators, sensors and life support.
 */
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import {
  namedTechnology,
  systemTechnology,
  type PartTechnology,
} from '@/utils/construction/partTechnology';

import { ACTUATOR_COST, ratedActuator } from './ratedActuator';
import { ratedEngine } from './ratedEngine';
import { spareSystem } from './spareSystem';

const VEHICLE_PLACE = /-(?:front|left|right|rear|body|turret.*|rotor)$/;

export function systemTechnologyOf(part: string): PartTechnology | undefined {
  const id = part
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  if (/^standard-armor(?:-pt)?$/.test(id))
    return systemTechnology('armor', ArmorTypeEnum.STANDARD);
  if (id.startsWith('internal-structure-'))
    return VEHICLE_PLACE.test(id)
      ? namedTechnology(id.endsWith('-rotor') ? 'Rotor' : 'Vehicle Location')
      : systemTechnology('structure', InternalStructureType.STANDARD);
  if (id === 'sensors') return namedTechnology('Sensors');
  if (id === 'life-support') return namedTechnology('Life Support');
  const actuator = ratedActuator(id);
  if (actuator || id.replaceAll('-', ' ') in ACTUATOR_COST)
    return namedTechnology(
      (actuator?.tonnage ?? 0) > 100 ? 'Superheavy Actuator' : 'Actuator',
    );
  const engine = ratedEngine(id);
  if (engine) return systemTechnology('engine', engine.type, engine.rating);
  const spare = spareSystem(id);
  return spare && systemTechnology(spare.system, spare.type);
}
