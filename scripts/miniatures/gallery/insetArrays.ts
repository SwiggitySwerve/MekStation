/**
 * Recover a pair of inward-reaching chest plates or a deep arm cassette.
 * Require the original lip, axis and blind recesses on both meshes before
 * using a studio contour that the simplified shell cannot reproduce.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { forearmArray } from './forearmArray';
import { launcherOutline, type ILauncherOutline } from './launcherOutline';
import { printedShell } from './printedInsert';
import { distance } from './seats';
import { removeCandidate } from './strip';
import { removalShortfall, supported } from './stripCandidates';
import { launcherPlate } from './stripLaunchers';
import { galleryBounds, galleryEyes, stripMesh, StripEdits } from './stripMesh';
import { plates, wellGraph } from './stripWells';

type Stock = ReturnType<typeof rosterStatus>;

function request(status: Stock, geometry: IGalleryGeometry) {
  if (geometry.rigid || geometry.configuration !== C.BIPED || status.issues)
    return;
  const racks = status.weapons.filter((w) => isLauncherStyle(w.style));
  if (
    !racks.length ||
    racks.length > 2 ||
    racks.some(
      (w) =>
        w.isRearMounted ||
        w.style !== racks[0].style ||
        status.weapons.filter((q) => q.location === w.location).length !== 1,
    )
  )
    return;
  const count = launcherOpenings(racks[0].style);
  const pair = racks.length === 2;
  const first = racks[0].location;
  if (!first) return;
  const locations: L[] = pair ? [L.LEFT_TORSO, L.RIGHT_TORSO] : [first];
  if (pair) {
    if (
      count < 10 ||
      !locations.every((l) => racks.some((w) => w.location === l)) ||
      !geometry.sections.includes(S.LEFT_TORSO) ||
      !geometry.sections.includes(S.RIGHT_TORSO) ||
      status.weapons.some((w) => w.location === L.CENTER_TORSO)
    )
      return;
  } else if (
    count < 10 ||
    (locations[0] !== L.LEFT_ARM && locations[0] !== L.RIGHT_ARM) ||
    !geometry.sections.includes(
      locations[0] === L.LEFT_ARM ? S.LEFT_FOREARM : S.RIGHT_FOREARM,
    )
  )
    return;
  return { locations, count, pair };
}

function confirms(
  probe: ReturnType<typeof printedShell>,
  face: ILauncherOutline,
  pair: boolean,
) {
  let split = 0;
  for (const w of face.wells!) {
    if (probe.shallow(w) || probe.open(w)) continue;
    // A single sloped divider can touch one side of a well. Require a
    // blind center and a complete open quadrant in the same bore.
    if (pair || ++split > 1) return false;
    const { x, z, radius: r } = w;
    const blind = (u: number, v: number) => {
      const d = probe.depth(x + u * r, z + v * r);
      return d > r / 2 && d < r * 1.25;
    };
    if (
      !blind(0, 0) ||
      ![-0.25, 0.25].some((a) =>
        [-0.25, 0.25].some((b) => blind(a, 0) && blind(0, b) && blind(a, b)),
      )
    )
      return false;
  }
  return true;
}

function observe(
  raw: IStripResult,
  wanted: NonNullable<ReturnType<typeof request>>,
  source?: readonly IRemoval[],
) {
  const { pair, count, locations } = wanted;
  const warnings = raw.warnings.slice();
  for (const location of locations) {
    const index = warnings.indexOf(
      removalShortfall({ location, rear: false, openings: count }, 0, 1),
    );
    if (index < 0 || raw.removals.some((r) => r.location === location)) return;
    warnings.splice(index, 1);
  }
  const { height } = galleryBounds(raw.surfaces);
  const { eye, headGroup } = galleryEyes(raw.surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  const mesh = stripMesh(raw.surfaces, G.Upper);
  const graph = wellGraph(mesh);
  const panels = plates(graph, 1, height);
  const edits = new StripEdits(mesh);
  const banks: IRemoval[] = [];
  let arm: IStripResult['surfaces'] | undefined, support: number | undefined;
  for (const [i, location] of locations.entries()) {
    const sign = location === L.LEFT_TORSO || location === L.LEFT_ARM ? -1 : 1;
    const ref = source?.[i]?.face;
    const candidates = mesh.shells.flatMap((s) => {
      const { lo, hi, id } = s;
      const width = hi[0] - lo[0],
        span = hi[2] - lo[2];
      if (
        width < height * 0.08 ||
        hi[2] >= eye.lo[2] ||
        hi[1] <= 0 ||
        sign * (lo[0] + hi[0]) <= 0 ||
        s.triangles.some((t) => mesh.protectedFaces.has(t))
      )
        return [];
      if (
        pair
          ? !(lo[0] < 0 && hi[0] > 0 && span > width)
          : !(
              lo[0] * hi[0] > 0 &&
              hi[1] - lo[1] > 1.7 * width &&
              hi[1] > height * 0.2
            )
      )
        return [];
      const face = ref ?? launcherOutline(mesh, id, 1, count);
      if (
        !face?.wells ||
        face.wells.length !== count ||
        face.ramp ||
        face.projected ||
        !isPodProfile(face) ||
        face.wells.some((w) => w.extension)
      )
        return [];
      const radius = Math.min(...face.wells.map((w) => w.radius));
      const normal = new Vector3(...face.frame.forward),
        origin = new Vector3(...face.frame.origin);
      if (
        !panels.some(
          (p) =>
            p.shell === id &&
            p.faces.length >= count &&
            p.normal.dot(normal) > 0.99995 &&
            Math.abs(p.normal.dot(origin) - p.d) < radius / 5,
        )
      )
        return [];
      const probe = printedShell(mesh, id, face);
      if (
        ref
          ? !confirms(probe, face, pair)
          : !face.wells.every((w) => probe.open(w))
      )
        return [];
      return [{ s, face }];
    });
    if (candidates.length !== 1) return;
    const [{ s, face }] = candidates;
    if (!pair) {
      const cut = forearmArray(raw.surfaces, graph, s.id, face, location);
      if (!cut) return;
      arm = cut.surfaces;
      banks.push({ ...cut.bank, ...(!ref ? { face } : {}) });
      continue;
    }
    const piece = { kind: 'shell' as const, shell: s.id, lo: s.lo, hi: s.hi };
    const fit = supported(mesh, piece, 1, height, true);
    if (
      fit?.support === undefined ||
      (i && fit.support !== support) ||
      (!ref && !launcherPlate(mesh, piece, 1, height, count, () => face))
    )
      return;
    support = fit.support;
    const seam = Math.min(
      ...face.outline.map(
        ([x, z]) => sign * applyFrame(face.frame, [x, 0, z])[0],
      ),
    );
    if (
      face.frame.forward[0] * sign <= 0 ||
      face.frame.forward[2] <= 0 ||
      seam <= 0 ||
      seam >= Math.min(...face.wells!.map((w) => w.radius)) / 3
    )
      return;
    const bank = removeCandidate(
      mesh,
      edits,
      { location, openings: count, count: 1, mortar: false, rear: false },
      fit,
      height,
    );
    if (
      !bank ||
      bank.capTriangles ||
      bank.removedTriangles !== s.triangles.length
    )
      return;
    banks.push(ref ? bank : { ...bank, face: { ...face, centerSeam: true } });
  }
  if (pair) {
    const [a, b] = banks;
    if (
      distance([-a.center[0], a.center[1], a.center[2]], b.center) >
      a.width * 0.02
    )
      return;
  }
  return {
    banks,
    strip: {
      surfaces: arm ?? edits.apply(raw.surfaces),
      warnings,
      removals: [...raw.removals, ...banks],
    },
  };
}

export function pairedInsetArrays(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: Stock,
):
  | { high: IStripResult; low: IStripResult; confirmed: ReadonlySet<IRemoval> }
  | undefined {
  const wanted = request(status, geometry);
  if (!wanted) return;
  const a = observe(high, wanted);
  const b = a && observe(low, wanted, a.banks);
  if (!a || !b) return;
  for (const [i, bank] of a.banks.entries()) {
    const other = b.banks[i];
    const r = Math.min(...bank.face!.wells!.map((w) => w.radius));
    if (
      distance(bank.center, other.center) > r / 3 ||
      Math.abs(bank.width - other.width) > r / 2 ||
      Math.abs(bank.height - other.height) > r / 2 ||
      Math.abs(bank.reach! - other.reach!) > r / 2
    )
      return;
  }
  return { high: a.strip, low: b.strip, confirmed: new Set(b.banks) };
}
