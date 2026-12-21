/**
 * Assign the Victor's separable hand, cuff, cannon arm and roof electronics
 * to the same damage sections that physically support their hardware.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { armShellCut } from './clawArms';
import { galleryCutPlan } from './cuts';
import { selectsExactly } from './cutsShell';
import { supportedHand, touchingShells } from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import { shellWitness, witnessedShell } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];
interface IVictorArms {
  readonly cuff: Shell;
  readonly receiver: Shell;
  readonly roots: readonly IRemoval[];
  readonly strip: IStripResult;
}

/** Follow the two real connections of the stripped cuff. Both prints
 * have articulated fingers supported only through their palm. */
export function victorCuff(
  body: IStripResult['surfaces'],
  mesh: IStripMesh,
  contacts: ShellContacts,
  cuff: Shell,
): { palm: Shell; hand: Shell[]; elbow: Shell[]; arm: Shell[] } | undefined {
  const links = contacts.neighbors(cuff.id).map((i) => mesh.shells[i]);
  if (links.length !== 2) return;
  const [palm, upper] = links.sort((a, b) => b.lo[1] - a.lo[1]);
  if (upper.hi[2] <= cuff.hi[2]) return;
  const hand = [
    ...touchingShells(
      mesh,
      mesh.shells.filter((s) => s !== cuff),
      palm,
    ),
  ];
  const elbow = [...hand, cuff],
    arm = [...elbow, upper];
  if (
    hand.length < 2 ||
    arm.some(
      (s) =>
        s.hi[0] >= 0 || s.triangles.some((t) => mesh.protectedFaces.has(t)),
    ) ||
    !supportedHand(mesh, hand, [cuff], body, 0) ||
    !supportedHand(mesh, elbow, [upper], body, 0)
  )
    return;
  return { palm, hand, elbow, arm };
}

/** Losing the arm must remove the entire shoulder even when the hand
 * crosses the generic shoulder plane. */
export function victorCuts(
  source: IVictorArms,
  geometry: IGalleryGeometry,
  rack: IRemoval,
): ReturnType<typeof galleryCutPlan> | undefined {
  const body = source.strip.surfaces,
    mesh = stripMesh(body, G.Upper);
  const cuff = witnessedShell(mesh, shellWitness(source.cuff));
  if (!cuff) return;
  const contacts = new ShellContacts(mesh);
  const left = victorCuff(body, mesh, contacts, cuff);
  if (
    !left ||
    left.palm.lo[1] <= Math.max(...source.roots.map((r) => r.center[1]))
  )
    return;
  const { hand, elbow, arm } = left;
  const shoulder = armShellCut(S.LEFT_UPPER_ARM, arm, -1);
  // The shoulder extends into the torso behind its launcher. Keep armor
  // samples on the visible plate out of the arm's projected seat region.
  const chain = [
    armShellCut(S.LEFT_HAND, hand),
    armShellCut(S.LEFT_FOREARM, elbow),
    {
      ...shoulder,
      plane: { ...shoulder.plane, point: [cuff.hi[0], 0, 0] as const },
    },
  ];
  const { seed, refined } = galleryCutPlan(body, geometry);
  // The AC/20 slides out of a one-piece arm. A plane through this
  // receiver would leave a thin fragment on the torso after arm loss.
  const receiver = witnessedShell(mesh, shellWitness(source.receiver));
  const right = refined.find((c) => c.section === S.RIGHT_UPPER_ARM);
  if (
    !receiver ||
    !right ||
    right.plane.normal[0] !== 1 ||
    receiver.lo[0] <= 0 ||
    receiver.triangles.some((t) => mesh.protectedFaces.has(t))
  )
    return;
  const supports = contacts.neighbors(receiver.id);
  if (supports.length !== 1) return;
  const hull = mesh.shells[supports[0]];
  if (hull.lo[0] >= 0 || hull.hi[0] <= 0) return;
  chain.push({
    ...armShellCut(S.RIGHT_UPPER_ARM, [receiver], 1),
    plane: right.plane,
  });

  // The inner edges of the roof fitting and two aerials cross the
  // launcher boundary. Each is attached exclusively to the same hull.
  const wall = rack.center[0] + rack.width / 2;
  const roof = mesh.shells.filter(
    (s) =>
      s.lo[2] > rack.center[2] &&
      s.lo[0] < wall &&
      s.hi[0] > wall &&
      s.hi[0] < 0,
  );
  if (
    roof.length !== 3 ||
    roof.some(
      (s) =>
        s.triangles.some((t) => mesh.protectedFaces.has(t)) ||
        contacts.neighbors(s.id).length !== 1 ||
        contacts.neighbors(s.id)[0] !== hull.id,
    )
  )
    return;
  const accessories = armShellCut(S.LEFT_TORSO, roof, -1);
  const check = createSectionGeometryCheck(body);
  const expected = [hand, elbow, arm, [receiver], roof];
  if (
    [...chain, accessories].some(
      (cut, i) =>
        check(cut).length || !selectsExactly(body, mesh, cut, expected[i]),
    ) ||
    chain.some(
      (cut) => refined.filter((c) => c.section === cut.section).length !== 1,
    )
  )
    return;
  return {
    seed,
    refined: [
      ...refined.map(
        (c) => chain.find((cut) => cut.section === c.section) ?? c,
      ),
      accessories,
    ],
  };
}
