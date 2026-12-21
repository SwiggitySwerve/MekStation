/**
 * Preview a single weapon on a two-bore artist cradle. Both original
 * mouths must be measured on both prints. The stock location, arm side,
 * removal score and source mismatch all remain explicit.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { pairedArmOptics } from './pairedArmOptics';
import type { IGalleryPrint } from './selection';
import type { IRemoval } from './types';

import { isTrimError } from '../mounts/trimTypes';
import { barrelAxis, type IBarrelAxis } from './barrelAxis';
import { barrelAxesAgree, pairedBarrel } from './barrels';
import { cradleFrame } from './cradleRoll';
import { removeCandidate } from './strip';
import {
  clearTrimBox,
  frontFace,
  removalShortfall,
  sliceHardware,
  supported,
  type ICandidate,
} from './stripCandidates';
import {
  galleryBounds,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';

type Level = IGalleryPrint['studio'];

interface IMouth {
  axis: IBarrelAxis;
  floor: number;
  piece: ICandidate;
}

function bank(mesh: IStripMesh, height: number, sign: number) {
  const eligible = new Uint8Array(mesh.shells.length).fill(1);
  // Resolve the actual outboard tip independently on each arm. A source
  // with another outboard projection or a blocked cut is ambiguous.
  const edge = height / 4;
  let tip = -Infinity;
  const p = mesh.positions;
  for (let i = 0; i < p.length; i += 3)
    if (sign * p[i] > edge) tip = Math.max(tip, p[i + 1]);
  if (tip < height / 8) return;
  function across(y: number) {
    const layer = sliceHardware(mesh, y, 1, eligible);
    const outside = layer.filter(
      (s) => sign * (sign < 0 ? s.hi[0] : s.lo[0]) > edge,
    );
    const parts: ICandidate[] = [];
    for (const piece of outside) {
      if (piece.protected || piece.crossings < 6 || !clearTrimBox(piece, layer))
        return [];
      const fit = supported(mesh, { ...piece, kind: 'trim' }, 1, height, true);
      if (!fit) return [];
      parts.push(fit);
    }
    return parts;
  }
  const ends = across(tip - height / 40);
  if (ends.length !== (sign < 0 ? 1 : 2)) return;
  const mouths: IMouth[] = [];
  for (const piece of ends) {
    const axis = barrelAxis(mesh, piece, 1);
    if (
      !axis ||
      axis.frame.forward[1] < 0.995 ||
      Math.abs(piece.hi[1] - tip) > height / 1000
    )
      return;
    const [x, y, z] = piece.center;
    const hit = frontFace(mesh, undefined, x, z, 1);
    if (
      hit.shell !== piece.shell ||
      hit.depth >= y ||
      hit.depth < tip - height / 8
    )
      return;
    mouths.push({ axis, floor: hit.depth, piece });
  }
  mouths.sort((a, b) => b.piece.center[2] - a.piece.center[2]);
  const floor = Math.min(...mouths.map((m) => m.floor));
  // Stop just behind the measured well floors. The two outboard tubes
  // must merge into one connected front plate before reaching the arm.
  const contacts = across(floor - height / 500);
  if (contacts.length !== 1) return;
  const [part] = contacts;
  if (
    mouths.some(
      ({ piece, floor: y }) =>
        piece.shell !== part.shell ||
        y - floor > height / 1000 ||
        piece.lo[0] < part.lo[0] ||
        piece.hi[0] > part.hi[0] ||
        piece.lo[2] < part.lo[2] ||
        piece.hi[2] > part.hi[2],
    )
  )
    return;
  return { part, mouths };
}

function trim(level: Level) {
  const { strip } = level;
  if (
    level.cutPlan ||
    level.hullAxis ||
    level.paired.length ||
    strip.removals.length
  )
    return;
  const mesh = stripMesh(strip.surfaces, G.Upper);
  const { height } = galleryBounds(strip.surfaces);
  const left = bank(mesh, height, -1),
    right = bank(mesh, height, 1);
  if (!left || !right || left.part.shell !== right.part.shell) return;
  const [top, bottom] = right.mouths;
  const a = top.axis.frame.origin,
    b = bottom.axis.frame.origin;
  const pitch = Math.hypot(a[0] - b[0], a[2] - b[2]);
  if (
    a[2] - b[2] < pitch * 0.8 ||
    b[0] - a[0] < pitch / 4 ||
    Math.abs(a[1] - b[1]) > pitch / 100 ||
    right.mouths.some(({ axis }) =>
      [axis.width, axis.height].some((d) => d < pitch * 0.4 || d > pitch * 0.5),
    ) ||
    right.part.width < pitch * 1.2 ||
    right.part.width > pitch * 1.6 ||
    right.part.height < pitch * 1.8 ||
    right.part.height > pitch * 2.2 ||
    left.part.width > height / 9 ||
    left.part.height > height / 9 ||
    left.part.hi[1] - right.part.hi[1] < pitch * 2
  )
    return;
  const edits = new StripEdits(mesh);
  const removals: IRemoval[] = [];
  for (const [location, { part }] of [
    [L.LEFT_ARM, left],
    [L.RIGHT_ARM, right],
  ] as const) {
    try {
      const root = removeCandidate(
        mesh,
        edits,
        { location, rear: false, count: 1, mortar: false, openings: 0 },
        part,
        height,
      );
      if (!root || !root.capTriangles) return;
      removals.push(root);
    } catch (error) {
      if (!isTrimError(error)) throw error;
      return;
    }
  }
  const [single, cradle] = removals;
  // Compare the near-tip observation and the final cut over their common
  // length. The first slice was ahead of the blind end of the bore.
  const bore = left.mouths[0].axis;
  const reach =
    (bore.frame.origin[1] - single.center[1]) / bore.frame.forward[1];
  if (
    !single.axis ||
    cradle.axis ||
    !barrelAxesAgree({ ...bore, reach }, single.axis)
  )
    return;
  const surfaces = edits.apply(strip.surfaces);
  const capped = stripMesh(surfaces, G.Upper);
  const backed = (x: number, y: number, z: number) => {
    const hit = frontFace(capped, undefined, x, z, 1);
    return (
      hit.triangle !== undefined &&
      capped.materialByTriangle[hit.triangle] === M.Frame &&
      Math.abs(hit.depth - y) < height / 10000
    );
  };
  for (const [i, { mouths }] of [left, right].entries())
    for (const { piece } of mouths)
      if (!backed(piece.center[0], removals[i].center[1], piece.center[2]))
        return;
  const warnings = [
    ...strip.warnings,
    'source-arm-count:' + L.RIGHT_ARM + ':2/1',
  ];
  return {
    level: { ...level, strip: { ...strip, surfaces, removals, warnings } },
    single,
    cradle,
    top: top.axis,
    bottom: bottom.axis,
    pitch,
    backed,
  };
}

/** Use the outboard lower socket for the single legal arm weapon. Keep
 * clear of the adjoining upper socket and prove contact on both caps.
 * This fit is deliberately outside the selection and stock scoring path. */
export function pairedArmCradle(
  print: IGalleryPrint,
): ReturnType<typeof pairedArmOptics> {
  const { geometry, score, stock, stockId } = print;
  const status = stock.find((s) => s.id === stockId)?.status;
  if (
    !score.identified ||
    score.paired ||
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    !geometry.sections.includes(S.LEFT_HAND) ||
    geometry.sections.includes(S.RIGHT_FOREARM) ||
    !status ||
    status.issues ||
    status.weapons.length !== 3
  )
    return;
  for (const [location, style] of [
    [L.LEFT_ARM, 'laser.er.s2'],
    [L.RIGHT_ARM, 'gauss.s2'],
    [L.RIGHT_TORSO, 'laser.er.s2'],
  ] as const) {
    const warning = removalShortfall({ location, rear: false }, 0, 1);
    if (
      !status.weapons.some(
        (w) =>
          w.location === location &&
          w.style === style &&
          w.isRearMounted === false,
      ) ||
      ![print.studio, print.board].every((l) =>
        l.strip.warnings.includes(warning),
      )
    )
      return;
  }
  const high = trim(print.studio);
  const low = high && trim(print.board);
  if (
    !high ||
    !low ||
    !barrelAxesAgree(high.top, low.top) ||
    !barrelAxesAgree(high.bottom, low.bottom)
  )
    return;
  const axis = pairedBarrel(low.single, high.single);
  const frame = cradleFrame(high);
  const reduced = cradleFrame(low);
  if (
    !axis ||
    !frame ||
    !reduced ||
    !barrelAxesAgree(
      { ...high.bottom, frame },
      { ...low.bottom, frame: reduced },
    )
  )
    return;
  const size = high.pitch * 0.8;
  const reach = (frame.origin[1] - high.cradle.center[1]) / frame.forward[1];
  const [x, y, z] = applyFrame(frame, [0, -reach, 0]);
  for (const row of [high, low]) {
    if (!row.backed(x, y, z)) return;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      if (
        !row.backed(
          x + size * 0.5 * Math.cos(a),
          y,
          z + size * 0.5 * Math.sin(a),
        )
      )
        return;
    }
  }
  return {
    optic: {
      location: L.RIGHT_ARM,
      studioTips: [high.top.frame.origin, frame.origin],
      frame,
      reach,
      width: size,
      height: size,
    },
    studio: { ...high.level, paired: [{ ...high.single, axis }] },
    board: { ...low.level, paired: [{ ...low.single, axis }] },
  };
}
