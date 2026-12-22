/**
 * A projecting cockpit can share its neck plane with the roof batteries.
 * Leave the chin laser below the visor and assign each complete carrier
 * to the torso on which the artist put its inserts.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from './types';

import { selectsExactly } from './cutsShell';
import { backs } from './stripCandidates';
import { galleryEyes, stripMesh, type IStripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

/** Keep the entire carrier with the torso. A centroid claim must take
 * this shell alone and leave the other carriers and glass untouched. */
export function roofSelection(
  body: readonly IMiniatureSurface[],
  mesh: IStripMesh,
  section: S,
  carrier: IStripMesh['shells'][number],
): ISectionCut | undefined {
  const { lo, hi } = carrier;
  const cut: ISectionCut = {
    section,
    group: G.Upper,
    mode: Mode.REMOVE_SHELLS,
    bounds: { lo, hi },
    plane: { point: [0, 0, lo[2]], normal: [0, 0, 1] },
  };
  if (
    selectsExactly(body, mesh, cut, [carrier]) &&
    !createSectionGeometryCheck(body)(cut).length
  )
    return cut;
}

export function registerRoofPairs(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  configuration: C,
): readonly ISectionCut[] {
  if (
    configuration !== C.BIPED ||
    paired.length !== 6 ||
    paired.some((r) => r.rear || r.kind !== 'shell')
  )
    return cuts;
  const chin = paired.find((r) => r.location === L.CENTER_TORSO);
  const left = paired.filter((r) => r.location === L.LEFT_TORSO);
  const right = paired.filter((r) => r.location === L.RIGHT_TORSO);
  if (
    !chin?.axis ||
    left.length !== 2 ||
    left.some((r) => !r.axis) ||
    right.length !== 2 ||
    right.some((r) => r.openings !== 2 || r.face?.wells?.length !== 2)
  )
    return cuts;
  const one = (section: S) => {
    const all = cuts.filter((c) => c.section === section);
    if (
      all.length === 1 &&
      all[0].group === G.Upper &&
      all[0].mode === Mode.CLIP_AND_CAP
    )
      return all[0];
  };
  const head = one(S.HEAD),
    lt = one(S.LEFT_TORSO),
    rt = one(S.RIGHT_TORSO);
  if (
    !head?.bounds ||
    !head.clipBounds ||
    head.plane.normal[2] !== 1 ||
    lt?.plane.normal[0] !== -1 ||
    rt?.plane.normal[0] !== 1
  )
    return cuts;
  const { eye, headGroup } = galleryEyes(body, G.Upper);
  const top = chin.center[2] + chin.height / 2;
  if (
    !eye.has ||
    headGroup !== G.Upper ||
    top >= eye.lo[2] ||
    chin.center[2] <= head.plane.point[2] ||
    chin.center[1] < eye.lo[1]
  )
    return cuts;
  const mesh = stripMesh(body, G.Upper);
  const carrier = (r: IRemoval) => mesh.shells.find((s) => backs(mesh, s, r));
  const hull = carrier(chin),
    twin = carrier(left[0]);
  const [inner, outer] = right.map(carrier);
  if (
    !hull ||
    !twin ||
    !inner ||
    !outer ||
    carrier(left[1]) !== twin ||
    inner === outer ||
    twin.hi[0] >= 0 ||
    inner.lo[0] <= 0 ||
    outer.lo[0] <= 0
  )
    return cuts;
  const contacts = new ShellContacts(mesh);
  const check = createSectionGeometryCheck(body);
  const roofs = [twin, inner, outer];
  const extra: ISectionCut[] = [];
  for (const s of roofs) {
    const { lo, hi } = s;
    const neighbors = contacts.neighbors(s.id);
    if (
      lo[2] <= eye.hi[2] ||
      hi[1] >= eye.lo[1] ||
      neighbors.length !== 1 ||
      neighbors[0] !== hull.id ||
      s.triangles.some((t) => mesh.protectedFaces.has(t))
    )
      return cuts;
    const selection = roofSelection(
      body,
      mesh,
      s === twin ? S.LEFT_TORSO : S.RIGHT_TORSO,
      s,
    );
    if (!selection) return cuts;
    extra.push(selection);
  }
  const front = Math.max(...roofs.map((s) => s.hi[1]));
  const { lo, hi } = head.bounds;
  const next: ISectionCut = {
    ...head,
    plane: { point: [0, 0, (top + eye.lo[2]) / 2], normal: head.plane.normal },
    bounds: { lo: [lo[0], (front + eye.lo[1]) / 2, lo[2]], hi },
  };
  if (check(next).length) return cuts;
  const revised = [...cuts.map((c) => (c === head ? next : c)), ...extra];
  return [lt, rt].every((c) => closedCascade(body, revised, c, configuration))
    ? revised
    : cuts;
}
