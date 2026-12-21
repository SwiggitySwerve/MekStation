/**
 * A pair of elevated MRM housings can share the arms with a short
 * double-port cannon and an unrelated optic below the shoulders.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { pairedBarrel } from './barrels';
import { frontFace, removalShortfall, supported } from './stripCandidates';
import {
  galleryBounds,
  galleryEyes,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';
import { attachedOnlyTo, shellWitness, span } from './stripShellGeometry';
import { plates, wellGraph } from './stripWells';
import { pairedTripodBanks } from './tripodBanks';
import { pairedTripodLasers } from './tripodLasers';
import { studioDeck, boardDeck, type IShoulderDeck } from './tripodPlate';
import { wristLip, reopenWrist } from './tripodWrist';

const arms = [L.LEFT_ARM, L.RIGHT_ARM];
const absent = arms.map((location) =>
  removalShortfall({ location, rear: false, openings: 20 }, 0, 1),
);

/** The original strip removes an insert recessed in the upper of the
 * two apertures. Require the same backing through both holes and a
 * visible separator between them before taking the surrounding casting. */
function cannon(
  mesh: IStripMesh,
  insert: IRemoval,
  height: number,
  original: IStripResult['surfaces'],
) {
  const [x, , z] = insert.center;
  const candidates = mesh.shells.filter(
    (s) =>
      s.lo[0] < x &&
      s.hi[0] > x &&
      s.lo[2] < z &&
      s.hi[2] > z &&
      s.lo[1] > 0 &&
      span(s, 0) > 3 * insert.width &&
      span(s, 0) < 4 * insert.width &&
      Math.abs(span(s, 0) - span(s, 2)) < 0.01 * span(s, 0),
  );
  if (candidates.length !== 1) return;
  const [shell] = candidates;
  const found = supported(
    mesh,
    { kind: 'shell', shell: shell.id, lo: shell.lo, hi: shell.hi },
    1,
    height,
    true,
  );
  if (
    !found ||
    found.support === undefined ||
    !attachedOnlyTo(mesh, shell, [found.support])
  )
    return;
  const { center, width, height: h, reach } = found;
  const [cx, , cz] = center;
  const dz = z - cz;
  if (
    Math.abs(cx - x) > 0.01 * width ||
    dz < 0.2 * h ||
    dz > 0.25 * h ||
    reach < 0.45 * h ||
    reach > 0.6 * h
  )
    return;
  const probe = (scale: number) =>
    frontFace(mesh, undefined, cx, cz + dz * scale, 1);
  if (
    probe(0).shell !== shell.id ||
    [-1, 1].some(
      (side) =>
        probe(side).shell !== found.support ||
        probe(side * 1.62).shell !== shell.id,
    )
  )
    return;
  const source = stripMesh(original, G.Upper);
  const core = source.shells.filter(
    (s) =>
      s.triangles.length === insert.removedTriangles &&
      Math.abs(s.lo[0] + s.hi[0] - 2 * x) < 0.0001 &&
      Math.abs(s.lo[2] + s.hi[2] - 2 * z) < 0.0001 &&
      Math.abs(span(s, 0) - insert.width) < 0.0001 &&
      Math.abs(span(s, 2) - insert.height) < 0.0001,
  );
  if (core.length !== 1) return;
  const root: IRemoval = {
    location: L.LEFT_ARM,
    rear: false,
    kind: 'shell',
    center,
    width,
    height: h,
    reach,
    axis: {
      frame: {
        origin: [cx, shell.hi[1], cz],
        forward: [0, 1, 0],
        up: [0, 0, 1],
        scale: 1,
      },
      width,
      height: h,
      reach,
    },
    sleeveWells: 2,
    stockPiece: {
      style: 'autocannon.ultra.s2.r10',
      shells: [shellWitness(core[0]), shellWitness(shell)],
    },
    capTriangles: 0,
    removedTriangles: insert.removedTriangles + shell.triangles.length,
  };
  return { root, shell };
}

function observe(
  input: IStripResult,
  original: IStripResult['surfaces'],
  source?: ReadonlyMap<L, IShoulderDeck>,
  studioWrist?: {
    root: IRemoval;
    lip: NonNullable<ReturnType<typeof wristLip>>;
  },
) {
  if (!absent.every((w) => input.warnings.includes(w))) return;
  const prior = input.removals.filter((r) => arms.includes(r.location));
  const [insert] = prior;
  if (
    prior.length !== 1 ||
    insert.location !== L.LEFT_ARM ||
    insert.rear ||
    insert.kind !== 'shell' ||
    insert.openings ||
    insert.capTriangles
  )
    return;
  const { surfaces } = input;
  const mesh = stripMesh(surfaces, G.Upper);
  const { height } = galleryBounds(surfaces);
  const { eye } = galleryEyes(surfaces, G.Upper);
  if (!eye.has) return;
  const gun = cannon(mesh, insert, height, original);
  const edits = new StripEdits(mesh);
  if (!gun || !edits.remove(gun.shell.triangles)) return;
  const wrist = emitter(mesh, height, studioWrist?.root);
  if (!wrist || !edits.remove(wrist.shell.triangles)) return;
  const graph = wellGraph(mesh);
  const lip = wristLip(graph, wrist.support, wrist.root);
  if (!lip) return;
  const repair =
    studioWrist && reopenWrist(graph, edits, wrist.root, lip, studioWrist.lip);
  if (studioWrist && !repair) return;
  const decks = new Map<L, IShoulderDeck>();
  for (const p of plates(graph, 1, height)) {
    const shell = mesh.shells[p.shell];
    if (
      shell.lo[2] <= eye.hi[2] ||
      shell.hi[1] >= 0 ||
      shell.lo[0] * shell.hi[0] <= 0 ||
      p.normal.y < 0.999999 ||
      p.area < height * height * 0.004
    )
      continue;
    const location = shell.hi[0] < 0 ? L.LEFT_ARM : L.RIGHT_ARM;
    const deck = source
      ? boardDeck(graph, p, height, source.get(location)!)
      : studioDeck(graph, p, height);
    if (!deck) continue;
    const { patch, roll } = deck;
    if (
      roll * shell.lo[0] >= 0 ||
      decks.has(location) ||
      !edits.closeWells(patch.removed, patch.patch, patch.support)
    )
      return;
    decks.set(location, deck);
  }
  if (decks.size !== 2) return;
  const body = edits.apply(surfaces);
  const bare = stripMesh(body, G.Upper);
  const roots: IRemoval[] = [];
  for (const [location, { patch, face, reach }] of decks) {
    const { center, width, height } = patch;
    const [cx, y, cz] = center;
    const contact = frontFace(bare, undefined, cx, cz, 1);
    if (
      Math.abs(contact.depth - y) > 0.001 ||
      face.wells!.some((w) => {
        const [x, , z] = applyFrame(face.frame, [w.x, 0, w.z]);
        const hit = frontFace(bare, undefined, x, z, 1);
        return hit.shell !== contact.shell || Math.abs(hit.depth - y) > 0.001;
      })
    )
      return;
    roots.push({
      location,
      kind: 'wells',
      rear: false,
      openings: 20,
      center,
      width,
      height,
      reach,
      face,
      removedTriangles: patch.removed.length,
      capTriangles: patch.patch.indices.length / 3,
    });
  }
  const result: IStripResult = {
    surfaces: body,
    removals: [
      ...input.removals.map((r) => (r === insert ? gun.root : r)),
      repair ? { ...wrist.root, wristRepair: repair } : wrist.root,
      ...roots,
    ],
    warnings: input.warnings.filter(
      (w) =>
        !absent.includes(w) &&
        w !== 'strip-ambiguous:' + L.RIGHT_ARM + ':front:3/1',
    ),
  };
  return { result, decks, gun: gun.root, wrist: { root: wrist.root, lip } };
}

export function pairedTripodRacks(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
  studio: IStripResult['surfaces'],
  board: IStripResult['surfaces'],
): { high: IStripResult; low: IStripResult } | undefined {
  if (
    geometry.configuration !== C.TRIPOD ||
    geometry.rigid ||
    status.disagreement
  )
    return;
  for (const location of arms) {
    const row = status.weapons.filter((w) => w.location === location);
    if (
      row.length !== 2 ||
      row.some((w) => w.isRearMounted) ||
      !row.some((w) => w.style === 'missile.mrm.s3.r20') ||
      !row.some(
        (w) =>
          w.style ===
          (location === L.LEFT_ARM ? 'autocannon.ultra.s2.r10' : 'ppc.emp.s3'),
      )
    )
      return;
  }
  const a = observe(high, studio),
    b = a && observe(low, board, a.decks, a.wrist);
  if (
    a &&
    b &&
    pairedBarrel(b.gun, a.gun) &&
    pairedBarrel(b.wrist.root, a.wrist.root)
  ) {
    const banks = pairedTripodBanks(a.result, b.result, status);
    return (
      (banks && pairedTripodLasers(banks, studio, board, status)) ??
      banks ?? { high: a.result, low: b.result }
    );
  }
}

/** The outer wrist contains a circular emitter. The three slender
 * cylinders behind it are buried in the glove, never visible barrels. */
function emitter(mesh: IStripMesh, height: number, studio?: IRemoval) {
  const edge = Math.max(...mesh.shells.map((s) => s.hi[0]));
  const parts = mesh.shells.filter(
    (s) =>
      s.lo[0] > edge * 0.85 &&
      s.lo[1] > 0 &&
      span(s, 1) > 0.15 * height &&
      span(s, 1) > 3 * span(s, 0) &&
      Math.abs(span(s, 0) - span(s, 2)) < span(s, 0) * 0.05,
  );
  if (parts.length !== 1) return;
  const [shell] = parts;
  const piece = {
    kind: 'shell' as const,
    shell: shell.id,
    lo: shell.lo,
    hi: shell.hi,
  };
  const candidate = supported(mesh, piece, 1, height, true);
  if (!candidate || candidate.support === undefined) return;
  const { center, reach } = candidate;
  const [x, y, z] = center;
  const hit = frontFace(mesh, undefined, x, z, 1);
  if (hit.shell !== shell.id || hit.depth <= y || reach > span(shell, 0) * 0.15)
    return;
  const tip = shell.hi[1];
  const points = new Set(
    shell.triangles.flatMap((f) =>
      [0, 1, 2].map((i) => mesh.indices[3 * f + i] * 3),
    ),
  );
  const radii = [...points]
    .filter((i) => Math.abs(mesh.positions[i + 1] - tip) < 0.001)
    .map((i) => Math.hypot(mesh.positions[i] - x, mesh.positions[i + 2] - z));
  const radius = studio ? studio.width / 2 : Math.max(...radii);
  if (
    !radii.length ||
    (!studio && radii.length < 8) ||
    radius < span(shell, 0) * 0.13 ||
    radius > span(shell, 0) * 0.17 ||
    radii.some((r) => Math.abs(r - radius) > radius * 0.22)
  )
    return;
  const width = radius * 2;
  const root: IRemoval = {
    location: L.RIGHT_ARM,
    rear: false,
    kind: 'shell',
    center,
    width,
    height: width,
    reach,
    axis: {
      frame: {
        origin: [x, tip, z],
        forward: [0, 1, 0],
        up: [0, 0, 1],
        scale: 1,
      },
      width,
      height: width,
      reach,
    },
    sleeveWells: 1,
    stockPiece: { style: 'ppc.emp.s3', shells: [shellWitness(shell)] },
    removedTriangles: shell.triangles.length,
    capTriangles: 0,
  };
  return { root, shell, support: candidate.support };
}
