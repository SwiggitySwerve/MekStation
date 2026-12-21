/**
 * On the VTR-9D the articulated palm overlaps the ends of two cuff lasers.
 * The opposing arm ends in a separate, one-piece Gauss receiver.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IPairedPrint, pairPrint } from './pairedPrint';
import type { IGalleryGeometry, IRemoval } from './types';

import { armShellCut } from './clawArms';
import { galleryCutPlan } from './cuts';
import { selectsExactly } from './cutsShell';
import { supportedHand } from './repairArm';
import { backs } from './stripCandidates';
import { stripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { createSectionGeometryCheck } from './verifySections';
import { victorCuff } from './victorCuts';
import { pairedVictorHelmet } from './victorHelmet';

function measureArms(
  level: IPairedPrint['studio'],
  geometry: IGalleryGeometry,
) {
  const { strip, paired } = level;
  if (level.cutPlan || strip.warnings.length || paired.length !== 4) return;
  const roots = paired.filter((r) => r.location === L.LEFT_ARM);
  const guns = paired.filter((r) => r.location === L.RIGHT_ARM);
  if (
    roots.length !== 2 ||
    guns.length !== 1 ||
    !paired.some(
      (r) =>
        r.location === L.LEFT_TORSO &&
        !r.rear &&
        r.cappedRack?.holes.length === 4,
    )
  )
    return;
  const body = strip.surfaces,
    mesh = stripMesh(body, G.Upper);
  // Confirm the raw socket and the fitted barrel both land on the same
  // part. A hit on an overlapping finger is insufficient.
  const mount = (root: IRemoval) => {
    const { axis } = root;
    if (
      root.rear ||
      root.kind !== 'shell' ||
      root.openings ||
      !axis ||
      axis.frame.forward[1] <= 0
    )
      return;
    const center = applyFrame(axis.frame, [0, -axis.reach, 0]);
    return mesh.shells.find(
      (s) => backs(mesh, s, root) && backs(mesh, s, { ...root, center }),
    );
  };
  const cuff = mount(roots[0]),
    receiver = mount(guns[0]);
  if (
    !cuff ||
    mount(roots[1]) !== cuff ||
    !receiver ||
    receiver.lo[0] <= 0 ||
    receiver.triangles.some((t) => mesh.protectedFaces.has(t))
  )
    return;
  const contacts = new ShellContacts(mesh);
  const links = contacts.neighbors(receiver.id);
  if (
    links.length !== 1 ||
    mesh.shells[links[0]].lo[0] <= 0 ||
    !supportedHand(mesh, [receiver], [mesh.shells[links[0]]], body, 0)
  )
    return;
  const left = victorCuff(body, mesh, contacts, cuff);
  if (!left) return;
  const { hand, elbow } = left;
  // Use the measured front of the cuff for section projection. The palm
  // wraps behind that plane, so remove whole shells instead of clipping.
  const wrist = armShellCut(S.LEFT_HAND, hand);
  const chain = [
    { ...wrist, plane: { ...wrist.plane, point: [0, cuff.hi[1], 0] as const } },
    armShellCut(S.LEFT_FOREARM, elbow),
    armShellCut(S.RIGHT_FOREARM, [receiver]),
  ];
  const expected = [hand, elbow, [receiver]];
  const check = createSectionGeometryCheck(body);
  const { seed, refined } = galleryCutPlan(body, geometry);
  if (
    chain.some(
      (cut, i) =>
        refined.filter((c) => c.section === cut.section).length !== 1 ||
        check(cut).length ||
        !selectsExactly(body, mesh, cut, expected[i]),
    )
  )
    return;
  return {
    ...level,
    cutPlan: {
      seed,
      refined: refined.map(
        (c) => chain.find((j) => j.section === c.section) ?? c,
      ),
    },
  };
}

export function pairedVictorGauss(
  input: Parameters<typeof pairPrint>[0],
  pair: IPairedPrint,
): IPairedPrint {
  const { identified, stockId, status, geometry } = input;
  if (
    stockId !== 'victor-vtr-9d' ||
    !identified ||
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    status.issues ||
    status.requested !== 4 ||
    status.weapons.some((w) => w.isRearMounted !== false) ||
    status.weapons.filter(
      (w) => w.location === L.LEFT_ARM && w.style === 'pulse.s2',
    ).length !== 2 ||
    !status.weapons.some(
      (w) => w.location === L.RIGHT_ARM && w.style === 'gauss.s2',
    ) ||
    !status.weapons.some(
      (w) => w.location === L.LEFT_TORSO && w.style === 'missile.srm.s1.r4',
    )
  )
    return pair;
  const studio = measureArms(pair.studio, geometry),
    board = studio && measureArms(pair.board, geometry);
  if (!studio || !board) return pair;
  // Pass only requests made by a single variant on this verified carrier.
  // Neither the auxiliary gun nor the shin pair is printed on the 9D.
  const victorSeats = {
    companion: input.variants.some((row) => {
      const local = row.filter(
        (w) => w.location === L.LEFT_TORSO && !w.isRearMounted,
      );
      return (
        local.some((w) => w.style === 'missile.srm.s1.r4') &&
        local.some(
          (w) =>
            w.style === 'machine-gun.s1' || w.style === 'machine-gun.ams.s1',
        )
      );
    }),
    shins: input.variants.some((row) =>
      [L.LEFT_LEG, L.RIGHT_LEG].every((side) =>
        row.some(
          (w) =>
            w.location === side &&
            !w.isRearMounted &&
            w.style === 'machine-gun.s1',
        ),
      ),
    ),
  };
  return pairedVictorHelmet({
    ...pair,
    studio: { ...studio, victorSeats },
    board: { ...board, victorSeats },
  });
}
