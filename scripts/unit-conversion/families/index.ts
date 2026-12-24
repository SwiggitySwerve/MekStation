/** Every ported unit family. A new family needs its own file and one line here. */
import type { Family } from '../catalog';

import { aerospaceFamily } from './aerospace';
import { battlearmorFamily } from './battlearmor';
import { battlemechFamily } from './battlemech';
import { buildingFamily } from './building';
import { capitalFamily } from './capital';
import { gunEmplacementFamily } from './gunemplacement';
import { handheldFamily } from './handheld';
import { infantryFamily } from './infantry';
import { protomechFamily } from './protomech';
import { vehicleFamily } from './vehicle';

export const FAMILIES: readonly Family[] = [
  aerospaceFamily,
  battlearmorFamily,
  battlemechFamily,
  buildingFamily,
  capitalFamily,
  gunEmplacementFamily,
  handheldFamily,
  infantryFamily,
  protomechFamily,
  vehicleFamily,
];

/** One family by its catalog name, or every family for `all`. */
export function findFamilies(name: string): readonly Family[] {
  const found =
    name === 'all' ? FAMILIES : FAMILIES.filter((item) => item.name === name);
  if (found.length === 0)
    throw new Error(
      `Unknown family ${name}; use all or ${FAMILIES.map((item) => item.name).join(', ')}`,
    );
  return found;
}
