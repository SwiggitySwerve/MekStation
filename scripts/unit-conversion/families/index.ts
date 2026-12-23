/** Every ported unit family. A new family needs its own file and one line here. */
import type { Family } from '../catalog';

import { battlearmorFamily } from './battlearmor';
import { capitalFamily } from './capital';
import { protomechFamily } from './protomech';

export const FAMILIES: readonly Family[] = [
  protomechFamily,
  battlearmorFamily,
  capitalFamily,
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
