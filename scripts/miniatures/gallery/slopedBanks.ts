/**
 * Unlabelled prints may have a matched pair of raised shoulder racks.
 * Record what the sculpt actually shows, including count disagreements.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { slopedPanels } from './slopedBankWeb';
import { removalShortfall } from './stripCandidates';
import { galleryBounds, galleryEyes, stripMesh, StripEdits } from './stripMesh';
import { plates, wellGraph } from './stripWells';

const sides = [L.LEFT_TORSO, L.RIGHT_TORSO] as const;

type Panels = NonNullable<ReturnType<typeof slopedPanels>>;
type Panel = Panels[number];

function symmetric([left, right]: Panels) {
  const a = left.face,
    b = right.face;
  const tolerance = Math.min(a.width, a.height) / 20;
  const [x, y, z] = a.frame.origin;
  const [u, v, w] = b.frame.origin;
  return (
    Math.hypot(x + u, y - v, z - w) < tolerance &&
    Math.abs(a.width - b.width) < tolerance &&
    Math.abs(a.height - b.height) < tolerance
  );
}

function observe({ surfaces }: IStripResult, expected: number) {
  const { eye, headGroup } = galleryEyes(surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  const { height } = galleryBounds(surfaces);
  const graph = wellGraph(stripMesh(surfaces, G.Upper));
  // Scan around the diagonal so a steeply pitched front is not mistaken
  // for a roof. Restore the measured plane before touching the mesh.
  const axis = new Vector3(1, 0, 0);
  const points = graph.points.map((p) =>
    p.clone().applyAxisAngle(axis, -Math.PI / 4),
  );
  let found: { panels: Panels; raised: boolean } | undefined;
  for (const p of plates({ ...graph, points }, 1, height)) {
    if (p.faces.length < 2 * expected) continue;
    const normal = p.normal.clone().applyAxisAngle(axis, Math.PI / 4);
    if (Math.abs(normal.x) > 0.05 || normal.y < 0.55 || normal.z < 0.2)
      continue;
    for (const raised of [true, false]) {
      const panels = slopedPanels(
        graph,
        { ...p, normal },
        raised,
        height,
        eye.hi[2],
        expected,
      );
      if (!panels || !symmetric(panels)) continue;
      if (found) return;
      found = { panels, raised };
    }
  }
  if (found) return { ...found, mesh: graph.mesh };
}

/** The two source meshes must independently locate each mouth. A similar
 * plate size and matching counts alone cannot prove the pattern. */
function agrees(a: Panel, b: Panel) {
  const high = a.face.wells,
    low = b.face.wells;
  if (high.length !== low.length) return false;
  return high.every((h) => {
    const p = new Vector3(...applyFrame(a.face.frame, [h.x, 0, h.z]));
    return low.some((l) => {
      const q = new Vector3(...applyFrame(b.face.frame, [l.x, 0, l.z]));
      return p.distanceTo(q) < Math.min(h.radius, l.radius) / 2;
    });
  });
}

function close(
  raw: IStripResult,
  observation: NonNullable<ReturnType<typeof observe>>,
  expected: number,
): IStripResult | undefined {
  const { mesh, panels } = observation;
  const edits = new StripEdits(mesh);
  const removals: IRemoval[] = [...raw.removals];
  const warnings = raw.warnings.slice();
  for (const [i, location] of sides.entries()) {
    const { patch, face, reach } = panels[i];
    if (!edits.closeWells(patch.removed, patch.patch, patch.support)) return;
    const { center, width, height } = patch;
    const openings = face.wells.length;
    const root: IRemoval = {
      location,
      rear: false,
      kind: 'wells',
      openings,
      center,
      width,
      height,
      face,
      reach,
      removedTriangles: patch.removed.length,
      capTriangles: patch.patch.indices.length / 3,
    };
    const missing = warnings.indexOf(removalShortfall(root, 0, 1));
    if (missing === -1) return;
    if (expected === openings) warnings.splice(missing, 1);
    else
      warnings.push(
        'source-bank-count:' + location + ':' + openings + '/' + expected,
      );
    removals.push(root);
  }
  return { surfaces: edits.apply(raw.surfaces), removals, warnings };
}

export function pairedSlopedBanks(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): { high: IStripResult; low: IStripResult } | undefined {
  if (geometry.configuration !== C.BIPED || geometry.rigid || status.issues)
    return;
  const racks = status.weapons.filter((w) => isLauncherStyle(w.style));
  if (
    racks.length !== 2 ||
    parseStyle(racks[0].style).variant !== 'lrm' ||
    racks.some((w) => w.style !== racks[0].style || w.isRearMounted !== false)
  )
    return;
  const expected = launcherOpenings(racks[0].style);
  if (expected < 10) return;
  for (const location of sides) {
    if (
      !racks.some((r) => r.location === location) ||
      status.weapons.filter((w) => w.location === location).length !== 1
    )
      return;
    const missing = removalShortfall(
      { location, rear: false, openings: expected },
      0,
      1,
    );
    if (
      [high, low].some(
        (s) =>
          !s.warnings.includes(missing) ||
          s.removals.some((r) => r.location === location),
      )
    )
      return;
  }
  const a = observe(high, expected);
  if (!a) return;
  const b = observe(low, expected);
  if (
    !b ||
    a.raised !== b.raised ||
    !a.panels.every((p, i) => agrees(p, b.panels[i]))
  )
    return;
  const studio = close(high, a, expected),
    board = close(low, b, expected);
  if (studio && board) return { high: studio, low: board };
}
