/**
 * A flush PPC core and a short upper fitting can both look like barrels.
 * The core runs through the full forearm to a captive, buried rear plug.
 * Preserve the exact pair for stock and the surrounding shroud for swaps.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import {
  batteryArms,
  confirmedArmStrips,
  type IArmStrips,
} from './armBatteryProof';
import { removeCandidate } from './strip';
import { profile } from './stripArmBore';
import { barrelShape, supported } from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { shellWitness, span } from './stripShellGeometry';
import { StripSupports } from './stripSupports';

const style = 'ppc.er.s2';
const warnings = batteryArms.map(
  (arm) => 'strip-ambiguous:' + arm + ':front:2/1',
);

function observe(strip: IStripResult): IStripResult | undefined {
  if (
    !warnings.every((w) => strip.warnings.includes(w)) ||
    strip.removals.some((r) => batteryArms.includes(r.location))
  )
    return;
  const mesh = stripMesh(strip.surfaces, G.Upper);
  const links = new StripSupports(mesh);
  const edits = new StripEdits(mesh);
  const { height } = galleryBounds(strip.surfaces);
  const removals: IRemoval[] = [...strip.removals];
  for (const location of batteryArms) {
    const parts = mesh.shells.filter(
      (s) =>
        (location === L.LEFT_ARM ? -s.hi[0] : s.lo[0]) > height * 0.2 &&
        s.hi[1] > height * 0.3,
    );
    if (parts.length !== 3) return;
    const candidates = parts.flatMap(({ id, lo, hi }) => {
      const p = { kind: 'shell' as const, shell: id, lo, hi };
      if (!barrelShape(p, height)) return [];
      return supported(mesh, p, 1, height) ?? [];
    });
    if (candidates.length !== 2) return;
    const [gun, upper] = candidates.sort((a, b) => a.lo[2] - b.lo[2]);
    if (gun.support === undefined || gun.support !== upper.support) return;
    const arm = mesh.shells[gun.support];
    const core = mesh.shells[gun.shell];
    const size = Math.max(gun.width, gun.height);
    const attached = links.neighbors(upper.shell);
    if (
      !parts.includes(arm) ||
      span(core, 1) < 4 * size ||
      Math.abs(core.hi[1] - arm.hi[1]) > size * 0.05 ||
      upper.lo[2] <= core.hi[2] ||
      upper.hi[1] >= gun.center[1] ||
      span(mesh.shells[upper.shell], 1) > 2 * size ||
      attached.length !== 1 ||
      attached[0] !== arm.id
    )
      return;
    const neighbors = links.neighbors(core.id);
    const rear = neighbors.find((i) => i !== arm.id);
    if (
      neighbors.length !== 2 ||
      !neighbors.includes(arm.id) ||
      rear === undefined ||
      !links.embedded(rear, arm.id)
    )
      return;
    const plug = mesh.shells[rear];
    if (
      links.neighbors(rear).length !== 1 ||
      plug.lo[1] >= core.lo[1] ||
      plug.hi[1] >= gun.center[1] - size ||
      [0, 2].some(
        (d) => plug.lo[d] >= core.lo[d] || plug.hi[d] <= core.hi[d],
      ) ||
      [core, plug].some((s) =>
        s.triangles.some(
          (t) =>
            mesh.materialByTriangle[t] !== M.Weapon &&
            mesh.materialByTriangle[t] !== M.Frame,
        ),
      )
    )
      return;
    const root = removeCandidate(
      mesh,
      edits,
      { location, rear: false, count: 1, mortar: false, openings: 0 },
      { ...gun, fittings: [rear] },
      height,
    );
    if (
      !root?.axis ||
      root.removedTriangles !== core.triangles.length + plug.triangles.length
    )
      return;
    const { axis } = root;
    const { center, rim } = profile(mesh, gun, axis);
    if (
      axis.frame.forward[1] < 0.99 ||
      axis.reach > size / 3 ||
      !(center > 0.05 && center < 0.4) ||
      !rim.every((d) => d < center - 0.02)
    )
      return;
    removals.push({
      ...root,
      sleeveWells: 1,
      stockPiece: { style, shells: [core, plug].map(shellWitness) },
    });
  }
  return {
    surfaces: edits.apply(strip.surfaces),
    removals,
    warnings: strip.warnings.filter((w) => !warnings.includes(w)),
  };
}

export function pairedArmCores(
  base: IArmStrips,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): IArmStrips | undefined {
  if (
    status.issues ||
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    geometry.sections.includes(S.LEFT_HAND) ||
    geometry.sections.includes(S.RIGHT_HAND)
  )
    return;
  for (const arm of batteryArms) {
    const guns = status.weapons.filter((w) => w.location === arm);
    if (
      guns.length !== 1 ||
      guns[0].isRearMounted !== false ||
      guns[0].style !== style
    )
      return;
  }
  const high = observe(base.high),
    low = high && observe(base.low);
  if (high && low) return confirmedArmStrips(high, low, [1, 1]);
}
