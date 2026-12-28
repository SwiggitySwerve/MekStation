/** @spec docs/miniature-weapon-mounts.md */
import type { IPart } from './mesh';

import { shells } from './measure';
import { spider } from './spider';

// Only the visor is glass. The mouth, exhaust throats, hands and moving
// joints are dark. The lamp lenses and the web under the armor take paint.
function paintName(name: string): string {
  if (name === 'hd-glass-visor') return name;
  const panel = name.replace('-glass-', '-lens-').replace(/-rim$/, '-edge');
  if (/^hd-(brow|sill|glass-mouth)|^[lr]a-hand-/.test(name))
    return panel.replace('-', '-frame-');
  if (
    /^ct-frame-waist|^[lr]a-frame-elbow|^[lr]l-frame-(hip|knee|hinge|ankle)|^[lr]t-frame-jet-/.test(
      name,
    )
  )
    return panel;
  return panel.replace('-frame-', '-joint-');
}

export function spiderPaintParts(): IPart[] {
  return spider().flatMap(({ name, mesh }) => {
    if (!name.endsWith('-frame-tower-recess'))
      return [{ name: paintName(name), mesh }];
    // Each recess contains an armor tile followed by a dark arch. Separate
    // their paint without changing a triangle or its position in the STL.
    return shells(mesh)
      .sort((a, b) => mesh.indexOf(a.mesh[0]) - mesh.indexOf(b.mesh[0]))
      .map((shell, i) => ({
        name: i === 0 ? name.replace('frame-tower-recess', 'tower-tile') : name,
        mesh: shell.mesh,
      }));
  });
}
