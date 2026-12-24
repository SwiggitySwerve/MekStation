/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IVertexFinish } from '../../convert';
import type { IIndexedMesh } from '../../stl';

import { weldKey } from '../mesh';
import { valkyrie } from './index';

/** The windshields and the jet wells each have their own rim. Paint follows
 * the individual shells even where their bounding boxes overlap. */
function finish(name: string): IVertexFinish {
  const lower = /^[rl]l-|^ct-(apron|girdle|frame-waist)$/.test(name);
  const group = lower ? G.Lower : G.Upper;
  if (name.startsWith('hd-glass')) return { group, material: M.Eye };
  if (/-frame-|^la-(palm|finger|thumb)|^hd-seal/.test(name))
    return { group, material: M.Frame };
  if (/-rim|-bearing|-knee-band|-inner-hinge|-pivot-band/.test(name))
    return { group, material: M.Weapon };
  return { group, material: M.Armor };
}

/** Mesh simplification keeps a subset of the welded STL corners. Recover
 * each surviving corner's part before applying the print's pivot or scale. */
export function valkyrieFinishes(
  { positions }: IIndexedMesh,
  remap: Uint32Array,
): IVertexFinish[] {
  const byPoint = new Map<string, IVertexFinish>();
  for (const { name, mesh } of valkyrie()) {
    const label = finish(name);
    for (const triangle of mesh)
      for (const v of triangle) {
        const key = weldKey(v);
        const prior = byPoint.get(key);
        if (prior && prior !== label)
          throw Error('Shared Valkyrie corner on ' + name);
        byPoint.set(key, label);
      }
  }
  const result: IVertexFinish[] = [];
  for (let i = 0; i < remap.length; i++) {
    const dest = remap[i];
    if (dest >= remap.length) continue;
    const k = i * 3;
    const label = byPoint.get(
      weldKey([positions[k], positions[k + 1], positions[k + 2]]),
    );
    if (!label) throw Error('Unidentified Valkyrie corner ' + i);
    result[dest] = label;
  }
  return result;
}
