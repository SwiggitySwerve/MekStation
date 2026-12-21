/**
 * An isolated missile bank may overhang the neck and pick up a narrow
 * stripe of helmet paint. Assign it only on exact physical evidence.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from './types';

import { selectsExactly } from './cutsShell';
import { launcherPlate } from './stripLaunchers';
import { galleryEyes, stripMesh, type IStripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

/** Closing two layers of wells can separate the liner from its shroud.
 * Both castings must touch the same central hull as well as one another. */
function support(mesh: IStripMesh, shell: number, layered: boolean) {
  const contact = new ShellContacts(mesh);
  const peers = contact.neighbors(shell).map((id) => mesh.shells[id]);
  if (peers.length !== (layered ? 2 : 1)) return;
  const hull = peers.find((s) => s.lo[0] < 0 && s.hi[0] > 0);
  if (!hull) return;
  const liner = peers.find((s) => s !== hull);
  if (liner) {
    const outer = mesh.shells[shell];
    const touching = contact.neighbors(liner.id);
    if (
      touching.length !== 2 ||
      !touching.includes(hull.id) ||
      !touching.includes(shell) ||
      ![0, 2].every(
        (k) => liner.lo[k] > outer.lo[k] && liner.hi[k] < outer.hi[k],
      ) ||
      liner.triangles.some((t) => mesh.protectedFaces.has(t))
    )
      return;
  }
  return { hull, liner };
}

export function registerSingleRack(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  configuration: MechConfiguration,
  head: ISectionCut,
  location: L,
  openings: number,
): readonly ISectionCut[] {
  if (
    !head.bounds ||
    head.mode !== Mode.CLIP_AND_CAP ||
    head.plane.normal[2] !== 1 ||
    openings < 4
  )
    return cuts;
  const here = paired.filter((p) => p.location === location);
  const [bank] = here;
  if (
    bank &&
    (here.length !== 1 ||
      bank.kind !== 'wells' ||
      bank.rear ||
      bank.openings !== openings ||
      bank.face?.wells?.length !== openings ||
      !bank.capTriangles ||
      !bank.reach)
  )
    return cuts;
  const sign = location === L.LEFT_TORSO ? -1 : 1;
  const section = sign < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO;
  const flank = cuts.filter((c) => c.section === section);
  const [side] = flank;
  if (
    flank.length !== 1 ||
    side.group !== G.Upper ||
    side.mode !== Mode.CLIP_AND_CAP ||
    side.plane.normal[0] !== sign
  )
    return cuts;
  const { eye, headGroup } = galleryEyes(body, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return cuts;
  const glass = sign < 0 ? eye.lo[0] : eye.hi[0];
  const { lo, hi } = head.bounds;
  const wall = side.plane.point[0],
    neck = sign < 0 ? lo[0] : hi[0];
  const box = groupBounds(body, G.Upper);
  const mesh = stripMesh(body, G.Upper);
  const towers = mesh.shells.filter((s) => s.hi[2] === box.hi[2]);
  if (towers.length !== 1) return cuts;
  const [tower] = towers;
  const inner = sign < 0 ? tower.hi[0] : tower.lo[0];
  if (
    tower.lo[0] >= wall ||
    tower.hi[0] <= wall ||
    tower.lo[2] <= head.plane.point[2] ||
    sign * (inner - glass) <= 0 ||
    sign * (neck - inner) <= 0 ||
    tower.lo[1] >= 0 ||
    tower.hi[1] <= 0 ||
    paired.some((p) => inBounds(...p.center, tower) !== (p === bank))
  )
    return cuts;
  const mount = support(mesh, tower.id, !!bank);
  if (
    !mount ||
    !mount.hull.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye)
  )
    return cuts;
  // The narrow part inside the old head box can carry helmet color. Never
  // claim a visor, glint, or painted face on the outer housing this way.
  const band = (tower.hi[0] - tower.lo[0]) / 4;
  for (const t of tower.triangles) {
    if (!mesh.protectedFaces.has(t)) continue;
    if (mesh.materialByTriangle[t] !== M.Helmet) return cuts;
    for (let j = 0; j < 3; j++) {
      const x = mesh.positions[3 * mesh.indices[3 * t + j]];
      if (sign * (x - inner) > band || sign * (x - neck) > 0) return cuts;
    }
  }
  const height =
    box.hi[2] - Math.min(box.lo[2], groupBounds(body, G.Lower).lo[2]);
  if (
    !bank &&
    !launcherPlate(
      mesh,
      { kind: 'shell', shell: tower.id, lo: tower.lo, hi: tower.hi },
      1,
      height,
      openings,
    )
  )
    return cuts;
  const rack: ISectionCut = {
    section,
    group: G.Upper,
    mode: Mode.REMOVE_SHELLS,
    plane: { point: [inner, 0, 0], normal: side.plane.normal },
    bounds: { lo: tower.lo, hi: tower.hi },
  };
  const edge = (inner + glass) / 2;
  const nose: ISectionCut = {
    ...head,
    bounds:
      sign < 0
        ? { lo: [edge, lo[1], lo[2]], hi }
        : { lo, hi: [edge, hi[1], hi[2]] },
  };
  // Once the overhanging casing belongs to the flank, its measured inner
  // lip also identifies the armor beneath it. A seam retry on the head
  // box can otherwise leave that armor behind on just one detail level.
  let torso = side;
  if (bank?.face && mount.liner) {
    const { frame, outline } = bank.face;
    const lip = Math.min(
      ...outline.map(([x, z]) => sign * applyFrame(frame, [x, 0, z])[0]),
    );
    if (
      lip <= sign * inner ||
      lip > sign * wall ||
      paired.some(
        (r) =>
          (r.location === L.CENTER_TORSO || r.location === L.HEAD) &&
          sign * r.center[0] + r.width / 2 >= lip,
      ) ||
      mesh.shells.some(
        (s) =>
          s !== mount.hull &&
          s.lo[0] < 0 &&
          s.hi[0] > 0 &&
          sign * (sign < 0 ? s.lo[0] : s.hi[0]) >= lip,
      )
    )
      return cuts;
    torso = {
      ...side,
      plane: { point: [sign * lip, 0, 0], normal: side.plane.normal },
      bounds: side.bounds ?? { lo: box.lo, hi: box.hi },
      clipBounds: true,
    };
  }
  const result = [
    ...cuts.map((c) => (c === head ? nose : c === side ? torso : c)),
    rack,
  ];
  const check = createSectionGeometryCheck(body);
  if (
    !selectsExactly(
      body,
      mesh,
      rack,
      mount.liner ? [tower, mount.liner] : [tower],
    ) ||
    check(rack).length ||
    check(nose).length ||
    (torso !== side && check(torso).length) ||
    !closedCascade(body, result, torso, configuration)
  )
    return cuts;
  // A closed neck seam alone cannot prove a surviving rack is still mounted.
  const after = stripMesh(
    segmentBodySurfaces(body, [S.HEAD], result).surfaces,
    G.Upper,
  );
  const retained = after.shells.filter((s) => s.hi[2] === box.hi[2]);
  if (
    retained.length !== 1 ||
    retained[0].triangles.length !== tower.triangles.length
  )
    return cuts;
  const survivor = support(after, retained[0].id, !!bank);
  return survivor &&
    survivor.liner?.triangles.length === mount.liner?.triangles.length
    ? result
    : cuts;
}
