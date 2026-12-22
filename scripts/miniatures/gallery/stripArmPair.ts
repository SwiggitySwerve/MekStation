/**
 * Disambiguate two energy weapons sharing a casting or an attached brace.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import type { ICandidate } from './stripCandidates';
import type { IStripMesh, StripEdits } from './stripMesh';
import type { IRemoval } from './types';

import { BRACED_PPC_PAIR, steppedLens, closedPpcCap } from './armPairAxis';
import { barrelAxis, barrelFaces, type IBarrelAxis } from './barrelAxis';
import { frontFace } from './stripCandidates';
import { nestedTubes } from './stripComposite';
import { attachedOnlyTo } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

interface IBeam {
  readonly gun: ICandidate;
  readonly axis: IBarrelAxis;
  readonly extra?: number;
  readonly bracedPpc?: true;
  readonly capped?: boolean;
}

function behind(mesh: IStripMesh, c: ICandidate, cover: number) {
  const [x, , z] = c.center;
  const { shell, depth } = frontFace(mesh, { ...c, insert: cover }, x, z, 1);
  if (shell === undefined || depth < c.lo[1] || depth >= c.center[1]) return;
  return {
    ...c,
    center: [x, depth, z] as const,
    reach: c.hi[1] - depth,
    support: shell,
  };
}

/** A sleeve touching only the two barrels would float if they came off.
 * Both guns must independently enter the same backing behind the sleeve. */
function sharedSleeve(
  mesh: IStripMesh,
  a: ICandidate,
  b: ICandidate,
): IBeam[] | undefined {
  const sleeve = a.support!;
  if (
    sleeve !== b.support ||
    !attachedOnlyTo(mesh, mesh.shells[sleeve], [a.shell, b.shell])
  )
    return;
  const x = behind(mesh, a, sleeve),
    y = behind(mesh, b, sleeve);
  if (
    !x ||
    !y ||
    x.support !== y.support ||
    ![x, y].every((c) =>
      attachedOnlyTo(mesh, mesh.shells[c.shell], [sleeve, c.support]),
    )
  )
    return;
  const first = barrelAxis(mesh, x, 1),
    second = barrelAxis(mesh, y, 1);
  if (
    !first ||
    !second ||
    first.width < 1.3 * second.width ||
    first.reach <= second.reach
  )
    return;
  return [
    { gun: x, axis: first, extra: sleeve },
    { gun: y, axis: second },
  ];
}

/** A flat upper brow on the common receiver can resemble a third gun.
 * Require exposed coplanar corners and an independent physical anchor,
 * and a pair of offset, unambiguously parallel barrels below it. */
function browPair(
  mesh: IStripMesh,
  a: ICandidate,
  b: ICandidate,
  plate: ICandidate,
): IBeam[] | undefined {
  if (
    a.support !== b.support ||
    a.support !== plate.support ||
    plate.width < 2 * plate.height ||
    plate.hi[1] >= b.hi[1] ||
    plate.center[2] <= a.center[2] ||
    !attachedOnlyTo(mesh, mesh.shells[plate.shell], [plate.support!]) ||
    barrelAxis(mesh, plate, 1)
  )
    return;
  const first = steppedLens(mesh, a),
    second = barrelAxis(mesh, b, 1);
  if (
    !first ||
    !second ||
    first.width <= second.width ||
    first.reach < 2 * second.reach
  )
    return;
  const f = new Vector3().fromArray(first.frame.forward);
  const points = [...new Set(barrelFaces(mesh, plate, 1).flat())];
  const end = Math.max(...points.map((p) => p.dot(f)));
  const face = points.filter((p) => end - p.dot(f) < plate.height * 0.01);
  if (face.length < 6 || face.some((p) => p.z <= first.frame.origin[2])) return;
  const contacts = new ShellContacts(mesh);
  const roots = contacts.neighbors(b.shell);
  const key = roots.find((id) => id !== b.support);
  if (
    roots.length !== 2 ||
    key === undefined ||
    !roots.includes(b.support!) ||
    !attachedOnlyTo(mesh, mesh.shells[key], [a.support!, a.shell, b.shell])
  )
    return;
  return [
    { gun: a, axis: first },
    { gun: b, axis: second },
  ];
}

/** A hooked support under an elevated gun hides its actual root. Its
 * bent nose must enter the shaft and its heel must be at the arm face.
 * The second weapon is a separately seated, almost flush lens. */
function braced(
  mesh: IStripMesh,
  a: ICandidate,
  b: ICandidate,
  tab: ICandidate,
): IBeam[] | undefined {
  if (
    a.support !== tab.shell ||
    b.support !== tab.support ||
    b.reach > 0.2 * b.width ||
    !attachedOnlyTo(mesh, mesh.shells[b.shell], [b.support!]) ||
    !attachedOnlyTo(mesh, mesh.shells[a.shell], [a.support, b.support!])
  )
    return;
  const links = new ShellContacts(mesh).neighbors(tab.shell);
  if (
    !links.includes(a.shell) ||
    links.some((id) => id !== a.shell && id !== b.support)
  )
    return;
  const gun = behind(mesh, a, tab.shell);
  if (
    !gun ||
    gun.support !== b.support ||
    tab.hi[1] < gun.center[1] + 0.5 * gun.reach ||
    tab.hi[1] > gun.center[1] + 0.75 * gun.reach ||
    Math.abs(tab.lo[1] - gun.center[1]) > 0.2 * gun.width ||
    tab.lo[0] <= gun.lo[0] ||
    tab.hi[0] >= gun.hi[0] ||
    tab.lo[2] >= gun.lo[2] ||
    tab.hi[2] < gun.center[2] ||
    tab.hi[2] >= gun.hi[2] ||
    barrelAxis(mesh, tab, 1)
  )
    return;
  const lens = barrelAxis(mesh, b, 1);
  const main = barrelAxis(mesh, gun, 1);
  const observed = main ?? closedPpcCap(mesh, gun);
  if (
    !lens ||
    !observed ||
    observed.reach < 4 * observed.width ||
    observed.width > lens.width
  )
    return;
  return [
    { gun, axis: observed, extra: tab.shell, bracedPpc: true, capped: !main },
    { gun: b, axis: lens },
  ];
}

/** Locate both guns before making a single atomic edit. Preserve the
 * original direction of each bore. The line joining the two seats gives
 * roll on a vertical two-laser stack. A flanking plug has no roll key. */
export function armEnergyPair(
  mesh: IStripMesh,
  edits: StripEdits,
  candidates: readonly ICandidate[],
  loadout: readonly IMiniatureMount[],
  location: MechLocation,
): IRemoval[] | undefined {
  if (
    candidates.length < 2 ||
    candidates.length > 3 ||
    candidates.some(
      (c) =>
        c.kind !== 'shell' ||
        c.support === undefined ||
        c.insert !== undefined ||
        c.fittings ||
        c.twin ||
        c.openings,
    )
  )
    return;
  const stock = loadout
    .filter((m) => m.location === location && m.isRearMounted === false)
    .map(weaponModuleStyle)
    .filter((s) => !!s);
  const styles = [...stock].sort().join('/');
  const rows = [...candidates].sort((a, b) => b.center[2] - a.center[2]);
  let pair: IBeam[] | undefined;
  if (rows.length === 2 && styles === 'laser.er.s1/laser.er.s2')
    pair = sharedSleeve(mesh, rows[0], rows[1]);
  if (rows.length === 3 && styles === 'laser.er.s2/laser.er.s3')
    pair = browPair(mesh, rows[1], rows[2], rows[0]);
  if (rows.length === 3 && styles === BRACED_PPC_PAIR)
    pair = braced(mesh, rows[0], rows[2], rows[1]);
  if (!pair) return;
  const [a, b] = pair;
  // The upper gun is either the long PPC or the larger of two lasers.
  const first = a.bracedPpc
    ? Number(stock[0] !== 'ppc.light.s1')
    : Number(parseStyle(stock[0]).size < parseStyle(stock[1]).size);
  if (
    new Vector3()
      .fromArray(a.axis.frame.forward)
      .distanceTo(new Vector3().fromArray(b.axis.frame.forward)) > 0.04 ||
    pair.some(
      ({ gun, axis }) =>
        nestedTubes(mesh, gun, 1).length ||
        frontFace(
          mesh,
          undefined,
          axis.frame.origin[0],
          axis.frame.origin[2],
          1,
        ).shell !== gun.shell,
    )
  )
    return;
  const roots = pair.map(({ axis }) =>
    applyFrame(axis.frame, [0, -axis.reach, 0]),
  );
  const stack = new Vector3()
    .fromArray(roots[0])
    .sub(new Vector3().fromArray(roots[1]));
  if (
    stack.length() < (0.8 * (a.axis.width + b.axis.width)) / 2 ||
    stack.z <= 0
  )
    return;
  const pieces = pair.map(({ gun, extra }) => [
    ...mesh.shells[gun.shell].triangles,
    ...(extra === undefined ? [] : mesh.shells[extra].triangles),
  ]);
  if (!edits.remove(pieces.flat())) return;
  return pair.map(({ gun, axis, bracedPpc, capped }, i) => {
    const up = stack
      .clone()
      .projectOnPlane(new Vector3().fromArray(axis.frame.forward))
      .normalize();
    const keyed = a.bracedPpc
      ? axis
      : { ...axis, frame: { ...axis.frame, up: up.toArray() } };
    return {
      location,
      rear: false,
      kind: 'shell',
      center: roots[i],
      width: axis.width,
      height: axis.height,
      ...(i === first ? { stockSocketOrder: 1 as const } : {}),
      reach: gun.hi[1] - roots[i][1],
      ...(capped ? { supportAxis: keyed } : { axis: keyed }),
      ...(bracedPpc ? { bracedPpc } : {}),
      removedTriangles: pieces[i].length,
      capTriangles: 0,
    };
  });
}
