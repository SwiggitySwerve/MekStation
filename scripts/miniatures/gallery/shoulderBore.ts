/**
 * A shoulder gun may be welded into its carrier, or have an independent
 * sleeve inside a shroud. Measure the muzzle before shortening either one.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  applyFrame,
  type FrameVec3,
} from '@/components/gameplay/miniatureHierarchy/frames';

import type { IProtrusion, ISlicePiece } from './stripCandidates';
import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { barrelAxis } from './barrelAxis';
import {
  barrelShape,
  clearTrimBox,
  frontFace,
  fusedHardware,
  sliceHardware,
  supported,
} from './stripCandidates';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Accepts = (p: Pick<IProtrusion, 'lo' | 'hi'>) => boolean;

export interface IShoulderCut {
  readonly point: FrameVec3;
  readonly part: ISlicePiece;
  readonly reach: number;
  readonly inserts?: IStripMesh['shells'];
  readonly axis?: IRemoval['axis'];
  readonly face?: IRemoval['face'];
}

/** A welded breech is wider than the bore and may carry a sight. Advance
 * only to the first isolated round collar in front of that step. */
export function weldedShoulderGun(
  mesh: IStripMesh,
  height: number,
  accepts: Accepts,
): IShoulderCut | undefined {
  const candidates = fusedHardware(mesh, 1, height, new Set()).filter(accepts);
  if (candidates.length !== 1) return;
  const [base] = candidates;
  const eligible = new Uint8Array(mesh.shells.length);
  eligible[base.shell] = 1;
  const step = height / 80;
  for (let d = base.lo[1] + step; d < base.hi[1] - height * 0.07; d += step) {
    const layer = sliceHardware(mesh, d, 1, eligible);
    const isolated = layer.filter((p) => p.hi[1] === base.hi[1] && accepts(p));
    if (isolated.length !== 1) return;
    const [part] = isolated;
    if (part.protected || part.crossings < 6 || !clearTrimBox(part, layer))
      return;
    const fit = supported(mesh, { ...part, kind: 'trim' }, 1, height, true);
    if (
      !fit ||
      !barrelShape(fit, height) ||
      fit.width > (base.hi[0] - base.lo[0]) * 0.8 ||
      Math.abs(fit.width / fit.height - 1) > 0.1
    )
      continue;
    const axis = barrelAxis(mesh, fit, 1);
    if (!axis || axis.reach < Math.max(axis.width, axis.height) * 1.5) continue;
    const point = applyFrame(axis.frame, [0, -axis.reach, 0]);
    return { axis, point, part, reach: part.hi[1] - d };
  }
}

/** The tipped insert has a narrow liner, a coaxial rear sleeve and just
 * one contact with a broader carrier. Neither insert can bridge to armor. */
export function sleevedShoulderGun(
  mesh: IStripMesh,
  height: number,
  accepts: Accepts,
): IShoulderCut | undefined {
  const contacts = new ShellContacts(mesh);
  const choices = mesh.shells.flatMap((s) => {
    const piece = { kind: 'shell' as const, shell: s.id, lo: s.lo, hi: s.hi };
    if (!accepts(piece) || !barrelShape(piece, height)) return [];
    const x = (s.lo[0] + s.hi[0]) / 2,
      z = (s.lo[2] + s.hi[2]) / 2;
    const insert = frontFace(mesh, piece, x, z, 1).shell;
    if (insert === undefined) return [];
    const lens = mesh.shells[insert];
    if (
      !lens.lo.every((v, i) => v > s.lo[i] && lens.hi[i] < s.hi[i]) ||
      contacts.neighbors(insert).length !== 1 ||
      !contacts.neighbors(insert).includes(s.id)
    )
      return [];
    const fit = supported(mesh, { ...piece, insert }, 1, height);
    if (!fit || fit.support === undefined) return [];
    const carrier = mesh.shells[fit.support];
    const neighbors = contacts.neighbors(s.id);
    if (neighbors.length !== 3 || !neighbors.includes(carrier.id)) return [];
    const rear =
      mesh.shells[neighbors.find((id) => id !== insert && id !== carrier.id)!];
    if (
      contacts.neighbors(rear.id).length !== 1 ||
      rear.hi[1] >= fit.center[1] ||
      rear.lo[1] >= s.lo[1] ||
      span(rear, 1) < Math.max(span(rear, 0), span(rear, 2)) ||
      !rear.lo.every(
        (v, i) => v > carrier.lo[i] && rear.hi[i] < carrier.hi[i],
      ) ||
      !accepts(carrier)
    )
      return [];
    const observed = barrelAxis(mesh, fit, 1);
    if (!observed) return [];
    const size = Math.min(observed.width, observed.height);
    const { frame } = observed;
    const at = (y: number) =>
      applyFrame(frame, [0, (y - frame.origin[1]) / frame.forward[1], 0]);
    const back = at((rear.lo[1] + rear.hi[1]) / 2);
    if (
      [0, 2].some(
        (i) => Math.abs(back[i] - (rear.lo[i] + rear.hi[i]) / 2) > size * 0.12,
      )
    )
      return [];
    // Keep the pivot behind the sleeve on the shoulder. All of the tip,
    // the liner and the sleeve must leave with the forward shroud.
    const depth = rear.lo[1] - size * 0.8;
    const point = at(depth);
    const eligible = new Uint8Array(mesh.shells.length);
    eligible[carrier.id] = 1;
    const layer = sliceHardware(mesh, depth, 1, eligible);
    if (layer.length !== 1) return [];
    const [part] = layer;
    if (
      part.protected ||
      part.crossings < 6 ||
      !accepts(part) ||
      span(carrier, 1) < size * 4 ||
      part.hi[0] - part.lo[0] > size * 2.5 ||
      ![0, 2].every(
        (i) =>
          point[i] - part.ring.lo[i] > size / 2 &&
          part.ring.hi[i] - point[i] > size / 2,
      )
    )
      return [];
    const inserts = [s, lens, rear];
    const axis = {
      ...observed,
      reach: (frame.origin[1] - depth) / frame.forward[1],
    };
    return [{ part, inserts, axis, point, reach: s.hi[1] - depth }];
  });
  return choices.length === 1 ? choices[0] : undefined;
}
