/** @spec docs/miniature-weapon-mounts.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { weldKey, type Vec3 } from '../mesh';
import { commando } from './index';

type Finish = Pick<IMiniatureSurface, 'group' | 'material'>;

function finish(name: string): Finish {
  const lower =
    /^(?:[lr]l-|ct-(?:frame-(?:hips|sump|waist)|belt|pelvis|buckle))/.test(
      name,
    );
  const dark =
    name.includes('-frame-') ||
    /^[lr]a-(?:palm|finger|thumb|knuckle)/.test(name);
  return {
    group: lower ? G.Lower : G.Upper,
    material: name.includes('-glass-') ? M.Eye : dark ? M.Frame : M.Armor,
  };
}

// Simplification retains original vertices. Match them before conversion to
// tabletop units, so a hanging hand and a raised knee can overlap in height.
export function commandoPaint(): (p: Vec3) => Finish {
  const byPoint = new Map<string, Finish>();
  for (const { name, mesh } of commando()) {
    const label = finish(name);
    for (const triangle of mesh)
      for (const p of triangle) {
        const key = weldKey(p);
        const prior = byPoint.get(key);
        if (
          prior &&
          (prior.material !== label.material || prior.group !== label.group)
        )
          throw Error('Conflicting Commando finishes at ' + key);
        byPoint.set(key, label);
      }
  }
  return (p) => {
    const label = byPoint.get(weldKey(p));
    if (!label) throw Error('Unknown Commando vertex ' + p.join(','));
    return label;
  };
}
