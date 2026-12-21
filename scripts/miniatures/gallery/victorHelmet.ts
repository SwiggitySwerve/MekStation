/**
 * The 9D's converted visor mask lands on the collar below the actual
 * recessed panes. Correct only the paired review copy of this casting.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Triangle, Vector3 } from 'three';

import { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IPairedPrint } from './pairedPrint';

import { selectsExactly } from './cutsShell';
import { frontFace } from './stripCandidates';
import {
  galleryEyes,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';
import { shellWitness, span, witnessedShell } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];

/** Follow the front-facing panes under the brow, between the angled
 * cheeks. Only the middle pane reaches down to the chin grille. */
function visor(mesh: IStripMesh, helmet: Shell) {
  const { positions, indices } = mesh;
  const width = span(helmet, 0),
    height = span(helmet, 2);
  const x = (helmet.lo[0] + helmet.hi[0]) / 2,
    base = helmet.lo[2];
  const tri = new Triangle(),
    normal = new Vector3(),
    center = new Vector3();
  const panes = helmet.triangles.filter((t) => {
    const i = 3 * t;
    tri.a.fromArray(positions, 3 * indices[i]);
    tri.b.fromArray(positions, 3 * indices[i + 1]);
    tri.c.fromArray(positions, 3 * indices[i + 2]);
    tri.getMidpoint(center);
    const dx = Math.abs(center.x - x) / width,
      dz = (center.z - base) / height;
    if (
      dx > 0.24 ||
      dz < 0.29 ||
      dz > 0.51 ||
      (dz < 0.325 && dx > 0.145) ||
      center.y < helmet.hi[1] - 0.24 * width
    )
      return false;
    tri.getNormal(normal);
    if (normal.y < 0.45 || Math.abs(normal.z) > 0.66) return false;
    const hit = frontFace(mesh, undefined, center.x, center.z, 1);
    return hit.shell === helmet.id && Math.abs(hit.depth - center.y) < 1e-4;
  });
  // Verify all three panes against the first visible face under the
  // projecting brow. The old paint on the collar cannot supply a pane.
  for (const side of [-1, 0, 1]) {
    const at = x + side * 0.18 * width;
    const pane = frontFace(mesh, undefined, at, base + 0.425 * height, 1);
    const brow = frontFace(mesh, undefined, at, base + 0.56 * height, 1);
    if (
      pane.triangle === undefined ||
      !panes.includes(pane.triangle) ||
      brow.shell !== helmet.id ||
      brow.depth - pane.depth < width * 0.01
    )
      return;
  }
  return panes;
}

function fit(level: IPairedPrint['studio']) {
  const { cutPlan, strip } = level;
  const head = cutPlan?.refined.find((c) => c.section === S.HEAD);
  if (
    !cutPlan ||
    head?.mode !== SectionCutMode.CLIP_AND_CAP ||
    head.plane.normal[1] !== 1 ||
    head.group !== G.Upper
  )
    return;
  const mesh = stripMesh(strip.surfaces, G.Upper);
  const painted = mesh.shells.filter((s) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  if (painted.length !== 2) return;
  const [helmet, hull] = painted.sort((a, b) => b.lo[2] - a.lo[2]);
  const { eye, headGroup } = galleryEyes(strip.surfaces, G.Upper);
  if (
    headGroup !== G.Upper ||
    hull.lo[0] >= helmet.lo[0] ||
    hull.hi[0] <= helmet.hi[0] ||
    eye.hi[0] <= helmet.hi[0] ||
    eye.lo[2] >= helmet.lo[2] ||
    eye.hi[2] > helmet.lo[2] + 0.18 * span(helmet, 2)
  )
    return;
  const contacts = new ShellContacts(mesh);
  const links = contacts.neighbors(helmet.id);
  if (links.length !== 2 || !links.includes(hull.id)) return;
  const mast = mesh.shells[links.find((i) => i !== hull.id)!];
  if (
    mast.lo[2] <= hull.hi[2] ||
    mast.hi[2] <= helmet.hi[2] ||
    contacts.neighbors(mast.id).length !== 1
  )
    return;
  const panes = visor(mesh, helmet);
  if (!panes) return;
  // Split off only the confirmed pane triangles for repainting. Preserve
  // the original corners, smooth normals and all other protected faces.
  const protectedFaces = new Set(mesh.protectedFaces);
  for (const t of panes) {
    if (
      mesh.materialByTriangle[t] === M.Glint ||
      mesh.materialByTriangle[t] === M.Eye
    )
      return;
    protectedFaces.delete(t);
  }
  const edit = new StripEdits({ ...mesh, protectedFaces });
  if (!edit.remove(panes)) return;
  const surfaces = merge([
    ...edit
      .apply(strip.surfaces)
      .map((s) =>
        s.group === G.Upper && s.material === M.Eye
          ? { ...s, material: M.Armor }
          : s,
      ),
    ...edit.removed(strip.surfaces).map((s) => ({ ...s, material: M.Eye })),
  ]);
  // Use the rear edge of the helmet. The shorter aerial behind it
  // belongs to the deck. The tall mast touches only the helmet.
  const cut: ISectionCut = {
    section: S.HEAD,
    group: G.Upper,
    mode: SectionCutMode.REMOVE_SHELLS,
    plane: { normal: [0, 0, 1], point: [0, 0, helmet.lo[2]] },
    bounds: { lo: helmet.lo, hi: [helmet.hi[0], helmet.hi[1], mast.hi[2]] },
  };
  const after = stripMesh(surfaces, G.Upper);
  const parts = [helmet, mast].map((s) =>
    witnessedShell(after, shellWitness(s)),
  );
  if (
    !parts.every((s) => !!s) ||
    !selectsExactly(surfaces, after, cut, parts) ||
    createSectionGeometryCheck(surfaces)(cut).length
  )
    return;
  return {
    landmarks: [...helmet.lo, ...helmet.hi, mast.hi[2]],
    width: span(helmet, 0),
    level: {
      ...level,
      strip: { ...strip, surfaces },
      cutPlan: {
        ...cutPlan,
        refined: cutPlan.refined.map((c) => (c === head ? cut : c)),
      },
    },
  };
}

export function pairedVictorHelmet(pair: IPairedPrint): IPairedPrint {
  const a = fit(pair.studio),
    b = a && fit(pair.board);
  if (
    !a ||
    !b ||
    a.landmarks.some((v, i) => Math.abs(v - b.landmarks[i]) > 0.02 * a.width)
  )
    return pair;
  return { ...pair, studio: a.level, board: b.level };
}
