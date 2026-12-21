/**
 * Measure a lowered gun arm from below. Keep the artist's coordinate
 * system for the returned hardpoint and for all retained triangles.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { transformByFrame } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import {
  applyFrame,
  composeFrames,
  invertFrame,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { ICandidate, IProtrusion } from './stripCandidates';
import type { IStripMesh } from './stripMesh';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { barrelAxis, barrelFaces, section } from './barrelAxis';
import { pairedBarrel } from './barrels';
import { profile } from './stripArmBore';
import {
  barrelShape,
  frontFace,
  removalShortfall,
  supported,
} from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { span } from './stripShellGeometry';

/** Use the shaft itself to find its armor contact. A flared rear collar
 * or an oblique bore can place the bounding-box center on a brace. */
export function transverseCandidate(
  mesh: IStripMesh,
  s: IStripMesh['shells'][number],
  height: number,
): ICandidate | undefined {
  const { lo, hi } = s;
  const part = { kind: 'shell' as const, shell: s.id, lo, hi };
  const cross = section(
    barrelFaces(mesh, part, 1),
    new Vector3(0, 1, 0),
    (lo[1] + hi[1]) / 2,
    new Vector3(1, 0, 0),
    new Vector3(0, 0, 1),
  );
  if (!cross) return;
  const { x, z, width: w, height: h } = cross;
  const piece: IProtrusion = {
    ...part,
    ring: {
      lo: [x - w / 2, lo[1], z - h / 2],
      hi: [x + w / 2, hi[1], z + h / 2],
    },
  };
  if (
    !barrelShape(piece, height) ||
    frontFace(mesh, undefined, x, z, 1).shell !== s.id
  )
    return;
  return supported(mesh, piece, 1, height);
}

function inspect(input: IStripResult, geometry: IGalleryGeometry, location: L) {
  const { surfaces } = input;
  const { floor, height, upper } = galleryBounds(surfaces);
  const waist = floor + (height * geometry.waist) / 100;
  const down: IFrame = {
    origin: [0, 0, waist],
    forward: [0, 0, -1],
    up: [0, 1, 0],
    scale: 1,
  };
  const mesh = stripMesh(
    transformByFrame(
      surfaces.filter((s) => s.group === G.Upper),
      invertFrame(down),
    ),
    G.Upper,
  );
  const sign = location === L.RIGHT_ARM ? 1 : -1;
  const side = sign > 0 ? upper.hi[0] : -upper.lo[0];
  const claims = mesh.shells.flatMap((s) => {
    const { lo, hi } = s;
    const length = span(s, 1);
    if (
      lo[1] <= 0 ||
      sign * (sign > 0 ? lo[0] : hi[0]) < side / 2 ||
      length < 1.5 * Math.max(span(s, 0), span(s, 2)) ||
      s.triangles.some((t) => mesh.protectedFaces.has(t))
    )
      return [];
    const candidate = transverseCandidate(mesh, s, height);
    if (candidate?.support === undefined) return [];
    const arm = mesh.shells[candidate.support];
    if (arm.lo[1] >= 0 || sign * (sign > 0 ? arm.lo[0] : arm.hi[0]) < side / 2)
      return [];
    const measured = barrelAxis(mesh, candidate, 1);
    if (!measured) return [];
    const { width, height: diameter, reach } = measured;
    const size = Math.max(width, diameter);
    const frame = composeFrames(down, measured.frame);
    if (
      frame.forward[1] <= 0 ||
      Math.min(width, diameter) < size * 0.8 ||
      length < 3 * size ||
      reach < 1.5 * size
    )
      return [];
    const bore = profile(mesh, candidate, measured);
    if (
      !(bore.center > 0.05 && bore.center < 0.4) ||
      bore.rim.some((d) => !(d < bore.center - 0.02))
    )
      return [];
    const root: IRemoval = {
      location,
      rear: false,
      kind: 'shell',
      center: applyFrame(frame, [0, -reach, 0]),
      width,
      height: diameter,
      axis: { ...measured, frame },
      removedTriangles: s.triangles.length,
      capTriangles: 0,
    };
    return [{ root, triangles: s.triangles }];
  });
  if (claims.length !== 1) return;
  const [{ root, triangles }] = claims;
  const edits = new StripEdits(mesh);
  if (!edits.remove(triangles)) return;
  // A rigid change of view preserves face order. Apply the selection
  // directly to the original paint and normals without a round trip.
  return { root, body: edits.apply(surfaces) };
}

/** Require one front-facing heavy weapon, a physical forearm without a
 * hand, and two independent observations of the same exposed bore. */
export function pairedHangingBarrel(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): { high: IStripResult; low: IStripResult } | undefined {
  if (geometry.rigid || geometry.configuration !== C.BIPED || status.issues)
    return;
  for (const location of [L.LEFT_ARM, L.RIGHT_ARM]) {
    const right = location === L.RIGHT_ARM;
    const { sections } = geometry;
    if (
      !sections.includes(right ? S.RIGHT_FOREARM : S.LEFT_FOREARM) ||
      sections.includes(right ? S.RIGHT_HAND : S.LEFT_HAND)
    )
      continue;
    const guns = status.weapons.filter((w) => w.location === location);
    if (
      guns.length !== 1 ||
      guns[0].isRearMounted !== false ||
      !['ppc', 'gauss', 'autocannon'].includes(parseStyle(guns[0].style).family)
    )
      continue;
    const warning = removalShortfall({ location, rear: false }, 0, 1);
    if (
      ![high, low].every(
        (level) =>
          level.warnings.includes(warning) &&
          !level.removals.some((r) => r.location === location),
      )
    )
      continue;
    const a = inspect(high, geometry, location);
    const b = a && inspect(low, geometry, location);
    if (!a || !b || !pairedBarrel(b.root, a.root)) continue;
    const apply = (source: IStripResult, found: typeof a) => ({
      surfaces: found.body,
      removals: [...source.removals, found.root],
      warnings: source.warnings.filter((w) => w !== warning),
    });
    return { high: apply(high, a), low: apply(low, b) };
  }
}
