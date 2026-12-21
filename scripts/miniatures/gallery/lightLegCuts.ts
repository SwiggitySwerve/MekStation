/**
 * Refine only damage on the reviewed gallery poses. Keep the original
 * mounting regions, artist surfaces and all weapon frames intact.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
  type ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  legChainsForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { legContacts, nestedLeg, selectLegShells } from './cutsLegSeams';
import { legDetail } from './lightLegDetail';
import { stripMesh, type IStripMesh } from './stripMesh';
import { shellTree, shellWitness, witnessedShell } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { attached } from './verifyFragments';
import { createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Cuts = readonly ISectionCut[];
type Shell = IStripMesh['shells'][number];
const chains = legChainsForConfiguration(C.BIPED);

/** A low, rear-facing plate on a welded leg can rise above the hip cut.
 * Move only past pieces newly severed at that very plane. Preserve the
 * opposite stance and leave at least five sixths of the bearing clearance. */
function clearLip(body: Body, row: ISectionCut[], original: IStripMesh) {
  const [thigh, ...below] = row;
  if (thigh.mode !== Mode.CLIP_AND_CAP || !thigh.clipBounds) return;
  const cut = (c: ISectionCut) =>
    stripMesh(segmentBodySurfaces(body, [c.section], [c]).surfaces, G.Lower);
  const before = cut(thigh);
  const contacts = new ShellContacts(before);
  const hip = thigh.plane.point[2];
  const rise = thigh.bounds!.hi[2] - hip;
  const lips = before.shells.filter(
    (s) =>
      s.lo[2] === Math.fround(hip) &&
      s.hi[2] < hip + rise / 6 &&
      !s.triangles.some((t) => before.protectedFaces.has(t)) &&
      !witnessedShell(original, shellWitness(s)) &&
      !contacts.neighbors(s.id).length &&
      !attached(shellTree(before, s.id), G.Upper, body),
  );
  if (!lips.length) return;
  const z = Math.max(...lips.map((s) => s.hi[2])) + rise / 100;
  if (z >= hip + rise / 6) return;
  const moved: ISectionCut = {
    ...thigh,
    plane: { ...thigh.plane, point: [0, 0, z] },
  };
  if (
    createSectionGeometryCheck(body)(moved).length ||
    !nestedLeg(body, moved, below)
  )
    return;
  const after = cut(moved);
  if (
    after.shells.length === before.shells.length - lips.length &&
    after.shells.some(
      (s) => s.lo[2] === thigh.bounds!.lo[2] && s.hi[2] === thigh.bounds!.hi[2],
    )
  )
    return moved;
}

/** The separate feet of a striding Jenner divide fore and aft. Its
 * overlapping shins do not. Follow the two contact chains from the pelvis
 * and verify the lateral shell selectors against both complete chains. */
function crossedShins(body: Body, lower: IStripMesh, rows: ISectionCut[][]) {
  const knee = Math.max(...rows.map(([, shin]) => shin.plane.point[2]));
  const central = (s: Shell) => s.lo[2] > knee && s.lo[0] < 0 && s.hi[0] > 0;
  const pelvis = lower.shells.filter(central);
  const rest = lower.shells.filter((s) => !central(s));
  const { component, touches } = legContacts(lower);
  if (!pelvis.length || component(pelvis[0], pelvis).length !== pelvis.length)
    return;
  const hips = rest.filter((s) => pelvis.some((p) => touches(p, s)));
  if (
    hips.length !== 2 ||
    rows[0][0].bounds!.hi[1] !== rows[1][0].bounds!.lo[1]
  )
    return;
  const { lo, hi } = groupBounds(body, G.Lower);
  const seen = new Set<Shell>();
  const check = createSectionGeometryCheck(body);
  const changes = new Map<ISectionCut, ISectionCut>();
  for (const [i, [thigh, shin, foot]] of rows.entries()) {
    const hip = hips.find((s) => (i ? s.lo[0] > 0 : s.hi[0] < 0));
    if (!hip || hip.hi[2] < thigh.plane.point[2]) return;
    const own = component(hip, rest);
    const calf = own.filter((s) => s !== hip);
    if (
      own.length !== 4 ||
      component(calf[0], calf).length !== calf.length ||
      !calf.some(
        (s) =>
          s.lo[2] < foot.plane.point[2] &&
          s.lo[1] >= foot.bounds!.lo[1] &&
          s.hi[1] <= foot.bounds!.hi[1],
      ) ||
      own.some(
        (s) =>
          seen.has(s) || s.triangles.some((t) => lower.protectedFaces.has(t)),
      )
    )
      return;
    for (const part of own) seen.add(part);
    const bounds: ISectionCutBounds = i
      ? { lo: [0, lo[1], lo[2]], hi }
      : { lo, hi: [0, hi[1], hi[2]] };
    const whole = selectLegShells(
      body,
      lower,
      thigh,
      own,
      bounds,
      hi[2],
      check,
    );
    const middle = selectLegShells(
      body,
      lower,
      shin,
      calf,
      bounds,
      thigh.plane.point[2],
      check,
    );
    if (
      !whole ||
      !middle ||
      !nestedLeg(body, middle, [foot]) ||
      !nestedLeg(body, whole, [middle, foot])
    )
      return;
    changes.set(thigh, whole);
    changes.set(shin, middle);
  }
  if (seen.size === rest.length) return changes;
}

export function lightLegCuts(modelId: string, body: Body, cuts: Cuts): Cuts {
  const locust = modelId === 'locust-primitive';
  const assassin = modelId === 'assassin-asn-21';
  const jenner = modelId === 'jenner-jr7-f';
  if (!locust && !assassin && !jenner && modelId !== 'urbanmech-metro-1')
    return cuts;
  if (!body.some((s) => s.group === G.Upper)) return cuts;
  const rows: ISectionCut[][] = [];
  for (const { thigh, shin, foot } of chains) {
    const row: ISectionCut[] = [];
    for (const id of [thigh, shin, foot]) {
      const matches = cuts.filter((c) => c.section === id);
      const [c] = matches;
      if (
        matches.length !== 1 ||
        !c.bounds ||
        c.group !== G.Lower ||
        c.plane.normal[2] !== -1
      )
        return cuts;
      row.push(c);
    }
    rows.push(row);
  }
  const lower = stripMesh(body, G.Lower);
  const changes = jenner
    ? crossedShins(body, lower, rows)
    : new Map<ISectionCut, ISectionCut>();
  if (!changes) return cuts;
  if (locust || assassin) {
    for (const row of rows) {
      const replacement = clearLip(body, row, lower);
      if (replacement) changes.set(row[0], replacement);
    }
  }
  const fitted = changes.size ? cuts.map((c) => changes.get(c) ?? c) : cuts;
  if (locust) return fitted;
  const left = assassin ? undefined : legDetail(body, fitted, S.LEFT_THIGH);
  const right = legDetail(body, fitted, S.RIGHT_THIGH);
  if ((!assassin && !left) || (!jenner && !right)) return cuts;
  return [...fitted, ...(left ? [left] : []), ...(right ? [right] : [])];
}
