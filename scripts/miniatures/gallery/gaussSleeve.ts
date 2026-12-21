/**
 * The Gauss barrel has a recessed back plate and a shorter lower rail
 * between the housing and the muzzle. Recognize the three connected
 * pieces together. Preserve the artist's exact assembly for stock.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IBarrelAxis } from './barrelAxis';
import type { rosterStatus } from './rosters';
import type { IStripMesh } from './stripMesh';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { barrelFaces } from './barrelAxis';
import { distance } from './seats';
import { removeCandidate } from './strip';
import { backs, removalShortfall, supported } from './stripCandidates';
import { galleryBounds, StripEdits, stripMesh } from './stripMesh';
import { shellWitness, span, witnessedShell } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

const arm = L.LEFT_ARM;
const missing = removalShortfall({ location: arm, rear: false }, 0, 1);

function observe(source: IStripResult) {
  if (
    !source.warnings.includes(missing) ||
    source.removals.some((r) => r.location === arm)
  )
    return;
  const mesh = stripMesh(source.surfaces, G.Upper);
  const { height } = galleryBounds(source.surfaces);
  const parts = mesh.shells
    .filter((s) => s.hi[0] < -height * 0.16 && s.hi[1] > height * 0.4)
    .sort((a, b) => b.hi[1] - a.hi[1]);
  if (parts.length !== 2) return;
  const [tube, rail] = parts;
  if (
    span(tube, 1) < 3 * Math.max(span(tube, 0), span(tube, 2)) ||
    span(rail, 1) < 0.6 * span(tube, 1) ||
    rail.hi[1] >= tube.hi[1]
  )
    return;
  const contacts = new ShellContacts(mesh);
  const neighbors = contacts.neighbors(tube.id);
  const links = contacts.neighbors(rail.id);
  // Both long pieces join the same two retained shells. Only the
  // barrel touches the thin disk hidden inside the forearm.
  if (
    neighbors.length !== 4 ||
    links.length !== 3 ||
    !neighbors.includes(rail.id)
  )
    return;
  const common = neighbors.filter((i) => links.includes(i));
  if (common.length !== 2 || !contacts.neighbors(common[0]).includes(common[1]))
    return;
  const id = neighbors.find((i) => i !== rail.id && !common.includes(i));
  if (id === undefined || contacts.neighbors(id).length !== 1) return;
  const plate = mesh.shells[id];
  const pieces = [tube, rail, plate];
  if (
    pieces.some((s) =>
      s.triangles.some((t) => mesh.materialByTriangle[t] !== M.Weapon),
    )
  )
    return;
  const candidate = supported(
    mesh,
    {
      kind: 'shell',
      shell: tube.id,
      insert: rail.id,
      lo: tube.lo,
      hi: tube.hi,
    },
    1,
    height,
  );
  if (candidate?.support === undefined || !common.includes(candidate.support))
    return;
  const edits = new StripEdits(mesh);
  const root = removeCandidate(
    mesh,
    edits,
    { location: arm, rear: false, count: 1, mortar: false, openings: 0 },
    { ...candidate, fittings: [plate.id] },
    height,
  );
  if (
    !root?.axis ||
    root.removedTriangles !==
      pieces.reduce((sum, s) => sum + s.triangles.length, 0)
  )
    return;
  const { axis } = root;
  const { frame, reach, width, height: h } = axis;
  const local = invertFrame(frame);
  const shape = (s: IStripMesh['shells'][number]) => {
    const box = new Box3();
    for (const face of barrelFaces(mesh, { kind: 'shell', shell: s.id }, 1))
      for (const p of face)
        box.expandByPoint(new Vector3(...applyFrame(local, p.toArray())));
    return { size: box.getSize(new Vector3()), min: box.min, max: box.max };
  };
  const base = shape(plate),
    brace = shape(rail),
    barrel = shape(tube);
  if (
    frame.forward[1] < 0.98 ||
    reach < width * 4 ||
    base.size.y > h * 0.025 ||
    base.size.x < width ||
    base.size.z < h ||
    base.max.y >= -reach ||
    base.min.y <= barrel.min.y ||
    brace.min.y <= base.max.y ||
    brace.min.y >= -reach ||
    brace.max.y >= -h ||
    brace.max.y <= -reach * 0.4 ||
    brace.max.z > h * 0.1 ||
    brace.min.z > -h * 0.4 ||
    brace.size.x > width * 0.8 ||
    brace.size.z > h * 0.8
  )
    return;
  const surfaces = edits.apply(source.surfaces);
  const stripped = stripMesh(surfaces, G.Upper);
  const backing = witnessedShell(
    stripped,
    shellWitness(mesh.shells[candidate.support]),
  );
  if (
    !backing ||
    !backs(stripped, backing, root) ||
    stripped.shells.length !== mesh.shells.length - 3
  )
    return;
  const gun: IRemoval = {
    ...root,
    sleeveWells: 1,
    stockPiece: { style: 'gauss.s2', shells: pieces.map(shellWitness) },
  };
  const strip = {
    surfaces,
    removals: [...source.removals, gun],
    warnings: source.warnings.filter((w) => w !== missing),
  };
  return { strip, gun, axis, barrel, base, brace };
}

/** Simplification can narrow the shaft between the rail and back plate.
 * The serialized board measurement must still agree with the studio axis. */
export function pairedGaussAxis(
  board: IRemoval,
  studio: IRemoval,
): IBarrelAxis | undefined {
  const a = studio.axis,
    b = board.axis;
  if (
    !a ||
    !b ||
    board.location !== arm ||
    studio.location !== arm ||
    board.rear ||
    studio.rear ||
    board.stockPiece?.style !== 'gauss.s2' ||
    studio.stockPiece?.style !== 'gauss.s2'
  )
    return;
  const size = Math.min(a.width, a.height);
  if (
    distance(a.frame.forward, b.frame.forward) > 0.02 ||
    distance(a.frame.origin, b.frame.origin) > 0.12 * size ||
    distance(studio.center, board.center) > 0.13 * size ||
    Math.abs(a.reach - b.reach) > 0.05 * size ||
    Math.abs(a.width - b.width) > 0.25 * size ||
    Math.abs(a.height - b.height) > 0.05 * size
  )
    return;
  return a;
}

export function pairedGaussSleeve(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
):
  | {
      readonly high: IStripResult;
      readonly low: IStripResult;
      readonly boardAxes: ReadonlyMap<IRemoval, IBarrelAxis>;
    }
  | undefined {
  const guns = status.weapons.filter((w) => w.location === arm);
  if (
    status.issues ||
    geometry.configuration !== C.BIPED ||
    geometry.rigid ||
    !geometry.sections.includes(S.LEFT_FOREARM) ||
    geometry.sections.includes(S.LEFT_HAND) ||
    guns.length !== 1 ||
    guns[0].isRearMounted !== false ||
    guns[0].style !== 'gauss.s2'
  )
    return;
  const a = observe(high),
    b = a && observe(low);
  if (!a || !b || !pairedGaussAxis(b.gun, a.gun)) return;
  // Require the same complete heel, rail and disk extents in the measured barrel frame.
  const size = Math.min(a.axis.width, a.axis.height);
  if (
    a.barrel.size.distanceTo(b.barrel.size) > 0.05 * size ||
    a.brace.size.distanceTo(b.brace.size) > 0.12 * size ||
    a.base.size.distanceTo(b.base.size) > 0.12 * size
  )
    return;
  return { high: a.strip, low: b.strip, boardAxes: new Map([[b.gun, a.axis]]) };
}
