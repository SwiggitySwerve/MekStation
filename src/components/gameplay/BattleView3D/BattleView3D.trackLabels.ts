import { useFrame } from '@react-three/fiber';
import { Vector3 } from 'three';

import type { IOrbitLabelsProps } from '../overlays/OrbitLabels';
import type { ILabelRect } from '../tabletop/labelTypes';

import { orbitMapBounds } from '../overlays/orbitMapBounds';
import { LABEL_PLATE_COMPACT as plate } from '../tabletop/labelMetrics';
import { rectsOverlap } from '../tabletop/labelReserve';
import { rectInside } from '../tabletop/labelSlots';
import { HEX_CORNERS, type IBoardHex3D } from './battleView3d.model';
import { routeSurface } from './routeGeometry';

// Run after CameraRig on rendered frames only. No DOM measurements or
// React updates as the camera turns. Reserve the names before prices.
export function TrackOrbitLabels({
  labels,
  waypoint,
}: IOrbitLabelsProps & { readonly waypoint?: IBoardHex3D }): null {
  useFrame(({ camera, size, gl }) => {
    camera.updateMatrixWorld();
    const viewport = { x: 0, y: 0, width: size.width, height: size.height };
    const project = (x: number, y: number, z: number) => {
      const p = new Vector3(x, y, z).project(camera);
      const inDepth = Math.abs(p.z) <= 1;
      return {
        x: ((1 + p.x) * size.width) / 2,
        y: ((1 - p.y) * size.height) / 2,
        inDepth,
        visible: inDepth && Math.abs(p.y) <= 1 && Math.abs(p.x) <= 1,
      };
    };
    if (waypoint) {
      const { world } = waypoint;
      const y = routeSurface(waypoint);
      const corners = HEX_CORNERS.map((c) =>
        project(world.x + c.x, y, world.z + c.z),
      );
      const xs = corners.map((p) => p.x);
      const ys = corners.map((p) => p.y);
      const x = Math.min(...xs);
      const top = Math.min(...ys);
      const box = {
        x,
        y: top,
        width: Math.max(...xs) - x,
        height: Math.max(...ys) - top,
      };
      if (corners.every((p) => p.inDepth) && rectsOverlap(viewport, box))
        orbitMapBounds.set(gl.domElement, box);
      else orbitMapBounds.delete(gl.domElement);
    } else orbitMapBounds.delete(gl.domElement);
    const taken: ILabelRect[] = [];
    const clear = (r: ILabelRect) =>
      rectInside(r, viewport) && !taken.some((b) => rectsOverlap(b, r));
    const place = (el: SVGSVGElement, r: ILabelRect | undefined) => {
      el.style.visibility = r ? 'visible' : 'hidden';
      if (!r) return;
      taken.push(r);
      el.style.transform = `translate(${Math.round(r.x)}px, ${Math.round(r.y)}px)`;
    };
    for (const { piece, ref, width } of labels.tags) {
      const el = ref.current;
      if (!el) continue;
      const { world, rotationY, baseY, scale } = piece;
      const y = baseY + 0.8 * scale;
      const anchor = project(world.x, y, world.z);
      if (!anchor.visible) {
        orbitMapBounds.delete(el);
        place(el, undefined);
        continue;
      }
      const end = project(
        world.x - Math.sin(rotationY),
        y,
        world.z - Math.cos(rotationY),
      );
      el.style.setProperty(
        '--orbit-facing',
        Math.atan2(end.x - anchor.x, anchor.y - end.y) + 'rad',
      );
      const top = project(world.x, baseY + 2 * scale, world.z).y;
      const bottom = project(world.x, baseY, world.z).y;
      const half = Math.max(8, (bottom - top) / 2);
      const figure = {
        x: anchor.x - half,
        y: top,
        width: 2 * half,
        height: bottom - top + 6,
      };
      taken.push(figure);
      orbitMapBounds.set(el, figure);
      const rect = {
        x: Math.max(
          12,
          Math.min(size.width - width - 12, anchor.x - width / 2),
        ),
        width,
        height: plate.height,
      };
      const above = {
        ...rect,
        y: Math.min(anchor.y - 12, top - 4) - plate.height,
      };
      const below = { ...rect, y: Math.max(anchor.y + 16, bottom + 10) };
      place(el, [above, below].find(clear));
    }
    for (const { tile, chip, ref } of labels.prices) {
      const el = ref.current;
      if (!el) continue;
      const p = project(tile.world.x, tile.topY, tile.world.z);
      const rect = { ...chip.rect, x: p.x + chip.rect.x, y: p.y + chip.rect.y };
      place(el, p.visible && clear(rect) ? rect : undefined);
    }
  });
  return null;
}
