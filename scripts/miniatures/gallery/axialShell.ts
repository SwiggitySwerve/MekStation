/**
 * Compare the physical shaft of a separate gun across two artist meshes.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import type { ISection } from './barrelSections';
import type { IStripMesh } from './stripMesh';

import { barrelFaces, section } from './barrelAxis';

type Shell = IStripMesh['shells'][number];

interface IAxialProfile {
  readonly s: Shell;
  readonly start: number;
  readonly end: number;
  at(fraction: number): ISection | undefined;
}

export function axialProfile(
  mesh: IStripMesh,
  s: Shell,
  frame: IFrame,
): IAxialProfile | undefined {
  const faces = barrelFaces(mesh, { kind: 'shell', shell: s.id }, 1);
  if (!faces.length) return;
  const f = new Vector3(...frame.forward),
    u = new Vector3(...frame.up),
    r = f.clone().cross(u);
  const depths = faces.flat().map((p) => p.dot(f));
  const end = Math.max(...depths),
    start = Math.min(...depths);
  const at = (fraction: number) =>
    section(faces, f, start + (end - start) * fraction, r, u);
  return { s, start, end, at };
}

/** Decimation can leave just a triangle of a thin tube. Require the
 * original vertices on the same individual part and both axial ends. */
export function axialCounterpart(
  a: IStripMesh,
  b: IStripMesh,
  part: Shell,
  frame: IFrame,
  rim: number,
  exactFraction = 0.5,
): Shell | undefined {
  const points = (mesh: IStripMesh, s: Shell) =>
    Array.from(
      new Set(barrelFaces(mesh, { kind: 'shell', shell: s.id }, 1).flat()),
    );
  const hi = points(a, part),
    p = axialProfile(a, part, frame);
  if (!p) return;
  const candidates = b.shells.filter((s) => {
    if (
      s.lo.some(
        (v, i) =>
          Math.abs(v - part.lo[i]) > rim / 2 ||
          Math.abs(s.hi[i] - part.hi[i]) > rim / 2,
      )
    )
      return false;
    const lo = points(b, s),
      q = axialProfile(b, s, frame);
    return (
      !!q &&
      Math.abs(q.start - p.start) < rim * 0.05 &&
      Math.abs(q.end - p.end) < rim * 0.05 &&
      lo.filter((v) => hi.some((t) => t.equals(v))).length >
        lo.length * exactFraction &&
      lo.every((v) => hi.some((t) => t.distanceTo(v) < rim * 0.15))
    );
  });
  if (candidates.length === 1) return candidates[0];
}
