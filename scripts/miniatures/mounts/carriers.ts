/**
 * Author carrier primitives (cradles, joints, yokes, faces, covers) from
 * recipe data, in seat coordinates and native module units.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import type { Sculpt } from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

import { PrimitiveKind, type IPrimitive } from './contract';
import { shaft } from './weapons/guns';
import { face } from './weapons/racks';

export function sculptPrimitives(
  f: Sculpt,
  primitives: readonly IPrimitive[],
): void {
  for (const p of primitives) {
    if (p.studioOnly && !f.close) continue;
    switch (p.kind) {
      case PrimitiveKind.Block:
        f.block(p.name, p.material, p.center, p.size, p.edge, p.round);
        break;
      case PrimitiveKind.Rod:
        f.rod(p.name, p.material, p.from, p.to, p.radius, p.bevel, p.segments);
        break;
      case PrimitiveKind.Shaft:
        shaft(
          f,
          p.name,
          p.material,
          p.from,
          p.to,
          p.radius,
          p.bevel,
          p.segments,
          p.axis,
        );
        break;
      case PrimitiveKind.Face:
        face(f, p.openings, p.columns, p.width, p.height, p.front, p.split);
        break;
    }
  }
}
