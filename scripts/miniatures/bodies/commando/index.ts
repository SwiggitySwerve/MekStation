import { mapVertices, partList, type IPart } from '../mesh';
import { arm } from './arm';
import { head } from './head';
import { leg } from './leg';
import { torso } from './torso';

export function commando(): IPart[] {
  const { part: add, parts } = partList();
  // Room above the helmet for a longer aerial.
  const part: typeof add = (name, mesh) =>
    add(
      name,
      mapVertices(mesh, ([x, y, z]) => [x * 0.975, y * 0.975, z * 0.975]),
    );
  // The head stands a little clear of the collar.
  head((name, mesh) =>
    part(
      name,
      mapVertices(mesh, ([x, y, z]) => [x, y + 3.6, z + 1.2]),
    ),
  );
  torso(part);
  for (const s of [1, -1] as const) {
    arm(part, s);
    leg(part, s);
  }
  return parts;
}
